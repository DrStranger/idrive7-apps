'use strict';
/**
 * car_health.js - the car against itself, trip by trip (server/REPORTS.md «Tyres» and «Fuel»): each tyre's pressure
 * brought to 20 °C against its own habit, and the fuel from one refuel to the next. Pure functions on the rows of
 * reports/<car>/health.json (report_calc.js measures them, report_store.js keeps them, report_web.js puts what they say
 * into the reports); nothing here reads or writes a file.
 *
 *   const H = require('./car_health');
 *   H.put(rows, H.rowOf(trip, sort, start, end, calc.health))   -> the rows with this trip's (by sort, uncut)
 *   H.cut(rows)                                                 -> the newest TH.keep of them
 *   const w = H.walk(rows);
 *   w.facts.get(trip)     { warnings: [{ code: 'tyre_loss' | 'tyres_all', ... }], refuels: [] } of a trip; none: nothing to say
 *   const a = H.walk(H.upTo(rows, trip), sent);                  the same as things stood at the end of that trip:
 *   H.due(a)              { warnings, said }: what a message about it has to say of the tyres (what none has said yet)
 *   H.note(a.wheels, 'sent', said)   one more message that has gone (of a trip after this one: this one came late)
 *   H.quiet(a, wheel, byHabit)   the partner rule (report_calc.js slowWheels) has nothing to add about this wheel
 *   H.view(rows, state, marks, now)   the numbers of «Состояние» (below)
 *   H.period(rows, t0, t1, own)   the kilometres and the litres of the trips that began from t0 to t1 (car_sum.js)
 *
 * marks: the owner's «Сменил колёса» (reports/<car>/wheels.json), H.marks() of them: [{ at, set }] by place. at: ms, the place in
 * the history: a trip with sort >= at was driven on the other set; set: ms, when the button was pressed. walk(rows, sent, marks)
 * begins all four wheels anew at each.
 *   H.mark(marks, at, set, sorts)   the marks with one more (sorts: the sort of every trip of the car)
 *   H.lastSet(marks)                the one pressed last, or null
 *   H.since(list, marks, sort)      of a list with a sort each: what was driven on the same wheels as the trip of this sort
 *
 * ---- The API: GET /ui/api/car[?car=<id>] (lib/ui_web.js, report_pages.js carData), behind the login -----------------
 *
 * (&m=<code>: the message after a button, as /tg?m= has: message, in words, or null)
 *
 * { cars: ['<id>', ...],           the cars with reports, by name; [] before the first report
 *   car: '<id>' | null,            the one asked for when it is in cars, else the car of the newest trip
 *   counting: n,                   after an update: the older trips whose row is still to come (report_web.js sweep; without one
 *                                  that failed); above 0 the rest is of a part of the history only: both pages say so and
 *                                  show none of it
 *   tyres: {
 *     wheels: { fl, fr, rl, rr: {  always all four, bar gauge at 20 °C, null when unknown
 *         now,                     the median of the wheel's last (up to) 3 qualified trips since it was last pumped; the last
 *                                  one alone when a wheel is 0.30 under its habit in it, or this one no longer 0.10 under
 *         base,                    its habit: the median of the first (up to) 5 since then; null under 3 trips
 *         loss,                    base - now (above 0: lower than its habit); null without base
 *         level,                   0 holds; 1 lost 0.15 bar, one more per 0.10 (never back down until pumped)
 *         since,                   ms: the t of the first trip since it was last pumped or the wheels were changed (series[].t);
 *                                  null: no trip
 *         need,                    trips still needed before the wheel is judged: 0..3
 *         raw } },                 the car's own last reading, bar, not brought to 20 °C; null when the wheels were changed after it
 *     series: [{ t, trip, tripThere, fl, fr, rl, rr }],   the qualified trips, oldest first, the newest 200; t: ms, the
 *                                  start; tripThere: false when the trip was deleted from the server (no page to link)
 *     verdict: '...' | null,       in words, when a wheel is lower than its habit now; else null
 *     enough: bool, need: 0..3,    at least one wheel is judged; else need: the trips still to go
 *     seen: bool,                  false: 3 trips or more on these wheels and never a pressure with its temperature, so none will be
 *                                  judged
 *     changed: [ms, ...],          the changes of the wheels that lie within the series, and the last one, oldest first: a trip with
 *                                  t >= it was driven on the other set
 *     swap: { at, set, undo } | null,   the change marked last: at, its place; set, when it was marked; undo: «Отменить» is offered
 *                                  (a week)
 *     before: [{ trip, t }] },     the last 10 trips, newest first: what «Сменил колёса» can be put before
 *   fuel: {
 *     level_l, range_km, at,       at the end of the newest trip (at: ms); null when unknown
 *     seen: bool,                  false: there are trips, and never a level in them
 *     current: { km, litres, l100, since, gap } | null,     since the last refuel; l100 from 50 km and 6 l on; null: no level
 *                                  ever; gap: a refuel went by unrecorded, so this tank gets no number
 *     price: { perL, cur, at } | null,       (0.37.0) the last price of a litre the owner told; at: ms, that refuel (report_price.js costs)
 *     tanks: [{ from, to, km, litres, l100, first, gap, more, cost }] } }     the closed ones, newest first, at most 24; l100 from
 *                                  100 km and 8 l on; first: from the first record on, not from a refuel; gap: as above, the
 *                                  litres are of no use; more: the last kilometres before the pump unrecorded, so more
 *                                  litres than these; cost: { sum, km, cur, text } | null: its litres at the price of the refuel that
 *                                  ended it; km: a kilometre's, null under 50 km; text: «≈14 400 дин · ≈60 дин/км»
 *   bmw: null | {                  (0.41.0) the car between the trips, by BMW CarData (report_bmw.js view, bmw_state.js; not from the trips and
 *                                  with BMW's own times). null: the page is of another car than the one that drove last. Every key always there
 *     state,                       'none' (the helper never answered) | 'off' | 'ready' | 'wait' | 'on' | 'lost'
 *     first: bool,                 the block stands first on the page; false: one quiet line at the bottom (BMW was never set up)
 *     busy: bool,                  a button is being done or BMW's code waits: read the answer again in 2 s
 *     note: { tone: 'info' | 'warn' | 'ok', title: '...' | null, text: '...' } | null,     how the connection is, in words
 *     code: { code, link: 'https://…bmwgroup.com/…' | null, left_min } | null,             BMW's code while the owner is to confirm it
 *     can: { connect, disconnect, refresh: bool },     which of POST /bmw/connect, /bmw/disconnect, /bmw/refresh would be taken now
 *     car: null | {                nothing known yet; else the newest value of each thing, whichever way it came
 *       at,                        ms: BMW's time of the lock, the doors, the windows and the lids (the newest of them); null: none of them
 *       head, sub: '...' | null,   «Машина закрыта», «Открыто: окно водителя, багажник»
 *       tone: 'ok' | 'warn' | 'dim',      closed · not locked or something open · not to be trusted now (the helper is silent, BMW is not
 *                                  connected, the data are older than a trip)
 *       old: null | the same as note,     the data are older than the last trip, or the car has not reported for two days or more
 *       nums_at,                   ms: BMW's time of the newest of the figures below
 *       fuel_l, fuel_pct, range_km, odo_km, volt, faults,     numbers or null; faults: the entries in the control units' memory
 *       tyres: { fl, fr, rl, rr: { bar, target } },     as the car shows them, not brought to 20 °C; target: the car's own
 *       faults_more: bool,         (0.43.0) faults below has a list
 *       faults_care: 'soon' | 'show' | null,       the most that an entry of it asks for
 *       faults_part: bool,         (0.46.0) control units did not answer when the car read its memory: the number is not all of it
 *       lock: 'locked' | 'partly' | 'unlocked' | null, open: ['окно водителя'], times: { fuel_l, range_km, odo_km, tyres, volt: ms | null },     for the app
 *       service: { text, late: bool } | null },         the next service as BMW counts it: «через 9 000 км или в июне 2027»
 *     faults: null | {...},        (0.43.0) what the saved faults are (faults.js answer(), server/APP.md)
 *     foot: ['...', ...] }         the lines under the block: the stream, the polling, what Telegram will be told
 *
 * and in /ui/api/trip: report.warnings has the new texts among the others, and
 *   report.refuels: [{ text: '...', litres, more, tank: { km, litres, l100, from, first, gap, more } | null }]   (in their order,
 *                                  [] for none; tank: the one that ended there, null: nothing was driven on it; its litres: null
 *                                  after a gap)
 * --------------------------------------------------------------------------------------------------------------------
 *
 * Why this way (measured on 15 trips of an F40): a pressure comes in steps of 0.1 bar, but the mean over a trip's rows
 * at speed, brought to 20 °C, repeats within 0.012..0.024 bar from trip to trip, while the plain medians move by
 * 0.1..0.2 with the heat and the step. A wheel is judged against itself: a car may have 0.1 bar between left and right
 * as its own setting. The fuel comes in whole litres and sloshes by 1: a trip says nothing, a tank is good to about 5 %.
 * Standing, the gauge may be 5 l off (a slope, the first seconds awake), so only driving counts (report_calc.js _fuel).
 */
