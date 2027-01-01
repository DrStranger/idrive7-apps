'use strict';
/**
 * trips.js - what the receiver derives from the segments it keeps:
 *
 *  - segSummary(parsed): at upload, from one parsed segment, the small summary kept in its seg/SSSSSS.json (API.md
 *    "Storage"): meta, per-column n/min/max/last, distance by the speed, moving time, a 1 s min/max series of every
 *    numeric column (coarser, with its `step` in s, when it would be over CELLS_MAX), the GPS points (one per second
 *    at most, only real samples by the 'fresh' mask; at most GPS_MAX), a G-G histogram.
 *    The trip page reads only these files, never the rows, so memory stays the same for a 3 h trip as for 3 min.
 *  - emptyTrip / tripMerge / tripVariant: trip.json, the trip's derived summary, updated per segment (or rebuilt from the seg/*.json: store.js).
 *  - tripView: what the pages show (start, duration, missing segments, the clock).
 *  - bootSpans / copies: which trips of a car are the same drive recorded twice.
 *  - offFor: the utc back-fill (a segment written before the car's clock was set takes its offset from the nearest
 *    segment of the same trip and boot whose clock was set).
 *  - writeCsv / writeGpx: the whole trip, streamed; no minute of it is ever in memory whole (seg_read.js).
 */
const zlib = require('zlib');
const util = require('util');
const F = require('./format');
const { unpacking, downloads, big, roomy, honest } = require('./turn');
const Seg = require('./seg_read');
const S = require('./shape');

const gunzip = util.promisify(zlib.gunzip);

const SERIES_MAX = 4000;        // seconds of one segment in its series, at most (a broken mono_ms never makes a huge array)
const CELLS_MAX = 16384;        // buckets x numeric columns of one segment: over it a bucket is longer than 1 s (a car's minute of 125 columns: 7500)
const GPS_MAX = 2000;           // GPS points of one segment and source: over it every second one goes
const GG_RANGE = 1.5;           // the G-G grid spans -1.5 .. +1.5 g ...
const GG_N = 40;                // ... in 40 x 40 cells
const MOVING_KMH = 3;
const GAP_MS = 1000;            // rows further apart than this are a gap for the distance and the moving time
const MAX_GPS_MPS = 200;        // GPS jumps faster than this are dropped
const NAMES_MAX = 512;          // the columns that a trip counts: every minute may bring others (a car has some hundred, always the same). One limit for all of it: trip.json, what the minutes' summaries
                                // have together (fitNames), what a page draws of them (svg.js Fold), and what an archive may bring (keep_fit.js)
const AHEAD_MS = 86400000;      // a segment or a trip that begins later than it came by more than this has a clock that is wrong (clockOk, tripView)

const isNum = (v) => typeof v === 'number' && isFinite(v);

/** The kind of a header column: 'lead' (utc_ms, mono_ms, fresh), 'num', 'text' or 'auto' (a column added later). */
function kindOf(name, j) {
    if (j < F.LEAD_COLS.length) return 'lead';
    const c = F.BY_KEY[name];
    if (!c) return 'auto';
    return c.type === 'text' ? 'text' : 'num';
}

function validLatLon(lat, lon) {
    return lat !== null && lon !== null && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && !(lat === 0 && lon === 0);
}

