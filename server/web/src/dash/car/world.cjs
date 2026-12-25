'use strict';
/**
 * world.cjs - what the car's own code finds round it when it runs outside the car: a clock that goes only as far as
 * it is told to, the timers on that clock, and the few names of Node it uses (process, Buffer).
 *
 * Why a clock of our own. The engine (shared/hud.js) reads Date.now() and process.hrtime() and works on setInterval.
 * In the editor a drive is played, stopped, wound back and drawn as one still picture for a card; and the check
 * tools/dash_stage_check.js plays the same drive twice, in Node and in the bundle, and wants the same bytes. Both
 * need time to be an input. So nothing here looks at the real clock.
 *
 * Several engines may live on one page (the big picture and the one that draws the cards), each with its own clock.
 * The car's modules are loaded once and see one Date, so the clock in use is a switch: use(clock, fn) runs fn on that
 * clock. The last one used stays, for a promise's continuation that comes after fn has returned.
 *
 * On the page the car's files get these names as arguments (vite-car.js wraps them); in the check they are put over
 * Node's own globals before the files are read. ES2017, no dependencies, the same file on both sides.
 */

/** A clock with its timers. now: ms since 1970, moved only by advance(). */
class Clock {
    constructor(now) {
        this.now = now;
        this.start = now - 100000;  // "up" for a while already: 0 means "never" to the car's code
        this.timers = new Map();      // id -> { id, due, seq, every, fn, args }
        this.seq = 0;
    }

    add(fn, ms, args, every) {
        const wait = typeof ms === 'number' && ms > 0 ? ms : 0;
        const id = ++this.seq;
        this.timers.set(id, { id, due: this.now + wait, seq: id, every: every ? Math.max(1, wait) : 0, fn, args });
        return id;
    }

    /** The timer due first, no later than `until`; of two due together the one set first (Node's own order). */
    _next(until) {
        let best = null;
        this.timers.forEach((t) => {
            if (t.due <= until && (!best || t.due < best.due || (t.due === best.due && t.seq < best.seq))) best = t;
        });
        return best;
    }

    /** Lets `ms` go by: every timer due on the way runs at its own time. */
    advance(ms) {
        const until = this.now + Math.max(0, ms);
        for (let guard = 0; guard < 200000; guard++) {
            const t = this._next(until);
            if (!t) break;
            this.now = Math.max(this.now, t.due);
            if (t.every) { t.due += t.every; t.seq = ++this.seq; } else this.timers.delete(t.id);
            t.fn.apply(null, t.args);
        }
        this.now = until;
    }

    clear() { this.timers.clear(); }
}

let current = new Clock(0);
/** Runs fn on `clock` (see the top) and gives back what it gave. */
function use(clock, fn) {
    current = clock;
    return fn();
}

/** The car's Date: no arguments (or now()) is the clock in use, everything else is the real Date's. */
const Real = Date;
class CarDate extends Real {
    constructor(...a) { if (a.length) super(...a); else super(current.now); }
    static now() { return Math.floor(current.now); }
}

/** A timer handle that can be asked not to hold the process, as Node's can (the car's code calls unref()). */
class Handle {
    constructor(clock, id) { this.clock = clock; this.id = id; }
    unref() { return this; }
    ref() { return this; }
}
const later = (every) => (fn, ms, ...args) => { const c = current; return new Handle(c, c.add(fn, ms, args, every)); };
const setTimeoutCar = later(false), setIntervalCar = later(true);
const setImmediateCar = (fn, ...args) => { const c = current; return new Handle(c, c.add(fn, 0, args, false)); };
const drop = (h) => { if (h instanceof Handle) h.clock.timers.delete(h.id); };

/** process: the clock's hrtime, no environment, nothing to exit. */
function hrtime(prev) {
    const ms = current.now - current.start, s = Math.floor(ms / 1000), n = Math.round((ms - s * 1000) * 1e6);
    if (!prev) return [s, n];
    let ds = s - prev[0], dn = n - prev[1];
    if (dn < 0) { ds -= 1; dn += 1e9; }
    return [ds, dn];
}
const processCar = {
    env: {}, pid: 1, platform: 'linux', version: 'v8.16.2', versions: { node: '8.16.2' }, argv: [],
    hrtime, uptime: () => (current.now - current.start) / 1000,
    cwd: () => '/', on() { return processCar; }, once() { return processCar; }, nextTick: (fn, ...a) => { setImmediateCar(fn, ...a); },
    memoryUsage: () => ({ rss: 0, heapTotal: 0, heapUsed: 0, external: 0 }),
};