const WHEELS = ['fl', 'fr', 'rl', 'rr'];
/** The calculation (report_web.js CALC) since which a report measured its trip for the history and has a row in health.json (6 measures the same). */
const CALC = 5;

/** The thresholds (REPORTS.md). */
const TH = Object.freeze({
    keep: 1000,             // trips kept in health.json
    minRows: 600,           // a trip counts for the tyres: rows at speed (a minute at 10 Hz)
    baseN: 5,               // the habit: the first trips of a period, at most this many ...
    baseMin: 3,             // ... and at least this many before anything is judged
    nowN: 3,                // now: the last trips
    farBar: 0.30,           // ... the last one alone when a wheel is this much under its habit in it: no noise is
    pumpBar: 0.12,          // a new period: the last pumpN trips each this much over ...
    pumpN: 2,
    pumpRef: 3,             // ... the median of the trips before them
    pumpAllBar: 0.05,       // ... for all four, when allWheels of them are up by this: a pump around the car, seldom 0.12 on a wheel
    allWheels: 3,
    lossBar: 0.15,          // level 1 ...
    stepBar: 0.10,          // ... and one more per this
    othersBar: 0.10,        // a wheel counts as lower from this on, in the last trip too
    togetherBar: 0.05,      // from this on it is one of «шины ниже», when another one is ...
    worstBar: 0.05,         // ... and named there when it lost this much more than the others
    oddBar: 0.10,           // a puncture: a wheel lost this much more than the others did (the median of theirs) ...
    oddShare: 0.5,          // ... and this share of it more: after half a year without a pump the wheels differ by themselves
    startShare: 1 / 3,      // the days of a loss: since the last trip that had at most this share of it ...
    fastDays: 2,            // ... farBar in at most so many: to be looked at now
    refuelL: 5,             // the level up by this much: a refuel
    gapKm: 50, gapL100: 4,  // this far unrecorded on less than any car burns: a refuel went by unseen
    sameKm: 10,             // a rise this near the refuel, nothing burned in between: the gauge still climbing; one this near the
                            // last trip and only up to its level: the gauge, low after the stand ...
    sameMs: 600000,         // ... with an odometer unknown: this long by the trip's clock
    lowKm: 15,              // refuelL under the last level at the end of a trip, this near the last one: the gauge too
    moreKm: 10,             // this far unrecorded right before the pump: more was burned, and filled, than was seen; a period whose
                            // level was last known this far before one of its ends has no litres ...
    briefMs: 120000,        // ... and a trip this short without an odometer went nowhere (awake for a moment)
    tankKm: 100, tankL: 8,  // a closed tank has a number from both on ...
    curKm: 50, curL: 6,     // ... the current one
    series: 200,            // the page's trips ...
    tanks: 24,              // ... and tanks
    marks: 200,             // changes of the wheels in wheels.json (two a year)
    undoMs: 7 * 86400000,   // «Отменить» is offered this long after the button
    before: 10              // trips the button can be put before
});
const DAY = 86400000;
const EPS = 1e-9;
const isNum = (v) => typeof v === 'number' && isFinite(v);
const r1 = (v) => Math.round(v * 10) / 10;
const r3 = (v) => Math.round(v * 1000) / 1000;
const numOr = (v) => (isNum(v) ? v : null);