/** Great-circle distance in metres. */
function haversine(lat1, lon1, lat2, lon2) {
    const R = 6371008.8, rad = Math.PI / 180;
    const dLat = (lat2 - lat1) * rad, dLon = (lon2 - lon1) * rad;
    const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

/**
 * segSummary(parsed, info) -> the seg/SSSSSS.json object. parsed: rec_format.parseSegment's result (ok). info: { seq,
 * variant (null or 8 hex), sha, bytes, received, by (the app that sent it) }. Cat Clusters is not named (`by` is only there for another app).
 */
function segSummary(p, info) {
    const cols = p.cols, rows = p.rows, meta = p.meta;
    const W = cols.length;
    const kinds = cols.map(kindOf);
    const idx = (k) => cols.indexOf(k);
    const iSpeed = idx('speed_kmh'), iLat = idx('lat'), iLon = idx('lon'), iAlt = idx('alt_m');
    const iGLat = idx('gnss_lat'), iGLon = idx('gnss_lon'), iGx = idx('g_lat'), iGy = idx('g_long');
    const bit = (j) => j - F.LEAD_COLS.length;         // fresh bit of header column j
    const stats = Object.create(null);                 // (a column may be called «constructor»)
    const ser = Object.create(null);
    let mono0 = null, mono1 = null, utc0 = null, utc1 = null, monoMin = Infinity, monoMax = -Infinity;
    rows.forEach((r) => {
        const m = Number(r[1]);
        if (mono0 === null) mono0 = m;
        mono1 = m;
        if (m < monoMin) monoMin = m;
        if (m > monoMax) monoMax = m;
        if (r[0] !== '') { const u = Number(r[0]); if (utc0 === null) utc0 = u; utc1 = u; }
    });
    const b0 = Math.floor(monoMin / 1000);
    const secs = Math.max(1, Math.min(SERIES_MAX, Math.floor(monoMax / 1000) - b0 + 1));
    const step = Math.max(1, Math.ceil(secs * kinds.filter((k) => k === 'num' || k === 'auto').length / CELLS_MAX));      // s in a bucket
    const nb = Math.ceil(secs / step);
    let dist = 0, moving = 0, prevM = null, prevV = null, hasSpeed = false;
    const gps = { pos: [], gnss: [] };
    const gpsM = { pos: 0, gnss: 0 };
    const lastPt = { pos: null, gnss: null };
    const jumps = { pos: 0, gnss: 0 };
    const gg = {};
    let ggN = 0;
    // one GPS sample: taken when its 'fresh' bit is set (a file without the mask: when it changed), one per second
    const gpsPoint = (src, r, iA, iB, m, b) => {
        const fresh = r[2];
        const lat = F.cellNumber(r[iA]), lon = F.cellNumber(r[iB]);
        const lp = lastPt[src];
        const take = fresh === '' ? (!lp || lp[1] !== lat || lp[2] !== lon) : (F.freshHas(fresh, bit(iA)) || F.freshHas(fresh, bit(iB)));
        if (!take || !validLatLon(lat, lon)) return;
        const pt = [m, lat, lon, src === 'pos' && iAlt >= 0 ? F.cellNumber(r[iAlt]) : null, iSpeed >= 0 ? F.cellNumber(r[iSpeed]) : null];
        if (lp) {
            const d = haversine(lp[1], lp[2], lat, lon);
            const dt = (m - lp[0]) / 1000;
            if (dt > 0 && d / dt > MAX_GPS_MPS) {
                // a jump: dropped, unless the last point was the odd one (three jumps in a row: start again from here)
                if (++jumps[src] < 3) return;
            } else gpsM[src] += d;
        }
        jumps[src] = 0;
        lastPt[src] = pt;
        const arr = gps[src];
        if (arr.length && Math.floor(arr[arr.length - 1][0] / 1000) === b) arr[arr.length - 1] = pt;
        else arr.push(pt);
    };
    for (let ri = 0; ri < rows.length; ri++) {
        const r = rows[ri];
        const m = Number(r[1]);
        const b = Math.floor(m / 1000);
        const bi = Math.min(nb - 1, Math.max(0, Math.floor((b - b0) / step)));
        for (let j = F.LEAD_COLS.length; j < W; j++) {
            const s = r[j];
            if (s === '') continue;
            const k = cols[j];
            let kind = kinds[j];
            let v = null;
            if (kind === 'num' || kind === 'auto') {
                v = F.cellNumber(s);
                if (v === null && kind === 'num') continue;
                if (v === null) kind = 'text';
            }
            let st = stats[k];
            if (!st) st = stats[k] = kind === 'text' ? { n: 0, last: null } : { n: 0, min: null, max: null, last: null };
            st.n++;
            if (kind === 'text' || !('min' in st)) { st.last = s; continue; }
            st.last = v;
            if (st.min === null || v < st.min) st.min = v;
            if (st.max === null || v > st.max) st.max = v;
            let sr = ser[k];
            if (!sr) { sr = ser[k] = { lo: new Array(nb).fill(null), hi: new Array(nb).fill(null) }; }
            if (sr.lo[bi] === null || v < sr.lo[bi]) sr.lo[bi] = v;
            if (sr.hi[bi] === null || v > sr.hi[bi]) sr.hi[bi] = v;
        }
        if (iSpeed >= 0) {
            const v = F.cellNumber(r[iSpeed]);
            if (v !== null) {
                hasSpeed = true;
                if (prevV !== null) {
                    const dt = m - prevM;
                    if (dt > 0 && dt <= GAP_MS) {
                        const avg = (v + prevV) / 2;
                        dist += Math.max(0, avg) / 3.6 * dt / 1000;
                        if (avg > MOVING_KMH) moving += dt;
                    }
                }
                prevM = m; prevV = v;
            } else { prevM = null; prevV = null; }
        }
        if (iLat >= 0 && iLon >= 0) gpsPoint('pos', r, iLat, iLon, m, b);
        if (iGLat >= 0 && iGLon >= 0) gpsPoint('gnss', r, iGLat, iGLon, m, b);
        if (iGx >= 0 && iGy >= 0) {
            const fresh = r[2];
            if (fresh === '' || F.freshHas(fresh, bit(iGx)) || F.freshHas(fresh, bit(iGy))) {
                const x = F.cellNumber(r[iGx]), y = F.cellNumber(r[iGy]);
                if (x !== null && y !== null) {
                    const cx = Math.max(0, Math.min(GG_N - 1, Math.floor((x + GG_RANGE) / (2 * GG_RANGE) * GG_N)));
                    const cy = Math.max(0, Math.min(GG_N - 1, Math.floor((y + GG_RANGE) / (2 * GG_RANGE) * GG_N)));
                    const key = String(cy * GG_N + cx);
                    gg[key] = (gg[key] || 0) + 1;
                    ggN++;
                }
            }
        }
    }
    ['pos', 'gnss'].forEach((src) => { while (gps[src].length > GPS_MAX) gps[src] = gps[src].filter((pt, i, a) => i % 2 === 0 || i === a.length - 1); });
    // the series, compact: {v} when every bucket's min is its max, else {lo, hi}
    const c = Object.create(null);
    Object.keys(ser).forEach((k) => {
        const sr = ser[k];
        let same = true;
        for (let i = 0; i < nb; i++) if (sr.lo[i] !== sr.hi[i]) { same = false; break; }
        c[k] = same ? { v: sr.lo } : { lo: sr.lo, hi: sr.hi };
    });
    return Object.assign({
        v: 1,
        seq: info.seq,
        variant: info.variant || null,
        sha: info.sha,
        bytes: info.bytes,
        received: info.received,
        meta: {
            n: meta.n, final: meta.final, why: meta.why, app: meta.app, node: meta.node, boot: meta.boot, clock: meta.clock,
            off_ms: meta.off_ms, tz_min: meta.tz_min, mono0: meta.mono0, mono1: meta.mono1, rows: meta.rows, cols: meta.cols,
            lost: meta.lost, upd: meta.upd
        },
        cols,
        rows: rows.length,
        mono0, mono1, utc0, utc1,
        warnings: p.warnings,
        stats,
        dist_m: Math.round(dist * 10) / 10,
        moving_ms: moving,
        has_speed: hasSpeed,
        gps_m: { pos: Math.round(gpsM.pos * 10) / 10, gnss: Math.round(gpsM.gnss * 10) / 10 },
        series: step > 1 ? { b0, nb, step, c } : { b0, nb, c },
        gps_n: { pos: gps.pos.length, gnss: gps.gnss.length },
        gps,
        gg,
        gg_n: ggN
    }, info.by && info.by !== 'cat-clusters' ? { by: info.by } : {});
}

/**
 * A minute's summary with no more names than its trip still counts: `have` (trip.json's n) and those that are new, up to NAMES_MAX of both. -> the same one, or another without the
 * rest. The minute itself keeps every column that it came with (its .csv.gz).
 */
function fitNames(s, have) {
    const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k), all = namesOf(s);
    let left = NAMES_MAX - Object.keys(have).length;
    const over = new Set(all.filter((k) => !own(have, k) && --left < 0)), rest = (o) => { const x = Object.create(null); Object.keys(o).forEach((k) => { if (!over.has(k)) x[k] = o[k]; }); return x; };
    return over.size ? Object.assign({}, s, { stats: rest(s.stats || {}) }, s.series ? { series: Object.assign({}, s.series, { c: rest(s.series.c) }) } : {}) : s;
}
/** The columns of a minute of which its summary says something. */
const namesOf = (s) => Array.from(new Set(Object.keys(s.stats || {}).concat(Object.keys(s.series && s.series.c || {}))));

