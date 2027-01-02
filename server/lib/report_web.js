'use strict';
/**
 * report_web.js - the receiver's module of trip reports (server/REPORTS.md; loaded by receiver.js MODULE_FILES):
 *
 *   - the sweep: a timer (first after cfg.reportFirstMs = 2 min, then every cfg.reportSweepMs = 1 min, at once while trips are left) finds the
 *     finished trips (the last segment came and no seq is missing, or nothing came for RECV_REPORT_WAIT_H hours) whose
 *     report is missing or out of date, and computes as many as fit into cfg.reportWorkMs (20 s), one at a time, streaming
 *     segment by segment (report_calc.js). Reports whose calculation found other runs (below RUNS_CALC) go first,
 *     oldest first (sweep); then the trips that ended within a day (their message is waiting), then the older ones,
 *     each oldest first; a report of calculation 2 to 5 (its runs are the same) waits with these by its trip's end. A trip
 *     that got more segments later is computed again, quietly.
 *   - the car's history (car_health.js, reports/<car>/health.json): each trip adds its row; what the tyres and the fuel
 *     say of a trip goes into its report (warnings, refuels). A trip that comes in between (or is computed again) may
 *     change what a later one says: that report's file is corrected quietly. What the tyres said of a trip that had no
 *     message (it came late, was short, the bridge was off) goes into the next message while it is still so (car_health.js due).
 *   - «Сменил колёса» (wheelsAction, reports/<car>/wheels.json): from a place in the history on the tyres' habits begin anew;
 *     the reports after it are corrected quietly. The sweep's work and this button go through one queue (serial): both write
 *     the index and the reports.
 *   - copies (store.js «Copies», setAside): a trip that another app of the car recorded longer has no report, no row in the history, no place in
 *     the records and the summaries. What was told of it already stays in index.json `copies`, so nothing is told twice of one drive.
 *   - per report: reports/<car>/... (report_store.js); the Telegram message into tg/queue/ once per trip (when the
 *     bridge is on and a chat is bound, the trip is long enough and not older than a day); tg/in/answers.json.
 *   - the summary of a week and of a month (summaries; car_sum.js): once each, the morning after or when its trips are all there.
 *   - a refuel's own message (fuelNotes): the kilometres and the litres of the tank that ended, once per refuel, also when its
 *     trip came days late or was too short for a message of its own.
 *   - what the owner answers it (report_price.js): the price of the refuel, looked for every cfg.reportPriceMs (3 s) and at every
 *     sweep, in the same queue (serial).
 *   - the photos of receipts and work orders he sends (report_papers.js), looked for likewise: a sweep files them before it tells of
 *     the refuels, so a receipt sent from the pump has its price in the refuel's own message.
 *   - the papers he sends from the phone app (report_uploads.js; the requests are app_web.js's, through data.up): their pages and
 *     manifests in tg/in/up for the bridge, removed in the same queue once it has them.
 *   - the car between the trips, by BMW CarData (report_bmw.js; server/CARDATA.md): the block «По данным BMW» on «Состояние» from the files of
 *     the cardata helper, its three buttons, and at the end of every sweep the two warnings («Машина не закрыта», «Открыто: …») and the note
 *     of a lost access, in the same queue (serial).
 *   - what the car reads itself out of its fault memory (faults_car.js): POST /api/v1/faults, the car's route here, and BMW's own words for the codes where the
 *     owner has put them (dtc_texts.js); both go into the block's list, or stand alone on «Состояние» where there is no block.
 *   - the table of the car's state (report_health.js, health.js; server/HEALTH.md): counted from the papers, the owner's marks, BMW's word and
 *     the trips; what a paper changed in it goes into the paper's answer; at the end of a sweep, after BMW's, what is due is told once.
 *   - the pages: /car («Состояние»), /car/health («Техсостояние»), /papers («Документы»), /records («Рекорды»), /tg («Telegram»), the «Отчёт» box on the trip page, a
 *     paper's photo /ui/papers/<file>; the actions /tg/code, /tg/unbind, /tg/test, /car/wheels, /car/wheels-undo, /papers/delete,
 *     /bmw/connect, /bmw/disconnect, /bmw/refresh (same-origin checked by receiver.js).
 *
 * The receiver stays offline: the Telegram bridge (server/tg/main.js) is another process; the two talk only through
 * files in data/tg. This module never reads RECV_TG_TOKEN. The binding code lives only in this process's memory (its
 * sha256 goes to tg/in/control.json). BMW is asked by another process too (server/cardata/main.js), through files in data/cardata;
 * BMW's tokens are in a folder the receiver does not have.
 */
const crypto = require('crypto');
const { pipeline } = require('stream/promises');
const Config = require('./config');
const Log = require('./log');
const Me = require('./me');
const H = require('./http');
const T = require('./trips');
const C = require('./report_calc');
const X = require('./report_text');
const P = require('./report_pages');
const Health = require('./car_health');
const F = require('./format');
const Price = require('./fuel_price');
const Sum = require('./car_sum');
const Pay = require('./report_price');
const Papers = require('./report_papers');
const Ups = require('./report_uploads');
const Bmw = require('./report_bmw');
const CarFaults = require('./faults_car');
const Dtc = require('./dtc_texts');
const Table = require('./report_health');
const Terms = require('./report_terms');
const { RepStore } = require('./report_store');

const LOG_FIELDS = ['complete', 'runs', 'warn_n', 'queued', 'silent', 'left', 'removed_n', 'dir', 'runs_car'];
const REFUSED = Log.allow(LOG_FIELDS);

const DAY = 86400000, HOUR = 3600000;
const LATE_MS = 600000;               // a trip that came whole longer ago than this and has no report is one of many that wait (leftOf)
const FUEL_DAYS = 14;                // a refuel is told of up to this old (the car sends its trips up to days late)
const FUEL_NOTES = 12;               // notes of refuels a trip at most (it has 9 refuels at most): then it is told no more, whatever its data say
const CODE_MS = 10 * 60000;
const MIN_KM = 0.5, MIN_DRIVE_MS = 60000;
const RETRY_MS = HOUR;               // a report that failed is tried again after this (or when its trip changes)
const { RUNS_INDEX, RUNS_INDEX_LAST } = require('./report_shape');         // runs of each kind kept in index.json per trip (the fastest 'ok' ones), and the latest
const PAGE_TYPES = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', pdf: 'application/pdf' };
const isNum = (v) => typeof v === 'number' && isFinite(v);

/** The trip is done: 'final' (its last segment came, nothing missing), 'partial' (waited long enough), or null. */
function readiness(v, now, waitH) {
    if (!v || !v.segs) return null;
    if (v.final && v.missing.length === 0) return 'final';
    if (isNum(v.received_last) && now - v.received_last >= waitH * HOUR) return 'partial';
    return null;
}

/**
 * The report's basis: what it was computed from (a late segment changes it; a variant of a seq does not) and how
 * (CALC: a report of an older calculation is made again once, quietly).
 */
const CALC = 6;                      // 6: 0.37.0, the engine's and the idling time (engine_ms, idle_ms); 5: 0.36.0, the fuel level only while driving; 4: receiver 0.35.0, the car's history (health.json); 3: 0.34.0, the drive modes' time (modes); 2: 0.31.1, the car's own runs (meta.runs); none: 0.31.0
const RUNS_CALC = 2;                 // the last calculation that changed the runs, and so the records (3 added only modes, 4 and 5 only the history, 6 only the idling)
const HEALTH_CALC = Health.CALC;     // a report below it has no row in health.json yet
function basisOf(v) {
    const missN = v.missing.reduce((a, m) => a + (m[1] - m[0] + 1), 0);
    return { segs: v.segs, last_seq: v.segs + missN - 1, final: !!v.final, missing_n: missN, calc: CALC };
}
const sameSegs = (a, b) => !!a && !!b && a.segs === b.segs && a.last_seq === b.last_seq && a.final === b.final && a.missing_n === b.missing_n;
const sameBasis = (a, b) => sameSegs(a, b) && a.calc === b.calc;
/** The entry's report has these segments, and its row is in the history: a report of calculation 5 too, which only wants its idling time. */
const inHistory = (e, b) => !!e && sameSegs(e.basis, b) && e.basis.calc >= HEALTH_CALC;

/** What the car's history says of a trip, as index.json keeps it (undefined: nothing). */
const factsKey = (f) => (f ? JSON.stringify([f.warnings, f.refuels]) : undefined);
const refuelsIn = (e) => (e.health ? JSON.parse(e.health)[1] : null);
/** Receiver 0.35.0 named the trip's refuel in the trip's own message: that report had it when the message was made (0.34 knew none). */
const saidBefore = (e) => !!(e && e.queued && e.basis && e.basis.calc === 4 && e.queued.at >= e.at && refuelsIn(e));
const healthWarns = (f) => (f ? f.warnings : []).map((w) => Object.assign({}, w, { text: X.warnText(w) }));
const notTyres = (list) => (list || []).filter((w) => w && Health.CODES.indexOf(w.code) < 0);