/** The median of a short list of numbers; null for none. */
function median(list) {
    const a = list.slice().sort((x, y) => x - y);
    const h = a.length >> 1;
    return !a.length ? null : a.length % 2 ? a[h] : (a[h - 1] + a[h]) / 2;
}

/** A gauge pressure (bar) at tempC as it would be at 20 °C: the same air, by the absolute pressure and temperature. */
function at20(bar, tempC) {
    return (bar + 1) * 293.15 / (tempC + 273.15) - 1;
}

/* ---------------- the rows ---------------- */

/** A trip's row of health.json; h: report_calc.js finish().health. */
function rowOf(trip, sort, start, end, h) {
    const p = (h && h.p20) || {};
    const p20 = {};
    WHEELS.forEach((w) => { p20[w] = numOr(p[w]); });
    const row = {
        trip, sort, start: numOr(start), end: numOr(end), odo0: numOr(h && h.odo0), odo1: numOr(h && h.odo1),
        fuel0: numOr(h && h.fuel0), fuel1: numOr(h && h.fuel1), p20, n: h && isNum(h.n) ? h.n : 0
    };
    if (h && Array.isArray(h.ups) && h.ups.length) row.ups = h.ups;     // refuels inside the trip: rare, so only then
    if (h && h.climbs === true) row.climbs = true;                      // over before the gauge was up: the same
    return row;
}

/** What is usable of a health.json, by sort (then by trip). */
const isTime = (v) => v === undefined || v === null || (isNum(v) && Math.abs(v) <= 8.64e15);        // (what a date can be)
function clean(rows) {
    return (Array.isArray(rows) ? rows : []).filter((r) => r && typeof r === 'object' && typeof r.trip === 'string' && isNum(r.sort) && isTime(r.sort) && isTime(r.start) && isTime(r.end))
        .sort((a, b) => a.sort - b.sort || (a.trip < b.trip ? -1 : a.trip > b.trip ? 1 : 0));
}

/** The rows with this one in its place: a trip computed again replaces its row. A new list. */
function put(rows, row) {
    return clean((rows || []).filter((r) => r && r.trip !== row.trip).concat([row]));
}
const cut = (rows) => rows.slice(-TH.keep);
/** The rows up to this trip's, its own the last. */
const upTo = (rows, trip) => rows.slice(0, rows.findIndex((r) => r.trip === trip) + 1);

const startOf = (r) => (isNum(r.start) ? r.start : r.sort);
const endOf = (r) => (isNum(r.end) ? r.end : startOf(r));
const qualified = (r) => isNum(r.n) && r.n >= TH.minRows && !!r.p20 && WHEELS.some((w) => isNum(r.p20[w]));

/* ---------------- the changes of the wheels ---------------- */

/** What is usable of wheels.json's marks, by place; one a place. More than TH.marks are refused where one is added (report_web.js): he made each of them. */
function cleanMarks(list) {
    const by = new Map();
    (Array.isArray(list) ? list : []).forEach((m) => { if (m && isNum(m.at) && isNum(m.set)) by.set(m.at, { at: m.at, set: m.set }); });
    return Array.from(by.values()).sort((a, b) => a.at - b.at);
}

/**
 * The marks with one more. Two of them with no trip in between are the same place (a button pressed twice): one mark, the
 * later press. sorts: the sort of every trip of the car.
 */
function mark(marks, at, set, sorts) {
    const same = (m) => !sorts.some((s) => s >= Math.min(m.at, at) && s < Math.max(m.at, at));
    return cleanMarks(marks.filter((m) => !same(m)).concat([{ at, set }]));
}

/** The mark pressed last (not the last by place: it may have been put before an older trip); null for none. */
const lastSet = (marks) => marks.reduce((a, m) => (a === null || m.set >= a.set ? m : a), null);