/* ---------------- trip.json ---------------- */

function emptyTrip(car, trip) {
    return {
        v: 1, car, trip, segs: [], extra_cols: [], rows: 0, bytes: 0, dist_m: 0, moving_ms: 0, gps_m: { pos: 0, gnss: 0 }, has_speed: false,
        gps_pos: 0, gps_gnss: 0, max: {}, min: {}, n: {}, app: null, node: null, tz_min: null, lost: 0,
        received_first: null, received_last: null, warn: 0, ver: 0
    };
}

/** The trip's line for one primary segment. */
function segEntry(s, filesBytes) {
    return {
        seq: s.seq, rows: s.rows, bytes: filesBytes, gz: s.bytes, mono0: s.mono0, mono1: s.mono1, utc0: s.utc0,
        off_ms: s.meta.clock === 'ok' ? s.meta.off_ms : null, clock: s.meta.clock, boot: s.meta.boot, final: s.meta.final,
        why: s.meta.why, lost: s.meta.lost, received: s.received, variants: 0, warn: (s.warnings || []).length,
        dist_m: s.dist_m, moving_ms: s.moving_ms
    };
}

/**
 * Adds a primary segment's summary to trip (mutated and returned). filesBytes: its .csv.gz + .json on disk. Variants
 * go through tripVariant. Primary segments never change once stored, so the maxima, sums and counts merge exactly.
 */
function tripMerge(trip, s, filesBytes) {
    const e = segEntry(s, filesBytes);
    let i = trip.segs.length;                       // (nearly always the last)
    while (i > 0 && trip.segs[i - 1].seq >= s.seq) i--;
    if (i < trip.segs.length && trip.segs[i].seq === s.seq) return trip;   // already in (a rebuild after a crash)
    trip.segs.splice(i, 0, e);
    trip.rows += s.rows;
    trip.bytes += filesBytes;
    trip.dist_m = Math.round((trip.dist_m + s.dist_m) * 10) / 10;
    trip.moving_ms += s.moving_ms;
    trip.gps_m = { pos: Math.round((trip.gps_m.pos + s.gps_m.pos) * 10) / 10, gnss: Math.round((trip.gps_m.gnss + s.gps_m.gnss) * 10) / 10 };
    trip.has_speed = trip.has_speed || s.has_speed;
    trip.gps_pos += s.gps_n.pos;
    trip.gps_gnss += s.gps_n.gnss;
    trip.lost = Math.max(trip.lost, s.meta.lost || 0);
    trip.warn += e.warn;
    let names = Object.keys(trip.n).length;
    Object.keys(s.stats).forEach((k) => {
        const st = s.stats[k], own = (o) => Object.prototype.hasOwnProperty.call(o, k);
        if (!own(trip.n) && ++names > NAMES_MAX) return;
        trip.n[k] = (own(trip.n) ? trip.n[k] : 0) + st.n;
        if (isNum(st.max)) trip.max[k] = own(trip.max) ? Math.max(trip.max[k], st.max) : st.max;
        if (isNum(st.min)) trip.min[k] = own(trip.min) ? Math.min(trip.min[k], st.min) : st.min;
    });
    s.cols.forEach((c, j) => {
        if (j >= F.LEAD_COLS.length && !F.BY_KEY[c] && trip.extra_cols.length < NAMES_MAX && trip.extra_cols.indexOf(c) < 0) trip.extra_cols.push(c);
    });
    trip.extra_cols.sort();
    const last = trip.segs[trip.segs.length - 1];
    if (last.seq === s.seq) { trip.app = s.meta.app; trip.node = s.meta.node; trip.tz_min = s.meta.tz_min; if (s.by) trip.by = s.by; else delete trip.by; }
    if (trip.received_first === null || s.received < trip.received_first) trip.received_first = s.received;
    if (trip.received_last === null || s.received > trip.received_last) trip.received_last = s.received;
    trip.ver++;
    return trip;
}

/** A variant of seq arrived (filesBytes on disk). */
function tripVariant(trip, seq, filesBytes) {
    const e = trip.segs.find((x) => x.seq === seq);
    if (e) { e.variants++; e.bytes += filesBytes; }
    trip.bytes += filesBytes;
    trip.ver++;
    return trip;
}

