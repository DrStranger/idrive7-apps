'use strict';
/**
 * report_shape.js - how the files of reports/<car>/ look (report_web.js, report_calc.js and car_health.js make them, report_store.js writes them): keep_fit.js asks before one goes
 * into an archive or comes out of one. A field that is not there is an older version's and none of these is missed; one that is there is what its writer puts into it, for the
 * pages count with it and make dates of it. And no list is longer than its writer keeps it: a page reads all of it at every request (the numbers of an older version were the same).
 *
 *   index(v), health(v), tyres(v), wheels(v), state(v, car), records(v, car), report(v, car, trip)      -> true | false
 */
const S = require('./shape');
const F = require('./format');
const Health = require('./car_health');
const C = require('./report_calc');

const N = S.opt(S.num), WORD = S.opt(S.str(64)), WHOLE = S.opt(S.whole(0, 1e12)), TRIP = S.str(64, F.TRIP_RE), CALC = S.whole(0, 1e6), HALF = S.opt(S.or(S.num, S.str(64)));
const WHEELS = S.opt(S.dict(N, 8, /^[a-z]{1,8}$/)), PAIRS = S.list(S.list(S.whole(0, F.MAX_SEQ), 2), 100000);
const BASIS = S.obj({}, { segs: WHOLE, last_seq: S.opt(S.whole(-1, F.MAX_SEQ)), final: S.opt(S.yes), missing_n: WHOLE, calc: CALC, n: WHOLE });
const QUEUED = S.opt(S.obj({}, { at: N, id: S.str(120), copy: S.yes }));
const RUN = S.obj({}, {
    kind: S.str(16), t_s: N, at: N, gear_start: N, gear_end: N, ambient_c: N, oil_c: N, drive_mode: HALF, program: HALF, max_g_long: N, quality: WORD, source: WORD, trip: S.opt(TRIP), sort: N
});
const NOTE = S.obj({}, { at: N, odo: N, lo: N, t: N, id: S.opt(S.str(120)), of: S.opt(S.str(120)), why: WORD, gone: S.yes });
const SAID = { queued: QUEUED, tg_skip: WORD, tg_fuel: S.list(NOTE, 100), tg_before: S.yes };
const WARN = S.obj({ code: S.str(64) }, { value: N, wheel: WORD });
const REFUEL = S.obj({ litres: S.num }, { more: S.yes, at: N, odo: N, lo: N, tank: S.opt(S.obj({}, { km: N, litres: N, l100: N, from: N, first: S.yes, gap: S.yes, more: S.yes })) });
/** What the car's history says of a trip, as one text: [warnings, refuels] (report_web.js factsKey). */
const FACTS = S.opt((v) => {
    if (!S.str(16384)(v)) return false;
    let x = null;
    try { x = JSON.parse(v); } catch (e) { return false; }
    return Array.isArray(x) && x.length === 2 && S.list(WARN, 100)(x[0]) && S.list(REFUEL, 100)(x[1]);
});
/** Runs of a trip in index.json at most: report_web.js indexRuns(). */
const RUNS_INDEX = 10, RUNS_INDEX_LAST = 5;
const ENTRY = S.obj({}, Object.assign({
    basis: BASIS, at: N, sort: N, start: N, end: N, complete: WORD, dist_km: N, drive_ms: N, engine_ms: N, idle_ms: N, duration_ms: N, max_kmh: N, g_lat: N, g_brake: N, runs: S.list(RUN, C.KINDS.length * RUNS_INDEX + RUNS_INDEX_LAST), runs_n: WHOLE,
    warn_n: WHOLE, health: FACTS, health_wait: S.yes
}, SAID));
const COPY = S.obj({}, Object.assign({ basis: BASIS }, SAID));
const MEASURED = { odo0: N, odo1: N, fuel0: N, fuel1: N, p20: WHEELS, n: WHOLE, ups: S.list(S.any, 100), climbs: S.yes };
const ROW = S.obj({ trip: TRIP, sort: S.num }, Object.assign({ start: N, end: N }, MEASURED)), TYRE = S.obj({ trip: TRIP, sort: S.num }, { med: WHEELS, delta: WHEELS });
const LAST = { trip: TRIP, at: N, tz_min: N, odo_km: N, range_km: N, fuel_l: N, fuel_pct: N, tyres: WHEELS }, BEST = S.opt(S.obj({}, { v: N, trip: S.opt(TRIP), at: N, dist_km: N, duration_ms: N }));

const INDEX = S.obj({ trips: S.dict(ENTRY, 100000, F.isTrip) }, { copies: S.dict(COPY, 100000, F.TRIP_RE), tg_sum: S.obj({}) });
const RECORDS = S.obj({}, { at: N, top: S.dict(S.list(RUN, 10), 8), last: S.list(RUN, 20), max_kmh: BEST, g_lat: BEST, g_brake: BEST, longest: BEST });
const REPORT = S.obj({}, {
    basis: BASIS, complete: WORD, computed_at: N, start: N, end: N, time_known: S.yes, tz_min: N, duration_ms: N, drive_ms: N, dist_km: N, dist_src: WORD, avg_kmh: N, max_kmh: N, runs: S.list(RUN, C.TH.runsKeep), runs_n: WHOLE, dropped: WHOLE, runs_bad: WHOLE,
    best: S.opt(S.dict(S.opt(RUN), 8)), records: S.list(S.str(16), 8), temps: S.opt(S.dict(N, 32)), tyres: S.opt(S.dict(WHEELS, 16)), state_end: S.opt(S.obj({}, LAST)), cold_ms: N, modes: S.list(S.obj({}, { mode: HALF, ms: N }), C.TH.modesKeep), engine_ms: N, idle_ms: N,
    health: S.opt(S.obj({}, MEASURED)), warnings: S.list(WARN, 100), refuels: S.list(REFUEL, 100), lost: WHOLE, missing: PAIRS, queued: QUEUED, tg_skip: WORD
});

const index = (v) => S.isObj(v) && v.v === 1 && INDEX(v);
const health = (v) => S.isObj(v) && v.v === 1 && S.list(ROW, Health.TH.keep)(v.trips) && Health.clean(v.trips).length === v.trips.length;
/** A row of the history in a file of its year (older.js). */
const healthRow = (r) => ROW(r) && Health.clean([r]).length === 1;
const tyres = (v) => S.isObj(v) && S.list(TYRE, C.TH.tyreHist)(v.trips);
const state = (v, car) => S.isObj(v) && v.car === car && S.obj({ trip: TRIP }, LAST)(v);
/** (car_health.js keeps no more than so many changes of the wheels) */
const WHEEL = S.obj({ at: S.time, set: S.num });
const wheels = (v) => S.isObj(v) && v.v === 1 && S.list(WHEEL, Health.TH.marks)(v.marks) && (v.todo === undefined || S.time(v.todo));
const records = (v, car) => S.isObj(v) && v.v === 1 && (v.car === undefined || v.car === car) && RECORDS(v);
const report = (v, car, trip) => S.isObj(v) && v.v === 1 && (v.car === undefined || v.car === car) && (v.trip === undefined || v.trip === trip) && REPORT(v);

module.exports = { RUNS_INDEX, RUNS_INDEX_LAST, index, health, healthRow, tyres, state, records, wheels, report };