/** What of a list ([{ sort }]) was driven on the wheels of the trip of this sort: from the last change before it on. */
function since(list, marks, sort) {
    const at = marks.reduce((a, m) => (m.at <= sort ? m.at : a), -Infinity);
    return list.filter((x) => x.sort >= at);
}

/* ---------------- the tyres ---------------- */

/** 0 under lossBar, then 1 and one more per stepBar. */
function levelOf(loss) {
    return loss < TH.lossBar - EPS ? 0 : 1 + Math.floor((loss - TH.lossBar) / TH.stepBar + EPS);
}

/** One wheel over the trips, oldest first. */
class Wheel {
    constructor() {
        this.at = -1;               // the row of its last reading
        this.heard = false;         // the last trip has one
        this.begin([]);
    }

    begin(period) {
        this.period = period;       // [{ p, t0, t1 }] since it was last pumped
        this.level = 0;             // the highest level in this period
        this.told = { own: 0, all: 0 };     // the loss the trips' reports have said: this wheel's own, and the largest of «шины ниже»
        this.sent = { own: 0, all: 0 };     // ... and the messages
        this.base = null;
        this.baseEnd = null;        // the end of the habit's last trip
        this.now = null;
        this.loss = null;
    }

    /** How much the last pumpN trips are over the median of the pumpRef before them (the lower of them); null: too few trips. */
    rise() {
        const p = this.period.slice(-TH.pumpRef - TH.pumpN).map((x) => x.p);
        return p.length < TH.pumpRef + TH.pumpN ? null : Math.min.apply(null, p.slice(TH.pumpRef)) - median(p.slice(0, TH.pumpRef));
    }

    /** The habit, and how far under it the last trip is: null while there are too few trips. */
    under() {
        const s = this.period, first = s.slice(0, TH.baseN);
        if (s.length < TH.baseMin) return null;
        this.base = median(first.map((x) => x.p));
        this.baseEnd = first[first.length - 1].t1;
        return this.base - s[s.length - 1].p;
    }

    /**
     * The state after a trip. far: some wheel is far down in it, so that trip alone counts, for all four. It does as well when
     * the three say lower and it does not (just pumped).
     */
    judge(far) {
        const s = this.period, under = this.under();
        this.now = median(s.slice(-TH.nowN).map((x) => x.p));
        if (under === null) return;
        this.loss = this.base - this.now;
        if (far || (this.lower && under < TH.othersBar - EPS)) {
            this.now = s[s.length - 1].p;
            this.loss = under;
        }
        this.level = Math.max(this.level, levelOf(this.loss));
    }

    /** The end of the last trip that had lost at most startShare of what is lost now. */
    began() {
        const s = this.period;
        let i = s.length - 1;
        while (i > 0 && this.base - s[i].p > this.loss * TH.startShare + EPS) i--;
        return s[i].t1;
    }

    get lower() { return this.loss !== null && this.loss >= TH.othersBar - EPS; }
}

/** What the wheels other than w have lost: the median of the known (of two the smaller), never below 0. */
function othersLost(st, w) {
    const a = WHEELS.filter((x) => x !== w).map((x) => st[x].loss).filter(isNum).sort((x, y) => x - y);
    return a.length ? Math.max(0, a[(a.length - 1) >> 1]) : 0;
}

/** This one lost much more than the others: its own hole, whatever the weather and time took from all of them. */
function odd(st, w) {
    if (st[w].loss === null) return false;
    const m = othersLost(st, w);
    return st[w].loss - m >= Math.max(TH.oddBar, m * TH.oddShare) - EPS;
}

/**
 * The wheels «шины ниже» speaks of: all that have begun to lose but for the odd ones (a wheel that comes to lossBar no more
 * than oddBar ahead of the others is only the first of them, not a puncture). [] when it would be one wheel.
 */
function together(st) {
    const all = WHEELS.filter((w) => st[w].loss !== null && st[w].loss >= TH.togetherBar - EPS && !odd(st, w));
    return all.length > 1 ? all : [];
}

/** Whole days from ms to t, at least 1. */
const daysFrom = (ms, t) => Math.max(1, Math.floor((t - ms) / DAY));

/**
 * What to say of these wheels (`which`) at time t: a 'tyre_loss' { wheel, loss, days } each, but one 'tyres_all' { loss
 * (their mean), days, worst? (the wheel that lost clearly more) } for those that are lower together with the rest. The
 * days: for all of them since the habit («чем 40 дней назад»); for one wheel since it began (began()), for how fast it goes
 * says how soon to stop. more: another wheel is lower too or is not known, so the words do not say that the others hold;
 * pair: another one is out on its own as well: two holes at once are rare, another set of wheels or a pump is not. fast: that
 * much in so few days is no slow puncture.
 */
function verdict(st, which, t) {
    const all = together(st);
    const out = which.filter((w) => all.indexOf(w) < 0).map((w) => {
        const o = { code: 'tyre_loss', wheel: w, loss: r3(st[w].loss), days: daysFrom(st[w].began(), t) };
        const rest = WHEELS.filter((y) => y !== w);
        if (rest.some((y) => st[y].loss === null || st[y].lower)) o.more = true;
        if (rest.some((y) => odd(st, y))) o.pair = true;
        if (o.loss >= TH.farBar - EPS && o.days <= TH.fastDays) o.fast = true;
        return o;
    });
    if (which.some((w) => all.indexOf(w) >= 0)) {
        const o = { code: 'tyres_all', loss: r3(all.reduce((a, w) => a + st[w].loss, 0) / all.length), days: Math.max.apply(null, all.map((w) => daysFrom(st[w].baseEnd, t))) };
        const worst = all.filter((w) => st[w].loss - othersLost(st, w) >= TH.worstBar - EPS);
        if (worst.length === 1) o.worst = worst[0];
        out.push(o);
    }
    return out;
}