/**
 * Was the car's clock set when it wrote this segment? A segment that begins more than a day after it came here was written by a wrong clock,
 * which is as good as none: a trip of the year 2999 would be the newest for ever.
 */
function clockOk(s) {
    return s.clock === 'ok' && isNum(s.off_ms) && !(isNum(s.mono0) && isNum(s.received) && s.mono0 + s.off_ms > s.received + AHEAD_MS);
}

/**
 * The offset (utc - mono, ms) for segment i of segs (sorted by seq): its own when its clock was set (clockOk), else the nearest
 * segment's of the same boot whose clock was set (the earlier one on a tie); null when there is none.
 */
function offFor(segs, i) {
    const s = segs[i];
    if (!s) return null;
    if (clockOk(s)) return s.off_ms;
    let best = null, bestD = Infinity;
    for (let j = 0; j < segs.length; j++) {
        const o = segs[j];
        if (j === i || !clockOk(o) || o.boot !== s.boot) continue;
        const d = Math.abs(o.seq - s.seq);
        if (d < bestD) { bestD = d; best = o.off_ms; }
    }
    return best;
}

/** Seq gaps: [[from, to], ...] between 0 and the last seq. */
function missing(segs) {
    const out = [];
    let expect = 0;
    segs.forEach((s) => {
        if (s.seq > expect) out.push([expect, s.seq - 1]);
        expect = Math.max(expect, s.seq + 1);
    });
    return out;
}

/** What the pages show of a trip. */
function tripView(t) {
    const segs = t.segs;
    const first = segs[0], last = segs[segs.length - 1];
    const off0 = first ? offFor(segs, 0) : null;
    const offN = last ? offFor(segs, segs.length - 1) : null;
    const ahead = (ms) => isNum(t.received_last) && ms > t.received_last + AHEAD_MS;            // no trip begins after it came: the car's clock was wrong, and its time is not known
    let start = first && isNum(off0) && isNum(first.mono0) ? Math.round(first.mono0 + off0) : null;
    let end = last && isNum(offN) && isNum(last.mono1) ? Math.round(last.mono1 + offN) : null;
    if (start !== null && ahead(start)) { start = null; end = null; } else if (end !== null && ahead(end)) end = null;
    const gpsDist = t.gps_pos > 0 ? t.gps_m.pos : t.gps_m.gnss;
    const by = t.by ? { by: t.by } : {};
    const allOk = segs.every(clockOk);
    const anyOk = segs.some(clockOk);
    return Object.assign({
        car: t.car, trip: t.trip, start, end,
        duration_ms: first && last && isNum(first.mono0) && isNum(last.mono1) ? Math.max(0, last.mono1 - first.mono0) : 0,
        dist_m: t.has_speed ? t.dist_m : gpsDist,
        dist_src: t.has_speed ? 'speed' : (gpsDist > 0 ? 'gps' : null),
        moving_ms: t.moving_ms,
        segs: segs.length,
        missing: missing(segs),
        final: !!(last && last.final),
        clock: allOk ? 'ok' : anyOk ? 'partial' : 'unset',
        timeKnown: start !== null,
        bytes: t.bytes, rows: t.rows, lost: t.lost, warn: t.warn,
        variants: segs.reduce((a, s) => a + s.variants, 0),
        max: t.max, min: t.min, n: t.n,
        app: t.app, node: t.node,
        received_first: t.received_first, received_last: t.received_last,
        sortKey: start !== null ? start : (t.received_first || 0)
    }, by);
}

/** The highest values that the list of the trips shows (pages.js, ui_web.js): all else of them is in trip.json, which each trip's own page opens. */
const LIST_KEYS = ['speed_kmh', 'rpm', 'boost_fes_kpa', 'boost_dme_kpa', 'oil_temp_c', 'coolant_temp_c', 'gearbox_oil_temp_c'];
/** tripView() as it lies in memory for every trip there is: without the hundred columns' numbers. */
function listView(t) {
    const v = tripView(t), max = {};
    LIST_KEYS.forEach((k) => { if (isNum(v.max[k])) max[k] = v.max[k]; });
    delete v.min;
    delete v.n;
    return Object.assign(v, { max });
}

/* ---------------- is this a file of ours? (keep_fit.js, and every start) ---------------- */

const N = S.whole(0, Number.MAX_SAFE_INTEGER), NOTE = S.opt(S.str(64)), COL = (k) => F.COL_RE.test(k), MONO = S.opt((v) => S.num(v) && v >= 0 && v <= F.NUM_LIMIT);
const OFF = S.opt((v) => S.num(v) && Math.abs(v) <= F.NUM_LIMIT), SEQ = S.whole(0, F.MAX_SEQ), LOST = S.whole(0, 1e9), PAIR = S.obj({ pos: S.num, gnss: S.num }), HOW = S.num;
const ENTRY = S.obj({ seq: SEQ, mono0: MONO, mono1: MONO, clock: S.is('ok', 'unset') }, {
    rows: N, bytes: N, gz: N, utc0: OFF, off_ms: OFF, boot: NOTE, final: S.yes, why: NOTE, lost: S.opt(LOST), received: S.time, variants: S.whole(0, 1000), warn: N, dist_m: HOW, moving_ms: HOW
});
const TRIP = S.obj({ segs: S.list(ENTRY, 100000), bytes: N, rows: N, dist_m: HOW, moving_ms: HOW, gps_m: PAIR, max: S.dict(S.num, NAMES_MAX, COL), min: S.dict(S.num, NAMES_MAX, COL) }, {
    extra_cols: S.list(S.str(48, F.COL_RE), NAMES_MAX), has_speed: S.yes, gps_pos: N, gps_gnss: N, n: S.dict(N, NAMES_MAX, COL), app: NOTE, node: NOTE, by: S.str(32), tz_min: S.opt(S.whole(-840, 840)), lost: LOST,
    received_first: S.opt(S.time), received_last: S.opt(S.time), warn: N, ver: N
});
/** A trip.json that this store could have written for this trip: the bounds of tripMerge() and of what a minute may say of itself (shared/rec_format.js). */
const tripSound = (t, car, trip) => S.isObj(t) && t.v === 1 && t.car === car && t.trip === trip && TRIP(t) && t.segs.every((s, i) => !i || s.seq > t.segs[i - 1].seq);

