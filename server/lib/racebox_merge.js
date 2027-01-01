'use strict';
/**
 * racebox_merge.js - the car's rows under a RaceBox file's samples (server/RACEBOX.md): for every 25 Hz sample, the
 * car's values at that instant, by the trips' sync models (racebox_sync.js).
 *
 *   const M = require('./racebox_merge');
 *   M.carColumns(trips)                       -> the car's columns worth writing (keys of rec_format COLUMNS)
 *   await M.speedOf(t, readGz, unzipMax)      -> { [boot]: { n, mono, kmh, off, cut } }   the car's speed samples, per boot (cut: not all, SPEEDS_MAX)
 *   await M.join(rb, plan, keys, readGz, unzipMax, onSample, onFlush)
 *        plan: [{ t (trip.json), boots: { [boot]: model } }] in time order; readGz(t, seq) -> Buffer; onSample(i, vals | null) for every sample i
 *        of rb in order (vals: Float64Array of keys, NaN unknown, reused: copy what you keep); onFlush() -> Promise of
 *        false to stop (the client went away), awaited after every segment and every 2048 samples.
 *
 * The car's value at a sample: the fast columns (speed, revs, G, boost, torque) linear between the two rows around
 * it; the others the row before. No value further than 150 ms after the last row of a stretch, across rows more than
 * 1 s apart (the recorder paused, a segment lost) or between two trips. Rows are put on the RaceBox's time by their
 * boot's model (true utc = mono + off + a + b ppm), so a step of the head unit's wall clock changes nothing.
 * Node 20+; the segments are read one after the other, piece by piece (trips.js eachPart): a minute may unpack to 16 MiB.
 */
const F = require('./format');
const T = require('./trips');
const Y = require('./racebox_sync');

const ROW_GAP_MS = 1000;
const HOLD_MS = 150;
const EDGE_MS = 2000;                 // a segment ending this long before the file's first sample is still read
const SPEEDS_MAX = 1000000;           // speed samples of a trip that are compared: 27 h of driving without a stop at the car's 10 rows a second. A made-up trip may have any number
const FLUSH_EVERY = 2048;             // onFlush at least every 2048 samples (and after every segment)
const SKIP = new Set(['lat', 'lon', 'gnss_lat', 'gnss_lon', 'alt_m', 'heading_deg', 'gnss_heading_raw', 'gnss_speed_raw', 'gnss_height_raw',
    'gps_fix', 'gps_dr', 'vstate', 'odo_km', 'range_km', 'rev_max_rpm']);
const isNum = (v) => typeof v === 'number' && isFinite(v);

/** The car's numeric columns the trips have values of, in format order (no position, no text). */
function carColumns(trips) {
    return F.COLUMNS.filter((c) => c.type !== 'text' && !c.geo && c.group !== 'gps' && !SKIP.has(c.key) &&
        trips.some((t) => t && t.n && t.n[c.key] > 0)).map((c) => c.key);
}

/**
 * The car's speed samples of a trip, per boot: rows whose fresh bit says the speed came (else: when it changed), and
 * the first and last row of every segment with the value held (the speed comes on change only: standing still, the
 * last sample may be minutes old). No more than SPEEDS_MAX of a trip: they are all in memory at once.
 */
async function speedOf(t, readGz, unzipMax) {
    const out = {};
    let n = 0;
    let held = null;                    // the last row with a speed or without: the one after it says whether it ends its segment
    let at = null;                      // the boot that the last speeds went to
    const put = (x, end) => {
        if (!x || x.v === null) return;
        const g = x.g, m = x.m;
        if (!x.first && !end && (x.fresh === '' ? x.v === g.last : !F.freshHas(x.fresh, x.bit))) return;
        if (g.mono.length && m <= g.mono[g.mono.length - 1]) return;
        g.mono.push(m); g.kmh.push(x.v); g.last = x.v; n++; at = g;
    };
    await T.eachPart(t, readGz, unzipMax, (p, e, off, first) => {
        if (n >= SPEEDS_MAX) { at.cut = true; return false; }
        if (first) { put(held, true); held = null; }
        const iv = p.cols.indexOf('speed_kmh');
        if (iv < 0) return true;
        const bit = iv - F.LEAD_COLS.length;
        const key = String(e.boot);
        let g = out[key];
        if (!g) g = out[key] = { mono: [], kmh: [], off: null, last: null };
        if (g.off === null && isNum(off)) g.off = off;
        for (let ri = 0; ri < p.rows.length; ri++) {
            const r = p.rows[ri];
            put(held, false);
            held = { g, bit, v: F.cellNumber(r[iv]), fresh: r[2], m: Number(r[1]), first: first && ri === 0 };
        }
        return true;
    });
    put(held, true);
    const res = {};
    Object.keys(out).forEach((k) => {
        const g = out[k];
        res[k] = { n: g.mono.length, mono: Float64Array.from(g.mono), kmh: Float32Array.from(g.kmh), off: g.off, cut: !!g.cut };
    });
    return res;
}

