'use strict';
/**
 * clear.js - the clear of the fault memory: the ONLY module of this app that changes anything in the car.
 *
 * What may leave it (allowed(), looked at the very bytes, before every attempt; anything else throws):
 *   14 FF FF FF   to every unit at once, or to one unit: clear the stored entries
 *   10 03         to one unit that refused the clear with 22, 7E or 7F: "extended" session, where it may take it
 *   10 01         to that same unit afterwards: back to its normal session
 *
 * The gate (_why): looked at before EVERY attempt of a request that writes, each time after asking the car for its speed
 * and rpm again, and once more in the moment before the bytes go. Unknown is always a refusal. In the order it is looked at:
 *   page       the page is not open and in front
 *   stopped    the driver pressed Stop
 *   no_read    no complete read of this very visit of the page, or one that a clear has already used
 *   read_old   that read is older than 5 minutes
 *   speed / moving               no speed read in the last 3 s / it is not exactly 0
 *   state / off / starting / ready / leaving
 *              the car's state is unknown / the ignition is off / the engine starts / ready to drive (also a Start-Stop
 *              pause) / switching off: only 7, ignition on with the engine off, passes
 *   rpm / running                no engine speed read in the last 3 s / it is not exactly 0
 *   asleep     the car is locked and left or the head unit is off
 *   no_read    also: the read was not taken wholly with the ignition on and the engine off, or the car was seen in any
 *              other way since (car_state.js mark()): units that slept then are awake now, and nobody has read them
 *   not_saved  that read is not on the disk yet as the history's "before the clear", or the clear's own line is not
 *   nothing    the target has no entries in that read (or is no unit that answered it)
 *   token      no confirmation, one already used, given for another target, or older than 10 s at the first request
 * As soon as one of them says no, nothing more is sent but 10 01 to a unit that was asked into 10 03.
 *
 * The confirmation (hold.js): held for 2 s with a finger and let go, or chosen and then pressed twice with the controller.
 * It gives a token that run() takes once. There is no other way to a token, no timer here, and no caller but the page of
 * this app: main.js makes this object and hands it to page.js, nothing that comes in from outside knows it.
 *
 * "All": the engine and the brakes refuse a clear sent to them alone with the engine off but take the one sent to every
 * unit (found by the MGU App Kit's Fault Scanner, MIT, cauliflowermossgrape: NOTICE; its order of steps is used here).
 * So first once to every unit, then to each unit with entries that has not confirmed. The one to every unit also reaches
 * units that did not answer the read: the page says so before (page.js confirm()), and which of them confirmed afterwards.
 *
 * A unit in the extended session goes back by itself after 5 s without a request; but any request to it, also another
 * app's (Cat Clusters asks some units again and again), may keep it there. So 10 01 goes to every unit that 10 03 went to,
 * also when "no" was heard (that may have been said to another tester), and is repeated until it answers 50 01; when it
 * never does the page says to switch the ignition off and on.
 */
const mono = require('./mono');
const { hold } = require('./hold');
const { ALL, hex } = require('./uds');
const { isUnit } = require('./link');

const CLEAR = 0x14, SESSION = 0x10;
const EXTENDED = 0x03, NORMAL = 0x01;
/** Refusals that the extended session may help with: conditions not correct, not in this session (two kinds). */
const SESSION_HELPS = [0x22, 0x7E, 0x7F];
const UNIT_BUSY = 0x21;
const READ_MS = 5 * 60000, TOKEN_MS = 10000;
const ALL_IDLE_MS = 5000, ALL_MAX_MS = 30000, UNIT_MS = 8000, SESSION_MS = 3000;
const GAP_MS = 200, AGAIN_MS = 1000, AGAIN = 2;
/** 10 01 at most so many times. After a request that the transport said nothing about, a yes is waited for so long. */
const BACK = 3, UNSURE_MS = 5000;
const ON = 7;
/** Every reason the gate can give (the page has words for each: text.js; tools/faults_clear_check.js). */
const REASONS = Object.freeze(['page', 'stopped', 'no_read', 'read_old', 'speed', 'moving', 'state', 'off', 'starting', 'ready', 'leaving', 'rpm', 'running', 'asleep', 'not_saved', 'nothing', 'token']);

