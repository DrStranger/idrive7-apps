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
 * and rpm again. Unknown is always a refusal. In the order it is looked at:
 *   page       the page is not open and in front
 *   stopped    the driver pressed Stop
 *   no_read    no complete read of this very visit of the page, or one that a clear has already used
 *   read_old   that read is older than 5 minutes
 *   not_saved  that read is not on the disk yet as the history's "before the clear"
 *   nothing    the target has no entries in that read (or is no unit that answered it)
 *   speed / moving               no speed read in the last 3 s / it is not exactly 0
 *   state / off / starting / ready / leaving
 *              the car's state is unknown / the ignition is off / the engine starts / ready to drive (also a Start-Stop
 *              pause) / switching off: only 7, ignition on with the engine off, passes
 *   rpm / running                no engine speed read in the last 3 s / it is not exactly 0
 *   asleep     the car is locked and left or the head unit is off
 *   token      no confirmation, one already used, given for another target, or older than 10 s at the first request
 * As soon as one of them says no, nothing more is sent but 10 01 to a unit that was asked into 10 03.
 *
 * The confirmation (confirmation()): held for 2 s with a finger, or chosen and then pressed twice with the controller. It
 * gives a token that run() takes once. There is no other way to a token, no timer here, and no caller but the page of
 * this app: main.js makes this object and hands it to page.js, nothing that comes in from outside knows it.
 *
 * "All": the engine and the brakes refuse a clear sent to them alone with the engine off but take the one sent to every
 * unit (found by the MGU App Kit's Fault Scanner, MIT, cauliflowermossgrape: NOTICE; its order of steps is used here).
 * So first once to every unit, then to each unit with entries that has not confirmed.
 */
const mono = require('./mono');
const { ALL, hex } = require('./uds');
const { isUnit } = require('./link');

const CLEAR = 0x14, SESSION = 0x10;
const EXTENDED = 0x03, NORMAL = 0x01;
/** Refusals that the extended session may help with: conditions not correct, not in this session (two kinds). */
const SESSION_HELPS = [0x22, 0x7E, 0x7F];
const UNIT_BUSY = 0x21;
const READ_MS = 5 * 60000, TOKEN_MS = 10000, HOLD_MS = 2000;
/** The controller's two presses: not one bounce, not one now and one a minute later. */
const PRESS_MIN_MS = 400, PRESS_MAX_MS = 10000;
const ALL_IDLE_MS = 5000, ALL_MAX_MS = 30000, UNIT_MS = 8000, SESSION_MS = 3000;
const GAP_MS = 200, AGAIN_MS = 1000, AGAIN = 2;
/** Every reason the gate can give (the page has words for each: text.js; tools/faults_clear_check.js). */
const REASONS = Object.freeze(['page', 'stopped', 'no_read', 'read_old', 'not_saved', 'nothing', 'speed', 'moving', 'state', 'off', 'starting', 'ready', 'leaving', 'rpm', 'running', 'asleep', 'token']);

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
     * o: { uds, car (car_state.js), link (link.js: last()), history (history.js: savedBefore(read)),
     *      screen: { front(): bool, visit(): number }, log }
     */
    constructor(o) {
        this._sessions = new Set();              // units asked into 10 03 and not back yet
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
        if (this._history.savedBefore(read) !== true) return 'not_saved';
        if (!this._has(read, target)) return 'nothing';
        const speed = this._car.speed();
        if (speed === null) return 'speed';
        if (speed !== 0) return 'moving';
        const state = this._car.state();
        if (state === 8) return 'starting';
        if (state === 10) return 'ready';
        if (state === 12) return 'leaving';
        if (state === 1 || state === 2 || state === 3 || state === 5) return 'off';
        if (state !== 7) return 'state';
        const rpm = this._car.rpm();
        if (rpm === null) return 'rpm';
        if (rpm !== 0) return 'running';
        if (this._port.asleep()) return 'asleep';
        return null;
    }

    /** For the page: why target ('all' or an address) cannot be cleared now, or null. Sends nothing. */
    why(target) { return this._run ? 'stopped' : this._why(target, null); }

    /**
     * One confirmation sheet for one target. A finger: down() on the button, up() when it leaves or slides off, level()
     * 0..1 while it is held; the controller: press() twice. take() gives the token once it is confirmed, else null.
     */
    confirmation(target) {
        let since = null, first = null, sure = false, given = false;
        const held = () => (since === null ? 0 : mono() - since);
        return Object.freeze({
            target,
            down: () => { first = null; if (since === null) since = mono(); },
            up: () => { if (held() >= HOLD_MS) sure = true; since = null; },
            level: () => Math.max(0, Math.min(1, held() / HOLD_MS)),
            press: () => {
                const t = mono();
                if (first !== null && t - first >= PRESS_MIN_MS && t - first <= PRESS_MAX_MS) sure = true;
                else if (first === null || t - first > PRESS_MAX_MS) first = t;
            },
            armed: () => first !== null && mono() - first <= PRESS_MAX_MS,
            take: () => {
                if (held() >= HOLD_MS) sure = true;
                if (!sure || given) return null;
                given = true;
                const token = Object.freeze({});
                this._tokens.set(token, { target, at: mono(), used: false });
                return token;
            },
        });
    }

    /**
     * Clear target with the token of its confirmation. on(what) hears { step: 'all' | 'unit', a, n (units that confirmed),
     * of (units with entries) } as it goes. Resolves (never rejects) with
     *   { at, target, sent (requests that write), stop: a reason of the gate | 'link' | null,
     *     done: [units that confirmed with 54], units: { address: { how: 'ok' | 'refused' | 'silent' | 'not_tried', nrc } } }
     * units: every unit of the target that had entries.
     */
    async run(token, target, on) {
        const grant = token && typeof token === 'object' ? this._tokens.get(token) : null;
        const result = { at: Date.now(), target, sent: 0, stop: null, done: [], units: {} };
        if (this._run) return Object.assign(result, { stop: 'token' });
        if (grant && grant.used) return Object.assign(result, { stop: 'token' });
        if (grant) grant.used = true;
        if (!grant || grant.target !== target) return Object.assign(result, { stop: 'token' });
        const read = this._link.last();
        const run = { read, target, grant, stopped: false, sent: 0, taken: false, done: new Set() };
        this._run = run;
        await this._car.refresh();
        const why = this._why(target, run);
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
                const r = await this._port.all(CLEAR, [0xFF, 0xFF, 0xFF], { idleMs: ALL_IDLE_MS, maxMs: ALL_MAX_MS, before: this._gate(run) });
                run.taken = true;
                r.replies.forEach((list, a) => { const no = list.find((u) => u[0] === 0x7F); if (no && result.units[a] && !run.done.has(a)) result.units[a] = { how: 'refused', nrc: no[2] }; });
                await wait(GAP_MS);
            }
            for (const a of todo) {
                if (run.done.has(a)) continue;
                tell('unit', a);
                await this._unit(run, a, result.units);
                await wait(GAP_MS);
            }
        } catch (e) {
            result.stop = (e && e.stop) || (e && e.code) || 'link';
            this._log.warn('clear: stopped: ' + result.stop + (e && e.stop ? '' : ' (' + (e && e.message || e) + ')'));
        }
        ends();
        this._run = null;
        if (run.sent) this._used.add(read);
        run.done.forEach((a) => { if (result.units[a]) result.units[a] = { how: 'ok', nrc: null }; });
        result.done = Array.from(run.done).sort((x, y) => x - y);
        result.sent = run.sent;
        this._log.info('clear: ' + result.done.length + ' units confirmed, ' + run.sent + ' requests' + (result.stop ? ', stopped: ' + result.stop : ''));
        return result;
    }

    /**
     * What stands in front of every attempt of a request that writes: the car asked again, the gate, and until the first
     * request was taken the token's 10 seconds. Throws stopError; counts the attempts.
     */
    _gate(run) {
        return async () => {
            await this._car.refresh();
            const why = this._why(run.target, run) || (!run.taken && !(mono() - run.grant.at <= TOKEN_MS) ? 'token' : null);
            if (why) throw stopError(why);
            run.sent++;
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
            let u = await this._ask(run, a, CLEAR, [0xFF, 0xFF, 0xFF], UNIT_MS);
            for (let n = 0; n < AGAIN && u && u[0] === 0x7F && u[2] === UNIT_BUSY; n++) { await wait(AGAIN_MS); u = await this._ask(run, a, CLEAR, [0xFF, 0xFF, 0xFF], UNIT_MS); }
            return u;
        };
        const note = (u) => { units[a] = u === null ? { how: 'silent', nrc: null } : u[0] === 0x7F ? { how: 'refused', nrc: u[2] } : { how: 'ok', nrc: null }; };
        const first = await clear();
        note(first);
        if (run.done.has(a) || !first || first[0] !== 0x7F || SESSION_HELPS.indexOf(first[2]) < 0) return;
        try {
            const before = this._gate(run);
            const s = await this._port.one(a, SESSION, [EXTENDED], { timeoutMs: SESSION_MS, accept: (u) => u[1] === EXTENDED, before: async () => { await before(); this._sessions.add(a); } });
            if (s && s[0] === 0x7F) { this._sessions.delete(a); return; }        // not let in: nothing to leave
            if (!s) return;
            await wait(GAP_MS);
            note(await clear());
        } finally { await this._back(a); }
    }

    /** 10 01 to a unit that was asked into 10 03: always, whatever the gate says now. It never throws. */
    async _back(a) {
        if (!this._sessions.has(a)) return;
        try {
            await this._port.one(a, SESSION, [NORMAL], { timeoutMs: SESSION_MS, accept: (u) => u[1] === NORMAL });
        } catch (e) { this._log.warn('clear: unit ' + hex(a) + ' not told to go back to its normal session (it does so by itself after 5 s): ' + (e && e.message || e)); }
        this._sessions.delete(a);
    }
}

module.exports = { Clear, allowed, REASONS, HOLD_MS, TOKEN_MS, READ_MS };