/**
 * The wheels with something not said yet, by `led` ('told': the reports; 'sent': the messages): the last trip heard the
 * wheel, and it lost lossBar, and stepBar more than was said. One of «шины ниже» that only comes to where the lowest was then
 * is not news while it is one of them; once it is lower than they are by itself, it is.
 */
function unsaid(st, led) {
    const all = together(st);
    return WHEELS.filter((w) => {
        const x = st[w], said = all.indexOf(w) < 0 ? x[led].own : Math.max(x[led].own, x[led].all);
        return x.heard && x.loss !== null && x.loss >= Math.max(TH.lossBar, said ? said + TH.stepBar : 0) - EPS;
    });
}

/** What saying `which` says of each wheel: { wheel: [its own loss, the largest of all of «шины ниже»] }. */
function saying(st, which) {
    const all = together(st), out = {};
    which.forEach((w) => { out[w] = [r3(st[w].loss), 0]; });
    if (which.some((w) => all.indexOf(w) >= 0)) {
        const top = r3(Math.max.apply(null, all.map((w) => st[w].loss)));
        all.forEach((w) => { out[w] = [out[w] ? out[w][0] : 0, top]; });
    }
    return out;
}

/** Notes what was said (saying()) in the wheels' book `led`. */
function note(st, led, said) {
    WHEELS.forEach((w) => {
        const x = said && said[w];
        if (!Array.isArray(x)) return;
        const b = st[w][led];
        if (isNum(x[0])) b.own = Math.max(b.own, x[0]);
        if (isNum(x[1])) b.all = Math.max(b.all, x[1]);
    });
}

/* ---------------- the fuel ---------------- */

/** An open tank: the level and the odometer where it began and where they are now. */
class Tank {
    constructor(level, odo, t) {
        this.l0 = this.l1 = level;
        this.o0 = this.o1 = numOr(odo);
        this.from = this.to = t;
        this.top = this.o0;         // the highest odometer seen
        this.back = false;          // it went back: no number
        this.gap = false;           // a refuel in it went by unrecorded: no number
        this.moved = false;         // a trip's level since the start
        this.first = false;         // it began with the first record, not at a pump
        this.fill = null;           // the refuel it began with (walk) ...
        this.climbs = false;        // ... and the last trip was over before the gauge was up
    }

    odo(v) {
        if (!isNum(v)) return;
        if (this.top !== null && v < this.top) this.back = true;
        else this.top = v;
    }

    at(level, odo, t) {
        this.odo(odo);
        this.l1 = level;
        this.o1 = numOr(odo);
        this.to = t;
        this.moved = true;
    }

    /** { from, to, km, litres, l100 }: l100 only from minKm and minL on, and with the odometer known at both ends. */
    sum(minKm, minL) {
        const km = this.back || this.o0 === null || this.o1 === null || this.o1 < this.o0 ? null : r1(this.o1 - this.o0);
        const litres = Math.max(0, r1(this.l0 - this.l1));
        return { from: this.from, to: this.to, km, litres, l100: km !== null && !this.gap && km >= minKm && litres >= minL ? r1(litres / km * 100) : null };
    }
}

/** The refuels measured inside a trip (report_calc.js FuelLevel): [{ from, to, odo, lo, at }], what is usable of them. */
const upsOf = (r) => (Array.isArray(r.ups) ? r.ups : []).filter((u) => u && isNum(u.from) && isNum(u.to) && u.to - u.from >= TH.refuelL - EPS);

const NEAR_KM = 10;                     // a trip counted again may see its refuel this far off ...
const NEAR_MS = DAY / 2;                // ... or, with an odometer unknown, this much
/**
 * A refuel noted before (n: { odo, lo, t }: a message's note, a price) and one of the history (r: { odo, lo }, at t) are the same one:
 * each was somewhere between the last level before it and where it was seen (an odometer may go back: the lower of the two).
 * Neither place nor time known: taken for the same.
 */
function sameFuel(n, r, t) {
    if (!isNum(n.odo) || !isNum(r.odo)) return isNum(n.t) && isNum(t) ? Math.abs(n.t - t) <= NEAR_MS : !isNum(t);
    const lo = (x) => (isNum(x.lo) ? Math.min(x.lo, x.odo) : x.odo) - NEAR_KM;
    return lo(r) <= n.odo && lo(n) <= r.odo;
}

/* ---------------- both, trip by trip ---------------- */

/** All four wheels as before their first trip. */
function renew(st) { WHEELS.forEach((w) => { st[w] = new Wheel(); }); }

/**
 * The history replayed, oldest trip first; what a trip says needs only the trips before it. sent(trip): what that trip's
 * message said of the tyres (due().said, kept in index.json), for due(); undefined: nothing. marks: the changes of the wheels, by
 * place (cleanMarks); one after the last row changes nothing here: this is how things stood at that trip's end (view() looks at it).
 * -> { facts: Map(trip -> { warnings, refuels }) (only trips with something to say), wheels, tank (open, or null), tanks,
 *      last: the last qualified trip { trip, end } or null, n: the place of the last row,
 *      after: per row, the counters of period() as they stand after it }.
 */
