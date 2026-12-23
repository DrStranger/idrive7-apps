'use strict';
/**
 * report_web.js - the receiver's module of trip reports (server/REPORTS.md; loaded by receiver.js MODULE_FILES):
 *
 *   - the sweep: a timer (first after cfg.reportFirstMs = 2 min, then every cfg.reportSweepMs = 1 min) finds the
 *     finished trips (the last segment came and no seq is missing, or nothing came for RECV_REPORT_WAIT_H hours) whose
 *     report is missing or out of date, and computes at most cfg.reportBatch (3) of them, one at a time, streaming
 *     segment by segment (report_calc.js). Reports whose calculation found other runs (below RUNS_CALC) go first,
 *     oldest first (sweep); then the trips that ended within a day (their message is waiting), then the older ones,
 *     each oldest first; a report of calculation 2 to 4 (its runs are the same) waits with these by its trip's end. A trip
 *     that got more segments later is computed again, quietly.
 *   - the car's history (car_health.js, reports/<car>/health.json): each trip adds its row; what the tyres and the fuel
 *     say of a trip goes into its report (warnings, refuels). A trip that comes in between (or is computed again) may
 *     change what a later one says: that report's file is corrected quietly. What the tyres said of a trip that had no
 *     message (it came late, was short, the bridge was off) goes into the next message while it is still so (car_health.js due).
 *   - per report: reports/<car>/... (report_store.js); the Telegram message into tg/queue/ once per trip (when the
 *     bridge is on and a chat is bound, the trip is long enough and not older than a day); tg/in/answers.json.
 *   - a refuel's own message (fuelNotes): the kilometres and the litres of the tank that ended, once per refuel, also when its
 *     trip came days late or was too short for a message of its own.
 *   - the pages: /car («Состояние»), /records («Рекорды»), /tg («Telegram»), the «Отчёт» box on the trip page; the actions /tg/code,
 *     /tg/unbind, /tg/test (same-origin checked by receiver.js).
 *
 * The receiver stays offline: the Telegram bridge (server/tg/main.js) is another process; the two talk only through
 * files in data/tg. This module never reads RECV_TG_TOKEN. The binding code lives only in this process's memory (its
 * sha256 goes to tg/in/control.json).
 */
const crypto = require('crypto');
const Config = require('./config');
const Log = require('./log');
const H = require('./http');
const T = require('./trips');
const C = require('./report_calc');
const X = require('./report_text');
const P = require('./report_pages');
const Health = require('./car_health');
const { RepStore } = require('./report_store');

const LOG_FIELDS = ['complete', 'runs', 'warn_n', 'queued', 'silent', 'left', 'removed_n', 'dir', 'runs_car'];
const REFUSED = Log.allow(LOG_FIELDS);

const DAY = 86400000, HOUR = 3600000;
const FUEL_DAYS = 14;                // a refuel is told of up to this old (the car sends its trips up to days late) ...
const FUEL_NEAR_KM = 10;             // ... and a trip counted again may see it this far off ...
const FUEL_NEAR_MS = 12 * HOUR;      // ... or, with an odometer unknown, this much
const FUEL_NOTES = 12;               // notes of refuels a trip at most (it has 9 refuels at most): then it is told no more, whatever its data say
const CODE_MS = 10 * 60000;
const MIN_KM = 0.5, MIN_DRIVE_MS = 60000;
const RETRY_MS = HOUR;               // a report that failed is tried again after this (or when its trip changes)
const RUNS_INDEX = 10;               // runs of each kind kept in index.json per trip (the fastest 'ok' ones) ...
const RUNS_INDEX_LAST = 5;           // ... and the latest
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
const CALC = 5;                      // 5: 0.36.0, the fuel level only while driving; 4: receiver 0.35.0, the car's history (health.json); 3: 0.34.0, the drive modes' time (modes); 2: 0.31.1, the car's own runs (meta.runs); none: 0.31.0
const RUNS_CALC = 2;                 // the last calculation that changed the runs, and so the records (3 added only modes, 4 and 5 only the history)
const HEALTH_CALC = Health.CALC;     // a report below it has no row in health.json yet
function basisOf(v) {
    const missN = v.missing.reduce((a, m) => a + (m[1] - m[0] + 1), 0);
    return { segs: v.segs, last_seq: v.segs + missN - 1, final: !!v.final, missing_n: missN, calc: CALC };
}
const sameSegs = (a, b) => !!a && !!b && a.segs === b.segs && a.last_seq === b.last_seq && a.final === b.final && a.missing_n === b.missing_n;
const sameBasis = (a, b) => sameSegs(a, b) && a.calc === b.calc;

