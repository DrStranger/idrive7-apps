'use strict';
/**
 * uds.js - the head unit's diagnostic transport (InternalTasu), as BMW's own diagnostic service uses it. Two modules
 * may send through it, each only what its own list allows: link.js (reads) and clear.js (the clear). They get a port():
 * the port's check looks at the very bytes that are about to leave, before every attempt, and throws for the rest.
 *
 * From the MGU App Kit (kit/runtime/diag.js, newer than this repository's kit), MIT, Copyright (c) 2026
 * cauliflowermossgrape (NOTICE): the frame's shape, the waits, the busy verdicts and the sleep guard. Changed here: no
 * request without a port, a check and a "before" step in front of every single attempt (also a retry of a busy
 * transport), which may leave a last look for the very moment before the bytes go, a functional request keeps every answer
 * of a unit, only this request's own service counts as an answer, and none that came before it left.
 *
 *   request : sendTasuRequest{ sourceAddress 0xF2, targetAddress (0xDF = all units), serviceID, subroutineID 0,
 *             udsData = the bytes after the service }
 *   reply   : event sendTasuResponse{ udsResponse, errorCode }: 9 bytes of header ([2] 0x7F: turned away by the
 *             transport, [6] the unit that answered), then the UDS answer. Every app gets every frame.
 *
 * The sleep guard: a minute after the car said it is locked and left, or the head unit went off, nothing is sent any
 * more, so the car can sleep. One request goes all the same: 10 01, "back to your normal session". It leaves only at the
 * very end of a clear, to a unit that this app has asked out of that session (clear.js), a few times at most.
 */
const EventEmitter = require('events');
const mono = require('./mono');
const { IFACE: STATE_IFACE, FIELDS, stateOf, isParked, POWER_IFACE, powerOf } = require('./condition');

const IFACE = 'com.harman.infotainment.systemfunctions.tasu.tasu.InternalTasu';
const INSTANCE = 'SystemFunctionsInternalTasuInst1';
const TESTER = 0xF2;
/** Every unit at once. */
const ALL = 0xDF;
const GRACE_MS = 60000;
/** A busy transport is asked again after 1, 2, 3 and 4 s, then given up. */
const BUSY_MS = 1000, BUSY_TRIES = 4;
/** After "wait" (NRC 78) a unit gets this long. */
const PENDING_MS = 10000;
const CALL_MS = 8000;

const hex = (n, w) => n.toString(16).toUpperCase().padStart(w || 2, '0');
const hexOf = (b) => Array.prototype.map.call(b, (x) => hex(x)).join(' ');

function toBytes(b) {
    if (!b) return [];
    if (Buffer.isBuffer(b) || b instanceof Uint8Array) return Array.prototype.slice.call(b);
    if (Array.isArray(b)) return b.slice();
    if (b.data) return toBytes(b.data);
    if (typeof b === 'object' && typeof b.length === 'number') return Array.prototype.slice.call(b);
    return [];
}
/** An answer (or a refusal) of service sid. */
const answers = (uds, sid) => uds[0] === sid + 0x40 || (uds[0] === 0x7F && uds[1] === sid);
const isPending = (uds, sid) => uds[0] === 0x7F && uds[1] === sid && uds[2] === 0x78;
const isBack = (sid, bytes) => sid === 0x10 && bytes.length === 1 && bytes[0] === 0x01;
/** The transport did not take the request: err.code 'link'. unsure: it gave no word at all, so the request may have gone out. */
function linkError(text, unsure) { const e = new Error(text); e.code = 'link'; if (unsure) e.unsure = true; return e; }

class Uds {
    constructor(signals, log) {
        this.signals = signals;
        this.log = log;
        this.p = null;
        this.error = null;
        this.bus = new EventEmitter();            // 'frame' { ecu, uds }
        this.bus.setMaxListeners(50);
        this.copies = {};
        this.parkedSince = null;                  // when the car said nobody is in it
        this.offSince = null;                     // when the head unit went off
        this.queue = Promise.resolve();           // one request of this app at a time
    }

    /** Open the transport and the sleep guard's two watches. Never throws (error says why there is no link). */
    async init() {
        this._guard();
        try {
            this.p = await this.signals.proxy(IFACE, INSTANCE);
            await this.signals.on(this.p, 'sendTasuResponse', (v) => this._response(v), this.log);
        } catch (e) {
            this.p = null;
            this.error = String(e && e.message || e);
            this.log.warn('diagnostics: no link: ' + this.error);
        }
        return this;
    }

