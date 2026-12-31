'use strict';
/**
 * link.js - everything this app reads from the car's control units. Reads only: allowed() below is the whole list, it
 * looks at the bytes that are about to leave and throws for anything else (the clear is clear.js, with a list of its
 * own). No loop and no timer: one read when the page asks for it, one look at an entry when it is opened.
 *
 *   19 02 0C / 19 02 FF        to every unit at once: its entries (confirmed and pending / the old ones too)
 *   22 F1 50                   to one unit that has entries: its type, kept (history.js); asked again once per run of the app and
 *                              when the driver presses «Check again», for a unit may have been replaced
 *   19 06 <code> FF            one entry, when it is opened: the counters the unit kept
 *   19 04 <code> FF or 01      one entry, when it is opened: what was measured when it was stored
 *
 * The bytes of an entry's record are the unit's own (their meaning is not public): they are shown as they came. The
 * requests and the shapes of the answers follow the MGU App Kit's Fault Scanner (context.js, kit/runtime/diag.js), MIT,
 * Copyright (c) 2026 cauliflowermossgrape (NOTICE).
 *
 * Only while the car stands, the page is open and the car is awake: why() says what is in the way.
 */
const mono = require('./mono');
const { ALL, hex } = require('./uds');

const READ = 0x19, IDENT = 0x22;
const SCOPES = { stored: 0x0C, all: 0xFF };
/** Bits of the status byte that make an entry of a "show the old ones too" read: not a mere "not tested yet". */
const ANY_FAULT = 0xAF;
const IDLE_MS = 4000, MAX_MS = 25000, TYPE_MS = 1500, RECORD_MS = 3000;
const MAX_UNITS = 128, MAX_LIST = 1000;
const NO_RECORD = [0x12, 0x31];                        // "not this way", "out of range": the unit numbers its records
/**
 * Airbags, engine, brakes, steering: every car this app is for has them. When one of them does not answer, it is on the
 * list as silent also when it was never heard before: a first read with the ignition off must not look like a whole one.
 */
const VITAL = Object.freeze([1, 18, 41, 48]);

/** A control unit's own address: not every unit at once, not a tester. */
const isUnit = (a) => typeof a === 'number' && Math.floor(a) === a && a >= 0 && a < ALL;

/** Throws unless this exact request is one of the reads above. */
function allowed(target, sid, data) {
    const n = data ? data.length : 0, d = data || [];
    if (target === ALL) {
        if (sid === READ && n === 2 && d[0] === 0x02 && (d[1] === SCOPES.stored || d[1] === SCOPES.all)) return true;
    } else if (isUnit(target)) {
        if (sid === IDENT && n === 2 && d[0] === 0xF1 && d[1] === 0x50) return true;
        if (sid === READ && n === 5 && d[0] === 0x06 && d[4] === 0xFF) return true;
        if (sid === READ && n === 5 && d[0] === 0x04 && (d[4] === 0xFF || d[4] === 0x01)) return true;
    }
    throw new Error('not a read of this app: ' + hex(target & 0xFF) + ' ' + hex(sid & 0xFF) + ' ' + Array.prototype.map.call(d, (x) => hex(x & 0xFF)).join(' '));
}

const codeBytes = (code) => { const n = parseInt(code, 16); return [(n >> 16) & 0xFF, (n >> 8) & 0xFF, n & 0xFF]; };
const isCode = (c) => typeof c === 'string' && /^[0-9A-F]{6}$/.test(c);
const codeAt = (u, i) => hex(((u[i] << 16) | (u[i + 1] << 8) | u[i + 2]) >>> 0, 6);

/** 59 02 <mask> [<code(3)> <status>]...: the entries, or null when it is not such an answer or was cut off in the middle of an entry. */
function parseList(uds) {
    if (!uds || uds[0] !== 0x59 || uds[1] !== 0x02 || uds.length < 3 || (uds.length - 3) % 4) return null;
    const out = [];
    for (let i = 3; i + 4 <= uds.length; i += 4) out.push({ code: codeAt(uds, i), st: uds[i + 3] });
    return out;
}
/** 62 F1 50 <type(3)>: six hex digits, or null. */
const parseType = (u) => (u && u[0] === 0x62 && u[1] === 0xF1 && u[2] === 0x50 && u.length >= 6 ? codeAt(u, 3) : null);
/** 59 04 / 59 06 <code(3)> <status> <the unit's own bytes>: { st, bytes }, or null when it is about something else. */
function parseRecord(uds, sub, code) {
    if (!uds || uds[0] !== 0x59 || uds[1] !== sub || uds.length < 6 || codeAt(uds, 2) !== code) return null;
    return { st: uds[5], bytes: uds.slice(6) };
}