function walk(rows, sent, marks) {
    const facts = new Map();
    const st = {}, swaps = marks || [];
    renew(st);
    let swap = 0;
    const tanks = [];
    let tank = null, last = null;
    const run = { l: 0, lost: 0, gaps: 0, backs: 0, odo: null }, after = [];

    /** The kilometres from the open tank's last record to this odometer. */
    const restOf = (odo) => (isNum(odo) && tank.o1 !== null ? Math.max(0, odo - tank.o1) : 0);
    /** The open tank ends at the pump, at this odometer (null: at its last record): what the message says of it. */
    const close = (odo) => {
        run.l += tank.l0 - tank.l1;
        run.lost += restOf(odo);
        if (!tank.moved) return null;          // topped up twice in a row: nothing was driven
        const s = tank.sum(TH.tankKm, TH.tankL), rest = restOf(odo);
        if (s.km !== null) s.km = r1(s.km + rest);          // l100 stays that of the recorded part
        s.first = tank.first;
        s.gap = tank.gap;
        s.more = rest >= TH.moreKm;
        tanks.push(s);
        return { km: s.km, litres: s.gap ? null : s.litres, l100: s.l100, from: s.from, first: s.first, gap: s.gap, more: s.more };
    };

    /**
     * The trip's refuels, in their order: before it, and inside (the car was not switched off for it). Each: { litres; more: the last
     * kilometres before it are unrecorded, so more was filled; at: when it was seen, ms, null without a clock; odo: where it
     * was seen; lo: where the level was last known before it; tank: the one that ended, or null }.
     */
    function fuel(r) {
        let f0 = r.fuel0;
        const f1 = r.fuel1, t0 = startOf(r), t1 = endOf(r), ups = upsOf(r);
        // no clock: it stands where it was received. An odometer wholly behind says that it was driven before the last
        // ones: its level would make a fall here and a refuel of the next trip
        const top = isNum(r.odo1) ? r.odo1 : r.odo0;
        if (tank && r.start === null && isNum(top) && tank.top !== null && (top < tank.top || (top === tank.top && isNum(r.odo0) && r.odo0 < top))) return [];
        /** This odometer is at most sameKm after that one; one of them unknown: by the time driven, ms. */
        const near = (odo, from, ms) => (isNum(odo) && from !== null ? odo - from <= TH.sameKm : ms <= TH.sameMs);
        // The gauge is low after the stand: no car burns refuelL so soon. Up again at the last known level (a litre over it is a
        // splash): that is the trip's start, not a refuel. Over before it was up: the trip says nothing of the level
        if (tank && ups.length && ups[0].to <= tank.l1 + 1 + EPS && near(ups[0].odo, tank.o1, ups[0].at)) f0 = ups.shift().to;
        const low = !!tank && !ups.length && tank.l1 - Math.max(f0, f1) >= TH.refuelL - EPS && tank.o1 !== null && isNum(r.odo1) && r.odo1 - tank.o1 <= TH.lowKm;
        if (!isNum(f0) || !isNum(f1) || low) {
            if (tank) { tank.odo(r.odo0); tank.odo(r.odo1); }
            return [];
        }
        const whole = !ups.length && f1 - f0 >= TH.refuelL - EPS;           // seen by the two ends only (a row of 0.35.0): not where
        if (whole) ups.push({ from: f0, to: f1, odo: r.odo1, at: t1 - t0 });
        const out = [];
        /** A refuel: the open tank ended there (was: close()), and the next one begins. */
        const filled = (from, to, odo, lo, t, more, was) => {
            const fill = { litres: r1(to - from), more, at: r.start === null ? null : t, odo: numOr(odo), lo: numOr(lo), tank: was };
            out.push(fill);
            if (was) tanks[tanks.length - 1].end = { odo: fill.odo, lo: fill.lo, t };        // whose price that tank is counted at
            tank = new Tank(to, odo, t);
            tank.fill = fill;
        };
        /**
         * The gauge climbs on after the pump the open tank began at (in this trip, or the last one was over before it was up),
         * nothing burned in between: still that refuel, and these litres are its own. How near: to where that trip ended, as
         * kilometres unrecorded since say nothing.
         */
        const climbs = (from, to, odo, t, ms) => {
            const last = !out.length && tank.climbs && tank.o1 !== null;
            if (!tank.fill || !(out.length || tank.climbs) || to <= tank.l1 || from < tank.l0 - 1 - EPS || !near(last ? tank.o1 : odo, tank.o0, ms)) return false;
            tank.fill.litres = r1(tank.fill.litres + to - tank.l0);
            tank.l0 = to;
            tank.at(to, odo, t);
            return true;
        };
        if (!tank) {
            tank = new Tank(f0, r.odo0, t0);
            tank.first = true;
        } else if (!climbs(tank.l1, f0, r.odo0, t0, tank.to - tank.from)) {
            const rest = restOf(r.odo0), burnt = rest * TH.gapL100 / 100;
            if (f0 - tank.l1 >= TH.refuelL - EPS) {
                if (rest >= TH.gapKm && tank.l1 < burnt) { tank.gap = true; run.gaps++; }        // that far on what was left: a refuel is missing
                filled(tank.l1, f0, r.odo0, tank.o1, t0, rest >= TH.moreKm, close(r.odo0));
            } else {
                if (rest >= TH.gapKm && tank.l1 - f0 < burnt) { tank.gap = true; run.gaps++; }
                tank.at(f0, r.odo0, t0);
            }
        }
        ups.forEach((u) => {
            const t = t0 + (isNum(u.at) ? u.at : 0);
            if (climbs(u.from, u.to, whole && out.length ? r.odo0 : u.odo, t, t - tank.from)) return;
            if (!whole) tank.at(u.from, u.odo, t);
            filled(u.from, u.to, u.odo, isNum(u.lo) ? u.lo : u.odo, t, false, close(null));
        });
        if (!whole) tank.at(f1, r.odo1, t1);
        tank.climbs = r.climbs === true;
        return out;
    }

    /**
     * The counters after a trip, all since the history began, so that what lies between two rows is their difference and the
     * whole litres' steps do not add up: l: burned (the closed tanks, and the open one so far); lost: the kilometres unrecorded
     * right before a pump, whose litres nobody saw; gaps: the refuels that went by unrecorded; odo: the odometer, there: it is that of
     * the trip's end; backs: how often it went back; lo: where the level was last known, known: that is at the trip's end or near it.
     */
    function tally(r) {
        const top = isNum(r.odo1) ? r.odo1 : r.odo0;
        const before = r.start === null && isNum(top) && run.odo !== null && (top < run.odo || (top === run.odo && isNum(r.odo0) && r.odo0 < top));      // driven before the last ones: as in fuel()
        if (!before) [r.odo0, r.odo1].filter(isNum).forEach((v) => { if (run.odo !== null && v < run.odo) run.backs++; run.odo = v; });
        const there = run.odo !== null && (before || isNum(r.odo1) || endOf(r) - startOf(r) < TH.briefMs), lo = tank ? tank.o1 : null;
        after.push({
            l: run.l + (tank ? tank.l0 - tank.l1 : 0), lost: run.lost, gaps: run.gaps, backs: run.backs, odo: run.odo, there, lo,
            known: !!tank && (tank.to === endOf(r) || (there && lo !== null && run.odo - lo < TH.moreKm))
        });
    }

    rows.forEach((r, i) => {
        let warnings = [];
        // other wheels from this trip on: no habit yet, and what was said of the old ones is over
        for (; swap < swaps.length && swaps[swap].at <= r.sort; swap++) renew(st);
        if (qualified(r)) {
            const t0 = startOf(r), t1 = endOf(r);
            WHEELS.forEach((w) => {
                st[w].heard = isNum(r.p20[w]);
                if (!st[w].heard) return;
                st[w].period.push({ p: r.p20[w], t0, t1 });
                st[w].at = i;
            });
            // pumped tyres start again; a drop never does
            const up = WHEELS.map((w) => (st[w].heard ? st[w].rise() : null)), by = (bar) => up.map((v) => v !== null && v >= bar - EPS);
            const one = by(TH.pumpBar), all = by(TH.pumpAllBar).filter(Boolean).length >= TH.allWheels;
            WHEELS.forEach((w, k) => { if (all || one[k]) st[w].begin(st[w].heard ? st[w].period.slice(-TH.pumpN) : []); });
            const on = WHEELS.map((w) => st[w]).filter((x) => x.heard), far = on.some((x) => x.under() >= TH.farBar - EPS);
            on.forEach((x) => x.judge(far));
            const say = unsaid(st, 'told');
            if (say.length) {
                warnings = verdict(st, say, t1);
                note(st, 'told', saying(st, say));
            }
            last = { trip: r.trip, end: t1 };
        }
        if (sent) note(st, 'sent', sent(r.trip));
        const refuels = fuel(r);
        tally(r);
        if (warnings.length || refuels.length) facts.set(r.trip, { warnings, refuels });
    });
    return { facts, wheels: st, tank, tanks, last, n: rows.length - 1, after };
}