const same = (d, list) => !!d && d.length === list.length && list.every((x, i) => d[i] === x);

/** Throws unless this exact request is one of the three above. sessions: the units asked into 10 03 (for 10 01). */
function allowed(target, sid, data, sessions) {
    if (sid === CLEAR && same(data, [0xFF, 0xFF, 0xFF]) && (target === ALL || isUnit(target))) return true;
    if (sid === SESSION && isUnit(target)) {
        if (same(data, [EXTENDED])) return true;
        if (same(data, [NORMAL]) && sessions && sessions.has(target)) return true;
    }
    throw new Error('not a clear of this app: ' + hex(target & 0xFF) + ' ' + hex(sid & 0xFF) + ' ' + Array.prototype.map.call(data || [], (x) => hex(x & 0xFF)).join(' '));
}

/** The gate said no: err.stop is its reason. */
function stopError(why) { const e = new Error('clear stopped: ' + why); e.stop = why; return e; }
const wait = (ms) => new Promise((res) => setTimeout(res, ms));

class Clear {
    /**
     * o: { uds, car (car_state.js), link (link.js: last()), history (history.js: savedBefore(read), begin(run), drop(run)),
     *      screen: { front(): bool, visit(): number }, log }
     */
    constructor(o) {
        this._sessions = new Set();              // units asked into 10 03 and not back yet
        this._stuck = [];                        // units of this clear that never confirmed 10 01
        this._port = o.uds.port((target, sid, data) => allowed(target, sid, data, this._sessions));
        this._car = o.car;
        this._link = o.link;
        this._history = o.history;
        this._screen = o.screen;
        this._log = o.log;
        this._tokens = new WeakMap();            // token -> { target, at, used }
        this._used = new WeakSet();              // reads that a clear has used
        this._run = null;                        // the clear that runs now
    }

    /** True while a clear runs. */
    running() { return !!this._run; }
    /** The driver's Stop: nothing more is cleared (what was asked stays asked). */
    stop() { if (this._run) this._run.stopped = true; }
    /** The app is told to end (main.js): nothing more is cleared, and a unit in the extended session is told to leave it at once. */
    leave() {
        this.stop();
        this._sessions.forEach((a) => { this._port.tell(a, SESSION, [NORMAL]).catch(() => {}); });
    }

    /** Is target ('all' or a unit's address) in this read with entries? */
    _has(read, target) {
        if (target === 'all') return read.list.length > 0;
        return isUnit(target) && read.units.some((u) => u.a === target && u.how === 'ok') && read.list.some((x) => x.a === target);
    }

    /** The gate but its token: the reason why target cannot be cleared now, or null. run: the clear that asks. */
    _why(target, run) {
        if (!this._screen.front()) return 'page';
        if (run && run.stopped) return 'stopped';
        const read = this._link.last();
        if (!read || read.complete !== true || read.visit !== this._screen.visit() || this._used.has(read) || (run && run.read !== read)) return 'no_read';
        const age = mono() - read.mono;
        if (!(age >= 0 && age <= READ_MS)) return 'read_old';
        const speed = this._car.speed();
        if (speed === null) return 'speed';
        if (speed !== 0) return 'moving';
        const state = this._car.state();
        if (state === 8) return 'starting';
        if (state === 10) return 'ready';
        if (state === 12) return 'leaving';
        if (state === 1 || state === 2 || state === 3 || state === 5) return 'off';
        if (state !== ON) return 'state';
        const rpm = this._car.rpm();
        if (rpm === null) return 'rpm';
        if (rpm !== 0) return 'running';
        if (this._port.asleep()) return 'asleep';
        if (read.state !== ON || read.mark !== this._car.mark()) return 'no_read';
        if (this._history.savedBefore(read) !== true) return 'not_saved';
        if (!this._has(read, target)) return 'nothing';
        return null;
    }

