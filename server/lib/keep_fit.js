'use strict';
/**
 * keep_fit.js - would a server take this file of an archive? One answer for both ways (server/KEEP.md): keep_in.js refuses by it, keep_out.js puts what it would
 * refuse into the archive's folder unread/ and says so beforehand. Whoever changes a rule changes it here, for both.
 *
 *   new Scale().on(rel, size)  -> { why, add(bytes), end() }: one file, in the order of the archive. add() and end() give `why` back: null | { why: 'big', rule, max }
 *                                 rule: 'size' over the biggest of its kind, 'heavy' would fill the memory by itself, 'held' together with those before it
 *   opens(rel)                 is it a kind that has to be what it says (fits)? A trip.json, an info.json of RaceBox: a start opens them unasked
 *   fits(rel, value)           ... and is this one? value: the parsed JSON, or null
 *   weightOf(bytes)            what a JSON takes in memory, about (checks)
 *
 * A JSON is judged by what it is in memory, not by its length: 3 bytes of "[]," are some 40 there, one letter that is not Latin makes a whole text twice as
 * long, and the container has 256 MB. Counted while it goes by, roughly and mostly too much: the text and the values, and for every list, object, value and name what V8
 * takes for one at the worst (tools/keep_check.js section 11 measures it). One file at most HEAVY; HELD: all that the receiver may hold at once.
 */
const T = require('./trips');

const KiB = 1024, MiB = 1024 * KiB;
const FILE_MAX = 64 * MiB, HEAVY = 64 * MiB, HELD = 64 * MiB;
/**
 * The biggest file of each kind: what the server itself writes with room to spare, or what it reads of one at the most. held: it lies in memory while the
 * receiver runs, together with the others; the rest are opened one by one.
 * (A full minute's summary is some 20 KiB, one of an hour 1 MiB; a trip.json of 25 000 minutes 6 MiB; 1000 papers some 400 KiB.)
 */
const KINDS = [
    [/^cars\/[^/]+\/trips\/[^/]+\/trip\.json$/, 8 * MiB, false],
    [/^cars\/[^/]+\/trips\/[^/]+\/seg\/[^/]+\.json$/, 2 * MiB, false],
    [/^papers\/index\.json$/, 8 * MiB, true], [/^papers\/me\.json$/, MiB, true], [/^papers\/[^/]+\.json$/, 8 * MiB, true],
    [/^reports\/prices_seen\.json$/, 4 * KiB, true], [/^reports\/bmw_faults\.json$/, 256 * KiB, true],
    [/^reports\/[^/]+\/(wheels|prices|state|records)\.json$/, 4 * MiB, true], [/^reports\/[^/]+\/(index|health|tyres)\.json$/, 32 * MiB, true], [/^reports\/[^/]+\/[^/]+\.json$/, 4 * MiB, false],
    [/^faults\/[^/]+\.json$/, 512 * KiB, true],
    [/^racebox\/[^/]+\/[^/]+\/info\.json$/, 256 * KiB, true], [/^racebox\/[^/]+\/[^/]+\/summary\.json$/, 8 * MiB, false],
    [/^dash\/.*\.json$/, 256 * KiB, false],
    [/^cams\/in\/settings\.json$/, MiB, true], [/^cams\/in\/manual\.json$/, 4 * MiB, true], [/^cams\/in\/marks\.json$/, 16 * MiB, true],
    [/^mine\.json$/, 256 * KiB, true],
    // the archive's own two
    [/^settings\.json$/, 64 * KiB, false], [/^keys\.json$/, 8 * MiB, false]
];
const TRIP = KINDS[0][0], INFO = /^racebox\/[^/]+\/([^/]+)\/info\.json$/;
const LATER = /^unread\//;                    // plain bytes that nobody opens: only the disk is their limit
const obj = (v) => !!v && typeof v === 'object' && !Array.isArray(v), isN = (v) => Number.isSafeInteger(v) && v >= 0, isNum = (v) => typeof v === 'number' && Number.isFinite(v), isTime = (v) => isNum(v) && Math.abs(v) <= 8.64e15;

const COST = new Uint8Array(256);
COST[0x5b] = 40; COST[0x7b] = 64; COST[0x2c] = 16; COST[0x3a] = 40; COST[0x22] = 8;            // [ { , : "
/** n: the letters, more: what their lists and values cost, wide: is one of them (or an escaped one) not Latin? */
function count(s, b) {
    let n = s.n, more = s.more, wide = s.wide;
    for (let i = 0; i < b.length; i++) {
        const c = b[i];
        if (c >= 0x80) { wide = true; if (c < 0xc0) continue; }
        else if (c === 0x5c) wide = true;
        n++;
        more += COST[c];
    }
    s.n = n; s.more = more; s.wide = wide;
}
// (each letter twice: in the text while it is opened, and in the values)
const weight = (s) => s.more + s.n * (s.wide ? 4 : 2);
function weightOf(b) { const s = { n: 0, more: 0, wide: false }; count(s, b); return weight(s); }

const no = (rule, max) => ({ why: 'big', rule, max });

class Scale {
    constructor() { this.held = 0; }

    on(rel, size) {
        const me = this, kind = LATER.test(rel) ? null : KINDS.find((k) => k[0].test(rel)), max = LATER.test(rel) ? Infinity : kind ? kind[1] : FILE_MAX, s = { n: 0, more: 0, wide: false };
        return {
            why: size > max ? no('size', max) : null,
            json: !!kind,
            add(b) {
                if (!kind || this.why) return this.why;
                count(s, b);
                const w = weight(s);
                if (w > HEAVY) this.why = no('heavy', HEAVY); else if (kind[2] && me.held + w > HELD) this.why = no('held', HELD);
                return this.why;
            },
            end() { if (kind && kind[2] && !this.why) me.held += weight(s); return this.why; }
        };
    }
}

/** Can the store and the pages work with this trip.json? What it names becomes a path (store.js segPath). */
function tripFits(t, car, trip) {
    const all = (o, is) => obj(o) && Object.keys(o).every((k) => is(o[k]));
    if (!obj(t) || t.v !== 1 || t.car !== car || t.trip !== trip || !Array.isArray(t.segs) || t.segs.length > 100000 || !isN(t.bytes)) return false;
    if (!t.segs.every((s) => obj(s) && isN(s.seq) && s.seq <= 999999 && (s.variants === undefined || isN(s.variants)))) return false;
    if (!all(t.max, isNum) || !all(t.min, isNum) || (t.n !== undefined && !all(t.n, isNum)) || !obj(t.gps_m)) return false;
    try { const v = T.tripView(t); return Number.isFinite(v.sortKey) && isN(v.bytes); } catch (e) { return false; }
}

const opens = (rel) => TRIP.test(rel) || INFO.test(rel);
function fits(rel, v) {
    if (TRIP.test(rel)) { const p = rel.split('/'); return tripFits(v, p[1], p[3]); }
    const r = INFO.exec(rel);
    // (a RaceBox file may tell parts of a millisecond, and racebox.js keeps them)
    return !r || (obj(v) && v.v === 1 && v.id === r[1] && isTime(v.t0) && isTime(v.t1) && typeof v.name === 'string');
}

module.exports = { Scale, opens, fits, weightOf, tripFits, FILE_MAX, HEAVY, HELD, KINDS };