const CELL = S.opt((v) => S.num(v)), SERIES = S.list(CELL, SERIES_MAX), POINTS = S.list(S.point(5), SERIES_MAX * 9), MORE = F.DEFAULTS.maxCols;
const SUM = S.obj({ rows: N, mono0: MONO, mono1: MONO, dist_m: HOW, moving_ms: HOW, gps_m: PAIR, series: S.obj({ b0: S.num, nb: S.whole(1, SERIES_MAX), c: S.dict(S.or(S.obj({ v: SERIES }), S.obj({ lo: SERIES, hi: SERIES })), MORE, COL) }, { step: S.whole(1, SERIES_MAX) }) }, {
    sha: S.str(64, /^[0-9a-f]{64}$/), bytes: N, received: S.time, cols: S.list(S.str(48, F.COL_RE), MORE), utc0: OFF, utc1: OFF, warnings: S.list(S.isObj, 1000), has_speed: S.yes, gps_n: S.obj({ pos: N, gnss: N }),
    stats: S.dict(S.obj({ n: N }, { min: CELL, max: CELL, last: S.or(CELL, S.str(200)) }), MORE, COL), gps: S.obj({ pos: POINTS, gnss: POINTS }), gg: S.dict(N, GG_N * GG_N, /^\d{1,4}$/), gg_n: N, by: S.str(32)
});
/** What a minute says of itself, by the check that every upload goes through. (null: the upload left it out or it was not to be used; the check says so each time, and it is stored so) */
function metaSound(m, seq) {
    if (!S.isObj(m)) return false;
    const r = F.parseMeta('#catrec ' + JSON.stringify(Object.assign({}, m, { v: F.VERSION, car: 'car', trip: 'aaaaaa', seq, runs: [] })));
    return r.ok && r.warnings.every((w) => w.code === 'meta' && m[w.col] === null);
}
/** A seg/SSSSSS.json that segSummary() could have made for this minute. */
const segSound = (s, seq, variant) => S.isObj(s) && s.v === 1 && s.seq === seq && (s.variant || null) === variant && SUM(s) && metaSound(s.meta, seq);

/** What one trip takes in memory as long as the receiver runs (store.js index), about: its view, its holes and its stretches. */
const heldBy = (view, spans) => 3000 + 120 * view.missing.length + spans.reduce((a, x) => a + 300 + 120 * x.parts.length, 0);

const CLOCK_MS = 600000;        // two apps read one clock: at one moment of one boot their offsets (utc - mono) cannot be further apart
const HOLE_MS = 5000;           // the segments of a trip follow each other within a row or two; more than this between them was not recorded
const COPY_PART = 0.8;          // a copy: this much of it at least is in the longer ones too
/**
 * [{ boot, parts: [[from, to]], len, lo, hi }]: which stretches of which boot's own clock (mono_ms) a trip really has, a hole left open, how long they
 * are together, and between which offsets its wall clock was (null: never set). boot '': the segments that do not know theirs, never compared.
 */
function bootSpans(segs) {
    const m = new Map();
    segs.forEach((s) => {
        if (!isNum(s.mono0) || !isNum(s.mono1)) return;
        const boot = typeof s.boot === 'string' ? s.boot : '';
        let x = m.get(boot);
        if (!x) m.set(boot, x = { boot, parts: [], len: 0, lo: null, hi: null });
        if (s.mono1 >= s.mono0) x.parts.push([s.mono0, s.mono1]);
        if (s.clock === 'ok' && isNum(s.off_ms)) { x.lo = x.lo === null ? s.off_ms : Math.min(x.lo, s.off_ms); x.hi = x.hi === null ? s.off_ms : Math.max(x.hi, s.off_ms); }
    });
    m.forEach((x) => {
        const out = [];
        x.parts.sort((a, b) => a[0] - b[0]).forEach((p) => { const l = out[out.length - 1]; if (l && p[0] - l[1] <= HOLE_MS) l[1] = Math.max(l[1], p[1]); else out.push(p); });
        x.parts = out;
        x.len = lenOf(out);
    });
    return Array.from(m.values());
}
const lenOf = (parts) => parts.reduce((a, p) => a + p[1] - p[0], 0);
const sameClock = (x, y) => x.lo === null || y.lo === null || (x.lo - y.hi <= CLOCK_MS && y.lo - x.hi <= CLOCK_MS);
/** What is left of parts without those of off (both by time). */
function without(parts, off) {
    const out = [];
    parts.forEach(([from, to]) => {
        let at = from;
        for (const [f, t] of off) {
            if (t <= at) continue;
            if (f >= to) break;
            if (f > at) out.push([at, f]);
            at = Math.max(at, t);
        }
        if (at < to) out.push([at, to]);
    });
    return out;
}

/**
 * The copies among one car's trips: [{ trip, view, spans }] -> Map(trip -> the trip counted instead). A trip nearly all of which (COPY_PART) other apps
 * recorded too is a copy, of the one that has the most of it. From the longest on, by what was recorded and not from end to end, so no copy is of a
 * copy. Two that share less both count: the minutes that one alone has are not lost, those that both have are counted twice.
 */