/** What the car's history says of a trip, as index.json keeps it (undefined: nothing). */
const factsKey = (f) => (f ? JSON.stringify([f.warnings, f.refuels]) : undefined);
const refuelsIn = (e) => (e.health ? JSON.parse(e.health)[1] : null);
/**
 * A told refuel (tg_fuel) and one of the history are the same one: each was somewhere between the last level before it and
 * where it was seen (an odometer may go back: the lower of the two). Neither place nor time known: taken for the same.
 */
const sameFuel = (n, r, t) => {
    if (!isNum(n.odo) || !isNum(r.odo)) return isNum(n.t) && isNum(t) ? Math.abs(n.t - t) <= FUEL_NEAR_MS : !isNum(t);
    const lo = (x) => (isNum(x.lo) ? Math.min(x.lo, x.odo) : x.odo) - FUEL_NEAR_KM;
    return lo(r) <= n.odo && lo(n) <= r.odo;
};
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
    const batch = isNum(cfg.reportBatch) ? cfg.reportBatch : 3;
    const rs = new RepStore(cfg.data);
    const text = X.make({ tz: cfg.tz, domain: cfg.domain });
    const failed = new Map();               // 'car/trip' -> { basis, at, n } of a report that failed, n times in a row
    let mem = null;                         // the binding code: { code, n, exp } (memory only)
    let timer = null, running = null, closed = false, answersDone = false, dirWarnAt = -Infinity;
    let dirs = { rep: false, tg: false, why: null, dir: null };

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
            rest.forEach((r) => { const t = time(r); if (!take(left.findIndex((n) => sameFuel(n, r, t)))) open.push({ trip, e, r, t, v }); });
            left.forEach((n) => moved.push(n));
        });
        moved.sort((a, b) => (a.odo || 0) - (b.odo || 0));                       // as the refuels, so that each finds its own
        const f = (y) => failed.get(car + '/' + y.trip);
        const note = async (x, id, why) => {
            const n = { at: now, odo: x.r.odo, lo: x.r.lo, t: x.t };
            if (why) { n.why = why; if (id) n.of = id; } else n.id = id;
            x.e.tg_fuel = (x.e.tg_fuel || []).concat([n]);
            await rs.saveIndex(car);
            log.info('report_queue', why ? { car, trip: x.trip, kind: 'fuel', result: 'skip', why } : { car, trip: x.trip, kind: 'fuel', result: 'queued' });
        };
        for (const x of open.sort((a, b) => a.e.sort - b.e.sort)) {              // a trip's own stay in their order
            if ((x.e.tg_fuel || []).length >= FUEL_NOTES) continue;
            const was = moved.findIndex((n) => sameFuel(n, x.r, x.t));
            if (was >= 0) {
                const m = moved.splice(was, 1)[0];
                m.gone = true;
                await note(x, m.id || m.of, 'same');
            } else if (x.e.tg_before) await note(x, null, 'before');
            else if (!isNum(x.t) || now - x.t > FUEL_DAYS * DAY) await note(x, null, 'old');
            else {
                // a trip before it still to be counted (one that failed twice is not waited for)
                if (list.some((y) => y.sortKey < x.e.sort && !sameBasis((ix.trips[y.trip] || {}).basis, basisOf(y)) && !(f(y) && f(y).n > 1))) continue;
                // kilometres missing before the pump: that trip may be on its way
                if (x.r.more && x.v && now - x.v.received_last < waitH * HOUR) continue;
                const st = await rs.readTgStatus();
                if (!st || st.on !== true) continue;
                const chat = await rs.readTgChat();
                if (!chat || chat.chat_id === null || chat.chat_id === undefined) continue;
                const id = 'fuel-' + car + '-' + x.trip + '-' + ((x.e.tg_fuel || []).length + 1);
                if (!(await rs.inQueue(id)) && !(await wasSent(id))) {
                    const rep = await rs.readReport(car, x.trip);
                    await rs.enqueue({ id, kind: 'fuel', text: text.fuelMessage(car, x.r, rep ? rep.tz_min : null, { multi: manyCars() }), silent: false, created: now });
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
                if (!latest || (e.sort || 0) > latest.sort) latest = { car, trip, sort: e.sort || 0 };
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
     * refuel; never a message), and a word of the partner rule from before the history could judge the wheel goes. Reads
     * only the reports that change or waited. The caller saves the index after it, with the mark that
     * its own trip is done: a crash or a failed write in here leaves that trip to be computed, and these corrected, again.
     */
    async function correctOthers(car, ix, rows, list) {
        for (const x of list) {
            const e = ix.trips[x.trip];
            const key = factsKey(x.facts);
            if (!e || !(e.basis && e.basis.calc >= HEALTH_CALC)) continue;
            if (e.health !== key || e.health_wait) {
                const r = await rs.readReport(car, x.trip);
                if (r && r.v === 1) {
                    const slow = (r.warnings || []).some((w) => w && w.code === 'tyre_slow') ? Health.walk(Health.upTo(rows, x.trip)) : null;
                    r.warnings = notTyres(r.warnings).filter((w) => w.code !== 'tyre_slow' || !Health.quiet(slow, w.wheel, w.habit)).concat(healthWarns(x.facts));
                    r.refuels = x.facts ? x.facts.refuels : [];
                    delete r.refuel;
                    await rs.writeReport(car, x.trip, r);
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
     * too (this one came late); null while a row before it is still missing.
     */
    async function standing(car, ix, rows, trip, sort) {
        if (sort > historyFrom(ix, car, trip)) return null;
        const said = await saidInMessages(ix), at = Health.walk(Health.upTo(rows, trip), said);
        rows.slice(at.n + 1).forEach((r) => Health.note(at.wheels, 'sent', said(r.trip)));
        return at;
    }

    /* ---------------- one report ---------------- */

    /** Computes the report of one trip (when it is done). -> 'new' | 'update' | null. */
    async function compute(car, trip) {
        const t0 = Date.now();
        const t = await store.getTrip(car, trip);
        if (!t || !t.segs.length) return null;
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
        const prev = ix.trips[trip] || null;
        const sort = v.sortKey;
        // tyres: this trip in the history (by time), then the rules
        let hist = (await rs.tyres(car)).filter((h) => h.trip !== trip);
        if (res.tyres.delta) hist.push({ trip, sort, med: res.tyres.med, delta: res.tyres.delta });
        hist = hist.sort((a, b) => a.sort - b.sort).slice(-C.TH.tyreHist);
        // the car's history: this trip's row in its place, then what it says of this trip and of the later ones. Written
        // first: the index entry is what marks the trip done, and a trip done without its row would never get one
        const kept = await rs.health(car);
        if (kept.why) {
            log.warn('report_health', { car, why: kept.why, n: kept.rows.length, msg: 'health.json made again from the reports' });
            if (kept.why !== 'missing') await rs.setHealthAside(car);
        }
        const rows = Health.put(kept.rows, Health.rowOf(trip, sort, v.start, v.end, res.health));
        await rs.saveHealth(car, Health.cut(rows));
        const said = Health.walk(rows).facts, known = historyFrom(ix, car, trip);
        const facts = sort > known ? undefined : said.get(trip);
        const waits = (h) => { const e = ix.trips[h.trip]; return !!(e && e.health_wait); };       // computed before the rows it needed
        // (the last one before with a refuel too: a gauge still climbing in this trip adds to its litres)
        const last = rows.slice(0, rows.findIndex((h) => h.trip === trip)).reverse().find((h) => (said.get(h.trip) || { refuels: [] }).refuels.length);
        const others = rows.filter((h) => h.trip !== trip && h.sort <= known && (h.sort >= sort || h === last || waits(h))).map((h) => ({ trip: h.trip, facts: said.get(h.trip) }));
        const at = await standing(car, ix, rows, trip, sort);
        // the partner rule: only for a wheel that this history leaves to it
        const byHabit = (w) => C.habitOf(hist, sort, w) !== null;
        const slow = res.tyres.delta ? C.slowWheels(hist, sort).filter((w) => !at || !Health.quiet(at, w, byHabit(w))) : [];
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
            health: res.health,
            warnings,
            refuels: facts ? facts.refuels : [],
            lost: v.lost, missing: v.missing,
            queued: prev && prev.queued ? prev.queued : null,
            tg_skip: prev && prev.queued ? null : (prev ? prev.tg_skip || null : null)
        };
        // the message: once per trip, never again (a later recompute keeps the mark). A report made again only because the
        // calculation changed (the same segments) sends none at all: whatever kept its message back then still stands
        // ('bridge_off' aside, which requeue() looks after)
        let tgTyres = prev && prev.tg_tyres ? prev.tg_tyres : undefined;
        if (!report.queued && !(prev && sameSegs(prev.basis, basis))) {
            try {
                const due = at ? Health.due(at) : null;
                const q = await maybeQueue(report, v, due && due.warnings);
                report.queued = q.queued;
                report.tg_skip = q.skip;
                if (q.queued && !q.found && due && due.said) tgTyres = due.said;
            } catch (e) {
                report.tg_skip = 'error';
                log.warn('report_queue', { car, trip, result: 'error', reason: e.code || 'error' });
            }
        }
        await rs.writeReport(car, trip, report);
        await correctOthers(car, ix, rows, others);
        ix.trips[trip] = {
            basis, at: now, queued: report.queued, tg_skip: report.tg_skip, sort, start: v.start, end: v.end, complete,
            dist_km: distKm, drive_ms: v.moving_ms, duration_ms: v.duration_ms, max_kmh: report.max_kmh,
            g_lat: gLat.length ? Math.max.apply(null, gLat) : null, g_brake: isNum(mn.g_long) ? mn.g_long : null,
            runs: indexRuns(res.runs), runs_n: res.runs_n, warn_n: warnings.length, health: factsKey(facts),
            health_wait: sort > known ? true : undefined, tg_tyres: tgTyres,
            tg_fuel: prev ? prev.tg_fuel : undefined,
            tg_before: prev && (prev.tg_before || saidBefore(prev)) ? true : undefined       // until fuelNotes has noted it
        };
        await rs.saveIndex(car);
        await rs.saveTyres(car, hist);
        await rs.saveRecords(car, recordsOf(car, ix, now));
        const latest = Object.keys(ix.trips).every((id) => id === trip || !((ix.trips[id].sort || 0) > sort));
        if (latest) await rs.saveState(car, Object.assign({ car, trip }, report.state_end));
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
        const at = e && rows.some((h) => h.trip === v.trip) ? await standing(v.car, ix, rows, v.trip, e.sort || 0) : null;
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
     * One pass of the timer: the finished trips without an up-to-date report, at most `batch`. Reports of a calculation
     * that found other runs (basis.calc below RUNS_CALC) go first, oldest first, before any other trip: a report's
     * records are judged against the earlier trips' runs in index.json, and such a calculation ranks them otherwise
     * (0.31.0 kept no source, so the car's own 4.80 stood there as the rows' 4.23 and a newer 5.10 of the car's beat
     * it: review S-1 of 17.12.2026). Then the trips that ended within a day (their message is waiting), then the rest,
     * each oldest first. A report of calculation 2 to 4 has the same runs as 5 (only the modes and the car's history are
     * new), so it waits with the rest: a trip that ends after the update is not held back by every older report (its
     * message neither); what the history says of it comes once theirs are done (historyFrom, correctOthers).
     */
    async function sweep() {
        const d = await ensureDirs();
        if (!d.rep) return { done: 0, left: 0 };
        const now = cfg.now();
        const older = [], fresh = [], old = [], again = [];
        let bridgeOn = null;
        for (const v of store.list()) {
            if (!readiness(v, now, waitH)) continue;
            const b = basisOf(v);
            const key = v.car + '/' + v.trip;
            const f = failed.get(key);
            if (f && sameBasis(f.basis, b) && now - f.at < RETRY_MS) continue;
            const ix = await rs.index(v.car);
            const e = ix.trips[v.trip];
            const end = isNum(v.end) ? v.end : v.received_last;
            if (e && sameBasis(e.basis, b)) {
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
            try { await requeue(v); } catch (e) { log.warn('report_queue', { car: v.car, trip: v.trip, result: 'error', reason: e.code || 'error' }); }
        }
        const byTime = (a, b) => a.sortKey - b.sortKey;
        const all = older.sort(byTime).concat(fresh.sort(byTime), old.sort(byTime));
        const todo = all.slice(0, batch);
        let done = 0;
        for (const v of todo) {
            if (closed) break;
            const key = v.car + '/' + v.trip;
            try {
                if (await compute(v.car, v.trip)) done++;
                failed.delete(key);
            } catch (e) {
                failed.set(key, { basis: basisOf(v), at: cfg.now(), n: (failed.has(key) ? failed.get(key).n : 0) + 1 });
                log.error('report', { car: v.car, trip: v.trip, result: 'error', msg: String(e && (e.code || e.message) || e) });
            }
        }
        await fuelNotes(store.list());
        if (!answersDone && d.tg) { try { await writeAnswers(); } catch (e) { /* the next pass */ } }
        const left = all.length - todo.length;
        if (left) log.info('report_sweep', { n: done, left });
        return { done, left };
    }

    function schedule(ms) {
        if (closed) return;
        timer = setTimeout(() => {
            timer = null;
            running = sweep().catch((e) => log.error('report_sweep', { msg: String(e && (e.code || e.message) || e) }))
                .then(() => { running = null; schedule(sweepMs); });
        }, ms);
        if (timer.unref) timer.unref();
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

    const pages = P.make({ cfg, store, rs, text, ui: ctx.ui, waitH, readiness, basisOf, sameBasis, sameSegs, waiting, code, control, dirsOk: () => dirs });

    if (typeof cfg.reportHook === 'function') cfg.reportHook({ sweep, compute, rs, readiness, basisOf, code: () => mem, writeAnswers });

    return {
        name: 'reports',
        api: {},
        page(p) {
            if (p === '/car') return pages.car;
            if (p === '/records') return pages.records;
            if (p === '/tg') return pages.tg;
            return null;
        },
        actions: { prefix: '/tg/', names: ['code', 'unbind', 'test'], run: (req, res, name) => action(req, res, name) },
        nav: [{ href: '/car', label: 'Состояние' }, { href: '/records', label: 'Рекорды' }, { href: '/tg', label: 'Telegram' }],
        tripBox: (car, trip, view) => pages.tripBox(car, trip, view),
        data: pages.data,               // the same as data for the new page (lib/ui_web.js)
        async start() { schedule(firstMs); },
        async close() {
            closed = true;
            if (timer) { clearTimeout(timer); timer = null; }
            if (running) await running;
        }
    };
}

module.exports = { make, readiness, basisOf, sameBasis, sameSegs, recordsOf, indexRuns, LOG_FIELDS, REFUSED, CALC, RUNS_CALC, HEALTH_CALC };