    /** For the page: why target ('all' or an address) cannot be cleared now, or null. Sends nothing. */
    why(target) { return this._run ? 'stopped' : this._why(target, null); }

    /** One confirmation of one target ('all' or an address): hold.js, whose token run() takes. */
    confirmation(target) {
        return hold(target, () => {
            const token = Object.freeze({});
            this._tokens.set(token, { target, at: mono(), used: false });
            return token;
        });
    }

    /**
     * Clear target with the token of its confirmation. on(what) hears { step: 'all' | 'unit', a, n (units that confirmed),
     * of (units with entries) } as it goes. Resolves (never rejects) with
     *   { at, target, sent (requests that write), stop: a reason of the gate | 'link' (the transport turned a request
     *     away) | 'unsure' (it said nothing, so the request may have gone out) | null,
     *     done: [units that confirmed with 54], units: { address: { how: 'ok' | 'refused' | 'silent' | 'not_tried', nrc } },
     *     stuck: [units that may still be in the extended session] }
     * units: every unit of the target that had entries.
     */
    async run(token, target, on) {
        const grant = token && typeof token === 'object' ? this._tokens.get(token) : null;
        const result = { at: Date.now(), target, sent: 0, stop: null, done: [], units: {}, stuck: [] };
        if (this._run) return Object.assign(result, { stop: 'token' });
        if (grant && grant.used) return Object.assign(result, { stop: 'token' });
        if (grant) grant.used = true;
        if (!grant || grant.target !== target) return Object.assign(result, { stop: 'token' });
        const read = this._link.last();
        const run = { read, target, grant, stopped: false, sent: 0, taken: false, asking: null, done: new Set() };
        this._run = run;
        this._stuck = [];
        await this._car.refresh();
        // on the disk before the first request: a clear that the power cuts off is not forgotten
        const why = this._why(target, run) || (this._history.begin(result) === true ? null : 'not_saved');
        if (why) { this._run = null; return Object.assign(result, { stop: why }); }
        const todo = Array.from(new Set(read.list.map((x) => x.a))).filter((a) => target === 'all' || a === target).sort((x, y) => x - y);
        todo.forEach((a) => { result.units[a] = { how: 'not_tried', nrc: null }; });
        const tell = (step, a) => { if (on) { try { on({ step, a, n: run.done.size, of: todo.length }); } catch (e) { this._log.warn('clear: ' + e); } } };
        // a confirmation counts whenever it comes, also after its own wait was over
        const ends = this._port.listen((f) => { if (run.sent && f.uds[0] === CLEAR + 0x40 && isUnit(f.ecu) && (target === 'all' || f.ecu === target)) { run.done.add(f.ecu); tell('heard', f.ecu); } });
        this._log.info('clear ' + (target === 'all' ? 'every unit' : 'unit ' + hex(target)) + ': ' + todo.length + ' units with entries');
        try {
            if (target === 'all') {
                tell('all', null);
                run.asking = 'all';
                const r = await this._port.all(CLEAR, [0xFF, 0xFF, 0xFF], { idleMs: ALL_IDLE_MS, maxMs: ALL_MAX_MS, before: this._gate(run) });
                run.taken = true;
                run.asking = null;
                // from here on every one of them has been asked: who did not confirm has refused or not answered
                todo.forEach((a) => { const no = (r.replies.get(a) || []).find((u) => u[0] === 0x7F); result.units[a] = no ? { how: 'refused', nrc: no[2] } : { how: 'silent', nrc: null }; });
                await wait(GAP_MS);
            }
            for (const a of todo) {
                if (run.done.has(a)) continue;
                tell('unit', a);
                await this._unit(run, a, result.units);
                await wait(GAP_MS);
            }
        } catch (e) {
            result.stop = (e && e.stop) || (e && e.unsure && 'unsure') || (e && e.code) || 'link';
            this._log.warn('clear: stopped: ' + result.stop + (e && e.stop ? '' : ' (' + (e && e.message || e) + ')'));
            if (e && e.unsure && run.asking !== null) {
                // it may have reached them: asked, not "never asked", and a yes may still come
                todo.forEach((a) => { if (run.asking === 'all' || run.asking === a) result.units[a] = { how: 'silent', nrc: null }; });
                await wait(UNSURE_MS);
            }
        }
        ends();
        this._run = null;
        if (run.sent) this._used.add(read);
        run.done.forEach((a) => { if (result.units[a]) result.units[a] = { how: 'ok', nrc: null }; });
        if (!run.sent) this._history.drop(result);
        result.done = Array.from(run.done).sort((x, y) => x - y);
        result.sent = run.sent;
        result.stuck = this._stuck.slice();
        this._log.info('clear: ' + result.done.length + ' units confirmed, ' + run.sent + ' requests' + (result.stop ? ', stopped: ' + result.stop : ''));
        return result;
    }