function copies(list) {
    const out = new Map(), kept = new Map(), rows = (e) => e.view.rows || 0, first = (e) => e.view.received_first || 0;
    list.map((e) => ({ e, len: e.spans.reduce((a, x) => a + x.len, 0) })).filter((x) => x.len > 0)
        .sort((a, b) => b.len - a.len || rows(b.e) - rows(a.e) || first(a.e) - first(b.e) || (a.e.trip < b.e.trip ? -1 : 1))
        .forEach(({ e, len }) => {
            const has = new Map();                   // a longer trip -> how much of this one it has
            let left = 0;
            e.spans.forEach((x) => {
                let rest = x.parts;
                // (only trips of one boot can meet: the others are not looked at)
                if (x.boot) (kept.get(x.boot) || []).forEach((k) => {
                    if (!sameClock(k.span, x)) return;
                    const n = x.len - lenOf(without(x.parts, k.span.parts));
                    if (n > 0) { has.set(k.trip, (has.get(k.trip) || 0) + n); rest = without(rest, k.span.parts); }
                });
                left += lenOf(rest);
            });
            if (has.size && len - left >= len * COPY_PART) { out.set(e.trip, Array.from(has).reduce((a, b) => (b[1] > a[1] ? b : a))[0]); return; }
            e.spans.forEach((x) => { if (x.boot) { if (!kept.has(x.boot)) kept.set(x.boot, []); kept.get(x.boot).push({ trip: e.trip, span: x }); } });
        });
    return out;
}

/* ---------------- time in RECV_TZ ---------------- */

/** A formatter for one time zone: local parts of a utc ms. The zone's offset is looked up once per minute. */
function tzClock(tz) {
    const dtf = new Intl.DateTimeFormat('en-US', {
        timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit'
    });
    const utc = tz === 'UTC' || tz === 'Etc/UTC';
    let key = null, off = 0;
    function offset(ms) {
        if (utc) return 0;
        const k = Math.floor(ms / 60000);
        if (k === key) return off;
        const p = {};
        dtf.formatToParts(new Date(k * 60000)).forEach((x) => { p[x.type] = x.value; });
        const local = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour) % 24, Number(p.minute), Number(p.second));
        key = k; off = local - k * 60000;
        return off;
    }
    const pad = (n, w) => { let s = String(n); while (s.length < w) s = '0' + s; return s; };
    /** 'YYYY-MM-DD HH:MM:SS.mmm' (sep: the decimal sign before the ms). */
    function stamp(ms, sep) {
        const d = new Date(ms + offset(ms));
        return pad(d.getUTCFullYear(), 4) + '-' + pad(d.getUTCMonth() + 1, 2) + '-' + pad(d.getUTCDate(), 2) + ' ' +
            pad(d.getUTCHours(), 2) + ':' + pad(d.getUTCMinutes(), 2) + ':' + pad(d.getUTCSeconds(), 2) + (sep || '.') + pad(d.getUTCMilliseconds(), 3);
    }
    /** { y, mo, d, h, mi, s } local. */
    function parts(ms) {
        const d = new Date(ms + offset(ms));
        return { y: d.getUTCFullYear(), mo: d.getUTCMonth() + 1, d: d.getUTCDate(), h: d.getUTCHours(), mi: d.getUTCMinutes(), s: d.getUTCSeconds() };
    }
    /** The moment the local day y-mo-d (any d: 0 is the day before the 1st) comes to h:mi; an hour the clocks skip: the first moment after it. */
    function at(y, mo, d, h, mi) {
        const wall = Date.UTC(y, mo - 1, d, h || 0, mi || 0), day = 86400000;
        const a = wall - offset(wall - day), b = wall - offset(wall + day);
        const good = [a, b].filter((t) => t + offset(t) === wall);
        return good.length ? Math.min.apply(null, good) : a;
    }
    return { offset, stamp, parts, at, pad };
}

/* ---------------- streaming ---------------- */

const READ_IDLE_MS = 120000;            // somebody who takes nothing of his download for so long is gone
/** Writes text, waiting for 'drain' when the socket's buffer is full. False once the client is gone, or has read nothing for READ_IDLE_MS (his download then breaks off). */
function write(res, text) {
    if (res.destroyed || res.writableEnded) return Promise.resolve(false);
    if (res.write(text)) return Promise.resolve(true);
    return new Promise((resolve) => {
        const timer = setTimeout(() => { res.destroy(); done(false); }, READ_IDLE_MS);
        const done = (v) => { clearTimeout(timer); res.removeListener('drain', onDrain); res.removeListener('close', onClose); resolve(v); };
        const onDrain = () => done(true);
        const onClose = () => done(false);
        res.on('drain', onDrain);
        res.on('close', onClose);
    });
}

/**
 * rec_format parseSegment of a whole minute, but for one of more than MINUTE_CELLS cells, rows x columns, which is refused as too_big before it is parsed. A cell takes some
 * 32 bytes once it is, so the 4.6 million that 36000 rows of 128 columns are would fill the server's whole heap (server/Dockerfile) and end it, however small the file. A
 * car's own minute has 77 000 at the most. A stored one with more stays where it is: no report counts it, a download gives it piece by piece (eachPiece).
 */