/** A run as kept in index.json and records.json (no seq, no rate). source: 'car' (the car's own time) or 'rows'. */
function compactRun(r) {
    return {
        kind: r.kind, t_s: r.t_s, at: r.at, gear_start: r.gear_start, gear_end: r.gear_end, ambient_c: r.ambient_c, oil_c: r.oil_c,
        drive_mode: r.drive_mode, program: r.program, max_g_long: r.max_g_long, quality: r.quality, source: r.source === 'car' ? 'car' : 'rows'
    };
}

/** The runs index.json keeps of a trip: the RUNS_INDEX best 'ok' ones of each kind (C.cmpRuns) and the latest RUNS_INDEX_LAST. */
function indexRuns(runs) {
    const keep = new Set();
    C.KINDS.forEach((k) => runs.filter((r) => r.kind === k && r.quality === 'ok').sort(C.cmpRuns).slice(0, RUNS_INDEX).forEach((r) => keep.add(r)));
    runs.slice(-RUNS_INDEX_LAST).forEach((r) => keep.add(r));
    return runs.filter((r) => keep.has(r)).map(compactRun);
}

/** records.json from the car's index (REPORTS.md "Records"): the tens in C.cmpRuns order (the car's own times first). */
function recordsOf(car, ix, now) {
    const all = [];
    let maxKmh = null, gLat = null, gBrake = null, longest = null;
    Object.keys(ix.trips).forEach((trip) => {
        const e = ix.trips[trip];
        (e.runs || []).forEach((r) => all.push(Object.assign({ trip, sort: e.sort || 0 }, r)));
        const at = isNum(e.start) ? e.start : null;
        if (isNum(e.max_kmh) && (!maxKmh || e.max_kmh > maxKmh.v)) maxKmh = { v: e.max_kmh, trip, at };
        if (isNum(e.g_lat) && (!gLat || e.g_lat > gLat.v)) gLat = { v: e.g_lat, trip, at };
        if (isNum(e.g_brake) && (!gBrake || e.g_brake < gBrake.v)) gBrake = { v: e.g_brake, trip, at };
        if (isNum(e.dist_km) && (!longest || e.dist_km > longest.dist_km)) longest = { dist_km: e.dist_km, duration_ms: e.duration_ms, trip, at };
    });
    const top = {};
    C.KINDS.forEach((k) => {
        top[k] = all.filter((r) => r.kind === k && r.quality === 'ok').sort((a, b) => C.cmpRuns(a, b) || a.sort - b.sort).slice(0, 10);
    });
    const when = (r) => (isNum(r.at) ? r.at : r.sort || 0);
    const last = all.slice().sort((a, b) => when(b) - when(a)).slice(0, 20);
    return { v: 1, car, at: now, top, last, max_kmh: maxKmh, g_lat: gLat, g_brake: gBrake, longest };
}

