'use strict';
/**
 * report_check.js - checks part B of the owner's server (server/REPORTS.md): the trip reports, the runs, the tyres,
 * the records, the pages, the Telegram queue and the bridge (server/tg/main.js). Offline: the real receiver with its
 * real module on 127.0.0.1, segments made by the real shared/rec_format.js, a fake Bot API on 127.0.0.1; a network
 * fuse fails the run on any other host (and on any DNS lookup).
 *
 *   node tools/report_check.js [--verbose] [--only=1,2,7]
 *
 * One line per check ("ok", "FAIL", "info", "skip"), exit 1 on any failure, an uncaught exception, an unhandled
 * rejection or the 300 s watchdog. Temporary folders are removed at the end.
 *   1. Runs: 0-100 from standing (10 Hz with ±30 ms jitter, 43 Hz; the speed every row, on change only, without the
 *      fresh mask, with a sensor dead zone), 80-120 from below (also after holding 80 with the reading over and under
 *      it: from the last crossing), the cancels (a lift, over 20 s, a gap over 500 ms),
 *      standing under 1 s, a segment border, a hole in the seq, a low rate ('low'), implausible ones, the conditions.
 *   2. Reports through the receiver: the numbers as the trip's view; 'partial' after RECV_REPORT_WAIT_H (a virtual
 *      clock); a late segment: computed again, no second message; a variant: not computed again; nothing to do; the
 *      first pass waits (cfg.reportFirstMs), then the timer works; RECV_REPORT_WAIT_H out of range stops the start.
 *   3. Warnings: each one fires, none on a normal trip; their texts.
 *   4. Tyres: three trips low -> tyre_slow; two, recovered, another wheel, front/rear set apart, the front axle warmer:
 *      nothing; tyre_drop; the message line.
 *   5. Records and pages: /records, the trip page's box, /tg in every state (connecting too), the actions (same origin; another Origin
 *      403; Basic auth on every page and action), escaping; (0.41.0) the queue's ids and the words of the messages by BMW's data.
 *   6. The queue and the answers: one file per trip, the conditions (bridge off, then queued once it is on; no chat,
 *      short, old, silent), a
 *      crash between the queue and index.json (no second message), at most 50 files, answers.json, the message text.
 *   7. The bridge against a fake Bot API: no token (no request at all), Telegram out of reach (on, connecting), getMe,
 *      the offset across a restart, binding
 *      (right code, 5 wrong: burned, expired), commands only from the bound chat, sending (no link preview, silent),
 *      429 retry_after, 5xx doubling, 400 and 403 refused, 401 an hour of silence, 409 deleteWebhook, expired,
 *      unbinding; the receiver's queue sent end to end; among strangers (messages over 4 MiB, wrong codes, a block), groups, another
 *      program with the token, another bot's or chat's numbers, lower numbers of updates, a disk that refuses.
 *   8. Canaries: the token never in a log line of either process, in a file under data/ or on a page; the chat id and
 *      the binding code never in a log line.
 *   9. Memory: the report of a 3 h trip (180 segments) in a child process under a 40 MB heap.
 *  10. One writer: the bridge with tg/in read-only; the receiver's sweep, pages and actions with tg/out read-only; a paper from the phone
 *      app both ways (the bridge reads it out of tg/in/up, the receiver takes one in).
 *  11. Files from the bridge's side are not trusted: links, a FIFO, a huge file, a linked folder (srv review S-1, S-2).
 *  12. Log fields: Log.allow refuses none of the modules' names.
 *  13. (receiver 0.31.1) The car's own runs (meta.runs): taken as the car says (t, q, rate, gears; the rest of the
 *      conditions from the rows by mono, also from the segment before or none when its rows were lost); no search of
 *      the rows in segments with the car's list (an empty one too); the search (shared/runs.js itself: the same
 *      samples give what the car's timer gives) for old segments and refused lists (runs_bad, a report_runs warning);
 *      no doubles across a segment border (1 s window, per kind), none matched across boots; a stretch's first row,
 *      the trip's last row, lost first samples; the order (ok, the car's own, faster) for the best, the records and the
 *      tens; the word «машина» in the message and on the pages; a report of receiver 0.31.0 computed again once; after
 *      the update the reports of 0.31.0 before any newer trip, oldest first (no record over 0.31.0's estimates).
 *  14. (receiver 0.34.0) The drive modes: the time in each (the row before's mode; across a segment border, not across
 *      a hole, a recorder pause or another boot; a stalled tick counts), wire numbers as names, none for 0 and 61..63,
 *      an empty or missing column: none, at most 32 codes; the Russian names, unknown codes as they came; the shares
 *      (whole, summing to 100, «<1%»); the trip page's line, the runs' «Режим / КПП» and /records in Russian, the
 *      trip's JSON (/ui/api/trip: report.modes, the runs' mode); an older report or none: no line; markup escaped.
 *  16. (receiver 0.36.0) A refuel's own message: late, waiting for the trips before it, the bridge or a chat, once; again when it
 *      expired in the queue; the update from 0.35.0 and 0.34; a gauge still climbing, or low after a stand, end to end.
 *  17. (receiver 0.37.0) The engine's time and the summaries (lib/car_sum.js): engine_ms, idle_ms; weeks and months in RECV_TZ over the
 *      clocks' change and the year's end; the kilometres and litres of a period; the words; when one goes, waits, never twice; the update from calculation 5.
 *  15. (receiver 0.35.0) The car's history (health.json, lib/car_health.js): the pressure at 20 °C (the mean over the rows
 *      at speed, impossible readings refused), the odometer and the level at both ends (another boot too); a tyre
 *      against its own habit (a slow puncture said once a step, a pumped tyre starts again, a drop never does, all of
 *      them at once, two at once), tyre_slow by the habit; refuels and tanks, with a gauge that is slow, high or low; the words; the reports, messages, trip
 *      page, /car and /ui/api/car; the update from calculation 3: the same facts again, not one message, the records as
 *      they were, a trip right after the update without a false refuel, old reports without the fields; a deleted trip,
 *      a trip that comes in between, two cars, 1000 trips; a crash at each of a trip's last writes; old reports made again keep their words.
 *  18. (receiver 0.37.0) The owner's price for a refuel: what is a price; the refuel it is put to (a reply, a reply to the answer, none,
 *      a late trip that took it over, two cars), the texts, the currencies, «Состояние»; once over crashes and lost files; the bridge.
 *  19. (receiver 0.37.0) «Сменил колёса»: the four habits begin anew at a mark and what was said is over, a mark after the last
 *      trip, a set without sensors, the partner rule on the same wheels only; the button now or before a trip, twice, moved, taken
 *      back, refused; the older reports corrected and back again, never a message; cut short by a crash; not while a report is
 *      computed; both pages' data.
 * Node 20 or later (the server runs Node 24).
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const https = require('https');
const dns = require('dns');
const net = require('net');
const zlib = require('zlib');
const crypto = require('crypto');
const childProcess = require('child_process');

/* ---------------- the network fuse: nothing but 127.0.0.1 ---------------- */

const NET_BAD = [];
function hostOf(a) {
    try {
        if (typeof a === 'string') return new URL(a).hostname;
        if (a instanceof URL) return a.hostname;
        if (a && typeof a === 'object') return a.hostname || a.host || 'localhost';
    } catch (e) { return '?'; }
    return 'localhost';
}
const LOCAL = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);
function fuse(mod, name) {
    const orig = mod[name];
    mod[name] = function (a) {
        const h = String(hostOf(a)).replace(/:\d+$/, '');
        if (!LOCAL.has(h)) { NET_BAD.push(name + ' ' + h); const e = new Error('network fuse'); e.code = 'EFUSE'; throw e; }
        return orig.apply(this, arguments);
    };
}
fuse(http, 'request'); fuse(http, 'get'); fuse(https, 'request'); fuse(https, 'get');
const dnsLookup = dns.lookup;
dns.lookup = function (h) {
    if (!LOCAL.has(String(h))) { NET_BAD.push('dns ' + h); const cb = arguments[arguments.length - 1]; if (typeof cb === 'function') process.nextTick(() => cb(Object.assign(new Error('network fuse'), { code: 'EFUSE' }))); return {}; }
    return dnsLookup.apply(this, arguments);
};

const ROOT = path.resolve(__dirname, '..');
const F = require(path.join(ROOT, 'shared', 'rec_format.js'));
const R = require(path.join(ROOT, 'server', 'receiver.js'));
const RC = require(path.join(__dirname, 'receiver_check.js'));
const C = require(path.join(ROOT, 'server', 'lib', 'report_calc.js'));
const T = require(path.join(ROOT, 'server', 'lib', 'trips.js'));
const CarRuns = require(path.join(ROOT, 'shared', 'runs.js'));
const X = require(path.join(ROOT, 'server', 'lib', 'report_text.js'));
const Health = require(path.join(ROOT, 'server', 'lib', 'car_health.js'));
const Sum = require(path.join(ROOT, 'server', 'lib', 'car_sum.js'));
const Price = require(path.join(ROOT, 'server', 'lib', 'fuel_price.js'));
const Pay = require(path.join(ROOT, 'server', 'lib', 'report_price.js'));
const W = require(path.join(ROOT, 'server', 'lib', 'report_web.js'));
const P = require(path.join(ROOT, 'server', 'lib', 'report_pages.js'));
const IO = require(path.join(ROOT, 'server', 'lib', 'report_io.js'));
const RS = require(path.join(ROOT, 'server', 'lib', 'report_store.js'));
const Log = require(path.join(ROOT, 'server', 'lib', 'log.js'));
const TG = require(path.join(ROOT, 'server', 'tg', 'main.js'));
const VERBOSE = process.argv.indexOf('--verbose') >= 0;
const ONLY = (() => { const a = process.argv.find((x) => x.indexOf('--only=') === 0); return a ? new Set(a.slice(7).split(',').map(Number)) : null; })();
const want = (n) => !ONLY || ONLY.has(n);

let failed = 0, passed = 0;
function ok(cond, name, detail) {
    if (cond) { passed++; if (VERBOSE) console.log('ok   ' + name); }
    else { failed++; console.log('FAIL ' + name + (detail !== undefined ? ' -- ' + String(detail).slice(0, 500) : '')); }
    return !!cond;
}
function info(s) { console.log('info ' + s); }
process.on('uncaughtException', (e) => { console.log('FAIL uncaught exception: ' + (e && e.stack || e)); process.exit(1); });
process.on('unhandledRejection', (e) => { console.log('FAIL unhandled rejection: ' + (e && e.stack || e)); process.exit(1); });

const TMP = [];
function tmpDir() {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'rep-check-'));
    TMP.push(d);
    return d;
}
function chmodTree(d) {
    try { if (!fs.lstatSync(d).isDirectory()) return; fs.chmodSync(d, 0o700); } catch (e) { return; }
    let list = [];
    try { list = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { return; }
    list.forEach((x) => { if (x.isDirectory()) chmodTree(path.join(d, x.name)); });
}
function rmAll() { TMP.forEach((d) => { try { chmodTree(d); fs.rmSync(d, { recursive: true, force: true }); } catch (e) { /* left */ } }); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const exists = (f) => { try { fs.lstatSync(f); return true; } catch (e) { return false; } };
const readJ = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return null; } };
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
async function until(cond, ms) {
    const t0 = Date.now();
    while (Date.now() - t0 < (ms || 5000)) { if (await cond()) return true; await sleep(10); }
    return !!(await cond());
}

/* ---------------- clocks, cars, servers ---------------- */

const T0 = Date.UTC(2026, 11, 16, 17, 30, 0);          // Wed 16.12.2026 18:30 in Belgrade (tz +60)
let NOW = T0;
const now = () => NOW;
const HOUR = 3600000;
const CAR = 'car-rep001', TOK = 'r'.repeat(40);
const CAR2 = 'car-rep002', TOK2 = 's'.repeat(40);
const MONO0 = 7200000;
const BOOT = '3f1c2b9a-0000-4000-8000-0000000000b1';
/** Every trip has a boot of its own, as in a car: two of one boot and one time are one drive recorded twice (Receiver 0.49.0). */
const bootOf = (trip) => BOOT.slice(0, -12) + crypto.createHash('sha256').update(String(trip)).digest('hex').slice(0, 12);
const TG_TOKEN = '123456:TEST-tokenCanary-0123456789abcdef';
const CHAT = 555000123;
const OTHER = 777000999;
const LOGS = [];                 // the receiver's log lines (every server started here)
const TG_LOGS = [];              // the bridge's
const DOMAIN = 'rec.example.test';

let HOOK = null;
/** The receiver; without the weekly and monthly summaries (section 17 has them): the other sections count the queue's files. */
async function startRecv(dir, extraEnv, over) {
    HOOK = null;
    const env = RC.envFor(dir, Object.assign({ RECV_TOKENS: CAR + ':' + TOK + ',' + CAR2 + ':' + TOK2, RECV_DOMAIN: DOMAIN, RECV_TZ: 'Europe/Belgrade', RECV_TG_SUMMARY: 'off' }, extraEnv || {}));
    const srv = await R.start({
        env, sink: (l) => LOGS.push(l),
        over: Object.assign({ now, reportFirstMs: 10 * HOUR, reportBatch: 3, reportHook: (h) => { HOOK = h; } }, over || {})
    });
    srv.hook = HOOK;
    return srv;
}
const get = RC.get;
const formPost = RC.formPost;

/* ---------------- the car's rows and segments ---------------- */

const KEYS = F.KEYS;
const NC = KEYS.length;
function rng(seed) { let s = (seed >>> 0) || 1; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }

/**
 * The rows the car writes: { m (mono), u (utc or null), fresh ('' without the mask), cells }. o: durS, rowMs (100),
 * jitterMs, seed, mono0, off (utc - mono; null: the clock unset), speed(tS), speedMode 'every' | 'change' | 'nomask',
 * deadZone (km/h: readings under it are 0), vals { key: (tS) => value } (a sample when the cell changes), tyres(tS)
 * -> { fl, fr, rl, rr } every tyreEveryS (10), gaps [[fromS, toS]] (no rows).
 */
function sim(o) {
    const rowMs = o.rowMs || 100, jit = o.jitterMs || 0, r = rng(o.seed || 7);
    const n = Math.round(o.durS * 1000 / rowMs);
    const mono0 = o.mono0 === undefined ? MONO0 : o.mono0;
    const held = {};
    let sentQ, lastTyre = -Infinity;
    const rows = [];
    for (let i = 0; i < n; i++) {
        const tS0 = i * rowMs / 1000;
        if (o.gaps && o.gaps.some((g) => tS0 >= g[0] && tS0 < g[1])) continue;
        const m = Math.floor(mono0 + i * rowMs + (jit && i ? (r() * 2 - 1) * jit : 0));
        const tR = (m - mono0) / 1000;
        const flags = new Array(NC).fill(false);
        if (o.speed) {
            let v = o.speed(tR);
            if (o.deadZone && v < o.deadZone) v = 0;
            const q = Math.round(v * 64) / 64;
            const fresh = (o.speedMode || 'every') === 'every' || sentQ === undefined || sentQ !== q;
            if (fresh) { sentQ = q; held.speed_kmh = F.cell('speed_kmh', q); flags[F.INDEX.speed_kmh] = true; }
        }
        Object.keys(o.vals || {}).forEach((k) => {
            const v = o.vals[k](tR, i);
            if (v === undefined) return;
            const c = F.cell(k, v);
            if (held[k] !== c) { held[k] = c; flags[F.INDEX[k]] = true; }
        });
        if (o.tyres && tR - lastTyre >= (o.tyreEveryS || 10)) {
            lastTyre = tR;
            const p = o.tyres(tR) || {};
            ['fl', 'fr', 'rl', 'rr'].forEach((w) => {
                if (typeof p[w] !== 'number') return;
                const k = 'tyre_press_' + w + '_bar';
                held[k] = F.cell(k, p[w]);
                flags[F.INDEX[k]] = true;
            });
        }
        rows.push({ m, u: o.off === null || o.off === undefined ? null : m + o.off, fresh: o.speedMode === 'nomask' ? '' : F.freshHex(flags, NC), cells: KEYS.map((k) => held[k] || '') });
    }
    return rows;
}

/**
 * rows -> segments: [{ gz, sha, meta, text }] of segS seconds each (a chunk of rows). o: trip, car, off, tzMin, seq0,
 * final, app ('0.30.0': no runs in the meta), boot, runs(i, part) -> the meta's runs of the i-th segment (undefined:
 * no "runs" at all, as an app 0.30 writes).
 */
function segsOf(rows, o) {
    const per = Math.round((o.segS || 60) * 1000 / (o.rowMs || 100));
    const out = [];
    for (let i = 0, seq = 0; i < rows.length; i += per, seq++) {
        const part = rows.slice(i, i + per);
        const last = i + per >= rows.length;
        const lines = part.map((x) => (x.u === null ? '' : String(Math.round(x.u))) + ',' + x.m + ',' + x.fresh + ',' + x.cells.join(','));
        const meta = {
            v: 1, car: o.car || CAR, trip: o.trip, seq: (o.seq0 || 0) + seq, n: (o.seq0 || 0) + seq + 1, final: last && o.final !== false,
            why: last && o.final !== false ? 'end' : 'time', app: o.app || '0.30.0', node: 'v8.16.2', boot: o.boot === undefined ? bootOf(o.trip) : o.boot,
            clock: o.off === null || o.off === undefined ? 'unset' : 'ok', off_ms: o.off === undefined ? null : o.off,
            tz_min: o.tzMin === undefined ? 60 : o.tzMin, mono0: part[0].m, mono1: part[part.length - 1].m, rows: part.length, cols: NC + 3, upd: {}, lost: 0
        };
        const runs = typeof o.runs === 'function' ? o.runs(seq, part) : undefined;
        if (runs !== undefined) meta.runs = runs;
        const text = F.segmentText(meta, KEYS, lines);
        const gz = zlib.gzipSync(Buffer.from(text), { level: 6 });
        out.push({ gz, sha: sha(gz).toString(), meta, text });
    }
    out.forEach((s) => { s.sha = crypto.createHash('sha256').update(s.gz).digest('hex'); });
    return out;
}

/** TripCalc straight on the rows (no server): -> finish()'s result. seqs: the seq of each segment (default 0, 1, ...). */
function calcRows(rows, o, seqs) {
    return calcSegs(segsOf(rows, Object.assign({ trip: '20261216-1830-calc01' }, o)), seqs);
}
/** TripCalc on segments as the report reads them (trips.js parseSeg): seqs as in calcRows, else each meta's seq; offsets from the meta. */
function calcSegs(segs, seqs) {
    const calc = new C.TripCalc();
    segs.forEach((s, i) => {
        const p = T.parseSeg(s.text);
        if (!p.ok) throw new Error('parse ' + p.error);
        calc.segment(p, { seq: seqs ? seqs[i] : s.meta.seq }, s.meta.clock === 'ok' ? s.meta.off_ms : null);
    });
    return calc.finish();
}

/* ---------------- speed profiles ---------------- */

const A = 26, Bq = 0.6;                                  // v = A t - B t^2 (km/h, s): 0-100 in about 4.2 s
const tau = (v) => (A - Math.sqrt(A * A - 4 * Bq * v)) / (2 * Bq);
const launchV = (standS, cap) => (t) => (t < standS ? 0 : Math.min(cap || 140, A * (t - standS) - Bq * (t - standS) * (t - standS)));
const EXP_0100 = tau(100) - tau(1);
const EXP_80120 = tau(120) - tau(80);
const runOf = (res, kind) => res.runs.filter((r) => r.kind === kind);

async function upload(srv, segs, tok) {
    const st = [];
    for (const s of segs) st.push((await RC.upload(srv, tok || TOK, s)).status);
    return st;
}
/** A trip of durS seconds ending at endUtc (null: the clock unset): its segments. */
function tripSegs(trip, durS, endUtc, o) {
    const off = endUtc === null ? null : endUtc - (MONO0 + durS * 1000);
    const rows = sim(Object.assign({ durS, off }, o || {}));
    return segsOf(rows, Object.assign({ trip, off }, o || {}));
}
const DRIVE = { speed: (t) => (t < 5 ? t * 10 : 50 + 20 * Math.sin(t / 20)), vals: { oil_temp_c: () => 95, coolant_temp_c: () => 90, gearbox_oil_temp_c: () => 80, rpm: (t) => 2000 + 10 * Math.round(t), gear: () => 4, ambient_temp_c: () => 6, odo_km: () => 12345, range_km: () => 420, fuel_l: () => 38 } };

/* ======================= 1. runs ======================= */

function checkRuns() {
    const base = { durS: 20, off: T0 - MONO0, vals: { gear: (t) => (t < 6 ? 1 : 3), ambient_temp_c: () => 7.5, oil_temp_c: () => 92, drive_mode: () => 'SPORT', program: () => 'S', g_long: (t) => (t > 3 && t < 6 ? 0.62 : 0.1) } };
    const cases = [
        ['10 Hz every row, jitter ±30 ms', { rowMs: 100, jitterMs: 30, speedMode: 'every' }, 0.05],
        ['43 Hz every row, jitter ±5 ms', { rowMs: 1000 / 43, jitterMs: 5, speedMode: 'every' }, 0.02],
        ['10 Hz on change only (no sample while standing: srv review D-3)', { rowMs: 100, jitterMs: 30, speedMode: 'change' }, 0.05],
        ['10 Hz without the fresh mask', { rowMs: 100, jitterMs: 30, speedMode: 'nomask' }, 0.05],
        ['10 Hz with a 3 km/h sensor dead zone', { rowMs: 100, jitterMs: 30, speedMode: 'every', deadZone: 3 }, 0.05],
        ['10 Hz on change with the dead zone', { rowMs: 100, jitterMs: 30, speedMode: 'change', deadZone: 3 }, 0.05]
    ];
    cases.forEach((c) => {
        const o = Object.assign({}, base, c[1], { speed: launchV(3) });
        const res = calcRows(sim(o), o);
        const z = runOf(res, '0-100'), r = runOf(res, '80-120');
        const err = z.length ? Math.abs(z[0].t_s - EXP_0100) : null;
        ok(z.length === 1 && err <= c[2] + 0.005 && z[0].quality === 'ok', '1 0-100 from standing, ' + c[0] + ': error <= ' + c[2] + ' s',
            JSON.stringify(z) + ' want ' + EXP_0100.toFixed(3));
        if (z.length) info('1 0-100 ' + c[0] + ': ' + z[0].t_s + ' s, want ' + EXP_0100.toFixed(3) + ', error ' + (err * 1000).toFixed(0) + ' ms, ' + z[0].rate_hz + ' Hz');
        ok(r.length === 1 && Math.abs(r[0].t_s - EXP_80120) <= c[2] + 0.005, '1 ... and the 80-120 inside it', JSON.stringify(r) + ' want ' + EXP_80120.toFixed(3));
    });
    // the conditions at the start
    let o = Object.assign({}, base, { speed: launchV(3) });
    let z = runOf(calcRows(sim(o), o), '0-100')[0] || {};
    ok(z.gear_start === 1 && z.gear_end === 3 && z.ambient_c === 7.5 && z.oil_c === 92 && z.drive_mode === 'SPORT' && z.program === 'S' && z.max_g_long === 0.62 &&
        Math.abs(z.at - (T0 + (3 + tau(1)) * 1000)) < 60,
    '1 the conditions: gear at start and finish, outside, oil, mode, program, max g, the utc of the start', JSON.stringify(z));
    // the review's case B: launch to 60, brake to 0, stand 2 s, 0-105, the speed on change only
    const caseB = (t) => (t < 3 ? 20 * t : t < 6 ? 60 - 20 * (t - 3) : t < 8 ? 0 : Math.min(105, A * (t - 8) - Bq * (t - 8) * (t - 8)));
    o = Object.assign({}, base, { durS: 18, speed: caseB, speedMode: 'change', jitterMs: 30 });
    z = runOf(calcRows(sim(o), o), '0-100');
    ok(z.length === 1 && Math.abs(z[0].t_s - EXP_0100) <= 0.05, '1 drive, brake to a stop, stand 2 s, launch: found with the speed on change only (D-3 case B)', JSON.stringify(z));
    // standing only 0.8 s
    const shortStand = (t) => (t < 2 ? 20 : t < 3 ? 20 - 20 * (t - 2) : t < 3.8 ? 0 : Math.min(140, A * (t - 3.8) - Bq * (t - 3.8) * (t - 3.8)));
    ['every', 'change'].forEach((mode) => {
        o = Object.assign({}, base, { speed: shortStand, speedMode: mode });
        z = runOf(calcRows(sim(o), o), '0-100');
        ok(z.length === 0, '1 standing only 0.8 s: no 0-100 (' + mode + ')', JSON.stringify(z));
    });
    o = Object.assign({}, base, { speed: (t) => (t < 2 ? 20 : t < 3 ? 20 - 20 * (t - 2) : t < 4.2 ? 0 : Math.min(140, A * (t - 4.2) - Bq * (t - 4.2) * (t - 4.2))) });
    ok(runOf(calcRows(sim(o), o), '0-100').length === 1, '1 ... 1.2 s: one');
    // a lift: 0 -> 70, the speed falls 10 km/h, then on to 140
    const lift = (t) => { const v = launchV(3)(t); return t > 6 && t < 7 ? Math.min(v, 70) - 10 * (t - 6) : t >= 7 ? Math.max(0, v - 25) : v; };
    o = Object.assign({}, base, { speed: lift });
    z = runOf(calcRows(sim(o), o), '0-100');
    ok(z.length === 0, '1 a lift (the speed falls more than 3 km/h below the run\'s maximum): no 0-100', JSON.stringify(z));
    // too slow: 0-100 in 25 s
    o = Object.assign({}, base, { durS: 40, speed: (t) => (t < 3 ? 0 : Math.min(120, 4 * (t - 3))) });
    z = runOf(calcRows(sim(o), o), '0-100');
    ok(z.length === 0, '1 0-100 over 20 s: no run', JSON.stringify(z));
    // a gap of 600 ms in the rows during the launch
    o = Object.assign({}, base, { speed: launchV(3), gaps: [[5, 5.6]] });
    z = runOf(calcRows(sim(o), o), '0-100');
    ok(z.length === 0, '1 the rows stop for 600 ms during the launch (the recorder paused): no 0-100', JSON.stringify(z));
    // the speed's samples 600 ms apart during the launch (rows go on: the value held)
    o = Object.assign({}, base, { speed: (t) => { const v = launchV(3)(t); return t > 5 && t < 5.6 ? launchV(3)(5) : v; }, speedMode: 'change' });
    z = runOf(calcRows(sim(o), o), '0-100');
    ok(z.length === 0, '1 the speed\'s samples 600 ms apart inside a run: no run', JSON.stringify(z));
    // a segment border inside the run, a hole in the seq
    o = Object.assign({}, base, { durS: 12, speed: launchV(3), segS: 5 });
    z = runOf(calcRows(sim(o), o), '0-100');
    ok(z.length === 1 && Math.abs(z[0].t_s - EXP_0100) <= 0.05 && z[0].seq === 0, '1 a segment border inside the run: found once (seq of its start)', JSON.stringify(z));
    z = runOf(calcRows(sim(o), o, [0, 2, 3]), '0-100');
    ok(z.length === 0, '1 ... the same rows with a hole in the seq (0, 2, 3): no run across the hole', JSON.stringify(z));
    // a low rate
    o = Object.assign({}, base, { rowMs: 200, speed: launchV(3) });
    z = runOf(calcRows(sim(o), o), '0-100');
    ok(z.length === 1 && z[0].quality === 'low' && Math.abs(z[0].t_s - EXP_0100) <= 0.1, '1 5 Hz rows: the run is found and marked low (неточно)', JSON.stringify(z));
    // implausible
    o = Object.assign({}, base, { speed: (t) => (t < 3 ? 0 : Math.min(140, 45 * (t - 3))) });
    const imp = calcRows(sim(o), o);
    ok(runOf(imp, '0-100').length === 0 && imp.dropped >= 1, '1 0-100 in 2.2 s (not believable for the car): dropped, counted', JSON.stringify(imp.runs) + ' dropped ' + imp.dropped);
    // 80-120 rolling: from 60, +15 km/h/s
    o = Object.assign({}, base, { durS: 14, speed: (t) => (t < 5 ? 60 : Math.min(130, 60 + 15 * (t - 5))), speedMode: 'change', jitterMs: 30 });
    const roll = calcRows(sim(o), o);
    z = runOf(roll, '80-120');
    ok(z.length === 1 && Math.abs(z[0].t_s - 40 / 15) <= 0.05 && runOf(roll, '0-100').length === 0, '1 80-120 rolling from 60 (crossing 80 from below): one, no 0-100', JSON.stringify(roll.runs));
    // holding 80 (the reading going over and under it), then full throttle: the run counts from the last crossing of 80 (review D-2)
    const holdThen = (holdS) => {
        const t1 = 2 + holdS, vh = (t) => 80 + 0.4 * Math.sin((t - 2) * 7);
        return (t) => (t < 2 ? 70 + 4.8 * t : t < t1 ? vh(t) : Math.min(130, vh(t1) + 14 * (t - t1)));
    };
    const want8120 = (f) => {                               // the true 80-120 of the profile: the last upward crossing of 80 before 120
        let up = null;
        for (let t = 0.001; t < 40; t += 0.001) {
            const a = f(t - 0.001), b = f(t);
            if (a < 80 && b >= 80) up = t;
            if (a < 120 && b >= 120) return t - up;
        }
        return null;
    };
    [6, 15].forEach((holdS) => ['every', 'change'].forEach((mode) => {
        o = Object.assign({}, base, { durS: 12 + holdS, speed: holdThen(holdS), speedMode: mode, jitterMs: 30 });
        z = runOf(calcRows(sim(o), o), '80-120');
        const want = want8120(holdThen(holdS));
        ok(z.length === 1 && Math.abs(z[0].t_s - want) <= 0.15 && z[0].quality === 'ok',
            '1 80-120 after holding 80 for ' + holdS + ' s (the reading over and under 80), then full throttle (' + mode + '): ' + want.toFixed(2) + ' s from the last crossing, not from the first', JSON.stringify(z));
    }));
    // creeping: standing, then 0.8 km/h for 3 s, then a launch: the car's rule (shared/runs.js) takes a creep under 1 km/h
    // as the launch itself, so one 0-100 from the crossing of 1 km/h (the rows' search is the car's timer since 0.31.1)
    o = Object.assign({}, base, { speed: (t) => (t < 2 ? 0 : t < 5 ? 0.8 : Math.min(140, 0.8 + A * (t - 5) - Bq * (t - 5) * (t - 5))) });
    z = runOf(calcRows(sim(o), o), '0-100');
    const creepWant = tau(100 - 0.8) - tau(1 - 0.8);
    ok(z.length === 1 && Math.abs(z[0].t_s - creepWant) <= 0.05, '1 creeping at 0.8 km/h for 3 s after standing, then a launch: one 0-100 from 1 km/h, as the car times it (a creep under 1 km/h is the launch)',
        JSON.stringify(z) + ' want ' + creepWant.toFixed(3));
    // many runs in one trip: the best is kept even when it comes late (srv review D-5)
    const keep = C.keepRuns(Array.from({ length: 400 }, (x, i) => ({ kind: '80-120', t_s: i === 399 ? 1.8 : 3 + (i % 7) / 10, quality: 'ok' })));
    ok(keep.length === C.TH.runsKeep && keep.some((r) => r.t_s === 1.8), '1 400 runs in a trip: ' + C.TH.runsKeep + ' kept, the fastest (the last one) among them', keep.length);
    const ir = W.indexRuns(Array.from({ length: 35 }, (x, i) => ({ kind: '80-120', t_s: i === 34 ? 1.82 : 3.03, quality: 'ok' })));
    ok(ir.some((r) => r.t_s === 1.82), '1 index.json keeps a trip\'s fastest run even as its 35th (D-5)', ir.length);
}

/* ======================= 2. reports through the receiver ======================= */

async function checkReports() {
    const dir = tmpDir();
    NOW = T0;
    let srv = await startRecv(dir);
    ok(srv.hook && typeof srv.hook.sweep === 'function', '2 the module is loaded (lib/report_web.js), its test hook is there');
    let r = await srv.hook.sweep();
    ok(r.done === 0 && !exists(path.join(dir, 'reports', CAR)), '2 no trips: nothing to do', JSON.stringify(r));
    // trip A: finished, with a launch
    const tripA = '20261216-1800-ra0001';
    const segA = tripSegs(tripA, 240, T0 - 10 * 60000, Object.assign({}, DRIVE, { speed: (t) => (t < 20 ? 20 : t < 22 ? 20 - 10 * (t - 20) : t < 25 ? 0 : Math.min(130, A * (t - 25) - Bq * (t - 25) * (t - 25))) }));
    ok((await upload(srv, segA)).every((s) => s === 201), '2 trip A uploaded (4 segments, the last final)');
    // trip B: not final yet
    const tripB = '20261216-1810-rb0002';
    const segB = tripSegs(tripB, 180, T0 - 5 * 60000, DRIVE);
    await upload(srv, segB.slice(0, 2));
    // trip C: final, but seq 1 missing
    const tripC = '20261216-1815-rc0003';
    const segC = tripSegs(tripC, 180, T0 - 4 * 60000, DRIVE);
    await upload(srv, [segC[0], segC[2]]);
    r = await srv.hook.sweep();
    const repA = readJ(path.join(dir, 'reports', CAR, tripA + '.json'));
    const vA = srv.store.list().find((v) => v.trip === tripA);
    ok(r.done === 1 && repA && repA.complete === 'final' && !exists(path.join(dir, 'reports', CAR, tripB + '.json')) && !exists(path.join(dir, 'reports', CAR, tripC + '.json')),
        '2 a sweep: the finished trip gets its report; the one without its last segment and the one with a hole wait', JSON.stringify(r));
    if (!repA) return;
    ok(repA.dist_km === Math.round(vA.dist_m / 10) / 100 && repA.max_kmh === vA.max.speed_kmh && repA.duration_ms === vA.duration_ms && repA.drive_ms === vA.moving_ms &&
        repA.start === vA.start && repA.end === vA.end && repA.temps.oil_max === 95 && repA.temps.gearbox_max === 80 && repA.tz_min === 60,
    '2 the report\'s numbers are the trip\'s (distance, max speed, duration, driving time, start, end, temperatures, tz)', JSON.stringify([repA.dist_km, vA.dist_m, repA.max_kmh, vA.max.speed_kmh]));
    ok(JSON.stringify(repA.basis) === JSON.stringify({ segs: 4, last_seq: 3, final: true, missing_n: 0, calc: W.CALC }) && W.CALC === 6 && repA.state_end.odo_km === 12345 && repA.state_end.range_km === 420 &&
        repA.state_end.fuel_l === 38, '2 its basis and the state at the end (odometer, range, fuel)', JSON.stringify([repA.basis, repA.state_end]));
    const zA = runOf(repA, '0-100');
    ok(zA.length === 1 && Math.abs(zA[0].t_s - EXP_0100) <= 0.05 && repA.best['0-100'] && repA.records.indexOf('0-100') >= 0,
        '2 the launch in the trip: 0-100 found through the receiver, the best, a record (the first one)', JSON.stringify(repA.runs));
    // partial after RECV_REPORT_WAIT_H
    NOW = T0 + 5 * HOUR;
    await srv.hook.sweep();
    ok(!exists(path.join(dir, 'reports', CAR, tripB + '.json')), '2 5 h without the last segment: still no report (RECV_REPORT_WAIT_H 6)');
    NOW = T0 + 6 * HOUR + 60000;
    await srv.hook.sweep();
    let repB = readJ(path.join(dir, 'reports', CAR, tripB + '.json'));
    const repC = readJ(path.join(dir, 'reports', CAR, tripC + '.json'));
    ok(repB && repB.complete === 'partial' && repC && repC.complete === 'partial' && repC.missing.length === 1, '2 after 6 h: both get a partial report', JSON.stringify([repB && repB.complete, repC && repC.missing]));
    const computedB = repB && repB.computed_at;
    // the last segment of B comes late: computed again
    await upload(srv, [segB[2]]);
    NOW += 60000;
    await srv.hook.sweep();
    repB = readJ(path.join(dir, 'reports', CAR, tripB + '.json'));
    ok(repB && repB.complete === 'final' && repB.basis.segs === 3 && repB.computed_at !== computedB, '2 the last segment comes later: the report is computed again (final)', JSON.stringify(repB && repB.basis));
    // a variant of a seq (other bytes): no new basis
    const v2 = segsOf(sim(Object.assign({ durS: 60, off: T0 - MONO0 }, DRIVE, { seed: 99, speed: (t) => 33 })), { trip: tripA, off: T0 - MONO0, seq0: 1 })[0];
    v2.meta.final = false;
    const st = (await upload(srv, [v2]))[0];
    const before = readJ(path.join(dir, 'reports', CAR, tripA + '.json')).computed_at;
    NOW += 60000;
    r = await srv.hook.sweep();
    ok(st === 201 && readJ(path.join(dir, 'reports', CAR, tripA + '.json')).computed_at === before && r.done === 0, '2 a variant of a seq (same seq, other bytes): not computed again', st + ' ' + JSON.stringify(r));
    ok(readJ(path.join(dir, 'reports', CAR, 'index.json')).trips[tripA].basis.segs === 4, '2 index.json keeps each trip\'s basis');
    await srv.close();
    // the first pass waits (cfg.reportFirstMs, 2 min by default): old trips are not computed right at start (receiver_check 14)
    const dir2 = tmpDir();
    let s2 = await startRecv(dir2);
    await upload(s2, tripSegs('20261216-1700-rd0004', 120, T0 - HOUR, DRIVE));
    await s2.close();
    NOW = T0;
    s2 = await R.start({ env: RC.envFor(dir2, { RECV_TOKENS: CAR + ':' + TOK }), sink: (l) => LOGS.push(l), over: { now } });
    await sleep(400);
    ok(!exists(path.join(dir2, 'reports', CAR)), '2 started on old data with the default delay: no report in the first moments (first pass after 2 min)');
    await s2.close();
    s2 = await R.start({ env: RC.envFor(dir2, { RECV_TOKENS: CAR + ':' + TOK }), sink: (l) => LOGS.push(l), over: { now, reportFirstMs: 30, reportSweepMs: 50 } });
    const timed = await until(() => exists(path.join(dir2, 'reports', CAR, '20261216-1700-rd0004.json')), 10000);
    ok(timed, '2 ... and the timer does compute it when the delay is short (reportFirstMs 30 ms)');
    await s2.close();
    // RECV_REPORT_WAIT_H out of range: the start stops (config)
    let err = null;
    try { const s3 = await R.start({ env: RC.envFor(tmpDir(), { RECV_REPORT_WAIT_H: '0' }), sink: () => {}, over: { now } }); await s3.close(); } catch (e) { err = e; }
    ok(err && err.code === 'config' && /RECV_REPORT_WAIT_H/.test(err.message), '2 RECV_REPORT_WAIT_H=0: the receiver refuses to start, naming it', err && err.message);
    srv = null;
}

/* ======================= 3. warnings ======================= */

async function checkWarnings() {
    const dir = tmpDir();
    NOW = T0;
    const srv = await startRecv(dir);
    const mk = async (trip, vals, endAgoMin) => {
        await upload(srv, tripSegs(trip, 120, T0 - endAgoMin * 60000, Object.assign({}, DRIVE, { vals: Object.assign({}, DRIVE.vals, vals) })));
    };
    await mk('20261216-1000-wn0001', {}, 300);
    await mk('20261216-1010-wo0002', { oil_temp_c: (t) => (t > 60 && t < 70 ? 137 : 100) }, 290);
    await mk('20261216-1020-wc0003', { coolant_temp_c: (t) => (t > 60 && t < 70 ? 117 : 90) }, 280);
    await mk('20261216-1030-wg0004', { gearbox_oil_temp_c: (t) => (t > 60 && t < 70 ? 122 : 80) }, 270);
    await mk('20261216-1040-wr0005', { oil_temp_c: () => 40, rpm: (t) => (t > 30 && t < 34 ? 5000 : 2500) }, 260);
    await mk('20261216-1050-wr0006', { oil_temp_c: () => 40, rpm: (t) => (t > 30 && t < 32 ? 5000 : 2500) }, 250);
    await mk('20261216-1100-wr0007', { rpm: (t) => (t > 30 && t < 40 ? 6000 : 2500) }, 240);
    for (let i = 0; i < 4; i++) await srv.hook.sweep();
    const w = (trip) => { const r = readJ(path.join(dir, 'reports', CAR, trip + '.json')); return r ? r.warnings.map((x) => x.code).join(',') : 'none'; };
    ok(w('20261216-1000-wn0001') === '', '3 a normal trip: no warning at all', w('20261216-1000-wn0001'));
    ok(w('20261216-1010-wo0002') === 'oil_hot', '3 oil 137 °C: oil_hot', w('20261216-1010-wo0002'));
    ok(w('20261216-1020-wc0003') === 'coolant_hot', '3 coolant 117 °C: coolant_hot', w('20261216-1020-wc0003'));
    ok(w('20261216-1030-wg0004') === 'gearbox_hot', '3 gearbox oil 122 °C: gearbox_hot', w('20261216-1030-wg0004'));
    ok(w('20261216-1040-wr0005') === 'cold_revs', '3 4 s over 4500 rpm with the oil at 40 °C: cold_revs', w('20261216-1040-wr0005'));
    ok(w('20261216-1050-wr0006') === '', '3 ... 2 s: no warning', w('20261216-1050-wr0006'));
    ok(w('20261216-1100-wr0007') === '', '3 6000 rpm on warm oil: no warning', w('20261216-1100-wr0007'));
    const texts = [
        [{ code: 'oil_hot', value: 137 }, 'Масло до 137 °C'], [{ code: 'coolant_hot', value: 117 }, 'Антифриз до 117 °C'],
        [{ code: 'gearbox_hot', value: 122 }, 'Масло КПП до 122 °C'], [{ code: 'cold_revs', value: 4 }, 'Высокие обороты на холодном масле'],
        [{ code: 'tyre_slow', wheel: 'rl' }, 'ЗЛ ниже, чем ЗП, три поездки подряд — проверьте давление'], [{ code: 'tyre_drop', wheel: 'fr' }, 'ПП теряет давление в поездке']
    ];
    ok(texts.every((x) => X.warnText(x[0]) === x[1]), '3 the warnings\' texts', texts.map((x) => X.warnText(x[0])).join(' | '));
    const rep = readJ(path.join(dir, 'reports', CAR, '20261216-1000-wn0001.json'));
    ok(rep && rep.temps && rep.temps.intake_max === null && !rep.warnings.length, '3 no data, no warning (no intake column: null, not 0)', JSON.stringify(rep && rep.temps));
    await srv.close();
}

/* ======================= 4. tyres ======================= */

async function checkTyres() {
    const h = (list) => list.map((d, i) => ({ trip: 't' + i, sort: i, delta: C.relative(d) }));
    const P = (fl, fr, rl, rr) => ({ fl, fr, rl, rr });
    const slow = (list) => C.slowWheels(h(list), list.length - 1).join(',');
    // a car without a habit yet (under 8 earlier trips): 0.25 bar under the partner (section 15 has the habit)
    ok(slow([P(2.5, 2.5, 2.25, 2.5), P(2.5, 2.5, 2.25, 2.5), P(2.5, 2.5, 2.23, 2.5)]) === 'rl', '4 ЗЛ 0.25 bar under ЗП in three trips in a row: tyre_slow rl');
    ok(slow([P(2.5, 2.5, 2.3, 2.5), P(2.5, 2.5, 2.3, 2.5), P(2.5, 2.5, 2.28, 2.5)]) === '', '4 ... 0.2 bar (0.1 as the car is set, read by the step): nothing');
    ok(slow([P(2.5, 2.5, 2.5, 2.5), P(2.5, 2.5, 2.2, 2.5), P(2.5, 2.5, 2.2, 2.5)]) === '', '4 ... in two only: nothing');
    ok(slow([P(2.5, 2.5, 2.2, 2.5), P(2.5, 2.5, 2.2, 2.5), P(2.5, 2.5, 2.5, 2.5)]) === '', '4 ... recovered in the third: nothing');
    ok(slow([P(2.5, 2.5, 2.2, 2.5), P(2.5, 2.5, 2.2, 2.5), P(2.5, 2.5, 2.5, 2.2)]) === '', '4 ... another wheel low in the third: nothing');
    ok(slow([P(2.5, 2.5, 2.2, 2.5), P(2.5, 2.5, 2.15, 2.5), P(2.5, 2.5, 2.23, 2.5)]) === '', '4 ... the last better than two trips ago: nothing');
    ok(slow([P(2.5, 2.5, 2.7, 2.7), P(2.5, 2.5, 2.7, 2.7), P(2.5, 2.5, 2.7, 2.7)]) === '', '4 front 2.5 and rear 2.7 (the door sticker) three trips: nothing (srv review D-4)');
    ok(slow([P(2.4, 2.5, 2.4, 2.5), P(2.4, 2.5, 2.4, 2.5), P(2.4, 2.5, 2.4, 2.5)]) === '', '4 a 0.1 bar left/right difference (one TPMS step): nothing');
    ok(C.dropWheels({ start: P(2.5, 2.5, 2.5, 2.5), end: P(2.8, 2.8, 2.6, 2.6) }).join(',') === '', '4 the front axle warms more than the rear: no tyre_drop (D-4)');
    ok(C.dropWheels({ start: P(2.5, 2.5, 2.5, 2.5), end: P(2.6, 2.6, 2.3, 2.6) }).join(',') === 'rl', '4 ЗЛ loses 0.3 bar against ЗП in a trip: tyre_drop rl');
    ok(C.dropWheels({ start: P(2.5, 2.5, 2.5, 2.5), end: P(2.6, 2.6, 2.45, 2.6) }).join(',') === '', '4 ... 0.15 bar: nothing');
    // through the receiver: three trips with ЗЛ low
    const dir = tmpDir();
    NOW = T0;
    const srv = await startRecv(dir);
    for (let i = 0; i < 3; i++) {
        const trip = '20261216-' + (10 + i) + '00-ty000' + i;
        await upload(srv, tripSegs(trip, 120, T0 - (3 - i) * HOUR, Object.assign({}, DRIVE, { tyres: () => P(2.5, 2.5, 2.2, 2.5) })));
        await srv.hook.sweep();
    }
    const rep = readJ(path.join(dir, 'reports', CAR, '20261216-1200-ty0002.json'));
    const rep1 = readJ(path.join(dir, 'reports', CAR, '20261216-1100-ty0001.json'));
    ok(rep && rep.warnings.some((w) => w.code === 'tyre_slow' && w.wheel === 'rl') && rep1 && !rep1.warnings.length && rep.tyres.med.rl === 2.2 && rep.tyres.delta.rl === -0.3,
        '4 through the receiver: the third trip with ЗЛ low warns, the second does not; medians and differences', JSON.stringify(rep && [rep.warnings, rep.tyres.delta]));
    const hist = readJ(path.join(dir, 'reports', CAR, 'tyres.json'));
    ok(hist && hist.trips.length === 3 && hist.trips[2].delta.rl === -0.3, '4 tyres.json keeps the history');
    const msg = X.make({ tz: 'Europe/Belgrade', domain: DOMAIN }).message(rep, {});
    ok(msg.indexOf('⚠ ЗЛ ниже, чем ЗП, три поездки подряд — проверьте давление') > 0, '4 the message has the tyre line', msg);
    await srv.close();
}

/* ======================= 5. records and pages ======================= */

async function checkPages() {
    const dir = tmpDir();
    NOW = T0;
    const srv = await startRecv(dir);
    const tripA = '20261216-1700-pg0001', tripB = '20261216-1720-pg0002';
    await upload(srv, tripSegs(tripA, 60, T0 - 40 * 60000, Object.assign({}, DRIVE, { speed: launchV(3), vals: Object.assign({}, DRIVE.vals, { gear: () => 2, drive_mode: () => 'SPORT' }), tyres: () => ({ fl: 2.5, fr: 2.5, rl: 2.7, rr: 2.7 }) })));
    await upload(srv, tripSegs(tripB, 60, T0 - 20 * 60000, Object.assign({}, DRIVE, { speed: (t) => (t < 3 ? 0 : Math.min(140, 22 * (t - 3) - 0.4 * (t - 3) * (t - 3))) })));
    await srv.hook.sweep();
    let r = await get(srv, '/records');
    ok(r.status === 200 && /<h1>Рекорды<\/h1>/.test(r.text) && /0–100: десять лучших/.test(r.text) && r.text.indexOf('/t/' + CAR + '/' + tripA) > 0 &&
        /Наибольшая скорость/.test(r.text) && /Шины за последние поездки/.test(r.text) && /Последние разгоны/.test(r.text),
    '5 /records: the best, the tens, the latest runs, other records, tyres', r.status);
    const head = (/<header>[\s\S]*?<\/header>/.exec(r.text) || [''])[0];
    ok(/href="\/records">Рекорды<\/a><a href="\/tg">Telegram<\/a><a href="\/dash">Приборы<\/a><a href="\/cars">/.test(head), '5 the header: Рекорды, Telegram and Приборы before Машины и сопряжение', head);
    r = await get(srv, '/t/' + CAR + '/' + tripA);
    ok(r.status === 200 && /<h2>Отчёт<\/h2>/.test(r.text) && /0–100/.test(r.text) && /<b>рекорд<\/b>/.test(r.text) && /Шины, бар/.test(r.text) &&
        /Разница с соседним колесом оси/.test(r.text) && /Сообщение в Telegram: не отправлялось \(Telegram был выключен\)/.test(r.text),
    '5 the trip page\'s box: the runs (рекорд), the tyres, the Telegram line', r.text.slice(r.text.indexOf('<h2>Отчёт'), r.text.indexOf('<h2>Отчёт') + 600));
    // a trip not finished yet
    await upload(srv, tripSegs('20261216-1800-pg0003', 120, T0, DRIVE).slice(0, 1));
    r = await get(srv, '/t/' + CAR + '/20261216-1800-pg0003');
    ok(/Отчёт появится, когда придёт конец записи \(или через 6 ч\)/.test(r.text), '5 ... a trip not finished: when the report comes');
    // escaping: a report file with markup in a text field (written here as a broken file would be)
    const fA = path.join(dir, 'reports', CAR, tripA + '.json');
    const repA = readJ(fA);
    repA.runs[0].drive_mode = '<script>alert(1)</script>';
    fs.writeFileSync(fA, JSON.stringify(repA));
    r = await get(srv, '/t/' + CAR + '/' + tripA);
    ok(r.text.indexOf('<script>alert') < 0 && r.text.indexOf('&lt;script&gt;alert(1)&lt;/script&gt;') > 0, '5 escaping: markup in a report field shows as text');
    // /tg in every state
    const out = path.join(dir, 'tg', 'out');
    r = await get(srv, '/tg');
    ok(/Telegram выключен\. Как включить: README, раздел «Telegram по шагам»/.test(r.text) &&
        r.text.indexOf('/tg/code') < 0, '5 /tg without the bridge: off, how to switch it on');
    fs.writeFileSync(path.join(out, 'status.json'), JSON.stringify({ on: false, why: 'bad_token', at: NOW }));
    r = await get(srv, '/tg');
    ok(/Telegram не принял токен бота\. Как исправить: README, раздел «Токен Telegram»/.test(r.text), '5 /tg: bad_token');
    fs.writeFileSync(path.join(out, 'status.json'), JSON.stringify({ on: true, why: 'connecting', bot: null, at: NOW }));
    r = await get(srv, '/tg');
    ok(/Мост запущен, но связи с Telegram пока нет\. Сообщения ждут в очереди/.test(r.text) && r.text.indexOf('Telegram выключен') < 0 && r.text.indexOf('@BotFather') < 0,
        '5 /tg: the bridge up, Telegram out of reach (connecting): «Мост запущен, но связи с Telegram пока нет», not «выключен, создайте бота» (review O-4)');
    fs.writeFileSync(path.join(out, 'status.json'), JSON.stringify({ on: true, why: null, bot: 'catrec_test_bot', at: NOW - 20 * 60000 }));
    r = await get(srv, '/tg');
    ok(/Мост Telegram не отвечает с 16\.12\.2026 18:10\. Сообщения ждут в очереди\. Как исправить: README, раздел «Часть сервера не отвечает»/.test(r.text), '5 /tg: the bridge\'s pulse is 20 min old: not answering', r.text.slice(-700));
    fs.writeFileSync(path.join(out, 'status.json'), JSON.stringify({ on: true, why: null, bot: 'catrec_test_bot', at: NOW }));
    r = await get(srv, '/tg');
    ok(r.text.indexOf('не отвечает') < 0 && /<form method="post" action="\/tg\/code">\s*<input type="hidden" name="_csrf" value="[A-Za-z0-9_-]{43}"><button>Получить код<\/button><\/form>/.test(r.text) && /Бот: @catrec_test_bot/.test(r.text),
        '5 /tg: on, no chat: «Получить код» (its form with the session\'s CSRF token)', r.text.slice(r.text.indexOf('<main>'), r.text.indexOf('<main>') + 600));
    r = await formPost(srv, '/tg/code');
    ok(r.status === 303 && r.headers.location === '/tg?m=code', '5 POST /tg/code: 303 back to /tg', r.status);
    r = await get(srv, '/tg?m=code');
    const m = /<span class="code">(\d{4}) (\d{4})<\/span>/.exec(r.text);
    const code = m ? m[1] + m[2] : null;
    const ctl = readJ(path.join(dir, 'tg', 'in', 'control.json'));
    ok(code && ctl && ctl.bind.code_sha256 === sha(code) && ctl.bind.n === 1 && ctl.bind.exp === NOW + 600000 && JSON.stringify(ctl).indexOf(code) < 0,
        '5 the code: 8 digits on the page, only its sha256 in tg/in/control.json, 10 min, n 1', JSON.stringify(ctl));
    ok(r.text.indexOf('href="https://t.me/catrec_test_bot?start=' + code + '"') > 0 && r.text.indexOf('или отправьте боту: /start ' + code) > 0 && /Действует ещё 10 мин/.test(r.text) &&
        /http-equiv="refresh"/.test(r.text), '5 ... with the t.me link, «/start <код>», 10 minutes, the page refreshes');
    SECRET_CODES.push(code);
    fs.writeFileSync(path.join(out, 'status.json'), JSON.stringify({ on: true, why: null, bot: 'catrec_test_bot', at: NOW, burned_n: 1 }));
    r = await get(srv, '/tg');
    ok(/Код больше не действует, получите новый\./.test(r.text) && r.text.indexOf(code) < 0, '5 /tg: the code burned (5 wrong tries): «получите новый»');
    NOW += 11 * 60000;
    fs.writeFileSync(path.join(out, 'status.json'), JSON.stringify({ on: true, bot: 'catrec_test_bot', at: NOW }));
    r = await get(srv, '/tg');
    ok(r.text.indexOf(code) < 0, '5 /tg: the code is gone after 10 min');
    fs.writeFileSync(path.join(out, 'chat.json'), JSON.stringify({ chat_id: CHAT, bound_at: T0, bind_n: 1 }));
    fs.writeFileSync(path.join(out, 'status.json'), JSON.stringify({ on: true, bot: '<b>x</b>', at: NOW, last_err: 'blocked' }));
    fs.writeFileSync(path.join(out, 'sent.json'), JSON.stringify({ v: 1, sent: [{ id: 'trip-' + CAR + '-' + tripA, at: NOW - 60000, ok: true }, { id: 'test-1', at: NOW, ok: false, code: '<i>' }] }));
    // receiver 0.34.1: the login notes (auth-login-, auth-storm-) have their own words, never «проверка»
    fs.writeFileSync(path.join(out, 'sent.json'), JSON.stringify({ v: 1, sent: [{ id: 'trip-' + CAR + '-' + tripA, at: NOW - 60000, ok: true },
        { id: 'auth-login-1797600000000-a1b2c3', at: NOW - 30000, ok: true }, { id: 'auth-storm-1797600000000-d4e5f6', at: NOW - 20000, ok: true },
        { id: 'fuel-' + CAR + '-' + tripA, at: NOW - 10000, ok: true }, { id: 'test-1', at: NOW, ok: false, code: '<i>' }] }));
    r = await get(srv, '/tg');
    const kindsRu = (r.text.match(/<tr><td>[^<]*<\/td><td>([^<]+)<\/td>/g) || []).map((x) => x.replace(/^.*<td>([^<]+)<\/td>$/, '$1'));
    const tgj = (await get(srv, '/ui/api/tg')).json;
    ok(kindsRu.join(',') === 'проверка,заправка,попытки входа,вход на сайт,поездка' && tgj && tgj.sent && tgj.sent.map((x) => x.kind).join(',') === 'test,fuel,storm,login,trip',
        '5 /tg «Последние сообщения» and /ui/api/tg: a login note «вход на сайт» (login), a storm «попытки входа» (storm), «Проверить» «проверка», a refuel «заправка», a trip «поездка»',
        kindsRu.join(',') + ' | ' + (tgj && tgj.sent ? tgj.sent.map((x) => x.kind).join(',') : 'no json'));
    ok(/Отчёты приходят в чат ••••0123 с 16\.12\.2026\./.test(r.text) && /action="\/tg\/test">\s*<input type="hidden" name="_csrf" value="[^"]+"><button>Проверить/.test(r.text) &&
        /action="\/tg\/unbind">\s*<input type="hidden" name="_csrf" value="[^"]+"><button>Отвязать/.test(r.text) &&
        r.text.indexOf(String(CHAT)) < 0 && /Бот заблокирован в чате/.test(r.text) && r.text.indexOf('<b>x</b>') < 0 && r.text.indexOf('<i>') < 0 && /не отвечено|не отправлено: ошибка/.test(r.text),
    '5 /tg bound: the chat\'s last 4 digits only, «Проверить», «Отвязать», blocked, the last messages; a bot name or code with markup is not shown', r.text.slice(r.text.indexOf('<main>')));
    // receiver 0.41.0: the two warnings by BMW's data and the note of a lost access (report_bmw.js) have their words too, never «поездка»
    const sentWas = fs.readFileSync(path.join(out, 'sent.json'), 'utf8');
    fs.writeFileSync(path.join(out, 'sent.json'), JSON.stringify({ v: 1, sent: [{ id: 'trip-' + CAR + '-' + tripA, at: NOW - 60000, ok: true }, { id: 'bmw-lock-o61480', at: NOW - 40000, ok: true },
        { id: 'bmw-open-d20261224', at: NOW - 30000, ok: true }, { id: 'bmw-lost-3', at: NOW - 20000, ok: false, code: 'expired' }, { id: 'bmw-other', at: NOW - 10000, ok: true }] }));
    const bmwRu = ((await get(srv, '/tg')).text.match(/<tr><td>[^<]*<\/td><td>([^<]+)<\/td>/g) || []).map((x) => x.replace(/^.*<td>([^<]+)<\/td>$/, '$1')), bmwJ = (await get(srv, '/ui/api/tg')).json;
    ok(bmwRu.join(',') === 'доступ к BMW,доступ к BMW,что-то открыто,машина не закрыта,поездка' && bmwJ && bmwJ.sent && bmwJ.sent.map((x) => x.kind).join(',') === 'bmw,bmw,open,lock,trip' && bmwJ.sent[1].why === 'больше суток в очереди',
        '5 /tg «Последние сообщения» and /ui/api/tg (0.41.0): «машина не закрыта» (lock), «что-то открыто» (open), «доступ к BMW» (bmw) for ids bmw-lock-, bmw-open- and any other bmw-',
        bmwRu.join(',') + ' | ' + (bmwJ && bmwJ.sent ? bmwJ.sent.map((x) => x.kind).join(',') : 'no json'));
    fs.writeFileSync(path.join(out, 'sent.json'), sentWas);
    ok(['bmw-lock-o61480.json', 'bmw-open-d20261224.json', 'bmw-lost-3.json'].every((f) => RS.QUEUE_RE.test(f)) && ['bmw.json', 'bmw-.json', 'bmw-lock-o1.json.tmp', 'bmw-lock_o1.json', 'bmv-lock-o1.json', 'x-bmw-lock-o1.json'].every((f) => !RS.QUEUE_RE.test(f)),
        '5 the queue\'s pattern takes bmw-lock-o61480.json, bmw-open-d20261224.json, bmw-lost-3.json (0.41.0)', RS.QUEUE_RE.source);
    const bmwIds = ['bmw-lock-o61480', 'bmw-open-d20261224', 'bmw-lost-3'], bmwPut = [];
    for (const id of bmwIds) bmwPut.push(await srv.hook.rs.enqueue({ id, kind: 'bmw', text: 'x', silent: false, created: NOW }).then(() => 'ok', (e) => e.code));
    const bmwListed = (await srv.hook.rs.queueList()).map((x) => x.name).filter((f) => /^bmw-/.test(f)).sort();
    ok(bmwPut.join() === 'ok,ok,ok' && bmwListed.join() === 'bmw-lock-o61480.json,bmw-lost-3.json,bmw-open-d20261224.json' && (await srv.hook.rs.enqueue({ id: 'bmx-1', kind: 'bmw', text: 'x', silent: false, created: NOW }).then(() => 'ok', (e) => e.code)) === 'bad_id',
        '5 ... the store queues such ids and lists them (so the cap of 50 counts them); another prefix is still refused', bmwPut.join() + ' | ' + bmwListed.join());
    bmwIds.forEach((id) => fs.unlinkSync(path.join(dir, 'tg', 'queue', id + '.json')));
    r = await formPost(srv, '/tg/test');
    const q = fs.readdirSync(path.join(dir, 'tg', 'queue'));
    const qt = readJ(path.join(dir, 'tg', 'queue', 'test-1.json'));
    ok(r.status === 303 && q.indexOf('test-1.json') >= 0 && qt && qt.text === 'Проверка: бот работает.' && qt.kind === 'test', '5 «Проверить»: tg/queue/test-1.json «Проверка: бот работает.»', q.join(','));
    r = await formPost(srv, '/tg/unbind');
    ok(r.status === 303 && readJ(path.join(dir, 'tg', 'in', 'control.json')).unbind_n === 1, '5 «Отвязать»: unbind_n 1 in control.json');
    // control.json lost while the bridge had applied higher numbers: the counters still grow
    fs.unlinkSync(path.join(dir, 'tg', 'in', 'control.json'));
    fs.writeFileSync(path.join(out, 'state.json'), JSON.stringify({ offset: 9, applied: { bind_n: 3, unbind_n: 4, test_n: 5 } }));
    await formPost(srv, '/tg/code');
    await formPost(srv, '/tg/unbind');
    const c2 = readJ(path.join(dir, 'tg', 'in', 'control.json'));
    ok(c2 && c2.bind.n === 4 && c2.unbind_n === 5, '5 control.json lost, the bridge applied bind 3 and unbind 4: the next code is n 4, unbind 5 (the bridge would ignore a 1)', JSON.stringify(c2));
    // same origin, auth
    const ctlBefore = fs.readFileSync(path.join(dir, 'tg', 'in', 'control.json'), 'utf8');
    r = await formPost(srv, '/tg/code', {}, { origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' });
    ok(r.status === 403 && /<a href="\/tg">Назад<\/a>/.test(r.text) && fs.readFileSync(path.join(dir, 'tg', 'in', 'control.json'), 'utf8') === ctlBefore, '5 a POST from another site: 403 with «Назад» to /tg, control.json untouched', r.status);
    const noAuth = [await RC.request(srv, { path: '/records' }), await RC.request(srv, { path: '/tg' }),
        await RC.request(srv, { method: 'POST', path: '/tg/code', headers: { 'content-type': 'application/x-www-form-urlencoded', origin: 'http://127.0.0.1:' + srv.port } })];
    // receiver 0.34.0: without a session a page goes to the login page, a POST gets 401 and does nothing
    ok(noAuth[0].status === 303 && noAuth[0].headers.location === '/login?next=%2Frecords' && noAuth[1].status === 303 && noAuth[1].headers.location === '/login?next=%2Ftg' &&
        noAuth[2].status === 401 && fs.readFileSync(path.join(dir, 'tg', 'in', 'control.json'), 'utf8') === ctlBefore,
        '5 without a session: /records and /tg 303 to /login?next=, POST /tg/code 401, control.json untouched', noAuth.map((x) => x.status + ' ' + (x.headers.location || '')).join(' '));
    r = await RC.request(srv, { method: 'POST', path: '/tg/code', body: '', headers: { authorization: RC.SESSION, 'x-csrf-token': null, 'content-type': 'application/x-www-form-urlencoded', origin: 'http://127.0.0.1:' + srv.port, 'sec-fetch-site': 'same-origin' } });
    ok(r.status === 403 && fs.readFileSync(path.join(dir, 'tg', 'in', 'control.json'), 'utf8') === ctlBefore, '5 POST /tg/code with the session but without its CSRF token: 403, control.json untouched', r.status);
    r = await formPost(srv, '/tg/nothing');
    ok(r.status === 405, '5 an unknown action under /tg/: not taken', r.status);
    await srv.close();
}
const SECRET_CODES = [];

/* ======================= 6. the queue and the answers ======================= */

let queueRestore = null;
async function checkQueue() {
    const dir = tmpDir();
    NOW = T0;
    let srv = await startRecv(dir);
    const out = path.join(dir, 'tg', 'out'), qd = path.join(dir, 'tg', 'queue');
    const rep = (trip, car) => readJ(path.join(dir, 'reports', car || CAR, trip + '.json'));
    const qfiles = () => fs.readdirSync(qd).sort();
    // the bridge off
    await upload(srv, tripSegs('20261216-1700-qa0001', 120, T0 - 30 * 60000, DRIVE));
    await srv.hook.sweep();
    ok(rep('20261216-1700-qa0001').queued === null && rep('20261216-1700-qa0001').tg_skip === 'bridge_off' && !qfiles().length, '6 the bridge off: nothing queued (bridge_off)');
    fs.writeFileSync(path.join(out, 'status.json'), JSON.stringify({ on: true, bot: 'catrec_test_bot', at: NOW }));
    await upload(srv, tripSegs('20261216-1705-qb0002', 120, T0 - 25 * 60000, DRIVE));
    await srv.hook.sweep();
    ok(rep('20261216-1705-qb0002').tg_skip === 'no_chat' && !qfiles().length, '6 on, no chat bound: nothing (no_chat)');
    fs.writeFileSync(path.join(out, 'chat.json'), JSON.stringify({ chat_id: CHAT, bound_at: T0 - HOUR, bind_n: 1 }));
    // short
    await upload(srv, tripSegs('20261216-1710-qc0003', 30, T0 - 20 * 60000, Object.assign({}, DRIVE, { speed: () => 30 })));
    // old (ended 25 h ago), silent (ended 2 h ago), normal (5 min ago)
    await upload(srv, tripSegs('20261215-1700-qd0004', 120, T0 - 25 * HOUR, DRIVE));
    await upload(srv, tripSegs('20261216-1500-qe0005', 120, T0 - 2 * HOUR, DRIVE));
    await upload(srv, tripSegs('20261216-1720-qf0006', 180, T0 - 5 * 60000, Object.assign({}, DRIVE, { speed: (t) => (t < 20 ? 30 : t < 22 ? 30 - 15 * (t - 20) : t < 25 ? 0 : Math.min(130, A * (t - 25) - Bq * (t - 25) * (t - 25))) })));
    await srv.hook.sweep();
    await srv.hook.sweep();
    ok(rep('20261216-1710-qc0003').tg_skip === 'short', '6 30 s at 30 km/h (0.25 km): nothing (short)', JSON.stringify([rep('20261216-1710-qc0003').dist_km, rep('20261216-1710-qc0003').drive_ms]));
    ok(rep('20261215-1700-qd0004').tg_skip === 'old', '6 ended 25 h ago: nothing (old)');
    const qe = readJ(path.join(qd, 'trip-' + CAR + '-20261216-1500-qe0005.json'));
    const qf = readJ(path.join(qd, 'trip-' + CAR + '-20261216-1720-qf0006.json'));
    const qa = readJ(path.join(qd, 'trip-' + CAR + '-20261216-1700-qa0001.json'));
    ok(qe && qe.silent === true && qe.kind === 'trip' && qf && qf.silent === false && qfiles().length === 3, '6 ended 2 h ago: queued silent; 5 min ago: queued with sound', qfiles().join(','));
    ok(qa && rep('20261216-1700-qa0001').queued && rep('20261216-1700-qa0001').tg_skip === null && rep('20261216-1705-qb0002').tg_skip === 'no_chat',
        '6 a trip skipped while the bridge was off (bridge_off), younger than a day: queued once the bridge is on and a chat bound (review O-4); no_chat stays as it was', qfiles().join(','));
    const qrep = rep('20261216-1720-qf0006');
    ok(qrep.queued && qrep.queued.id === 'trip-' + CAR + '-20261216-1720-qf0006', '6 the report and index.json know it was queued');
    // the text
    const lines = qf ? qf.text.split('\n') : [];
    ok(/^Ср 16\.12 18:2\d · \d+,\d км · 0:03 · Ø \d+ км\/ч · макс \d+$/.test(lines[0]), '6 line 1: weekday, date, time (the car\'s tz +60), km, h:mm, average, max', lines[0]);
    ok(/^0–100 4,2 с \(рекорд\) · 80–120 1,9 с \(рекорд\)$/.test(lines[1]) && lines[2] === 'Масло 95° · антифриз 90° · КПП 80°' &&
        lines[lines.length - 1] === 'https://' + DOMAIN + '/t/' + CAR + '/20261216-1720-qf0006' && qf.text.length <= 1000 && !/\d\.\d{4,}/.test(qf.text),
    '6 the runs (records), the temperatures, the link; at most 1000 characters; no coordinate', qf && qf.text);
    // a late segment: computed again, no second file
    const n0 = qfiles().length;
    const extra = segsOf(sim(Object.assign({ durS: 60, off: T0 - MONO0 }, DRIVE)), { trip: '20261216-1500-qe0005', off: T0 - MONO0, seq0: 2 });
    await upload(srv, extra);
    NOW += 60000;
    await srv.hook.sweep();
    ok(rep('20261216-1500-qe0005').basis.segs === 3 && qfiles().length === n0, '6 a later segment: the report is computed again, no second message', qfiles().join(','));
    // the bridge's side lost (its files gone: the queue file and sent.json): another later segment still sends nothing
    fs.unlinkSync(path.join(qd, 'trip-' + CAR + '-20261216-1500-qe0005.json'));
    const extra2 = segsOf(sim(Object.assign({ durS: 60, off: T0 - MONO0 }, DRIVE)), { trip: '20261216-1500-qe0005', off: T0 - MONO0, seq0: 3 });
    await upload(srv, extra2);
    NOW += 60000;
    await srv.hook.sweep();
    ok(rep('20261216-1500-qe0005').basis.segs === 4 && qfiles().indexOf('trip-' + CAR + '-20261216-1500-qe0005.json') < 0,
        '6 ... and with the bridge\'s files gone (no queue file, no sent.json), one more segment: still no second message (index.json\'s mark)', qfiles().join(','));
    queueRestore = path.join(qd, 'trip-' + CAR + '-20261216-1500-qe0005.json');
    fs.writeFileSync(queueRestore, JSON.stringify({ id: 'trip-' + CAR + '-20261216-1500-qe0005', kind: 'trip', text: 'x', silent: true, created: NOW }));
    // a crash between the queue file and index.json: the module starts again without them; no second file
    await srv.close();
    const ixf = path.join(dir, 'reports', CAR, 'index.json');
    const ix = readJ(ixf);
    delete ix.trips['20261216-1720-qf0006'];
    delete ix.trips['20261216-1500-qe0005'];
    fs.writeFileSync(ixf, JSON.stringify(ix));
    fs.unlinkSync(path.join(dir, 'reports', CAR, '20261216-1720-qf0006.json'));
    // ... and for another trip the bridge had already sent it (sent.json) and deleted its file
    fs.unlinkSync(path.join(qd, 'trip-' + CAR + '-20261216-1500-qe0005.json'));
    fs.writeFileSync(path.join(out, 'sent.json'), JSON.stringify({ v: 1, sent: [{ id: 'trip-' + CAR + '-20261216-1500-qe0005', at: NOW, ok: true }] }));
    srv = await startRecv(dir);
    for (let i = 0; i < 4; i++) await srv.hook.sweep();
    ok(qfiles().join(',') === 'trip-' + CAR + '-20261216-1700-qa0001.json,trip-' + CAR + '-20261216-1720-qf0006.json' && rep('20261216-1720-qf0006').queued && rep('20261216-1500-qe0005').queued,
        '6 index.json lost after the queue file was written, or after the bridge sent it: found again, no second message (srv review D-6)', qfiles().join(','));
    // at most 50 files: the oldest go
    for (let i = 0; i < 55; i++) {
        const f = path.join(qd, 'trip-car-old-2026121' + String(i).padStart(2, '0') + '-x.json');
        fs.writeFileSync(f, JSON.stringify({ id: path.basename(f, '.json'), kind: 'trip', text: 'x', created: NOW }));
        fs.utimesSync(f, new Date(T0 - (100 - i) * 1000), new Date(T0 - (100 - i) * 1000));
    }
    await upload(srv, tripSegs('20261216-1725-qg0007', 120, T0 - 60000, DRIVE));
    NOW += 60000;
    await srv.hook.sweep();
    ok(qfiles().length === 50 && qfiles().indexOf('trip-' + CAR + '-20261216-1725-qg0007.json') >= 0 && qfiles().indexOf('trip-car-old-202612100-x.json') < 0,
        '6 at most 50 files in the queue: the oldest go, the new one is in', qfiles().length);
    // answers.json
    const ans = readJ(path.join(dir, 'tg', 'in', 'answers.json'));
    ok(ans && /^На 16\.12 \d\d:\d\d, конец поездки: пробег 12 345 км · запас 420 км · бак 38 л$/.test(ans.status) && ans.help === X.HELP && /^Ср 16\.12/.test(ans.last),
        '6 answers.json: /status (odometer, range, tank), /last (the latest trip\'s message), /help', JSON.stringify(ans));
    await srv.close();
    // a car with tyres: /status lists them; no trips at all: «Пока нет поездок»
    const tx = X.make({ tz: 'Europe/Belgrade' });
    ok(tx.status([{ car: CAR, state: { at: T0, tz_min: 60, odo_km: 12345, range_km: 420, fuel_l: 38, tyres: { fl: 2.4, fr: 2.4, rl: 2.3, rr: 2.4 } } }], false) ===
        'На 16.12 18:30, конец поездки: пробег 12 345 км · запас 420 км · бак 38 л · шины, бар: ПЛ 2,4 · ПП 2,4 · ЗЛ 2,3 · ЗП 2,4' && tx.status([], false) === 'Пока нет поездок',
    '6 /status with tyres; «Пока нет поездок»');
    // the message's variants: unknown time, partial, two cars, no domain, the car's own tz
    const r0 = { car: CAR, trip: 't1', time_known: false, start: null, dist_km: 3.2, duration_ms: 600000, avg_kmh: 30, max_kmh: 60, complete: 'partial', warnings: [], temps: {} };
    const m0 = X.make({ tz: 'UTC' }).message(r0, { multi: true });
    ok(m0 === CAR + ' · Поездка (время неизвестно) · 3,2 км · 0:10 · Ø 30 км/ч · макс 60\nЧасть записи не дошла', '6 the message: two cars (the id first), time unknown, partial, no link without RECV_DOMAIN', m0);
    const r1 = Object.assign({}, r0, { time_known: true, start: T0, tz_min: 120, complete: 'final' });
    ok(X.make({ tz: 'UTC' }).message(r1, {}).indexOf('Ср 16.12 19:30') === 0 && X.make({ tz: 'Europe/Belgrade' }).message(Object.assign({}, r1, { tz_min: 0 }), {}).indexOf('Ср 16.12 18:30') === 0,
        '6 the time: the car\'s tz_min of the trip (Greece +120), RECV_TZ when the car says 0');
}

/* ======================= 7. the bridge ======================= */

function fakeApi(token) {
    const s = { reqs: [], script: {}, updates: [], server: null, port: 0, held: 0 };
    s.server = http.createServer((req, res) => {
        const parts = [];
        req.on('data', (d) => parts.push(d));
        req.on('end', () => {
            let body = null;
            try { body = JSON.parse(Buffer.concat(parts).toString('utf8')); } catch (e) { body = null; }
            const m = /^\/bot([^/]+)\/([A-Za-z]+)$/.exec(req.url);
            const send = (st, j) => { const b = JSON.stringify(j); res.writeHead(st, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(b) }); res.end(b); };
            if (!m || m[1] !== token) return send(404, { ok: false, error_code: 404, description: 'Not Found' });
            const method = m[2];
            s.reqs.push({ method, body, t: NOWB, ua: req.headers['user-agent'] });
            const sc = s.script[method] && s.script[method].shift();
            if (sc) return send(sc.status, sc.json || { ok: false, error_code: sc.status, description: 'scripted', parameters: sc.retry ? { retry_after: sc.retry } : undefined });
            if (method === 'getMe') return send(200, { ok: true, result: { id: 42, is_bot: true, first_name: 'Cat', username: 'catrec_test_bot' } });
            if (method === 'getUpdates') {
                const off = s.asked = (body && body.offset) || s.asked || 0;           // offset 0 gives what was not confirmed yet
                const anew = s.anew && off > Math.max(0, ...s.updates.map((u) => u.update_id)) + 10;    // numbered anew after a quiet week: what there is
                const list = s.updates.filter((u) => anew || u.update_id >= off).slice(0, (body && body.limit) || 100);
                if (list.length) return send(200, { ok: true, result: list });
                return setTimeout(() => send(200, { ok: true, result: [] }), 25);
            }
            if (method === 'sendMessage') return send(200, { ok: true, result: { message_id: s.reqs.length } });
            if (method === 'deleteWebhook') return send(200, { ok: true, result: true });
            return send(404, { ok: false, error_code: 404 });
        });
    });
    s.start = () => new Promise((r) => s.server.listen(0, '127.0.0.1', () => { s.port = s.server.address().port; r(); }));
    s.stop = () => new Promise((r) => { s.server.close(() => r()); if (s.server.closeAllConnections) s.server.closeAllConnections(); });
    s.sends = (chat) => s.reqs.filter((x) => x.method === 'sendMessage' && (chat === undefined || x.body.chat_id === chat));
    return s;
}

let NOWB = T0;
const SLEEPS = [];
function startBridge(tgDir, api, extra, token, env) {
    return TG.start({
        env: Object.assign({ TG_DATA: tgDir, RECV_TG_TOKEN: token === undefined ? TG_TOKEN : token }, env || {}),
        sink: (l) => TG_LOGS.push(l),
        over: Object.assign({ now: () => NOWB, sleep: (ms) => { SLEEPS.push(ms); return sleep(Math.min(200, Math.max(1, ms / 100))); }, api: 'http://127.0.0.1:' + api.port, pollTimeoutS: 1, queueEveryMs: 1000 }, extra || {})
    });
}
let upd = 1000;
function msgUpdate(chat, text) { return { update_id: upd++, message: { message_id: upd, date: Math.floor(NOWB / 1000), chat: { id: chat, type: 'private' }, text } }; }
function control(tgDir, c) { fs.mkdirSync(path.join(tgDir, 'in'), { recursive: true }); fs.writeFileSync(path.join(tgDir, 'in', 'control.json'), JSON.stringify(c)); }
function queueMsg(tgDir, id, text, extra) {
    fs.mkdirSync(path.join(tgDir, 'queue'), { recursive: true });
    fs.writeFileSync(path.join(tgDir, 'queue', id + '.json'), JSON.stringify(Object.assign({ id, kind: id.slice(0, 4), text, silent: false, created: NOWB }, extra || {})));
}

async function checkBridge() {
    NOWB = T0;
    const api = fakeApi(TG_TOKEN);
    await api.start();
    // no token: not one request
    let d = tmpDir();
    let b = startBridge(path.join(d, 'tg'), api, {}, '');
    await until(() => (readJ(path.join(d, 'tg', 'out', 'status.json')) || {}).why === 'no_token', 10000);
    await sleep(300);
    ok(readJ(path.join(d, 'tg', 'out', 'status.json')).on === false && api.reqs.length === 0, '7 no RECV_TG_TOKEN: status on false, no_token; not one request', api.reqs.length);
    await b.close();
    b = startBridge(path.join(d, 'tg'), api, {}, 'not-a-token');
    await until(() => (readJ(path.join(d, 'tg', 'out', 'status.json')) || {}).why === 'bad_token', 10000);
    await sleep(200);
    ok(api.reqs.length === 0, '7 a malformed token: bad_token, not one request');
    await b.close();
    // a token, Telegram out of reach (a boot without DNS yet, an outage): on from the start, 'connecting' (review O-4)
    const dead = http.createServer();
    await new Promise((r) => dead.listen(0, '127.0.0.1', r));
    const deadPort = dead.address().port;
    await new Promise((r) => dead.close(r));
    d = tmpDir();
    b = TG.start({ env: { TG_DATA: path.join(d, 'tg'), RECV_TG_TOKEN: TG_TOKEN }, sink: (l) => TG_LOGS.push(l),
        over: { now: () => NOWB, sleep: (ms) => sleep(Math.min(200, Math.max(1, ms / 100))), api: 'http://127.0.0.1:' + deadPort, pollTimeoutS: 1, queueEveryMs: 1000 } });
    await until(() => (readJ(path.join(d, 'tg', 'out', 'status.json')) || {}).why === 'connecting', 10000);
    await sleep(300);
    const sc = readJ(path.join(d, 'tg', 'out', 'status.json')) || {};
    ok(sc.on === true && sc.why === 'connecting' && sc.bot === null, '7 a token and Telegram out of reach: status on, why connecting (the receiver queues, the messages wait)', JSON.stringify(sc));
    await b.close();
    // getMe, the offset across a restart
    d = tmpDir();
    const tg = path.join(d, 'tg');
    fs.mkdirSync(path.join(tg, 'queue'), { recursive: true });
    control(tg, { bind: null, unbind_n: 0, test_n: 0 });
    b = startBridge(tg, api);
    await until(() => { const x = readJ(path.join(tg, 'out', 'status.json')) || {}; return x.on === true && x.why === null; }, 10000);
    const st = readJ(path.join(tg, 'out', 'status.json'));
    const r0 = api.reqs[0] || {};
    ok(st && st.on === true && st.bot === 'catrec_test_bot' && r0.method === 'getMe' && /^catrec-tg\/\d+\.\d+\.\d+$/.test(r0.ua),
        '7 getMe: on, the bot\'s name in status.json; User-Agent catrec-tg/<version>', JSON.stringify(st) + ' ' + r0.ua);
    await until(() => api.reqs.some((x) => x.method === 'getUpdates'), 10000);
    ok(api.reqs.some((x) => x.method === 'getUpdates' && x.body.timeout === 1 && JSON.stringify(x.body.allowed_updates) === '["message"]'), '7 getUpdates: long polling, messages only');
    api.updates.push(msgUpdate(OTHER, 'hello'), msgUpdate(OTHER, '/status'));
    await until(() => (readJ(path.join(tg, 'out', 'state.json')) || {}).offset === upd, 10000);
    await sleep(100);
    ok(api.sends().length === 0, '7 messages from a chat that is not bound (and no code): no answer at all', api.sends().length);
    await b.close();
    const offset = readJ(path.join(tg, 'out', 'state.json')).offset;
    api.reqs.length = 0;
    b = startBridge(tg, api);
    await until(() => api.reqs.some((x) => x.method === 'getUpdates'), 10000);
    ok(api.reqs.find((x) => x.method === 'getUpdates').body.offset === offset, '7 the offset survives a restart (state.json)', offset);
    // binding: the right code (typed as the page shows it, with a space)
    const code = '12345678';
    control(tg, { bind: { code_sha256: sha(code), exp: NOWB + 10 * HOUR, n: 1 }, unbind_n: 0, test_n: 0 });
    api.updates.push(msgUpdate(CHAT, '/start 1234 5678'));
    await until(() => (readJ(path.join(tg, 'out', 'chat.json')) || {}).chat_id === CHAT, 10000);
    await until(() => api.sends(CHAT).length === 1, 10000);
    ok(readJ(path.join(tg, 'out', 'chat.json')).chat_id === CHAT && api.sends(CHAT)[0].body.text === TG.TEXTS.bound && readJ(path.join(tg, 'out', 'status.json')).chat === true,
        '7 /start with the right code («1234 5678» as the page shows it): chat.json has the chat, «Готово…», status chat true');
    api.updates.push(msgUpdate(OTHER, '/start ' + code));
    await sleep(200);
    ok(readJ(path.join(tg, 'out', 'chat.json')).chat_id === CHAT && api.sends(OTHER).length === 0, '7 the same code again from another chat: used, nothing happens');
    // commands only from the bound chat
    control(tg, { bind: { code_sha256: sha(code), exp: NOWB + 10 * HOUR, n: 1 }, unbind_n: 0, test_n: 0 });
    fs.writeFileSync(path.join(tg, 'in', 'answers.json'), JSON.stringify({ status: 'STATUS-TEXT', last: 'LAST-TEXT', help: 'HELP-TEXT' }));
    api.updates.push(msgUpdate(CHAT, '/status'), msgUpdate(CHAT, '/last'), msgUpdate(CHAT, 'what?'), msgUpdate(OTHER, '/status'), msgUpdate(OTHER, '/last'));
    await until(() => api.sends(CHAT).length === 4, 10000);
    await sleep(100);
    ok(api.sends(CHAT).slice(1).map((x) => x.body.text).join(',') === 'STATUS-TEXT,LAST-TEXT,HELP-TEXT' && api.sends(OTHER).length === 0,
        '7 /status, /last, anything else (/help) answered from answers.json to the bound chat only', api.sends().map((x) => x.body.chat_id + ':' + x.body.text).join(' | '));
    ok(api.sends().every((x) => x.body.link_preview_options && x.body.link_preview_options.is_disabled === true && !x.body.parse_mode), '7 every message: link preview off, no parse_mode');
    // sending the queue
    queueMsg(tg, 'trip-car-a-20261216-1800-aaaa01', 'TRIP-ONE');
    queueMsg(tg, 'trip-car-a-20261216-1810-aaaa02', 'TRIP-TWO', { silent: true });
    await until(() => fs.readdirSync(path.join(tg, 'queue')).length === 0, 10000);
    const s1 = api.sends(CHAT).filter((x) => /^TRIP-/.test(x.body.text));
    const sent = readJ(path.join(tg, 'out', 'sent.json'));
    ok(s1.length === 2 && s1[0].body.text === 'TRIP-ONE' && s1[0].body.disable_notification === false && s1[1].body.disable_notification === true &&
        sent.sent.filter((x) => x.ok === true).length === 2 && readJ(path.join(tg, 'out', 'status.json')).sent_n === 2,
    '7 the queue in name order: sent, the files deleted, sent.json and sent_n; silent -> disable_notification', JSON.stringify(s1.map((x) => x.body)));
    // the receiver's login note (auth-login-…, receiver 0.34.1) goes through the same queue
    queueMsg(tg, 'auth-login-1797600000000-a1b2c3', 'LOGIN-NOTE');
    await until(() => fs.readdirSync(path.join(tg, 'queue')).length === 0, 10000);
    ok(api.sends(CHAT).filter((x) => x.body.text === 'LOGIN-NOTE').length === 1 && readJ(path.join(tg, 'out', 'sent.json')).sent.some((x) => x.id === 'auth-login-1797600000000-a1b2c3' && x.ok === true),
        '7 the queue takes the receiver\'s login note (auth-login-…): sent once, in sent.json', api.sends(CHAT).map((x) => x.body.text).join(','));
    // a refuel's own message (fuel-…, receiver 0.36.0) too
    queueMsg(tg, 'fuel-' + CAR + '-20261216-1700-hh0005', 'FUEL-NOTE');
    await until(() => fs.readdirSync(path.join(tg, 'queue')).length === 0, 10000);
    ok(api.sends(CHAT).filter((x) => x.body.text === 'FUEL-NOTE').length === 1, '7 ... and a refuel\'s message (fuel-…)', api.sends(CHAT).map((x) => x.body.text).join(','));
    // 429 with retry_after
    SLEEPS.length = 0;
    api.script.sendMessage = [{ status: 429, retry: 7 }];
    queueMsg(tg, 'trip-car-a-20261216-1820-aaaa03', 'TRIP-429');
    await until(() => api.sends(CHAT).filter((x) => x.body.text === 'TRIP-429').length === 2 && !exists(path.join(tg, 'queue', 'trip-car-a-20261216-1820-aaaa03.json')), 10000);
    ok(SLEEPS.indexOf(7000) >= 0 && !exists(path.join(tg, 'queue', 'trip-car-a-20261216-1820-aaaa03.json')), '7 429 retry_after 7: waits 7 s, then sent', SLEEPS.slice(0, 12).join(','));
    // 5xx: 5 s, 10 s, 20 s
    SLEEPS.length = 0;
    api.script.sendMessage = [{ status: 502 }, { status: 503 }, { status: 500 }];
    queueMsg(tg, 'trip-car-a-20261216-1830-aaaa04', 'TRIP-5XX');
    await until(() => !exists(path.join(tg, 'queue', 'trip-car-a-20261216-1830-aaaa04.json')), 10000);
    const back = SLEEPS.filter((x) => x === 5000 || x === 10000 || x === 20000);
    ok(back.join(',') === '5000,10000,20000' && api.sends(CHAT).filter((x) => x.body.text === 'TRIP-5XX').length === 4, '7 server errors: the pause doubles 5, 10, 20 s; the file stays until sent', SLEEPS.join(','));
    // 400 and 403
    api.script.sendMessage = [{ status: 400 }];
    queueMsg(tg, 'trip-car-a-20261216-1840-aaaa05', 'TRIP-400');
    await until(() => !exists(path.join(tg, 'queue', 'trip-car-a-20261216-1840-aaaa05.json')), 10000);
    let se = readJ(path.join(tg, 'out', 'sent.json')).sent;
    ok(se.some((x) => x.id === 'trip-car-a-20261216-1840-aaaa05' && x.ok === false && x.code === 400) && readJ(path.join(tg, 'out', 'status.json')).failed_n >= 1, '7 400: refused, the file deleted, sent.json ok false, failed_n');
    api.script.sendMessage = [{ status: 403 }];
    queueMsg(tg, 'trip-car-a-20261216-1850-aaaa06', 'TRIP-403');
    await until(() => !exists(path.join(tg, 'queue', 'trip-car-a-20261216-1850-aaaa06.json')), 10000);
    ok(readJ(path.join(tg, 'out', 'status.json')).last_err === 'blocked', '7 403 (the bot blocked): last_err blocked, the file deleted');
    // an expired message
    const nSend = api.sends().length;
    queueMsg(tg, 'trip-car-a-20261215-1800-aaaa07', 'TRIP-OLD', { created: NOWB - 25 * HOUR });
    await until(() => !exists(path.join(tg, 'queue', 'trip-car-a-20261215-1800-aaaa07.json')), 10000);
    se = readJ(path.join(tg, 'out', 'sent.json')).sent;
    ok(api.sends().length === nSend && se.some((x) => x.id === 'trip-car-a-20261215-1800-aaaa07' && x.code === 'expired'), '7 a message over 24 h in the queue: refused (expired), not sent');
    // «Машина не закрыта» and «Открыто» live an hour
    const nBmw = api.sends().length;
    const brief = [['bmw-lock-o61480', 61], ['bmw-open-o61480', 61], ['bmw-lost-1', 61], ['bmw-lock-o61481', 59]];
    brief.forEach((x) => queueMsg(tg, x[0], 'BMW-' + x[0], { created: NOWB - x[1] * 60000 }));
    await until(() => brief.every((x) => !exists(path.join(tg, 'queue', x[0] + '.json'))), 10000);
    se = readJ(path.join(tg, 'out', 'sent.json')).sent;
    ok(api.sends().length === nBmw + 2 && brief.map((x) => { const y = se.filter((z) => z.id === x[0])[0] || {}; return y.ok ? 'sent' : y.code; }).join() === 'expired,expired,sent,sent',
        '7 a warning of BMW\'s that waited over an hour: expired, not sent; the lost access and a younger one go', brief.map((x) => JSON.stringify(se.filter((z) => z.id === x[0]))).join(' '));
    // 409: deleteWebhook once, then 60 s
    SLEEPS.length = 0;
    api.script.getUpdates = [{ status: 409 }, { status: 409 }];
    await until(() => SLEEPS.filter((x) => x === 60000).length >= 2, 10000);
    ok(api.reqs.filter((x) => x.method === 'deleteWebhook').length === 1, '7 409 on getUpdates: deleteWebhook once, a 60 s pause each time', SLEEPS.join(','));
    // 401: an hour of silence, then getMe
    api.script.sendMessage = [{ status: 401 }];
    queueMsg(tg, 'trip-car-a-20261216-1900-aaaa08', 'TRIP-401');
    await until(() => (readJ(path.join(tg, 'out', 'status.json')) || {}).why === 'bad_token', 10000);
    const t401 = NOWB, n401 = api.reqs.length;
    await sleep(600);
    ok(api.reqs.length === n401 && readJ(path.join(tg, 'out', 'status.json')).on === false, '7 401: bad_token, on false, not one request while the hour runs', api.reqs.slice(n401).map((x) => x.method).join(','));
    NOWB = t401 + HOUR + 1000;
    await until(() => api.reqs.length > n401, 10000);
    await until(() => !exists(path.join(tg, 'queue', 'trip-car-a-20261216-1900-aaaa08.json')), 10000);
    ok(api.reqs[n401] && api.reqs[n401].method === 'getMe' && readJ(path.join(tg, 'out', 'status.json')).on === true, '7 ... an hour later: getMe first, on again, the message sent',
        api.reqs.slice(n401, n401 + 3).map((x) => x.method).join(','));
    // binding: 5 wrong tries burn the code; an expired code
    control(tg, { bind: { code_sha256: sha('87654321'), exp: NOWB + 10 * HOUR, n: 2 }, unbind_n: 0, test_n: 0 });
    for (let i = 0; i < 5; i++) api.updates.push(msgUpdate(OTHER, '/start 1111111' + i));
    await until(() => api.sends(OTHER).length === 5, 10000);
    api.updates.push(msgUpdate(OTHER, '/start 87654321'));
    await sleep(300);
    ok(api.sends(OTHER)[4].body.text === TG.TEXTS.burned && readJ(path.join(tg, 'out', 'status.json')).burned_n === null && readJ(path.join(tg, 'out', 'chat.json')).chat_id === CHAT && api.sends(OTHER).length === 5,
        '7 5 wrong codes: the code is burned for that chat; the right code from it after that binds nothing; 5 short answers, then silence', api.sends(OTHER).length);
    control(tg, { bind: { code_sha256: sha('24682468'), exp: NOWB - 1000, n: 3 }, unbind_n: 0, test_n: 0 });
    api.updates.push(msgUpdate(OTHER, '/start 24682468'));
    await sleep(300);
    ok(readJ(path.join(tg, 'out', 'chat.json')).chat_id === CHAT, '7 an expired code: binds nothing');
    // unbinding: the chat goes, the queue waits
    control(tg, { bind: { code_sha256: sha('24682468'), exp: NOWB - 1000, n: 3 }, unbind_n: 1, test_n: 0 });
    await until(() => readJ(path.join(tg, 'out', 'chat.json')).chat_id === null && readJ(path.join(tg, 'out', 'state.json')).bye.length === 0, 10000);
    const nS = api.sends().length;
    ok(/^Этот чат отвязан от сервера/.test(api.sends()[nS - 1].body.text), '7 «Отвязать»: the chat is told that it is out (0.50.0)', JSON.stringify(api.sends()[nS - 1].body));
    queueMsg(tg, 'test-9', 'TEST-AFTER-UNBIND');
    await sleep(300);
    ok(readJ(path.join(tg, 'out', 'chat.json')).chat_id === null && api.sends().length === nS && exists(path.join(tg, 'queue', 'test-9.json')) && readJ(path.join(tg, 'out', 'status.json')).chat === false,
        '7 «Отвязать» (unbind_n): chat.json null, nothing more sent, the queue waits');
    await b.close();
    // end to end, as the owner does it: «Получить код» on /tg, /start <код> in Telegram, then a trip's message
    const rd = tmpDir();
    NOW = T0; NOWB = T0;
    const srv = await startRecv(rd);
    api.reqs.length = 0;
    api.updates.length = 0;
    b = startBridge(path.join(rd, 'tg'), api);
    await until(() => (readJ(path.join(rd, 'tg', 'out', 'status.json')) || {}).on === true, 10000);
    await formPost(srv, '/tg/code');
    let pg = await get(srv, '/tg');
    const mm = /<span class="code">(\d{4}) (\d{4})<\/span>/.exec(pg.text);
    const pcode = mm ? mm[1] + mm[2] : 'none';
    SECRET_CODES.push(pcode);
    api.updates.push(msgUpdate(CHAT, '/start ' + pcode));
    await until(() => (readJ(path.join(rd, 'tg', 'out', 'chat.json')) || {}).chat_id === CHAT && api.sends(CHAT).length === 1, 10000);
    pg = await get(srv, '/tg');
    ok(/Отчёты приходят в чат ••••0123 с 16\.12\.2026\./.test(pg.text) && pg.text.indexOf(pcode) < 0 && api.sends(CHAT).length === 1,
        '7 end to end: the code from /tg sent to the bot binds the chat; /tg says so and no longer shows the code', pg.text.slice(pg.text.indexOf('<main>'), pg.text.indexOf('<main>') + 400));
    const trip = '20261216-1810-ee0001';
    await upload(srv, tripSegs(trip, 120, T0 - 5 * 60000, DRIVE));
    await srv.hook.sweep();
    await until(() => api.sends(CHAT).length === 2, 10000);
    await until(() => !fs.readdirSync(path.join(rd, 'tg', 'queue')).length, 10000);
    const page = await get(srv, '/t/' + CAR + '/' + trip);
    ok(api.sends(CHAT).length === 2 && /^Ср 16\.12 18:2\d · /.test(api.sends(CHAT)[1].body.text) && /Сообщение в Telegram: отправлено 18:30\./.test(page.text),
        '7 ... then a trip: the receiver queues its message, the bridge sends it, the trip page says «отправлено»', api.sends(CHAT).map((x) => x.body.text).join(' / '));
    await b.close();
    await srv.close();
    await api.stop();
}

/** The bridge among strangers, other programs, other chats and a disk that refuses (receiver 0.50.0). */
async function checkBridgeOpen() {
    NOWB = T0;
    const api = fakeApi(TG_TOKEN), GROUP = -77, SUPER = -1009000000001;
    const outOf = (tg, f) => readJ(path.join(tg, 'out', f)) || {};
    const world = (chat) => {
        const tg = path.join(tmpDir(), 'tg');
        ['out', 'queue'].forEach((x) => fs.mkdirSync(path.join(tg, x), { recursive: true }));
        control(tg, { bind: null, unbind_n: 0, test_n: 0 });
        fs.writeFileSync(path.join(tg, 'in', 'answers.json'), JSON.stringify({ status: 'S', last: 'L', help: 'H' }));
        if (chat) fs.writeFileSync(path.join(tg, 'out', 'chat.json'), JSON.stringify({ chat_id: chat, bound_at: T0, bind_n: 1 }));
        api.reqs.length = 0; api.updates.length = 0; api.asked = 0; api.anew = false; api.script = {};
        return tg;
    };
    const said = (chat) => api.sends(chat).map((x) => x.body.text);
    const polls = () => api.reqs.filter((x) => x.method === 'getUpdates');
    const type = (u, t) => { u.message.chat.type = t; return u; };
    await api.start();

    // 12 messages of 1 MB, and one that is too big alone, before the owner's
    let tg = world(CHAT), b;
    for (let i = 0; i < 12; i++) api.updates.push(msgUpdate(OTHER, 'x'.repeat(1100000)));
    api.updates.push(msgUpdate(OTHER, 'x'.repeat(4400000)));
    api.updates.push(msgUpdate(CHAT, '/status'));
    b = startBridge(tg, api);
    ok(await until(() => said(CHAT).length === 1, 15000) && said(CHAT)[0] === 'S' && polls()[0].body.limit === 20 && polls().some((x) => x.body.limit === 1) && api.sends(OTHER).length === 0,
        '7 a stranger\'s messages of more than 4 MiB at once: asked for by fewer, one that is too big alone is passed over, the owner is answered', polls().map((x) => x.body.offset + '/' + x.body.limit).join(' '));

    // Telegram numbers anew after a quiet week, lower
    const high = upd;
    upd = 500;
    api.updates.length = 0; api.anew = true;
    api.updates.push(msgUpdate(CHAT, '/last'));
    await until(() => said(CHAT).length === 2, 10000);
    await sleep(300);
    ok(said(CHAT).slice(1).join() === 'L' && outOf(tg, 'state.json').offset === 501, '7 an update with a lower number: answered once, the offset goes down', said(CHAT).join() + ' ' + outOf(tg, 'state.json').offset);
    const quiet = polls().length;
    NOWB += 8 * 24 * HOUR;
    await until(() => polls().slice(quiet).some((x) => x.body.offset === 0), 10000);
    ok(polls().slice(quiet).some((x) => x.body.offset === 0), '7 ... and after days without one the bridge asks without its old number');
    upd = high;
    await b.close();

    // a stranger tries codes all the time; the owner's own code still binds
    tg = world(null);
    control(tg, { bind: { code_sha256: sha('13571357'), exp: NOWB + HOUR, n: 1 }, unbind_n: 0, test_n: 0 });
    for (let i = 0; i < 30; i++) api.updates.push(msgUpdate(OTHER, '/start 1'));
    api.updates.push(msgUpdate(CHAT, '/start 13571357'));
    b = startBridge(tg, api);
    await until(() => outOf(tg, 'chat.json').chat_id === CHAT, 10000);
    ok(outOf(tg, 'chat.json').chat_id === CHAT && api.sends(OTHER).length === 5, '7 30 wrong codes of a stranger: 5 answers, and the owner binds with his', api.sends(OTHER).length);
    // all chats together have an end too
    control(tg, { bind: { code_sha256: sha('24682468'), exp: NOWB + HOUR, n: 2 }, unbind_n: 0, test_n: 0 });
    for (let i = 0; i < 300; i++) api.updates.push(msgUpdate(1000000 + (i >> 2), '/start 1'));
    await until(() => outOf(tg, 'status.json').burned_n === 2, 20000);
    api.updates.push(msgUpdate(OTHER, '/start 24682468'));
    await sleep(300);
    ok(outOf(tg, 'status.json').burned_n === 2 && outOf(tg, 'chat.json').chat_id === CHAT && !/1000001/.test(fs.readFileSync(path.join(tg, 'out', 'state.json'), 'utf8')),
        '7 300 wrong codes from many chats: burned for everybody (burned_n); no chat id in state.json', JSON.stringify(outOf(tg, 'status.json').burned_n));
    // a code sent in a group
    control(tg, { bind: { code_sha256: sha('11223344'), exp: NOWB + HOUR, n: 3 }, unbind_n: 0, test_n: 0 });
    api.updates.push(type(msgUpdate(SUPER, '/start 11223344'), 'supergroup'));
    await until(() => said(SUPER).length === 1, 10000);
    api.updates.push(msgUpdate(OTHER, '/start 11223344'));
    await sleep(300);
    ok(said(SUPER).join() === TG.TEXTS.group && outOf(tg, 'chat.json').chat_id === CHAT && outOf(tg, 'status.json').burned_n === 3, '7 the right code in a group: not bound, said why, and nobody who saw it there can use it', said(SUPER).join());
    // a stranger who blocks the bot; the owner who did and is back
    control(tg, { bind: { code_sha256: sha('55667788'), exp: NOWB + HOUR, n: 4 }, unbind_n: 0, test_n: 0 });
    api.script.sendMessage = [{ status: 403 }];
    api.updates.push(msgUpdate(888, '/start 1'));
    await until(() => said(888).length === 1, 10000);
    await sleep(100);
    const err1 = outOf(tg, 'status.json').last_err;
    api.script.sendMessage = [{ status: 403 }];
    queueMsg(tg, 'test-1', 'ONE');
    await until(() => outOf(tg, 'status.json').last_err === 'blocked', 10000);
    const err2 = outOf(tg, 'status.json').last_err;
    queueMsg(tg, 'test-2', 'TWO');
    await until(() => outOf(tg, 'status.json').last_err === null, 10000);
    ok(err1 === null && err2 === 'blocked' && outOf(tg, 'status.json').last_err === null, '7 «blocked» is said of the bound chat alone, and no longer once a message is delivered', JSON.stringify([err1, err2, outOf(tg, 'status.json').last_err]));

    // another program with the token: one 409 is nothing, two are said on the page's file
    api.script.getUpdates = [{ status: 409 }];
    let n = polls().length;
    await until(() => polls().length > n + 2, 10000);
    const one = outOf(tg, 'status.json').conflict;
    NOWB += HOUR;
    api.script.getUpdates = [{ status: 409 }, { status: 409 }];
    await until(() => outOf(tg, 'status.json').conflict === NOWB, 10000);
    ok(one === null && outOf(tg, 'status.json').conflict === NOWB, '7 409 again within 10 minutes: status.json conflict; a single one is not', JSON.stringify([one, outOf(tg, 'status.json').conflict]));

    // «Отвязать» while the disk refuses
    fs.chmodSync(path.join(tg, 'tmp-n'), 0o500);
    control(tg, { bind: null, unbind_n: 1, test_n: 0 });
    await until(() => b.state.chat.chat_id === null, 10000);
    await sleep(200);
    const kept = [outOf(tg, 'chat.json').chat_id, b.state.state.applied.unbind_n];
    fs.chmodSync(path.join(tg, 'tmp-n'), 0o700);
    await until(() => outOf(tg, 'state.json').applied.unbind_n === 1, 10000);
    ok(kept.join() === [CHAT, 0].join() && outOf(tg, 'chat.json').chat_id === null && outOf(tg, 'state.json').applied.unbind_n === 1, '7 «Отвязать» that could not be written: tried until it is, no new press, no way back at a restart', JSON.stringify([kept, outOf(tg, 'chat.json')]));
    await b.close();

    // a sent message whose file cannot be removed
    tg = world(CHAT);
    b = startBridge(tg, api);
    queueMsg(tg, 'test-7', 'STUCK');
    fs.chmodSync(path.join(tg, 'queue'), 0o500);
    await until(() => said(CHAT).length === 1, 10000);
    await sleep(300);
    const sent1 = said(CHAT).length;
    await b.close();
    b = startBridge(tg, api);
    await sleep(500);
    const sent2 = said(CHAT).length;
    fs.chmodSync(path.join(tg, 'queue'), 0o700);
    await until(() => !fs.readdirSync(path.join(tg, 'queue')).length, 10000);
    ok(sent1 === 1 && sent2 === 1 && said(CHAT).length === 1 && !fs.readdirSync(path.join(tg, 'queue')).length && outOf(tg, 'sent.json').sent.length === 1, '7 a sent message whose file stays: sent once, also over a restart, and removed when it can be', JSON.stringify([sent1, sent2, outOf(tg, 'sent.json').sent]));
    await b.close();

    // a number means something only with its bot and its chat
    tg = world(CHAT);
    b = startBridge(tg, api);
    const fuel = 'fuel-' + CAR + '-20261216-1700-pb0001-1';
    queueMsg(tg, fuel, 'FUEL');
    await until(() => (outOf(tg, 'sent.json').sent || []).some((x) => x.id === fuel), 10000);
    const mid = outOf(tg, 'sent.json').sent[0].mid, prices = () => outOf(tg, 'prices.json').prices || [];
    const pay = async (chat, text) => {
        const u = msgUpdate(chat, text), was = prices().length;
        u.message.reply_to_message = { message_id: mid, date: 1, chat: { id: chat }, text: 'x' };
        api.updates.push(u);
        await until(() => prices().length > was, 10000);
        return prices().slice(-1)[0].re;
    };
    const re1 = await pay(CHAT, '50');
    control(tg, { bind: { code_sha256: sha('99887766'), exp: NOWB + HOUR, n: 2 }, unbind_n: 0, test_n: 0 });
    api.updates.push(msgUpdate(OTHER, '/start 99887766'));
    await until(() => outOf(tg, 'chat.json').chat_id === OTHER, 10000);
    const re2 = await pay(OTHER, '51');
    await b.close();
    ok(re1 === fuel && re2 === 'fuel-unknown' && !fs.readFileSync(path.join(tg, 'out', 'sent.json'), 'utf8').includes(String(CHAT)), '7 the number of a message in another chat is not this one\'s: no refuel is taken by it', JSON.stringify([re1, re2]));
    const T2 = TG_TOKEN.replace(/^\d+/, '987654321'), api2 = fakeApi(T2);
    await api2.start();
    api2.updates.push({ update_id: 3, message: { message_id: 9, date: Math.floor(NOWB / 1000), chat: { id: OTHER, type: 'private' }, text: '52', reply_to_message: { message_id: mid, date: 1, chat: { id: OTHER }, text: 'x' } } });
    b = startBridge(tg, api2, {}, T2);
    await until(() => prices().length === 3, 10000);
    ok(api2.reqs.find((x) => x.method === 'getUpdates').body.offset === 0 && prices()[2].re === 'fuel-unknown' && prices()[0].u === null && outOf(tg, 'state.json').bot === '987654321', '7 a token of another bot: from its first update on, the old numbers forgotten', JSON.stringify([prices(), outOf(tg, 'state.json')]));
    await b.close();
    await api2.stop();

    // a group bound before 0.50.0: the reports go on, nobody commands from it, and it may become a supergroup
    tg = world(GROUP);
    b = startBridge(tg, api);
    api.updates.push(type(msgUpdate(GROUP, '/status'), 'group'), type(msgUpdate(GROUP, 'what a day'), 'group'), type(msgUpdate(GROUP, '55'), 'group'));
    await until(() => said(GROUP).length === 1, 10000);
    await sleep(200);
    const inGroup = said(GROUP).join();
    api.script.sendMessage = [{ status: 400, json: { ok: false, error_code: 400, parameters: { migrate_to_chat_id: SUPER } } }];
    queueMsg(tg, 'test-3', 'MOVED');
    await until(() => said(SUPER).length === 1, 10000);
    await until(() => !fs.readdirSync(path.join(tg, 'queue')).length, 10000);
    ok(inGroup === TG.TEXTS.private && !exists(path.join(tg, 'out', 'prices.json')) && said(SUPER).join() === 'MOVED' && outOf(tg, 'chat.json').chat_id === SUPER, '7 a group bound earlier: its command gets the reason, its prices are not taken, a report follows it to its new id', JSON.stringify([inGroup, said(SUPER)]));
    await b.close();

    // what the page says of it
    NOW = NOWB;
    const rd = tmpDir(), srv = await startRecv(rd), put = (f, x) => fs.writeFileSync(path.join(rd, 'tg', 'out', f), JSON.stringify(x));
    fs.mkdirSync(path.join(rd, 'tg', 'out'), { recursive: true });
    const look = async (conflict, chat) => { put('status.json', { on: true, why: null, bot: 'x_bot', at: NOW, conflict }); put('chat.json', { chat_id: chat, bound_at: T0, bind_n: 1 }); return [(await get(srv, '/tg')).text, (await get(srv, '/ui/api/tg')).json]; };
    const p1 = await look(NOW - 60000, GROUP), p2 = await look(NOW - 2 * HOUR, CHAT), re = [/ещё одна программа с тем же токеном/, /Привязана группа/];
    ok(re.every((x) => x.test(p1[0]) && !x.test(p2[0])) && re[0].test(p1[1].conflict) && re[1].test(p1[1].group) && !('conflict' in p2[1]) && !('group' in p2[1]), '7 «Telegram» says it in both looks: another program for an hour, a bound group; else nothing new', JSON.stringify([p1[1], p2[1]]));
    await srv.close();
    await api.stop();
    NOW = NOWB = T0;
}

/* ======================= 8. canaries ======================= */

function walk(d, out) {
    let list = [];
    try { list = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { return out; }
    list.forEach((x) => { const f = path.join(d, x.name); if (x.isDirectory()) walk(f, out); else if (x.isFile()) out.push(f); });
    return out;
}
async function checkCanaries() {
    const all = LOGS.concat(TG_LOGS).join('');
    const secret = TG_TOKEN.split(':')[1];
    ok(all.length > 0 && all.indexOf(secret) < 0 && all.indexOf('tokenCanary') < 0, '8 the token is in no log line of the receiver or the bridge', LOGS.length + ' + ' + TG_LOGS.length + ' lines');
    ok(all.indexOf(String(CHAT)) < 0 && all.indexOf(String(OTHER)) < 0, '8 no chat id in a log line');
    ok(SECRET_CODES.length && SECRET_CODES.every((c) => all.indexOf(c) < 0) && all.indexOf('12345678') < 0 && all.indexOf('87654321') < 0, '8 no binding code in a log line');
    ok(!/STATUS-TEXT|TRIP-ONE|Проверка: бот работает/.test(all), '8 no message text in a log line');
    const files = [];
    TMP.forEach((d) => walk(d, files));
    const hit = files.filter((f) => { try { return fs.readFileSync(f).indexOf(secret) >= 0; } catch (e) { return false; } });
    ok(files.length > 10 && !hit.length, '8 the token is in no file under data/ (' + files.length + ' files)', hit.join(' '));
    // the pages of a receiver whose bridge has the token: none of it
    const d = tmpDir();
    const srv = await startRecv(d, { RECV_TG_TOKEN: TG_TOKEN });
    const pages = [await get(srv, '/tg'), await get(srv, '/records'), await get(srv, '/')];
    ok(pages.every((p) => p.status === 200 && p.text.indexOf(secret) < 0), '8 RECV_TG_TOKEN in the receiver\'s environment: not on any page (the receiver never reads it)');
    await srv.close();
    const src = ['report_web.js', 'report_pages.js', 'report_store.js', 'report_text.js', 'report_calc.js', 'report_io.js'].map((f) => fs.readFileSync(path.join(ROOT, 'server', 'lib', f), 'utf8')).join('');
    ok(!/env\.RECV_TG_TOKEN|env\[['"]RECV_TG_TOKEN/.test(src), '8 the receiver\'s module never reads RECV_TG_TOKEN from the environment');
}

/* ======================= 13. the car's own runs (receiver 0.31.1) ======================= */

const BOOT2 = '3f1c2b9a-0000-4000-8000-0000000000b2';
/** A run as the car's meta.runs holds it (rec_format cleanRun): kind k, t s from mono m0; o: q, hz, gap, mode, g0, g1. */
function carRun(k, t, m0, o) {
    const s = Math.round(m0);
    return Object.assign({ k, t, m0: s, m1: s + Math.round(t * 1000), n: Math.round(t * 10) + 1, hz: 10.1, gap: 130, q: 'ok', mode: 'sport', g0: null, g1: null }, o || {});
}

/**
 * The car's timer itself (shared/runs.js) fed straight with the speed samples the rows carry (their fresh bits; without
 * the mask, a change; the first row's value), its timers on a clock of its own: -> its runs as it hands them over.
 */
function carTimer(rows) {
    let now = 0, timer = null;
    const out = [];
    const r = new CarRuns({ mono: () => now, now: () => 0, setTimeout: (fn, ms) => (timer = { fn, at: now + ms }), clearTimeout: (h) => { if (timer === h) timer = null; } });
    r.onRun((x) => out.push(x));
    const fire = (t) => { while (timer && timer.at <= t) { const h = timer; timer = null; now = h.at; h.fn(); } };
    const iv = F.INDEX.speed_kmh;
    let prev;
    rows.forEach((x, i) => {
        const v = F.cellNumber(x.cells[iv]);
        const fresh = i === 0 || (x.fresh === '' ? prev !== v : F.freshHas(x.fresh, iv));
        prev = v;
        if (!fresh || v === null) return;
        fire(x.m);
        now = x.m;
        r.sample({ speedVehicleCentreOfGravity: v * 64 }, x.m);
    });
    fire(Infinity);
    return out;
}

async function checkCarRuns() {
    const TRIPX = '20261216-1830-car001';
    const vals = { gear: (t) => (t < 6 ? 1 : 3), ambient_temp_c: () => 7.5, oil_temp_c: () => 92, drive_mode: () => 'SPORT', program: () => 'S', g_long: (t) => (t > 3 && t < 6 ? 0.62 : 0.1) };
    const off = T0 - MONO0;
    const base = { durS: 20, off, app: '0.31.0', vals, speed: launchV(3) };
    const L0 = MONO0 + (3 + tau(1)) * 1000;                 // the launch at 3 s passes 1 km/h here (mono)
    const one = (o) => calcRows(sim(o), o);
    const brief = (res) => JSON.stringify(res.runs.map((r) => [r.kind, r.t_s, r.source, r.quality, r.seq]));
    // the car's run is the report's: its t, q and rate; its gears; the rest of the conditions from the rows at its m0
    const cr = carRun('0-100', 4.93, L0, { g0: 2, g1: 3, hz: 10.4 });
    let res = one(Object.assign({}, base, { runs: (i) => (i === 0 ? [cr] : []) }));
    let z = runOf(res, '0-100');
    ok(z.length === 1 && z[0].source === 'car' && z[0].t_s === 4.93 && z[0].quality === 'ok' && z[0].rate_hz === 10.4 && z[0].gear_start === 2 && z[0].gear_end === 3 &&
        z[0].ambient_c === 7.5 && z[0].oil_c === 92 && z[0].drive_mode === 'SPORT' && z[0].program === 'S' && z[0].max_g_long === 0.62 && z[0].at === cr.m0 + off && z[0].seq === 0,
    '13 a 0.31 segment with the car\'s run: taken as the car says (4.93 s, ok, 10.4 Hz, its gears), source car; outside, oil, mode, program, max g and the utc from the rows at its m0', JSON.stringify(res.runs));
    ok(res.runs.length === 1, '13 ... nothing of the server\'s own search in segments with the car\'s list (the launch\'s 80-120, not in the list, is not added)', brief(res));
    res = one(Object.assign({}, base, { runs: () => [carRun('0-100', 4.5, L0, { q: 'low', hz: 6.2, gap: 310 })] }));
    ok(res.runs.length === 1 && res.runs[0].quality === 'low' && res.runs[0].source === 'car' && C.bestRun(res.runs, '0-100', true) === null,
        '13 the car says low (6.2 Hz): kept as low, never a record (no best among the ok ones)', brief(res));
    res = one(Object.assign({}, base, { runs: () => [] }));
    ok(res.runs.length === 0, '13 0.31 segments with an empty list and a launch in the rows: no run (the car\'s timer is the word: it aborted or dropped it)', brief(res));
    res = one(Object.assign({}, base, { runs: () => [], speed: (t) => (t < 3 ? 0 : Math.min(140, 45 * (t - 3))) }));
    ok(res.runs.length === 0 && res.dropped === 0, '13 ... a 2.2 s launch there is not counted as dropped either', res.dropped);
    // old segments, bad lists
    res = one(Object.assign({}, base, { app: '0.30.0' }));
    z = runOf(res, '0-100');
    ok(z.length === 1 && z[0].source === 'rows' && Math.abs(z[0].t_s - EXP_0100) <= 0.05 && runOf(res, '80-120').length === 1 && runOf(res, '80-120')[0].source === 'rows',
        '13 old segments (app 0.30, no runs in the meta): the server\'s own search, source rows', brief(res));
    res = one(Object.assign({}, base, { runs: () => ({ k: '0-100' }) }));
    z = runOf(res, '0-100');
    ok(z.length === 1 && z[0].source === 'rows' && Math.abs(z[0].t_s - EXP_0100) <= 0.05 && JSON.stringify(res.runs_bad) === '[0]',
        '13 a bad meta.runs (not a list): ignored, with its warning (runs_bad [0]); that segment gets the server\'s own search', brief(res) + ' ' + JSON.stringify(res.runs_bad));
    res = one(Object.assign({}, base, { runs: () => [cr, 'x'] }));
    z = runOf(res, '0-100');
    ok(z.length === 1 && z[0].source === 'car' && z[0].t_s === 4.93 && runOf(res, '80-120').length === 1 && runOf(res, '80-120')[0].source === 'rows' && JSON.stringify(res.runs_bad) === '[0]',
        '13 a list with one bad run: the good one is taken; the rows\' 0-100 of the same launch (finishing 0.7 s from it) is not doubled; the 80-120 the list lacks comes from the rows', brief(res));
    // a segment border: the launch's rows in segment 0 (its list refused), the car's run in segment 1's list
    const border = (d) => one(Object.assign({}, base, { segS: 10, runs: (i) => (i === 0 ? 'bad' : [carRun('0-100', Math.round((EXP_0100 + d) * 100) / 100, L0)]) }));
    res = border(0.9);
    z = runOf(res, '0-100');
    ok(z.length === 1 && z[0].source === 'car' && z[0].seq === 0 && z[0].gear_start === 1 && runOf(res, '80-120').length === 1,
        '13 across a segment border: the car\'s run in the next segment\'s list and the rows\' run of the same launch (finishes 0.9 s apart) in the segment before: once, the car\'s, its conditions from the segment before; the rows\' 80-120 (another kind, finishing near it) kept', brief(res));
    res = border(1.1);
    ok(runOf(res, '0-100').length === 2, '13 ... finishes 1.1 s apart: two runs', brief(res));
    // two boots with the same mono: no match across them
    const oA = Object.assign({}, base, { app: '0.30.0', final: false });
    const oB = Object.assign({}, base, { boot: BOOT2, seq0: 1, runs: () => [carRun('0-100', 4.3, L0)] });
    res = calcSegs(segsOf(sim(oA), Object.assign({ trip: TRIPX }, oA)).concat(segsOf(sim(oB), Object.assign({ trip: TRIPX }, oB))));
    z = runOf(res, '0-100');
    ok(z.length === 2 && z[0].source === 'rows' && z[1].source === 'car' && z[1].t_s === 4.3 && z[1].seq === 1,
        '13 two boots, the mono clock from the same value: the rows\' run of the first and the car\'s of the second (finishing at the same mono) are two runs', brief(res));
    // the car's run whose rows never came (their segment lost)
    const oL = Object.assign({}, base, { segS: 10, runs: (i) => (i === 1 ? [carRun('0-100', 4.61, L0, { g0: 1, g1: 2, mode: 'comfort' })] : []) });
    res = calcSegs(segsOf(sim(oL), Object.assign({ trip: TRIPX }, oL)).slice(1));
    z = runOf(res, '0-100');
    ok(z.length === 1 && z[0].source === 'car' && z[0].t_s === 4.61 && z[0].gear_start === 1 && z[0].gear_end === 2 && z[0].drive_mode === 'comfort' && z[0].ambient_c === null &&
        z[0].max_g_long === null && z[0].at === Math.round(L0) + off && z[0].seq === 1,
    '13 the car\'s run whose rows never came (their segment lost): taken; gears and mode from the car, the utc by its segment\'s clock', JSON.stringify(res.runs));
    // the rows' search: a stretch's first row, the trip's last row, lost first samples
    const oH = { durS: 40, off, segS: 10, speedMode: 'change', speed: launchV(23), vals };
    const segH = segsOf(sim(oH), Object.assign({ trip: TRIPX }, oH));
    res = calcSegs([segH[0]].concat(segH.slice(2)));
    z = runOf(res, '0-100');
    ok(z.length === 1 && Math.abs(z[0].t_s - EXP_0100) <= 0.05, '13 standing, a segment lost, then a launch (the speed on change: no sample since the 0 in the lost one): found, the first row\'s held 0 counts', brief(res));
    res = one({ durS: 7.4, off, speed: launchV(3), vals });
    ok(runOf(res, '0-100').length === 1, '13 the trip\'s last row is the first over 100: the run is found all the same (the silence after it fixes the finish)', brief(res));
    res = one({ durS: 20, off, speed: launchV(3), deadZone: 15, vals });
    ok(runOf(res, '0-100').length === 0 && runOf(res, '80-120').length === 1,
        '13 a launch\'s first samples lost (the speed reads 0 up to 15 km/h): no 0-100, as the car (its start held at the extrapolation\'s bound: aborted); the 80-120 still', brief(res));
    // the server's search is the car's own timer: the same samples, the same runs
    const calcMod = require.cache[require.resolve(path.join(ROOT, 'server', 'lib', 'report_calc.js'))];
    ok(calcMod && calcMod.children.some((m) => m.filename === path.join(ROOT, 'shared', 'runs.js')) && C.TH.gapMs === F.RUN.GAP_MS &&
        !['standKmh', 'standMs', 'creepMs', 'startKmh', 'dropKmh', 'runMaxMs', 'okHz', 'okGapMs', 'min0100', 'min80120', 'staleMs', 'backMs'].some((k) => k in C.TH),
    '13 report_calc.js requires shared/runs.js itself (the car\'s file) and keeps no run thresholds of its own (rec_format RUN)');
    [
        ['10 Hz on change, jitter ±30 ms', { speedMode: 'change', jitterMs: 30 }],
        ['a 3 km/h dead zone', { deadZone: 3, jitterMs: 30 }],
        ['without the fresh mask', { speedMode: 'nomask', jitterMs: 30 }],
        ['43 Hz', { rowMs: 1000 / 43, jitterMs: 5 }],
        ['80-120 rolling', { speed: (t) => (t < 5 ? 60 : Math.min(130, 60 + 15 * (t - 5))), speedMode: 'change', jitterMs: 30 }]
    ].forEach((c) => {
        const o = Object.assign({ durS: 20, off, speed: launchV(3), vals }, c[1]);
        const rows = sim(o);
        const mine = calcRows(rows, o).runs, car = carTimer(rows).filter((x) => F.RUN.KINDS.indexOf(x.k) >= 0);
        const same = car.length > 0 && mine.length === car.length &&
            car.every((x) => mine.some((m) => m.kind === x.k && m.t_s === x.t && m.rate_hz === x.hz && m.quality === x.q && m.at === x.m0 + off));
        ok(same, '13 the server\'s search is the car\'s timer: ' + c[0] + ', the rows\' samples give the runs shared/runs.js gives fed with them (t, rate, quality, start)',
            JSON.stringify([mine.map((m) => [m.kind, m.t_s, m.rate_hz, m.quality, m.at - off]), car.map((x) => [x.k, x.t, x.hz, x.q, x.m0])]));
    });
    // the order for bests and records: ok first, the car's own before the rows' search, then the faster
    const rk = [{ kind: '0-100', t_s: 4.2, quality: 'ok', source: 'rows' }, { kind: '0-100', t_s: 4.9, quality: 'ok', source: 'car' }, { kind: '0-100', t_s: 4.0, quality: 'low', source: 'car' }];
    ok(C.bestRun(rk, '0-100', false) === rk[1] && rk.slice().sort(C.cmpRuns).map((r) => r.t_s).join(',') === '4.9,4.2,4',
        '13 the order of runs: ok before low, the car\'s own before the rows\' search, then the faster');
    const two = (t) => (t < 3 ? 0 : t < 12 ? Math.min(120, A * (t - 3) - Bq * (t - 3) * (t - 3)) : t < 18 ? Math.max(0, 120 - 20 * (t - 12)) : t < 25 ? 0 : Math.min(130, A * (t - 25) - Bq * (t - 25) * (t - 25)));
    res = one(Object.assign({}, base, { durS: 40, segS: 20, speed: two, runs: (i) => (i === 0 ? [cr] : 'bad') }));
    z = runOf(res, '0-100');
    ok(z.length === 2 && z[0].source === 'car' && z[1].source === 'rows' && z[1].t_s < z[0].t_s && C.bestRun(res.runs, '0-100', true) === z[0],
        '13 a trip with the car\'s 4.93 and the rows\' 4.23 (another launch, its segment\'s list refused): the best, so the record and the message, is the car\'s', brief(res));
    // the message's words
    const tx = X.make({ tz: 'UTC' });
    const words = [tx.runText({ kind: '0-100', t_s: 4.93, quality: 'ok', source: 'car' }, true), tx.runText({ kind: '80-120', t_s: 2.81, quality: 'ok', source: 'car' }, false),
        tx.runText({ kind: '0-100', t_s: 5.2, quality: 'low', source: 'car' }, false), tx.runText({ kind: '0-100', t_s: 4.23, quality: 'ok', source: 'rows' }, true),
        tx.runText({ kind: '80-120', t_s: 1.92, quality: 'low' }, false)];
    ok(words.join(' | ') === '0–100 4,9 с (машина, рекорд) | 80–120 2,8 с (машина) | 0–100 5,2 с (машина, неточно) | 0–100 4,2 с (рекорд) | 80–120 1,9 с (неточно)',
        '13 the message\'s runs: the one word «машина» for the car\'s own time; the rest as before', words.join(' | '));

    // through the receiver: an old trip, a 0.31 trip, a refused list, an empty one; the pages, the message, the log
    const dir = tmpDir();
    NOW = T0;
    let srv = await startRecv(dir);
    let pg = await get(srv, '/records');
    ok(pg.status === 200 && pg.text.indexOf(P.EMPTY) > 0 && /замеряет сама машина/.test(P.EMPTY), '13 /records with no runs yet: the car times them, the server finds them in older apps\' trips', P.EMPTY);
    const out = path.join(dir, 'tg', 'out');
    fs.writeFileSync(path.join(out, 'status.json'), JSON.stringify({ on: true, bot: 'catrec_test_bot', at: NOW }));
    fs.writeFileSync(path.join(out, 'chat.json'), JSON.stringify({ chat_id: CHAT, bound_at: T0 - HOUR, bind_n: 1 }));
    const launch25 = Object.assign({}, DRIVE, { speed: (t) => (t < 20 ? 20 : t < 22 ? 20 - 10 * (t - 20) : t < 25 ? 0 : Math.min(130, A * (t - 25) - Bq * (t - 25) * (t - 25))) });
    const Lx = MONO0 + (25 + tau(1)) * 1000;
    const tOld = '20261216-1700-cr0001', tNew = '20261216-1720-cr0002', tBad = '20261216-1740-cr0003', tNone = '20261216-1750-cr0004';
    const carList = [carRun('0-100', 4.93, Lx, { g0: 1, g1: 2 }), carRun('80-120', 2.81, Lx + 3300, { g0: 2, g1: 3, hz: 41.6 })];
    await upload(srv, tripSegs(tOld, 120, T0 - 50 * 60000, launch25));
    await upload(srv, tripSegs(tNew, 120, T0 - 30 * 60000, Object.assign({ app: '0.31.0', runs: (i) => (i === 0 ? carList : []) }, launch25)));
    await upload(srv, tripSegs(tBad, 120, T0 - 20 * 60000, Object.assign({ app: '0.31.0', runs: (i) => (i === 0 ? 'bad' : []) }, launch25)));
    await upload(srv, tripSegs(tNone, 120, T0 - 10 * 60000, Object.assign({ app: '0.31.0', runs: () => [] }, launch25)));
    await srv.hook.sweep();
    await srv.hook.sweep();
    const rep = (trip) => readJ(path.join(dir, 'reports', CAR, trip + '.json'));
    const qtext = (trip) => { const q = readJ(path.join(dir, 'tg', 'queue', 'trip-' + CAR + '-' + trip + '.json')); return q ? q.text.split('\n')[1] : null; };
    const rNew = rep(tNew), rOld = rep(tOld), rBad = rep(tBad), rNone = rep(tNone);
    ok(rNew && rNew.runs.length === 2 && rNew.runs.every((r) => r.source === 'car') && rNew.best['0-100'].t_s === 4.93 && rNew.best['80-120'].t_s === 2.81 && rNew.best['80-120'].rate_hz === 41.6 &&
        rOld && rOld.runs.length === 2 && rOld.runs.every((r) => r.source === 'rows'),
    '13 through the receiver: the 0.31 trip\'s report has the car\'s runs (source car), the 0.30 trip\'s the server\'s own (source rows)', JSON.stringify([rNew && rNew.runs, rOld && rOld.runs]));
    ok(rNew && JSON.stringify(rNew.records) === '["0-100","80-120"]' && qtext(tNew) === '0–100 4,9 с (машина, рекорд) · 80–120 2,8 с (машина, рекорд)' &&
        qtext(tOld) === '0–100 4,2 с (рекорд) · 80–120 1,9 с (рекорд)',
    '13 the car\'s own times are records over the server\'s older estimates (4.93 over 4.23); the message says «машина», the old trip\'s line as before', JSON.stringify([rNew && rNew.records, qtext(tNew), qtext(tOld)]));
    const ix = readJ(path.join(dir, 'reports', CAR, 'index.json'));
    const recs = readJ(path.join(dir, 'reports', CAR, 'records.json'));
    ok(ix && ix.trips[tNew].runs.every((r) => r.source === 'car') && ix.trips[tOld].runs.every((r) => r.source === 'rows') && recs && recs.top['0-100'][0].trip === tNew &&
        recs.top['0-100'][0].source === 'car' && recs.top['0-100'][1].trip === tOld,
    '13 index.json and records.json keep the source; the tens put the car\'s own first', JSON.stringify(recs && recs.top['0-100'].map((r) => [r.trip, r.t_s, r.source])));
    ok(rBad && rBad.runs_bad === 1 && rBad.runs.length === 2 && rBad.runs.every((r) => r.source === 'rows') &&
        LOGS.some((l) => /"ev":"report_runs"/.test(l) && /"lvl":"warn"/.test(l) && l.indexOf('"trip":"' + tBad + '"') > 0 && /"seq":0/.test(l) && /"n":1/.test(l)),
    '13 a trip whose first segment\'s meta.runs is not a list: the server\'s search for it, runs_bad 1 and a report_runs warning (car, trip, seq, n)', JSON.stringify(rBad && [rBad.runs_bad, rBad.runs.length]));
    ok(rNone && rNone.runs.length === 0 && rNone.best['0-100'] === null && qtext(tNone) === 'Масло 95° · антифриз 90° · КПП 80°',
        '13 a 0.31 trip with empty lists: no runs, no runs line in the message', JSON.stringify([rNone && rNone.runs, qtext(tNone)]));
    pg = await get(srv, '/t/' + CAR + '/' + tNew);
    const boxOf = (t) => t.slice(t.indexOf('<h2>Отчёт'), t.indexOf('<h2>Отчёт') + 3000);
    ok(/4,93 с <span class="muted">машина<\/span> <b>рекорд<\/b>/.test(pg.text) && boxOf(pg.text).indexOf(P.CAR_NOTE) > 0, '13 the trip page: «машина» after the car\'s time, «рекорд», the note what it means', boxOf(pg.text));
    pg = await get(srv, '/t/' + CAR + '/' + tOld);
    ok(pg.status === 200 && boxOf(pg.text).indexOf('машина') < 0 && /4,2\d с/.test(boxOf(pg.text)), '13 ... the old trip\'s: no «машина»');
    pg = await get(srv, '/records');
    ok(/<dt>0–100<\/dt><dd>4,93 с <span class="muted">машина<\/span> · /.test(pg.text) && pg.text.indexOf(P.CAR_NOTE) > 0, '13 /records: the best 0-100 is the car\'s own, marked «машина», with the note', pg.text.slice(pg.text.indexOf('<h1>'), pg.text.indexOf('<h1>') + 600));
    // a report of receiver 0.31.0 (its basis without calc): computed again once, quietly. The checks' login on the new
    // server queues its own note (receiver 0.34.1: auth-login-*), so only the trip messages are counted
    const tripQ = () => fs.readdirSync(path.join(dir, 'tg', 'queue')).filter((f) => /^trip-/.test(f)).length;
    const qn = tripQ();
    const ixf = path.join(dir, 'reports', CAR, 'index.json');
    const ix2 = readJ(ixf);
    delete ix2.trips[tNew].basis.calc;
    fs.writeFileSync(ixf, JSON.stringify(ix2));
    const rf = path.join(dir, 'reports', CAR, tNew + '.json');
    const r2 = readJ(rf);
    delete r2.basis.calc;
    r2.runs = [];
    fs.writeFileSync(rf, JSON.stringify(r2));
    await srv.close();
    srv = await startRecv(dir);
    pg = await get(srv, '/t/' + CAR + '/' + tNew);
    const said = /Отчёт скоро пересчитается\./.test(pg.text);
    NOW += 60000;
    const sw = await srv.hook.sweep();
    const r3 = readJ(rf);
    ok(said && sw.done === 1 && r3.basis.calc === W.CALC && r3.runs.length === 2 && r3.runs[0].source === 'car' && r3.queued && tripQ() === qn,
        '13 a report made by receiver 0.31.0 (no calc in its basis): «Отчёт скоро пересчитается», then computed again once with the car\'s runs, no second message', JSON.stringify([said, sw, r3.basis]));
    await srv.close();

    // the update over many reports of 0.31.0 (review S-1 of 17.12.2026): they are made again before any newer trip,
    // oldest first. 0.31.0 kept the rows' estimate (no source) also for a 0.31 trip the car timed at 4.80: a trip judged
    // against that entry took its 5.00 or 4.90 of the car's for a record, for good
    const dm = tmpDir();
    NOW = T0;
    srv = await startRecv(dm);
    fs.writeFileSync(path.join(dm, 'tg', 'out', 'status.json'), JSON.stringify({ on: true, bot: 'catrec_test_bot', at: NOW }));
    fs.writeFileSync(path.join(dm, 'tg', 'out', 'chat.json'), JSON.stringify({ chat_id: CHAT, bound_at: T0 - 9 * 24 * HOUR, bind_n: 1 }));
    const app31 = (t) => Object.assign({ app: '0.31.0', runs: (i) => (i === 0 ? [carRun('0-100', t, Lx)] : []) }, launch25);
    const tO = '20261210-0900-mg0000', tA = '20261214-1700-mg0001', tB = '20261216-1230-mg0002', tC = '20261216-1820-mg0003';
    await upload(srv, tripSegs(tO, 120, T0 - 6 * 24 * HOUR, launch25));
    await upload(srv, tripSegs(tA, 120, T0 - 2 * 24 * HOUR, app31(4.80)));
    await upload(srv, tripSegs(tB, 120, T0 - 5 * HOUR, app31(5.00)));
    const m0 = await srv.hook.sweep();
    // what receiver 0.31.0 left: no calc in the basis, the rows' runs without a source in index.json
    const ixm = path.join(dm, 'reports', CAR, 'index.json');
    const repM = (t) => readJ(path.join(dm, 'reports', CAR, t + '.json'));
    const ixM = readJ(ixm);
    const est = ixM.trips[tO].runs.map((r) => { const x = Object.assign({}, r); delete x.source; return x; });
    [tO, tA, tB].forEach((t) => {
        delete ixM.trips[t].basis.calc;
        ixM.trips[t].runs = est.map((r) => Object.assign({}, r));
        const r = repM(t);
        delete r.basis.calc;
        fs.writeFileSync(path.join(dm, 'reports', CAR, t + '.json'), JSON.stringify(r));
    });
    fs.writeFileSync(ixm, JSON.stringify(ixM));
    const qm = fs.readdirSync(path.join(dm, 'tg', 'queue')).length;
    await srv.close();
    srv = await startRecv(dm);
    NOW += 60000;
    await upload(srv, tripSegs(tC, 120, NOW - 10 * 60000, app31(4.90)));
    NOW += 60000;
    const m1 = await srv.hook.sweep();
    const ixN = readJ(ixm);
    const a0100 = (t) => JSON.stringify(ixN.trips[t].runs.filter((r) => r.kind === '0-100').map((r) => [r.t_s, r.source]));
    ok(m0.done === 3 && m0.left === 0 && qm === 1 && m1.done === 3 && m1.left === 1 && repM(tC) === null && [tO, tA, tB].every((t) => ixN.trips[t].basis.calc === W.CALC) &&
        a0100(tA) === '[[4.8,"car"]]' && a0100(tB) === '[[5,"car"]]' && JSON.stringify(repM(tB).records) === '[]' && repM(tB).queued,
    '13 after the update the reports of 0.31.0 go first, oldest first: the 0.31 trip of 2 days ago has the car\'s 4.80 before the one of 5 h ago is judged (its 5.00 no record); a trip that just ended waits',
    JSON.stringify([m0, qm, m1, repM(tC) && repM(tC).records, a0100(tA), repM(tB) && repM(tB).records]));
    const m2 = await srv.hook.sweep();
    const rC = repM(tC);
    const qC = readJ(path.join(dm, 'tg', 'queue', 'trip-' + CAR + '-' + tC + '.json'));
    const topM = readJ(path.join(dm, 'reports', CAR, 'records.json')).top['0-100'].map((r) => [r.trip, r.t_s, r.source]);
    ok(m2.done === 1 && m2.left === 0 && rC && JSON.stringify(rC.records) === '[]' && qC && qC.text.split('\n')[1] === '0–100 4,9 с (машина)' && qC.silent === false &&
        fs.readdirSync(path.join(dm, 'tg', 'queue')).length === qm + 1 &&
        JSON.stringify(topM.slice(0, 3)) === JSON.stringify([[tA, 4.8, 'car'], [tC, 4.9, 'car'], [tB, 5, 'car']]) && topM[3][0] === tO && topM[3][2] === 'rows',
    '13 ... then the trip that just ended: the car\'s 4.90 is no record over the 4.80 of 2 days ago, nor in its message; one message more; the tens in order',
    JSON.stringify([m2, rC && rC.records, qC && qC.text.split('\n')[1], topM]));
    await srv.close();
}

/* ======================= 9. memory ======================= */

const HEAP_MB = 40;
async function checkMemory() {
    const dir = tmpDir();
    NOW = T0;
    const srv = await startRecv(dir);
    const t0 = Date.now();
    const segs = tripSegs('20261216-1400-mem001', 3 * 3600, T0 - 2 * 60000, Object.assign({}, DRIVE, {
        speed: (t) => { const k = t % 300; return k < 5 ? 0 : k < 25 ? Math.min(130, A * (k - 5) - Bq * (k - 5) * (k - 5)) : 60 + 30 * Math.sin(t / 40); },
        vals: Object.assign({}, DRIVE.vals, { g_long: (t) => 0.2 * Math.sin(t), g_lat: (t) => 0.3 * Math.cos(t / 3), boost_fes_kpa: (t) => 100 + 50 * Math.sin(t / 5), intake_temp_c: () => 30 }),
        tyres: () => ({ fl: 2.5, fr: 2.5, rl: 2.6, rr: 2.6 })
    }));
    const st = await upload(srv, segs);
    info('9 a 3 h trip (' + segs.length + ' segments x 600 rows) made and uploaded in ' + ((Date.now() - t0) / 1000).toFixed(1) + ' s');
    ok(st.every((x) => x === 201) && segs.length === 180, '9 the 3 h trip stored', st.filter((x) => x !== 201).length);
    await srv.close();
    const c = childProcess.spawnSync(process.execPath, ['--max-old-space-size=' + HEAP_MB, '--expose-gc', __filename, '--heap-child', dir], { encoding: 'utf8', timeout: 120000 });
    let o = null;
    try { o = JSON.parse(String(c.stdout).trim().split('\n').pop()); } catch (e) { o = null; }
    ok(c.status === 0 && o && o.done === 1 && o.runs >= 30, '9 the report of a 3 h trip under a ' + HEAP_MB + ' MB heap (one segment at a time)', 'exit ' + c.status + ' ' + String(c.stderr).slice(-300) + ' ' + String(c.stdout).slice(-300));
    if (o) info('9 heap: idle ' + (o.base / 1048576).toFixed(1) + ' MB, peak ' + (o.peak / 1048576).toFixed(1) + ' MB (garbage included); the report took ' + o.ms + ' ms, ' + o.runs + ' runs');
}

async function heapChild(dir) {
    let hook = null;
    const srv = await R.start({ env: RC.envFor(dir, { RECV_TOKENS: CAR + ':' + TOK }), sink: () => {}, over: { now: () => T0 + HOUR, reportFirstMs: 10 * HOUR, reportHook: (h) => { hook = h; } } });
    if (global.gc) global.gc();
    const base = process.memoryUsage().heapUsed;
    let peak = base;
    const timer = setInterval(() => { const h = process.memoryUsage().heapUsed; if (h > peak) peak = h; }, 2);
    const t0 = Date.now();
    const r = await hook.sweep();
    const ms = Date.now() - t0;
    clearInterval(timer);
    const rep = readJ(path.join(dir, 'reports', CAR, '20261216-1400-mem001.json'));
    await srv.close();
    process.stdout.write(JSON.stringify({ base, peak, ms, done: r.done, runs: rep ? rep.runs_n : -1 }) + '\n');
}

/* ======================= 10. one writer ======================= */

async function checkOneWriter() {
    // the bridge with tg/in read-only (it only reads there); the queue stays writable (it deletes what it sent)
    NOWB = T0;
    const api = fakeApi(TG_TOKEN);
    await api.start();
    const d = tmpDir();
    const tg = path.join(d, 'tg');
    control(tg, { bind: { code_sha256: sha('13572468'), exp: NOWB + HOUR, n: 1 }, unbind_n: 0, test_n: 0 });
    fs.writeFileSync(path.join(tg, 'in', 'answers.json'), JSON.stringify({ status: 'S', last: 'L', help: 'H' }));
    queueMsg(tg, 'test-1', 'ONE-WRITER');
    fs.chmodSync(path.join(tg, 'in'), 0o500);
    const n0 = TG_LOGS.length;
    const b = startBridge(tg, api);
    api.updates.push(msgUpdate(CHAT, '/start 13572468'), msgUpdate(CHAT, '/status'));
    await until(() => api.sends(CHAT).length >= 3 && !exists(path.join(tg, 'queue', 'test-1.json')), 10000);
    await b.close();
    fs.chmodSync(path.join(tg, 'in'), 0o700);
    const bad = TG_LOGS.slice(n0).filter((l) => /"lvl":"(warn|error)"/.test(l));
    ok(api.sends(CHAT).length === 3 && !bad.length, '10 the bridge with tg/in 0500: binds, answers, sends; no write error', bad.join(' ').slice(0, 300) + ' sends ' + api.sends(CHAT).length);
    // ... and a paper from the phone app, handed over as the receiver does it (report_uploads.js): the bridge reads it out of tg/in/up and
    // has Claude read it, with both folders read-only; no chat is bound
    const d2 = tmpDir(), tg2 = path.join(d2, 'tg'), upDir = path.join(tg2, 'in', 'up'), upId = 'ab'.repeat(16);
    const shot = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 900 >> 8, 900 & 255, 1200 >> 8, 1200 & 255, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1, 0xff, 0xda, 0, 8, 1, 1, 0, 0, 63, 0]), crypto.randomBytes(3000).map((x) => (x === 0xff ? 0 : x)), Buffer.from([0xff, 0xd9])]);
    const claude = { reads: 0, server: null };
    claude.server = http.createServer((req, res) => {
        const parts = [];
        req.on('data', (x) => parts.push(x));
        req.on('end', () => {
            const count = req.url === '/v1/messages/count_tokens', model = (/"model":"([a-z0-9.-]+)"/.exec(Buffer.concat(parts).toString('latin1')) || [])[1];
            const one = { kind: 'other', title: 'Paper', pages: [1], date: '', time: '', seller: '', currency: 'RSD', total: 100, odometer_km: null, fuel: null, items: [], services: [], next_service: null, unclear: '' };
            if (!count) claude.reads++;
            res.writeHead(200, { 'content-type': 'application/json', 'request-id': 'req_10' });
            res.end(JSON.stringify(count ? { input_tokens: 2000 } : { id: 'msg_10', type: 'message', role: 'assistant', model, content: [{ type: 'text', text: JSON.stringify({ papers: [one] }) }], stop_reason: 'end_turn', usage: { input_tokens: 5000, output_tokens: 1000 } }));
        });
    });
    await new Promise((r) => claude.server.listen(0, '127.0.0.1', r));
    fs.mkdirSync(upDir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(path.join(upDir, upId + '-1.jpg'), shot, { mode: 0o600 });
    fs.writeFileSync(path.join(upDir, upId + '.json'), JSON.stringify({ v: 1, id: upId, at: NOWB, note: null, pages: [{ ext: 'jpg', size: shot.length }] }), { mode: 0o600 });
    const look = () => fs.readdirSync(upDir).sort().map((f) => { const st = fs.lstatSync(path.join(upDir, f)); return [f, st.mode & 0o777, st.mtimeMs, sha(fs.readFileSync(path.join(upDir, f)))].join(' '); });
    const was = look();
    fs.chmodSync(upDir, 0o500);
    fs.chmodSync(path.join(tg2, 'in'), 0o500);
    const n2 = TG_LOGS.length;
    const b2 = startBridge(tg2, api, { claude: 'http://127.0.0.1:' + claude.server.address().port }, undefined, { RECV_CLAUDE_KEY: 'test-key-0123456789abcdef-NOT-A-KEY' });
    const jobOf = () => ((readJ(path.join(tg2, 'out', 'papers.json')) || { papers: [] }).papers || []).find((j) => j.up === upId);
    await until(() => (jobOf() || {}).state === 'read', 10000);
    await b2.close();
    const j2 = jobOf() || { pages: [{}] }, bad2 = TG_LOGS.slice(n2).filter((l) => /"lvl":"(warn|error)"/.test(l));
    const mine = (() => { try { return fs.readFileSync(path.join(tg2, 'out', 'papers', String(j2.pages[0].name))).equals(shot); } catch (e) { return false; } })();
    ok(j2.state === 'read' && j2.bills === 1 && claude.reads === 1 && j2.pages[0].name === j2.n + '-1.jpg' && mine && JSON.stringify(look()) === JSON.stringify(was) && !bad2.length,
        '10 the bridge with tg/in and tg/in/up 0500: takes a paper of the phone app and reads it out of there, changes nothing there; no write error',
        bad2.join(' ').slice(0, 300) + ' ' + JSON.stringify([j2.state, j2.why, j2.bills, claude.reads, j2.pages[0].name, mine, look().length]));
    fs.chmodSync(path.join(tg2, 'in'), 0o700);
    fs.chmodSync(upDir, 0o700);
    await new Promise((r) => { claude.server.close(() => r()); claude.server.closeAllConnections(); });
    await api.stop();
    // the receiver with tg/out read-only: sweep, queue, pages, actions
    const rd = tmpDir();
    NOW = T0;
    const srv = await startRecv(rd);
    fs.writeFileSync(path.join(rd, 'tg', 'out', 'status.json'), JSON.stringify({ on: true, at: NOW }));
    fs.writeFileSync(path.join(rd, 'tg', 'out', 'chat.json'), JSON.stringify({ chat_id: CHAT, bound_at: T0, bind_n: 1 }));
    fs.chmodSync(path.join(rd, 'tg', 'out'), 0o500);
    const m0 = LOGS.length;
    await upload(srv, tripSegs('20261216-1815-ow0001', 120, T0 - 60000, DRIVE));
    await srv.hook.sweep();
    const pages = [await get(srv, '/tg'), await get(srv, '/records'), await get(srv, '/t/' + CAR + '/20261216-1815-ow0001')];
    const acts = [await formPost(srv, '/tg/code'), await formPost(srv, '/tg/test')];
    fs.chmodSync(path.join(rd, 'tg', 'out'), 0o700);
    const badR = LOGS.slice(m0).filter((l) => /"lvl":"(warn|error)"/.test(l));
    const q10 = fs.readdirSync(path.join(rd, 'tg', 'queue')).sort();
    ok(pages.every((p) => p.status === 200) && acts.every((a) => a.status === 303 && /m=(code|test)$/.test(a.headers.location)) && !badR.length &&
        q10.length === 3 && q10.filter((f) => /^trip-/.test(f)).length === 1 && q10.indexOf('test-1.json') >= 0 && q10.filter((f) => /^auth-login-\d+-[0-9a-f]{6}\.json$/.test(f)).length === 1,
    '10 the receiver with tg/out 0500: report, queue (the trip, «Проверить», the login\'s note), pages and actions work; no write error', badR.join(' ').slice(0, 300) + acts.map((a) => a.headers.location).join(',') + ' ' + q10.join(','));
    // ... and it takes a paper from the phone app: a bridge that reads (its status), a phone, a page and «send», with tg/out read-only again
    fs.writeFileSync(path.join(rd, 'tg', 'out', 'status.json'), JSON.stringify({ on: true, why: null, at: NOW, chat: true, papers: { on: true, why: null, month_usd: 0, limit_usd: 10, month_n: 0 } }));
    fs.chmodSync(path.join(rd, 'tg', 'out'), 0o500);
    const m1 = LOGS.length, phoneKey = crypto.randomBytes(32).toString('base64url'), pid = 'cd'.repeat(16), pic = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), crypto.randomBytes(2000)]);
    await formPost(srv, '/phones/open', {});
    const app = (p, body, type) => RC.send(srv, { method: 'POST', path: '/api/app/v1/' + p, body, headers: { authorization: 'Bearer ' + phoneKey, 'content-type': type } });
    const paired = await RC.send(srv, { method: 'POST', path: '/api/app/v1/pair', body: JSON.stringify({ code: (await get(srv, '/ui/api/phones')).json.code, key_sha256: sha(phoneKey), name: 'Phone', app: '0.2.0' }), headers: { 'content-type': 'application/json' } });
    const took = [paired.status, (await app('upload/page?id=' + pid + '&i=1', pic, 'image/jpeg')).status, (await app('upload/send', JSON.stringify({ id: pid, pages: 1 }), 'application/json')).status];
    const row = ((await RC.send(srv, { path: '/api/app/v1/papers', headers: { authorization: 'Bearer ' + phoneKey } })).json || {}).waiting;
    fs.chmodSync(path.join(rd, 'tg', 'out'), 0o700);
    const badU = LOGS.slice(m1).filter((l) => /"lvl":"(warn|error)"/.test(l)), inUp = fs.readdirSync(path.join(rd, 'tg', 'in', 'up')).sort(), man = readJ(path.join(rd, 'tg', 'in', 'up', pid + '.json')) || {};
    ok(took.join(' ') === '201 201 201' && inUp.join(' ') === pid + '-1.jpg ' + pid + '.json' && fs.readFileSync(path.join(rd, 'tg', 'in', 'up', pid + '-1.jpg')).equals(pic) &&
        JSON.stringify(man) === JSON.stringify({ v: 1, id: pid, at: NOW, note: null, pages: [{ ext: 'jpg', size: pic.length }] }) && Array.isArray(row) && row.length === 1 && row[0].id === pid && row[0].state === 'waiting' && !badU.length,
    '10 the receiver with tg/out 0500: takes a paper from the phone app: the page and the manifest in tg/in/up, a row for the app; no write error', badU.join(' ').slice(0, 300) + ' ' + took.join(' ') + ' ' + inUp.join(',') + ' ' + JSON.stringify(row));
    await srv.close();
}

/* ======================= 11. files from the bridge's side ======================= */

async function checkFiles() {
    const dir = tmpDir();
    NOW = T0;
    const srv = await startRecv(dir);
    const tg = path.join(dir, 'tg');
    const car = path.join(dir, 'cars', CAR);
    fs.mkdirSync(car, { recursive: true });
    fs.writeFileSync(path.join(car, 'canary.txt'), 'a trip');
    // the queue folder swapped for a link to a trip folder: nothing lands there
    fs.writeFileSync(path.join(tg, 'out', 'status.json'), JSON.stringify({ on: true, at: NOW }));
    fs.writeFileSync(path.join(tg, 'out', 'chat.json'), JSON.stringify({ chat_id: CHAT }));
    fs.rmSync(path.join(tg, 'queue'), { recursive: true });
    fs.symlinkSync(path.relative(tg, car), path.join(tg, 'queue'));
    const before = fs.readdirSync(car).sort().join(',');
    await upload(srv, tripSegs('20261216-1820-fs0001', 120, T0 - 60000, DRIVE));
    await srv.hook.sweep();
    const r = await formPost(srv, '/tg/test');
    ok(fs.readdirSync(car).sort().join(',').replace(/,?trips/, '') === before.replace(/,?trips/, '') && r.status === 303 && /m=(nodir|error)/.test(r.headers.location),
        '11 tg/queue made a link to a trip folder: no message lands there; the action says so', fs.readdirSync(car).join(',') + ' ' + r.headers.location);
    fs.unlinkSync(path.join(tg, 'queue'));
    fs.mkdirSync(path.join(tg, 'queue'));
    // tg/in a link: control.json is not written through it
    fs.rmSync(path.join(tg, 'in'), { recursive: true });
    fs.symlinkSync(path.relative(tg, car), path.join(tg, 'in'));
    const r2 = await formPost(srv, '/tg/code');
    ok(!exists(path.join(car, 'control.json')) && /m=(nodir|error)/.test(r2.headers.location), '11 tg/in made a link: control.json is not written through it', r2.headers.location);
    fs.unlinkSync(path.join(tg, 'in'));
    fs.mkdirSync(path.join(tg, 'in'));
    // reads: a link to keys.json, /dev/zero, a FIFO, a huge sparse file, broken JSON
    fs.writeFileSync(path.join(dir, 'secret.json'), JSON.stringify({ on: true, bot: 'leaked_secret', at: NOW }));
    fs.unlinkSync(path.join(tg, 'out', 'status.json'));
    fs.symlinkSync(path.join(dir, 'secret.json'), path.join(tg, 'out', 'status.json'));
    let p = await get(srv, '/tg');
    ok(p.status === 200 && p.text.indexOf('leaked_secret') < 0 && /Telegram выключен/.test(p.text), '11 tg/out/status.json a link to another file: not followed');
    fs.unlinkSync(path.join(tg, 'out', 'status.json'));
    fs.symlinkSync('/dev/zero', path.join(tg, 'out', 'status.json'));
    const t1 = Date.now();
    p = await get(srv, '/tg');
    ok(p.status === 200 && Date.now() - t1 < 2000, '11 ... a link to /dev/zero: refused at once');
    fs.unlinkSync(path.join(tg, 'out', 'status.json'));
    let fifo = false;
    try { childProcess.execFileSync('mkfifo', [path.join(tg, 'out', 'status.json')], { stdio: 'ignore' }); fifo = true; } catch (e) { info('11 no mkfifo: the FIFO check is skipped'); }
    if (fifo) {
        const t2 = Date.now();
        p = await Promise.race([get(srv, '/tg'), sleep(3000).then(() => ({ status: 'hung' }))]);
        ok(p.status === 200 && Date.now() - t2 < 2000, '11 ... a FIFO: answered at once (it would hold a thread)', p.status);
        fs.unlinkSync(path.join(tg, 'out', 'status.json'));
    }
    fs.writeFileSync(path.join(tg, 'out', 'sent.json'), '');
    fs.truncateSync(path.join(tg, 'out', 'sent.json'), 200 * 1024 * 1024);
    const r0 = process.memoryUsage().rss;
    const big = await IO.readJsonEx(path.join(tg, 'out', 'sent.json'));
    ok(big.value === null && big.why === 'too_big' && process.memoryUsage().rss - r0 < 50 * 1048576, '11 a 200 MB sent.json: refused unread (1 MiB cap)', big.why);
    fs.writeFileSync(path.join(tg, 'out', 'sent.json'), '{"sent":[');
    ok((await IO.readJsonEx(path.join(tg, 'out', 'sent.json'))).why === 'broken', '11 broken JSON: null');
    // writeJson itself refuses a target folder that is a link (the second line after RepStore.ensure)
    fs.symlinkSync(path.relative(tg, car), path.join(tg, 'queue-l'));
    let we = null;
    try { await IO.writeJson(path.join(tg, 'queue-l', 'test-5.json'), { id: 'test-5' }, path.join(dir, 'reports', 'tmp')); } catch (e) { we = e; }
    ok(we && we.code === 'unsafe_dir' && !exists(path.join(car, 'test-5.json')), '11 writeJson into a folder that is a link: refused (unsafe_dir), nothing lands in the trip folder', we && we.code);
    we = null;
    try { await IO.writeJson(path.join(tg, 'in', 'x.json'), {}, path.join(tg, 'queue-l')); } catch (e) { we = e; }
    ok(we && we.code === 'unsafe_dir' && !exists(path.join(tg, 'in', 'x.json')), '11 ... and through a tmp folder that is a link', we && we.code);
    // the tmp folder: only our tmp files go at start, never a folder or a link's target
    const t = path.join(dir, 'reports', 'tmp');
    fs.writeFileSync(path.join(t, '123.4.abcdef01.tmp'), 'half');
    fs.writeFileSync(path.join(t, 'notes.txt'), 'not ours');
    fs.symlinkSync(path.join(car, 'canary.txt'), path.join(t, '5.6.0123abcd.tmp'));
    const n = await IO.clearTmp(t);
    ok(n === 1 && exists(path.join(t, 'notes.txt')) && exists(path.join(car, 'canary.txt')), '11 clearTmp: only our plain tmp files go', n);
    await srv.close();
}

/* ======================= 12. log fields ======================= */

async function checkLogFields() {
    const api = fakeApi(TG_TOKEN);
    await api.start();
    const d = tmpDir();
    const n0 = NET_BAD.length;
    const b = startBridge(path.join(d, 'tg'), api);
    const got = await until(() => api.reqs.some((x) => x.method === 'getMe'), 10000);
    await b.close();
    await api.stop();
    ok(got && NET_BAD.length === n0, '12 a bridge given the test Bot API (127.0.0.1) asks only it', NET_BAD.slice(n0, n0 + 3).join(', '));
    ok(Array.isArray(W.REFUSED) && W.REFUSED.length === 0 && Array.isArray(TG.REFUSED) && TG.REFUSED.length === 0, '12 Log.allow refuses none of the modules\' field names', JSON.stringify([W.REFUSED, TG.REFUSED]));
    ok(W.LOG_FIELDS.concat(TG.LOG_FIELDS).every((f) => !Log.NEVER.has(f)), '12 none of them is a name that could carry a key, a code, a chat or a position');
    ok(!/https?:\/\/[^\s"]*\/bot/.test(LOGS.concat(TG_LOGS).join('')), '12 no Bot API address in any log line');
    ok(NET_BAD.length === 0, '12 the network fuse: no request to any host but 127.0.0.1, no DNS lookup', NET_BAD.slice(0, 5).join(', '));
}

/* ======================= 14. drive modes ======================= */

const MODE_SI_C = (t) => (t < 62 ? 'SPORT_INDIVIDUAL' : 'COMFORT');
const modesOf = (res) => JSON.stringify(res.modes);
const modeList = (pairs) => JSON.stringify(pairs.map((x) => ({ mode: x[0], ms: x[1] })));

function checkModesCalc() {
    // 100 s at 10 Hz (rows 0..999), two segments of 60 s: SPORT INDIVIDUAL to 62 s, then COMFORT; each step is the mode
    // of the row before it: rows 0..619 give 620 steps, rows 620..998 give 379
    const base = { durS: 100, off: T0 - MONO0, rowMs: 100, speed: () => 50, vals: { drive_mode: MODE_SI_C, program: () => 'D' } };
    let res = calcRows(sim(base), base);
    ok(modesOf(res) === modeList([['SPORT_INDIVIDUAL', 62000], ['COMFORT', 37900]]), '14 the time in each mode: SPORT_INDIVIDUAL 62 000 ms, COMFORT 37 900 ms (the step across the segment border too)', modesOf(res));
    res = calcRows(sim(base), base, [0, 2]);
    ok(modesOf(res) === modeList([['SPORT_INDIVIDUAL', 61900], ['COMFORT', 37900]]), '14 seq 1 missing: the step across the hole goes to no mode', modesOf(res));
    let o = Object.assign({}, base, { gaps: [[30, 40]] });
    res = calcRows(sim(o), o);
    ok(modesOf(res) === modeList([['SPORT_INDIVIDUAL', 51900], ['COMFORT', 37900]]), '14 a recorder pause of 10.1 s (over 5 s): not counted', modesOf(res));
    o = Object.assign({}, base, { gaps: [[30, 30.9]] });
    res = calcRows(sim(o), o);
    ok(modesOf(res) === modeList([['SPORT_INDIVIDUAL', 62000], ['COMFORT', 37900]]), '14 a stalled tick (one step of 1 s, over the runs\' 500 ms): counted', modesOf(res));
    // another boot between the segments: the step across is no mode's
    const rows = sim(base);
    const segs = segsOf(rows.slice(0, 600), { trip: '20261216-1830-md0001', off: base.off, final: false }).concat(
        segsOf(rows.slice(600), { trip: '20261216-1830-md0001', off: base.off, seq0: 1, boot: '3f1c2b9a-0000-4000-8000-0000000000b2' }));
    res = calcSegs(segs);
    ok(modesOf(res) === modeList([['SPORT_INDIVIDUAL', 61900], ['COMFORT', 37900]]), '14 another boot between the segments: the step across goes to no mode', modesOf(res));
    // wire numbers: 3 is SPORT_INDIVIDUAL (one entry with the name), 0 and 61 carry no mode
    o = Object.assign({}, base, { vals: { drive_mode: (t) => (t < 20 ? 3 : t < 40 ? 'SPORT_INDIVIDUAL' : t < 50 ? 0 : t < 60 ? '61' : t < 80 ? 'COMFORT' : 4) } });
    res = calcRows(sim(o), o);
    ok(modesOf(res) === modeList([['SPORT_INDIVIDUAL', 40000], ['COMFORT', 39900]]), '14 wire numbers: 3 and SPORT_INDIVIDUAL one entry, 4 is COMFORT; 0 and 61 no mode', modesOf(res));
    // unknown codes as they came; an empty cell is no mode
    o = Object.assign({}, base, { vals: { drive_mode: (t) => (t < 10 ? '' : t < 30 ? 'MATCHED' : 'COMFORT') } });
    res = calcRows(sim(o), o);
    ok(modesOf(res) === modeList([['COMFORT', 69900], ['MATCHED', 20000]]), '14 an unknown code is kept as it came; the empty start is no mode', modesOf(res));
    res = calcRows(sim(Object.assign({ durS: 60, off: T0 - MONO0 }, DRIVE)), {});
    ok(Array.isArray(res.modes) && res.modes.length === 0, '14 no drive_mode in the rows: modes []', modesOf(res));
    o = Object.assign({}, base, { vals: { drive_mode: () => '' } });
    res = calcRows(sim(o), o);
    ok(res.modes.length === 0, '14 the column always empty: modes []', modesOf(res));
    // an odd column: a new code each row, 40 of them; the first 32 are counted
    o = Object.assign({}, base, { durS: 10, vals: { drive_mode: (t, i) => 'CODE_' + (i % 40) } });
    res = calcRows(sim(o), o);
    ok(res.modes.length === C.TH.modesKeep && C.TH.modesKeep === 32 && res.modes.every((x) => /^CODE_([0-9]|[12][0-9]|3[01])$/.test(x.mode)), '14 at most 32 codes a trip (the first ones)', res.modes.length);
    ok(C.modeCode(' 3 ') === 'SPORT_INDIVIDUAL' && C.modeCode(7) === 'ECO_PRO_EFFICIENT' && C.modeCode('11') === '11' && C.modeCode('63') === null && C.modeCode(null) === null &&
        C.modeCode('x'.repeat(60)) === 'x'.repeat(40), '14 modeCode: a number as its name, an unknown number as it is, 63 none, 40 characters at most');
}

function checkModeNames() {
    const want = {
        SPORT_INDIVIDUAL: 'Спорт индивидуальный', COMFORT: 'Комфорт', ECO_PRO_EFFICIENT: 'Эко Про', SPORT: 'Спорт', SPORT_PLUS: 'Спорт+', SPORT_DYNAMIC: 'Спорт',
        SPORT_EXPERT: 'Спорт+', COMFORT_PLUS: 'Комфорт+', COMFORT_INDIVIDUAL: 'Комфорт индивидуальный', ECO_PRO_PLUS: 'Эко Про+', ECO_PRO_INDIVIDUAL: 'Эко Про индивидуальный',
        ADAPTIVE: 'Адаптивный', PHEV_SPORT_PLUS: 'Спорт+', PHEV_HYBRID_ECO: 'Гибрид Эко Про', 3: 'Спорт индивидуальный', sport: 'Спорт', comfort: 'Комфорт', eco: 'Эко Про',
        'SPORT PLUS': 'Спорт+', NEW_MODE_X: 'NEW_MODE_X', 42: '42'
    };
    const bad = Object.keys(want).filter((k) => P.modeName(k) !== want[k]);
    ok(!bad.length, '14 the Russian names (SPORT_INDIVIDUAL «Спорт индивидуальный», COMFORT «Комфорт», ...); an unknown code as it came', bad.map((k) => k + '=' + P.modeName(k)).join(' '));
    const unnamed = Object.keys(C.MODE_CODES).filter((n) => !/[А-Яа-я]/.test(P.modeName(n)) && C.MODE_CODES[n] !== 'BOOST');
    ok(!unnamed.length && P.modeName('') === null && P.modeName('0') === null && P.modeName(undefined) === null, '14 every wire number has a Russian name (BOOST aside); none for empty and 0', unnamed.join(' '));
    let m = P.modeShares([{ mode: 'SPORT_INDIVIDUAL', ms: 62000 }, { mode: 'COMFORT', ms: 37900 }]);
    ok(m && m.text === 'Спорт индивидуальный 62%, Комфорт 38%' && JSON.stringify(m.list) === JSON.stringify([
        { code: 'SPORT_INDIVIDUAL', label: 'Спорт индивидуальный', ms: 62000, pct: 62 }, { code: 'COMFORT', label: 'Комфорт', ms: 37900, pct: 38 }]),
    '14 the shares: «Спорт индивидуальный 62%, Комфорт 38%», each with its code, ms and percent', JSON.stringify(m));
    m = P.modeShares([{ mode: 'A', ms: 1 }, { mode: 'B', ms: 1 }, { mode: 'C', ms: 1 }]);
    ok(m && m.list.reduce((a, x) => a + x.pct, 0) === 100 && m.list.every((x) => x.pct === 33 || x.pct === 34), '14 three equal shares: whole percents summing to 100', m && m.text);
    m = P.modeShares([{ mode: 'SPORT_INDIVIDUAL', ms: 99700 }, { mode: 'ECO_PRO_EFFICIENT', ms: 300 }]);
    ok(m && m.text === 'Спорт индивидуальный 99%, Эко Про <1%', '14 a share under half a percent: «<1%», the longest 99, not 100', m && m.text);
    m = P.modeShares([{ mode: 'SPORT', ms: 3000 }, { mode: 'SPORT_DYNAMIC', ms: 1000 }, { mode: 'COMFORT', ms: 4000 }]);
    ok(m && m.text === 'Комфорт 50%, Спорт 50%' && m.list[1].code === 'SPORT' && m.list[1].ms === 4000, '14 two codes of one name: one entry (its longest code)', m && JSON.stringify(m.list));
    m = P.modeShares([{ mode: 'COMFORT', ms: 5 }]);
    ok(m && m.text === 'Комфорт 100%', '14 one mode: «Комфорт 100%»', m && m.text);
    const none = [undefined, null, [], 'x', [{ mode: '', ms: 5 }, { mode: '0', ms: 4 }, { ms: 3 }, null, { mode: 'A', ms: -1 }, { mode: 'B', ms: 'x' }]];
    ok(none.every((x) => P.modeShares(x) === null), '14 none, an older report (no modes), broken entries only: null');
}

async function checkModesPages() {
    const dir = tmpDir();
    NOW = T0;
    const srv = await startRecv(dir);
    const trip = '20261216-1820-mp0001', plain = '20261216-1810-mp0002';
    const o = Object.assign({}, DRIVE, { speed: launchV(3), vals: Object.assign({}, DRIVE.vals, { drive_mode: MODE_SI_C, program: () => 'S' }) });
    const segs = tripSegs(trip, 100, T0 - 10 * 60000, o);
    await upload(srv, segs);
    await upload(srv, tripSegs(plain, 100, T0 - 20 * 60000, DRIVE));
    await srv.hook.sweep();
    await srv.hook.sweep();
    const calc = calcSegs(segs);
    const repF = path.join(dir, 'reports', CAR, trip + '.json');
    const rep = readJ(repF);
    ok(rep && rep.runs.length === 2 && rep.runs.every((x) => x.drive_mode === 'SPORT_INDIVIDUAL') && modesOf(calc) === modeList([['SPORT_INDIVIDUAL', 62000], ['COMFORT', 37900]]),
        '14 the trip through the receiver: 0-100 and 80-120 in SPORT_INDIVIDUAL; calc gives the modes', rep && JSON.stringify([rep.runs.map((r) => r.drive_mode), calc.modes]));
    if (!rep) { await srv.close(); return; }
    ok(JSON.stringify(rep.modes) === modesOf(calc) && rep.basis.calc === W.CALC, '14 the report keeps report_calc\'s modes (since calculation 3, receiver 0.34.0)', JSON.stringify([rep.modes, rep.basis]));
    let r = await get(srv, '/t/' + CAR + '/' + trip);
    const b = r.text.slice(r.text.indexOf('<h2>Отчёт'));
    ok(r.status === 200 && b.indexOf('<p>Режимы езды: Спорт индивидуальный 62%, Комфорт 38%</p>') > 0 && b.indexOf('<td>Спорт индивидуальный / S</td>') > 0 && b.indexOf('SPORT_INDIVIDUAL') < 0,
        '14 the trip page: «Режимы езды: Спорт индивидуальный 62%, Комфорт 38%»; the run\'s «Режим / КПП» in Russian, no raw code', b.slice(0, 900));
    r = await get(srv, '/ui/api/trip?car=' + CAR + '&trip=' + trip);
    const jr = r.json && r.json.report;
    ok(jr && jr.state === 'ok' && jr.modes && jr.modes.text === 'Спорт индивидуальный 62%, Комфорт 38%' && jr.modes.list.length === 2 && jr.modes.list[0].code === 'SPORT_INDIVIDUAL' &&
        jr.modes.list[0].pct === 62 && jr.modes.list[1].ms === 37900 && jr.runs[0].mode === 'Спорт индивидуальный / S',
    '14 the trip\'s JSON (/ui/api/trip): report.modes { text, list [{ code, label, ms, pct }] }, the run\'s mode in Russian', r.status + ' ' + JSON.stringify(jr && [jr.modes, jr.runs && jr.runs[0]]));
    r = await get(srv, '/records');
    const rj = await get(srv, '/ui/api/records');
    ok(r.text.indexOf('Спорт индивидуальный / S') > 0 && r.text.indexOf('SPORT_INDIVIDUAL') < 0 && rj.json && rj.json.cars[0].last.some((x) => x.mode === 'Спорт индивидуальный / S'),
        '14 /records and its JSON: the runs\' mode in Russian', rj.json && JSON.stringify(rj.json.cars[0].last.map((x) => x.mode)));
    // the trip without the column: no line, modes null
    const repP = readJ(path.join(dir, 'reports', CAR, plain + '.json'));
    r = await get(srv, '/t/' + CAR + '/' + plain);
    const jp = (await get(srv, '/ui/api/trip?car=' + CAR + '&trip=' + plain)).json;
    ok(repP && (repP.modes === undefined || (Array.isArray(repP.modes) && !repP.modes.length)) && r.text.indexOf('Режим езды') < 0 && r.text.indexOf('Режимы езды') < 0 &&
        jp && jp.report && jp.report.state === 'ok' && jp.report.modes === null, '14 a trip without drive_mode: no line on the page, modes null in the JSON', jp && JSON.stringify(jp.report && jp.report.modes));
    // an older report (no modes) shows no line; one code with markup is shown as text
    delete rep.modes;
    fs.writeFileSync(repF, JSON.stringify(rep));
    r = await get(srv, '/t/' + CAR + '/' + trip);
    ok(r.text.indexOf('Режимы езды') < 0 && r.text.indexOf('Режим езды') < 0 && /<h2>Отчёт<\/h2>/.test(r.text), '14 a report without modes (receiver 0.33): no line');
    // a report of calculation 2 (receiver 0.33) is computed again once, quietly: now with its modes
    const ix = await srv.hook.rs.index(CAR);
    rep.basis = Object.assign({}, rep.basis, { calc: 2 });
    ix.trips[trip].basis = Object.assign({}, ix.trips[trip].basis, { calc: 2 });
    fs.writeFileSync(repF, JSON.stringify(rep));
    r = await get(srv, '/t/' + CAR + '/' + trip);
    const stale = /Отчёт скоро пересчитается/.test(r.text);
    await srv.hook.sweep();
    const again = readJ(repF);
    r = await get(srv, '/t/' + CAR + '/' + trip);
    ok(stale && again && again.basis.calc === W.CALC && JSON.stringify(again.modes) === modesOf(calc) && r.text.indexOf('<p>Режимы езды: Спорт индивидуальный 62%, Комфорт 38%</p>') > 0,
        '14 a report of receiver 0.33 (calculation 2, no modes): «Отчёт скоро пересчитается», then computed again with the modes', JSON.stringify(again && [again.basis, again.modes]));
    rep.modes = [{ mode: '<img src=x>', ms: 5000 }];
    rep.runs[0].drive_mode = 'NEW_MODE<b>';
    fs.writeFileSync(repF, JSON.stringify(rep));
    r = await get(srv, '/t/' + CAR + '/' + trip);
    ok(r.text.indexOf('<img src=x>') < 0 && r.text.indexOf('<p>Режим езды: &lt;img src=x&gt; 100%</p>') > 0 && r.text.indexOf('NEW_MODE&lt;b&gt; / S') > 0 && r.text.indexOf('NEW_MODE<b>') < 0,
        '14 an unknown code as it came, escaped (one mode: «Режим езды»)', r.text.slice(r.text.indexOf('<h2>Отчёт'), r.text.indexOf('<h2>Отчёт') + 400));
    await srv.close();
}

// the update to calculation 3 over many reports of calculation 2 (review R034-2): those have the same runs (3 adds only
// the modes), so a trip that ends after the update goes first, with its message on time; they follow, oldest first
async function checkModesOrder() {
    const dir = tmpDir();
    NOW = T0;
    let srv = await startRecv(dir);
    fs.writeFileSync(path.join(dir, 'tg', 'out', 'status.json'), JSON.stringify({ on: true, bot: 'catrec_test_bot', at: NOW }));
    fs.writeFileSync(path.join(dir, 'tg', 'out', 'chat.json'), JSON.stringify({ chat_id: CHAT, bound_at: T0 - 9 * 24 * HOUR, bind_n: 1 }));
    const olds = ['20261210-0900-mo0001', '20261211-0900-mo0002', '20261212-0900-mo0003', '20261213-0900-mo0004'];
    for (let i = 0; i < olds.length; i++) await upload(srv, tripSegs(olds[i], 120, T0 - (6 - i) * 24 * HOUR, DRIVE));
    await srv.hook.sweep();
    await srv.hook.sweep();
    const ixf = path.join(dir, 'reports', CAR, 'index.json');
    const repOf = (t) => readJ(path.join(dir, 'reports', CAR, t + '.json'));
    const ix = readJ(ixf);
    const made = olds.every((t) => ix.trips[t] && repOf(t));
    olds.forEach((t) => {
        ix.trips[t].basis.calc = 2;
        const r = repOf(t);
        r.basis.calc = 2;
        delete r.modes;
        fs.writeFileSync(path.join(dir, 'reports', CAR, t + '.json'), JSON.stringify(r));
    });
    fs.writeFileSync(ixf, JSON.stringify(ix));
    await srv.close();
    srv = await startRecv(dir);
    const fresh = '20261216-1815-mo0005';
    NOW += 60000;
    await upload(srv, tripSegs(fresh, 120, NOW - 5 * 60000, DRIVE));
    NOW += 60000;
    const s1 = await srv.hook.sweep();
    const rf = repOf(fresh);
    let q = null;
    try { q = readJ(path.join(dir, 'tg', 'queue', 'trip-' + CAR + '-' + fresh + '.json')); } catch (e) { q = null; }
    const doneOld = olds.filter((t) => readJ(ixf).trips[t].basis.calc === W.CALC);
    ok(made && W.RUNS_CALC === 2 && s1.done === 3 && s1.left === 2 && rf && rf.basis.calc === W.CALC && rf.queued && q && q.silent === false &&
        JSON.stringify(doneOld) === JSON.stringify(olds.slice(0, 2)),
    '14 after the update over reports of calculation 2: a trip that just ended is made in the first pass, its message on time (not silent); then the older ones, oldest first',
    JSON.stringify([made, s1, !!rf, rf && rf.queued, q && q.silent, doneOld]));
    const s2 = await srv.hook.sweep();
    const ixAll = readJ(ixf);
    ok(s2.done === 2 && s2.left === 0 && olds.every((t) => ixAll.trips[t].basis.calc === W.CALC && Array.isArray(repOf(t).modes)) &&
        fs.readdirSync(path.join(dir, 'tg', 'queue')).filter((f) => /^trip-/.test(f)).length === 1,
    '14 ... the rest of calculation 2 made again quietly in the next pass (their modes now, no message)', JSON.stringify(s2));
    await srv.close();
}

/* ======================= 15. the car's history: tyres at 20 °C, fuel per tank (receiver 0.35.0) ======================= */

const DAY = 24 * HOUR;
/** Rows of health.json, a day apart from T0: each { p (all four, or { fl, ... }), n, f: [fuel0, fuel1], o: [odo0, odo1] }. */
function healthRows(list) {
    return list.map((x, i) => {
        const p = typeof x.p === 'number' ? { fl: x.p, fr: x.p, rl: x.p, rr: x.p } : x.p || {};
        const f = x.f || [], o = x.o || [];
        return Health.rowOf('t' + String(i).padStart(4, '0'), T0 + i * DAY, T0 + i * DAY, T0 + i * DAY + HOUR, { p20: p, n: x.n === undefined ? 1200 : x.n, fuel0: f[0], fuel1: f[1], odo0: o[0], odo1: o[1] });
    });
}
/** The trips' tyre warnings: 'index:code[:wheel]' ... */
const saidTyres = (rows) => {
    const w = Health.walk(rows);
    return rows.map((r, i) => ((w.facts.get(r.trip) || { warnings: [] }).warnings.map((x) => i + ':' + x.code + (x.wheel ? ':' + x.wheel : '')))).filter((x) => x.length).map((x) => x.join('+')).join(' ');
};
/** [the trip's index, litres, the last tank when it has a consumption]; refuelsAll: the refuels whole. */
const refuelsAll = (rows) => { const w = Health.walk(rows); return [].concat(...rows.map((r, i) => ((w.facts.get(r.trip) || {}).refuels || []).map((f) => Object.assign({ i }, f)))); };
const refuels = (rows) => refuelsAll(rows).map((f) => [f.i, f.litres, f.tank && f.tank.l100 !== null ? { km: f.tank.km, l100: f.tank.l100 } : null]);
const rlOf = (list) => list.map((v) => ({ p: { fl: 2.4, fr: 2.4, rl: v, rr: 2.4 } }));

function checkHistoryCalc() {
    const at20 = (p, t) => Math.round(((p + 1) * 293.15 / (t + 273.15) - 1) * 1000) / 1000;
    const temps = (o) => { const v = {}; Object.keys(o).forEach((w) => { v['tyre_temp_' + w + '_c'] = typeof o[w] === 'function' ? o[w] : () => o[w]; }); return v; };
    // 100 s: 10 s at 10 km/h with odd readings, then 90 s at 50: the first half 2.4 bar at 20 °C, the second 2.6 at 40 °C
    const base = { durS: 100, off: T0 - MONO0, rowMs: 100, speed: (t) => (t < 10 ? 10 : 50), tyreEveryS: 0.1,
        tyres: (t) => { const p = t < 10 ? 4 : t < 55 ? 2.4 : 2.6; return { fl: p, fr: p + 0.1, rl: t < 10 ? 4 : 2.5, rr: 2.5 }; },
        vals: Object.assign(temps({ fl: (t) => (t < 10 ? 90 : t < 55 ? 20 : 40), fr: (t) => (t < 55 ? 20 : 40), rl: () => 20 }), { odo_km: (t) => 1000 + Math.floor(t / 50) }) };
    let h = calcRows(sim(base), base).health;
    ok(h && h.p20.fl === at20(2.5, 30) && h.p20.fr === at20(2.6, 30) && h.p20.rl === 2.5 && h.n === 900, '15 the pressure at 20 °C: the mean over the rows over 20 km/h (900 of 1000), by the mean temperature', JSON.stringify(h));
    ok(h && h.p20.rr === null && h.odo0 === 1000 && h.odo1 === 1001, '15 ... a wheel without a temperature: null, and it does not count in n; the odometer at both ends', JSON.stringify(h));
    ok(h && C.TripCalc && at20(2.5, 20) === 2.5 && at20(2.5, 60) < 2.1 && Math.abs(Health.at20(2.5, 0) - 2.7563) < 0.001, '15 ... 20 °C stays as it is, a hot tyre reads less, a cold one more');
    // impossible readings: not in the mean, not in n
    let o = Object.assign({}, base, { speed: () => 50, tyres: (t) => ({ fl: t < 30 ? 0.3 : 2.5, fr: 2.5, rl: 2.5, rr: 2.5 }), vals: temps({ fl: 20, fr: (t) => (t < 20 ? 125 : 20), rl: (t) => (t < 10 ? -45 : 20), rr: 20 }) });
    h = calcRows(sim(o), o).health;
    ok(h && ['fl', 'fr', 'rl', 'rr'].every((w) => h.p20[w] === 2.5) && h.n === 700, '15 0.3 bar, 125 °C and -45 °C are no readings: 2.5 all the same, n the smallest wheel\'s (700)', JSON.stringify(h));
    ok(h && h.odo0 === null && h.odo1 === null && h.fuel0 === null && h.fuel1 === null, '15 no odometer and no level in the rows: null');
    o = Object.assign({}, DRIVE, { durS: 60, off: T0 - MONO0 });
    h = calcRows(sim(o), o).health;
    ok(h && Object.keys(h.p20).length === 4 && ['fl', 'fr', 'rl', 'rr'].every((w) => h.p20[w] === null) && h.n === 0, '15 no tyre column: all four null, n 0', JSON.stringify(h));
    // the level: the median of the first and the last 120 s of driving, sloshing by a litre
    const level = (t) => (t < 60 ? undefined : Math.round(40 - (t - 60) / 60) + (Math.floor(t) % 7 === 0 ? 2 : 0));
    o = { durS: 660, off: T0 - MONO0, rowMs: 200, segS: 60, speed: () => 50, vals: { fuel_l: level, odo_km: (t) => (t < 5 ? 0 : 2000 + Math.floor(t / 20)) } };
    h = calcRows(sim(o), o).health;
    ok(h && h.fuel0 === 39 && h.fuel1 === 31 && h.odo0 === 2000 && h.odo1 === 2032, '15 the level: the median of the first 120 s that have one (39) and of the last (31), not the splashes; an odometer of 0 is none', JSON.stringify(h));
    // another boot in the middle: its clock starts again, the last 120 s are still the last
    const r1 = sim({ durS: 300, off: T0 - MONO0, rowMs: 200, speed: () => 50, vals: { fuel_l: () => 40, odo_km: () => 100 } }), r2 = sim({ durS: 300, mono0: 60000, off: T0, rowMs: 200, speed: () => 50, vals: { fuel_l: () => 20, odo_km: () => 110 } });
    h = calcSegs(segsOf(r1, { trip: '20261216-1830-hb0001', off: T0 - MONO0, rowMs: 200, final: false }).concat(segsOf(r2, { trip: '20261216-1830-hb0001', off: T0, rowMs: 200, seq0: 5, boot: '3f1c2b9a-0000-4000-8000-0000000000b2' }))).health;
    ok(h && h.fuel0 === 40 && h.fuel1 === 20 && h.odo0 === 100 && h.odo1 === 110, '15 another boot (its mono from the start again): the first and the last 120 s by the trip\'s own time', JSON.stringify(h));
    const r3 = sim({ durS: 110, off: T0 - MONO0, rowMs: 200, speed: () => 50, vals: { fuel_l: () => 40 } }), r4 = sim({ durS: 100, mono0: MONO0 + 40 * HOUR, off: T0, rowMs: 200, speed: () => 50, vals: { fuel_l: () => 20 } });
    h = calcSegs(segsOf(r3, { trip: '20261216-1830-hb0002', off: T0 - MONO0, rowMs: 200, final: false }).concat(segsOf(r4, { trip: '20261216-1830-hb0002', off: T0, rowMs: 200, seq0: 2, boot: '3f1c2b9a-0000-4000-8000-0000000000b2' }))).health;
    ok(h && h.fuel0 === 20 && h.fuel1 === 20, '15 ... a boot whose mono is far ahead is no pause either: the first 120 s that count are 50 s of 40 l and 70 s of 20 l (20)', JSON.stringify(h));
    // standing, and in the first minute after it, the gauge may be litres off: only driving counts
    const lvl = (dur, speed, fuel) => { const q = { durS: dur, off: T0 - MONO0, rowMs: 200, segS: 60, speed, vals: { fuel_l: fuel, odo_km: (t) => 100 + Math.floor(t / 72) } }; return calcRows(sim(q), q).health; };
    h = lvl(600, (t) => (t < 300 ? 0 : 50), (t) => (t < 330 ? 26 : 20));
    ok(h && h.fuel0 === 20 && h.fuel1 === 20 && !h.ups, '15 26 l for five minutes on a slope and half a minute on, then 20: the level is 20', JSON.stringify(h));
    h = lvl(900, (t) => (t < 300 || t > 700 ? 50 : 0), (t) => (t < 300 ? 20 : t < 730 ? 27 : 19));
    ok(h && h.fuel0 === 20 && h.fuel1 === 19 && !h.ups, '15 ... the same in the middle of a trip, the engine on: no refuel', JSON.stringify(h));
    h = lvl(900, (t) => (t < 300 || t > 700 ? 50 : 0), (t) => (t < 500 ? 20 : 45));
    ok(h && h.fuel0 === 20 && h.fuel1 === 45 && (h.ups ? h.ups.length === 1 && h.ups[0].from === 20 && h.ups[0].to === 45 : true) && refuels([Health.rowOf('a', T0, T0, T0 + 900000, h)]).length === 1, '15 ... filled there with the engine on: a refuel', JSON.stringify(h));
    ok([lvl(1, () => 0, () => 26), lvl(1200, () => 0, () => 26), lvl(1200, (t) => (t % 100 < 50 ? 8 : 0), () => 26), lvl(100, () => 50, () => 26)].every((x) => x.fuel0 === null && x.fuel1 === null && !x.ups), '15 ... two rows, a car that stands or creeps, 100 s of driving: no level at all');
    // the pump inside the trip, little driving after it or before it, or only between red lights of 70 s
    const road = (after, x) => (t) => (t < 3000 ? 50 : t < 3240 ? 0 : after(t - 3240, x));
    const at50 = (t) => (t < 3000 ? Math.round(48 - 36 * t / 3000) : 50);
    const one = (y, km) => { const w = refuelsAll([Health.rowOf('a', T0, T0, T0 + 4e6, y), Health.rowOf('b', T0 + DAY, T0 + DAY, T0 + DAY + 1, { p20: {}, n: 0, odo0: y.odo1, odo1: y.odo1, fuel0: y.fuel1, fuel1: y.fuel1 })]); return y.ups && y.ups.length === 1 && w.length === 1 && Math.abs(w[0].litres - km) <= 1; };
    const home = [75, 80, 100, 130, 300].map((n) => lvl(3240 + n, road(() => 50), at50));
    ok(home.every((y) => y.fuel1 === 50 && one(y, 38)), '15 ... the pump, then 75 s to 5 min of driving home: one refuel of 38 l, the end at 50', JSON.stringify(home.map((y) => [y.fuel0, y.fuel1, y.ups])));
    h = lvl(3240 + 65, road(() => 50), at50);
    ok(h.fuel1 <= 13 && !h.ups && refuels([Health.rowOf('a', T0, T0, T0 + 4e6, h), Health.rowOf('b', T0 + DAY, T0 + DAY, T0 + DAY + 1, { p20: {}, n: 0, odo0: h.odo1, odo1: h.odo1, fuel0: 50, fuel1: 50 })]).length === 1, '15 ... 65 s: the next trip has it, once', JSON.stringify(h));
    h = lvl(5000, road((t) => (t % 175 < 105 ? 50 : 0)), at50);
    ok(one(h, 38) && h.fuel1 === 50, '15 ... red lights of 70 s all the way home: the same', JSON.stringify(h));
    h = lvl(3400, (t) => (t < 100 || t > 340 ? 50 : 0), (t) => (t < 100 ? 12 : Math.round(50 - 36 * Math.max(0, t - 340) / 3060)));
    ok(h.fuel0 === 12 && h.ups && h.ups.length === 1 && h.ups[0].from === 12 && h.ups[0].to >= 48 && h.fuel1 <= 15, '15 ... the pump 100 s from home, then all of it burned: seen', JSON.stringify(h));
    // the gauge still off for a while after the first minute of driving: back where it was, so no refuel, and not the trip's start either
    const offAt = (t0, dur, off) => (t) => (t >= t0 && t < t0 + dur ? off : 20);
    const km = (q) => { const z = { durS: 1500, off: T0 - MONO0, rowMs: 200, segS: 60, speed: q.speed, vals: { fuel_l: q.fuel, odo_km: (t) => 100 + Math.floor(t / 72) } }; return calcRows(sim(z), z).health; };
    const slope = [90, 130, 200, 260].map((n) => km({ speed: (t) => (t > 600 && t < 800 ? 0 : 50), fuel: offAt(600, 200 + n, 27) }));
    ok(slope.every((y) => y.fuel0 === 20 && y.fuel1 === 20 && !y.ups), '15 27 l instead of 20 for 1.5 to 4 min of driving after a stand: no refuel', JSON.stringify(slope));
    const dawn = [90, 130, 200, 260].map((n) => km({ speed: () => 50, fuel: offAt(0, n, 27) }));
    ok(dawn.every((y) => y.fuel0 === 20 && y.fuel1 === 20 && !y.ups), '15 ... the same at the start of the trip', JSON.stringify(dawn));
    h = lvl(1200, (t) => (t % 40 < 20 ? 30 : 0), () => 26);
    ok(h && h.fuel0 === 26 && h.fuel1 === 26, '15 ... stop and go every 20 s is driving', JSON.stringify(h));
}

/** What a car hears of its sensors and its tank in long trips. */
function checkHistoryLong() {
    // the rear left's sensor wakes for the last 50 s of 4 minutes: it does not take the trip from the other three
    const wheels = (o) => { const v = {}; ['fl', 'fr', 'rl', 'rr'].forEach((w) => { v['tyre_temp_' + w + '_c'] = (t) => (w === 'rl' && t < o ? undefined : 20); }); return v; };
    let o = { durS: 240, off: T0 - MONO0, rowMs: 100, speed: () => 50, tyreEveryS: 0.1, tyres: (t) => ({ fl: 2.4, fr: 2.3, rl: t < 190 ? undefined : 2.5, rr: 2.4 }), vals: wheels(190) };
    let h = calcRows(sim(o), o).health;
    ok(h && h.p20.rl === null && h.p20.fr === 2.3 && h.n === 2400, '15 a sensor heard for under a minute at speed: that wheel is unknown, the trip counts for the others', JSON.stringify(h));
    o = Object.assign({}, o, { durS: 50, tyres: () => ({ fl: 2.4, fr: 2.3, rl: 2.5, rr: 2.4 }), vals: wheels(20) });
    h = calcRows(sim(o), o).health;
    ok(h && h.p20.rl === 2.5 && h.n === 300, '15 ... a trip short for all of them: as it is, n the smallest', JSON.stringify(h));
    // 400 km without switching off: 45 l down to 12, filled to 45 at 250 km, down to 25 (13.2 l/100 km)
    const level = (t) => Math.round(t < 6000 ? 45 - 33 * t / 6000 : 45 - 20 * (t - 6000) / 3000);
    o = { durS: 9000, off: T0 - MONO0, rowMs: 1000, segS: 600, speed: () => 50, vals: { fuel_l: (t) => level(t) + (Math.floor(t) % 11 === 0 ? 1 : 0), odo_km: (t) => (t < 6000 ? 1000 + Math.floor(t / 24) : 1250 + Math.floor((t - 6000) / 20)) } };
    h = calcRows(sim(o), o).health;
    ok(h && h.fuel0 === 44 && h.fuel1 === 25 && h.ups && h.ups.length === 1 && Math.abs(h.ups[0].from - 12) <= 1 && Math.abs(h.ups[0].to - 45) <= 1 && Math.abs(h.ups[0].odo - 1250) <= 6 && Math.abs(h.ups[0].at - 6000000) <= 125000,
        '15 a refuel in the middle of a trip that burns most of it: seen, with its levels, odometer and time', JSON.stringify(h));
    const day = (i, x) => Health.rowOf('t' + i, T0 + i * DAY, T0 + i * DAY, T0 + i * DAY + 9000000, x);
    const rows = [day(0, { fuel0: 45, fuel1: 45, odo0: 990, odo1: 1000 }), day(1, h), day(2, { fuel0: 25, fuel1: 23, odo0: 1400, odo1: 1420 }), day(3, { fuel0: 48, fuel1: 48, odo0: 1420, odo1: 1421 })];
    const r = refuels(rows);
    ok(r.length === 2 && r[0][0] === 1 && Math.abs(r[0][1] - 33) <= 1 && Math.abs(r[0][2].l100 - 13.2) < 0.7 && r[1][0] === 3 && Math.abs(r[1][2].l100 - 13.2) < 1 && Math.abs(r[1][2].km - 170) <= 6,
        '15 ... it is that trip\'s refuel, and both tanks come to 13 l/100 km (unseen, the second read 6)', JSON.stringify(r));
    ok(Health.walk(JSON.parse(JSON.stringify(rows))).tanks.length === 2, '15 ... the same from the file');
    o = Object.assign({}, o, { vals: { fuel_l: (t) => 30 + (Math.floor(t / 300) % 2 ? 4 : 0) - Math.floor(t / 1500), odo_km: () => 1000 } });
    h = calcRows(sim(o), o).health;
    ok(h && !('ups' in h), '15 ... a level that sways by 4 l is none', JSON.stringify(h));
    // a gauge that climbs for six minutes at the pump: one refuel
    o = Object.assign({}, o, { durS: 1500, vals: { fuel_l: (t) => (t < 600 ? 10 : Math.min(50, 10 + Math.round((t - 600) / 9))), odo_km: () => 1000 } });
    h = calcRows(sim(o), o).health;
    ok(h && h.ups && h.ups.length === 1 && h.ups[0].from === 10 && h.ups[0].to === 50, '15 ... a gauge that climbs for minutes: one refuel', JSON.stringify(h && h.ups));
}

function checkHistoryTyres() {
    const walk = (rows, w) => Health.walk(rows).wheels[w || 'rl'];
    // a slow puncture: 2.40, then a little less every trip
    let rows = healthRows(rlOf([2.4, 2.41, 2.39, 2.4, 2.4, 2.4, 2.3, 2.25, 2.24, 2.2, 2.14, 2.13]));
    ok(saidTyres(rows) === '8:tyre_loss:rl 11:tyre_loss:rl', '15 a slow puncture: said once at 0.15 bar and once more at 0.25, silent between', saidTyres(rows));
    let f = Health.walk(rows).facts.get('t0008').warnings[0];
    ok(f && f.loss === 0.15 && f.days === 3 && !f.more, '15 ... the loss against the first five trips\' median, the days since it was last near it', JSON.stringify(f));
    f = Health.walk(rows).facts.get('t0011').warnings[0];
    ok(f && f.loss === 0.26 && f.days === 6 && walk(rows).level === 2, '15 ... the second time: 0.26 bar in 6 days, level 2', JSON.stringify(f));
    ok(saidTyres(rows.slice(0, 9)) === '8:tyre_loss:rl' && saidTyres(rows.slice(0, 8)) === '', '15 ... what a trip says does not depend on the later ones');
    // its own setting: the rear left 0.1 (read as 0.2 on some trips by the old rule) under the rear right, for ever
    rows = healthRows(Array.from({ length: 40 }, (x, i) => ({ p: { fl: 2.4, fr: 2.42, rl: 2.3 + (i % 3 - 1) * 0.024, rr: 2.45 - (i % 2) * 0.024 } })));
    ok(saidTyres(rows) === '' && walk(rows).level === 0, '15 a wheel always 0.1-0.17 under its partner: its own habit, never a word', saidTyres(rows));
    // recovered without being pumped: the level stays, nothing said twice
    rows = healthRows(rlOf([2.4, 2.4, 2.4, 2.4, 2.4, 2.24, 2.24, 2.3, 2.3, 2.3, 2.24, 2.24, 2.24]));
    ok(saidTyres(rows) === '6:tyre_loss:rl' && walk(rows).level === 1, '15 up and down around 0.15: said once', saidTyres(rows));
    rows = healthRows(rlOf([2.4, 2.4, 2.4, 2.4, 2.4, 2.24, 2.24, 2.33, 2.33, 2.33]));
    ok(walk(rows).level === 1 && Math.abs(walk(rows).loss - 0.07) < 1e-6, '15 ... nearly back without a pump: the level never goes down', JSON.stringify([walk(rows).level, walk(rows).loss]));
    // pumped: both of the last two 0.12 over the three before; one trip alone is not enough; a drop is no new start
    rows = healthRows(rlOf([2.4, 2.4, 2.4, 2.4, 2.4, 2.24, 2.24, 2.24, 2.5, 2.5, 2.5, 2.5, 2.5, 2.34, 2.34]));
    let w = walk(rows);
    ok(saidTyres(rows) === '6:tyre_loss:rl 14:tyre_loss:rl' && w.period.length === 7 && w.base === 2.5 && w.level === 1, '15 pumped to 2.5: a new habit from the first of the two, then a new loss is said again', saidTyres(rows) + ' ' + JSON.stringify([w.period.length, w.base, w.level]));
    w = walk(rows.slice(0, 10));
    ok(w.period.length === 2 && w.base === null && w.level === 0 && w.now === 2.5, '15 ... two trips after the pump: not judged yet, the new pressure shown', JSON.stringify([w.period.length, w.base, w.level, w.now]));
    w = walk(healthRows(rlOf([2.4, 2.4, 2.4, 2.4, 2.4, 2.53, 2.4, 2.4])));
    ok(w.period.length === 8 && w.base === 2.4, '15 ... one odd trip alone starts nothing', w.period.length);
    w = walk(healthRows(rlOf([2.4, 2.4, 2.4, 2.4, 2.4, 2.51, 2.51, 2.51])));
    ok(w.period.length === 8, '15 ... 0.11 over: not pumped', w.period.length);
    // all of them: the weather and time
    rows = healthRows([2.4, 2.4, 2.4, 2.4, 2.4, 2.3, 2.25, 2.25, 2.25].map((p, i) => ({ p: { fl: p, fr: p, rl: p + (i === 7 ? 0.02 : 0), rr: 2.4 } })));
    f = Health.walk(rows).facts.get('t0007');
    ok(saidTyres(rows) === '7:tyres_all' && f && Math.abs(f.warnings[0].loss - 0.143) < 0.002 && f.warnings[0].days === 3, '15 three wheels lower: one «шины ниже» (the mean loss), not said again a trip later for the one a little behind', saidTyres(rows) + ' ' + JSON.stringify(f));
    // two wheels: each its own, and no word that the others hold
    rows = healthRows([2.4, 2.4, 2.4, 2.4, 2.4, 2.24, 2.24].map((p) => ({ p: { fl: p, fr: 2.4, rl: p, rr: 2.4 } })));
    f = Health.walk(rows).facts.get('t0006');
    ok(saidTyres(rows) === '6:tyre_loss:fl+6:tyre_loss:rl' && f.warnings.every((x) => x.more === true), '15 two wheels: one line each, without «другие держат»', saidTyres(rows) + JSON.stringify(f));
    // what counts as a trip
    rows = healthRows([{ p: 2.4 }, { p: 2.4 }, { p: 2.4 }].concat(Array.from({ length: 5 }, () => ({ p: 2.0, n: 599 }))));
    ok(saidTyres(rows) === '' && walk(rows).period.length === 3, '15 a trip with 599 rows at speed does not count', saidTyres(rows));
    rows = healthRows([{ p: 2.4 }, { p: 2.4 }, { p: 2.0 }, { p: 2.0 }]);
    ok(saidTyres(rows.slice(0, 2)) === '' && walk(rows.slice(0, 2)).base === null, '15 two trips: nothing is judged');
    // tyre_slow against the habit (report_calc)
    const h = (list) => list.map((d, i) => ({ trip: 't' + i, sort: i, delta: { fl: 0, fr: 0, rl: d, rr: -d } }));
    const slow = (list) => C.slowWheels(h(list), list.length - 1).join(',');
    const eight = [-0.1, -0.1, -0.2, -0.1, -0.1, -0.2, -0.1, -0.1];
    ok(slow(eight.concat([-0.2, -0.2, -0.2])) === '' && C.habitOf(h(eight.concat([-0.2, -0.2, -0.2])), 10, 'rl') === -0.1, '15 tyre_slow by the habit (-0.1 over 8 trips): 0.2 under the partner three times is no warning', slow(eight.concat([-0.2, -0.2, -0.2])));
    ok(slow(eight.concat([-0.25, -0.26, -0.27])) === 'rl', '15 ... 0.25 is (0.15 under the habit)');
    ok(slow(eight.slice(1).concat([-0.24, -0.24, -0.24])) === '' && slow(eight.slice(1).concat([-0.25, -0.25, -0.25])) === 'rl', '15 ... with 7 earlier trips: 0.25 under the partner, as for a new car');
    const old = eight.map(() => 0.2).concat([0.02, 0.02, 0.02]);
    ok(slow(old) === '' && slow(old.map((x) => x - 0.2)) === 'rl', '15 ... a wheel usually 0.2 over its partner, now level with it: it is not the low one', slow(old));
    // the other wheel of the axle leaked for weeks and was filled back: this one's habit is "0.3 over it" by then
    const back = [0, 0, 0, 0.1, 0.1, 0.2, 0.2, 0.2, 0.3, 0.3, 0.3, 0, 0, 0];
    ok(slow(back) === '' && slow(back.map((x) => x - 0.1)) === '' && C.habitOf(h(back), back.length - 1, 'rl') === 0.2, '15 ... the partner leaked and was pumped back: no word about the good wheel', slow(back));
}

/** Rows a day apart from lists of [fl, fr, rl, rr] (null: no reading). */
const four = (list) => healthRows(list.map((x) => ({ p: { fl: x[0], fr: x[1], rl: x[2], rr: x[3] } })));
const rept = (n, x) => Array.from({ length: n }, () => x);
const line = (n, f) => Array.from({ length: n }, (x, i) => f(i));

function checkHistoryPuncture() {
    const words = (rows, i) => { const f = Health.walk(rows).facts.get(rows[i].trip); return f ? f.warnings.map((x) => X.warnText(x)) : []; };
    // two months without a pump, three wheels 0.11 down, and one of the four goes flat
    let rows = four(rept(5, [2.4, 2.4, 2.4, 2.4]).concat(rept(4, [2.29, 2.29, 2.29, 2.29]), line(24, (i) => [2.29, 2.29, Math.round((2.257 - 0.033 * i) * 1000) / 1000, 2.29])));
    let said = saidTyres(rows).split(' ');
    ok(said.join(' ') === '11:tyres_all 14:tyre_loss:rl 18:tyre_loss:rl 22:tyre_loss:rl 26:tyre_loss:rl 30:tyre_loss:rl', '15 three wheels 0.11 down and one going flat: that one by its name from 0.25 on, not «шины ниже»', said.join(' '));
    let f = Health.walk(rows).facts.get('t0030').warnings;
    ok(f.length === 1 && Math.abs(f[0].loss - 0.836) < 0.002 && f[0].more === true && words(rows, 30)[0] === 'ЗЛ потеряла ≈0,85 бара за 17 дней — похоже на медленный прокол', '15 ... with its own loss (0.84, not the mean of four), and no word that the others hold', JSON.stringify(f) + words(rows, 30));
    let v = Health.view(rows, null).tyres;
    ok(v.verdict.length === 1 && v.verdict[0].code === 'tyre_loss' && v.verdict[0].wheel === 'rl', '15 ... the page\'s verdict too', JSON.stringify(v.verdict));
    // both at once: the nail and the time to pump
    rows = four(rept(5, [2.4, 2.4, 2.4, 2.4]).concat(rept(3, [2.24, 2.25, 1.9, 2.24])));
    f = (Health.walk(rows).facts.get('t0005') || { warnings: [] }).warnings;
    ok(saidTyres(rows) === '5:tyre_loss:rl+5:tyres_all' && f[0].loss === 0.5 && f[0].days === 1 && Math.abs(f[1].loss - 0.157) < 0.001 && words(rows, 5)[0] === 'ЗЛ потеряла ≈0,5 бара за 1 день — проверьте колесо сейчас',
        '15 0.5 bar overnight while the rest want air: said on the first trip, in that trip\'s figures for all four, to be looked at now', JSON.stringify([f, words(rows, 5)]));
    rows = four(rept(5, [2.4, 2.4, 2.4, 2.4]).concat([[2.4, 2.4, 2.13, 2.4], [2.4, 2.4, 2.4, 2.4], [2.4, 2.4, 2.4, 2.4]]));
    ok(saidTyres(rows) === '', '15 ... one trip 0.27 lower and back: nothing', saidTyres(rows));
    // the first of four to come to 0.15 is no puncture: the others are close behind
    rows = four(rept(5, [2.4, 2.4, 2.4, 2.4]).concat(line(60, (i) => [2.4 - 0.0028 * i, 2.4 - 0.0022 * i, 2.4 - 0.0022 * i, 2.4 - 0.0021 * i].map((p) => Math.round(p * 1000) / 1000))));
    ok(/^\d+:tyres_all$/.test(saidTyres(rows)), '15 slow seepage of all four, one a little faster: one «шины ниже», never a puncture', saidTyres(rows));
    // how fast: the days since it began to lose, not since the habit
    rows = four(rept(30, [2.4, 2.4, 2.4, 2.4]).concat([[2.4, 2.4, 2.33, 2.4], [2.4, 2.4, 2.26, 2.4], [2.4, 2.4, 2.2, 2.4], [2.4, 2.4, 2.18, 2.4]]));
    f = Health.walk(rows).facts;
    said = rows.map((r) => (f.get(r.trip) || { warnings: [] }).warnings[0]).filter(Boolean)[0];
    ok(said && said.code === 'tyre_loss' && said.days >= 3 && said.days <= 4, '15 a month steady, then 0.2 bar in three days: «за 3 дня», not «за 29 дней»', JSON.stringify(said));
    rows = four(rept(5, [2.4, 2.4, 2.4, 2.4]).concat(line(48, (i) => { const n = Math.round((2.4 - 0.0023 * i) * 1000) / 1000, k = Math.max(0, i - 43) * 0.1; return [n, n, Math.round((n - k) * 1000) / 1000, n]; })));
    f = Health.walk(rows).facts;
    said = rows.map((r) => (f.get(r.trip) || { warnings: [] }).warnings.filter((x) => x.code === 'tyre_loss')[0]).filter(Boolean)[0];
    ok(said && said.days >= 2 && said.days <= 3 && said.more, '15 ... a nail after six weeks of seepage: the days since it left the others', JSON.stringify(said));
    rows = four(rept(10, [2.4, 2.4, 2.4, 2.4]).concat(rept(3, [2.36, 2.36, 2.24, 2.36]), rept(3, [2.36, 2.36, 2.28, 2.36])));
    v = Health.view(rows, null).tyres.verdict;
    ok(v.length === 1 && v[0].code === 'tyre_loss' && Math.abs(v[0].loss - 0.12) < 1e-6 && v[0].days === 6, '15 ... half back and no longer far from the others: the page still counts from the last trip near its habit', JSON.stringify(v));
    // «другие держат» only when all three others are known to
    rows = four(rept(5, [2.4, 2.4, 2.4, null]).concat(rept(3, [2.4, 2.4, 2.2, null])));
    ok(words(rows, 6).join() === 'ЗЛ потеряла ≈0,2 бара за 2 дня — похоже на медленный прокол', '15 a wheel without a sensor: no word that the others hold', words(rows, 6).join());
    rows = four(rept(9, [2.2, 2.4, 2.4, 2.4]).concat([[2.5, 2.4, 2.24, 2.4], [2.5, 2.4, 2.22, 2.4]]));
    ok(Health.walk(rows).wheels.fl.loss === null && words(rows, 10).join() === 'ЗЛ потеряла ≈0,15 бара за 2 дня — похоже на медленный прокол', '15 ... nor while one was pumped a trip ago and is not judged yet', words(rows, 10).join());
    // «пора подкачать», filled back by 0.11 (under the 0.12 of a pump), then a nail in the wheel that was 0.11 down
    rows = four(rept(5, [2.4, 2.4, 2.4, 2.4]).concat(rept(4, [2.29, 2.27, 2.25, 2.26]), rept(6, [2.4, 2.4, 2.4, 2.4]), line(12, (i) => [Math.round((2.367 - 0.033 * i) * 1000) / 1000, 2.4, 2.4, 2.4])));
    ok(saidTyres(rows) === '6:tyres_all 20:tyre_loss:fl 24:tyre_loss:fl' && Health.walk(rows).wheels.fl.period.length === 18, '15 after «пора подкачать» a fill of 0.11 starts again, and every step of a new leak is said', saidTyres(rows));
    // a wheel with a level of its own when «шины ниже» was said, then a nail in it
    rows = four(rept(5, [2.4, 2.4, 2.4, 2.4]).concat(rept(4, [2.29, 2.29, 2.2, 2.29]), line(6, (i) => [2.29, 2.29, Math.round((2.167 - 0.033 * i) * 1000) / 1000, 2.29])));
    ok(saidTyres(rows) === '6:tyres_all 12:tyre_loss:rl', '15 ... and «шины ниже» does not swallow the next step of one wheel', saidTyres(rows));
    // all filled after «шины ниже», but the rear left was not heard on the first trip after it: two of its last three say 0.16
    rows = four(rept(5, [2.4, 2.4, 2.4, 2.4]).concat(rept(3, [2.24, 2.24, 2.26, 2.24]), rept(2, [2.24, 2.24, 2.24, 2.24]), [[2.4, 2.4, null, 2.4], [2.4, 2.4, 2.4, 2.4]]));
    ok(saidTyres(rows) === '6:tyres_all' && Math.abs(Health.walk(rows).wheels.rl.loss) < 1e-6, '15 a trip that does not show the loss itself says nothing of it', saidTyres(rows));
    // the owner pumps the one he was told of: the page is clean from the first trip on
    rows = four(rept(5, [2.4, 2.4, 2.4, 2.4]).concat(rept(4, [2.4, 2.4, 2.2, 2.4]), [[2.4, 2.4, 2.39, 2.4]]));
    v = Health.view(rows, null).tyres;
    ok(Health.view(rows.slice(0, 9), null).tyres.verdict.length === 1 && !v.verdict.length && v.wheels.rl.now === 2.39 && v.wheels.rl.loss === 0.01, '15 pumped after a warning: no verdict from the first trip on, and its pressure is that trip\'s', JSON.stringify([v.verdict, v.wheels.rl]));
    // a pump around the car every 40 days, 0.1 lost on each: the front left was 0.05 over the rest, and gets 0.1 less than the last time
    const seep = (d) => 0.0025 * d, r3 = (p) => Math.round(p * 1000) / 1000;
    rows = four(line(80, (d) => [d < 40 ? 2.45 : 2.35, 2.4, 2.4, 2.4].map((p) => r3(p - seep(d % 40)))));
    ok(saidTyres(rows) === '' && ['fl', 'fr', 'rl', 'rr'].every((k) => Health.walk(rows).wheels[k].period.length === 40), '15 a pump around the car, 0.1 on three of them: all four start again, nothing is a puncture', saidTyres(rows));
    // two months of seepage, the rear left a little faster, and one trip that reads it 0.05 too high
    rows = four(line(75, (d) => [r3(2.4 - 0.002 * d), r3(2.4 - 0.002 * d), r3(2.4 - 0.0036 * d + (d === 66 ? 0.06 : 0)), r3(2.4 - 0.002 * d)]));
    f = rows.map((r) => (Health.walk(rows).facts.get(r.trip) || { warnings: [] }).warnings.filter((x) => x.wheel === 'rl')[0]).filter(Boolean)[0];
    ok(f && f.loss > 0.2 && f.days >= 40, '15 months of seepage ahead of the others are no loss of a few days, whatever one trip read', JSON.stringify(f));
    // said at 0.247 («≈0,25»): 0.259 is no news, 0.35 is
    rows = four(rept(5, [2.4, 2.4, 2.4, 2.4]).concat([2.153, 2.153, 2.141, 2.141, 2.141, 2.05, 2.05].map((p) => [2.4, 2.4, p, 2.4])));
    ok(saidTyres(rows) === '6:tyre_loss:rl 10:tyre_loss:rl', '15 the same figure is not said twice: again from 0.1 more on', saidTyres(rows));
    // another set of wheels: the rears 0.2 lower; all four 0.2 lower
    rows = four(rept(8, [2.4, 2.4, 2.4, 2.4]).concat(rept(6, [2.4, 2.4, 2.2, 2.2])));
    ok(words(rows, 9).join('|') === 'ЗЛ потеряла ≈0,2 бара за 2 дня — проверьте давление|ЗП потеряла ≈0,2 бара за 2 дня — проверьте давление', '15 both rears 0.2 lower at once: to be checked, not two punctures', words(rows, 9).join('|'));
    rows = four(rept(8, [2.4, 2.4, 2.4, 2.4]).concat(rept(6, [2.2, 2.2, 2.2, 2.2])));
    ok(saidTyres(rows) === '9:tyres_all', '15 ... all four: once, that they are lower than before', saidTyres(rows));
    // a nail that starts while all of them seep: «шины ниже» names the one that is ahead
    rows = four(rept(5, [2.4, 2.4, 2.4, 2.4]).concat(rept(3, [2.3, 2.32, 2.24, 2.31])));
    ok(words(rows, 6).join('|') === 'Шины ниже на ≈0,1 бара, чем 2 дня назад, сильнее всего ЗЛ — пора подкачать', '15 «шины ниже», one of them 0.06 ahead: named', words(rows, 6).join('|'));
    // which wheels the partner rule is asked about
    const quiet = (r, w) => Health.quiet(Health.walk(r), w, true);
    const held = four(rept(6, [2.4, 2.4, 2.4, 2.4])), short = healthRows(rept(6, { p: 2.4 }).concat(rept(3, { p: 2.0, n: 90 })));
    ok(quiet(held, 'rl') && !quiet(four(rept(6, [2.4, 2.4, null, 2.4])), 'rl') && !quiet(short, 'rl') && quiet(short.slice(0, 8), 'rl') && !quiet(held.slice(0, 2), 'rl') && quiet(four(rept(5, [2.4, 2.4, 2.4, 2.4]).concat(rept(2, [2.4, 2.4, 2.2, 2.4]))), 'rl'),
        '15 the partner rule is left the wheels the history cannot judge: no temperature, just pumped, three short trips in a row');
    ok(!Health.quiet(Health.walk(held), 'rl', false) && Health.quiet(Health.walk(four(rept(5, [2.4, 2.4, 2.4, 2.4]).concat(rept(2, [2.4, 2.4, 2.2, 2.4])))), 'rl', false), '15 ... and in the first trips every wheel but one already named');
}

function checkHistoryFuel() {
    // three refuels between trips, one inside a trip
    let rows = healthRows([
        { f: [50, 40], o: [1000, 1060] }, { f: [41, 30], o: [1060, 1140] },                    // 20 l over 140 km
        { f: [55, 50], o: [1141, 1170] }, { f: [49, 44], o: [1170, 1199] },                    // refuel 25; then 11 l over 58 km: too short
        { f: [44, 60], o: [1199, 1240] },                                                      // refuel 16 inside the trip
        { f: [59, 53], o: [1240, 1291] }
    ]);
    ok(JSON.stringify(refuels(rows)) === JSON.stringify([[2, 25, { km: 141, l100: 14.3 }], [4, 16, null]]), '15 refuels: between two trips (25 l, the tank before it 14.3 l/100 km over 140 km) and inside one (16 l; the tank before under 100 km: no number)', JSON.stringify(refuels(rows)));
    let w = Health.walk(rows);
    ok(w.tanks.length === 2 && w.tanks[0].l100 === 14.3 && w.tanks[1].km === 58 && w.tanks[1].litres === 11 && w.tanks[1].l100 === null && w.tank && w.tank.o0 === 1240, '15 ... two closed tanks, the open one from the end of the trip with the refuel', JSON.stringify(w.tanks));
    let v = Health.view(rows, { fuel_l: 53, range_km: 400, at: T0 + 6 * DAY });
    ok(v.fuel.current && v.fuel.current.km === 51 && v.fuel.current.litres === 7 && v.fuel.current.l100 === 13.7 && v.fuel.tanks[0].km === 58 && v.fuel.level_l === 53 && v.fuel.range_km === 400,
        '15 the page: the current tank from 50 km and 6 l on, the closed ones newest first, the level and the range from the last state', JSON.stringify(v.fuel));
    ok(Health.view(healthRows([{ f: [50, 44], o: [1000, 1049] }]), null).fuel.current.l100 === null && Health.view(healthRows([{ f: [50, 45], o: [1000, 1080] }]), null).fuel.current.l100 === null,
        '15 ... 49 km or 5 l: no number yet');
    // 4 l up is sloshing; an odometer back or unknown, a level unknown
    ok(!refuels(healthRows([{ f: [30, 30], o: [1, 9] }, { f: [34, 34], o: [9, 20] }])).length, '15 4 l more is no refuel');
    rows = healthRows([{ f: [50, 40], o: [1000, 1100] }, { f: [40, 30], o: [900, 1200] }, { f: [60, 60], o: [1200, 1201] }]);
    ok(JSON.stringify(refuels(rows)) === '[[2,30,null]]' && Health.walk(rows).tanks[0].km === null, '15 an odometer that went back inside the tank: no number', JSON.stringify(refuels(rows)));
    rows = healthRows([{ f: [50, 40], o: [1000, 1100] }, { f: [40, 30], o: [1100, null] }, { f: [60, 60], o: [1200, 1201] }]);
    ok(JSON.stringify(refuels(rows)) === '[[2,30,null]]', '15 ... an odometer unknown at the end: no number either', JSON.stringify(refuels(rows)));
    rows = healthRows([{ f: [50, 40], o: [1000, 1100] }, { f: [null, null], o: [1100, 1150] }, { f: [60, 59], o: [1150, 1190] }]);
    ok(JSON.stringify(refuels(rows)) === JSON.stringify([[2, 20, { km: 150, l100: 10 }]]) && refuelsAll(rows)[0].more === true && refuelsAll(rows)[0].tank.litres === 10, '15 a trip without a level between: the refuel is found against the last known one, the kilometres to the pump all there, the litres «не меньше»', JSON.stringify(refuelsAll(rows)));
    // what the owner is told: the kilometres and the litres of the tank that ended, also of a short one
    rows = healthRows([{ f: [50, 40], o: [1000, 1060] }, { f: [41, 30], o: [1060, 1140] }, { f: [55, 50], o: [1141, 1170] }, { f: [49, 44], o: [1170, 1199] }, { f: [60, 58], o: [1199, 1240] }]);
    ok(JSON.stringify(refuelsAll(rows)) === JSON.stringify([
        { i: 2, litres: 25, more: false, at: T0 + 2 * DAY, odo: 1141, lo: 1140, tank: { km: 141, litres: 20, l100: 14.3, from: T0, first: true, gap: false, more: false } },
        { i: 4, litres: 16, more: false, at: T0 + 4 * DAY, odo: 1199, lo: 1199, tank: { km: 58, litres: 11, l100: null, from: T0 + 2 * DAY, first: false, gap: false, more: false } }]),
    '15 ... a refuel: its litres, when, where by the odometer; the tank before it: km, litres, since when', JSON.stringify(refuelsAll(rows)));
    const t9 = Health.view(rows, null).fuel.tanks;
    ok(t9.length === 2 && t9[0].first === false && t9[1].first === true && t9.every((x) => x.gap === false && x.more === false), '15 ... the same on the page', JSON.stringify(t9));
    rows[2].start = null;
    ok(refuelsAll(rows)[0].at === null, '15 ... no clock: no time');
    // the gauge still climbs in the first minutes after the pump: one refuel, not two
    rows = healthRows([{ f: [50, 10], o: [1000, 1400] }, { f: [30, 48], o: [1400, 1420] }]);
    ok(JSON.stringify(refuels(rows)) === JSON.stringify([[1, 38, { km: 400, l100: 10 }]]) && Health.walk(rows).tanks.length === 1, '15 a level still climbing at the start of the trip: one refuel of 38 l', JSON.stringify(refuels(rows)));
    ok(JSON.stringify(refuels(healthRows([{ f: [10, 40], o: [1, 20] }, { f: [55, 54], o: [20, 30] }]))) === '[[0,30,null],[1,15,null]]', '15 filled twice in a row: two refuels, no tank of 0 km between');
    // 60 km between two trips and no less fuel: a refuel went by unrecorded, so this tank gets no number
    rows = healthRows([{ f: [50, 40], o: [1000, 1080] }, { f: [41, 30], o: [1140, 1220] }, { f: [55, 54], o: [1220, 1230] }, { f: [54, 44], o: [1230, 1310] }, { f: [46, 38], o: [1370, 1400] }]);
    v = Health.view(rows, null);
    ok(JSON.stringify(refuels(rows)) === '[[2,25,null]]' && v.fuel.tanks[0].km === 220 && v.fuel.tanks[0].l100 === null && v.fuel.current.l100 === null && v.fuel.current.gap === true, '15 60 km unrecorded and the level not lower: no number for that tank, closed or current', JSON.stringify([refuels(rows), v.fuel]));
    ok(refuels(healthRows([{ f: [50, 40], o: [1000, 1080] }, { f: [35, 25], o: [1140, 1220] }, { f: [55, 54], o: [1220, 1230] }]))[0][2].l100 === 11.4, '15 ... 60 km unrecorded that did burn fuel: the tank keeps its number');
    rows = healthRows([{ f: [45, 41], o: [5000, 5040] }, { f: [38, 37], o: [5340, 5350] }, { f: [37, 25], o: [5350, 5430] }, { f: [50, 49], o: [5430, 5440] }]);
    ok(JSON.stringify(refuels(rows)) === '[[3,25,null]]', '15 ... 300 km unrecorded on 3 l: a refuel is missing there too, no number', JSON.stringify(refuels(rows)));
    // two trips at the pump: the start of one climbs, and the car is filled again later on the way
    rows = healthRows([{ f: [50, 10], o: [1000, 1400] }, { f: [30, 20], o: [1400, 1800] }]);
    rows[1].ups = [{ from: 30, to: 48, odo: 1400, at: 120000 }, { from: 12, to: 40, odo: 1700, at: 9000000 }];
    ok(JSON.stringify(refuels(rows)) === JSON.stringify([[1, 38, { km: 400, l100: 10 }], [1, 28, { km: 300, l100: 12 }]]) && Health.walk(rows).tanks.length === 2, '15 a refuel before the trip that goes on in it, and one more on the way: two refuels, each with its tank', JSON.stringify([refuels(rows), Health.walk(rows).tanks]));
    // the gauge pauses on its way up, 4 km from the pump: still that refuel, and the tank is the one before it
    rows = healthRows([{ f: [48, 12], o: [1000, 1254] }, { f: [20, 49], o: [1254, 1290] }]);
    rows[1].ups = [{ from: 20, to: 50, odo: 1258, lo: 1258, at: 240000 }];
    ok(JSON.stringify(refuels(rows)) === JSON.stringify([[1, 38, { km: 254, l100: 14.2 }]]), '15 ... 20 l for three minutes, then 50: one refuel of 38 l', JSON.stringify(refuelsAll(rows)));
    rows = healthRows([{ f: [48, 30], o: [1000, 1254] }]);
    rows[0].ups = [{ from: 13, to: 20, odo: 1240, lo: 1240, at: 1 }, { from: 20, to: 48, odo: 1244, lo: 1244, at: 2 }];
    ok(JSON.stringify(refuels(rows)) === JSON.stringify([[0, 35, { km: 240, l100: 14.6 }]]) && Health.walk(rows).tanks.length === 1 && Health.walk(rows).tank.o0 === 1240, '15 ... the same at the pump with the engine on', JSON.stringify(refuelsAll(rows)));
    // 8 l left and 450 km unrecorded before the pump: no single tank went that far
    rows = healthRows([{ f: [50, 8], o: [1000, 1314] }, { f: [45, 44], o: [1764, 1770] }]);
    ok(refuelsAll(rows).length === 1 && refuelsAll(rows)[0].more === true && refuelsAll(rows)[0].tank.gap === true && refuelsAll(rows)[0].tank.km === 764 && refuelsAll(rows)[0].tank.litres === null && refuelsAll(rows)[0].tank.l100 === null, '15 450 km unrecorded on 8 l, then a refuel: another one is missing, no litres for that tank', JSON.stringify(refuelsAll(rows)));
    // a trip without a clock stands where it was received; its odometer says that it was driven before the last ones
    rows = healthRows([{ f: [50, 30], o: [1000, 1150] }, { f: [48, 44], o: [1300, 1330] }, { f: [30, 12], o: [1150, 1300] }, { f: [44, 40], o: [1330, 1360] }]);
    rows[2].start = rows[2].end = null;
    ok(refuels(rows).map((x) => x[0] + ':' + x[1]).join() === '1:18' && Health.walk(rows).tank.sum(1, 1).km === 60, '15 a trip without a clock that came late: no false refuel after it, the tank keeps its number', JSON.stringify(refuels(rows)));
    v = Health.view([], null);
    ok(v.tyres.seen === true && v.fuel.seen === true && Health.view(healthRows([{}, {}]), null).tyres.seen === true && Health.view(healthRows([{}, {}, {}]), null).tyres.seen === false && Health.view(healthRows([{}]), null).fuel.seen === false &&
        Health.view(healthRows([{}, {}, { p: 2.4, n: 100 }]), null).tyres.seen === true, '15 what the car never sends: after three trips without a pressure and a temperature, after one without a level');
    ok(v.fuel.current === null && !v.fuel.tanks.length && v.fuel.level_l === null && !v.tyres.series.length && v.tyres.enough === false && v.tyres.need === 3 && v.tyres.wheels.rr.now === null, '15 no trip yet: every field there, nothing known', JSON.stringify(v));
    // the bounds: 1000 rows kept, 200 on the page, 24 tanks, and the replay is quick
    const many = healthRows(Array.from({ length: 1000 }, (x, i) => ({ p: 2.4 + 0.02 * Math.sin(i), f: i % 2 ? [40, 20] : [60, 40], o: [1000 + i * 100, 1090 + i * 100] })));
    const t0 = process.hrtime.bigint();
    v = Health.view(many, null);
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    ok(v.tyres.series.length === 200 && v.tyres.series[199].trip === 't0999' && v.fuel.tanks.length === 24 && v.fuel.tanks[0].from > v.fuel.tanks[1].from && Health.cut(Health.put(many, Object.assign({}, many[0], { trip: 'new', sort: T0 + 5000 * DAY }))).length === 1000 && ms < 250,
        '15 1000 trips: 200 on the page, 24 tanks, the replay takes ' + ms.toFixed(0) + ' ms', ms);
    const again = Health.put(many, Object.assign({}, many[500], { n: 7 }));
    ok(again.length === 1000 && again[500].n === 7 && again[500].trip === 't0500', '15 a trip computed again replaces its row in its place');
    // the words
    const texts = [
        [{ code: 'tyre_loss', wheel: 'rl', loss: 0.21, days: 9 }, 'ЗЛ потеряла ≈0,2 бара за 9 дней, другие держат — похоже на медленный прокол'],
        [{ code: 'tyre_loss', wheel: 'fr', loss: 0.17, days: 1, more: true }, 'ПП потеряла ≈0,15 бара за 1 день — похоже на медленный прокол'],
        [{ code: 'tyre_loss', wheel: 'fl', loss: 0.98, days: 22 }, 'ПЛ потеряла ≈1 бар за 22 дня, другие держат — похоже на медленный прокол'],
        [{ code: 'tyres_all', loss: 0.152, days: 40 }, 'Шины ниже на ≈0,15 бара, чем 40 дней назад — пора подкачать'],
        [{ code: 'tyres_all', loss: 0.31, days: 21 }, 'Шины ниже на ≈0,3 бара, чем 21 день назад — пора подкачать'],
        [{ code: 'tyre_loss', wheel: 'fl', loss: 0.6, days: 1, fast: true }, 'ПЛ потеряла ≈0,6 бара за 1 день, другие держат — проверьте колесо сейчас'],
        [{ code: 'tyre_loss', wheel: 'fl', loss: 0.2, days: 2, more: true, pair: true }, 'ПЛ потеряла ≈0,2 бара за 2 дня — проверьте давление'],
        [{ code: 'tyres_all', loss: 0.152, days: 40, worst: 'rl' }, 'Шины ниже на ≈0,15 бара, чем 40 дней назад, сильнее всего ЗЛ — пора подкачать'],
        [{ code: 'tyres_all', loss: 0.31, days: 112 }, 'Шины ниже на ≈0,3 бара, чем 112 дней назад — пора подкачать'],
        [{ code: 'tyre_slow', wheel: 'rl', habit: true }, 'ЗЛ ниже обычного относительно ЗП, три поездки подряд — проверьте давление']
    ];
    ok(texts.every((x) => X.warnText(x[0]) === x[1]), '15 the words: the loss to 0.05, день/дня/дней', texts.map((x) => X.warnText(x[0])).join(' | '));
    const tk = (o) => Object.assign({ km: 1240, litres: 38, l100: 16.2, from: T0, first: false, gap: false }, o);
    const words = [
        [{ litres: 24.6, tank: tk() }, 'Заправка: ≈25 л. Прошлый бак: 1 240 км, ≈38 л (≈16 л/100 км)'],
        [{ litres: 25, tank: tk({ km: 58, litres: 11, l100: null }) }, 'Заправка: ≈25 л. Прошлый бак: 58 км, ≈11 л'],
        [{ litres: 25, tank: tk({ first: true }) }, 'Заправка: ≈25 л. С начала записи: 1 240 км, ≈38 л (≈16 л/100 км)'],
        [{ litres: 25, more: true, tank: tk({ l100: null, more: true }) }, 'Заправка: не меньше 25 л. Прошлый бак: 1 240 км, не меньше 38 л'],
        [{ litres: 25, tank: tk({ km: null, l100: null }) }, 'Заправка: ≈25 л. Прошлый бак: ≈38 л, пробег неизвестен'],
        [{ litres: 25, tank: tk({ litres: null, l100: null, gap: true }) }, 'Заправка: ≈25 л. Прошлый бак: 1 240 км, литры не посчитать, одна заправка прошла без записи'],
        [{ litres: 25, tank: tk({ km: null, litres: null, l100: null, gap: true }) }, 'Заправка: ≈25 л. Прошлый бак: литры не посчитать, одна заправка прошла без записи'],
        [{ litres: 25, tank: { km: 240, l100: 16.2 } }, 'Заправка: ≈25 л. Прошлый бак: 240 км (≈16 л/100 км)'],
        [{ litres: 25, tank: null }, 'Заправка: ≈25 л'], [undefined, null], [null, null]
    ];
    ok(words.every((x) => X.refuelText(x[0]) === x[1]), '15 the refuel\'s words: with the last tank and without, short, unknown, of 0.35.0; none for an older report', words.map((x) => X.refuelText(x[0])).join(' | '));
    const fm = X.make({ tz: 'Europe/Belgrade', domain: 'rec.example.test' });
    ok(fm.fuelMessage(CAR, { litres: 25, at: T0, tank: tk() }, 60) === '⛽ Заправка 16.12 18:30: ≈25 л\nНа прошлом баке: 1 240 км, ≈38 л (≈16 л/100 км)\nhttps://rec.example.test/car' &&
        fm.fuelMessage(CAR, { litres: 25, at: null, tank: tk({ first: true }) }, 60, { multi: true }) === '⛽ ' + CAR + ' · Заправка: ≈25 л\nС начала записи 16.12: 1 240 км, ≈38 л (≈16 л/100 км)\nhttps://rec.example.test/car?car=' + CAR &&
        X.make({ tz: 'UTC' }).fuelMessage(CAR, { litres: 25, at: null, tank: null }, null) === '⛽ Заправка: ≈25 л', '15 ... its message', fm.fuelMessage(CAR, { litres: 25, at: T0, tank: tk() }, 60));
}

/**
 * Trips one after another, a day apart, through the calculation: [{ s, v: (t) => km/h, f: (t, km of the trip) => l, odo: (t) => is it
 * known }] -> their rows of the history.
 */
function driven(trips) {
    let km0 = 1000;
    return trips.map((x, i) => {
        const km = [0];
        for (let t = 0; t < x.s; t++) km.push(km[t] + x.v(t) / 3600);
        const at = (t) => km[Math.min(x.s, Math.floor(t))], from = km0;
        km0 += km[x.s];
        const o = { durS: x.s, off: T0 - MONO0, rowMs: 500, segS: 60, speed: x.v, vals: { fuel_l: (t) => Math.round(x.f(t, at(t))), odo_km: (t) => (!x.odo || x.odo(t) ? Math.floor(from + at(t)) : undefined) } };
        return Health.rowOf('t' + i, T0 + i * DAY, T0 + i * DAY, T0 + i * DAY + x.s * 1000, calcRows(sim(o), o).health);
    });
}

/** The gauge after a pump and after a stand (receiver 0.36.0): slow, high or low, over one trip or two. */
function checkHistoryGauge() {
    const brief = (rows) => JSON.stringify([refuelsAll(rows).map((f) => [f.i, f.litres, f.tank && f.tank.km, f.tank && f.tank.litres]), rows.map((r) => [r.fuel0, r.fuel1, r.ups])]);
    const road = { s: 3600, v: () => 80, f: (t, k) => 27 - 0.19 * k };                                  // 80 km, 27 -> 12 l
    const day = { s: 900, v: (t) => (t < 20 ? 0 : 50), f: (t, k) => 50 - 0.13 * k };
    // 38 l filled with the engine off, home in 2.5 to 4 min while the gauge climbs for up to 5, the next day it is up
    const home = (climb, s) => ({ s: 20 + s, v: (t) => (t < 20 ? 0 : 45), f: (t, k) => 12 + 38 * Math.min(1, t / climb) - 0.13 * k });
    const slow = [[90, 150], [180, 150], [240, 150], [300, 200], [300, 260]].map((x) => driven([road, home(x[0], x[1]), day]));
    ok(slow.every((r) => { const f = refuelsAll(r), w = Health.walk(r); return f.length === 1 && f[0].i === 1 && Math.abs(f[0].litres - 38) <= 1.5 && w.tank.l0 >= 49 && w.tank.o0 === 1080; }),
        '15 the gauge climbs on in the next trip: one refuel, with all of its litres, the tank from the pump on', slow.map(brief).join(' '));
    const twice = driven([road, { s: 200, v: (t) => (t < 20 ? 0 : 45), f: () => 25 }, { s: 900, v: (t) => (t < 20 ? 0 : 50), f: () => 45 }]);
    ok(refuelsAll(twice).map((f) => f.litres).join() === '13,20', '15 ... it stood still at the end of the first one: filled twice, two refuels', brief(twice));
    const rest = driven([road, { s: 6000, v: (t) => (t < 20 ? 0 : 50), f: (t, k) => 12 + 38 * Math.min(1, t / 155) - 0.1 * k }]);
    ok(refuelsAll(rest).length === 1 && refuelsAll(rest)[0].litres >= 36 && rest[1].fuel0 >= 49, '15 ... the last litres of the climb, under 5, in the same trip: its own too', brief(rest));
    // the gauge 6 l low after a stand, and back: in the middle of a trip, at the next one's start, at the end, a whole short trip
    const none = (r) => !refuelsAll(r).length && Health.walk(r).tank.l0 >= 29;
    const flat = { s: 900, v: () => 50, f: () => 30 };
    const long = [90, 130, 200, 260];
    const mid = long.map((n) => driven([flat, { s: 1500, v: (t) => (t > 600 && t < 800 ? 0 : 50), f: (t) => (t >= 600 && t < 800 + n ? 24 : 30) }, flat]));
    ok(mid.every(none), '15 the gauge 6 l low for 1.5 to 4 min of driving after a stand, then back: no refuel', mid.map(brief).join(' '));
    const dawn = long.map((n) => driven([flat, { s: 1500, v: () => 50, f: (t) => (t < n ? 24 : 30) }, flat]));
    ok(dawn.every(none) && dawn.every((r) => r[1].fuel1 === 30), '15 ... at the start of the next trip: none', dawn.map(brief).join(' '));
    const dusk = [100, 150, 210, 260].map((n) => driven([flat, { s: 800 + n, v: (t) => (t > 600 && t < 800 ? 0 : 50), f: (t) => (t >= 600 ? 24 : 30) }, flat]));
    ok(dusk.every(none), '15 ... at the end of a trip, the next one starts at the old level: none', dusk.map(brief).join(' '));
    const hop = driven([flat, { s: 200, v: () => 50, f: () => 24 }, { s: 200, v: () => 50, f: () => 24 }, flat]);
    ok(none(hop) && Health.walk(hop).tank.sum(1, 0).litres === 0, '15 ... two short trips all of it: none, and nothing burned', brief(hop));
    const fall = driven([flat, { s: 1800, v: () => 50, f: () => 24 }, { s: 900, v: () => 50, f: () => 30 }]);
    ok(refuelsAll(fall).map((f) => f.i + ':' + f.litres).join() === '2:6', '15 ... 25 km at 24 l are no slope: 6 l more after them are a refuel', brief(fall));
    const both = driven([flat, { s: 2400, v: (t) => (t > 1200 && t < 1400 ? 0 : 50), f: (t) => (t < 130 ? 24 : t < 1300 ? 30 : 45) }, Object.assign({}, flat, { f: () => 45 })]);
    ok(refuelsAll(both).length === 1 && refuelsAll(both)[0].litres === 15 && refuelsAll(both)[0].tank.litres === 0, '15 ... low at the start and a real pump later in the trip: that one, its 15 l', brief(both));
    // no odometer at all, or only from the fifth minute on: that is not «any distance»
    const never = () => false, late = (t) => t >= 300;
    const start = { s: 1800, v: () => 60, f: (t, k) => 20 - 0.27 * k }, trip = (f, odo) => ({ s: 7200, v: () => 100, f, odo });
    const blind = driven([Object.assign({ odo: never }, start), trip((t, k) => 50 - 0.12 * k, never)]);
    ok(refuelsAll(blind).map((f) => f.litres).join() === '38' && blind[0].fuel0 === 19 && blind[1].fuel0 === 50 && blind[1].fuel1 === 26, '15 no odometer: a trip that burns 24 l keeps its start, the refuel all of its litres', brief(blind));
    const inside = driven([{ s: 7200, v: (t) => (t > 600 && t < 900 ? 0 : 100), f: (t) => (t < 800 ? 12 : 50 - 38 * (t - 800) / 6400), odo: never }]);
    ok(refuelsAll(inside).length === 1 && refuelsAll(inside)[0].litres >= 36, '15 ... filled inside the trip and burned again: a refuel', brief(inside));
    const fifth = driven([start, trip((t, k) => 50 - 0.12 * k, late)]);
    ok(refuelsAll(fifth).length === 1 && refuelsAll(fifth)[0].litres === 38 && fifth[1].fuel0 === 50, '15 ... known only from the fifth minute on: the same', brief(fifth));
    const bump = driven([Object.assign({ odo: never }, flat), { s: 1500, v: (t) => (t > 600 && t < 800 ? 0 : 50), f: (t) => (t >= 600 && t < 930 ? 37 : 30), odo: never }, { s: 1500, v: () => 50, f: (t) => (t < 130 ? 24 : 30), odo: never }]);
    ok(!refuelsAll(bump).length, '15 ... 7 l high or 6 low for two minutes after a stand: still no refuel', brief(bump));
}

/** A 5-minute trip of the history: pressures (at 20 °C, so as they are), the level and the odometer at its start and end. */
function histTrip(trip, endUtc, o) {
    const p = typeof o.p === 'number' ? { fl: o.p, fr: o.p, rl: o.p, rr: o.p } : o.p;
    const vals = Object.assign({}, DRIVE.vals, { fuel_l: (t) => (t < 150 ? o.f[0] : o.f[1]), odo_km: (t) => Math.round(o.o[0] + (o.o[1] - o.o[0]) * Math.min(1, t / 290)) });
    ['fl', 'fr', 'rl', 'rr'].forEach((w) => { vals['tyre_temp_' + w + '_c'] = () => 20; });
    return tripSegs(trip, 300, endUtc, { rowMs: o.rowMs || 200, speed: (t) => (t < 5 ? t * 10 : 50), vals, tyres: () => p });
}

async function checkHistoryReports() {
    const dir = tmpDir();
    NOW = T0;
    let srv = await startRecv(dir);
    const repF = (t) => path.join(dir, 'reports', CAR, t + '.json');
    const health = () => readJ(path.join(dir, 'reports', CAR, 'health.json'));
    const queue = () => fs.readdirSync(path.join(dir, 'tg', 'queue')).filter((f) => /^trip-/.test(f)).sort();
    fs.writeFileSync(path.join(dir, 'tg', 'out', 'status.json'), JSON.stringify({ on: true, bot: 'catrec_test_bot', at: NOW }));
    fs.writeFileSync(path.join(dir, 'tg', 'out', 'chat.json'), JSON.stringify({ chat_id: CHAT, bound_at: T0 - 9 * DAY, bind_n: 1 }));
    // nine trips a day apart: the rear left loses air from the sixth on; the level goes down 3 l a trip, a refuel before the sixth
    const name = (i) => '202612' + String(16 + i).padStart(2, '0') + '-1700-hh000' + i;
    const rl = [2.4, 2.41, 2.4, 2.39, 2.4, 2.25, 2.23, 2.22, 2.21];
    const fuelAt = (i) => (i < 5 ? 40 - 6 * i : 50 - 6 * (i - 5));
    const day = (i, over) => Object.assign({ p: { fl: 2.4, fr: 2.4, rl: rl[i], rr: 2.45 }, f: [fuelAt(i), fuelAt(i) - 6], o: [10000 + 40 * i, 10040 + 40 * i] }, over || {});
    const names = [];
    for (let i = 0; i < 9; i++) {
        NOW = T0 + i * DAY;
        await upload(srv, histTrip(name(i), NOW - 5 * 60000, day(i)));
        await srv.hook.sweep();
        names.push(name(i));
    }
    const reps = names.map((t) => readJ(repF(t)));
    const h = health();
    ok(h && h.v === 1 && h.trips.length === 9 && h.trips.every((r, i) => r.trip === names[i] && r.n >= 600) && h.trips[0].p20.rr === 2.45 && h.trips[0].fuel0 === 40 && h.trips[0].fuel1 === 34 && h.trips[0].odo1 === 10040,
        '15 health.json: a row a trip, by time', h && JSON.stringify(h.trips[0]));
    const codes = reps.map((r) => r.warnings.map((w) => w.code).join('+'));
    ok(codes.join(',') === ',,,,,,tyre_loss,,' && reps[6].warnings[0].wheel === 'rl' && reps[6].warnings[0].text === 'ЗЛ потеряла ≈0,15 бара за 2 дня, другие держат — похоже на медленный прокол',
        '15 the slow puncture: in the report of the trip where it shows, not in the next ones', codes.join(',') + ' ' + JSON.stringify(reps[6].warnings));
    ok(reps[5].refuels.length === 1 && reps[5].refuels[0].litres === 40 && JSON.stringify(reps[5].refuels[0].tank) === JSON.stringify({ km: 200, litres: 30, l100: 15, from: reps[0].start, first: true, gap: false, more: false }) && reps.every((r, i) => i === 5 || !r.refuels.length), '15 the refuel: in the report of the first trip after it, with the last tank', JSON.stringify(reps.map((r) => r.refuels)));
    const msg = (i) => { const q = readJ(path.join(dir, 'tg', 'queue', 'trip-' + CAR + '-' + name(i) + '.json')); return q ? q.text.split('\n') : []; };
    ok(queue().length === 9 && msg(6).indexOf('⚠ ЗЛ потеряла ≈0,15 бара за 2 дня, другие держат — похоже на медленный прокол') > 0 && msg(4).concat(msg(5), msg(7)).every((l) => !/потеряла|Заправка/.test(l)), '15 the messages: the warning in that trip\'s only, the refuel in none', JSON.stringify([msg(5), msg(6)]));
    const notes = () => fs.readdirSync(path.join(dir, 'tg', 'queue')).filter((f) => /^fuel-/.test(f)).sort();
    const nf = readJ(path.join(dir, 'tg', 'queue', 'fuel-' + CAR + '-' + name(5) + '-1.json'));
    ok(notes().length === 1 && nf && nf.kind === 'fuel' && nf.silent === false && nf.text === '⛽ Заправка 21.12 18:20: ≈40 л\nС начала записи 16.12: 200 км, ≈30 л (≈15 л/100 км)\nОтветьте ценой, например 7900: посчитаю, во сколько вышел километр\nhttps://' + DOMAIN + '/car', '15 ... the refuel has its own', JSON.stringify([notes(), nf]));
    // the pages
    let r = await get(srv, '/t/' + CAR + '/' + name(6));
    const r5 = await get(srv, '/t/' + CAR + '/' + name(5));
    const j5 = (await get(srv, '/ui/api/trip?car=' + CAR + '&trip=' + name(5))).json, j6 = (await get(srv, '/ui/api/trip?car=' + CAR + '&trip=' + name(6))).json;
    ok(r.text.indexOf('<p class="warn">⚠ ЗЛ потеряла ≈0,15 бара за 2 дня') > 0 && r5.text.indexOf('<p>Заправка: ≈40 л. С начала записи: 200 км, ≈30 л (≈15 л/100 км)</p>') > 0 && j6 && j6.report.warnings[0].indexOf('ЗЛ потеряла') === 0 && !j6.report.refuels.length &&
        j5 && JSON.stringify(j5.report.refuels) === JSON.stringify([{ text: 'Заправка: ≈40 л. С начала записи: 200 км, ≈30 л (≈15 л/100 км)', litres: 40, more: false, tank: { km: 200, litres: 30, l100: 15, from: reps[0].start, first: true, gap: false, more: false } }]),
    '15 the trip page and its JSON: the warning, the refuel where the warnings are', j5 && JSON.stringify(j5.report.refuels));
    r = await get(srv, '/ui/api/car');
    const cj = r.json;
    ok(r.status === 200 && cj && cj.car === CAR && JSON.stringify(cj.cars) === JSON.stringify([CAR]) && cj.tyres.enough === true && cj.tyres.need === 0 && cj.tyres.series.length === 9 && cj.tyres.series[0].trip === name(0) &&
        cj.tyres.wheels.rl.base === 2.4 && cj.tyres.wheels.rl.now === 2.22 && cj.tyres.wheels.rl.loss === 0.18 && cj.tyres.wheels.rl.level === 1 && cj.tyres.wheels.rl.raw === 2.21 && cj.tyres.wheels.fl.level === 0 &&
        cj.tyres.wheels.rl.since === cj.tyres.series[0].t && cj.tyres.verdict === 'ЗЛ потеряла ≈0,2 бара за 4 дня, другие держат — похоже на медленный прокол',
    '15 /ui/api/car: the wheels against their habit, the trips, the verdict in words', JSON.stringify(cj && [cj.car, cj.tyres.wheels, cj.tyres.verdict]));
    ok(cj && cj.fuel.level_l === 26 && cj.fuel.range_km === 420 && cj.fuel.at === reps[8].end && JSON.stringify(cj.fuel.current) === JSON.stringify({ km: 160, litres: 24, l100: 15, since: reps[5].start, gap: false }) && cj.fuel.seen === true && cj.tyres.seen === true && cj.tyres.series.every((x) => x.tripThere === true) &&
        cj.fuel.tanks.length === 1 && cj.fuel.tanks[0].km === 200 && cj.fuel.tanks[0].litres === 30 && cj.fuel.tanks[0].l100 === 15, '15 ... the fuel: level, range, the current tank, the closed one', JSON.stringify(cj && cj.fuel));
    r = await get(srv, '/car');
    ok(r.status === 200 && /<h1>Состояние<\/h1>/.test(r.text) && r.text.indexOf('<script') < 0 && r.text.indexOf('ЗЛ потеряла ≈0,2 бара за 4 дня') > 0 && r.text.indexOf('<span class="warn">теряет</span>') > 0 && r.text.indexOf('<td>держит</td>') > 0 &&
        r.text.indexOf('Давление приведено к 20 °C, чтобы мороз и нагрев не мешали сравнивать.') > 0 && r.text.indexOf('≈15 л/100 км') > 0 && r.text.indexOf('<td>2,22</td>') > 0 && r.text.indexOf('/t/' + CAR + '/' + name(8)) > 0 && r.text.indexOf('≈26 л') > 0,
    '15 /car, the old look: the same facts, the states in words, no script', r.text.slice(r.text.indexOf('<main>'), r.text.indexOf('<main>') + 700));
    const head = (/<header>[\s\S]*?<\/header>/.exec(r.text) || [''])[0];
    ok(/<a href="\/">Поездки<\/a>(<a [^>]*>[^<]*<\/a>)*<a href="\/car">Состояние<\/a><a href="\/papers">Документы<\/a><a href="\/records">Рекорды<\/a>/.test(head), '15 ... «Состояние» and «Документы» in the header', head);
    // the update from 0.34.1: reports of calculation 3 without the new fields, no health.json; one trip with a message held back then
    const recs = readJ(path.join(dir, 'reports', CAR, 'records.json'));
    const ixf = path.join(dir, 'reports', CAR, 'index.json');
    const down = () => {
        const ix = readJ(ixf);
        names.forEach((t, i) => {
            const x = readJ(repF(t));
            x.basis.calc = 3; ix.trips[t].basis.calc = 3;
            delete x.health; delete x.refuels; delete ix.trips[t].health; delete ix.trips[t].tg_fuel;
            x.warnings = []; ix.trips[t].warn_n = 0;
            if (i === 8) { x.queued = null; x.tg_skip = 'no_chat'; ix.trips[t].queued = null; ix.trips[t].tg_skip = 'no_chat'; }
            fs.writeFileSync(repF(t), JSON.stringify(x));
        });
        fs.writeFileSync(ixf, JSON.stringify(ix));
        fs.rmSync(path.join(dir, 'reports', CAR, 'health.json'));
        fs.readdirSync(path.join(dir, 'tg', 'queue')).forEach((f) => fs.unlinkSync(path.join(dir, 'tg', 'queue', f)));
        fs.writeFileSync(path.join(dir, 'tg', 'out', 'sent.json'), JSON.stringify({ v: 1, sent: [] }));
    };
    await srv.close();
    down();
    srv = await startRecv(dir);
    r = await get(srv, '/t/' + CAR + '/' + name(5));
    const jo = (await get(srv, '/ui/api/trip?car=' + CAR + '&trip=' + name(5))).json, co = await get(srv, '/ui/api/car'), cp = await get(srv, '/car');
    ok(r.status === 200 && /<h2>Отчёт<\/h2>/.test(r.text) && r.text.indexOf('Заправка') < 0 && jo && jo.report.state === 'ok' && !jo.report.refuels.length && co.json && co.json.car === CAR && co.json.counting === 9 && co.json.fuel.level_l === 26 &&
        cp.text.indexOf('Сервер считает старые поездки: осталось 9.') > 0 && !/Нужн|посчитаю|<h2>/.test(cp.text), '15 a report of 0.34 (no refuel, no history): its page as before; «Состояние» says that the old trips are being counted, and nothing of a part of them', JSON.stringify(co.json && [co.json.counting, co.json.tyres.need]));
    // a trip that ends right after the update goes first, and does not take the weeks before it for one refuel
    NOW += 60000;
    const fresh = '20261224-1712-hh0009';
    await upload(srv, histTrip(fresh, NOW - 60000, day(0, { p: { fl: 2.4, fr: 2.4, rl: 2.05, rr: 2.45 }, f: [60, 59], o: [10360, 10365] })));
    const s1 = await srv.hook.sweep();
    const rf1 = readJ(repF(fresh));
    ok(s1.done === 3 && rf1 && !rf1.refuels.length && !rf1.warnings.some((w) => w.code === 'tyre_loss') && queue().join() === 'trip-' + CAR + '-' + fresh + '.json' && !/Заправка/.test(readJ(path.join(dir, 'tg', 'queue', queue()[0])).text),
        '15 after the update a trip that just ended comes first; without the history before it, its message says nothing of refuel or tyres', JSON.stringify([s1, rf1 && rf1.refuels, queue()]));
    const half = (await get(srv, '/ui/api/car')).json.counting, halfP = (await get(srv, '/car')).text;
    let left = 1, passes = 0;
    while (left && passes++ < 10) { NOW += 60000; left = (await srv.hook.sweep()).left; }
    const whole = (await get(srv, '/ui/api/car')).json.counting, wholeP = (await get(srv, '/car')).text;
    ok(half === 7 && /осталось 7\./.test(halfP) && whole === 0 && !/осталось/.test(wholeP) && /<h2>Шины/.test(wholeP), '15 ... how many are left, until there is none', JSON.stringify([half, whole]));
    const re = names.map((t) => readJ(repF(t)));
    const strip = (x) => JSON.stringify(Object.assign({}, x, { computed_at: 0, queued: null, tg_skip: null }));
    ok(left === 0 && re.every((x, i) => x.basis.calc === W.CALC && strip(x) === strip(reps[i])), '15 ... then the older reports, made again: the very same facts as when they were new (the warning at its trip, the refuel at its)', re.map((x, i) => (strip(x) === strip(reps[i]) ? '' : i + ' ' + JSON.stringify([x.warnings, x.refuels]))).join(''));
    const fx = readJ(ixf).trips;
    ok(notes().join() === [name(5), fresh].map((t) => 'fuel-' + CAR + '-' + t + '-1.json').join() && !fx[name(5)].tg_fuel[0].why && names.every((t) => !('tg_before' in fx[t])) && /^⛽ Заправка 24\.12 \d\d:\d\d: ≈34 л\nНа прошлом баке: 160 км, ≈24 л \(≈15 л\/100 км\)\n/.test(readJ(path.join(dir, 'tg', 'queue', notes()[1])).text),
        '15 ... the refuels no message named (0.34 knew none), once the history is there: that of three days ago and the new trip\'s', JSON.stringify([notes(), fx[name(5)].tg_fuel, fx[fresh].tg_fuel]));
    ok(queue().length === 1 && re[8].tg_skip === 'no_chat' && re[8].queued === null, '15 ... and not one message for them, also for the one whose message was held back then (the chat is bound now)', queue().join());
    const rf2 = readJ(repF(fresh)), ixl = readJ(ixf);
    ok(rf2 && rf2.refuels.length === 1 && rf2.refuels[0].litres === 34 && rf2.refuels[0].tank && rf2.refuels[0].tank.km === 160 && rf2.computed_at === rf1.computed_at && ixl.trips[fresh].warn_n === rf2.warnings.length && health().trips.length === 10,
        '15 ... the history complete: the first trip\'s report has its refuel now, its file corrected without a new calculation', JSON.stringify(rf2 && [rf2.refuels, rf2.warnings]));
    const recs2 = readJ(path.join(dir, 'reports', CAR, 'records.json'));
    const noNew = (x) => JSON.stringify(Object.assign({}, x, { at: 0, last: x.last.filter((q) => q.trip !== fresh) }));
    ok(noNew(recs) === noNew(recs2), '15 ... the records as they were', noNew(recs2).slice(0, 200));
    NOW += 60000;
    const quiet = await srv.hook.sweep();
    ok(quiet.done === 0 && queue().length === 1, '15 ... and nothing more to do');
    NOW += 2 * HOUR;
    const next = '20261224-1915-hh0011';
    await upload(srv, histTrip(next, NOW - 60000, day(0, { p: { fl: 2.4, fr: 2.4, rl: 2.05, rr: 2.45 }, f: [59, 58], o: [10365, 10370] })));
    await srv.hook.sweep();
    const nm = readJ(path.join(dir, 'tg', 'queue', 'trip-' + CAR + '-' + next + '.json'));
    ok(nm && (nm.text.match(/ЗЛ потеряла/g) || []).length === 1 && queue().length === 2, '15 ... the wheel that lost air meanwhile: in the message of the next trip', nm && nm.text);
    // a trip deleted from the server keeps its row, and does not hold the history up
    await srv.close();
    down();
    const gone = name(2), gone2 = name(8);
    fs.rmSync(path.join(dir, 'cars', CAR, 'trips', gone), { recursive: true, force: true });
    srv = await startRecv(dir);
    ok(!srv.store.index.has(CAR + '/' + gone), '15 (a trip deleted from the server)');
    left = 1; passes = 0;
    while (left && passes++ < 10) { NOW += 60000; left = (await srv.hook.sweep()).left; }
    const later = readJ(repF(name(6)));
    ok(left === 0 && later.warnings.some((w) => w.code === 'tyre_loss') && readJ(repF(name(5))).refuels.length && queue().length === 0, '15 an old report whose trip is gone does not hold back what the later ones say', JSON.stringify(later.warnings));
    const n0 = health().trips.length;
    await srv.close();
    fs.rmSync(path.join(dir, 'cars', CAR, 'trips', gone2), { recursive: true, force: true });
    srv = await startRecv(dir);
    NOW += 60000;
    await upload(srv, histTrip('20261224-1800-hh0010', NOW - 60000, day(0, { p: 2.4, f: [58, 57], o: [10365, 10375] })));
    await srv.hook.sweep();
    ok(!srv.store.index.has(CAR + '/' + gone2) && health().trips.length === n0 + 1 && health().trips.some((x) => x.trip === gone2), '15 a trip deleted later keeps its row (it is the car\'s history)', n0);
    await srv.close();
}

async function checkHistoryLate() {
    const dir = tmpDir();
    NOW = T0;
    const srv = await startRecv(dir);
    const rep = (t) => readJ(path.join(dir, 'reports', CAR, t + '.json'));
    const A1 = '20261216-1000-hl0001', B1 = '20261216-1100-hl0002', C1 = '20261216-1200-hl0003';
    await upload(srv, histTrip(A1, T0 - 7 * HOUR, { p: 2.4, f: [20, 12], o: [500, 620] }));
    await upload(srv, histTrip(C1, T0 - 5 * HOUR, { p: 2.4, f: [50, 49], o: [640, 650] }));
    await srv.hook.sweep();
    const c1 = rep(C1);
    ok(c1 && c1.refuels.length === 1 && c1.refuels[0].litres === 38 && c1.refuels[0].more === true && c1.refuels[0].tank.km === 140 && c1.refuels[0].tank.litres === 8 && c1.refuels[0].tank.l100 === 6.7, '15 a refuel seen by the trip after it (20 km between them unrecorded)', JSON.stringify(c1 && c1.refuels));
    // the trip between them comes late (the car sent it last): the refuel was before that one
    await upload(srv, histTrip(B1, T0 - 6 * HOUR, { p: 2.4, f: [52, 50], o: [620, 640] }));
    NOW += 60000;
    await srv.hook.sweep();
    const b2 = rep(B1), c2 = rep(C1);
    ok(b2 && b2.refuels.length === 1 && b2.refuels[0].litres === 40 && c2 && !c2.refuels.length && c2.computed_at === c1.computed_at, '15 ... a trip that comes in between: the refuel is that one\'s, the later report corrected', JSON.stringify([b2 && b2.refuels, c2 && c2.refuels]));
    // two cars: the one asked for, else the one that drove last; a name that is not there
    await upload(srv, tripSegs('20261216-1810-hl0009', 120, NOW - 60000, Object.assign({ car: CAR2 }, DRIVE)), TOK2);
    await srv.hook.sweep();
    const def = (await get(srv, '/ui/api/car')).json, one = (await get(srv, '/ui/api/car?car=' + CAR)).json, bad = (await get(srv, '/ui/api/car?car=' + encodeURIComponent('../' + CAR))).json;
    ok(def && def.car === CAR2 && def.cars.join() === CAR + ',' + CAR2 && one && one.car === CAR && one.fuel.tanks.length === 1 && bad && bad.car === CAR2, '15 two cars: ?car= takes one of them, else the one that drove last', JSON.stringify([def && def.car, one && one.car, bad && bad.car]));
    const pg = await get(srv, '/car?car=' + CAR);
    ok(pg.text.indexOf('<b>' + CAR + '</b>') > 0 && pg.text.indexOf('<a href="/car?car=' + CAR2 + '">') > 0, '15 ... the old page links the other one');
    await srv.close();
    // months of trips: 1000 rows, 1000 reports in the index; one more trip
    const big = tmpDir();
    let s2 = await startRecv(big);
    await s2.close();
    const cd = path.join(big, 'reports', CAR);
    fs.mkdirSync(cd, { recursive: true });
    const rows = [], ix = { v: 1, trips: {} };
    for (let i = 0; i < 1000; i++) {
        const t = '20250101-0000-x' + String(i).padStart(4, '0'), s = T0 - (1000 - i) * DAY;
        rows.push(Health.rowOf(t, s, s, s + HOUR, { p20: { fl: 2.4, fr: 2.4, rl: 2.4, rr: 2.4 }, n: 5000, odo0: 1000 + i * 40, odo1: 1040 + i * 40, fuel0: 50 - i % 6 * 6, fuel1: 45 - i % 6 * 6 }));
        ix.trips[t] = { basis: { segs: 2, last_seq: 1, final: true, missing_n: 0, calc: W.CALC }, at: s, queued: null, tg_skip: 'old', sort: s, start: s, end: s + HOUR, complete: 'final', dist_km: 40, runs: [], runs_n: 0, warn_n: 0 };
    }
    fs.writeFileSync(path.join(cd, 'health.json'), JSON.stringify({ v: 1, trips: rows }));
    fs.writeFileSync(path.join(cd, 'index.json'), JSON.stringify(ix));
    NOW = T0;
    s2 = await startRecv(big);
    await upload(s2, histTrip('20261216-1815-hl0100', T0 - 60000, { p: 2.4, f: [50, 49], o: [41000, 41010] }));
    const t0 = Date.now();
    await s2.hook.sweep();
    const ms = Date.now() - t0;
    const hb = readJ(path.join(cd, 'health.json'));
    const past = [].concat(...fs.readdirSync(cd).filter((f) => /^health\.\d{4}(-\d+)?\.json$/.test(f)).map((f) => readJ(path.join(cd, f)).rows)), both = new Set(past.concat(hb.trips).map((x) => x.trip));
    ok(hb.trips.length === 900 && hb.trips[899].trip === '20261216-1815-hl0100' && past.length === 101 && both.size === 1001 && rows.every((x) => both.has(x.trip)) && ms < 1500, '15 1000 trips behind it: the oldest move into the files of their years, none is dropped, the sweep takes ' + ms + ' ms', [ms, hb.trips.length, past.length, both.size]);
    const line = LOGS.map((l) => { try { return JSON.parse(l); } catch (e) { return {}; } }).filter((l) => l.ev === 'report' && l.trip === '20261216-1815-hl0100').pop();
    if (line) info('15 the report with 1000 trips of history: ' + line.ms + ' ms');
    const badF = path.join(cd, 'health.json');
    fs.writeFileSync(badF, '{"v":1,"trips":[null,{"trip":5},{"trip":"a","sort":1},"x"');
    const b1 = await get(s2, '/ui/api/car');
    fs.writeFileSync(badF, '{"v":1,"trips":[null,{"trip":5},{"trip":"a","sort":1},"x"]}');
    const b3 = await get(s2, '/ui/api/car'), b4 = await get(s2, '/car');
    ok(b1.status === 200 && b1.json.tyres.series.length === 1 && b3.status === 200 && b3.json.tyres.enough === false && b3.json.tyres.series.length === 0 && b4.status === 200,
        '15 a broken health.json: the page takes what the reports have (one of them here); odd rows in it: the page still answers', [b1.status, b3.status, b4.status].join());
    await s2.close();
}

/** What the messages say of the tyres, trip after trip: a day apart, through the receiver with the bridge on. */
async function checkHistoryTold() {
    const setup = async () => {
        const dir = tmpDir();
        NOW = T0;
        const srv = await startRecv(dir);
        fs.writeFileSync(path.join(dir, 'tg', 'out', 'status.json'), JSON.stringify({ on: true, bot: 'catrec_test_bot', at: NOW }));
        fs.writeFileSync(path.join(dir, 'tg', 'out', 'chat.json'), JSON.stringify({ chat_id: CHAT, bound_at: T0 - 9 * DAY, bind_n: 1 }));
        const name = (i) => new Date(T0 + i * DAY).toISOString().slice(0, 10).replace(/-/g, '') + '-1700-ht' + String(i).padStart(4, '0');
        return {
            dir, srv, name,
            up: (i, p) => upload(srv, histTrip(name(i), T0 + i * DAY - 5 * 60000, { p, f: [40, 39], o: [1000 + i * 10, 1010 + i * 10], rowMs: 400 })),
            warns: (i) => (readJ(path.join(dir, 'reports', CAR, name(i) + '.json')) || { warnings: [{ code: 'no report' }] }).warnings.map((w) => w.code + (w.wheel ? ':' + w.wheel : '')).join('+'),
            msg: (i) => { const q = readJ(path.join(dir, 'tg', 'queue', 'trip-' + CAR + '-' + name(i) + '.json')); return q ? q.text.split('\n').filter((l) => /^⚠/.test(l)).join('|') : null; }
        };
    };
    // the trip where it shows comes a day late (the car was offline): no message for it, the next one says it, once
    let x = await setup();
    const rl = [2.4, 2.4, 2.4, 2.4, 2.4, 2.3, 2.24, 2.23, 2.22, 2.21, 2.2, 2.2, 2.2];
    const p = (i) => ({ fl: 2.4, fr: 2.4, rl: rl[i], rr: 2.4 });
    const day = async (i) => { NOW = T0 + i * DAY; if (i !== 7) await x.up(i, p(i)); if (i === 8) { await x.up(7, p(7)); } await x.srv.hook.sweep(); };
    for (let i = 0; i < 7; i++) await day(i);
    NOW = T0 + 8 * DAY;
    await x.up(7, p(7));
    await x.srv.hook.sweep();
    ok(x.warns(7) === 'tyre_loss:rl' && x.msg(7) === null && readJ(path.join(x.dir, 'reports', CAR, 'index.json')).trips[x.name(7)].tg_skip === 'old', '15 the trip where a loss shows comes over a day late: in its report, no message', JSON.stringify([x.warns(7), x.msg(7)]));
    await x.up(8, p(8));
    await x.srv.hook.sweep();
    ok(x.warns(8) === '' && x.msg(8) === '⚠ ЗЛ потеряла ≈0,15 бара за 4 дня, другие держат — похоже на медленный прокол', '15 ... the next trip\'s message says it (as it is by then), its report does not', JSON.stringify([x.warns(8), x.msg(8)]));
    await day(9);
    ok(x.msg(9) === '', '15 ... once', x.msg(9));
    // that message never arrived (a day in the queue, the bridge was down): once more
    const id = (i) => 'trip-' + CAR + '-' + x.name(i);
    fs.unlinkSync(path.join(x.dir, 'tg', 'queue', id(8) + '.json'));
    fs.writeFileSync(path.join(x.dir, 'tg', 'out', 'sent.json'), JSON.stringify({ v: 1, sent: [{ id: id(8), at: NOW, ok: false, code: 'expired' }] }));
    await day(10);
    await day(11);
    ok(/ЗЛ потеряла/.test(x.msg(10) || '') && x.msg(11) === '', '15 ... the bridge says that message expired: the next one says it again, once', JSON.stringify([x.msg(10), x.msg(11)]));
    // the bridge off for a while: the first message after it, and not the ones that waited with it
    fs.writeFileSync(path.join(x.dir, 'tg', 'out', 'status.json'), JSON.stringify({ on: false }));
    rl[12] = 2.1; rl[13] = 2.09; rl[14] = 2.08; rl[15] = 2.08;
    for (let i = 12; i < 16; i++) await day(i);
    ok(x.warns(12) === 'tyre_loss:rl' && [12, 13, 14, 15].every((i) => x.msg(i) === null), '15 (the bridge off: the next step has no message)', JSON.stringify([x.warns(12), x.warns(13), x.warns(14)]));
    fs.writeFileSync(path.join(x.dir, 'tg', 'out', 'status.json'), JSON.stringify({ on: true, bot: 'catrec_test_bot', at: NOW }));
    await x.srv.hook.sweep();
    ok(/ЗЛ потеряла ≈0,3 бара/.test(x.msg(15) || '') && x.msg(13) === null, '15 ... on again: the message that waited says what the trips before it could not', JSON.stringify([x.msg(14), x.msg(15)]));
    await x.srv.close();
    // found in the queue again (the report could not be written after it): what it said is not known, so the next one says it
    x = await setup();
    for (let i = 0; i < 8; i++) {
        NOW = T0 + i * DAY;
        if (i === 6) fs.writeFileSync(path.join(x.dir, 'tg', 'queue', id(6) + '.json'), JSON.stringify({ id: id(6), kind: 'trip', text: 'x', silent: false, created: NOW }));
        await x.up(i, { fl: 2.4, fr: 2.4, rl: i < 5 ? 2.4 : 2.2, rr: 2.4 });
        await x.srv.hook.sweep();
    }
    ok(x.warns(6) === 'tyre_loss:rl' && x.msg(6) === '' && /ЗЛ потеряла ≈0,2 бара/.test(x.msg(7) || ''), '15 a message found in the queue is not taken for one that said the loss', JSON.stringify([x.warns(6), x.msg(6), x.msg(7)]));
    // a trip that comes after the message of a newer one: not said again
    NOW += 60000;
    await upload(x.srv, histTrip('20261223-1200-ht0099', T0 + 7 * DAY - 5 * HOUR, { p: { fl: 2.4, fr: 2.4, rl: 2.2, rr: 2.4 }, f: [40, 39], o: [1065, 1070], rowMs: 400 }));
    await x.srv.hook.sweep();
    const late = readJ(path.join(x.dir, 'tg', 'queue', 'trip-' + CAR + '-20261223-1200-ht0099.json'));
    ok(late && !/потеряла/.test(late.text), '15 ... nor said again by a trip that comes after the message of a newer one', late && late.text);
    await x.srv.close();
    // the owner does what he is told: the rear left (0.1 under the rear right as the car is set) leaks 0.2, is driven so for
    // eleven days, then filled back. One word in all, and never one about the rear right
    x = await setup();
    for (let i = 0; i < 27; i++) {
        NOW = T0 + i * DAY;
        await x.up(i, { fl: 2.4, fr: 2.4, rl: i >= 9 && i < 20 ? 2.1 : 2.3, rr: 2.4 });
        await x.srv.hook.sweep();
    }
    const all = Array.from({ length: 27 }, (y, i) => (x.warns(i) ? i + ':' + x.warns(i) : '')).filter(Boolean).join(' ');
    ok(all === '10:tyre_loss:rl' && Array.from({ length: 27 }, (y, i) => x.msg(i)).filter(Boolean).length === 1, '15 a leak driven for days, then filled back: said once, and no word about the other wheel of the axle', all);
    await x.srv.close();
    // low from the first trip on: its own habit says nothing, the other wheel does
    x = await setup();
    for (let i = 0; i < 4; i++) { NOW = T0 + i * DAY; await x.up(i, { fl: 2.4, fr: 2.4, rl: 2.0, rr: 2.4 }); await x.srv.hook.sweep(); }
    ok(x.warns(1) === '' && x.warns(2) === 'tyre_slow:rl' && x.msg(2) === '⚠ ЗЛ ниже, чем ЗП, три поездки подряд — проверьте давление', '15 a tyre 0.4 under the other one from the first trip on: the partner rule says it', JSON.stringify([x.warns(2), x.msg(2)]));
    await x.srv.close();
}

/** health.json lost, broken, unreadable; a write that fails half way; an old trip that cannot be computed. */
async function checkHistoryFiles() {
    const Files = require(path.join(ROOT, 'server', 'lib', 'files.js'));
    const dir = tmpDir(), cd = path.join(dir, 'reports', CAR), hf = path.join(cd, 'health.json');
    NOW = T0;
    let srv = await startRecv(dir);
    const name = (i) => '202612' + String(16 + i).padStart(2, '0') + '-1700-hf' + String(i).padStart(4, '0');
    const rl = [2.4, 2.4, 2.4, 2.4, 2.4, 2.2, 2.2, 2.2, 2.2, 2.2, 2.2, 2.2, 2.2];
    const go = async (i) => {
        NOW = T0 + i * DAY;
        await upload(srv, histTrip(name(i), NOW - 5 * 60000, { p: { fl: 2.4, fr: 2.4, rl: rl[i], rr: 2.4 }, f: i < 4 ? [40 - 5 * i, 35 - 5 * i] : [60 - 4 * i, 56 - 4 * i], o: [2000 + 50 * i, 2050 + 50 * i], rowMs: 400 }));
        return srv.hook.sweep();
    };
    for (let i = 0; i < 7; i++) await go(i);
    const rows = () => (readJ(hf) || { trips: [] }).trips;
    const warnsOf = (n0) => LOGS.slice(n0).map((l) => { try { return JSON.parse(l); } catch (e) { return {}; } }).filter((l) => l.lvl === 'warn' && l.ev === 'report_health');
    const first = JSON.stringify(rows());
    const cars = async () => (await get(srv, '/ui/api/car')).json;
    const was = await cars();
    ok(rows().length === 7 && was.tyres.verdict && was.fuel.tanks.length === 1, '15 (seven trips, a loss, a tank)', JSON.stringify([was.tyres.verdict, was.fuel.tanks]));
    // broken: cut in the middle
    fs.writeFileSync(hf, fs.readFileSync(hf, 'utf8').slice(0, -40));
    let n0 = LOGS.length;
    const page = await cars();
    ok(page.tyres.verdict === was.tyres.verdict && page.tyres.series.length === 7 && JSON.stringify(page.fuel.tanks) === JSON.stringify(was.fuel.tanks), '15 a broken health.json: «Состояние» as before, out of the reports', JSON.stringify(page.tyres.verdict));
    await go(7);
    ok(rows().length === 8 && JSON.stringify(rows().slice(0, 7)) === first && exists(hf + '.bad') && warnsOf(n0).length === 1 && warnsOf(n0)[0].why === 'broken' && warnsOf(n0)[0].n === 7,
        '15 ... the next trip makes it again from the reports (every row the same), keeps the broken one aside and logs it once', JSON.stringify([rows().length, warnsOf(n0)]));
    // gone
    fs.rmSync(hf);
    n0 = LOGS.length;
    await go(8);
    ok(rows().length === 9 && JSON.stringify(rows().slice(0, 7)) === first && warnsOf(n0).length === 1 && warnsOf(n0)[0].why === 'missing', '15 ... a lost one too', JSON.stringify([rows().length, warnsOf(n0)]));
    // cannot be read now: nothing is written over it
    if (typeof process.getuid === 'function' && process.getuid() !== 0) {
        fs.chmodSync(hf, 0);
        n0 = LOGS.length;
        await go(9);
        const pg = await get(srv, '/ui/api/car'), old = await get(srv, '/car');
        fs.chmodSync(hf, 0o600);
        ok(rows().length === 9 && !exists(path.join(cd, name(9) + '.json')) && LOGS.slice(n0).some((l) => /"ev":"report"/.test(l) && /EACCES/.test(l)) && pg.status === 200 && old.status === 200, '15 ... one that cannot be read now stays as it is, the report waits, the pages answer', rows().length);
        NOW += HOUR + 60000;
        await srv.hook.sweep();
        ok(rows().length === 10 && exists(path.join(cd, name(9) + '.json')), '15 ... and is made an hour later', rows().length);
    } else await go(9);
    // the row is on the disk before the index says that the trip is done
    const orig = Files.writeAtomic;
    const names = [];
    Files.writeAtomic = function (f) {
        const ix = path.basename(f) === 'index.json';
        names.push(path.basename(f) + (ix ? ':' + rows().some((r) => r.trip === name(10)) : ''));
        return orig.apply(this, arguments);
    };
    try { await go(10); } finally { Files.writeAtomic = orig; }
    ok(names.indexOf('index.json:true') > names.indexOf('health.json') && names.indexOf('health.json') >= 0 && names.indexOf('index.json:false') < 0, '15 the row is written before the index marks the trip done', names.join(' '));
    await srv.close();
    // a trip that comes in between changes the later one's report; the write of that one fails once
    const d2 = tmpDir();
    NOW = T0;
    srv = await startRecv(d2);
    const rep = (t) => readJ(path.join(d2, 'reports', CAR, t + '.json'));
    const A1 = '20261216-1000-hw0001', B1 = '20261216-1100-hw0002', C1 = '20261216-1200-hw0003';
    await upload(srv, histTrip(A1, T0 - 7 * HOUR, { p: 2.4, f: [20, 12], o: [500, 620] }));
    await upload(srv, histTrip(C1, T0 - 5 * HOUR, { p: 2.4, f: [50, 49], o: [640, 650] }));
    await srv.hook.sweep();
    await upload(srv, histTrip(B1, T0 - 6 * HOUR, { p: 2.4, f: [52, 50], o: [620, 640] }));
    NOW += 60000;
    let hits = 0;
    Files.writeAtomic = function (f) { if (path.basename(f) === C1 + '.json' && !hits++) return Promise.reject(Object.assign(new Error('no space'), { code: 'ENOSPC' })); return orig.apply(this, arguments); };
    try { await srv.hook.sweep(); } finally { Files.writeAtomic = orig; }
    await srv.close();
    srv = await startRecv(d2);
    NOW += HOUR + 60000;
    await srv.hook.sweep();
    ok(hits === 1 && rep(B1).refuels.length === 1 && rep(B1).refuels[0].litres === 40 && !rep(C1).refuels.length, '15 a write that fails while a later report is corrected: done again, nothing stays half way', JSON.stringify([hits, rep(B1) && rep(B1).refuels, rep(C1) && rep(C1).refuels]));
    await srv.close();
    // the update with an old trip that cannot be computed: the others do not wait for it for ever
    const d3 = tmpDir(), c3 = path.join(d3, 'reports', CAR);
    NOW = T0;
    srv = await startRecv(d3);
    const tn = (i) => '2026121' + (6 + i) + '-1700-hg000' + i;
    const trip = (i, end) => histTrip(tn(i), end, { p: 2.4, f: [[30, 24], [24, 18], [18, 12], [50, 49], [49, 48], [48, 47]][i], o: [100 + 60 * i, 160 + 60 * i], rowMs: 400 });
    for (let i = 0; i < 3; i++) { NOW = T0 + i * DAY; await upload(srv, trip(i, NOW - 60000)); await srv.hook.sweep(); }
    await srv.close();
    const ixf = path.join(c3, 'index.json'), ix = readJ(ixf);
    [0, 1, 2].forEach((i) => { const r = readJ(path.join(c3, tn(i) + '.json')); r.basis.calc = 3; delete r.health; delete r.refuels; fs.writeFileSync(path.join(c3, tn(i) + '.json'), JSON.stringify(r)); ix.trips[tn(i)].basis.calc = 3; delete ix.trips[tn(i)].health; });
    fs.writeFileSync(ixf, JSON.stringify(ix));
    fs.rmSync(path.join(c3, 'health.json'));
    NOW = T0 + 3 * DAY;
    srv = await startRecv(d3);
    await upload(srv, trip(3, NOW - 60000));
    // the report of the last old trip cannot be written, now or later
    Files.writeAtomic = function (f) { return path.basename(f) === tn(2) + '.json' ? Promise.reject(Object.assign(new Error('no'), { code: 'ENOSPC' })) : orig.apply(this, arguments); };
    try {
        for (let i = 0; i < 4; i++) { await srv.hook.sweep(); NOW += 60000; }
        const i3 = readJ(ixf).trips;
        ok(i3[tn(3)].basis.calc === W.CALC && i3[tn(3)].health_wait === true && i3[tn(1)].basis.calc === W.CALC && i3[tn(2)].basis.calc === 3, '15 (the update: the report of one old trip cannot be made)', JSON.stringify([i3[tn(1)].basis, i3[tn(2)].basis, i3[tn(3)].health_wait]));
        // the partner rule spoke while the history was missing: of a wheel that holds, and of one low from the start
        const rf = path.join(c3, tn(3) + '.json'), r3 = readJ(rf);
        r3.warnings = [{ code: 'tyre_slow', wheel: 'rl', habit: true, text: 'x' }, { code: 'tyre_slow', wheel: 'fr', text: 'y' }];
        fs.writeFileSync(rf, JSON.stringify(r3));
        // failed once: it may still come, so a trip that ends within the hour is not judged without it
        await upload(srv, trip(4, NOW - 60000));
        await srv.hook.sweep();
        ok(readJ(ixf).trips[tn(4)].health_wait === true && (await get(srv, '/ui/api/car')).json.counting === 0, '15 ... failed once: what comes after it still waits, the page does not');
        NOW += HOUR;
        await srv.hook.sweep();
        await upload(srv, trip(5, NOW - 60000));
        await srv.hook.sweep();
    } finally { Files.writeAtomic = orig; }
    const w4 = readJ(path.join(c3, tn(3) + '.json')), i4 = readJ(ixf).trips;
    ok(w4 && w4.refuels.length === 1 && w4.refuels[0].litres === 38 && !i4[tn(3)].health_wait && i4[tn(4)] && !i4[tn(4)].health_wait && i4[tn(5)] && !i4[tn(5)].health_wait, '15 ... it does not hold back what the trip after the update says: there by the next trip at the latest', JSON.stringify([w4 && w4.refuels, i4[tn(3)], i4[tn(4)]]));
    ok(w4 && w4.warnings.map((w) => w.wheel).join() === 'fr' && i4[tn(3)].warn_n === 1, '15 ... and what the partner rule said meanwhile of a wheel that holds is gone', JSON.stringify(w4 && w4.warnings));
    await srv.close();
}

/** The trip's last writes and a report made again by a new calculation (receiver 0.37.0). */
async function checkHistoryAgain() {
    const Files = require(path.join(ROOT, 'server', 'lib', 'files.js')), orig = Files.writeAtomic;
    // a crash at each of the trip's last writes: the next start counts it again, all as without the crash, no second message
    const A1 = '20261216-1700-hx0001', B1 = '20261217-1700-hx0002';
    const run = async (stop, stay) => {
        const dir = tmpDir(), cd = path.join(dir, 'reports', CAR), out = (n, o) => fs.writeFileSync(path.join(dir, 'tg', 'out', n), JSON.stringify(o));
        const queue = () => fs.readdirSync(path.join(dir, 'tg', 'queue')).filter((f) => /^trip-/.test(f)).map((f) => f.slice(0, -5));
        const clean = (n) => JSON.stringify(readJ(path.join(cd, n)), (k, v) => (k === 'at' || k === 'queued' || k === 'computed_at' ? undefined : v));
        NOW = T0;
        let srv = await startRecv(dir);
        out('status.json', { on: true, bot: 'catrec_test_bot', at: NOW });
        out('chat.json', { chat_id: CHAT, bound_at: 1, bind_n: 1 });
        // (five trips too old for a message, then the rear left wheel lower: the second message says it, so index.json notes that)
        const low = { fl: 2.4, fr: 2.4, rl: 2.2, rr: 2.4 }, cool = Object.assign({}, DRIVE.vals);
        ['fl', 'fr', 'rl', 'rr'].forEach((w) => { cool['tyre_temp_' + w + '_c'] = () => 20; });
        for (let i = 0; i < 5; i++) await upload(srv, histTrip('2026121' + i + '-1700-hx000' + i, NOW - (6 - i) * DAY, { p: 2.4, f: [45 - i, 44 - i], o: [950 + 10 * i, 960 + 10 * i], rowMs: 400 }));
        await srv.hook.sweep();
        await upload(srv, histTrip(A1, NOW - 5 * 60000, { p: low, f: [40, 39], o: [1000, 1010], rowMs: 400 }));
        await srv.hook.sweep();
        NOW += DAY;
        await upload(srv, tripSegs(B1, 300, NOW - 5 * 60000, { speed: (t) => (t < 100 ? launchV(60, 130)(t) : 50), vals: cool, tyres: () => low }));
        let dead = false;
        Files.writeAtomic = function (f) { dead = dead || path.basename(f) === stop; return dead ? Promise.reject(Object.assign(new Error('crash'), { code: 'ECRASH' })) : orig.apply(this, arguments); };
        try { await srv.hook.sweep(); } finally { Files.writeAtomic = orig; }
        if (!stay) await srv.close();
        const told = queue();                    // the bridge sends what is there
        out('sent.json', { v: 1, sent: told.map((id) => ({ id, at: NOW, ok: true })) });
        told.forEach((id) => fs.unlinkSync(path.join(dir, 'tg', 'queue', id + '.json')));
        NOW += stay ? HOUR + 60000 : 60000;
        if (!stay) srv = await startRecv(dir);
        await srv.hook.sweep();
        await srv.close();
        return { dead, told: told.length, again: queue().length, state: (readJ(path.join(cd, 'state.json')) || {}).trip, files: ['tyres.json', 'records.json', 'state.json', 'index.json', B1 + '.json'].map(clean).join('\n') };
    };
    const good = await run(null), top = (JSON.parse(good.files.split('\n')[1]).top || {})['0-100'] || [];
    const note = JSON.stringify((JSON.parse(good.files.split('\n')[3]).trips[B1] || {}).tg_tyres);
    ok(good.told === 2 && good.again === 0 && good.state === B1 && top.length === 1 && top[0].trip === B1 && /"rl"/.test(note), '15 (two trips, the second with a record and a word on its tyres, both told)', JSON.stringify([good.told, good.again, good.state, top, note]));
    for (const stop of ['tyres.json', 'records.json', 'state.json', 'index.json']) {
        const r = await run(stop);
        ok(r.dead && r.files === good.files && r.told === 2 && r.again === 0, '15 a crash right before ' + stop + ' is written: counted again, the tyres, the records and the state with this trip, no second message, what the message said of the tyres still noted', JSON.stringify([r.told, r.again, r.state]));
    }
    const full = await run('state.json', true);
    ok(full.dead && full.files === good.files && full.told === 2 && full.again === 0, '15 ... a full disk there, no restart: the same an hour later', JSON.stringify([full.told, full.again, full.state]));
    // 23 trips, the rear left low in the first four; then a new calculation makes every report again: tyres.json has the last 20 only
    const dir = tmpDir(), cd = path.join(dir, 'reports', CAR), name = (i) => new Date(T0 + i * DAY).toISOString().slice(0, 10).replace(/-/g, '') + '-1700-hy' + String(i).padStart(4, '0');
    NOW = T0;
    let srv = await startRecv(dir);
    for (let i = 0; i < 23; i++) {
        NOW = T0 + i * DAY;
        await upload(srv, histTrip(name(i), NOW - 5 * 60000, { p: { fl: 2.4, fr: 2.4, rl: i < 4 ? 2.05 : 2.4, rr: 2.4 }, f: [40, 39], o: [1000 + i * 10, 1010 + i * 10], rowMs: 400 }));
        await srv.hook.sweep();
    }
    await srv.close();
    const all = () => JSON.stringify(Array.from({ length: 23 }, (x, i) => readJ(path.join(cd, name(i) + '.json'))), (k, v) => (k === 'computed_at' ? undefined : v));
    const slow = () => Array.from({ length: 23 }, (x, i) => (readJ(path.join(cd, name(i) + '.json')).warnings.some((w) => w.code === 'tyre_slow') ? i : null)).filter((x) => x !== null).join();
    const was = all(), said = slow(), hist = fs.readFileSync(path.join(cd, 'tyres.json'), 'utf8'), ix = readJ(path.join(cd, 'index.json'));
    Object.keys(ix.trips).forEach((id) => { ix.trips[id].basis.calc = 5; });
    fs.writeFileSync(path.join(cd, 'index.json'), JSON.stringify(ix));
    srv = await startRecv(dir);
    for (let i = 0; i < 8; i++) { NOW += 60000; await srv.hook.sweep(); }
    await srv.close();
    const calcs = Object.values(readJ(path.join(cd, 'index.json')).trips).map((e) => e.basis.calc);
    ok(said === '2,3' && slow() === said && all() === was && calcs.length === 23 && calcs.every((c) => c === W.CALC) && fs.readFileSync(path.join(cd, 'tyres.json'), 'utf8') === hist,
        '15 made again by a new calculation: a trip older than tyres.json covers keeps «ниже, чем», every report the same', JSON.stringify([said, slow(), calcs.length]));
}

/** A refuel's own message (receiver 0.36.0): when it goes, when it waits, and never twice. */
async function checkFuelNotes() {
    let dir, srv, ixf;
    const D = (t) => '202612' + t;
    const out = (f, o) => fs.writeFileSync(path.join(dir, 'tg', 'out', f), JSON.stringify(o));
    const begin = async (on) => {
        if (srv) await srv.close();
        dir = tmpDir(); NOW = T0;
        srv = await startRecv(dir);
        ixf = path.join(dir, 'reports', CAR, 'index.json');
        out('status.json', { on: on !== false, bot: 'catrec_test_bot', at: NOW });
        out('chat.json', { chat_id: CHAT, bound_at: T0 - 9 * DAY, bind_n: 1 });
    };
    const q = () => fs.readdirSync(path.join(dir, 'tg', 'queue')).filter((f) => /^fuel-/.test(f)).sort().map((f) => f.slice(6 + CAR.length, -5).replace(/-1$/, ''));
    const file = (t) => path.join(dir, 'tg', 'queue', 'fuel-' + CAR + '-' + (/-2$/.test(t) ? t : t + '-1') + '.json');
    const taken = () => { const n = q(); n.forEach((t) => fs.unlinkSync(file(t))); return n.join(); };        // the bridge took them
    const textOf = (t) => (readJ(file(t)) || { text: '' }).text.split('\n');
    const mark = (t) => { const n = readJ(ixf).trips[t].tg_fuel; return n && n.map((x) => (x.id ? 'sent' : x.why)).join(); };
    const sweep = async (ms) => { NOW += ms === undefined ? 60000 : ms; return srv.hook.sweep(); };
    const trip = (t, end, f, o, x) => histTrip(t, end, Object.assign({ p: 2.4, f, o, rowMs: 400 }, x || {}));
    const A = D('16-0900-fn0001'), B = D('16-1000-fn0002'), C1 = D('16-1100-fn0003');
    // two days late: the trip has no message, the refuel has
    await begin();
    await upload(srv, trip(A, T0 - 3 * DAY, [30, 20], [1000, 1100]));
    await upload(srv, trip(B, T0 - 2 * DAY, [48, 47], [1100, 1110]));
    await sweep();
    ok(readJ(ixf).trips[B].tg_skip === 'old' && q().join() === B && textOf(B)[1] === 'С начала записи 13.12: 100 км, ≈10 л (≈10 л/100 км)' && mark(B) === 'sent' && mark(A) === undefined, '16 a refuel two days late: told all the same', JSON.stringify([q(), textOf(B)]));
    fs.unlinkSync(file(B));          // the bridge took it
    await sweep(); await sweep(HOUR);
    ok(q().length === 0, '16 ... once');
    // a trip that comes even later, with the refuel before it: the same refuel, no second message
    const A2 = D('16-0930-fn0004');
    await upload(srv, trip(A2, T0 - 2.5 * DAY, [49, 48], [1100, 1100]));
    await sweep();
    ok(readJ(path.join(dir, 'reports', CAR, A2 + '.json')).refuels[0].litres === 29 && !readJ(path.join(dir, 'reports', CAR, B + '.json')).refuels.length && mark(A2) === 'same' && q().length === 0, '16 ... a trip that comes later still and takes the refuel over: no second one', JSON.stringify([mark(A2), q()]));
    // the next tank is another refuel
    await upload(srv, trip(C1, NOW - 60000, [48, 20], [1110, 1400]));
    const C2 = D('16-1200-fn0005');
    await upload(srv, trip(C2, NOW, [50, 49], [1400, 1402]));
    await sweep();
    ok(q().join() === C2 && textOf(C2)[1] === 'На прошлом баке: 300 км, ≈29 л (≈9,7 л/100 км)'.replace('9,7', '10'), '16 ... the next one is told', JSON.stringify([q(), textOf(C2)]));
    // the index was not saved after the message went into the queue, or after the bridge sent it
    const forget = async () => { await srv.close(); const ix = readJ(ixf); delete ix.trips[C2].tg_fuel; fs.writeFileSync(ixf, JSON.stringify(ix)); srv = await startRecv(dir); };
    await forget();
    const m0 = fs.statSync(file(C2)).mtimeMs;
    await sweep();
    ok(mark(C2) === 'sent' && fs.statSync(file(C2)).mtimeMs === m0, '16 ... a crash after it was queued: found there');
    await forget();
    fs.unlinkSync(file(C2));
    out('sent.json', { v: 1, sent: [{ id: 'fuel-' + CAR + '-' + C2 + '-1', at: NOW, ok: true }] });
    await sweep();
    ok(mark(C2) === 'sent' && q().length === 0, '16 ... or sent: not again');
    // the bridge off, then on; no chat; too old
    await begin(false);
    await upload(srv, trip(A, T0 - 3 * HOUR, [30, 20], [1000, 1100]));
    await upload(srv, trip(B, T0 - 2 * HOUR, [48, 47], [1100, 1110]));
    await sweep(); await sweep(3 * DAY);
    ok(q().length === 0 && mark(B) === undefined, '16 the bridge off: it waits');
    out('status.json', { on: true, at: NOW });
    await sweep();
    ok(q().join() === B, '16 ... and goes when the bridge is on, days later too', q().join());
    await begin();
    out('chat.json', { chat_id: null });
    await upload(srv, trip(A, T0 - 3 * HOUR, [30, 20], [1000, 1100]));
    await upload(srv, trip(B, T0 - 2 * HOUR, [48, 47], [1100, 1110]));
    await sweep();
    const unbound = q().length === 0 && mark(B) === undefined;
    out('chat.json', { chat_id: CHAT, bound_at: NOW, bind_n: 1 });
    await sweep();
    ok(unbound && q().join() === B && mark(B) === 'sent', '16 no chat bound yet: it waits for one', JSON.stringify([unbound, q(), mark(B)]));
    // Telegram out of reach for over a day: the bridge lets the message expire. Told again while under 14 days old, not one that Telegram refused
    const gave = (n, code) => { fs.unlinkSync(path.join(dir, 'tg', 'queue', 'fuel-' + CAR + '-' + B + '-' + n + '.json')); const was = readJ(path.join(dir, 'tg', 'out', 'sent.json')) || { sent: [] }; out('sent.json', { v: 1, sent: was.sent.concat([{ id: 'fuel-' + CAR + '-' + B + '-' + n, at: NOW, ok: false, code }]) }); };
    NOW += 25 * HOUR;
    gave(1, 'expired');
    await sweep(); await sweep(HOUR);
    const second = q().join();
    gave(2, 400);
    await sweep(); await sweep(HOUR);
    ok(second === B + '-2' && q().length === 0 && mark(B) === 'sent,sent', '16 the bridge let it expire: told again, once; one that Telegram refused: not', JSON.stringify([second, q(), mark(B)]));
    fs.writeFileSync(path.join(dir, 'tg', 'out', 'sent.json'), JSON.stringify({ v: 1, sent: [1, 2].map((n) => ({ id: 'fuel-' + CAR + '-' + B + '-' + n, at: NOW, ok: false, code: 'expired' })) }));
    await sweep(13 * DAY);
    ok(q().length === 0 && mark(B) === 'sent,sent,old', '16 ... nor one over 14 days old by then', JSON.stringify([q(), mark(B)]));
    await begin();
    await upload(srv, trip(A, T0 - 16 * DAY, [30, 20], [1000, 1100]));
    await upload(srv, trip(B, T0 - 15 * DAY, [48, 47], [1100, 1110]));
    await sweep();
    ok(q().length === 0 && mark(B) === 'old', '16 fifteen days old: none');
    // a trip before it whose segments are still coming in is part of the tank
    await begin();
    await upload(srv, trip(A, T0 - 3 * HOUR, [40, 30], [1000, 1100]));
    const mid = trip(B, T0 - 2 * HOUR, [30, 28], [1100, 1105]), last = mid.pop();
    await upload(srv, mid);
    await upload(srv, trip(C1, T0 - HOUR, [48, 47], [1105, 1115]));
    await sweep(); await sweep();
    ok(q().length === 0 && mark(C1) === undefined && readJ(path.join(dir, 'reports', CAR, C1 + '.json')).refuels.length, '16 the trip before the refuel is still coming in: it waits');
    await upload(srv, [last]);
    await sweep();
    ok(q().join() === C1 && textOf(C1)[1] === 'С начала записи 16.12: 105 км, ≈12 л (≈11 л/100 км)', '16 ... then with the whole tank', JSON.stringify(textOf(C1)));
    // kilometres missing before the pump: six hours for that trip to come, then «не меньше»
    await begin();
    await upload(srv, trip(A, T0 - 3 * HOUR, [40, 30], [1000, 1100]));
    await upload(srv, trip(C1, T0 - HOUR, [48, 47], [1200, 1210]));
    await sweep(); await sweep(5 * HOUR);
    const waited = q().length === 0;
    await sweep(HOUR);
    ok(waited && q().join() === C1 && textOf(C1).slice(0, 2).join('|') === '⛽ Заправка 16.12 17:25: не меньше 18 л|С начала записи 16.12: 200 км, не меньше 10 л (≈10 л/100 км)', '16 100 km missing before the pump: six hours to wait for them, then «не меньше»', JSON.stringify(textOf(C1)));
    // ... and the missing trip comes after all, 100 km long, with the refuel before it: no second message
    await upload(srv, trip(B, T0 - 2 * HOUR, [49, 48], [1100, 1200]));
    fs.unlinkSync(file(C1));
    await sweep(); await sweep();
    ok(readJ(path.join(dir, 'reports', CAR, B + '.json')).refuels.length === 1 && !readJ(path.join(dir, 'reports', CAR, C1 + '.json')).refuels.length && mark(B) === 'same' && q().length === 0, '16 ... a missing trip of 100 km that comes later still: no second message', JSON.stringify([mark(B), q()]));
    // 10 l, and the full tank 20 km on: two refuels, two messages
    await begin();
    await upload(srv, trip(A, T0 - 3 * HOUR, [30, 10], [1000, 1200]));
    await upload(srv, trip(B, T0 - 2 * HOUR, [20, 18], [1200, 1220]));
    await upload(srv, trip(C1, T0 - HOUR, [50, 49], [1220, 1230]));
    await sweep();
    ok(q().join() === B + ',' + C1 && textOf(C1)[0].endsWith('≈32 л') && textOf(C1)[1] === 'На прошлом баке: 20 км, ≈2 л', '16 10 l, and 20 km on the full tank: both told', JSON.stringify([q(), textOf(C1)]));
    // one before the trip and one inside it: two messages; more segments of the trip later: none again
    await begin();
    await upload(srv, trip(A, T0 - 5 * HOUR, [48, 12], [1000, 1254]));
    const lvl = (t) => (t < 1200 ? Math.round(50 - 38 * t / 1200) : 50), D1 = D('16-1300-fn0006');
    const two = tripSegs(D1, 1800, T0 - HOUR, { rowMs: 500, speed: (t) => (t > 1200 && t < 1300 ? 0 : 50), vals: Object.assign({}, DRIVE.vals, { fuel_l: lvl, odo_km: (t) => 1254 + Math.floor(Math.min(t, 1200) / 4) + Math.floor(Math.max(0, t - 1300) / 72) }) });
    const tail = two.splice(27);
    await upload(srv, two);
    await sweep(7 * HOUR);
    const id2 = D1 + '-2', q2 = q();
    ok(q2.join() === D1 + ',' + id2 && /≈3[45] л$/.test(textOf(D1)[0]) && /^С начала записи 16\.12: 254 км, ≈36 л/.test(textOf(D1)[1]) && /≈3[678] л$/.test(textOf(id2)[0]) && /^На прошлом баке: 30\d км, ≈3[2345] л/.test(textOf(id2)[1]),
        '16 a refuel before the trip and one inside it: a message each, with its own tank', JSON.stringify([q2, textOf(D1), textOf(id2)]));
    q2.forEach((t) => fs.unlinkSync(file(t)));
    await upload(srv, tail);
    await sweep(); await sweep();
    ok(readJ(path.join(dir, 'reports', CAR, D1 + '.json')).complete === 'final' && q().length === 0 && mark(D1) === 'sent,sent', '16 ... the rest of the trip comes later: nothing again', JSON.stringify([mark(D1), q()]));
    // the pause of the upload before the second refuel: that one is told when it comes
    await begin();
    await upload(srv, trip(A, T0 - 5 * HOUR, [48, 12], [1000, 1254]));
    const late = two.splice(15);
    await upload(srv, two);
    await sweep(7 * HOUR);
    const first = q().join();
    await upload(srv, late.concat(tail));
    await sweep();
    ok(first === D1 && q().join() === D1 + ',' + id2, '16 ... the second refuel in segments that come later: told then', JSON.stringify([first, q()]));
    // counted by 0.35.0: told in the trip's message, or (it had none) told now; and a late trip that takes over a refuel told then
    for (const sent of [true, false]) {
        await begin();
        await upload(srv, trip(A, T0 - 3 * HOUR, [30, 20], [1000, 1100]));
        await upload(srv, trip(C1, T0 - HOUR, [48, 47], [1105, 1110]));
        await sweep();
        await srv.close();
        const ix = readJ(ixf);
        [A, C1].forEach((t) => {
            const e = ix.trips[t], rf = path.join(dir, 'reports', CAR, t + '.json'), r = readJ(rf);
            delete e.tg_fuel; e.basis.calc = 4; e.queued = sent ? e.queued : null; e.tg_skip = sent ? null : 'old';
            r.basis.calc = 4; r.refuel = r.refuels[0] || null; r.queued = e.queued; delete r.refuels;
            fs.writeFileSync(rf, JSON.stringify(r));
        });
        fs.writeFileSync(ixf, JSON.stringify(ix));
        fs.readdirSync(path.join(dir, 'tg', 'queue')).forEach((f) => fs.unlinkSync(path.join(dir, 'tg', 'queue', f)));
        srv = await startRecv(dir);
        await sweep(); await sweep();
        const was = [mark(C1), q().join()];
        await upload(srv, trip(B, T0 - 2 * HOUR, [49, 48], [1100, 1105]));
        await sweep(); await sweep();
        ok(was.join('|') === (sent ? 'before|' : 'sent|' + C1) && mark(B) === 'same' && q().join() === (sent ? '' : C1), '16 a refuel counted by 0.35.0 ' + (sent ? 'and told in its trip\'s message: not told again' : 'whose trip had no message: told now') + ', nor when a late trip takes it over', JSON.stringify([was, mark(B), q()]));
    }
    // ... or its trip's message is of receiver 0.34, which knew no refuels (0.35.0 counted it again): told now
    await begin();
    await upload(srv, trip(A, T0 - 3 * HOUR, [30, 20], [1000, 1100]));
    await upload(srv, trip(C1, T0 - HOUR, [48, 47], [1105, 1110]));
    await sweep();
    await srv.close();
    const ix34 = readJ(ixf), e34 = ix34.trips[C1];
    delete e34.tg_fuel; e34.basis.calc = 4; e34.at = e34.queued.at + HOUR;
    fs.writeFileSync(ixf, JSON.stringify(ix34));
    taken();
    srv = await startRecv(dir);
    await sweep(2 * HOUR); await sweep();
    ok(q().join() === C1 && mark(C1) === 'sent', '16 ... whose message is of 0.34, which knew no refuels: told now', JSON.stringify([q(), mark(C1)]));
    // C is told first; the trips before it come later, in two goes: the first shows that refuel under B, the second another one under C
    await begin();
    await upload(srv, trip(C1, T0 - 8 * HOUR, [48, 47], [1210, 1220]));
    await sweep(7 * HOUR);
    await upload(srv, trip(A, T0 - 12 * HOUR, [40, 30], [1000, 1100]));
    await sweep(); await sweep(7 * HOUR);
    const told = [taken()];
    await upload(srv, trip(B, T0 - 11 * HOUR, [49, 48], [1100, 1112]));
    await sweep(); await sweep(HOUR);
    told.push(taken());
    await upload(srv, trip(D('16-1030-fn0007'), T0 - 10 * HOUR, [48, 30], [1112, 1210]));
    await sweep(); await sweep(7 * HOUR);
    ok(told.join('|') === C1 + '|' && q().join() === C1 + '-2' && mark(B) === 'same', '16 a note whose refuel went to another trip does not stand for the next one of its own trip', JSON.stringify([told, q(), mark(B), mark(C1)]));
    // the first trip after the pump never had its clock set, so it stands where it came, behind the next one
    await begin();
    const N = 't0123456789ab';
    await upload(srv, trip(A, T0 - 12 * HOUR, [40, 30], [1000, 1100]));
    await sweep();
    await upload(srv, histTrip(N, null, { p: 2.4, f: [49, 46], o: [1100, 1130], rowMs: 400 }));
    await sweep();
    const wasN = taken();
    await upload(srv, trip(C1, T0 - 9 * HOUR, [46, 44], [1130, 1150]));
    await sweep(); await sweep(7 * HOUR);
    ok(wasN === N && q().length === 0 && mark(C1) === 'same', '16 a trip without a clock had it, the next one takes it over: no second message', JSON.stringify([wasN, q(), mark(C1)]));
    // two told refuels go to two late trips in one sweep
    await begin();
    await upload(srv, trip(D('16-0700-fn0008'), T0 - 14 * HOUR, [30, 20], [900, 1000]));
    await upload(srv, trip(C1, T0 - 8 * HOUR, [50, 48], [1200, 1210]));
    await sweep(); await sweep(7 * HOUR);
    await upload(srv, trip(B, T0 - 11 * HOUR, [45, 30], [1100, 1150]));
    await sweep(); await sweep(7 * HOUR);
    const pair = taken();
    await upload(srv, trip(A2, T0 - 12 * HOUR, [48, 45], [1000, 1100]));
    await upload(srv, tripSegs(D('16-1030-fn0007'), 1200, T0 - 10 * HOUR, { rowMs: 500, speed: (t) => (t > 660 && t < 780 ? 0 : 50), vals: Object.assign({}, DRIVE.vals, { fuel_l: (t) => (t < 720 ? 29 : 50), odo_km: (t) => 1150 + Math.floor(t / 24) }) }));
    await sweep(); await sweep(7 * HOUR);
    ok(pair === B + ',' + C1 && q().length === 0 && mark(A2) === 'same' && mark(D('16-1030-fn0007')) === 'same', '16 two told refuels taken over at once: each finds its own note', JSON.stringify([pair, q(), mark(A2), mark(D('16-1030-fn0007'))]));
    // filled, home in 2.5 min with the gauge still climbing, on the next day: one message, and the first trip's report gets the rest
    await begin();
    const short = (f, o) => ({ rowMs: 500, speed: (t) => (t < 20 ? 0 : 45), vals: Object.assign({}, DRIVE.vals, { fuel_l: (t) => Math.round(f(t)), odo_km: (t) => o + Math.floor(t / 80) }) });
    await upload(srv, trip(A, T0 - 30 * HOUR, [30, 12], [1000, 1100]));
    await upload(srv, tripSegs(B, 170, T0 - 28 * HOUR, short((t) => 12 + 38 * Math.min(1, t / 180), 1100)));
    await sweep();
    const up1 = taken(), l1 = readJ(path.join(dir, 'reports', CAR, B + '.json')).refuels[0].litres;
    await upload(srv, trip(C1, T0 - HOUR, [50, 49], [1102, 1110]));
    await sweep(); await sweep(7 * HOUR);
    ok(up1 === B && l1 < 33 && q().length === 0 && !readJ(path.join(dir, 'reports', CAR, C1 + '.json')).refuels.length && readJ(path.join(dir, 'reports', CAR, B + '.json')).refuels[0].litres === 38, '16 the gauge climbs on in the next trip: no second message, the report has all the litres', JSON.stringify([up1, l1, q(), readJ(path.join(dir, 'reports', CAR, B + '.json')).refuels]));
    // ... a hop without a level in between: the report has them too
    await begin();
    await upload(srv, trip(A, T0 - 30 * HOUR, [30, 12], [1000, 1100]));
    await upload(srv, tripSegs(B, 170, T0 - 28 * HOUR, short((t) => 12 + 38 * Math.min(1, t / 180), 1100)));
    await upload(srv, tripSegs(D('16-1030-fn0007'), 40, T0 - 27 * HOUR, short(() => 40, 1102)));
    await sweep();
    const up2 = taken();
    await upload(srv, trip(C1, T0 - HOUR, [50, 49], [1102, 1110]));
    await sweep(); await sweep(7 * HOUR);
    ok(up2 === B && q().length === 0 && readJ(path.join(dir, 'reports', CAR, B + '.json')).refuels[0].litres === 38, '16 ... also with a hop without a level in between', JSON.stringify([up2, q(), readJ(path.join(dir, 'reports', CAR, B + '.json')).refuels]));
    // ... 60 km unrecorded in between: still the same refuel
    await begin();
    await upload(srv, trip(A, T0 - 30 * HOUR, [30, 12], [1000, 1100]));
    await upload(srv, tripSegs(B, 170, T0 - 28 * HOUR, short((t) => 12 + 38 * Math.min(1, t / 180), 1100)));
    await sweep();
    const up3 = taken();
    await upload(srv, trip(C1, T0 - HOUR, [46, 45], [1162, 1170]));
    await sweep(); await sweep(7 * HOUR);
    ok(up3 === B && q().length === 0 && !readJ(path.join(dir, 'reports', CAR, C1 + '.json')).refuels.length, '16 ... or 60 km unrecorded: no second message, no second tank', JSON.stringify([up3, q(), readJ(path.join(dir, 'reports', CAR, C1 + '.json')).refuels]));
    // an odometer that was wrong for a moment, so the next trip starts far behind it: one message, not one a sweep
    await begin();
    await upload(srv, tripSegs(A, 1200, T0 - 3 * HOUR, { rowMs: 500, speed: () => 50, vals: Object.assign({}, DRIVE.vals, { fuel_l: (t) => Math.round(48 - 36 * t / 1200), odo_km: (t) => (t > 1190 ? 9100 : 900 + Math.floor(t / 72)) }) }));
    await upload(srv, trip(C1, T0 - HOUR, [50, 45], [1160, 1200]));
    const many = [];
    for (let i = 0; i < 6; i++) { await sweep(i ? 60000 : 7 * HOUR); many.push(taken()); }
    ok(many.filter(Boolean).join() === C1 && mark(C1) === 'sent', '16 the odometer goes back: one message all the same', JSON.stringify([many, mark(C1)]));
    // a refuel that waits for missing kilometres, and one 9 km on in the same trip, told at once: each has its own note
    await begin();
    await upload(srv, trip(A, T0 - 8 * HOUR, [40, 12], [1000, 1200]));
    await upload(srv, tripSegs(D1, 1500, T0 - HOUR, { rowMs: 500, speed: (t) => (t > 660 && t < 780 ? 0 : 50), vals: Object.assign({}, DRIVE.vals, { fuel_l: (t) => (t < 330 ? 24 : t < 720 ? 23 : 50), odo_km: (t) => 1240 + Math.floor(t / 72) }) }));
    await sweep();
    const near1 = [q().join(), textOf(D1)[0]];
    await sweep(); await sweep(7 * HOUR); await sweep();
    ok(near1[0] === D1 && /≈27 л$/.test(near1[1]) && q().join() === D1 + ',' + id2 && /не меньше 12 л$/.test(textOf(id2)[0]) && mark(D1) === 'sent,sent', '16 two near each other in one trip, the first one waiting: each told once', JSON.stringify([near1, q(), textOf(id2), mark(D1)]));
    // a late trip takes the refuel over while its message still lies in the queue, and the bridge lets that expire: told again
    await begin();
    await upload(srv, trip(A, T0 - 5 * HOUR, [30, 20], [1000, 1100]));
    await upload(srv, trip(C1, T0 - HOUR, [48, 47], [1101, 1110]));
    await sweep();
    const inQ = q().join();
    await upload(srv, trip(B, T0 - 2 * HOUR, [49, 48], [1100, 1101]));
    await sweep();
    const over1 = [mark(B), q().join()];
    NOW += 25 * HOUR;
    fs.unlinkSync(file(C1));
    out('sent.json', { v: 1, sent: [{ id: 'fuel-' + CAR + '-' + C1 + '-1', at: NOW, ok: false, code: 'expired' }] });
    await sweep(); await sweep(HOUR);
    ok(inQ === C1 && over1.join('|') === 'same|' + C1 && q().join() === B + '-2' && mark(B) === 'same,sent', '16 taken over by a late trip, then its message expires: told again under that trip, once', JSON.stringify([inQ, over1, q(), mark(B)]));
    // the next trip starts 6 l low for two minutes
    await begin();
    await upload(srv, trip(A, T0 - 3 * HOUR, [31, 30], [1000, 1020]));
    await upload(srv, tripSegs(B, 900, T0 - HOUR, { rowMs: 500, speed: () => 50, vals: Object.assign({}, DRIVE.vals, { fuel_l: (t) => (t < 170 ? 24 : 30), odo_km: (t) => 1020 + Math.floor(t / 72) }) }));
    await sweep(); await sweep(7 * HOUR);
    ok(q().length === 0 && mark(B) === undefined, '16 6 l low for the first minutes of a trip, then back: no message', JSON.stringify([q(), mark(B)]));
    // awake for two rows on a slope, 26 l between 21 and 20
    await begin();
    await upload(srv, trip(A, T0 - 3 * HOUR, [21, 21], [1096, 1102]));
    await upload(srv, tripSegs(B, 1, T0 - 2 * HOUR, { rowMs: 500, speed: () => 0, vals: Object.assign({}, DRIVE.vals, { fuel_l: () => 26, odo_km: () => 1102 }) }));
    await upload(srv, trip(C1, T0 - HOUR, [20, 19], [1102, 1116]));
    await sweep(); await sweep();
    const car = (await get(srv, '/ui/api/car')).json;
    ok(q().length === 0 && Object.keys(readJ(ixf).trips).length === 3 && !car.fuel.tanks.length && car.fuel.current.km === 20 && car.fuel.current.litres === 2, '16 26 l for a moment on a slope: no refuel, no message, the tank goes on', JSON.stringify([q(), car.fuel]));
    await srv.close();
}

/* ======================= 17. the engine's time, the weekly and the monthly summary (receiver 0.37.0) ======================= */

/** report_calc.js: engine_ms, idle_ms. */
function checkIdleCalc() {
    // 60 s standing, 100 s at 50, 40 s at a red light with the engine off, 100 s at 50, 30 s at 3 km/h, 30 s at 4
    const speed = (t) => (t < 60 ? 0 : t < 160 ? 50 : t < 200 ? 0 : t < 300 ? 50 : t < 330 ? 3 : 4);
    const rpm = (t) => (t < 60 ? 800 : t < 160 ? 2000 : t < 200 ? 0 : t < 300 ? 2000 : 700);
    const o = { durS: 360, off: T0 - MONO0, rowMs: 500, speed, vals: { rpm } };
    const both = (r) => r.engine_ms + ',' + r.idle_ms;
    const near = (r, e, i) => Math.abs(r.engine_ms - e) <= 1000 && Math.abs(r.idle_ms - i) <= 1000;
    let r = calcRows(sim(o), o);
    ok(near(r, 319500, 90000), '17 the engine\'s time without start-stop (rpm 0), standing up to 3 km/h with the engine on (over the segments\' borders)', both(r));
    r = calcRows(sim(o), o, [0, 2, 3, 4, 5, 6]);
    ok(near(r, 319000, 89500), '17 ... a hole in the seq counts for neither', both(r));
    const hold = (s) => { const x = Object.assign({}, o, { gaps: [[10, 10 + s]] }); return calcRows(sim(x), x); };
    ok(near(hold(4), 319500, 90000) && near(hold(20), 299500, 70000), '17 ... rows 4 s apart: the earlier one holds; 20 s: neither', both(hold(4)) + ' ' + both(hold(20)));
    const at = (n) => { const x = Object.assign({}, o, { durS: 60, speed: () => 0, vals: { rpm: () => n } }); return calcRows(sim(x), x); };
    ok(at(299).engine_ms === 0 && at(299).idle_ms === 0 && near(at(300), 59500, 59500), '17 ... from 300 rpm on', both(at(299)) + ' ' + both(at(300)));
    const none = Object.assign({}, o, { vals: { gear: () => 1 } });
    r = calcRows(sim(none), none);
    ok(r.engine_ms === null && r.idle_ms === null, '17 no rpm in the whole trip: null, not 0', both(r));
    const blind = Object.assign({}, o, { durS: 60, speed: undefined, vals: { rpm: () => 800 } });
    r = calcRows(sim(blind), blind);
    ok(near(r, 59500, 0) && r.idle_ms === 0, '17 the speed unknown: the engine runs, nobody says that it stood', both(r));
    const two = segsOf(sim(Object.assign({}, o, { durS: 60 })), Object.assign({}, o, { trip: '20261216-1830-calc02', final: false })).concat(segsOf(sim(Object.assign({}, o, { durS: 60, mono0: MONO0 + 63000 })), Object.assign({}, o, { trip: '20261216-1830-calc02', seq0: 1, boot: BOOT.replace(/1$/, '2') })));
    ok(near(calcSegs(two), 119000, 119000), '17 another boot 3 s later: the time between is nobody\'s', both(calcSegs(two)));
}

/** car_sum.js: the calendar in RECV_TZ and when a summary is due; car_health.js period. */
function checkSummaryRules() {
    const S = Sum.make('Europe/Belgrade');
    const iso = (t) => new Date(t).toISOString().slice(0, 16);
    const say = (p) => [p.key, iso(p.t0), iso(p.t1)].join(' ');
    const U = Date.UTC;
    ok(say(S.ended('week', U(2026, 11, 20, 22, 59))) === '20261207 2026-12-06T23:00 2026-12-13T23:00' && say(S.ended('week', U(2026, 11, 20, 23))) === '20261214 2026-12-13T23:00 2026-12-20T23:00',
        '17 a week ends at Sunday\'s midnight in RECV_TZ', say(S.ended('week', U(2026, 11, 20, 23))));
    const y = S.ended('week', U(2027, 0, 4, 8)), m = S.ended('month', U(2027, 0, 1, 8));
    ok(say(y) === '20261228 2026-12-27T23:00 2027-01-03T23:00' && y.last.y === 2027 && y.last.d === 3 && say(m) === '202612 2026-11-30T23:00 2026-12-31T23:00' && S.before(S.ended('month', U(2027, 1, 1, 8))).key === '202612',
        '17 ... over the year\'s end', say(y) + ' ' + say(m));
    const spring = S.ended('week', U(2026, 2, 30, 8)), autumn = S.ended('week', U(2026, 9, 26, 9)), oct = S.ended('month', U(2026, 10, 2));
    ok((spring.t1 - spring.t0) / HOUR === 167 && (autumn.t1 - autumn.t0) / HOUR === 169 && say(oct) === '202610 2026-09-30T22:00 2026-10-31T23:00' && S.before(autumn).t1 === autumn.t0,
        '17 ... weeks of 167 and 169 hours, a month over the change of the clocks', say(spring) + ' ' + say(autumn) + ' ' + say(oct));
    ok(iso(Sum.make('America/Havana').ended('month', U(2026, 10, 3)).t1) === '2026-11-01T04:00' && iso(Sum.make('Pacific/Auckland').ended('month', U(2029, 3, 3)).t1) === '2029-03-31T11:00', '17 ... midnight comes twice: the first of them; the clocks change three hours after it');
    // the hours and the days
    const w = S.ended('week', U(2026, 11, 21, 8)), nov = S.ended('month', U(2026, 11, 2));
    const open = (p, a) => a.map((t) => (S.open(p, t) ? 1 : 0)).join('');
    ok(open(w, [U(2026, 11, 21, 7, 59), U(2026, 11, 21, 8), U(2026, 11, 21, 19, 59), U(2026, 11, 21, 20), U(2026, 11, 26, 19, 59), U(2026, 11, 27, 8)]) === '011010' &&
        open(nov, [U(2026, 11, 10, 19, 59), U(2026, 11, 11, 8)]) === '10', '17 due from 9 to 21, six days after a week, ten after a month');
    // its trips are there: a later one is counted, none of its own is on its way
    const own = { sort: U(2026, 11, 16), counted: true, ready: true, failed: false }, later = [{ sort: w.t1 + HOUR, start: w.t1 + HOUR }], early = [{ sort: w.t1 - 1, start: w.t1 - 1 }];
    const mon = U(2026, 11, 21, 9), wed = U(2026, 11, 23, 8), st = (now, x, e) => S.settled(w, now, x ? [own, Object.assign({}, own, x)] : [own], e);
    const coming = { counted: false, ready: false }, todo = { counted: false, ready: true };
    ok(st(mon, null, later) && !st(mon, null, early) && !st(mon, null, [{ sort: w.t1 + HOUR, start: null }]) && !st(wed - 1, null, early) && st(wed, null, early), '17 due once a trip that began after it is counted, or 48 h after nine o\'clock');
    ok(!st(mon, coming, later) && st(wed, coming, later) && !st(mon, todo, later) && !st(wed + HOUR, todo, later) && st(mon, Object.assign({ failed: true }, todo, { failed: true }), later) && st(mon, Object.assign({}, coming, { sort: w.t1 + 5 }), later) && st(mon, Object.assign({}, coming, { sort: w.t0 - 5 }), later),
        '17 ... a trip of the week on its way: 48 h; one that is finished and only not counted: always; one that cannot be counted, or of another week: not');
}

/** The kilometres and the litres between two moments (car_health.js period). rows: healthRows, a day apart from T0. */
function checkSummaryPeriod() {
    const per = (rows, i, j, own) => Health.period(rows, T0 + i * DAY, T0 + j * DAY, own);
    const brief = (p) => [p.trips, p.km, p.km_src, p.litres, p.l100, p.more ? 'more' : '', p.from === null ? '' : (p.from - T0) / DAY].join('|');
    // 10 unrecorded km before the third; the refuel (29 l) before the fourth
    const rows = healthRows([{ f: [50, 45], o: [1000, 1050] }, { f: [45, 40], o: [1050, 1100] }, { f: [39, 30], o: [1110, 1200] }, { f: [59, 50], o: [1201, 1290] }, { f: [50, 44], o: [1290, 1350] }]);
    ok(brief(per(rows, 1, 4)) === '3|240|odo|24|10||' && brief(per(rows, 0, 5)) === '5|350|odo|35|10||0', '17 a period: from the end of the last trip before it, with what was not recorded, over a refuel', brief(per(rows, 1, 4)) + ' ' + brief(per(rows, 0, 5)));
    const day = (i) => per(rows, i, i + 1), all = per(rows, 0, 5);
    ok([0, 1, 2, 3, 4].reduce((s, i) => s + day(i).litres, 0) === all.litres && [0, 1, 2, 3, 4].reduce((s, i) => s + day(i).km, 0) === all.km, '17 ... the days add up to the whole');
    ok(brief(per(rows, -5, 2)) === '2|100|odo|10|10||0' && brief(per(rows, 7, 9)) === '0||||||' && brief(per(rows, -5, 0)) === '0||||||' && per([], 0, 1).trips === 0, '17 ... the history begins inside it; none in it', brief(per(rows, -5, 2)));
    const slosh = healthRows(Array.from({ length: 12 }, (x, i) => ({ f: [40 - (i >> 2) + (i % 2), 40 - (i >> 2) - (i % 2)], o: [1000 + 5 * i, 1005 + 5 * i] })));
    ok(per(slosh, 1, 12).litres === 3 && per(slosh, 1, 12).l100 === null, '17 ... a gauge that sloshes by a litre a trip does not add up; no consumption under 6 l', brief(per(slosh, 1, 12)));
    // 60 km unrecorded before the pump: their litres are missing, the consumption is that of the rest
    const more = healthRows([{ f: [50, 45], o: [1000, 1050] }, { f: [45, 35], o: [1050, 1150] }, { f: [60, 50], o: [1210, 1310] }]);
    ok(brief(per(more, 1, 3)) === '2|260|odo|20|10|more|', '17 kilometres unrecorded right before a pump: more was burned; the consumption without them', brief(per(more, 1, 3)));
    // 300 km on 2 l: a refuel went by
    const gap = healthRows([{ f: [50, 45], o: [1000, 1050] }, { f: [45, 40], o: [1050, 1100] }, { f: [38, 30], o: [1400, 1480] }, { f: [30, 20], o: [1480, 1580] }, { f: [20, 18], o: [1880, 1900] }]);
    ok(brief(per(gap, 1, 3)) === '2|430|odo||||' && per(gap, 3, 4).litres === 10 && per(gap, 4, 5).litres === null, '17 a refuel that went by unrecorded: no litres for that period, the next one has them; twice in a tank', [per(gap, 1, 3), per(gap, 3, 4), per(gap, 4, 5)].map(brief).join(' '));
    const dryTank = healthRows([{ f: [50, 45], o: [1000, 1050] }, { f: [45, 10], o: [1050, 1300] }, { f: [50, 45], o: [1800, 1850] }]);
    ok(per(dryTank, 1, 3).litres === null && per(dryTank, 1, 2).litres === 35, '17 ... 500 km on the last 10 l, then the pump: the same', brief(per(dryTank, 1, 3)));
    // the odometer back, then on: only that period
    const own = (t) => ({ t0001: 50.4, t0002: 60.2 }[t]);
    const back = healthRows([{ f: [50, 45], o: [1000, 1050] }, { f: [45, 40], o: [1050, 1100] }, { f: [40, 34], o: [300, 360] }, { f: [34, 26], o: [360, 440] }]);
    ok(brief(per(back, 1, 3, own)) === '2|110.6|trips|11|||' && brief(per(back, 1, 3)) === '2|||11|||' && brief(per(back, 3, 4)) === '1|80|odo|8|10||', '17 the odometer went back: the trips\' own kilometres, no consumption; the next period is good', [per(back, 1, 3, own), per(back, 3, 4)].map(brief).join(' '));
    // a trip without a clock stands behind the hop after it, inside the same whole kilometre: that is no step back
    const late = healthRows([{ f: [50, 45], o: [1000, 1050] }, { f: [45, 36], o: [1050, 1130] }, { f: [null, null], o: [1160, 1160] }, { f: [36, 32], o: [1130, 1160] }, { f: [32, 25], o: [1160, 1220] }, { f: [55, 54], o: [1220, 1230] }]);
    late[3].start = late[3].end = null;
    const hopTank = Health.walk(late).facts.get(late[5].trip).refuels[0].tank;
    ok(brief(per(late, 1, 5)) === '4|170|odo|20|11.8||' && hopTank.km === 220 && !hopTank.gap, '17 ... received after a hop that ends at the same kilometre: not either', brief(per(late, 1, 5)) + ' ' + JSON.stringify(hopTank));
    const blind = healthRows([{ f: [50, 45], o: [1000, 1050] }, { f: [45, 40] }, { f: [40, 34] }]);
    ok(brief(per(blind, 1, 3, own)) === '2|110.6|trips|11|||', '17 ... unknown: the same', brief(per(blind, 1, 3, own)));
    // no level: in all of it; only in the last hop; awake for two rows without anything
    const dry = healthRows([{ f: [50, 45], o: [1000, 1050] }, { o: [1050, 1100] }, { o: [1100, 1180] }]);
    const hop = healthRows([{ f: [50, 45], o: [1000, 1050] }, { f: [45, 38], o: [1050, 1120] }, { o: [1120, 1122] }]);
    hop.push(Object.assign(Health.rowOf('t0003', T0 + 3 * DAY, T0 + 3 * DAY, T0 + 3 * DAY + 1000, {})));
    ok(brief(per(dry, 1, 3)) === '2|130|odo||||' && brief(per(hop, 1, 4)) === '3|72|odo|7|10||' && brief(per(healthRows([{ o: [1000, 1050] }, { f: [45, 38], o: [1050, 1120] }]), 0, 2)) === '2|120|odo||||0',
        '17 no level near an end: no litres; a last hop without one, or awake for a second: they stand', [per(dry, 1, 3), per(hop, 1, 4)].map(brief).join(' '));
}

/** car_sum.js numbers and the words. */
function checkSummaryText() {
    const S = Sum.make('Europe/Belgrade'), txt = X.make({ tz: 'Europe/Belgrade', domain: DOMAIN });
    const w = S.ended('week', Date.UTC(2026, 11, 21, 9)), at = (d) => w.t0 + d * DAY + 12 * HOUR, MIN = 60000;
    const row = (d, f, o) => Health.rowOf('r' + d, at(d), at(d), at(d) + HOUR, { fuel0: f[0], fuel1: f[1], odo0: o[0], odo1: o[1] });
    const e = (d, x) => Object.assign({ trip: 'r' + d, sort: at(d), start: at(d), dist_km: 40, drive_ms: 72 * MIN, engine_ms: 123 * MIN, idle_ms: 52 * MIN }, x || {});
    const rows = [row(-8, [50, 49], [900, 910]), row(-5, [49, 34], [910, 1008]), row(1, [34, 28], [1008, 1048]), row(3, [28, 22], [1048, 1088]), row(6, [22, 15], [1088, 1129])];
    const list = [e(-8), e(-5), e(1), e(3), e(6)];
    const text = (l, r, o2) => { const s = S.numbers(w, l, r); return s && txt.summaryMessage(CAR, s, o2).split('\n'); };
    const full = text(list, rows, { price: { perL: 198, cur: 'RSD' } });
    ok(JSON.stringify(full) === JSON.stringify(['📊 Неделя 14.12 – 20.12', '121 км · 3 поездки · 3 ч 36 мин за рулём', '≈19 л (≈16 л/100 км), ≈3 760 дин', 'Стоял с заведённым мотором 2 ч 36 мин (42 %), это примерно 2–3 л', 'Неделей раньше: 98 км, ≈15 л/100 км', 'https://' + DOMAIN + '/car']), '17 the week in words', JSON.stringify(full));
    const idle = (min, x) => (text([e(-8), e(1, Object.assign({ idle_ms: min * MIN }, x || {}))], rows).find((l) => /^Стоял/.test(l)) || '').replace('Стоял с заведённым мотором ', '');
    ok(idle(9) === '' && idle(10) === '10 мин (8 %)' && idle(29) === '29 мин (24 %)' && idle(30) === '30 мин (24 %), это около 1 л' && idle(60) === '1 ч (49 %), это около 1 л' && idle(600, { engine_ms: 900 * MIN }) === '10 ч (67 %), это примерно 8–12 л' && idle(null, { engine_ms: null }) === '',
        '17 standing with the engine on: from 10 min, its litres from half an hour, none without rpm', [9, 10, 29, 30, 60].map((x) => idle(x)).join(' | '));
    const some = (d) => text([e(1), e(3, { engine_ms: null, idle_ms: null, drive_ms: d * MIN })], rows).some((l) => /^Стоял/.test(l));
    ok(some(1) && !some(60), '17 ... a trip that does not know its engine is more than a tenth of the driving: no line');
    // what is not known has no line
    const bare = text([e(1), e(3)], []);
    ok(JSON.stringify(bare) === JSON.stringify(['📊 Неделя 14.12 – 20.12', '80 км · 2 поездки · 2 ч 24 мин за рулём', 'Стоял с заведённым мотором 1 ч 44 мин (42 %), это примерно 1–2 л', 'https://' + DOMAIN + '/car']), '17 no history: the trips\' own kilometres, no litres, nothing before', JSON.stringify(bare));
    const late = text(list, rows.slice(1), {}), inside = text(list.slice(2), rows.slice(2), { multi: true });
    ok(!late.some((l) => /раньше|Запись/.test(l)) && inside[0].startsWith('📊 ' + CAR + ' · Неделя') && inside.indexOf('Запись идёт с 15.12') > 0 && !inside.some((l) => /раньше/.test(l)) && inside[inside.length - 1].endsWith('/car?car=' + CAR), '17 the history begins inside the week before: not a word of it; inside this one: since when', JSON.stringify([late, inside]));
    ok(S.numbers(w, [e(-8), e(-5)], rows) === null && S.numbers(w, [e(1, { drive_ms: 0, dist_km: 0 })], rows) === null, '17 nothing driven: no summary');
    const m = S.ended('month', Date.UTC(2026, 11, 2)), mt = txt.summaryMessage(CAR, Object.assign(S.numbers(w, list, rows), { kind: 'month', first: m.first, last: m.last, more: true }), { price: { perL: 198, cur: 'RSD' } });
    ok(/^📊 Ноябрь 2026\n/.test(mt) && /\nНе меньше 19 л \(≈16 л\/100 км\), от 3 760 дин\n/.test(mt) && /\nМесяцем раньше: 98 км/.test(mt), '17 the month in words; litres that are the least there may be', mt);
    const big = txt.summaryMessage('c'.repeat(64), Object.assign(S.numbers(w, list, rows), { km: 123456, trips: 9999, drive_ms: 999 * HOUR, from: at(0) }), { multi: true, price: { perL: 198, cur: 'RSD' } });
    ok(big.length < X.MAX_CHARS, '17 ... under 1000 characters', big.length);
}

/** The summary through the receiver: when it goes, when it waits, never twice; the update from 0.36.0. */
async function checkSummary() {
    const mon = Date.UTC(2026, 11, 21, 8), base = tmpDir(), MIN = 60000;        // Monday 21.12.2026, nine in Belgrade
    let dir, srv;
    const ixf = () => path.join(dir, 'reports', CAR, 'index.json');
    const out = (f, o) => fs.writeFileSync(path.join(dir, 'tg', 'out', f), JSON.stringify(o));
    const bridge = (on, chat) => { out('status.json', { on, bot: 'catrec_test_bot', at: NOW }); out('chat.json', { chat_id: chat === undefined ? CHAT : chat, bound_at: T0 - 9 * DAY, bind_n: 1 }); };
    const q = (re) => fs.readdirSync(path.join(dir, 'tg', 'queue')).filter((f) => (re || /^sum-/).test(f)).sort().map((f) => f.slice(0, -5));
    const text = (id) => (readJ(path.join(dir, 'tg', 'queue', id + '.json')) || { text: '' }).text.split('\n');
    const take = (id) => fs.unlinkSync(path.join(dir, 'tg', 'queue', id + '.json'));
    const at = async (t) => { NOW = t; return srv.hook.sweep(); };
    const all = async () => { for (let i = 0; i < 12 && (await srv.hook.sweep()).left; i++) NOW += MIN; };
    const trip = (t, end, f, o, x) => histTrip(t, end, Object.assign({ p: 2.4, f, o, rowMs: 400 }, x || {}));
    const open = async (env, over) => { srv = await startRecv(dir, Object.assign({ RECV_TG_SUMMARY: '' }, env), over); };          // '': the default, both
    /** A copy of the week, counted, as it is on Sunday night. */
    const begin = async (env) => { if (srv) await srv.close(); dir = tmpDir(); fs.cpSync(base, dir, { recursive: true }); NOW = mon - 10 * HOUR; await open(env); bridge(true); };
    const WK = 'sum-' + CAR + '-w-20261214', later = () => trip('20261221-0830-sm0009', mon - 20 * MIN, [31, 30], [1181, 1190]);
    // the fifth trip stands for 32 min with the engine on
    const idler = (t, end) => tripSegs(t, 2220, end, { rowMs: 1000, segS: 600, speed: (x) => (x < 1920 ? 0 : 50), vals: Object.assign({}, DRIVE.vals, { rpm: (x) => (x < 1920 ? 800 : 2000), fuel_l: (x) => (x < 2070 ? 38 : 31), odo_km: (x) => (x < 1920 ? 1110 : Math.floor(1110 + 71 * Math.min(1, (x - 1920) / 290))) }) });
    dir = base; NOW = mon - 12 * DAY;
    await open();
    await upload(srv, trip('20261203-1200-sm0001', mon - 18 * DAY, [50, 49], [990, 1000]));
    await upload(srv, trip('20261209-1200-sm0002', mon - 12 * DAY, [49, 41], [1000, 1060]));
    await all();
    NOW = mon - 10 * HOUR;
    await upload(srv, trip('20261215-1200-sm0003', mon - 6 * DAY, [41, 38], [1061, 1110]));
    await upload(srv, idler('20261220-1700-sm0004', mon - 15 * HOUR));
    await all();
    await srv.close(); srv = null;
    // Monday: no trip after the week yet; it comes, the summary goes, once
    await begin();
    await at(mon); await at(mon + HOUR);
    const alone = q().length;
    await upload(srv, later());
    await at(mon + HOUR + MIN);
    ok(alone === 0 && q().join() === WK && JSON.stringify(text(WK)) === JSON.stringify(['📊 Неделя 14.12 – 20.12', '121 км · 2 поездки · 10 мин за рулём', '≈10 л (≈8 л/100 км)', 'Стоял с заведённым мотором 32 мин (76 %), это около 1 л', 'Неделей раньше: 60 км, ≈13 л/100 км', 'https://' + DOMAIN + '/car']),
        '17 the week\'s summary goes once a later trip is counted', JSON.stringify([alone, q(), text(WK)]));
    const f = readJ(path.join(dir, 'tg', 'queue', WK + '.json'));
    ok(f && f.kind === 'sum' && f.silent === false && JSON.stringify(readJ(ixf()).tg_sum) === '{"week":"20261214"}', '17 ... its file, the mark in index.json', JSON.stringify(readJ(ixf()).tg_sum));
    const again = async () => { const ix = readJ(ixf()); delete ix.tg_sum; await srv.close(); fs.writeFileSync(ixf(), JSON.stringify(ix)); await open(); await at(NOW + MIN); };
    const t0 = fs.statSync(path.join(dir, 'tg', 'queue', WK + '.json')).mtimeMs;
    await again();
    ok(readJ(ixf()).tg_sum.week === '20261214' && fs.statSync(path.join(dir, 'tg', 'queue', WK + '.json')).mtimeMs === t0, '17 a crash before the mark: found in the queue');
    take(WK);
    out('sent.json', { v: 1, sent: [{ id: WK, at: NOW, ok: false, code: 'expired' }] });
    await again(); await at(NOW + MIN);
    ok(q().length === 0 && readJ(ixf()).tg_sum.week === '20261214', '17 ... or in sent.json, also as expired: not again');
    out('sent.json', { v: 1, sent: [] });
    await srv.close(); await open(); await at(NOW + MIN); await at(mon + 2 * DAY);
    ok(q().length === 0, '17 ... nor after a restart');
    // the hours; the price
    await begin();
    fs.writeFileSync(path.join(dir, 'reports', CAR, 'prices.json'), JSON.stringify({ v: 1, prices: [{ n: 1, t: mon - 20 * DAY, litres: 30, value: 200, per: 'l', cur: 'RSD', at: mon - 20 * DAY }, { n: 2, t: mon + 36 * HOUR, litres: 30, value: 300, per: 'l', cur: 'RSD', at: mon }] }));
    await upload(srv, later());
    await at(mon - 1); const eight = q().length;
    await at(mon + 12 * HOUR); await at(mon + 23 * HOUR); const night = q().length;
    await at(mon + DAY);
    ok(eight === 0 && night === 0 && q().join() === WK && text(WK)[2] === '≈10 л (≈8 л/100 км), ≈2 000 дин', '17 only from nine to nine; the money by the price at the week\'s end', JSON.stringify([eight, night, text(WK)]));
    // the car stands since Sunday; the bridge off; no chat
    await begin();
    await at(mon + 2 * DAY - 1); const tue = q().length;
    bridge(false); await at(mon + 2 * DAY);
    bridge(true, null); await at(mon + 2 * DAY + MIN); const off = q().length + (readJ(ixf()).tg_sum ? 1 : 0);
    bridge(true); await at(mon + 5 * DAY);
    ok(tue === 0 && off === 0 && q().join() === WK, '17 no later trip: 48 h after nine; the bridge off, no chat: it waits', JSON.stringify([tue, off, q()]));
    await begin();
    await at(mon + 6 * DAY); await at(mon + 6 * DAY + 11 * HOUR);
    ok(q().length === 0, '17 ... not later than six days');
    // one of the week's trips is still coming in
    await begin();
    NOW = mon - MIN;
    const part = trip('20261220-2000-sm0005', mon - 12 * HOUR, [31, 31], [1181, 1186]), tail = part.pop();
    await upload(srv, part.concat(later()));
    await at(mon + HOUR); const wait = q().length;
    await upload(srv, [tail]);
    await at(mon + HOUR + MIN);
    ok(wait === 0 && /^126 км · 3 поездки/.test(text(WK)[1]), '17 a trip of the week still coming in: waited for, and in it', JSON.stringify([wait, text(WK)]));
    // two cars; the month
    await begin();
    await upload(srv, tripSegs('20261216-1200-sm0006', 300, mon - 5 * DAY, Object.assign({ car: CAR2, rowMs: 400 }, DRIVE)), TOK2);
    await all(); await at(mon + 2 * DAY);
    const W2 = 'sum-' + CAR2 + '-w-20261214';
    ok(q().join() === WK + ',' + W2 && text(WK)[0] === '📊 ' + CAR + ' · Неделя 14.12 – 20.12' && text(W2)[0] === '📊 ' + CAR2 + ' · Неделя 14.12 – 20.12' && text(W2).indexOf('Запись идёт с 16.12') > 0, '17 two cars: a summary each, with its name', JSON.stringify([q(), text(W2)]));
    await begin({ RECV_TG_SUMMARY: 'month' });
    await at(mon + 2 * DAY);
    const jan = Date.UTC(2027, 0, 3, 9), MO = 'sum-' + CAR + '-m-202612', noWeek = q().length;
    await at(jan);
    ok(noWeek === 0 && q().join() === MO && text(MO)[0] === '📊 Декабрь 2026' && text(MO)[1] === '191 км · 4 поездки · 20 мин за рулём' && text(MO).indexOf('Запись идёт с 03.12') > 0 && !text(MO).some((l) => /раньше/.test(l)), '17 RECV_TG_SUMMARY=month: the month alone', JSON.stringify([noWeek, q(), text(MO)]));
    await begin({ RECV_TG_SUMMARY: 'off' });
    await at(mon + 2 * DAY); await at(jan);
    ok(q().length === 0, '17 ... off: neither');
    let err = null;
    try { const s3 = await R.start({ env: RC.envFor(tmpDir(), { RECV_TG_SUMMARY: 'daily' }), sink: () => {}, over: { now } }); await s3.close(); } catch (e) { err = e; }
    ok(err && err.code === 'config' && /RECV_TG_SUMMARY must be one of/.test(err.message), '17 ... anything else: the receiver refuses to start', err && err.message);
    // the update from 0.36.0: the reports of calculation 5 are counted again, quietly; then the week with its idling
    await begin();
    await srv.close();
    const names = Object.keys(readJ(ixf()).trips).sort(), repF = (t) => path.join(dir, 'reports', CAR, t + '.json'), was = names.map((t) => readJ(repF(t))), ix5 = readJ(ixf());
    names.forEach((t, i) => {
        const r5 = Object.assign({}, was[i], { basis: Object.assign({}, was[i].basis, { calc: 5 }) }), e5 = ix5.trips[t];
        delete r5.engine_ms; delete r5.idle_ms; delete e5.engine_ms; delete e5.idle_ms;
        e5.basis.calc = 5;
        fs.writeFileSync(repF(t), JSON.stringify(r5));
    });
    fs.writeFileSync(ixf(), JSON.stringify(ix5));
    fs.readdirSync(path.join(dir, 'tg', 'queue')).forEach((x) => fs.unlinkSync(path.join(dir, 'tg', 'queue', x)));
    NOW = mon + 2 * DAY + HOUR;
    await open(null, { reportBatch: 1 });
    const writes = [], wr = srv.hook.rs.writeReport.bind(srv.hook.rs);
    srv.hook.rs.writeReport = (c, t, r) => { writes.push(t); return wr(c, t, r); };
    // a refuel right after the update: told at once, the older rows are all there
    await upload(srv, trip('20261223-0900-sm0010', NOW - 5 * MIN, [55, 54], [1181, 1190]));
    const counting = (await get(srv, '/ui/api/car')).json, page = (await get(srv, '/t/' + CAR + '/' + names[1])).text;
    await srv.hook.sweep();
    const first = [q(/^fuel-/).length, q().length];
    ok(counting.counting === 0 && counting.fuel.tanks.length === 0 && counting.fuel.current.km === 191 && /скоро пересчитается/.test(page), '17 the update from 0.36.0: «Состояние» is whole all the while', JSON.stringify([counting.counting, counting.fuel]));
    for (let i = 0; i < 3; i++) await srv.hook.sweep();
    const half = q().length;             // one trip of the week is counted, the other not yet
    await all(); NOW += MIN; await srv.hook.sweep();
    const strip = (r) => JSON.stringify(Object.assign({}, r, { computed_at: 0 }));
    ok(first.join() === '1,0' && half === 0 && writes.length === 5 && new Set(writes).size === 5 && names.every((t, i) => strip(readJ(repF(t))) === strip(was[i])), '17 ... each report made again once, the same but for the engine\'s time; a refuel told meanwhile', JSON.stringify([first, half, writes]));
    ok(q().join() === WK && text(WK)[3] === 'Стоял с заведённым мотором 32 мин (76 %), это около 1 л' && q(/^trip-/).length === 1, '17 ... then the last week\'s summary, only when all of its trips are counted; no message for an old trip', JSON.stringify([q(), text(WK), q(/^trip-/)]));
    // «Telegram» names both new kinds
    out('sent.json', { v: 1, sent: [{ id: WK, at: NOW, ok: true }, { id: 'price-3', at: NOW, ok: true }] });
    const tg = (await get(srv, '/ui/api/tg')).json, tp = (await get(srv, '/tg')).text;
    ok(tg && tg.sent.map((x) => x.kind).join() === 'price,sum' && /<td>итоги<\/td>/.test(tp) && /<td>цена<\/td>/.test(tp), '17 «Telegram»: «итоги», «цена»', JSON.stringify(tg && tg.sent));
    await srv.close();
}

/** «Состояние» in the old look: every state in words, from a health.json and a state.json as given. */
function checkWheelsCalc() {
    const M = (...i) => Health.marks(i.map((x) => ({ at: T0 + x * DAY, set: T0 + x * DAY + 1 })));
    const said = (rows, marks) => { const f = Health.walk(rows, undefined, marks).facts; return rows.map((r, i) => ((f.get(r.trip) || { warnings: [] }).warnings.map((x) => i + ':' + x.code + (x.wheel ? ':' + x.wheel : ''))).join('+')).filter(Boolean).join(' '); };
    // the winter set at 2.2 after the summer one at 2.4
    let rows = healthRows(rept(8, { p: 2.4 }).concat(rept(6, { p: 2.2 })));
    let v = Health.view(rows, null, M(8), T0 + 14 * DAY).tyres;
    ok(said(rows) === '9:tyres_all' && said(rows, M(8)) === '' && v.wheels.rl.base === 2.2 && v.wheels.rl.level === 0 && v.wheels.rl.since === T0 + 8 * DAY && v.enough && v.series.length === 14 && !v.verdict.length,
        '19 another set 0.2 lower, marked: its own habit, no word, the old trips still in the series', JSON.stringify([said(rows), said(rows, M(8)), v.wheels.rl]));
    v = Health.view(rows.slice(0, 10), null, M(8), T0).tyres;
    ok(!v.enough && v.need === 1 && v.wheels.fl.base === null && v.wheels.fl.now === 2.2, '19 ... two trips on it: one more before it is judged', JSON.stringify(v.wheels.fl));
    // a loss said on the old wheels is no reason to be silent on the new ones
    rows = healthRows(rlOf(rept(5, 2.4).concat(rept(3, 2.2), rept(4, 2.4), rept(3, 2.24))));
    ok(said(rows.slice(0, 8), M(8)) === '6:tyre_loss:rl' && said(rows, M(8)) === '6:tyre_loss:rl 13:tyre_loss:rl' && Health.due(Health.walk(rows, (t) => (t === 't0006' ? { rl: [0.2, 0] } : undefined), M(8))).warnings.length === 1 &&
        !Health.due(Health.walk(rows, (t) => (t === 't0013' ? { rl: [0.16, 0] } : undefined), M(8))).warnings.length, '19 what was said of the old wheels is over, for the reports and for the messages; of these it is not said twice', said(rows, M(8)));
    // a mark after the last trip
    rows = healthRows(rlOf(rept(5, 2.4).concat(rept(3, 2.2))));
    const st = { fuel_l: 30, tyres: { fl: 2.4, fr: 2.4, rl: 2.2, rr: 2.4 } }, b = Health.view(rows, st, [], T0).tyres, a = Health.view(rows, st, M(7.5), T0 + 8 * DAY).tyres;
    ok(b.verdict.length === 1 && b.wheels.rl.raw === 2.2 && b.changed.length === 0 && b.swap === null && !a.verdict.length && a.need === 3 && !a.enough && a.seen && a.series.length === 8 && a.changed.join() === String(T0 + 7.5 * DAY) &&
        ['fl', 'fr', 'rl', 'rr'].every((w) => a.wheels[w].now === null && a.wheels[w].base === null && a.wheels[w].level === 0 && a.wheels[w].need === 3 && a.wheels[w].since === null && a.wheels[w].raw === null),
    '19 changed after the last trip: no verdict and no figure of the old set, 3 trips to go, the series kept', JSON.stringify(a.wheels.rl));
    ok(Health.walk(rows, undefined, M(7.5)).wheels.rl.level === 1, '19 ... and at the end of that trip things stood as they did');
    // which changes the chart gets; the one pressed last
    rows = healthRows(rept(6, { p: 2.4 }));
    const list = Health.marks([{ at: T0 - 9 * DAY, set: 5 }, { at: T0 + 2 * DAY, set: T0 + 40 * DAY }, { at: T0 + 4 * DAY, set: 7 }, { at: T0 + 30 * DAY, set: 8 }]);
    v = Health.view(rows, null, list, T0 + 47 * DAY).tyres;
    ok(v.changed.map((x) => (x - T0) / DAY).join() === '2,4,30' && v.swap.at === T0 + 2 * DAY && v.swap.undo === true && Health.view(rows, null, list, T0 + 47 * DAY + 1).tyres.swap.undo === false && Health.view(rows, null, list.slice(0, 1), T0).tyres.changed.length === 1,
        '19 the changes within the series and the last one; «Отменить» for the one pressed last, 7 days', JSON.stringify([v.changed, v.swap]));
    // the marks themselves
    const sorts = rows.map((r) => r.sort);
    let m = Health.mark([], T0 + 9 * DAY, 100, sorts);
    m = Health.mark(m, T0 + 10 * DAY, 200, sorts);
    const two = Health.mark(m, T0 + 5 * DAY, 300, sorts);
    ok(m.length === 1 && m[0].set === 200 && two.length === 2 && two[0].set === 300 && Health.lastSet(two).set === 300 && Health.mark(two, T0 + 4.5 * DAY, 400, sorts).length === 2, '19 two presses with no trip in between: one mark, the later; with one in between: two', JSON.stringify([m, two]));
    const odd = Health.marks([null, 5, { at: 'x', set: 1 }, { at: 3, set: NaN }, { at: 2, set: 2 }, { at: 1, set: 1 }].concat(Array.from({ length: 205 }, (x, i) => ({ at: 100 + i, set: 1 }))));
    ok(odd.length === 207 && odd[206].at === 304 && odd[0].at === 1 && Health.marks('x').length === 0 && Health.marks(undefined).length === 0 && Health.marks([{ at: 2, set: 2 }, null, { at: 1, set: 1, x: 1 }]).map((x) => JSON.stringify(x)).join() === '{"at":1,"set":1},{"at":2,"set":2}', '19 wheels.json: the usable marks only, by place, each of them: he made them all', JSON.stringify(odd[0]));
    // a set without sensors
    rows = healthRows(rept(5, { p: 2.4 }).concat(rept(3, { p: {}, n: 0 })));
    ok(Health.view(rows, null, [], T0).tyres.seen === true && Health.view(rows, null, M(5), T0).tyres.seen === false && Health.view(rows.slice(0, 7), null, M(5), T0).tyres.seen === true, '19 three trips on wheels that send no pressure: said so, no more trips promised');
    ok(Health.since(rows, M(2, 5), T0 + 4 * DAY).length === 6 && Health.since(rows, M(2, 5), T0 + 5 * DAY).length === 3 && Health.since(rows, [], T0).length === 8, '19 the partner rule\'s trips: from the last change before the trip on');
}

/** «Сменил колёса» through the receiver: a trip a day. */
async function checkWheels() {
    const setup = async () => {
        const dir = tmpDir(), cd = path.join(dir, 'reports', CAR);
        NOW = T0;
        const srv = await startRecv(dir);
        fs.writeFileSync(path.join(dir, 'tg', 'out', 'status.json'), JSON.stringify({ on: true, bot: 'catrec_test_bot', at: NOW }));
        fs.writeFileSync(path.join(dir, 'tg', 'out', 'chat.json'), JSON.stringify({ chat_id: CHAT, bound_at: T0 - 9 * DAY, bind_n: 1 }));
        const name = (i) => new Date(T0 + i * DAY).toISOString().slice(0, 10).replace(/-/g, '') + '-1700-hw' + String(i).padStart(4, '0');
        const rep = (i) => readJ(path.join(cd, name(i) + '.json'));
        const go = async (i, p) => {
            NOW = T0 + i * DAY;
            await upload(srv, histTrip(name(i), NOW - 5 * 60000, { p, f: [40, 39], o: [1000 + i * 10, 1010 + i * 10], rowMs: 400 }));
            await srv.hook.sweep();
        };
        return {
            dir, srv, name, rep, go,
            press: async (f) => { const r = await formPost(srv, '/car/wheels', Object.assign({ car: CAR, before: '' }, f)); return r.status + ' ' + r.headers.location; },
            undo: async (set) => { const r = await formPost(srv, '/car/wheels-undo', Object.assign({ car: CAR }, set === undefined ? {} : { set: String(set) })); return r.status + ' ' + r.headers.location; },
            warns: (n) => Array.from({ length: n }, (x, i) => ((rep(i) || { warnings: [] }).warnings || []).map((w) => i + ':' + w.code + (w.wheel ? ':' + w.wheel : '')).join('+')).filter(Boolean).join(' '),
            all: (n) => JSON.stringify(Array.from({ length: n }, (x, i) => rep(i))),
            wheels: () => readJ(path.join(cd, 'wheels.json')),
            index: () => readJ(path.join(cd, 'index.json')).trips,
            queue: () => fs.readdirSync(path.join(dir, 'tg', 'queue')).filter((f) => !/^auth-/.test(f)).sort().map((f) => f + fs.readFileSync(path.join(dir, 'tg', 'queue', f), 'utf8')).join(),
            data: async (q) => (await get(srv, '/ui/api/car' + (q || ''))).json
        };
    };
    const OKW = '303 /car?car=' + CAR + '&m=wheels', OKU = '303 /car?car=' + CAR + '&m=undo';
    let x = await setup();
    for (let i = 0; i < 9; i++) await x.go(i, i < 6 ? 2.4 : 2.2);
    const was = x.all(9), q0 = x.queue(), ix0 = JSON.stringify(x.index()), m7 = readJ(path.join(x.dir, 'tg', 'queue', 'trip-' + CAR + '-' + x.name(7) + '.json'));
    ok(x.warns(9) === '7:tyres_all' && /Шины ниже/.test(m7.text), '19 (another set 0.2 lower, not marked: «шины ниже» on its second trip)', x.warns(9));
    let r = await get(x.srv, '/car');
    const opts = r.text.match(/<option value="[^"]*">[^<]*<\/option>/g) || [];
    ok(/<form method="post" action="\/car\/wheels"><input type="hidden" name="_csrf" value="[A-Za-z0-9_-]{43}"><input type="hidden" name="car" value="car-rep001">/.test(r.text) && opts.length === 10 && opts[0] === '<option value="">Сейчас, после последней поездки</option>' &&
        opts[1] === '<option value="' + x.name(8) + '">Перед поездкой 24.12 18:20</option>' && !/wheels-undo/.test(r.text) && r.text.indexOf('<script') < 0, '19 /car, the old look: the form with «сейчас» and the last trips, no «Отменить» yet', JSON.stringify(opts.slice(0, 3)));
    const before = await x.data();
    ok(before.tyres.changed.length === 0 && before.tyres.swap === null && before.message === null && before.tyres.before.length === 9 && before.tyres.before[0].trip === x.name(8) && before.tyres.before[0].t === x.rep(8).start, '19 /ui/api/car: no change yet, the trips it can be put before, newest first', JSON.stringify(before.tyres.before.slice(0, 2)));
    // refused: nothing written
    const bad = [await x.press({ before: '20261216-1700-nothere' }), await x.press({ before: '../index' }), await x.press({ car: 'car-none' }), await x.press({ car: '../x' }), await x.undo()];
    r = await formPost(x.srv, '/car/wheels', { car: CAR, before: '' }, { origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' });
    const r2 = await RC.request(x.srv, { method: 'POST', path: '/car/wheels', body: 'car=' + CAR, headers: { authorization: RC.SESSION, 'x-csrf-token': null, 'content-type': 'application/x-www-form-urlencoded', origin: 'http://127.0.0.1:' + x.srv.port, 'sec-fetch-site': 'same-origin' } });
    ok(bad.join('|') === ['car=' + CAR + '&m=notrip', 'car=' + CAR + '&m=notrip', 'm=nocar', 'm=nocar', 'car=' + CAR + '&m=nomark'].map((s) => '303 /car?' + s).join('|') && r.status === 403 && /<a href="\/car">Назад<\/a>/.test(r.text) && r2.status === 403 && x.wheels() === null,
        '19 a trip or a car that is not there, nothing to take back, another site, no token: refused, no file', bad.join('|') + [r.status, r2.status]);
    ok((await x.data('?m=notrip')).message === P.CAR_MSG.notrip && (await x.data('?m=__proto__')).message === null && (await get(x.srv, '/car?m=notrip')).text.indexOf('<p class="box">' + P.CAR_MSG.notrip) > 0, '19 ... with its message on both pages, an unknown code with none');
    // the list is full: none goes for a new one
    const full = path.join(x.dir, 'reports', CAR, 'wheels.json'), marks = Array.from({ length: Health.TH.marks }, (_, i) => ({ at: T0 - (900 - i) * DAY, set: T0 - (900 - i) * DAY }));
    fs.writeFileSync(full, JSON.stringify({ v: 1, marks }));
    const no = await x.press();
    ok(no === '303 /car?car=' + CAR + '&m=wheelsfull' && JSON.stringify(x.wheels().marks) === JSON.stringify(marks) && /Не отмечено/.test((await x.data('?m=wheelsfull')).message), '19 200 changes there: one more is refused in words, none of them goes', no);
    fs.unlinkSync(full);
    // before the first trip on the new set
    NOW += HOUR;
    let a = await x.press({ before: x.name(6) });
    let d = await x.data('?car=' + CAR + '&m=wheels');
    ok(a === OKW && x.warns(9) === '' && JSON.stringify(x.wheels()) === JSON.stringify({ v: 1, marks: [{ at: x.rep(6).start, set: NOW }] }) && x.index()[x.name(7)].warn_n === 0 && !x.index()[x.name(7)].health, '19 changed before a trip two days ago: «шины ниже» goes from that trip\'s report', a + ' ' + x.warns(9) + JSON.stringify(x.wheels()));
    ok(x.queue() === q0 && JSON.stringify(x.rep(7).queued) === JSON.stringify(JSON.parse(was)[7].queued), '19 ... and no message is made or changed');
    ok(d.message === P.CAR_MSG.wheels && d.tyres.verdict === null && d.tyres.enough && d.tyres.wheels.rl.base === 2.2 && d.tyres.series.length === 9 && d.tyres.changed.join() === String(x.rep(6).start) && JSON.stringify(d.tyres.swap) === JSON.stringify({ at: x.rep(6).start, set: NOW, undo: true }),
        '19 ... /ui/api/car: judged by its own three trips, the change, «Отменить»', JSON.stringify([d.message, d.tyres.wheels.rl, d.tyres.changed, d.tyres.swap]));
    r = await get(x.srv, '/car');
    ok(r.text.indexOf('Колёса сменены 22.12. <form method="post" action="/car/wheels-undo">') > 0 && r.text.indexOf('name="set" value="' + NOW + '"><button>Отменить</button>') > 0, '19 ... the old look: the note with «Отменить»', r.text.slice(r.text.indexOf('<h2>Шины'), r.text.indexOf('<h2>Шины') + 500));
    // the same press again; taken back, once
    const set1 = NOW;
    NOW += 60000;
    a = await x.press({ before: x.name(6) });
    ok(a === OKW && x.wheels().marks.length === 1 && x.wheels().marks[0].set === NOW, '19 pressed twice: one mark', JSON.stringify(x.wheels()));
    const u = [await x.undo(set1), await x.undo(NOW), await x.undo(NOW)];
    ok(u[0] === '303 /car?car=' + CAR + '&m=nomark' && u[1] === OKU && u[2] === u[0] && x.wheels().marks.length === 0 && x.all(9) === was && JSON.stringify(x.index()) === ix0 && x.queue() === q0, '19 taken back (an old page\'s button does nothing): every report and the index as they were, no message', u.join('|') + ' ' + x.warns(9));
    // now, after the last trip; a mark whose corrections were cut short
    a = await x.press({});
    d = await x.data();
    ok(a === OKW && x.wheels().marks[0].at === NOW && d.tyres.need === 3 && d.tyres.verdict === null && d.tyres.wheels.rl.now === null && d.tyres.series.length === 9 && x.all(9) === was, '19 «сейчас»: the reports stay, «Состояние» waits for 3 trips', JSON.stringify([a, d.tyres.need]));
    r = await get(x.srv, '/car');
    ok(/Колёса сменены 24\.12: считаю заново\. <form/.test(r.text) && /Нужно ещё 3 поездки/.test(r.text) && (r.text.match(/<td>рано судить<\/td>/g) || []).length === 4, '19 ... the old look says so', r.text.slice(r.text.indexOf('<h2>Шины'), r.text.indexOf('<h2>Шины') + 700));
    for (let i = 9; i < 13; i++) await x.go(i, 2.0);
    const q1 = fs.readdirSync(path.join(x.dir, 'tg', 'queue')).filter((f) => /^trip-/.test(f)).map((f) => readJ(path.join(x.dir, 'tg', 'queue', f)).text).filter((t) => /⚠/.test(t));
    ok(x.warns(13) === '7:tyres_all' && q1.length === 1, '19 ... the next trips 0.2 lower again: no word in a report or a message', x.warns(13));
    fs.writeFileSync(path.join(x.dir, 'reports', CAR, 'wheels.json'), JSON.stringify({ v: 1, marks: [{ at: x.rep(6).start, set: NOW }, { at: x.rep(9).start, set: NOW }], todo: x.rep(6).start }));
    await x.srv.hook.sweep();
    ok(x.warns(13) === '' && !('todo' in x.wheels()) && x.wheels().marks.length === 2, '19 a press cut short by a crash: the next sweep corrects the reports', x.warns(13) + JSON.stringify(x.wheels()));
    NOW += 8 * DAY;
    d = await x.data();
    ok(d.tyres.swap.undo === false && !/wheels-undo/.test((await get(x.srv, '/car')).text) && d.tyres.changed.length === 2, '19 a week later: no «Отменить», the change stays on the chart');
    // one queue: a press while a trip is computed waits for it
    const rs = x.srv.hook.rs, log = [], put = (n, name) => { const f = rs[n].bind(rs); rs[n] = async (...z) => { log.push(name); await sleep(30); return f(...z); }; };
    put('saveHealth', 'c'); put('writeReport', 'c'); put('saveRecords', 'C'); put('saveWheels', 'w');
    NOW += 60000;
    await upload(x.srv, histTrip(x.name(21), NOW - 60000, { p: 2.0, f: [40, 39], o: [1300, 1310], rowMs: 400 }));
    const sw = x.srv.hook.sweep();
    await until(() => log.length > 0, 3000);
    a = await x.press({});
    await sw;
    ok(a === OKW && /^c+Cw+$/.test(log.join('')) && x.wheels().marks.length === 3, '19 a press while a trip is computed: after it, not in between', log.join(''));
    await x.srv.close();
    // the partner rule: the rear left 0.4 under the right from the first trip on
    x = await setup();
    const low = { fl: 2.4, fr: 2.4, rl: 2.0, rr: 2.4 };
    for (let i = 0; i < 4; i++) await x.go(i, low);
    const was2 = x.all(4);
    ok(x.warns(4) === '2:tyre_slow:rl 3:tyre_slow:rl', '19 (the partner rule from the third trip on)', x.warns(4));
    await x.press({ before: x.name(1) });
    const w1 = x.warns(4);
    await x.undo();
    ok(w1 === '3:tyre_slow:rl' && x.all(4) === was2, '19 the partner rule compares the trips on the same wheels only; taken back: its words are there again', w1 + ' | ' + x.warns(4));
    NOW += 60000;
    await x.press({});
    for (let i = 4; i < 7; i++) await x.go(i, low);
    ok(x.warns(7) === '2:tyre_slow:rl 3:tyre_slow:rl 6:tyre_slow:rl', '19 ... changed now: again from the third trip on', x.warns(7));
    await x.srv.close();
    // a trip on the old set that comes after the message of one on the new set
    x = await setup();
    for (let i = 0; i < 5; i++) await x.go(i, 2.4);
    await x.go(6, 2.4);
    await x.press({ before: x.name(6) });
    (await x.srv.hook.rs.index(CAR)).trips[x.name(6)].tg_tyres = { rl: [0.6, 0] };
    await x.srv.hook.sweep();
    NOW += 60000;
    const late = '20261222-1500-hw0099';
    await upload(x.srv, histTrip(late, T0 + 6 * DAY - 2 * HOUR, { p: { fl: 2.4, fr: 2.4, rl: 2.0, rr: 2.4 }, f: [40, 39], o: [1052, 1058], rowMs: 400 }));
    await x.srv.hook.sweep();
    const lm = readJ(path.join(x.dir, 'tg', 'queue', 'trip-' + CAR + '-' + late + '.json'));
    ok(lm && /ЗЛ потеряла ≈0,4 бара/.test(lm.text), '19 a late trip on the old set: what a message said of the new one does not silence it', lm && lm.text);
    await x.srv.close();
    // «сейчас» was pressed before the first trips on the new set were here: «перед поездкой» moves that mark
    x = await setup();
    for (let i = 0; i < 6; i++) await x.go(i, 2.4);
    const late2 = async (i, p, end) => { await upload(x.srv, histTrip(x.name(i), end, { p, f: [40, 39], o: [1000 + i * 10, 1010 + i * 10], rowMs: 400 })); await x.srv.hook.sweep(); };
    const LATER = 'Если поездки на новых колёсах ещё не загрузились, отметку можно поправить позже: выберите «Перед поездкой», когда они появятся.';
    ok((await get(x.srv, '/car')).text.indexOf(LATER) > 0 && fs.readFileSync(path.join(ROOT, 'server', 'web', 'src', 'pages', 'car.tsx'), 'utf8').indexOf(LATER) > 0, '19 both pages: a trip that is not here yet can be put right later');
    NOW = T0 + 6 * DAY + 3 * HOUR;
    await x.press({});
    const now0 = x.wheels().marks[0];
    NOW += HOUR;
    await late2(6, 2.05, T0 + 6 * DAY);
    await late2(7, 2.05, T0 + 6 * DAY + 2 * HOUR);
    ok(now0.at === now0.set && /tyres_all/.test(x.warns(8)), '19 (the new set\'s trips came after the press: taken for the old one)', x.warns(8));
    NOW += 60000;
    a = await x.press({ before: x.name(6) });
    ok(a === OKW && JSON.stringify(x.wheels()) === JSON.stringify({ v: 1, marks: [{ at: x.rep(6).start, set: NOW }] }) && x.warns(8) === '', '19 ... put before the first of them: the mark moves there, no second one, their «шины ниже» goes', JSON.stringify(x.wheels()) + x.warns(8));
    NOW = T0 + 7 * DAY;
    await late2(8, 2.05, NOW - 5 * 60000);
    d = await x.data();
    ok(d.tyres.need === 0 && d.tyres.enough && d.tyres.changed.join() === String(x.rep(6).start) && d.tyres.wheels.rl.base === 2.05, '19 ... three trips on them: judged, one change on the chart', JSON.stringify([d.tyres.need, d.tyres.changed]));
    // not one behind this place, and not one that can no longer be taken back
    NOW += 60000;
    await x.press({ before: x.name(8) });
    const m2 = x.wheels().marks.map((m) => m.at).join();
    NOW += 7 * DAY + 1;
    await x.press({ before: x.name(3) });
    ok(m2 === [x.rep(6).start, x.rep(8).start].join() && x.wheels().marks.map((m) => m.at).join() === [x.rep(3).start, x.rep(6).start, x.rep(8).start].join(), '19 ... a mark before the chosen place, or one over a week old, stays: another change', JSON.stringify(x.wheels()));
    await x.srv.close();
}

async function checkHistoryPage() {
    const dir = tmpDir(), cd = path.join(dir, 'reports', CAR);
    NOW = T0;
    const srv = await startRecv(dir);
    fs.mkdirSync(cd, { recursive: true });
    const show = async (rows, state) => {
        fs.writeFileSync(path.join(cd, 'health.json'), JSON.stringify({ v: 1, trips: rows }));
        fs.writeFileSync(path.join(cd, 'state.json'), JSON.stringify(Object.assign({ v: 1 }, state || {})));
        const t = (await get(srv, '/car')).text;
        return t.slice(t.indexOf('<main>'));
    };
    const row = (t, name) => { const m = new RegExp('<tr><td>' + name + '</td>(.*?)</tr>').exec(t); return m ? m[1].replace(/<\/td><td>/g, '|').replace(/<[^>]+>/g, '') : null; };
    let t = await show(four(rept(6, [2.4, 2.4, 2.4, 2.4]).concat([[2.29, 2.51, 2.24, 2.443], [2.29, 2.51, 2.24, 2.443], [2.29, 2.51, 2.3, 2.443], [2.29, 2.51, 2.33, 2.443], [2.29, 2.51, 2.33, 2.443]])), { tyres: { fl: 2.3, fr: 2.5, rl: 2.4, rr: 2.4 } });
    ok(row(t, 'Состояние') === 'чуть ниже|чуть выше|проседала|держит' && row(t, 'На приборе') === '2,3|2,5|2,4|2,4', '15 /car, the old look: «чуть ниже», «чуть выше», «проседала», «держит»; what the gauge says', JSON.stringify([row(t, 'Состояние'), row(t, 'На приборе')]));
    ok((t.match(/<br><span class="muted">удалена<\/span>/g) || []).length === 11 && !/href="\/t\//.test(t), '15 ... trips that are gone: no link, a short mark (the wheels stay on a phone\'s screen)', t.slice(0, 200));
    const j = (await get(srv, '/ui/api/car')).json;
    ok(j.tyres.series.length === 11 && j.tyres.series.every((x) => x.tripThere === false), '15 ... in the JSON: tripThere false', JSON.stringify(j.tyres.series[0]));
    t = await show(four(rept(3, [2.4, 2.4, 2.436, 2.4]).concat(rept(5, [2.4, 2.4, 2.444, 2.4]))));
    ok(row(t, 'Сейчас') === '2,40|2,40|2,44|2,40' && row(t, 'Обычно') === '2,40|2,40|2,44|2,40' && row(t, 'Разница') === '0,00|0,00|0,00|0,00', '15 ... the difference is the one of the two figures shown', JSON.stringify([row(t, 'Сейчас'), row(t, 'Обычно'), row(t, 'Разница')]));
    t = await show(healthRows([{ p: 2.4, f: [50, 48], o: [1000, 1030] }, { p: 2.4, f: [48, 47], o: [1030, 1060] }]));
    ok(t.indexOf('Нужна ещё 1 поездка, чтобы судить о давлении.') > 0 && t.indexOf('Расход посчитаю, когда уйдёт 6 л (пока 60 км)') > 0, '15 ... two trips: «Нужна ещё 1 поездка»; 60 km on 3 l: «когда уйдёт 6 л»', t.slice(0, 600));
    t = await show(healthRows(rept(4, { p: 2.4, f: [50, 48] })));
    ok(t.indexOf('пробег неизвестен') > 0 && t.indexOf('Расход посчитаю') < 0, '15 ... no odometer: «пробег неизвестен»', t.slice(-300));
    t = await show(healthRows(rept(5, { p: {}, n: 0 })));
    ok(t.indexOf(X.NO_TYRES) > 0 && t.indexOf(X.NO_FUEL) > 0 && !/Нужн|посчитаю/.test(t), '15 ... a car that sends neither: said so, nothing promised', t.slice(0, 600));
    t = await show(healthRows([{ p: 2.4, f: [50, 40], o: [1000, 1080] }, { p: 2.4, f: [41, 30], o: [1140, 1220] }]));
    ok(t.indexOf(X.GAP) > 0, '15 ... a refuel that went by unrecorded: no number for this tank, and why', t.slice(-400));
    const css = /<style>([\s\S]*?)<\/style>/.exec((await get(srv, '/car')).text)[1];
    ok(/header a\{[^}]*display:inline-block/.test(css), '15 ... the header\'s links wrap on a phone');
    await srv.close();
}

/* ======================= 18. the owner's price for a refuel (receiver 0.37.0) ======================= */

/** The words of a price and its money (lib/fuel_price.js). */
function checkPriceWords() {
    const p = (s) => { const x = Price.parse(s); return x && [x.values.join('/'), x.per, x.cur].join(); };
    const words = [['9500', '9500,,'], ['9 500 дин', '9500,,RSD'], ['9.500,00 RSD', '9500,,RSD'], ['€62.40', '62.4,,EUR'], ['1.629 €/л', '1629/1.629,l,EUR'], ['198/л', '198,l,'], ['198 за литр', '198,l,'], ['198,5 дин/l.', '198.5,l,RSD'],
        ['12345678', null], ['1234 5678', null], ['381 641 234 567', null], ['100.000.000', null], ['9500 дин в баке', null], ['25 л', null], ['/9500', null], ['0', null], ['-5', null], ['привет', null], ['', null], ['9'.repeat(41), null]];
    const bad = words.filter((w) => p(w[0]) !== (w[1] === null ? null : w[1].split(',').map((x) => x).join()));
    ok(!bad.length && Price.parse(undefined) === null, '18 what is a price, and what is not', bad.map((w) => w[0] + ' -> ' + p(w[0])).join(' | '));
    const j = (s, o) => { const x = Price.judge(Price.parse(s), o); return x && [x.value, x.per, x.cur].join(); };
    ok(j('9500', { litres: 25, cur: 'RSD' }) === '9500,sum,RSD' && j('198', { litres: 25, cur: 'RSD' }) === '198,l,RSD' && j('1.629', { litres: 25, cur: 'EUR' }) === '1.629,l,EUR' && j('9.500', { litres: 25, cur: 'RSD' }) === '9500,sum,RSD' &&
        j('950', { litres: 25, cur: 'RSD' }) === null && j('9500/л', { litres: 25, cur: 'RSD' }) === null && j('62 €', { litres: 30, cur: 'RSD' }) === '62,sum,EUR' && j('15000', { litres: 25, cur: 'RSD' }) === null && j('15000', { litres: 25, more: true, cur: 'RSD' }) === '15000,sum,RSD',
    '18 ... the sum or a litre\'s price, by the litres');
    const off = [];
    Price.CURRENCIES.forEach((cur) => { for (let l = 5; l <= 70; l++) { const e = Price.example(cur, l), a = Price.judge(Price.parse(e.sum), { litres: l, cur }), b = Price.judge(Price.parse(e.litre), { litres: l, cur }); if (!a || a.per !== 'sum' || !b || b.per !== 'l') off.push(cur + l); } });
    ok(!off.length && JSON.stringify(Price.example('RSD', 48)) === '{"sum":"9500","litre":"198/л"}', '18 ... the examples given are prices themselves, in every currency', off.slice(0, 5).join());
    const at = [{ value: 9500, per: 'sum', cur: 'RSD', litres: 25, more: false, t: 10 * DAY }, { value: 200, per: 'l', cur: 'RSD', t: 20 * DAY }, { value: 9000, per: 'sum', cur: 'RSD', litres: 25, more: true, t: 30 * DAY }];
    ok(Price.at(at, 9.5 * DAY).perL === 380 && Price.at(at, 8 * DAY) === null && Price.at(at, 40 * DAY).perL === 200 && Price.money(9500, 'RSD') === '9 500 дин' && Price.about(14440, 'RSD') === '≈14 400 дин' && Price.each(1.234, 'EUR') === '≈1,23 €' && [198, 198.5, 1.629, 1.6, 2].map((v) => Price.litre(v, 'EUR')).join() === '198 €/л,198,50 €/л,1,629 €/л,1,60 €/л,2 €/л',
        '18 ... the price in force at a time; the money in words');
    // 10 l at 1200 km, 31 l at 1205, told at 1207: the short trip in between was not here yet
    const near = [{ odo: 1200, lo: 1200, t: 1 }, { odo: 1205, lo: 1205, t: 2 }], one = { n: 7, odo: 1207, lo: 1207, t: 3 }, two = { n: 8, odo: 1200, lo: 1200, t: 1 }, by = (list) => { const m = Pay.match(list, near); return near.map((x) => (m.get(x) || {}).n || 0).join(); };
    ok(by([one]) === '0,7' && by([one, two]) === '8,7' && by([two]) === '8,0' && by([two, Object.assign({}, two, { n: 9 })]) === '9,8' && by([{ n: 1, odo: null, t: 2 }]) !== '0,0', '18 two refuels within 10 km: a price stands by the nearest one', [by([one]), by([one, two]), by([two])].join(' | '));
    const c = (t, l) => { const x = Pay.tankCost(t, l); return x && [Math.round(x.sum), x.km === null ? null : Math.round(x.km)].join(); };
    ok(c({ km: 240, litres: 38 }, 380) === '14440,60' && c({ km: 49, litres: 8 }, 380) === '3040,' && c({ km: null, litres: 8 }, 380) === '3040,' && c({ km: 200, litres: 10, more: true, l100: 10 }, 200) === '2000,20' && c({ km: 200, litres: 10, more: true, l100: null }, 200) === '2000,' &&
        c({ km: 240, litres: 38, gap: true }, 380) === null && c({ km: 240, litres: 0 }, 380) === null && c(null, 380) === null && c({ km: 240, litres: 38 }, null) === null, '18 a tank\'s cost and a kilometre\'s: from 50 km on, not over a gap');
    const good = { n: 5, at: 1, values: [9500], per: null, cur: null, re: 'fuel-car-1' };
    const junk = [null, 7, {}, { n: 1.5 }, { n: -1 }, { n: 1e16 }, { at: 'x' }, { values: [] }, { values: ['9500'] }, { values: [1, 2, 3] }, { values: [-1] }, { values: [Infinity] }, { per: 'x' }, { per: undefined }, { cur: 'XXX' }, { cur: 'constructor' }, { cur: undefined }, { re: 'fuel-../x' }, { re: 5 }, { re: 'trip-a-1' }];
    ok(Pay.answersOf({ prices: [Object.assign({}, good, { n: 9 }), good, Object.assign({}, good, { values: [1] })] }).map((a) => a.n + ':' + a.values).join() === '5:9500,9:9500' && [null, {}, { prices: 5 }, []].every((f) => !Pay.answersOf(f).length) &&
        junk.every((x) => !Pay.answersOf({ prices: [x && typeof x === 'object' && Object.keys(x).length ? Object.assign({}, good, x) : x] }).length), '18 the bridge\'s file: only whole, plausible answers, each n once, by n',
    JSON.stringify(junk.filter((x) => Pay.answersOf({ prices: [x && typeof x === 'object' && Object.keys(x).length ? Object.assign({}, good, x) : x] }).length)));
}

/** The answers through the receiver: the refuel found, the record, the message, once. */
async function checkPrices() {
    let dir, srv, answers;
    const D = (t) => '202612' + t, Z = D('16-0800-pr0001'), A = D('16-0900-pr0002'), B = D('16-1000-pr0003'), C1 = D('16-1100-pr0004');
    const file = (...a) => path.join(dir, ...a);
    const out = (f, o) => { fs.writeFileSync(file('tg', 'out', f + '.new'), JSON.stringify(o)); fs.renameSync(file('tg', 'out', f + '.new'), file('tg', 'out', f)); };       // as the bridge writes: a new file each time
    const begin = async (env) => {
        if (srv) await srv.close();
        dir = tmpDir(); NOW = T0; answers = [];
        srv = await startRecv(dir, env);
        out('status.json', { on: true, at: NOW });
        out('chat.json', { chat_id: CHAT, bound_at: T0 - 9 * DAY, bind_n: 1 });
    };
    const again = async () => { await srv.close(); srv = await startRecv(dir); };
    const trip = (t, end, f, o, car) => tripSegs(t, 300, end, {
        car: car || CAR, rowMs: 400, speed: (s) => (s < 5 ? s * 10 : 50),
        vals: Object.assign({}, DRIVE.vals, { fuel_l: (s) => (s < 150 ? f[0] : f[1]), odo_km: (s) => Math.round(o[0] + (o[1] - o[0]) * Math.min(1, s / 290)) })
    });
    const sweep = async (ms) => { NOW += ms === undefined ? 60000 : ms; await srv.hook.sweep(); };
    const queue = (re) => fs.readdirSync(file('tg', 'queue')).filter((f) => re.test(f)).sort();
    const fuelId = (t, car) => 'fuel-' + (car || CAR) + '-' + t + '-1';
    /** The owner answers: into the bridge's file, then a look. -> n */
    const say = async (s, re, o) => {
        const p = Price.parse(s), n = Math.max(answers.length ? answers[answers.length - 1].n + 1 : 0, NOW);
        answers.push(Object.assign({ n, at: NOW, values: p.values, per: p.per, cur: p.cur, re: re || null }, o || {}));
        out('prices.json', { v: 1, prices: answers });
        await srv.hook.priceLook();
        return n;
    };
    const told = (n) => (readJ(file('tg', 'queue', 'price-' + n + '.json')) || {}).text;
    const recs = (car) => (readJ(file('reports', car || CAR, 'prices.json')) || { prices: [] }).prices;
    const seen = () => (readJ(file('reports', 'prices_seen.json')) || {}).n;
    /** 28 l at 1000 km (A), 240 km on them, 25 l at 1240 (B). */
    const two = async () => {
        await upload(srv, trip(Z, T0 - 5 * HOUR, [30, 20], [900, 1000]));
        await upload(srv, trip(A, T0 - 3 * HOUR, [48, 10], [1000, 1240]));
        await upload(srv, trip(B, T0 - HOUR, [35, 34], [1240, 1250]));
        await sweep();
    };
    await begin();
    await two();
    const f = (t) => (readJ(file('tg', 'queue', fuelId(t) + '.json')) || { text: '' }).text.split('\n');
    ok(f(B).join('|') === '⛽ Заправка 16.12 17:25: ≈25 л|На прошлом баке: 240 км, ≈38 л (≈16 л/100 км)|Ответьте ценой, например 5000: посчитаю, во сколько вышел километр|https://' + DOMAIN + '/car', '18 the refuel\'s message says how to answer it, before the link', f(B).join('|'));
    const n1 = await say('9500', fuelId(B));
    ok(told(n1) === 'Записал: 9 500 дин за ≈25 л, ≈380 дин/л\nПрошлый бак: 240 км, ≈38 л, ≈14 400 дин\nКилометр: ≈60 дин', '18 the answer: what a litre, the last tank and a kilometre cost', told(n1));
    const r1 = recs()[0] || {};
    ok(recs().length === 1 && JSON.stringify(r1) === JSON.stringify({ n: n1, id: fuelId(B), odo: 1240, lo: 1240, t: r1.t, litres: 25, more: false, value: 9500, per: 'sum', cur: 'RSD', at: NOW }) && Math.abs(r1.t - (T0 - HOUR - 300000)) < 60000 && seen() === n1, '18 ... the record in prices.json, the answer noted as done', JSON.stringify([recs(), seen()]));
    fs.unlinkSync(file('tg', 'queue', 'price-' + n1 + '.json'));       // the bridge took it, and has it in sent.json or (its file lost) not
    await srv.hook.priceLook(); await sweep(); await again(); await sweep();
    out('prices.json', { v: 1, prices: answers });
    await srv.hook.priceLook();
    ok(!queue(/^price-/).length && recs().length === 1, '18 ... once: not at the next look, a sweep, a restart, nor when the bridge writes the same file again', queue(/^price-/).join());
    // «Состояние»: the tank that ended there, and the last price
    let car = (await get(srv, '/ui/api/car')).json.fuel, old = (await get(srv, '/car')).text;
    ok(car.tanks.length === 2 && JSON.stringify(car.tanks[0].cost) === JSON.stringify({ sum: 14440, km: 14440 / 240, cur: 'RSD', text: '≈14 400 дин · ≈60 дин/км' }) && car.tanks[1].cost === null && !car.tanks.some((t) => 'end' in t) && car.price.perL === 380 && car.price.cur === 'RSD' && car.price.at === r1.t &&
        /<th>Цена<\/th>/.test(old) && old.indexOf('<td>≈14 400 дин · ≈60 дин/км</td>') > 0, '18 «Состояние»: the tank\'s cost and a kilometre\'s, both looks', JSON.stringify(car));
    // a second answer about the same refuel, to the first one's message; one about the refuel before
    NOW += 60000;
    const n2 = await say('198/л', 'price-' + n1);
    ok(told(n2) === 'Записал: 198 дин/л, за ≈25 л вышло ≈4 950 дин\nПрошлый бак: 240 км, ≈38 л, ≈7 520 дин\nКилометр: ≈31 дин' && recs().length === 1 && recs()[0].n === n2 && recs()[0].per === 'l' && recs()[0].id === fuelId(B), '18 an answer to the answer: the same refuel, its price replaced', JSON.stringify([told(n2), recs()]));
    const n3 = await say('5 600 дин', fuelId(A));
    ok(told(n3) === 'Записал: 5 600 дин за ≈28 л, ≈200 дин/л\nС начала записи: 100 км, ≈10 л, ≈2 000 дин\nКилометр: ≈20 дин' && recs().map((p) => p.n).join() === n3 + ',' + n2, '18 ... the refuel before it has its own, by the refuels\' time', JSON.stringify([told(n3), recs()]));
    // no price of 25 l: said so, the record stays; the next try in reply to that message, though its answer has no record
    const n4 = await say('950', fuelId(A)), n5 = await say('5.700', 'price-' + n4), n6 = await say('950 €', fuelId(A));
    ok(told(n4) === 'Не похоже на цену за ≈28 л. Напишите сумму, например 5500, или цену литра: 198/л' && recs().length === 2 && recs()[0].n === n5 && recs()[0].value === 5700 && recs()[0].id === fuelId(A) && /например 49, или цену литра: 1,76\/л$/.test(told(n6)), '18 not a price of so many litres: said with an example in that currency; the next try finds its refuel', JSON.stringify([told(n4), told(n5), told(n6), recs()]));
    // to no message: the newest refuel told when it was written, not the one told since
    const n7 = await say('9000');
    ok(recs().some((p) => p.n === n7 && p.id === fuelId(B)), '18 an answer to no message: the newest refuel', JSON.stringify(recs()));
    NOW += HOUR;
    const wrote = NOW;
    await upload(srv, trip(C1, NOW + HOUR, [50, 49], [1250, 1260]));
    await sweep(HOUR + 60000);
    const n8 = await say('9100', null, { at: wrote });
    ok(queue(/^fuel-/).length === 3 && (recs().find((p) => p.n === n8) || {}).id === fuelId(B), '18 ... the one that was told when he wrote', JSON.stringify(recs()));
    // the third price: the messages ask no more; abroad and back
    const n9 = await say('28 €', fuelId(C1));
    const e0 = recs().find((p) => p.n === n9);
    ok(e0 && e0.cur === 'EUR' && e0.litres === 16, '18 in another currency', JSON.stringify([told(n9), recs()]));
    const n10 = await say('1,8', fuelId(C1)), n11 = await say('9200', fuelId(B)), cur = (n) => (recs().find((p) => p.n === n) || {}).cur;
    ok(cur(n10) === 'EUR' && cur(n11) === 'RSD', '18 ... then without a word of it: the last one, or the server\'s where the last one makes no sense', JSON.stringify(recs()));
    const n12 = await say('2100 ден', fuelId(B)), n13 = await say('5000', fuelId(B)), n14 = await say('84', fuelId(A));
    ok(/^Записал: 2 100 MKD за ≈25 л, ≈84 MKD\/л/.test(told(n12)) && /^Записал: 5 000 дин за ≈25 л, ≈200 дин\/л/.test(told(n13)) && cur(n13) === 'RSD' && /^Не похоже на цену/.test(told(n14)), '18 ... at home again: dinars, though the number could be denars too', JSON.stringify([told(n12), told(n13), told(n14)]));
    await upload(srv, trip(D('16-1200-pr0005'), NOW + HOUR, [58, 57], [1260, 1270]));
    await sweep(HOUR + 60000);
    ok(f(D('16-1200-pr0005')).length === 3 && f(D('16-1200-pr0005'))[2].indexOf('https://') === 0, '18 after three prices the messages do not ask any more', f(D('16-1200-pr0005')).join('|'));

    // crashes: after the record (the very first one too), after the queue file, after the bridge sent it; prices_seen.json lost
    await begin();
    await two();
    const enq = srv.hook.rs.enqueue;
    srv.hook.rs.enqueue = () => new Promise(() => {});                 // the process stands still here for ever
    say('9000', fuelId(B));
    await until(() => recs().length === 1, 5000);
    const first = seen(), stuck = answers[0].n;
    srv.hook.rs.enqueue = enq;
    srv = await startRecv(dir);                                        // the other one is not closed: that would wait for ever, too
    await srv.hook.priceLook();
    ok(first === 0 && /^Записал: 9 000 дин/.test(told(stuck)) && recs().length === 1, '18 a crash right behind the first price ever: answered after the restart', JSON.stringify([first, queue(/^price-/)]));
    await begin();
    await two();
    const seenIs = async (n) => { await srv.close(); if (n === null) fs.unlinkSync(file('reports', 'prices_seen.json')); else fs.writeFileSync(file('reports', 'prices_seen.json'), JSON.stringify({ v: 1, n })); srv = await startRecv(dir); };
    const k0 = await say('9000', fuelId(B));
    NOW += 1000;
    const k1 = await say('9500');
    const q1 = file('tg', 'queue', 'price-' + k1 + '.json');
    fs.unlinkSync(q1);
    await seenIs(k0);
    await srv.hook.priceLook();
    ok(exists(q1) && recs().length === 1 && recs()[0].n === k1, '18 a crash after the record: the message goes after all', JSON.stringify([queue(/^price-/), recs()]));
    const m1 = fs.statSync(q1).mtimeMs;
    await seenIs(k0);
    await srv.hook.priceLook();
    ok(fs.statSync(q1).mtimeMs === m1 && seen() === k1, '18 ... after the queue file: found there');
    queue(/^price-/).forEach((x) => fs.unlinkSync(file('tg', 'queue', x)));
    out('sent.json', { v: 1, sent: [{ id: 'price-' + k1, at: NOW, ok: true, mid: 9 }] });
    await seenIs(k0);
    await srv.hook.priceLook();
    ok(!queue(/^price-/).length && seen() === k1, '18 ... or sent: not again', queue(/^price-/).join());
    out('sent.json', { v: 1, sent: [] });
    await seenIs(null);
    await srv.hook.priceLook(); await sweep();
    ok(!queue(/^price-/).length && recs().length === 1, '18 prices_seen.json lost: an answer with a record is not answered again', queue(/^price-/).join());
    fs.unlinkSync(file('reports', CAR, 'prices.json'));
    if (exists(file('reports', 'prices_seen.json'))) fs.unlinkSync(file('reports', 'prices_seen.json'));
    NOW += 25 * HOUR;
    await again(); await srv.hook.priceLook(); await sweep();
    ok(!queue(/^price-/).length && !recs().length, '18 ... nor one over a day old without a trace', queue(/^price-/).join());
    const k2 = await say('9600', fuelId(B));
    ok(!!told(k2) && recs().length === 1 && queue(/^price-/).length === 1, '18 ... a new one is', queue(/^price-/).join());
    // a file that cannot be written or read now: nothing is lost, the next sweep does it
    fs.chmodSync(file('reports', CAR, 'prices.json'), 0);
    const k3 = await say('9700', fuelId(B));
    const before = told(k3);
    fs.chmodSync(file('reports', CAR, 'prices.json'), 0o600);
    const kept = recs()[0].n;
    await srv.hook.priceLook();
    const idle = told(k3);
    await sweep();
    ok(before === undefined && kept === k2 && idle === undefined && !!told(k3) && recs()[0].n === k3, '18 prices.json cannot be read now: not written over; the next sweep does the answer', JSON.stringify([before, kept, idle, recs()]));
    fs.writeFileSync(file('reports', CAR, 'prices.json'), '{"v":1,');
    const k4 = await say('9800', fuelId(B));
    ok(recs().length === 1 && recs()[0].n === k4 && exists(file('reports', CAR, 'prices.json.bad')), '18 ... a broken one is kept aside');
    // not our file: a link, garbage, an n already done
    const nSeen = seen(), nq = queue(/^price-/).length;
    out('prices.json', { v: 1, prices: [{ n: nSeen, at: NOW, values: [1], per: null, cur: null, re: null }, { n: nSeen - 5, at: NOW, values: [9500], per: null, cur: null, re: null }, { n: nSeen + 5, at: NOW, values: ['x'], per: null, cur: null, re: null }] });
    await srv.hook.priceLook();
    fs.writeFileSync(file('elsewhere.json'), JSON.stringify({ v: 1, prices: [{ n: nSeen + 9, at: NOW, values: [9500], per: null, cur: null, re: null }] }));
    fs.unlinkSync(file('tg', 'out', 'prices.json'));
    fs.symlinkSync(file('elsewhere.json'), file('tg', 'out', 'prices.json'));
    await srv.hook.priceLook(); await sweep();
    ok(queue(/^price-/).length === nq && seen() === nSeen, '18 an n already done, one that is no answer, a link in the file\'s place: nothing', JSON.stringify([queue(/^price-/), seen(), nSeen]));
    fs.unlinkSync(file('tg', 'out', 'prices.json'));
    // never beside a sweep; read only when it changed
    const rs = srv.hook.rs, saveH = rs.saveHealth, saveP = rs.savePrices, readP = rs.readTgPrices;
    let busy = false, clash = 0, reads = 0;
    rs.saveHealth = async function (c, rows) { busy = true; await sleep(150); await saveH.call(rs, c, rows); };
    const saveR = rs.saveRecords;
    rs.saveRecords = async function (c, r) { await saveR.call(rs, c, r); busy = false; };
    rs.savePrices = function (c, l) { if (busy) clash++; return saveP.call(rs, c, l); };
    rs.readTgPrices = function () { reads++; return readP.call(rs); };
    await upload(srv, trip(C1, NOW, [50, 49], [1250, 1260]));
    NOW += 60000;
    const sw = srv.hook.sweep();
    await until(() => busy, 3000);
    const k5 = await say('9900', fuelId(B));
    await sw;
    ok(clash === 0 && recs().find((p) => p.n === k5), '18 an answer while a trip is being counted waits for it', clash);
    const reads0 = reads;
    for (let i = 0; i < 5; i++) await srv.hook.priceLook();
    await sweep();
    ok(reads0 === 1 && reads === 1, '18 the file is read once, then only looked at', reads0 + ' ' + reads);

    // the refuel goes to a trip that came late: the answer to the old message finds it there, before the bridge's own look
    await begin();
    await upload(srv, trip(Z, T0 - 6 * HOUR, [48, 10], [1000, 1240]));
    await upload(srv, trip(B, T0 - HOUR, [35, 34], [1240, 1250]));
    await sweep();
    await upload(srv, trip(A, T0 - 2 * HOUR, [36, 35], [1240, 1240]));
    await sweep();
    const l1 = await say('9500', fuelId(B)), l1rec = recs()[0] || {}, l2 = await say('9400');
    ok(/за ≈26 л/.test(told(l1)) && l1rec.litres === 26 && l1rec.id === fuelId(B) && recs().length === 1 && recs()[0].n === l2, '18 a late trip took the refuel over: the answer goes with it', JSON.stringify([told(l1), recs()]));
    car = (await get(srv, '/ui/api/car')).json.fuel;
    ok(car.tanks.length === 1 && car.tanks[0].cost && car.tanks[0].cost.cur === 'RSD', '18 ... and its tank has the cost', JSON.stringify(car.tanks));
    // the price first, the late trip after it: the record is still that refuel's
    await begin();
    await upload(srv, trip(Z, T0 - 6 * HOUR, [48, 10], [1000, 1240]));
    await upload(srv, trip(B, T0 - HOUR, [35, 34], [1242, 1250]));
    await sweep();
    await say('9500', fuelId(B));
    await upload(srv, trip(A, T0 - 2 * HOUR, [36, 35], [1240, 1242]));
    await sweep();
    car = (await get(srv, '/ui/api/car')).json.fuel;
    const l3 = await say('9400', fuelId(B));
    ok(car.tanks.length === 1 && !!car.tanks[0].cost && recs().length === 1 && recs()[0].n === l3 && recs()[0].odo === 1240, '18 a price told before the late trip came: still the tank\'s, and the next answer replaces it', JSON.stringify([car.tanks, recs()]));

    // C1 told of its refuel, a late trip took that over, and C1 has another one now: the answer to the first message is not about it
    await begin();
    await upload(srv, trip(C1, T0 - 8 * HOUR, [48, 47], [1210, 1220]));
    await sweep(7 * HOUR);
    await upload(srv, trip(A, T0 - 12 * HOUR, [40, 30], [1000, 1100]));
    await sweep(); await sweep(7 * HOUR);
    await upload(srv, trip(B, T0 - 11 * HOUR, [49, 48], [1100, 1112]));
    await sweep(); await sweep(HOUR);
    await upload(srv, trip(D('16-1030-pr0006'), T0 - 10 * HOUR, [48, 30], [1112, 1210]));
    await sweep(); await sweep(7 * HOUR);
    const o1 = await say('4000', fuelId(C1)), o2 = await say('3800', fuelId(C1).replace(/1$/, '2'));
    ok(/за ≈19 л/.test(told(o1)) && /за ≈18 л/.test(told(o2)) && recs().map((p) => p.n).join() === o1 + ',' + o2, '18 a message whose refuel went to another trip, and the next one of its own trip: each answer to its own', JSON.stringify([told(o1), told(o2), recs()]));

    // kilometres unrecorded before the pump: the sum is kept, a litre's price asked for
    await begin();
    await upload(srv, trip(A, T0 - 3 * HOUR, [40, 30], [1000, 1100]));
    await upload(srv, trip(B, T0 - HOUR, [48, 47], [1200, 1210]));
    await sweep(7 * HOUR);
    ok(f(B)[2] === 'Ответьте ценой литра, например 198/л: посчитаю, во сколько вышел километр', '18 kilometres unrecorded before the pump: the message asks for a litre\'s price', f(B).join('|'));
    const m2 = await say('9500'), m2rec = recs()[0], cost2 = (await get(srv, '/ui/api/car')).json.fuel, m3 = await say('200/л');
    ok(told(m2) === 'Записал: 9 500 дин. Цену литра не посчитать: километры перед заправкой не записаны. Можно ответить ценой литра: 198/л' && m2rec.more === true && cost2.tanks[0].cost === null && cost2.price === null &&
        told(m3) === 'Записал: 200 дин/л\nС начала записи: 200 км, не меньше 10 л, не меньше 2 000 дин\nКилометр: ≈20 дин', '18 ... a sum gives no price of a litre; a litre\'s price does', JSON.stringify([told(m2), told(m3), cost2.price]));
    ok((await get(srv, '/ui/api/car')).json.fuel.tanks[0].cost.text === 'от 2 000 дин · ≈20 дин/км', '18 ... «от» on the page');
    // a sum again, then the trip that was missing before the pump: 30 -> 22 l, so 26 l were filled, and the sum has its litre
    await say('5200');
    const thin = recs()[0];
    await upload(srv, trip(D('16-0930-pr0007'), T0 - 2 * HOUR, [30, 22], [1100, 1200]));
    await sweep();
    const full = recs()[0], cost3 = (await get(srv, '/ui/api/car')).json.fuel;
    ok(thin.more === true && recs().length === 1 && full.more === false && full.litres === 26 && full.value === 5200 && full.n === thin.n && cost3.price.perL === 200 && cost3.tanks[0].cost.km === 200 * 18 / 200,
        '18 the refuel\'s litres told wrong at first: the record follows the history', JSON.stringify([thin, full, cost3.tanks[0]]));

    // two cars; no refuel at all; over 14 days old
    await begin();
    const none = await say('9500');
    ok(told(none) === 'Не знаю, к какой заправке это. Ответьте ценой на сообщение о ней' && !recs().length && seen() === none, '18 no refuel to put it to: said', told(none));
    await two();
    await upload(srv, trip(Z, T0 - 5 * HOUR, [30, 20], [500, 600], CAR2), TOK2);
    await upload(srv, trip(A, T0 - 30 * 60000, [50, 49], [600, 610], CAR2), TOK2);
    await sweep();
    const c1 = await say('6000'), c2 = await say('9500', fuelId(B));
    ok(told(c1).indexOf(CAR2 + ' · Записал: 6 000 дин за ≈30 л') === 0 && recs(CAR2).length === 1 && told(c2).indexOf(CAR + ' · Записал: 9 500 дин за ≈25 л') === 0 && recs().length === 1, '18 two cars: the newest refuel of them all, or the one replied to; the car is named', JSON.stringify([told(c1), told(c2)]));
    NOW = T0 + 15 * DAY;
    const late = await say('9400'), lateRe = await say('9300', fuelId(B));
    ok(told(late) === 'Не знаю, к какой заправке это. Ответьте ценой на сообщение о ней' && recs()[0].n === lateRe && recs(CAR2)[0].n === c1, '18 the newest refuel is over 14 days old: only by an answer to its message', JSON.stringify([told(late), recs()]));
    await srv.close();
    srv = null;
    // the currency of the server
    let bad = null;
    try { const s = await startRecv(tmpDir(), { RECV_CURRENCY: 'XYZ' }); await s.close(); } catch (e) { bad = e; }
    const Conf = require(path.join(ROOT, 'server', 'lib', 'config.js'));
    ok(bad && bad.code === 'config' && /RECV_CURRENCY must be one of: RSD, EUR/.test(bad.message) && Conf.load({ RECV_TZ: 'Europe/Belgrade' }).currency === 'RSD' && Conf.load({}).currency === 'EUR' && Conf.load({ RECV_TZ: 'Europe/Belgrade', RECV_CURRENCY: ' huf ' }).currency === 'HUF' && Conf.load({ RECV_CURRENCY: '' }).currency === 'EUR',
        '18 RECV_CURRENCY: RSD in Belgrade, else EUR; anything unknown stops the start', bad && bad.message);
}

/** The bridge's side of it (tg/main.js), then both together. */
async function checkPriceBridge() {
    NOWB = T0;
    const api = fakeApi(TG_TOKEN);
    await api.start();
    const d = tmpDir(), tg = path.join(d, 'tg'), n0 = TG_LOGS.length;
    fs.mkdirSync(path.join(tg, 'out'), { recursive: true });
    fs.writeFileSync(path.join(tg, 'out', 'chat.json'), JSON.stringify({ chat_id: CHAT, bound_at: T0, bind_n: 1 }));
    control(tg, { bind: null, unbind_n: 0, test_n: 0 });
    fs.writeFileSync(path.join(tg, 'in', 'answers.json'), JSON.stringify({ status: 'S', last: 'L', help: 'H' }));
    let b = startBridge(tg, api);
    const prices = () => (readJ(path.join(tg, 'out', 'prices.json')) || { prices: [] }).prices;
    const mid = (id) => { const x = (readJ(path.join(tg, 'out', 'sent.json')) || { sent: [] }).sent.find((s) => s.id === id); return x && x.mid; };
    /** The message, and the poll after it: the bridge has dealt with this one by then. */
    const say = async (chat, text, to) => {
        const u = msgUpdate(chat, text);
        if (to !== undefined) u.message.reply_to_message = { message_id: to, date: 1, chat: { id: chat }, text: 'x' };
        api.updates.push(u);
        await until(() => api.reqs.some((x) => x.method === 'getUpdates' && x.body.offset === u.update_id + 1), 10000);
    };
    const fuel = 'fuel-' + CAR + '-20261216-1700-pb0001-1';
    queueMsg(tg, fuel, 'FUEL'); queueMsg(tg, 'trip-' + CAR + '-20261216-1700-pb0001', 'TRIP');
    await until(() => mid(fuel) && mid('trip-' + CAR + '-20261216-1700-pb0001'), 10000);
    const nSent = api.sends(CHAT).length;
    await say(CHAT, ' 9 500 дин ', mid(fuel));
    ok(JSON.stringify(prices()) === JSON.stringify([{ n: T0, u: prices()[0] && prices()[0].u, at: T0, values: [9500], per: null, cur: 'RSD', re: fuel }]) && api.sends(CHAT).length === nSent, '18 the bridge: a price in reply to a refuel\'s message, in prices.json with its id; no answer of its own', JSON.stringify([prices(), api.sends(CHAT).length - nSent]));
    await say(CHAT, '1.629/л'); await say(CHAT, '61', mid('trip-' + CAR + '-20261216-1700-pb0001')); await say(CHAT, '62', 999999);
    ok(prices().map((p) => [p.n - T0, p.values.join('/'), p.per, p.cur, p.re].join()).slice(1).join('|') === '1,1629/1.629,l,,|2,61,,,|3,62,,,fuel-unknown', '18 ... to no message, to a trip\'s: re null; to one it has no number of: no refuel is guessed; n grows by one within the same ms', JSON.stringify(prices()));
    const mt = (f) => fs.statSync(path.join(tg, 'out', f)).mtimeMs;
    ok(mt('prices.json') < mt('state.json'), '18 ... written before the offset: a crash in between loses no price', mt('prices.json') - mt('state.json'));
    await say(OTHER, '9500', mid(fuel));
    await say(CHAT, '9500 было дорого');
    await until(() => api.sends(CHAT).length > nSent, 10000);
    ok(prices().length === 4 && api.sends(OTHER).length === 0 && api.sends(CHAT).slice(nSent).map((x) => x.body.text).join() === 'H', '18 ... from another chat: nothing; more than a price: help as before', JSON.stringify(api.sends().slice(nSent).map((x) => x.body)));
    // the answer to an answer; the list goes on after a restart; a lost file
    queueMsg(tg, 'price-' + T0, 'PRICE');
    await until(() => mid('price-' + T0), 10000);
    await b.close();
    b = startBridge(tg, api);
    await say(CHAT, '9600', mid('price-' + T0));
    ok(prices().length === 5 && prices()[4].n === T0 + 4 && prices()[4].re === 'price-' + T0, '18 ... after a restart: the message is still known by its number, n goes on', JSON.stringify(prices()[4]));
    await b.close();
    fs.unlinkSync(path.join(tg, 'out', 'prices.json'));
    NOWB += 60000;
    b = startBridge(tg, api);
    for (let i = 0; i < 52; i++) { const u = msgUpdate(CHAT, String(9000 + i)); api.updates.push(u); }
    await until(() => prices().length === 52 && prices()[51].values[0] === 9051, 10000);
    ok(prices().length === 52 && prices()[0].values[0] === 9000 && prices().every((p, i, l) => p.n >= T0 + 60000 && (!i || p.n > l[i - 1].n)), '18 ... the file lost: n goes on by the clock; none of 52 is dropped', JSON.stringify(prices().slice(0, 2)));
    // killed after a price was written and before the offset was: Telegram gives the update again. The first sign and the time
    // of a message from before 0.37.0, which has no number here
    await b.close();
    const stf = path.join(tg, 'out', 'state.json'), st = readJ(stf), last = prices()[51], old = 'fuel-' + CAR + '-20261215-0900-pb0009-1';
    fs.writeFileSync(stf, JSON.stringify(Object.assign({}, st, { offset: last.u })));
    const sentF = path.join(tg, 'out', 'sent.json'), sentL = readJ(sentF).sent, sec = Math.floor(NOWB / 1000) - 7200;
    fs.writeFileSync(sentF, JSON.stringify({ v: 1, sent: [{ id: old, at: sec * 1000 + 700, ok: true }, { id: 'fuel-' + CAR + '-20261215-0900-pb0010-1', at: sec * 1000 + 40000, ok: true }].concat(sentL) }));
    b = startBridge(tg, api);
    api.updates.push({ update_id: last.u, message: { message_id: 1, date: sec, chat: { id: CHAT, type: 'private' }, text: '9051' } });
    await until(() => (readJ(stf) || {}).offset > last.u, 10000);
    ok(prices().length === 52 && prices()[51].n === last.n, '18 ... an update given again after a crash: its price is there already', JSON.stringify(prices().slice(-2)));
    const re = async (text, date) => {
        const u = msgUpdate(CHAT, '9333');
        u.message.reply_to_message = { message_id: 7777, date, chat: { id: CHAT }, text };
        api.updates.push(u);
        await until(() => prices().some((x) => x.u === u.update_id), 10000);
        return prices().find((x) => x.u === u.update_id).re;
    };
    ok(await re('⛽ Заправка 15.12 10:00: ≈25 л', sec) === old && await re('⛽ Заправка 15.12 10:00: ≈25 л', sec + 20) === 'fuel-unknown' && await re('⛽ Заправка', sec - 7200) === 'fuel-unknown' && await re('Ср 16.12 15:25 · 4,1 км', sec) === 'fuel-unknown',
        '18 ... a refuel\'s message without a number: known by its time, or not at all', JSON.stringify(prices().slice(-4).map((x) => x.re)));
    // Telegram's clock a minute behind ours: written after a message, by their numbers, is not before it; and before it, by its own time
    const lastSent = readJ(sentF).sent.filter((x) => x.mid).pop(), when = async (message_id) => {
        const u = msgUpdate(CHAT, '9444');
        u.message.message_id = message_id;
        u.message.date = Math.floor(lastSent.at / 1000) - 60;
        api.updates.push(u);
        await until(() => prices().some((x) => x.u === u.update_id), 10000);
        return prices().find((x) => x.u === u.update_id).at - lastSent.at;
    };
    ok(await when(lastSent.mid + 1) === 0 && await when(1) < -59000, '18 ... the clocks apart: a price written after a refuel\'s message counts as after it', JSON.stringify(lastSent));
    // the disk is full
    const nn = api.sends(CHAT).length;
    fs.rmSync(path.join(tg, 'out', 'prices.json'));
    fs.mkdirSync(path.join(tg, 'out', 'prices.json', 'x'), { recursive: true });
    await say(CHAT, '9700');
    await until(() => api.sends(CHAT).length > nn, 10000);
    ok(api.sends(CHAT).length === nn + 1 && api.sends(CHAT)[nn].body.text === TG.TEXTS.nofile, '18 ... cannot be written: said so', JSON.stringify(api.sends(CHAT).slice(nn).map((x) => x.body.text)));
    await b.close();
    const lines = TG_LOGS.slice(n0).join('');
    ok(/"ev":"tg_cmd","kind":"price"/.test(lines) && /"ev":"tg_send","kind":"price"/.test(lines) && !/9500|9 500|9600|9700|1629|pb0001/.test(lines), '18 ... the log says that a price came, not which', lines.slice(0, 400));

    // both: the refuel's message, the owner's reply, the answer
    const rd = tmpDir();
    NOW = NOWB = T0;
    fs.mkdirSync(path.join(rd, 'tg', 'out'), { recursive: true });
    fs.writeFileSync(path.join(rd, 'tg', 'out', 'chat.json'), JSON.stringify({ chat_id: CHAT, bound_at: T0, bind_n: 1 }));
    const srv = await startRecv(rd, {}, { reportPriceMs: 30 }), n1 = LOGS.length;
    api.reqs.length = 0; api.updates.length = 0;
    b = startBridge(path.join(rd, 'tg'), api);
    await until(() => (readJ(path.join(rd, 'tg', 'out', 'status.json')) || {}).why === null, 10000);
    await upload(srv, histTrip('20261216-1500-pb0002', T0 - 3 * HOUR, { p: 2.4, f: [48, 10], o: [1000, 1240], rowMs: 400 }));
    await upload(srv, histTrip('20261216-1700-pb0003', T0 - HOUR, { p: 2.4, f: [35, 34], o: [1240, 1250], rowMs: 400 }));
    await srv.hook.sweep();
    const outSent = () => (readJ(path.join(rd, 'tg', 'out', 'sent.json')) || { sent: [] }).sent;
    await until(() => outSent().some((x) => /^fuel-/.test(x.id)), 10000);
    const u = msgUpdate(CHAT, '9500');
    u.message.reply_to_message = { message_id: outSent().find((x) => /^fuel-/.test(x.id)).mid };
    api.updates.push(u);
    const came = await until(() => api.sends(CHAT).some((x) => /^Записал: 9 500 дин за ≈25 л, ≈380 дин\/л\n/.test(x.body.text)), 10000);
    const kept = await until(() => outSent().some((x) => /^price-\d+$/.test(x.id) && x.ok && x.mid > 0), 5000);
    ok(came && kept, '18 end to end: the refuel\'s message, the owner\'s reply, the answer, without a sweep in between', api.sends(CHAT).map((x) => x.body.text).join(' / '));
    ok(!/9500|9 500|14440/.test(LOGS.slice(n1).join('')) && /"ev":"report_price"/.test(LOGS.slice(n1).join('')), '18 ... no money in the receiver\'s log');
    await b.close();
    await srv.close();
    await api.stop();
}

async function main() {
    if (process.argv[2] === '--heap-child') return heapChild(process.argv[3]);
    const t0 = Date.now();
    const watchdog = setTimeout(() => { console.log('FAIL report_check did not finish in 600 s'); process.exit(1); }, 600000);
    watchdog.unref();
    try {
        if (want(1)) checkRuns();
        if (want(2)) await checkReports();
        if (want(3)) await checkWarnings();
        if (want(4)) await checkTyres();
        if (want(5)) await checkPages();
        if (want(6)) await checkQueue();
        if (want(7)) { await checkBridge(); await checkBridgeOpen(); }
        if (want(8)) await checkCanaries();
        if (want(9)) await checkMemory();
        if (want(10)) await checkOneWriter();
        if (want(11)) await checkFiles();
        if (want(13)) await checkCarRuns();
        if (want(14)) { checkModesCalc(); checkModeNames(); await checkModesPages(); await checkModesOrder(); }
        if (want(15)) { checkHistoryCalc(); checkHistoryLong(); checkHistoryTyres(); checkHistoryPuncture(); checkHistoryFuel(); checkHistoryGauge(); await checkHistoryReports(); await checkHistoryLate(); await checkHistoryTold(); await checkHistoryFiles(); await checkHistoryAgain(); await checkHistoryPage(); }
        if (want(16)) await checkFuelNotes();
        if (want(17)) { checkIdleCalc(); checkSummaryRules(); checkSummaryPeriod(); checkSummaryText(); await checkSummary(); }
        if (want(18)) { checkPriceWords(); await checkPrices(); await checkPriceBridge(); }
        if (want(19)) { checkWheelsCalc(); await checkWheels(); }
        if (want(12)) await checkLogFields();
    } finally {
        rmAll();
    }
    console.log((failed ? 'FAIL' : 'ok') + ' report_check: ' + passed + ' passed, ' + failed + ' failed (' + ((Date.now() - t0) / 1000).toFixed(1) + ' s)');
    process.exit(failed ? 1 : 0);
}

main();