const MINUTE_CELLS = 1e6;
function parseWhole(text, opts) {
    return cellsOf(text) > MINUTE_CELLS ? { ok: false, error: 'too_big', errors: [{ code: 'too_big' }], warnings: [], meta: null, cols: [], rows: [] } : F.parseSegment(text, opts);
}
/** Rows x columns of a minute's bytes, by its header. 0 for more rows or columns than the format has: the parser says that itself, and makes no cells of them. */
function cellsOf(text) {
    if (!Buffer.isBuffer(text)) return 0;
    const meta = text.indexOf(10), head = meta < 0 ? -1 : text.indexOf(10, meta + 1);
    let cols = 1, rows = 0;
    for (let i = meta + 1; i < head; i++) if (text[i] === 44) cols++;
    for (let i = head; i >= 0 && i < text.length - 1; i = text.indexOf(10, i + 1)) rows++;
    return rows > F.DEFAULTS.maxRows || cols > F.DEFAULTS.maxCols ? 0 : rows * cols;
}

/**
 * rec_format parseSegment, plus runsSent: whether the meta line itself held "runs" (a list or not). Cat Clusters 0.31
 * and later always write it, an empty list too; older apps never: their segments get the report's own search of the
 * runs (report_calc.js). cleanMeta gives runs [] either way, so this looks at the line as sent. Never throws.
 */
function parseSeg(input, opts) {
    const p = parseWhole(input, opts);
    if (p && p.ok) p.runsSent = metaHas(input, 'runs');
    return p;
}

/** The raw meta JSON (the first line, at most 8 KiB as parseSegment allows) has its own key k. */
function metaHas(input, k) {
    try {
        let line;
        if (Buffer.isBuffer(input)) {
            const nl = input.indexOf(10);
            line = input.toString('utf8', 0, Math.min(nl < 0 ? input.length : nl, F.DEFAULTS.maxLine + 1));
        } else if (typeof input === 'string') {
            const nl = input.indexOf('\n');
            line = input.slice(0, Math.min(nl < 0 ? input.length : nl, F.DEFAULTS.maxLine + 1));
        } else return false;
        if (line.slice(0, 8) !== '#catrec ') return false;
        const raw = JSON.parse(line.slice(8));
        return !!raw && typeof raw === 'object' && !Array.isArray(raw) && Object.prototype.hasOwnProperty.call(raw, k);
    } catch (e) { return false; }
}

/**
 * Each primary segment of the trip, parsed (parseSeg), in seq order: fn(parsed, entry, off) per segment. readGz(seq)
 * -> Buffer. A segment that can no longer be read or parsed is skipped. Stops when fn returns false. Each is unpacked
 * in its turn (turn.js), and fn is a part of the turn: nothing else is unpacked while somebody has the rows. So fn waits
 * for no client: a download goes by eachPiece(). -> false when it was stopped, else true.
 */
async function eachSegment(t, readGz, unzipMax, fn) {
    for (let i = 0; i < t.segs.length; i++) {
        const e = t.segs[i];
        const off = offFor(t.segs, i);
        const gz = await Promise.resolve(e.seq).then(readGz).catch(() => null);
        if (!gz) continue;
        const did = await unpacking.run(async () => {
            let q = null;
            try {
                const text = await gunzip(gz, { maxOutputLength: unzipMax });
                q = honest(gz, text) ? parseSeg(text, { maxBytes: unzipMax }) : null;
            } catch (err) { q = null; }
            if (!q || !q.ok) return null;
            return { go: await fn(q, e, off) };
        }, big(gz));
        if (did && did.go === false) return false;
    }
    return true;
}

/**
 * The same for a download, which takes as long as its reader does: textOf(piece, entry, off, first) makes the text of some rows after the others (seg_read.js) and is no
 * async function; send(text) is waited for with nothing else in memory. So what it holds is small whatever a minute weighs. They go one at a time, a minute of each in turn (turn.js Gate). openGz(seq) -> a readable of its file, or a Buffer. Each segment is read to its end before the first of
 * its rows goes out: one that is damaged is left out whole, as above. A disk that cannot be read now throws: the answer breaks off, it never only looks whole.
 */
async function eachPiece(t, openGz, unzipMax, textOf, send) {
    for (let i = 0; i < t.segs.length; i++) {
        const e = t.segs[i], off = offFor(t.segs, i);
        let first = true;
        const go = (p) => { const text = textOf(p, e, off, first); first = false; return text ? downloads.slow(send(text)) : undefined; };
        await downloads.take();
        try { if (await Seg.whole(await openGz(e.seq), unzipMax) && !(await Seg.pieces(await openGz(e.seq), unzipMax, go))) return false; } finally { downloads.give(); }
    }
    return true;
}

/**
 * The same for the work on a RaceBox file (racebox_merge.js), which writes to the disk and waits for no reader: fn(piece, entry, off, first) per piece, and its promise
 * is waited for; false ends it. A minute's place for each segment (turn.js). One that can no longer be read or parsed is skipped, as in eachSegment().
 * -> false when it was stopped, else true.
 */
async function eachPart(t, readGz, unzipMax, fn) {
    for (let i = 0; i < t.segs.length; i++) {
        const e = t.segs[i], off = offFor(t.segs, i), gz = await Promise.resolve(e.seq).then(readGz).catch(() => null);
        let first = true;
        const go = (p) => { const f = first; first = false; return fn(p, e, off, f); };
        if (gz && !(await roomy(async () => !(await Seg.whole(gz, unzipMax)) || Seg.pieces(gz, unzipMax, go)))) return false;
    }
    return true;
}

/**
 * The merged CSV of a trip: header utc_ms,time,mono_ms,fresh, then every format-1 column in order, then the trip's
 * later (unknown) columns sorted by name. utc_ms is back-filled (offFor); time is the local time in RECV_TZ; 'fresh'
 * is the car's mask, re-numbered for this header when a segment's own header differs. excel: ';' separators, decimal
 * commas, a UTF-8 BOM, CRLF, and 'fresh' as 0x<hex> (bare, Excel reads 00000000000000e5 as 0E+5 and an all-digit
 * mask as a number: the bits would be lost; int(s, 16) and Excel's HEX2BIN take the 0x form).
 */