    /**
     * What stands in front of every attempt of a request that writes: the car asked again, the gate, and until the first
     * request was taken the token's 10 seconds. Throws stopError. What it returns looks at all of it once more, right
     * before the bytes go (uds.js): the ages too, should the app have stood still in between. It counts the attempts.
     */
    _gate(run) {
        const look = () => {
            const why = this._why(run.target, run) || (!run.taken && !(mono() - run.grant.at <= TOKEN_MS) ? 'token' : null);
            if (why) throw stopError(why);
        };
        return async () => {
            await this._car.refresh();
            look();
            return () => { look(); run.sent++; };
        };
    }
    async _ask(run, a, sid, data, timeoutMs, accept) {
        const u = await this._port.one(a, sid, data, { timeoutMs, accept, before: this._gate(run) });
        run.taken = true;
        return u;
    }

    /** One unit on its own: the clear, again when it is busy, the session route when that is what it asks for. */
    async _unit(run, a, units) {
        const clear = async () => {
            run.asking = a;
            let u = await this._ask(run, a, CLEAR, [0xFF, 0xFF, 0xFF], UNIT_MS);
            for (let n = 0; n < AGAIN && u && u[0] === 0x7F && u[2] === UNIT_BUSY; n++) { await wait(AGAIN_MS); u = await this._ask(run, a, CLEAR, [0xFF, 0xFF, 0xFF], UNIT_MS); }
            run.asking = null;
            return u;
        };
        const note = (u) => { units[a] = u === null ? { how: 'silent', nrc: null } : u[0] === 0x7F ? { how: 'refused', nrc: u[2] } : { how: 'ok', nrc: null }; };
        const first = await clear();
        note(first);
        if (run.done.has(a) || !first || first[0] !== 0x7F || SESSION_HELPS.indexOf(first[2]) < 0) return;
        try {
            const gate = this._gate(run);
            const s = await this._port.one(a, SESSION, [EXTENDED], { timeoutMs: SESSION_MS, accept: (u) => u[1] === EXTENDED, before: async () => { const last = await gate(); return () => { last(); this._sessions.add(a); }; } });
            // not let in, as it seems: a "no" may also be the answer to another tester, so 10 01 goes all the same
            if (!s || s[0] === 0x7F) return;
            await wait(GAP_MS);
            note(await clear());
        } finally { await this._back(a); }
    }

    /** 10 01 to a unit that was asked into 10 03: always, whatever the gate says now, and again until it says 50 01. It never throws. */
    async _back(a) {
        if (!this._sessions.has(a)) return;
        let u = null;
        for (let n = 1; n <= BACK; n++) {
            if (n > 1) await wait(AGAIN_MS);
            try { u = await this._port.one(a, SESSION, [NORMAL], { timeoutMs: SESSION_MS, accept: (x) => x[1] === NORMAL }); } catch (e) { u = null; }
            if (u && u[0] !== 0x7F) { this._sessions.delete(a); return; }
        }
        this._sessions.delete(a);
        this._stuck.push(a);
        this._log.warn('clear: unit ' + hex(a) + ' did not confirm its normal session (' + (u ? 'refused: ' + hex(u[2] || 0) : 'no answer') + ', asked ' + BACK + ' times)');
    }
}

module.exports = { Clear, allowed, REASONS, TOKEN_MS, READ_MS };