/** What each status byte says, in one word: 'now' | 'seen' (once, not confirmed) | 'was' (stored, not there now). */
function statusWord(st) {
    if (st & 0x01) return 'now';
    if (st & 0x08) return 'was';
    if (st & 0x04) return 'seen';
    return 'was';
}

let nextId = 1;

class Link {
    /** o: { uds, car (car_state.js), screen: { front(): bool, visit(): number }, log } */
    constructor(o) {
        this.port = o.uds.port(allowed);
        this.car = o.car;
        this.screen = o.screen;
        this.log = o.log;
        this.reading = false;
        this._last = null;                       // the last complete read (frozen)
        /**
         * Units that have said anything about stored entries since the app was started, also too late for the read that
         * asked: when one of them does not answer the next read, it is missing there, and that is said.
         */
        this.seen = new Set();
        this.typed = new Set();                  // units that were asked for their type in this run
        this.port.listen((f) => { if (isUnit(f.ecu) && (f.uds[0] === READ + 0x40 || (f.uds[0] === 0x7F && f.uds[1] === READ))) this.seen.add(f.ecu); });
    }

    /** The last complete read of this run of the app, or null. */
    last() { return this._last; }
    /** The car is left alone (uds.js, the sleep guard). */
    asleep() { return this.port.asleep(); }

    /** Why nothing can be read now: 'page' | 'asleep' | 'moving' | 'speed' (unknown) | 'link' | null (it can). */
    why() {
        if (!this.screen.front()) return 'page';
        if (!this.port.ready()) return 'link';
        if (this.port.asleep()) return 'asleep';
        const s = this.car.standing();
        if (s === null) return 'speed';
        return s ? null : 'moving';
    }

    /** In front of every request: the car asked again, then why(). */
    _before() {
        return async () => {
            await this.car.refresh();
            const w = this.why();
            if (w) { const e = new Error('no read: ' + w); e.code = w; throw e; }
        };
    }

    /**
     * Read every unit once. o: { scope: 'stored' | 'all', known: { address: type | null } (units that answered this car
     * before), types: ask those with entries for their type again, onUnit(n) }. Resolves (never rejects) with
     *   { ok: true, read }   read: { id, visit, at, mono, scope, units: [{ a, type, how: 'ok'|'refused'|'silent' }],
     *                        list: [{ a, code, st }], complete: true, over: more than a list holds, state: the car's state
     *                        (condition.js) when it was the same from before the read to its end, else null, mark: the
     *                        car's mark() before it (car_state.js) }, frozen, also last() from now on
     *                        ('refused' also: its answer was cut off, or there was a refusal beside a list. That list may be
 *                        the answer to another tester's narrower question, so nobody knows what is missing in it)
     *   { ok: false, why }   why() above, 'busy' (one is running), 'nobody' (no unit answered), 'cut' (it broke off)
     */
    async read(o) {
        if (this.reading) return { ok: false, why: 'busy' };
        this.reading = true;
        try { return await this._read(o || {}); } catch (e) {
            this.log.warn('read: ' + (e && e.message || e));
            return { ok: false, why: (e && e.code) || 'link' };
        } finally { this.reading = false; }
    }