    _guard() {
        const states = {};
        FIELDS.forEach((f) => {
            states[f] = (v) => {
                this.copies[f] = stateOf(v);
                const known = FIELDS.map((k) => this.copies[k]).filter((n) => typeof n === 'number');
                const left = known.length > 0 && known.every(isParked);
                if (left && this.parkedSince === null) this.parkedSince = mono();
                else if (!left && known.length) this.parkedSince = null;
            };
        });
        const quiet = (e) => this.log.warn('diagnostics: sleep guard: ' + (e && e.message || e));
        Promise.resolve().then(() => this.signals.watch(STATE_IFACE, '1', states, this.log)).catch(quiet);
        Promise.resolve().then(() => this.signals.watch(POWER_IFACE, 'Front', {
            powerStateDetailed: (v) => {
                const s = powerOf(v);
                if (s === 'on') this.offSince = null;
                else if (s && this.offSince === null) this.offSince = mono();
            },
        }, this.log)).catch(quiet);
    }

    /** The car locked and left, or the head unit off, for longer than a minute: nothing is sent. */
    asleep() {
        const now = mono(), over = (t) => t !== null && now - t >= GRACE_MS;
        return over(this.parkedSince) || over(this.offSince);
    }

    _response(v) {
        const err = v && v.errorCode;
        if (err !== undefined && err !== 'NO_ERROR' && err !== 0) return;
        const b = toBytes(v && (v.udsResponse !== undefined ? v.udsResponse : v));
        if (b.length < 10 || b[2] === 0x7F) return;
        this.bus.emit('frame', { ecu: b[6], uds: b.slice(9) });
    }

    /**
     * What one module may send with. check(target, sid, bytes): throws for anything not on that module's list; it sees
     * the same frozen copy of the bytes that then goes to the transport.
     */
    port(check) {
        if (typeof check !== 'function') throw new Error('diagnostics: a port needs a check');
        return Object.freeze({
            asleep: () => this.asleep(),
            ready: () => !!this.p,
            error: () => this.error,
            /** frames of every unit, also late ones: returns the function that ends it */
            listen: (fn) => { this.bus.on('frame', fn); return () => this.bus.removeListener('frame', fn); },
            /**
             * one unit: its answer (bytes) or null when it kept quiet. o: { timeoutMs, accept, before: in front of every
             * attempt, throws when it must not go; what it returns, when that is a function, is called right before the bytes leave }
             */
            one: (target, sid, data, o) => this._queued(() => this._one(check, target, sid, data, o || {})),
            /** every unit: { replies: Map(unit -> [answers]), cut }. o: { idleMs, maxMs, before, onReply } */
            all: (sid, data, o) => this._queued(() => this._all(check, sid, data, o || {})),
            /** one unit, at once and without waiting for an answer or for a turn: for the moment the app is told to end */
            tell: (target, sid, data) => this._attempt(check, target, sid, Array.prototype.map.call(data || [], (x) => x & 0xFF), null),
        });
    }

    _queued(fn) {
        const p = this.queue.then(fn, fn);
        this.queue = p.catch(() => {});
        return p;
    }