async function writeCsv(res, t, openGz, opts) {
    const excel = !!opts.excel;
    const clock = tzClock(opts.tz);
    const SEP = excel ? ';' : ',';
    const EOL = excel ? '\r\n' : '\n';
    const dataCols = F.KEYS.concat(t.extra_cols || []);
    const head = ['utc_ms', 'time', 'mono_ms', 'fresh'].concat(dataCols);
    const numCol = dataCols.map((k) => !F.BY_KEY[k] || F.BY_KEY[k].type !== 'text');
    const fileHead = F.LEAD_COLS.concat(dataCols).join(',');
    if (!(await write(res, (excel ? '﻿' : '') + head.join(SEP) + EOL))) return false;
    const alive = await eachPiece(t, openGz, opts.unzipMax, (p, e, off) => {
        let buf = '';
        const same = p.cols.join(',') === fileHead;
        const map = dataCols.map((k) => p.cols.indexOf(k));           // header column of each merged column, or -1
        const nIn = p.cols.length - F.LEAD_COLS.length;
        for (let ri = 0; ri < p.rows.length; ri++) {
            const r = p.rows[ri];
            const mono = Number(r[1]);
            let utc = r[0] === '' ? (isNum(off) ? Math.round(mono + off) : null) : Number(r[0]);
            const time = utc === null ? '' : clock.stamp(utc, excel ? ',' : '.');
            let fresh = r[2];
            let cells;
            if (same) cells = r.slice(F.LEAD_COLS.length);
            else {
                cells = map.map((j) => (j >= 0 ? r[j] : ''));
                if (fresh !== '') {
                    const bits = F.freshBits(fresh, nIn);
                    fresh = F.freshHex(map.map((j) => (j >= 0 ? bits[j - F.LEAD_COLS.length] : false)), dataCols.length);
                }
            }
            if (excel) {
                cells = cells.map((s, j) => (numCol[j] && s.indexOf('.') >= 0 && F.NUM_RE.test(s) ? s.replace('.', ',') : s));
                if (fresh !== '') fresh = '0x' + fresh;
            }
            buf += (utc === null ? '' : String(utc)) + SEP + time + SEP + r[1] + SEP + fresh + SEP + cells.join(SEP) + EOL;
        }
        return buf;
    }, (text) => write(res, text));
    if (alive) res.end();
    return alive;
}

/**
 * The GPX track: the car's position (Positioning lat/lon) when the trip has it, else the GNSS one. A point for each
 * row whose 'fresh' bit says the position really came then (a segment without the mask: when it changed); a new
 * <trkseg> after a missing segment.
 */
async function writeGpx(res, t, openGz, opts) {
    const pos = t.gps_pos > 0;
    const kLat = pos ? 'lat' : 'gnss_lat', kLon = pos ? 'lon' : 'gnss_lon';
    const name = String(t.car) + ' ' + String(t.trip);
    const top = '<?xml version="1.0" encoding="UTF-8"?>\n' +
        '<gpx version="1.1" creator="Cat Clusters receiver" xmlns="http://www.topografix.com/GPX/1/1">\n' +
        '<trk><name>' + name + '</name>\n<trkseg>\n';
    let prevSeq = null, lastLat = null, lastLon = null;
    if (!(await write(res, top))) return false;
    const alive = await eachPiece(t, openGz, opts.unzipMax, (p, e, off, first) => {
        let buf = '';
        const iLat = p.cols.indexOf(kLat), iLon = p.cols.indexOf(kLon), iAlt = pos ? p.cols.indexOf('alt_m') : -1;
        if (iLat < 0 || iLon < 0) { prevSeq = e.seq; return ''; }
        if (first && prevSeq !== null && e.seq !== prevSeq + 1) buf += '</trkseg>\n<trkseg>\n';
        prevSeq = e.seq;
        const bLat = iLat - F.LEAD_COLS.length, bLon = iLon - F.LEAD_COLS.length;
        for (let ri = 0; ri < p.rows.length; ri++) {
            const r = p.rows[ri];
            const lat = F.cellNumber(r[iLat]), lon = F.cellNumber(r[iLon]);
            if (!validLatLon(lat, lon)) continue;
            const fresh = r[2];
            const take = fresh === '' ? (lat !== lastLat || lon !== lastLon) : (F.freshHas(fresh, bLat) || F.freshHas(fresh, bLon));
            if (!take) continue;
            lastLat = lat; lastLon = lon;
            const mono = Number(r[1]);
            const utc = r[0] === '' ? (isNum(off) ? Math.round(mono + off) : null) : Number(r[0]);
            const alt = iAlt >= 0 ? F.cellNumber(r[iAlt]) : null;
            buf += '<trkpt lat="' + r[iLat] + '" lon="' + r[iLon] + '">' + (alt !== null ? '<ele>' + r[iAlt] + '</ele>' : '') +
                (utc !== null ? '<time>' + new Date(utc).toISOString() + '</time>' : '') + '</trkpt>\n';
        }
        return buf;
    }, (text) => write(res, text));
    if (!alive || !(await write(res, '</trkseg>\n</trk>\n</gpx>\n'))) return false;
    res.end();
    return true;
}

module.exports = {
    segSummary, emptyTrip, tripMerge, tripVariant, offFor, missing, tripView, listView, bootSpans, tripSound, segSound, heldBy, NAMES_MAX, namesOf, fitNames, copies, tzClock, haversine,
    validLatLon, writeCsv, writeGpx, eachSegment, eachPart, parseSeg, parseWhole, MINUTE_CELLS, GG_N, GG_RANGE, write
};