/** The models that put rows on the RaceBox's time: only matched boots (not 'bad'). */
function usable(m) { return !!m && m.q !== 'bad' && isNum(m.off) && isNum(m.a) && isNum(m.b) && isNum(m.mref); }

async function join(rb, plan, keys, readGz, unzipMax, onSample, onFlush) {
    const nK = keys.length;
    const lin = keys.map((k) => !!F.BY_KEY[k] && F.BY_KEY[k].group === 'fast' && F.BY_KEY[k].type === 'num');
    const vals = new Float64Array(nK);
    const none = null;
    const u0 = rb.utc[0], u1 = rb.utc[rb.n - 1];
    let i = 0;
    let prev = null;                    // { U, v: Float64Array, trip }
    let spare = null;                   // the one before it, filled anew
    let stopped = false;

    function at(t, a, b) {
        if (a && b && a.trip === b.trip && b.U - a.U <= ROW_GAP_MS) {
            const w = b.U > a.U ? (t - a.U) / (b.U - a.U) : 0;
            for (let k = 0; k < nK; k++) {
                const x = a.v[k], y = b.v[k];
                vals[k] = lin[k] && x === x && y === y ? x + (y - x) * w : x;
            }
            return vals;
        }
        if (a && t - a.U <= HOLD_MS) { vals.set(a.v); return vals; }
        return none;
    }

    for (let ti = 0; ti < plan.length && !stopped; ti++) {
        const { t, boots } = plan[ti];
        const tripKey = t.car + '/' + t.trip;
        await T.eachPart({ segs: t.segs.filter((e) => {
            const m = boots[String(e.boot)];
            if (!usable(m)) return false;
            return Y.toUtc(m, e.mono1) >= u0 - EDGE_MS && Y.toUtc(m, e.mono0) <= u1 + EDGE_MS;
        }) }, (seq) => readGz(t, seq), unzipMax, async (p, e) => {
            const m = boots[String(e.boot)];
            const idx = keys.map((k) => p.cols.indexOf(k));
            for (const r of p.rows) {
                const U = Y.toUtc(m, Number(r[1]));
                if (prev && U <= prev.U) continue;
                const row = spare || { U: 0, v: new Float64Array(nK), trip: null }, v = row.v;
                for (let k = 0; k < nK; k++) {
                    const j = idx[k];
                    const x = j >= 0 ? F.cellNumber(r[j]) : null;
                    v[k] = x === null ? NaN : x;
                }
                row.U = U; row.trip = tripKey;
                while (i < rb.n && rb.utc[i] < U) {
                    onSample(i, at(rb.utc[i], prev, row));
                    i++;
                    // the samples before a trip's first row come out here all at once: hand them on as they go
                    if (i % FLUSH_EVERY === 0 && (await onFlush()) === false) { stopped = true; return false; }
                }
                spare = prev;
                prev = row;
            }
            if ((await onFlush()) === false) { stopped = true; return false; }
            return true;
        });
    }
    if (stopped) return false;
    while (i < rb.n) {
        onSample(i, at(rb.utc[i], prev, null));
        i++;
        if (i % FLUSH_EVERY === 0 && (await onFlush()) === false) return false;
    }
    return (await onFlush()) !== false;
}

module.exports = { carColumns, speedOf, join, usable, ROW_GAP_MS, HOLD_MS, SPEEDS_MAX };