/**
 * What was driven and burned in the trips that began in [t0, t1) (ms; rows as from clean()), from the end of the last trip before
 * them to the end of the last one of them: so with what the recorder missed in between, the kilometres and the litres alike.
 * own(trip): a trip's own km, for when the odometer does not say. -> {
 *   trips: rows of the period (0: the rest is null),
 *   km, km_src: 'odo', or 'trips': their own km added up (the odometer unknown at an end, or it went back), or null,
 *   litres: null when the level was not known near both ends, or a refuel went by unrecorded,
 *   more: more was burned than these: 10 km or more unrecorded right before a pump,
 *   l100: from TH.curKm and TH.curL on, and by the odometer only (the trips' own km lack what the litres have),
 *   from: ms when the history begins inside the period (all is from there on), else null }
 */
function period(rows, t0, t1, own) {
    const a = rows.findIndex((r) => r.sort >= t0), n = a < 0 ? 0 : rows.slice(a).filter((r) => r.sort < t1).length;
    const out = { trips: n, km: null, km_src: null, litres: null, more: false, l100: null, from: null };
    if (!n) return out;
    const { after } = walk(rows.slice(0, a + n)), end = after[a + n - 1];
    let was = after[a - 1];
    if (!was) {
        // nothing before: from the first record on; the level may be known only from a later trip on
        const r0 = rows[0], x = rows.find((r) => isNum(r.fuel0) && isNum(r.fuel1)), lo = x ? numOr(x.odo0) : null;
        was = { l: 0, lost: 0, gaps: 0, backs: 0, odo: numOr(r0.odo0), there: isNum(r0.odo0), lo, known: x === r0 || (lo !== null && isNum(r0.odo0) && lo - r0.odo0 < TH.moreKm) };
        out.from = startOf(r0);
    }
    if (was.there && end.there && end.backs === was.backs) {
        out.km = r1(end.odo - was.odo);
        out.km_src = 'odo';
    } else {
        const km = rows.slice(a, a + n).map((r) => (own ? own(r.trip) : null)).filter(isNum);
        if (km.length) { out.km = r1(km.reduce((s, v) => s + v, 0)); out.km_src = 'trips'; }
    }
    if (!was.known || !end.known || end.gaps !== was.gaps) return out;
    const lost = end.lost - was.lost;
    out.litres = Math.max(0, r1(end.l - was.l));
    out.more = lost >= TH.moreKm;
    if (out.km_src === 'odo') {
        const km = (was.lo !== null && end.lo !== null ? end.lo - was.lo : out.km) - lost;        // of these litres
        if (km >= TH.curKm && out.litres >= TH.curL) out.l100 = r1(out.litres / km * 100);
    }
    return out;
}