async function make(ctx) {
    const { cfg, log, store } = ctx;
    const env = ctx.env || {};
    const waitH = Config.int(env, 'RECV_REPORT_WAIT_H', 6, 1, 72);
    const firstMs = isNum(cfg.reportFirstMs) ? cfg.reportFirstMs : 120000;
    const sweepMs = isNum(cfg.reportSweepMs) ? cfg.reportSweepMs : 60000;
    // a sweep takes as many trips as fit into its time, with a pause after each for the pages and the car; while more are left the next one follows at once
    const batch = isNum(cfg.reportBatch) ? cfg.reportBatch : Infinity, workMs = isNum(cfg.reportWorkMs) ? cfg.reportWorkMs : 20000, REST_MS = 200;
    const priceMs = isNum(cfg.reportPriceMs) ? cfg.reportPriceMs : 3000;
    const rs = new RepStore(cfg.data, cfg.now, log);
    const text = X.make({ tz: cfg.tz, domain: cfg.domain });
    const sum = Sum.make(cfg.tz), sums = cfg.tgSummary === 'off' ? [] : cfg.tgSummary.split(',');
    const failed = new Map();               // 'car/trip' -> { basis, at, n } of a report that failed, n times in a row
    let mem = null;                         // the binding code: { code, n, exp } (memory only)
    let timer = null, priceTimer = null, running = null, closed = false, answersDone = false, dirWarnAt = -Infinity;
    let dirs = { rep: false, tg: false, why: null, dir: null };
    let tail = Promise.resolve();           // serial(): the last of what waits or runs

    if (REFUSED.length) log.warn('report_log', { msg: 'refused log fields: ' + REFUSED.join(',') });

    /** The folders; a failure is logged at most once a minute with what to do on the server. Never rejects. */
    async function ensureDirs() {
        try { dirs = await rs.ensure(); } catch (e) { dirs = { rep: false, tg: false, why: e.code || 'error', dir: 'reports' }; }
        if ((!dirs.rep || !dirs.tg) && cfg.now() - dirWarnAt >= 60000) {
            dirWarnAt = cfg.now();
            log.warn('report_dir', { dir: dirs.dir, reason: dirs.why, msg: dirs.why === 'unsafe_dir' ? 'not a plain folder' : 'на сервере: sudo chown -R 1000:1000 data' });
        }
        return dirs;
    }
    await ensureDirs();

    /** One after another: what writes a car's index, history and reports (a sweep's trip, its notes, the wheels' button, the prices). Never from inside one: it would wait for itself. */
    function serial(fn) {
        const p = tail.then(fn);
        tail = p.catch(() => {});
        return p;
    }

    /** The trips that count: every one but the copies. */
    // (F.isTrip: a trip with the name of one of the car's own files, from before they were refused, has no report: it would lie on that file)
    const counted = () => store.list().filter((v) => !v.copy && F.isTrip(v.trip));
    /** When a trip was, for what is the last one. One whose time is ahead of the clock (the car's was wrong) is not: it would be the last for good. */
    const whenOf = (e) => { const s = (e && e.sort) || 0; return s > cfg.now() + DAY ? 0 : s; };
    const manyCars = () => new Set(store.list().map((v) => v.car)).size > 1;

    /* ---------------- Telegram: the queue and the answers ---------------- */

    /** What became of the messages, by the bridge: [{ id, ok, code? }]. */
    async function sentList() {
        const s = await rs.readTgSent();
        return (s && Array.isArray(s.sent) ? s.sent : []).filter(Boolean);
    }

    /** The id is in the bridge's sent.json: it was handed over before (a crash may have kept index.json from knowing). */
    async function wasSent(id) {
        return (await sentList()).some((x) => x.id === id);
    }

    const pay = Pay.make({ cfg, log, rs, text, multi: manyCars, sent: sentList, ready: () => dirs.rep && dirs.tg });

    /** The car that drove last, or null. */
    async function newestCar() {
        let car = null, at = -Infinity;
        for (const c of await rs.cars()) {
            const ix = await rs.index(c), last = Object.keys(ix.trips).reduce((a, id) => Math.max(a, whenOf(ix.trips[id])), 0);
            if (last > at) { at = last; car = c; }
        }
        return car;
    }

    /**
     * The refuels that may still move or go: (trip, r) -> bool. A trip before it is here and still to be counted (one that failed twice is
     * not waited for), or kilometres are missing before the pump and that trip may be on its way. No message tells of one, no receipt is put to it.
     */
    function unsettled(car, ix, list) {
        const now = cfg.now(), n = (y) => (failed.get(car + '/' + y.trip) || { n: 0 }).n, came = new Map(list.map((y) => [y.trip, y.received_last]));
        const first = list.reduce((a, y) => (inHistory(ix.trips[y.trip], basisOf(y)) || n(y) > 1 ? a : Math.min(a, y.sortKey)), Infinity);
        return (trip, r) => first < ix.trips[trip].sort || !!(r.more && now - came.get(trip) < waitH * HOUR);
    }

    // (each needs the other: the papers tell the uploads which jobs the bridge has, the uploads ask the papers for them)
    let ups = null, table = null;
    const papers = Papers.make({
        cfg, log, rs, text, pay, multi: manyCars, sent: sentList, newestCar, ready: () => dirs.rep && dirs.tg,
        unsettled: async (car) => unsettled(car, await rs.index(car), counted().filter((v) => v.car === car)),
        handed: (jobs) => ups.handed(jobs), old: () => ups.old(), roots: () => ups.roots(), forget: (x) => ups.forget(x), dropUp: (id) => ups.dropUp(id),
        table: (before, after) => table.line(before, after), oil: (car) => table.oil(car), intervals: (car, x) => table.intervals(car, x)
    });
    ups = Ups.make({ cfg, log, rs, store, text, ready: () => dirs.rep && dirs.tg, serial, jobs: () => papers.jobs(), settled: (j) => papers.settled(j), gone: () => papers.goneNow(), paperAt: (id) => papers.paperAt(id), tell: () => papers.tell(), recent: () => papers.recent(), terms: { told: () => spoken.told(), take: (id, at, x) => spoken.take(id, at, x) } });
    // the car between the trips, by BMW CarData: the helper's files as «Состояние» shows them, its buttons, the two warnings
    const dtc = Dtc.make({ dir: Dtc.dirOf(env, cfg.data), log, now: cfg.now });
    const carFaults = CarFaults.make({ cfg, log, rs, ctx, texts: (keys, typeOf) => bmw.words(keys, typeOf), pack: CarFaults.packOn(env) ? dtc : null });
    const bmw = Bmw.make({ cfg, log, env, rs, store, text, newestCar, sent: sentList, dirs: () => dirs, ensureDirs, done: (car) => table.done(car), carFaults, dtc });
    table = Table.make({ cfg, log, env, rs, text, newestCar, multi: manyCars, bmw, sent: sentList, dirs: () => dirs });

    /**
     * Queues the trip's message when every condition holds (REPORTS.md "The queue"). -> { queued: { at, id } | null,
     * skip: null | why, found? }. The file name is the trip's, so a message already handed over (still queued, or sent) is
     * found again rather than queued twice (found: what it said of the tyres is not known here). tyres: car_health.js
     * due()'s warnings, in the place of the report's own (null: its own).
     */
    async function maybeQueue(r, v, tyres) {
        const now = cfg.now();
        const id = 'trip-' + r.car + '-' + r.trip;
        const skip = (why) => { log.info('report_queue', { car: r.car, trip: r.trip, result: 'skip', why }); return { queued: null, skip: why }; };
        if (!dirs.tg) return skip('no_dir');
        if (await rs.inQueue(id) || await wasSent(id)) {
            log.info('report_queue', { car: r.car, trip: r.trip, result: 'found' });
            return { queued: { at: now, id }, skip: null, found: true };
        }
        const st = await rs.readTgStatus();
        if (!st || st.on !== true) return skip('bridge_off');
        const chat = await rs.readTgChat();
        if (!chat || chat.chat_id === null || chat.chat_id === undefined) return skip('no_chat');
        if (!(r.dist_km >= MIN_KM) && !(r.drive_ms >= MIN_DRIVE_MS)) return skip('short');
        const end = isNum(r.end) ? r.end : v.received_last;
        if (!isNum(end) || now - end > DAY) return skip('old');
        const silent = now - end > HOUR;
        const said = tyres ? Object.assign({}, r, { warnings: notTyres(r.warnings).concat(healthWarns({ warnings: tyres })) }) : r;
        const removed = await rs.enqueue({ id, kind: 'trip', text: text.message(said, { multi: manyCars(), fuel: false }), silent, created: now });
        log.info('report_queue', { car: r.car, trip: r.trip, result: 'queued', silent, removed_n: removed });
        return { queued: { at: now, id }, skip: null };
    }

    /**
     * The refuels no message has told of yet: tg/queue/fuel-<car>-<trip>-<n>.json (n: 1, seldom 2), once each. Not with
     * the trip's report: what the history says of a trip may come later, and a trip has no message when it is short or older
     * than a day. index.json tg_fuel keeps a note of each: { at, odo, lo, t, id }, or without an id why there is no message:
     * 'before' (the trip's own message said it, saidBefore), 'old', 'same': a trip that came late took it over from the one it was
     * told under (of: that message). gone: the note counts no more: a 'same' one stands for it, or its message lay in the queue for a day and the
     * bridge let it expire (then the refuel is told again under the next n; not one that Telegram refused: it would again). Waits,
     * at most waitH hours after they came, for the trips before it that are still coming in (they are part of the tank), and
     * while the bridge is off or no chat is bound. Never rejects.
     */
    async function fuelNotes(list) {
        if (!dirs.tg) return;
        for (const car of new Set(list.map((v) => v.car))) {
            if (closed) return;
            try { await fuelNotesOf(car, list.filter((v) => v.car === car)); } catch (e) {
                log.warn('report_queue', { car, kind: 'fuel', result: 'error', reason: e.code || 'error' });
            }
        }
    }

    async function fuelNotesOf(car, list) {
        const now = cfg.now(), ix = await rs.index(car), views = new Map(list.map((v) => [v.trip, v]));
        const expired = new Set((await sentList()).filter((x) => x.ok === false && x.code === 'expired').map((x) => x.id));
        const open = [], moved = [];             // the refuels without a note; the notes whose trip has that refuel no more
        Object.keys(ix.trips).forEach((trip) => {
            const e = ix.trips[trip];
            if (!(e.basis && e.basis.calc >= HEALTH_CALC) || e.health_wait || !(e.health || e.tg_fuel || e.tg_before)) return;
            (e.tg_fuel || []).forEach((n) => { if (expired.has(n.id || n.of)) n.gone = true; });
            const v = views.get(trip), left = (e.tg_fuel || []).filter((n) => !n.gone);
            const time = (r) => (isNum(r.at) ? r.at : isNum(e.end) ? e.end : v ? v.received_last : null);
            const take = (i) => { if (i >= 0) left.splice(i, 1); return i >= 0; };
            // its own note first: another refuel of the trip may be near enough to take it
            const rest = (refuelsIn(e) || []).filter((r) => !take(left.findIndex((n) => isNum(n.odo) && n.odo === r.odo)));
            rest.forEach((r) => { const t = time(r); if (!take(left.findIndex((n) => Health.sameFuel(n, r, t)))) open.push({ trip, e, r, t, v }); });
            left.forEach((n) => moved.push(n));
        });
        // what was told of a trip that is a copy now is told of the one that counts
        Object.values(ix.copies || {}).forEach((c) => (c.tg_fuel || []).forEach((n) => { if (!n.gone && !expired.has(n.id || n.of)) moved.push(n); }));
        moved.sort((a, b) => (a.odo || 0) - (b.odo || 0));                       // as the refuels, so that each finds its own
        const early = unsettled(car, ix, list);
        const note = async (x, id, why) => {
            const n = { at: now, odo: x.r.odo, lo: x.r.lo, t: x.t };
            if (why) { n.why = why; if (id) n.of = id; } else n.id = id;
            x.e.tg_fuel = (x.e.tg_fuel || []).concat([n]);
            await rs.saveIndex(car);
            log.info('report_queue', why ? { car, trip: x.trip, kind: 'fuel', result: 'skip', why } : { car, trip: x.trip, kind: 'fuel', result: 'queued' });
        };
        for (const x of open.sort((a, b) => a.e.sort - b.e.sort)) {              // a trip's own stay in their order
            if ((x.e.tg_fuel || []).length >= FUEL_NOTES) continue;
            const was = moved.findIndex((n) => Health.sameFuel(n, x.r, x.t));
            if (was >= 0) {
                const m = moved.splice(was, 1)[0];
                m.gone = true;
                await note(x, m.id || m.of, 'same');
            } else if (x.e.tg_before) await note(x, null, 'before');
            else if (!isNum(x.t) || now - x.t > FUEL_DAYS * DAY) await note(x, null, 'old');
            else {
                if (early(x.trip, x.r)) continue;
                const st = await rs.readTgStatus();
                if (!st || st.on !== true) continue;
                const chat = await rs.readTgChat();
                if (!chat || chat.chat_id === null || chat.chat_id === undefined) continue;
                const id = 'fuel-' + car + '-' + x.trip + '-' + ((x.e.tg_fuel || []).length + 1);
                if (!(await rs.inQueue(id)) && !(await wasSent(id))) {
                    const rep = await rs.readReport(car, x.trip), paid = await papers.paid(car, x.trip, x.r).catch(() => null);
                    await rs.enqueue({ id, kind: 'fuel', text: text.fuelMessage(car, x.r, rep ? rep.tz_min : null, { multi: manyCars(), paid, ask: paid ? null : await pay.ask(car, x.r) }), silent: false, created: now });
                }
                await note(x, id);
            }
        }
        // what the old trips' messages said is noted: a refuel that comes later is a new one
        const old = Object.keys(ix.trips).map((id) => ix.trips[id]).filter((e) => e.tg_before && e.basis && e.basis.calc >= HEALTH_CALC && !e.health_wait);
        if (old.length) {
            old.forEach((e) => { delete e.tg_before; });
            await rs.saveIndex(car);
        }
    }

    /**
     * The summary of the week and of the month that ended last (car_sum.js): tg/queue/sum-<car>-w-20261214.json, sum-<car>-m-202611.json,
     * once each: index.json tg_sum { week, month } keeps the last one's key, written after the queue file (a crash in between finds
     * that file, or sent.json). One that the bridge let expire is not told again: the next one comes. Waits for its trips
     * (settled) and while the bridge is off or no chat is bound, within the days it may go in. Never rejects.
     */
    async function summaries(list) {
        if (!dirs.tg) return;
        for (const car of new Set(list.map((v) => v.car))) {
            for (const kind of sums) {
                if (closed) return;
                try { await summaryOf(car, kind, list.filter((v) => v.car === car)); } catch (e) {
                    log.warn('report_queue', { car, kind: 'sum-' + kind, result: 'error', reason: e.code || 'error' });
                }
            }
        }
    }

    async function summaryOf(car, kind, list) {
        const now = cfg.now(), p = sum.ended(kind, now), ix = await rs.index(car);
        if ((ix.tg_sum && ix.tg_sum[kind] === p.key) || !sum.open(p, now)) return;
        const entries = Object.keys(ix.trips).map((trip) => {
            const e = ix.trips[trip];
            return { trip, sort: e.sort || 0, start: e.start, dist_km: e.dist_km, drive_ms: e.drive_ms, engine_ms: e.engine_ms, idle_ms: e.idle_ms };
        });
        if (!sum.driven(p, entries)) return;
        const trips = list.map((v) => {
            const b = basisOf(v), f = failed.get(car + '/' + v.trip);
            return { sort: v.sortKey, counted: sameBasis((ix.trips[v.trip] || {}).basis, b), ready: !!readiness(v, now, waitH), failed: !!f && f.n > 1 };
        });
        // the history: a row still missing before its end would make a hole in the kilometres and the litres
        if (!sum.settled(p, now, trips, entries) || waiting(ix, car, 1).some((id) => (ix.trips[id].sort || 0) < p.t1)) return;
        const st = await rs.readTgStatus();
        if (!st || st.on !== true) return;
        const chat = await rs.readTgChat();
        if (!chat || chat.chat_id === null || chat.chat_id === undefined) return;
        const id = 'sum-' + car + '-' + kind[0] + '-' + p.key, found = await rs.inQueue(id) || await wasSent(id);
        if (!found) {
            const s = sum.numbers(p, entries, (await rs.health(car)).rows);
            await rs.enqueue({ id, kind: 'sum', text: text.summaryMessage(car, s, { multi: manyCars(), price: Price.at(await rs.prices(car), p.t1) }), silent: false, created: now });
        }
        ix.tg_sum = Object.assign({}, ix.tg_sum, { [kind]: p.key });
        await rs.saveIndex(car);
        log.info('report_queue', { car, kind: 'sum-' + kind, result: found ? 'found' : 'queued' });
    }

    /** tg/in/answers.json: /status, /last, /help. */
    async function writeAnswers() {
        if (!dirs.tg) return;
        const cars = await rs.cars();
        const multi = manyCars() || cars.length > 1;
        const states = [];
        let latest = null;
        for (const car of cars) {
            states.push({ car, state: await rs.readState(car) });
            const ix = await rs.index(car);
            Object.keys(ix.trips).forEach((trip) => {
                const e = ix.trips[trip];
                if (!latest || whenOf(e) > latest.sort) latest = { car, trip, sort: whenOf(e) };
            });
        }
        const lastRep = latest ? await rs.readReport(latest.car, latest.trip) : null;
        await rs.writeAnswers({
            v: 1, at: cfg.now(), status: text.status(states, multi), last: lastRep ? text.message(lastRep, { multi }) : X.NONE, help: X.HELP
        });
        answersDone = true;
    }

    /* ---------------- the car's history ---------------- */

    /**
     * The trips whose row health.json still misses: a report of an older calculation, its trip still here (one deleted from
     * the server will never come) and not failed more than `times` in a row.
     */
    function waiting(ix, car, times) {
        return Object.keys(ix.trips).filter((id) => {
            const e = ix.trips[id], key = car + '/' + id, f = failed.get(key);
            return !(e.basis && e.basis.calc >= HEALTH_CALC) && store.index.has(key) && !(f && f.n > times);
        });
    }

    /**
     * How many trips the car's numbers still wait for (car: null, all cars'): those of waiting(), and those that came whole a while ago and have no report
     * at all (from an archive; one that has just ended is not «old»). The pages say it: records, fuel and mileage are not whole until then.
     */
    async function leftOf(car) {
        const cars = car === null ? await rs.cars() : [car], now = cfg.now();
        let n = 0;
        for (const c of cars) n += waiting(await rs.index(c), c, 0).length;
        for (const v of counted()) {
            if ((car !== null && v.car !== car) || !(now - v.received_last > LATE_MS) || failed.has(v.car + '/' + v.trip)) continue;
            if (!(await rs.index(v.car)).trips[v.trip] && readiness(v, now, waitH)) n++;
        }
        return n;
    }

    /**
     * The first of them but this trip. What the history says of any trip after it is not known yet: without this, a trip that
     * ends right after the update would be compared with one of weeks ago. One that failed once is waited for: it may have
     * been a disk that was full for a minute. -> its sort, or Infinity.
     */
    function historyFrom(ix, car, trip) {
        return waiting(ix, car, 1).reduce((at, id) => (id === trip ? at : Math.min(at, ix.trips[id].sort || 0)), Infinity);
    }

    /**
     * The other trips' reports (list: [{ trip, facts }]) after a row came in before them, or after the last row they waited
     * for: where the history says something else of a trip now, its report and its index entry are corrected (warnings,
     * refuel; never a message), and a word of the partner rule from before the history could judge the wheel goes (slow in a
     * list's entry: that rule's words anew, in their place: correctWheels). Reads
     * only the reports that change or waited. The caller saves the index after it, with the mark that
     * its own trip is done: a crash or a failed write in here leaves that trip to be computed, and these corrected, again.
     */
    async function correctOthers(car, ix, rows, list, marks) {
        for (const x of list) {
            const e = ix.trips[x.trip];
            const key = factsKey(x.facts);
            if (!e || !(e.basis && e.basis.calc >= HEALTH_CALC)) continue;
            if (e.health !== key || e.health_wait || x.slow) {
                const r = await rs.readReport(car, x.trip);
                if (r && r.v === 1) {
                    const own = notTyres(r.warnings), was = JSON.stringify(r.warnings);
                    if (x.slow) {
                        const rest = own.filter((w) => w.code !== 'tyre_slow'), i = rest.findIndex((w) => w.code === 'tyre_drop');
                        rest.splice(i < 0 ? rest.length : i, 0, ...x.slow);
                        r.warnings = rest.concat(healthWarns(x.facts));
                    } else {
                        const slow = own.some((w) => w.code === 'tyre_slow') ? Health.walk(Health.upTo(rows, x.trip), undefined, marks) : null;
                        r.warnings = own.filter((w) => w.code !== 'tyre_slow' || !Health.quiet(slow, w.wheel, w.habit)).concat(healthWarns(x.facts));
                    }
                    r.refuels = x.facts ? x.facts.refuels : [];
                    delete r.refuel;
                    if (e.health !== key || e.health_wait || JSON.stringify(r.warnings) !== was) await rs.writeReport(car, x.trip, r);
                    e.warn_n = r.warnings.length;
                }
                e.health = key;
            }
            delete e.health_wait;
        }
    }

    /** What each trip's message said of the tyres (index.json tg_tyres), for car_health.js walk: not one that never arrived. */
    async function saidInMessages(ix) {
        const lost = new Set((await sentList()).filter((x) => x.ok === false).map((x) => x.id));
        return (trip) => { const e = ix.trips[trip]; return e && e.tg_tyres && !(e.queued && lost.has(e.queued.id)) ? e.tg_tyres : undefined; };
    }

    /**
     * The car as it stood at the end of this trip (rows: with its row), and what the messages have said, those of later trips
     * on the same wheels too (this one came late); null while a row before it is still missing.
     */
    async function standing(car, ix, rows, trip, sort, marks) {
        if (sort > historyFrom(ix, car, trip)) return null;
        const said = await saidInMessages(ix), at = Health.walk(Health.upTo(rows, trip), said, marks);
        const next = marks.find((m) => m.at > sort);
        rows.slice(at.n + 1).forEach((r) => { if (!next || r.sort < next.at) Health.note(at.wheels, 'sent', said(r.trip)); });
        return at;
    }

    /** A trip's differences between the wheels of an axle, as it knew them, from its report (tyres.json has the last 20 trips only); null: none. */
    async function deltaOf(car, h) {
        const r = await rs.readReport(car, h.trip), t = r && r.tyres;
        return t && t.delta ? { trip: h.trip, sort: h.sort, delta: t.delta } : null;
    }

    /** The same of the last n trips of these rows that have them, oldest first. */
    async function deltasOf(car, rows, n) {
        const out = [];
        for (let i = rows.length - 1; i >= Math.max(0, rows.length - 3 * C.TH.tyreHist) && out.length < n; i--) { const d = await deltaOf(car, rows[i]); if (d) out.unshift(d); }
        return out;
    }

    /** The partner rule's words for a trip (report_calc.js warnings): only of the wheels that the history (at) leaves to it. */
    const slowWords = (wheels, byHabit) => C.warnings(null, {}, wheels, null, byHabit).map((w) => Object.assign({}, w, { text: X.warnText(w) }));

    /**
     * After a press on «Сменил колёса» or «Отменить» (wheels.json todo: the place from which on the wheels are others): the
     * reports of the trips from there on, corrected: the history's warnings and the partner rule's. Never a message. todo
     * goes last: after a crash or a failed write the next sweep does it again.
     */
    async function correctWheels(car) {
        const { marks, todo } = await rs.wheels(car);
        if (todo === null) return;
        const ix = await rs.index(car), rows = (await rs.health(car)).rows, known = historyFrom(ix, car, null);
        const facts = Health.walk(rows, undefined, marks).facts, from = rows.findIndex((h) => h.sort >= todo);
        if (from >= 0) {
            const list = [];
            let hist = await deltasOf(car, rows.slice(0, from), C.TH.tyreHist);
            for (const h of rows.slice(from)) {
                if (h.sort > known) break;                  // these are corrected once the rows before them are there
                const d = await deltaOf(car, h);
                let slow = [];
                if (d) {
                    hist = hist.concat([d]).slice(-C.TH.tyreHist);
                    const mine = Health.since(hist, marks, h.sort), byHabit = (w) => C.habitOf(mine, h.sort, w) !== null, low = C.slowWheels(mine, h.sort);
                    const at = low.length ? Health.walk(Health.upTo(rows, h.trip), undefined, marks) : null;
                    slow = slowWords(low.filter((w) => !Health.quiet(at, w, byHabit(w))), byHabit);
                }
                list.push({ trip: h.trip, facts: facts.get(h.trip), slow });
            }
            await correctOthers(car, ix, rows, list, marks);
            await rs.saveIndex(car);
        }
        await rs.saveWheels(car, marks, null);
        if (from >= 0) { try { await writeAnswers(); } catch (e) { log.warn('report_answers', { reason: e.code || 'error' }); } }
    }

    /** Every trip of the car, by id: its place in the history (sort), those deleted from the server too. */
    async function sortsOf(car, rows) {
        const out = new Map(), ix = await rs.index(car);
        counted().forEach((v) => { if (v.car === car) out.set(v.trip, v.sortKey); });
        Object.keys(ix.trips).forEach((id) => { if (isNum(ix.trips[id].sort)) out.set(id, ix.trips[id].sort); });
        rows.forEach((h) => out.set(h.trip, h.sort));
        return out;
    }

    /* ---------------- copies ---------------- */

    /**
     * A trip that is a copy now, but had its report while it was alone: out of the history, the records and the sums. What was told of it stays
     * in index.json copies (basis, queued, tg_*). The trips next to it are computed again, quietly, as after a deleted one (keep_job.js wipeTrip):
     * that makes the records, the state and what the history says anew. The index goes last: after a crash all of it is done again.
     */
    async function setAside(car, trip) {
        const ix = await rs.index(car), e = ix.trips[trip];
        if (!e) return;
        const rows = (await rs.health(car)).rows, tyres = await rs.tyres(car);
        if (rows.some((h) => h.trip === trip)) await rs.saveHealth(car, rows.filter((h) => h.trip !== trip));
        await rs.dropOlder(car, trip);
        if (tyres.some((h) => h.trip === trip)) await rs.saveTyres(car, tyres.filter((h) => h.trip !== trip));
        const trips = Object.assign({}, ix.trips), sort = (id) => trips[id].sort || 0;
        delete trips[trip];
        const left = Object.keys(trips).filter((id) => trips[id].basis && store.index.has(car + '/' + id)).sort((a, b) => sort(a) - sort(b));
        const near = left.filter((id) => sort(id) <= (e.sort || 0)).pop() || left[0];
        new Set(left.length ? [near, left[left.length - 1]] : []).forEach((id) => { trips[id] = Object.assign({}, trips[id], { basis: Object.assign({}, trips[id].basis, { calc: 0 }) }); });
        await rs.saveRecords(car, recordsOf(car, { trips }, cfg.now()));
        ix.copies = Object.assign({}, ix.copies, { [trip]: { basis: e.basis, queued: e.queued, tg_skip: e.tg_skip, tg_tyres: e.tg_tyres, tg_fuel: e.tg_fuel, tg_before: e.tg_before || saidBefore(e) || undefined } });
        ix.trips = trips;
        await rs.saveIndex(car);
        await rs.dropReport(car, trip);
        answersDone = false;
        log.info('report', { car, trip, result: 'copy' });
    }

    /* ---------------- one report ---------------- */

    /** Computes the report of one trip (when it is done). -> 'new' | 'update' | null. */
    async function compute(car, trip) {
        const t0 = Date.now();
        const t = await store.getTrip(car, trip);
        if (!t || !t.segs.length || store.copyOf(car, trip)) return null;
        const v = T.tripView(t);
        const now = cfg.now();
        const complete = readiness(v, now, waitH);
        if (!complete) return null;
        const basis = basisOf(v);
        const calc = new C.TripCalc();
        await T.eachSegment(t, (seq) => store.readSegGz(car, trip, seq), cfg.unzipMax, (p, e, off) => { calc.segment(p, e, off); });
        const res = calc.finish();
        // a segment whose meta.runs was refused (rec_format's meta/runs warning): its rows were searched instead
        if (res.runs_bad.length) log.warn('report_runs', { car, trip, seq: res.runs_bad[0], n: res.runs_bad.length, why: 'meta_runs' });
        const ix = await rs.index(car);
        // a trip that was a copy and is counted again (the longer one was deleted): what was told of it still is
        const prev = ix.trips[trip] || (ix.copies || {})[trip] || null;
        // the same drive was told of already, by a copy of this trip
        const told = prev ? null : Object.keys(ix.copies || {}).filter((id) => store.copyOf(car, id) === trip).map((id) => ix.copies[id]).find((c) => c.queued) || null;
        const sort = v.sortKey;
        const marks = (await rs.wheels(car)).marks;
        // tyres: this trip in the history (by time), then the rules
        const tyres = await rs.tyres(car), own = res.tyres.delta ? [{ trip, sort, med: res.tyres.med, delta: res.tyres.delta }] : [];
        const hist = tyres.filter((h) => h.trip !== trip).concat(own).sort((a, b) => a.sort - b.sort).slice(-C.TH.tyreHist);
        // the car's history: this trip's row in its place, then what it says of this trip and of the later ones. Written
        // first: the index entry is what marks the trip done, and a trip done without its row would never get one
        const kept = await rs.health(car);
        if (kept.why) {
            log.warn('report_health', { car, why: kept.why, n: kept.rows.length, msg: 'health.json made again from the reports' });
            if (kept.why !== 'missing') await rs.setHealthAside(car);
        }
        const rows = Health.put(kept.rows, Health.rowOf(trip, sort, v.start, v.end, res.health));
        await rs.growHealth(car, rows, trip);
        const said = Health.walk(rows, undefined, marks).facts, known = historyFrom(ix, car, trip);
        const facts = sort > known ? undefined : said.get(trip);
        const waits = (h) => { const e = ix.trips[h.trip]; return !!(e && e.health_wait); };       // computed before the rows it needed
        // (the last one before with a refuel too: a gauge still climbing in this trip adds to its litres)
        const last = rows.slice(0, rows.findIndex((h) => h.trip === trip)).reverse().find((h) => (said.get(h.trip) || { refuels: [] }).refuels.length);
        const others = rows.filter((h) => h.trip !== trip && h.sort <= known && (h.sort >= sort || h === last || waits(h))).map((h) => ({ trip: h.trip, facts: said.get(h.trip) }));
        const at = await standing(car, ix, rows, trip, sort, marks);
        // the partner rule: only for a wheel that this history leaves to it, and only over the trips on the same wheels
        // (tyres.json has the newest 20: an older trip, made again or late, finds too few before it there, so the reports are read)
        const short = tyres.length >= C.TH.tyreHist && hist.filter((h) => h.sort < sort).length < C.TH.tyreHist - 1;
        const near = own.length && short ? (await deltasOf(car, Health.upTo(rows, trip).slice(0, -1), C.TH.tyreHist - 1)).concat(own) : hist;
        const mine = Health.since(near, marks, sort);
        const byHabit = (w) => C.habitOf(mine, sort, w) !== null;
        const slow = res.tyres.delta ? C.slowWheels(mine, sort).filter((w) => !at || !Health.quiet(at, w, byHabit(w))) : [];
        const drop = C.dropWheels(res.tyres);
        const warnings = C.warnings(v, res, slow, drop, byHabit).map((w) => Object.assign({}, w, { text: X.warnText(w) })).concat(healthWarns(facts));
        // the best runs, and the records this trip set (against the car's earlier trips, in C.cmpRuns order: the car's
        // own times before the rows' search, then the faster)
        const best = {};
        C.KINDS.forEach((k) => { best[k] = C.bestRun(res.runs, k, false); });
        const records = C.KINDS.filter((k) => {
            const b = C.bestRun(res.runs, k, true);
            if (!b) return false;
            let before = null;
            Object.keys(ix.trips).forEach((id) => {
                const e = ix.trips[id];
                if (id === trip || !((e.sort || 0) < sort)) return;
                (e.runs || []).forEach((r) => { if (r && r.kind === k && r.quality === 'ok' && (before === null || C.cmpRuns(r, before) < 0)) before = r; });
            });
            return before === null || C.cmpRuns(b, before) < 0;
        });
        const mx = v.max || {}, mn = v.min || {};
        const distKm = Math.round(v.dist_m / 10) / 100;
        const gLat = [mx.g_lat, mn.g_lat].filter(isNum).map(Math.abs);
        const val = (x) => (isNum(x) ? x : null);
        const report = {
            v: 1, car, trip, basis, complete, computed_at: now,
            start: v.start, end: v.end, time_known: v.timeKnown, tz_min: isNum(t.tz_min) ? t.tz_min : null,
            duration_ms: v.duration_ms, drive_ms: v.moving_ms, dist_km: distKm, dist_src: v.dist_src,
            avg_kmh: v.moving_ms > 0 ? Math.round(distKm / (v.moving_ms / HOUR) * 10) / 10 : null,
            max_kmh: val(mx.speed_kmh),
            runs: res.runs, runs_n: res.runs_n, dropped: res.dropped, runs_bad: res.runs_bad.length, best, records,
            temps: {
                oil_max: val(mx.oil_temp_c), coolant_max: val(mx.coolant_temp_c), gearbox_max: val(mx.gearbox_oil_temp_c),
                intake_max: val(mx.intake_temp_c), ambient_min: val(mn.ambient_temp_c), ambient_max: val(mx.ambient_temp_c)
            },
            tyres: res.tyres,
            state_end: Object.assign({ at: v.end, tz_min: isNum(t.tz_min) ? t.tz_min : null }, res.last),
            cold_ms: res.cold_ms,
            modes: res.modes,
            engine_ms: res.engine_ms, idle_ms: res.idle_ms,
            health: res.health,
            warnings,
            refuels: facts ? facts.refuels : [],
            lost: v.lost, missing: v.missing,
            queued: prev && prev.queued ? prev.queued : told ? { at: told.queued.at, copy: true } : null,
            tg_skip: prev && prev.queued ? null : (prev ? prev.tg_skip || null : null)
        };
        // the message: once per trip, never again (a later recompute keeps the mark). A report made again only because the
        // calculation changed (the same segments) sends none at all: whatever kept its message back then still stands
        // ('bridge_off' aside, which requeue() looks after)
        let tgTyres = prev && prev.tg_tyres ? prev.tg_tyres : told ? told.tg_tyres : undefined;
        if (!report.queued && !(prev && sameSegs(prev.basis, basis))) {
            try {
                const due = at ? Health.due(at) : null;
                const q = await maybeQueue(report, v, due && due.warnings);
                report.queued = q.queued;
                report.tg_skip = q.skip;
                if (q.queued && !q.found && due && due.said) tgTyres = due.said;
                // found, and no entry: a run before this one queued it and got no further. Its report says what the message said
                // of the tyres; without one that is not known, and the next message says it again
                if (q.found && !prev) tgTyres = (await rs.readReport(car, trip) || {}).tg_tyres;
            } catch (e) {
                report.tg_skip = 'error';
                log.warn('report_queue', { car, trip, result: 'error', reason: e.code || 'error' });
            }
        }
        report.tg_tyres = tgTyres;
        await rs.writeReport(car, trip, report);
        await correctOthers(car, ix, rows, others, marks);
        const entry = {
            basis, at: now, queued: report.queued, tg_skip: report.tg_skip, sort, start: v.start, end: v.end, complete,
            dist_km: distKm, drive_ms: v.moving_ms, engine_ms: res.engine_ms, idle_ms: res.idle_ms, duration_ms: v.duration_ms, max_kmh: report.max_kmh,
            g_lat: gLat.length ? Math.max.apply(null, gLat) : null, g_brake: isNum(mn.g_long) ? mn.g_long : null,
            runs: indexRuns(res.runs), runs_n: res.runs_n, warn_n: warnings.length, health: factsKey(facts),
            health_wait: sort > known ? true : undefined, tg_tyres: tgTyres,
            tg_fuel: prev ? prev.tg_fuel : undefined,
            tg_before: prev && (prev.tg_before || saidBefore(prev)) ? true : undefined       // until fuelNotes has noted it
        };
        await rs.saveTyres(car, hist);
        await rs.saveRecords(car, recordsOf(car, { trips: Object.assign({}, ix.trips, { [trip]: entry }) }, now));
        const latest = Object.keys(ix.trips).every((id) => id === trip || !(whenOf(ix.trips[id]) > sort));
        if (latest) await rs.saveState(car, Object.assign({ car, trip }, report.state_end));
        // last, in memory too: the entry marks the trip done, and what is not written by then never would be
        ix.trips[trip] = entry;
        if (ix.copies) delete ix.copies[trip];
        await rs.saveIndex(car);
        try { await writeAnswers(); } catch (e) { log.warn('report_answers', { reason: e.code || 'error' }); }
        log.info('report', {
            car, trip, result: prev ? 'update' : 'new', complete, ms: Date.now() - t0, segs: res.segs, rows: res.rows,
            runs: res.runs_n, runs_car: res.runs.filter((r) => r.source === 'car').length, warn_n: warnings.length
        });
        return prev ? 'update' : 'new';
    }

    /**
     * A report whose message was skipped because the bridge was off ('bridge_off'), now that it is on and a chat is
     * bound: the message after all, if the trip is still younger than a day (the bridge may come up late: review O-4 of
     * 17.12.2026). No chat yet: tried again at the next sweep, quietly. -> true when the report changed.
     */
    async function requeue(v) {
        const chat = await rs.readTgChat();
        if (!chat || chat.chat_id === null || chat.chat_id === undefined) return false;
        const r = await rs.readReport(v.car, v.trip);
        if (!r || r.queued || r.tg_skip !== 'bridge_off') return false;
        const ix = await rs.index(v.car), e = ix.trips[v.trip];
        const rows = (await rs.health(v.car)).rows;
        const at = e && rows.some((h) => h.trip === v.trip) ? await standing(v.car, ix, rows, v.trip, e.sort || 0, (await rs.wheels(v.car)).marks) : null;
        const due = at ? Health.due(at) : null;
        const q = await maybeQueue(r, v, due && due.warnings);
        if (q.skip === 'bridge_off' || q.skip === 'no_chat' || q.skip === 'no_dir') return false;
        r.queued = q.queued;
        r.tg_skip = q.skip;
        await rs.writeReport(v.car, v.trip, r);
        if (e) {
            e.queued = q.queued;
            e.tg_skip = q.skip;
            if (q.queued && !q.found && due && due.said) e.tg_tyres = due.said;
            await rs.saveIndex(v.car);
        }
        return true;
    }

    /**
     * One pass of the timer: the finished trips without an up-to-date report, as many as the time allows. Reports of a calculation
     * that found other runs (basis.calc below RUNS_CALC) go first, oldest first, before any other trip: a report's
     * records are judged against the earlier trips' runs in index.json, and such a calculation ranks them otherwise
     * (0.31.0 kept no source, so the car's own 4.80 stood there as the rows' 4.23 and a newer 5.10 of the car's beat
     * it: review S-1 of 17.12.2026). Then the trips that ended within a day (their message is waiting), then the rest,
     * each oldest first. A report of calculation 2 to 5 has the same runs as 6 (only the modes, the car's history and the
     * idling are new), so it waits with the rest: a trip that ends after the update is not held back by every older report (its
     * message neither); what the history says of it comes once theirs are done (historyFrom, correctOthers).
     */
    async function sweep() {
        const d = await ensureDirs();
        if (!d.rep) return { done: 0, left: 0 };
        // a car whose index cannot be read now waits, the others do not; an index that did not get to the disk goes there first
        const cannot = new Set();
        for (const car of new Set((await rs.cars()).concat(store.list().map((v) => v.car)))) {
            try { await rs.index(car); if (rs.unsaved.has(car)) await serial(() => rs.saveIndex(car)); } catch (e) {
                if (!rs.unsaved.has(car)) cannot.add(car);
                log.warn('report', { car, result: 'error', reason: 'index ' + (e.code || 'error') });
            }
        }
        // a press on «Сменил колёса» whose corrections a crash or a full disk cut short
        for (const car of await rs.cars()) {
            try { await serial(() => correctWheels(car)); } catch (e) { log.warn('wheels', { car, result: 'error', reason: e.code || 'error' }); }
        }
        for (const v of store.list()) {
            if (!v.copy || cannot.has(v.car) || !(await rs.index(v.car)).trips[v.trip]) continue;
            try { await serial(() => (store.copyOf(v.car, v.trip) ? setAside(v.car, v.trip) : null)); } catch (e) { log.warn('report', { car: v.car, trip: v.trip, result: 'error', reason: e.code || 'error' }); }
        }
        const now = cfg.now();
        const older = [], fresh = [], old = [], again = [];
        let bridgeOn = null;
        for (const v of counted()) {
            if (cannot.has(v.car) || !readiness(v, now, waitH)) continue;
            const b = basisOf(v);
            const key = v.car + '/' + v.trip;
            const f = failed.get(key);
            if (f && sameBasis(f.basis, b) && now - f.at < RETRY_MS) continue;
            const ix = await rs.index(v.car);
            const e = ix.trips[v.trip];
            const end = isNum(v.end) ? v.end : v.received_last;
            // a report from before 0.50.0 of a trip whose clock ran years ahead: it stands before all others (trips.js clockOk)
            const ahead = e && e.sort > now + DAY && v.sortKey < e.sort;
            if (e && sameBasis(e.basis, b) && !ahead) {
                if (e.tg_skip === 'bridge_off' && !e.queued && isNum(end) && now - end <= DAY && d.tg) {
                    if (bridgeOn === null) { const bs = await rs.readTgStatus(); bridgeOn = !!(bs && bs.on === true); }
                    if (bridgeOn) again.push(v);
                }
                continue;
            }
            if (e && !(e.basis && e.basis.calc >= RUNS_CALC)) older.push(v);
            else (isNum(end) && now - end <= DAY ? fresh : old).push(v);
        }
        for (const v of again.sort((a, b) => a.sortKey - b.sortKey)) {          // by time: what the first says of the tyres the next need not
            if (closed) break;
            try { await serial(() => requeue(v)); } catch (e) { log.warn('report_queue', { car: v.car, trip: v.trip, result: 'error', reason: e.code || 'error' }); }
        }
        const byTime = (a, b) => a.sortKey - b.sortKey;
        const all = older.sort(byTime).concat(fresh.sort(byTime), old.sort(byTime));
        const t0 = Date.now();
        let done = 0, gone = 0, spent = 0;
        for (const v of all) {
            if (closed || gone >= batch || (gone && Date.now() - t0 > workMs)) break;
            if (gone++) await new Promise((r) => { setTimeout(r, Math.min(REST_MS, Math.max(5, spent / 2))); });
            await ctx.filesCounted;         // (keep_web.js: «Данные» counts its files now; null else)
            if (closed) break;
            const key = v.car + '/' + v.trip, t1 = Date.now();
            try {
                if (await serial(() => compute(v.car, v.trip))) done++;
                failed.delete(key);
            } catch (e) {
                failed.set(key, { basis: basisOf(v), at: cfg.now(), n: (failed.has(key) ? failed.get(key).n : 0) + 1 });
                log.error('report', { car: v.car, trip: v.trip, result: 'error', msg: String(e && (e.code || e.message) || e) });
            }
            spent = Date.now() - t1;
        }
        if (!closed) await serial(() => papers.sweep());
        await serial(() => fuelNotes(counted()));
        if (!closed) await serial(() => pay.step());
        if (!closed) await serial(() => pay.refresh()).catch((e) => log.warn('report_price', { result: 'error', reason: e.code || 'error' }));
        await serial(() => summaries(counted()));
        if (!closed) dtc.refresh();          // (not waited for: only looks, or makes its index beside the sweep)
        if (!closed) await serial(() => bmw.step()).catch((e) => log.warn('bmw_warn', { result: 'error', reason: e.code || 'error' }));
        if (!closed) await serial(() => table.step());
        if (!answersDone && d.tg) { try { await writeAnswers(); } catch (e) { /* the next pass */ } }
        const left = all.length - gone;
        if (left) log.info('report_sweep', { n: done, left });
        return { done, left };
    }

    function schedule(ms) {
        if (closed) return;
        timer = setTimeout(() => {
            timer = null;
            running = sweep().catch((e) => log.error('report_sweep', { msg: String(e && (e.code || e.message) || e) }))
                .then((r) => { running = null; schedule(r && r.left ? Math.min(REST_MS, sweepMs) : sweepMs); });
        }, ms);
        if (timer.unref) timer.unref();
    }

    /** The owner waits for his answer: a look at the bridge's files every few seconds, their reading only when they are other ones. */
    async function priceLook() {
        if (!closed && await pay.changed()) await serial(() => (closed ? null : pay.step()));
        if (!closed && await papers.changed()) await serial(() => (closed ? null : papers.step()));
    }
    function schedulePrices() {
        if (closed) return;
        priceTimer = setTimeout(() => { priceLook().catch(() => {}).then(schedulePrices); }, priceMs);
        if (priceTimer.unref) priceTimer.unref();
    }

    /* ---------------- «Сменил колёса» ---------------- */

    /**
     * before: '' now, after the last trip; or a trip's id: right before it. -> the message's code. A place before the mark pressed
     * last, while that one can be taken back, moves it: «now» was pressed when the first trips on the new wheels were not here yet.
     */
    async function markWheels(car, before) {
        const trips = await sortsOf(car, (await rs.health(car)).rows), now = cfg.now();
        if (before && !trips.has(before)) return 'notrip';
        const sorts = Array.from(trips.values());
        // now: after a trip of a car whose clock is ahead too
        const at = before ? trips.get(before) : sorts.reduce((a, s) => Math.max(a, s + 1), now);
        const w = await rs.wheels(car), last = before ? Health.lastSet(w.marks) : null;
        const moved = last !== null && last.at > at && now - last.set <= Health.TH.undoMs ? last : null;
        const marks = Health.mark(w.marks.filter((m) => m !== moved), at, now, sorts);
        if (marks.length > Health.TH.marks && marks.length > w.marks.length) return 'wheelsfull';
        await rs.saveWheels(car, marks, w.todo === null ? at : Math.min(at, w.todo));
        log.info('wheels', { car, kind: before ? 'before' : 'now', result: 'ok', n: marks.length });
        return 'wheels';
    }

    /** set: which mark (the pages send it): only the one pressed last goes, so a button pressed twice takes one. */
    async function unmarkWheels(car, set) {
        const w = await rs.wheels(car), last = Health.lastSet(w.marks);
        if (last === null || (set && set !== String(last.set))) return 'nomark';
        const marks = w.marks.filter((m) => m !== last);
        await rs.saveWheels(car, marks, w.todo === null ? last.at : Math.min(last.at, w.todo));
        log.info('wheels', { car, kind: 'undo', result: 'ok', n: marks.length });
        return 'undo';
    }

    /** POST /car/wheels (car, before) and /car/wheels-undo (car, set). The mark is written first: the corrections may be done by the next sweep. */
    async function wheelsAction(req, res, name, form) {
        const asked = String(form.get('car') || ''), car = (await rs.cars()).indexOf(asked) >= 0 ? asked : null;
        const back = (m) => H.redirect(res, '/car?' + (car === null ? '' : 'car=' + car + '&') + 'm=' + m);
        if (car === null) return back('nocar');
        if (!(await ensureDirs()).rep) return back('norep');
        const failure = (e) => log.warn('wheels', { car, result: 'error', reason: e.code || 'error' });
        return serial(async () => {
            let code = 'error';
            try { code = name === 'wheels' ? await markWheels(car, String(form.get('before') || '')) : await unmarkWheels(car, String(form.get('set') || '')); } catch (e) { failure(e); }
            if (code === 'wheels' || code === 'undo') await correctWheels(car).catch(failure);
            return back(code);
        });
    }

    /* ---------------- «Документы» ---------------- */

    /** POST /papers/delete (id). */
    async function papersAction(req, res, name, form) {
        const back = (m) => H.redirect(res, '/papers?m=' + m), id = String(form.get('id') || '');
        const d = await ensureDirs();
        return d.rep && d.tg ? back((await serial(() => papers.remove(id))).code) : back('norep');
    }

    /**
     * What the phone app changes of a paper (app_web.js), each in the one queue: { status: 200, paper? } or { status, error, retry, after, field?, paper? }.
     * A paper is as data.appPaper has it.
     */
    const change = (fn) => async (...a) => {
        const d = await ensureDirs();
        if (!d.rep || !d.tg) return Ups.no('not_ready');
        return serial(async () => {
            try { return await fn(...a); } catch (e) {
                log.warn('report_papers', { result: 'error', reason: e.code || 'error' });
                return Ups.no(e.code === 'papers_full' ? 'storage_full' : 'internal');
            }
        });
    };
    const appChange = {
        ok: change(async (ids, revs) => { await papers.confirm(ids, revs); return { status: 200 }; }),
        set: change(async (id, rev, set) => {
            const r = await papers.edit(id, rev, set);
            if (r === 'nopaper') return Ups.no('no_paper');
            if (r.bad !== undefined) return Ups.no('bad_value', { field: r.bad });
            const paper = await pages.data.appPaper(id);
            return r === 'saved' ? { status: 200, paper, health: paper.table } : Ups.no('changed', { paper });
        }),
        remove: change(async (id) => { const r = await papers.remove(id); return r.code === 'error' ? Ups.no('internal') : Object.assign({ status: 200, gone: r.code === 'deleted', health: r.table }, r.left ? { left: r.left } : {}); }),
        // how to talk to him and what is remembered (me.js), in the same queue as what is learnt of a thing said; body: undefined to look only
        me: change(async (body) => {
            const now = cfg.now(), was = await rs.readMe(now), r = body === undefined ? { state: was } : Me.change(was, body, now);
            if (!r.state) return Ups.no('bad_value', r.bad ? { field: r.bad } : {});
            if (ups.less(was, r.state)) await ups.forgot(was, r.state);
            if (body && body.forget === 'all') await rs.forgetMe(null, true);        // (a list that broke: he sees none of its lines, they are there all the same)
            if (r.state !== was) await rs.saveMe(r.state);
            return { status: 200, me: Me.shape(r.state) };
        })
    };

    /* ---------------- what he says aloud of the intervals ---------------- */

    // the intervals that he says aloud, and what the cars are called for that: by the card
    const spoken = Terms.make({
        log, rs, newestCar, intervals: (car, x) => table.intervals(car, x),
        names: async (car) => { const c = (await table.count(car)).answer.card; return c ? [c.title].concat(c.values ? [c.values.make, c.values.model, c.values.series] : []) : []; }
    });

    /* ---------------- the table of the car's state ---------------- */

    /** GET .../health: the car asked for, else the one that drove last. */
    async function health(want) {
        return (await table.count((await rs.cars()).indexOf(want) >= 0 ? want : await newestCar())).answer;
    }
    /**
     * POST .../health/mark (kind 'mark') and .../car/card ('card') -> { status, body } or a refusal as Ups.no. Without a car: the only one; two or more: the one whose table was shown to him last (seen: app_web.js
     * knows it of a phone), when the number he sends can be of it; else 422, field car. A car that is named and is not there gets no other one's marks. (What he says aloud of the intervals comes with the bridge's jobs: report_terms.js.)
     */
    /** Can what he sends be about this car's table? Its number is never ahead of the table's. */
    async function canBe(kind, car, body) {
        const t = (await table.count(car)).answer, n = kind === 'card' ? t.card && t.card.rev : t.rev;
        return !body || !isNum(body.rev) || body.rev <= n;
    }
    const change1 = (kind, fn) => async function (want, body, seen) {
        if (!(await ensureDirs()).rep) return Ups.no('not_ready');
        return serial(async () => {
            const cars = await rs.cars(), one = want || (cars.length > 1 ? seen : await newestCar()), car = cars.indexOf(one) >= 0 ? one : null;
            // (which one, only he knows: the one that drove last may be another by now)
            if (!want && cars.length > 1 && (car === null || !(await canBe(kind, car, body)))) return { status: 422, body: { ok: false, error: 'bad_value', retry: 'never', field: 'car', text: 'Машин две или больше: выберите, о какой речь' } };
            if (car === null) return { status: 404, error: 'no_reports', retry: 'later', after: 3600 };
            try { return await fn(car, body); } catch (e) {
                log.warn('health', { kind, result: 'error', reason: e.code || 'error' });
                return Ups.no('internal');
            }
        });
    };
    const healthMark = change1('mark', (car, body) => table.mark(car, body)), carCard = change1('card', (car, body) => table.card(car, body));

    /** GET /ui/papers/<file>: a page of a paper as he sent it. A stranger's file: nothing in it may run, a PDF is only for saving, and the browser keeps no copy (it would outlive the login). */
    async function paperPage(req, res, name) {
        const f = await rs.openPage(name);
        if (!f) return ctx.ui.notFound(res);
        const h = { 'content-type': PAGE_TYPES[f.ext], 'content-length': String(f.size), 'content-security-policy': "default-src 'none'; sandbox" };
        if (f.ext === 'pdf') h['content-disposition'] = 'attachment; filename="' + name + '"';
        res.writeHead(200, H.headers(h));
        return pipeline(f.fh.createReadStream({ end: Math.max(0, f.size - 1) }), res).catch(() => {});         // he closed the page
    }

    /** The newest odometer of a car: { km, at }, or null. */
    async function odo(car) {
        const rows = await rs.health(car).then((h) => h.rows, () => []), d = rows.filter((r) => isNum(r.odo1) && isNum(r.end)).sort((a, b) => b.end - a.end)[0];
        return d ? { km: Math.round(d.odo1), at: d.end } : null;
    }

    /* ---------------- Telegram: the owner's actions ---------------- */

    async function control() {
        const c = await rs.readControl();
        return c && typeof c === 'object' ? c : { bind: null, unbind_n: 0, test_n: 0 };
    }

    /** The binding code shown on /tg while it is valid. */
    function code() {
        return mem && cfg.now() < mem.exp ? mem : null;
    }

    /** Everybody out (logins.js): the chat, which the bridge tells so, and a code that waits. Rejects when it could not be written. */
    async function closeChat() {
        const d = await ensureDirs(), chat = await rs.readTgChat();
        if (!d.tg) { if (chat && isNum(chat.chat_id)) throw Object.assign(new Error('tg'), { code: 'nodir' }); mem = null; return; }
        const c = await control(), bst = await rs.readTgState(), n = bst && bst.applied && isNum(bst.applied.unbind_n) ? bst.applied.unbind_n : 0;
        mem = null;
        c.unbind_n = Math.max(isNum(c.unbind_n) ? c.unbind_n : 0, n) + 1;
        c.unbind_why = 'closed';
        c.bind = null;
        await rs.writeControl(c);
        log.info('tg_action', { kind: 'closed', n: c.unbind_n });
    }

    async function action(req, res, name) {
        const d = await ensureDirs();
        if (!d.tg) return H.redirect(res, '/tg?m=nodir');
        const now = cfg.now();
        const c = await control();
        // the counters only grow, even when control.json was lost: the bridge's state.json says what it applied
        const bst = await rs.readTgState();
        const ap = bst && bst.applied && typeof bst.applied === 'object' ? bst.applied : {};
        const next = (mine, theirs) => Math.max(isNum(mine) ? mine : 0, isNum(theirs) ? theirs : 0) + 1;
        try {
            if (name === 'code') {
                const n = next(c.bind && c.bind.n, ap.bind_n);
                const k = String(crypto.randomInt(0, 100000000)).padStart(8, '0');
                c.bind = { code_sha256: crypto.createHash('sha256').update(k).digest('hex'), exp: now + CODE_MS, n };
                await rs.writeControl(c);
                mem = { code: k, n, exp: now + CODE_MS };
                log.info('tg_action', { kind: 'code', n });
                return H.redirect(res, '/tg?m=code');
            }
            if (name === 'unbind') {
                c.unbind_n = next(c.unbind_n, ap.unbind_n);
                delete c.unbind_why;
                await rs.writeControl(c);
                mem = null;
                log.info('tg_action', { kind: 'unbind', n: c.unbind_n });
                return H.redirect(res, '/tg?m=unbind');
            }
            if (name === 'test') {
                const chat = await rs.readTgChat();
                if (!chat || chat.chat_id === null || chat.chat_id === undefined) return H.redirect(res, '/tg?m=nochat');
                c.test_n = next(c.test_n, ap.test_n);
                await rs.writeControl(c);
                await rs.enqueue({ id: 'test-' + c.test_n, kind: 'test', text: 'Проверка: бот работает.', silent: false, created: now });
                log.info('tg_action', { kind: 'test', n: c.test_n });
                return H.redirect(res, '/tg?m=test');
            }
        } catch (e) {
            log.warn('tg_action', { kind: name, result: 'error', reason: e.code || 'error' });
            return H.redirect(res, '/tg?m=error');
        }
        return ctx.ui.notFound(res);
    }

    const pages = P.make({ cfg, store, rs, text, ui: ctx.ui, waitH, readiness, basisOf, sameBasis, sameSegs, leftOf, sortsOf, newestCar, papers, ups, code, control, dirsOk: () => dirs, bmw, health });

    if (typeof cfg.reportHook === 'function') cfg.reportHook({ sweep, priceLook, table, compute, rs, readiness, basisOf, code: () => mem, writeAnswers, bmw, dtc, carFaults });

    return {
        name: 'reports',
        features: { car: ['faults.1'] },
        api: carFaults.api,
        page(p) {
            if (p === '/car') return pages.car;
            if (p === '/car/health') return pages.health;
            if (p === '/papers') return pages.papers;
            if (p === '/records') return pages.records;
            if (p === '/tg') return pages.tg;
            const m = /^\/ui\/papers\/([^/]+)$/.exec(p);
            return m ? (req, res) => paperPage(req, res, m[1]) : null;
        },
        actions: [
            { prefix: '/tg/', names: ['code', 'unbind', 'test'], run: (req, res, name) => action(req, res, name) },
            { prefix: '/car/', names: ['wheels', 'wheels-undo'], run: wheelsAction },
            { prefix: '/papers/', names: ['delete'], run: papersAction },
            // (one press at a time, and never while a sweep decides a warning: the same queue)
            { prefix: '/bmw/', back: '/car', names: ['connect', 'disconnect', 'refresh'], run: (req, res, name) => serial(() => bmw.action(req, res, name)) }
        ],
        nav: [{ href: '/car', label: 'Состояние' }, { href: '/papers', label: 'Документы' }, { href: '/records', label: 'Рекорды' }, { href: '/tg', label: 'Telegram' }],
        tripBox: (car, trip, view) => pages.tripBox(car, trip, view),
        // the same as data for the new page (lib/ui_web.js), and for the phone app (lib/app_web.js); up: the app's alone
        data: Object.assign({}, pages.data, { counting: leftOf, page: paperPage, odo, health, healthMark, carCard, carIds: () => rs.cars(), askedOf: (car) => table.askedOf(car), faults: (car) => bmw.faults(car), up: { known: ups.known, state: ups.state, page: ups.page, send: ups.send, say: ups.say, said: ups.said, sayState: ups.sayState, rows: ups.rows, phones: ups.phones }, change: appChange }),
        closeChat,
        async start() { schedule(firstMs); schedulePrices(); dtc.refresh(); },
        async close() {
            closed = true;
            if (timer) { clearTimeout(timer); timer = null; }
            if (priceTimer) { clearTimeout(priceTimer); priceTimer = null; }
            if (running) await running;
            await tail;                      // a button's work, a price's
            await carFaults.close();
            await dtc.close();
        }
    };
}

module.exports = { make, readiness, basisOf, sameBasis, sameSegs, recordsOf, indexRuns, LOG_FIELDS, REFUSED, CALC, RUNS_CALC, HEALTH_CALC };
