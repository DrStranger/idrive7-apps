'use strict';
/**
 * cams_remote.js - the speed cameras as the app Cat Link decides them (0.46.0), with the face of cams.js for what draws them (cams_show.js):
 * status(), view(), checkNow(), retryPos(). It draws nothing and knows no base, no position and no server.
 *
 *   const r = new CamsRemote({ speed: () => km/h | null });
 *   r.status()   { v, seq, on, cam, sec, speed } of /dev/shm/cat-link/cams.json, made anew member by member; without a fresh one no camera
 *   r.fresh()    a file of the last TTL_MS is there; r.ready(): and Cat Link has a base and a position; r.seen(): { why } of it, or null
 *
 * cams.json: the head of shm_box.js and { cam, sec, why, n }: cam and sec as cams.js status() gives them, without cc; why: null | 'pos' | 'base' |
 * 'off' | 'law'; n: the counts of cams.js view(). Written on a change (at most 4 times a second) and at least once a second, so silence is a
 * dead writer: then nothing is drawn, and the card «КАМЕРЫ НЕ РАБОТАЮТ» comes by its own rule (20 km/h for a minute).
 * The speed is the car's own here (the tones go by it), and the metres go on by it for as long as the file is old. Plain Node 8.
 */
const path = require('path');
const { BoxIn, base } = require('./shm_box');

const TTL_MS = 1500;
const KINDS = ['fixed', 'red', 'section', 'zone', 'mobile'], WHYS = ['pos', 'base', 'off', 'law'];
const COUNTS = ['warned', 'passed', 'lost', 'parallel', 'routeDrop'];
const num = (x, lo, hi) => (typeof x === 'number' && isFinite(x) && x >= lo && x <= hi ? x : null);
const plain = (o) => !!o && typeof o === 'object' && !Array.isArray(o);

/** One camera ahead or round us, or null when it is not one. */
function camOf(c) {
    if (!plain(c) || KINDS.indexOf(c.kind) < 0 || (c.phase !== 'ahead' && c.phase !== 'in')) return null;
    if ((c.phase === 'in') !== (c.kind === 'mobile') && c.kind !== 'zone') return null;
    const m = num(c.m, 0, 20000);
    if (c.phase === 'ahead' && m === null) return null;
    return { kind: c.kind, phase: c.phase, m, warn: num(c.warn, 0, 5000) || 0, lim: num(c.lim, 5, 250), len: num(c.len, 0, 200000), unofficial: c.unofficial === true,
        drS: num(c.drS, 0, 3600) || 0, cc: '', n: num(c.n, 0, 1e6) || 0 };
}
/** The section we are in, or null. */
function secOf(s) {
    if (!plain(s) || s.phase !== 'in' || (s.ticket !== true && num(s.left, 0, 200000) === null)) return null;
    return { phase: 'in', left: num(s.left, 0, 200000), len: num(s.len, 0, 200000), avg: num(s.avg, 0, 400), ticket: s.ticket === true, sinceS: num(s.sinceS, 0, 86400),
        lim: num(s.lim, 5, 250), unofficial: s.unofficial === true, drS: num(s.drS, 0, 3600) || 0, cc: '', n: num(s.n, 0, 1e6) || 0 };
}
function countsOf(n) {
    const o = plain(n) ? n : {}, k = plain(o.kinds) ? o.kinds : {}, out = { kinds: {} };
    COUNTS.forEach((x) => { out[x] = num(o[x], 0, 1e9) || 0; });
    KINDS.forEach((x) => { out.kinds[x] = num(k[x], 0, 1e9) || 0; });
    return out;
}

class CamsRemote {
    /** o: speed(); tests: base, mono, uptime, boot. */
    constructor(o) {
        this.speed = o.speed;
        this.box = new BoxIn({ app: 'cat_link', dir: path.join(o.base || base(), 'cat-link'), name: 'cams', ttl: TTL_MS, mono: o.mono, uptime: o.uptime, boot: o.boot });
        this.seq = 0; this.was = '';
        this.got = null;                // the file now, made anew
        this.counts = countsOf(null);   // the last ones: a drive's line goes by their difference
    }
    _read() {
        const r = this.box.read();
        if (r.state !== 'ok') return null;
        if (!r.same || !this.got) {
            const o = r.obj;
            this.got = { cam: camOf(o.cam), sec: secOf(o.sec), why: WHYS.indexOf(o.why) >= 0 ? o.why : null };
            this.counts = countsOf(o.n);
        }
        return { got: this.got, age: Math.max(0, r.age) };
    }
    fresh() { return !!this._read(); }
    ready() { const r = this._read(); return !!r && r.got.why === null; }
    seen() { const r = this._read(); return r ? { why: r.got.why } : null; }
    status() {
        const r = this._read(), key = r ? JSON.stringify([r.got.cam, r.got.sec]) : '';
        if (key !== this.was) { this.was = key; this.seq++; }
        let v = null;
        try { v = num(this.speed(), 0, 400); } catch (e) { v = null; }
        const gone = r && v !== null ? v / 3.6 * r.age / 1000 : 0;
        const cam = r && r.got.cam, sec = r && r.got.sec;
        return { v: 1, seq: this.seq, on: true, speed: v,
            cam: cam ? Object.assign({}, cam, { m: cam.m === null ? null : Math.max(0, cam.m - gone) }) : null,
            sec: sec ? Object.assign({}, sec, { left: sec.left === null ? null : Math.max(0, sec.left - gone) }) : null };
    }
    /** What cams_show.js and the page ask of cams.js view(). */
    view() {
        const r = this._read(), why = r ? r.got.why : 'pos';
        return { on: true, started: true, broken: false, link: true, fresh: !!r, why, pos: { state: why === 'pos' ? 'absent' : 'ok', joined: false }, data: { src: why === 'base' ? 'none' : 'link', rows: 0, countries: 0 },
            dl: { state: 'off', why: null, canCheck: false }, countries: [], counts: this.counts };
    }
    checkNow() { return 'off'; }
    retryPos() { return false; }
}

CamsRemote.TTL_MS = TTL_MS;
module.exports = CamsRemote;