/**
 * What a message about the last trip of this walk has to say of the tyres: what no message has said yet in this period while
 * the wheel is still lower: this trip's own news, and that of a trip without a message (it came late, was short, the bridge
 * was off; or its history came after its message). -> { warnings, said: for sent() above, or null }.
 */
function due(w) {
    const which = unsaid(w.wheels, 'sent');
    return which.length ? { warnings: verdict(w.wheels, which, w.last.end), said: saying(w.wheels, which) } : { warnings: [], said: null };
}

/**
 * The partner rule (report_calc.js slowWheels) has nothing to add about this wheel at the walk's last trip: its own loss was
 * said in this period, or (byHabit: the rule compared it with its usual difference) it was near its own habit in one of the
 * three trips the rule looks at: then it is the other wheel of the axle that was pumped. Left to the rule: a wheel without
 * temperatures, one just pumped, one in short trips only, and one far under the other in a car's first trips: it may have
 * been low from the start, so its habit is no answer.
 */
function quiet(w, wheel, byHabit) {
    const x = w.wheels[wheel];
    return x.level > 0 || (!!byHabit && x.loss !== null && !x.lower && w.n - x.at < TH.nowN);
}

/**
 * The numbers of «Состояние» (the API above but cars and car, and the money: report_price.js costs): rows as from clean(), state: state.json or null.
 * tyres.verdict is a list of warnings here ([]: none); report_pages.js puts it into words, and adds tyres.before and message.
 * marks: the changes of the wheels: one after the last trip counts too (nothing is known of these wheels yet; the old trips stay
 * in the series).
 */
function view(rows, state, marks, now) {
    const swaps = marks || [], w = walk(rows, undefined, swaps);
    const s = state && typeof state === 'object' ? state : {};
    const raw = s.tyres && typeof s.tyres === 'object' ? s.tyres : {};
    const good = rows.filter(qualified);
    const last = rows.length ? rows[rows.length - 1] : null;
    const swap = swaps.length ? swaps[swaps.length - 1] : null, pressed = lastSet(swaps);
    const idle = swap !== null && (last === null || swap.at > last.sort);            // changed after the last trip
    if (idle) renew(w.wheels);
    const series = good.slice(-TH.series), mine = since(rows, swaps, Infinity);
    const wheels = {};
    WHEELS.forEach((k) => {
        const x = w.wheels[k];
        wheels[k] = {
            now: x.now === null ? null : r3(x.now), base: x.base === null ? null : r3(x.base), loss: x.loss === null ? null : r3(x.loss), level: x.level,
            since: x.period.length ? x.period[0].t0 : null, need: Math.max(0, TH.baseMin - x.period.length), raw: idle ? null : numOr(raw[k])
        };
    });
    const need = Math.min.apply(null, WHEELS.map((k) => wheels[k].need));
    const down = WHEELS.filter((k) => w.wheels[k].level > 0 && w.wheels[k].lower);
    const cur = w.tank ? w.tank.sum(TH.curKm, TH.curL) : null;
    return {
        tyres: {
            wheels,
            series: series.map((r) => {
                const o = { t: startOf(r), trip: r.trip };
                WHEELS.forEach((k) => { o[k] = numOr(r.p20[k]); });
                return o;
            }),
            verdict: down.length ? verdict(w.wheels, down, endOf(good[good.length - 1])) : [],
            enough: need === 0, need,
            seen: mine.length < TH.baseMin || mine.some((r) => !!r.p20 && WHEELS.some((k) => isNum(r.p20[k]))),
            changed: swaps.filter((m) => m === swap || (series.length > 0 && m.at > startOf(series[0]) && m.at <= startOf(series[series.length - 1]))).map((m) => m.at),
            swap: pressed ? { at: pressed.at, set: pressed.set, undo: isNum(now) && now - pressed.set <= TH.undoMs } : null
        },
        fuel: {
            level_l: isNum(s.fuel_l) ? s.fuel_l : null, range_km: numOr(s.range_km), at: isNum(s.at) ? s.at : last ? last.end : null,
            seen: !rows.length || isNum(s.fuel_l) || rows.some((r) => isNum(r.fuel0) || isNum(r.fuel1)),
            current: cur ? { km: cur.km, litres: cur.litres, l100: cur.l100, since: cur.from, gap: w.tank.gap } : null,
            tanks: w.tanks.slice(-TH.tanks).reverse()
        }
    };
}

module.exports = { TH, WHEELS, CODES: ['tyre_loss', 'tyres_all'], CALC, at20, median, rowOf, clean, put, cut, upTo, qualified, sameFuel, marks: cleanMarks, mark, lastSet, since, walk, due, note, quiet, view, period };