    async _read(o) {
        const scope = o.scope === 'all' ? 'all' : 'stored', mask = SCOPES[scope], known = o.known || {}, visit = this.screen.visit();
        const first = this.why();
        if (first && first !== 'speed') return { ok: false, why: first };
        const state = this.car.state(), mark = this.car.mark(), turns = this.car.turns();
        const r = await this.port.all(READ, [0x02, mask], { idleMs: IDLE_MS, maxMs: MAX_MS, before: this._before(), onReply: (a, n) => { if (o.onUnit) o.onUnit(n); }, accept: (u) => u[1] === 0x02 });
        if (r.cut || !this.screen.front() || this.screen.visit() !== visit) return { ok: false, why: 'cut' };
        const units = new Map(), list = [];
        r.replies.forEach((answers, a) => {
            if (!isUnit(a)) return;
            const entries = new Map();
            let ok = false, cut = false;
            answers.forEach((u) => {
                const got = parseList(u);
                if (!got) { cut = true; return; }
                ok = true;
                got.forEach((x) => { if (x.st & (scope === 'all' ? ANY_FAULT : mask)) entries.set(x.code, x.st); });
            });
            if (cut && answers.some((u) => u[0] !== 0x7F)) this.log.warn('read: the list of unit ' + hex(a) + ' was cut off, or stood beside a refusal: not taken');
            if (cut) ok = false;
            units.set(a, { a, type: known[a] || null, how: ok ? 'ok' : 'refused' });
            if (ok) entries.forEach((st, code) => list.push({ a, code, st }));
        });
        if (!Array.from(units.values()).some((u) => u.how === 'ok')) return { ok: false, why: 'nobody' };
        // known from an earlier read, heard since then, in every car, or said "wait" and then nothing: silent, never "nothing found"
        Object.keys(known).map(Number).concat(Array.from(this.seen), r.waiting, VITAL).forEach((a) => { if (isUnit(a) && !units.has(a)) units.set(a, { a, type: known[a] || null, how: 'silent' }); });
        const over = units.size > MAX_UNITS || list.length > MAX_LIST;
        if (over) this.log.warn('read: ' + units.size + ' units, ' + list.length + ' entries: more than a list holds');
        await this._types(units, list, visit, !!o.types);
        const order = Array.from(units.values()).sort((x, y) => x.a - y.a).slice(0, MAX_UNITS);
        const read = {
            id: nextId++, visit, at: Date.now(), mono: mono(), scope, complete: true, over,
            state: this.car.turns() === turns ? state : null, mark,
            units: Object.freeze(order.map(Object.freeze)),
            list: Object.freeze(list.filter((x) => order.some((u) => u.a === x.a)).sort((x, y) => x.a - y.a || (x.code < y.code ? -1 : 1)).slice(0, MAX_LIST).map(Object.freeze)),
        };
        this._last = Object.freeze(read);
        this.log.info('read: ' + order.filter((u) => u.how === 'ok').length + ' units answered, ' + read.list.length + ' entries');
        return { ok: true, read };
    }

    /**
     * The type of each unit that has entries, when none is kept, it was not asked in this run yet, or again; the kept one
     * stays when the unit does not say it. Stops as soon as a read is not possible any more.
     */
    async _types(units, list, visit, again) {
        const want = Array.from(new Set(list.map((x) => x.a))).map((a) => units.get(a)).filter((u) => !u.type || again || !this.typed.has(u.a));
        for (const u of want) {
            if (this.why() || this.screen.visit() !== visit) return;
            try { u.type = parseType(await this.port.one(u.a, IDENT, [0xF1, 0x50], { timeoutMs: TYPE_MS, before: this._before(), accept: (x) => x[1] === 0xF1 && x[2] === 0x50 })) || u.type; } catch (e) { return; }
            this.typed.add(u.a);
        }
    }

    /**
     * What unit a kept about one entry, asked when the entry is opened. Resolves (never rejects) with
     * { ok, why, st, counters: [bytes] | null, record: [bytes] | null, none: bool (the unit has or gives nothing) }.
     */
    async entry(a, code) {
        const fail = (why) => ({ ok: false, why, st: null, counters: null, record: null, none: false });
        const r = this._last;
        if (!isCode(code) || !r || !r.list.some((x) => x.a === a && x.code === code)) return fail('nothing');
        const why = this.why();
        if (why && why !== 'speed') return fail(why);
        const ask = (sub, rec) => this.port.one(a, READ, [sub].concat(codeBytes(code), [rec]), { timeoutMs: RECORD_MS, before: this._before(), accept: (u) => u[1] === sub && codeAt(u, 2) === code });
        try {
            const c = await ask(0x06, 0xFF), counters = parseRecord(c, 0x06, code);
            let m = await ask(0x04, 0xFF);
            if (m && m[0] === 0x7F && NO_RECORD.indexOf(m[2]) >= 0) m = await ask(0x04, 0x01);
            const record = parseRecord(m, 0x04, code), some = (x) => (x && x.bytes.length ? x.bytes : null);
            if (!c && !m) return fail('silent');
            return { ok: true, why: null, st: counters ? counters.st : record ? record.st : null, counters: some(counters), record: some(record), none: !some(counters) && !some(record) };
        } catch (e) { return fail((e && e.code) || 'link'); }
    }
}

module.exports = { Link, allowed, parseList, parseType, parseRecord, statusWord, isUnit, isCode, SCOPES, VITAL };