    /**
     * One attempt: its line in the log, before(), the check, the last look, the bytes. Returns the transport's word. The
     * line comes first, for a log may stand still on its disk: nothing that takes time lies between the last look and the call.
     */
    async _attempt(check, target, sid, bytes, before) {
        if (!this.p) throw linkError(this.error || 'no diagnostic link');
        this.log.info('UDS -> ' + hex(target) + ': ' + hex(sid) + ' ' + hexOf(bytes));
        try {
            const last = before ? await before() : null;
            if (this.asleep() && !isBack(sid, bytes)) throw linkError('the car sleeps');
            check(target, sid, bytes.slice());
            if (typeof last === 'function') last();
        } catch (e) { this.log.info('UDS: not sent: ' + (e && e.message || e)); throw e; }
        let r;
        try {
            r = await this.signals.call(this.p, 'sendTasuRequest', {
                sourceAddress: TESTER, targetAddress: target, serviceID: sid, subroutineID: 0,
                udsDataLength: bytes.length, udsData: Buffer.from(bytes), deadlockTime: 0,
            }, CALL_MS);
        } catch (e) { throw linkError('no word of the transport: ' + (e && e.message || e), true); }
        const v = r && typeof r === 'object' ? (r.TasuErrorEnum || Object.keys(r).map((k) => r[k]).find((x) => typeof x === 'string')) : r;
        return v === undefined || v === null ? 'NO_ERROR' : String(v);
    }
    async _send(check, target, sid, data, before) {
        const bytes = Array.prototype.map.call(data || [], (x) => x & 0xFF);
        for (let n = 1; ; n++) {
            const word = await this._attempt(check, target, sid, bytes, before);
            if (word === 'NO_ERROR' || word === 'REQUEST_PENDING' || word === '0' || word === '1') return;
            if (!/TEMPORARILY_NOT_ACCEPTED|BUSY/i.test(word) || n > BUSY_TRIES) throw linkError('the transport refused: ' + word);
            this.log.info('diagnostics: the transport is busy (' + word + '), again in ' + n + ' s');
            await new Promise((res) => setTimeout(res, BUSY_MS * n));
        }
    }

    async _one(check, target, sid, data, o) {
        const timeout = o.timeoutMs || 4000, hard = o.hardMs || 30000;
        let end, t = null, t0 = null, over = false, sent = false;
        const got = new Promise((resolve) => { end = (v) => { if (over) return; over = true; clearTimeout(t); clearTimeout(t0); this.bus.removeListener('frame', on); resolve(v); }; });
        const on = (f) => {
            if (!sent || f.ecu !== target || !answers(f.uds, sid)) return;         // (not sent: from before this request)
            if (isPending(f.uds, sid)) { clearTimeout(t); t = setTimeout(() => end(null), PENDING_MS); return; }
            if (f.uds[0] !== 0x7F && o.accept && !o.accept(f.uds)) return;        // another app's answer of this service
            end(f.uds);
        };
        this.bus.on('frame', on);
        const before = () => { sent = false; clearTimeout(t); t = null; return o.before ? o.before() : undefined; };
        // the answer may come before the transport's own word: count from the moment the bytes go
        const mark = (tg, s, b) => { check(tg, s, b); sent = true; };
        try { await this._send(mark, target, sid, data, before); } catch (e) { end(null); throw e; }
        if (!over) {
            if (t === null) t = setTimeout(() => end(null), timeout);
            t0 = setTimeout(() => end(null), hard);
        }
        return got;
    }

    async _all(check, sid, data, o) {
        const idle = o.idleMs || 4000, replies = new Map(), waiting = new Set();
        let end, t = null, t0 = null, over = false, sent = false;
        const got = new Promise((resolve) => { end = (cut) => { if (over) return; over = true; clearTimeout(t); clearTimeout(t0); this.bus.removeListener('frame', on); resolve({ replies, cut: !!cut, waiting: Array.from(waiting) }); }; });
        const kick = (ms) => { clearTimeout(t); t = setTimeout(() => end(false), ms); };
        const on = (f) => {
            if (!sent || !answers(f.uds, sid)) return;
            if (isPending(f.uds, sid)) { waiting.add(f.ecu); kick(PENDING_MS); return; }
            if (f.uds[0] !== 0x7F && o.accept && !o.accept(f.uds)) return;
            waiting.delete(f.ecu);
            const first = !replies.has(f.ecu);
            if (first) replies.set(f.ecu, []);
            replies.get(f.ecu).push(f.uds);
            if (first && o.onReply) { try { o.onReply(f.ecu, replies.size); } catch (e) { /* the page's own matter */ } }
            kick(waiting.size ? PENDING_MS : idle);
        };
        this.bus.on('frame', on);
        const before = () => { sent = false; clearTimeout(t); t = null; return o.before ? o.before() : undefined; };
        const mark = (tg, s, b) => { check(tg, s, b); sent = true; };
        try { await this._send(mark, ALL, sid, data, before); } catch (e) { end(true); throw e; }
        if (!over) {
            if (t === null) kick(idle + 2000);              // the first answers can take a moment
            t0 = setTimeout(() => end(true), o.maxMs || 25000);
        }
        return got;
    }
}

module.exports = { Uds, ALL, TESTER, IFACE, INSTANCE, GRACE_MS, hex, answers, linkError };