/* ---------- Buffer: the part of Node's the drawing code uses ---------- */

const B64 = new Uint8Array(256).fill(255);
'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'.split('').forEach((c, i) => { B64[c.charCodeAt(0)] = i; });
B64[45] = 62; B64[95] = 63;           // the URL alphabet's - and _, which Node takes too

function fromBase64(s) {
    let n = s.length;
    while (n > 0 && B64[s.charCodeAt(n - 1)] === 255) n--;
    const out = new Buf(Math.floor(n * 3 / 4));
    let o = 0, acc = 0, bits = 0;
    for (let i = 0; i < n; i++) {
        const v = B64[s.charCodeAt(i) & 255];
        if (v === 255) continue;          // a line break
        acc = (acc << 6) | v; bits += 6;
        if (bits >= 8) { bits -= 8; out[o++] = (acc >> bits) & 255; acc &= (1 << bits) - 1; }
    }
    return o === out.length ? out : out.subarray(0, o);
}

/** A Uint8Array with Node's names: slice() is a view, copy() and concat() copy. */
class Buf extends Uint8Array {
    static alloc(n, fill) { const b = new Buf(n); if (fill) b.fill(fill); return b; }
    static allocUnsafe(n) { return new Buf(n); }
    static isBuffer(b) { return b instanceof Buf; }
    static byteLength(s) { return new TextEncoder().encode(String(s)).length; }
    static concat(list, total) {
        const n = total === undefined ? list.reduce((a, b) => a + b.length, 0) : total, out = new Buf(n);
        let at = 0;
        list.forEach((b) => { const part = at + b.length > n ? b.subarray(0, n - at) : b; out.set(part, at); at += part.length; });
        return out;
    }
    static from(v, enc, len) {
        if (typeof v === 'string') {
            if (enc === 'base64') return fromBase64(v);
            if (enc === 'latin1' || enc === 'ascii' || enc === 'binary') { const b = new Buf(v.length); for (let i = 0; i < v.length; i++) b[i] = v.charCodeAt(i) & 255; return b; }
            const u = new TextEncoder().encode(v);
            return new Buf(u.buffer, u.byteOffset, u.length);
        }
        if (v instanceof ArrayBuffer) return new Buf(v, enc || 0, len === undefined ? v.byteLength - (enc || 0) : len);
        const b = new Buf(v.length);
        b.set(v);
        return b;
    }
    copy(to, at, from, end) {
        const a = at || 0, s = from || 0, e = Math.min(end === undefined ? this.length : end, this.length, s + to.length - a);
        if (e <= s) return 0;
        to.set(this.subarray(s, e), a);
        return e - s;
    }
    slice(a, b) { return this.subarray(a, b); }
    equals(o) {
        if (o.length !== this.length) return false;
        for (let i = 0; i < o.length; i++) if (o[i] !== this[i]) return false;
        return true;
    }
    /** -1, 0 or 1: this one's bytes a..b against o's c..d, Node's order of arguments. */
    compare(o, c, d, a, b) {
        const x = this, i0 = a || 0, i1 = b === undefined ? x.length : b, j0 = c || 0, j1 = d === undefined ? o.length : d;
        for (let i = i0, j = j0; i < i1 && j < j1; i++, j++) if (x[i] !== o[j]) return x[i] < o[j] ? -1 : 1;
        return i1 - i0 === j1 - j0 ? 0 : i1 - i0 < j1 - j0 ? -1 : 1;
    }
    readUInt16BE(i) { return (this[i] << 8) | this[i + 1]; }
    writeUInt32BE(v, i) { this[i] = v >>> 24; this[i + 1] = v >>> 16; this[i + 2] = v >>> 8; this[i + 3] = v; return i + 4; }
    toString(enc, a, b) {
        const part = a === undefined && b === undefined ? this : this.subarray(a || 0, b);
        if (enc === 'latin1' || enc === 'ascii' || enc === 'binary') { let s = ''; for (let i = 0; i < part.length; i++) s += String.fromCharCode(part[i]); return s; }
        return new TextDecoder().decode(part);
    }
}

module.exports = {
    Clock, use, clock: () => current,
    Date: CarDate, setTimeout: setTimeoutCar, setInterval: setIntervalCar, setImmediate: setImmediateCar,
    clearTimeout: drop, clearInterval: drop, clearImmediate: drop, process: processCar, Buffer: Buf,
};
