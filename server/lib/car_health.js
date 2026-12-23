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
 *   w.facts.get(trip)     { warnings: [{ code: 'tyre_loss' | 'tyres_all', ... }], refuel } of a trip; none: nothing to say
 *   const a = H.walk(H.upTo(rows, trip), sent);                  the same as things stood at the end of that trip:
 *   H.due(a)              { warnings, said }: what a message about it has to say of the tyres (what none has said yet)
 *   H.note(a.wheels, 'sent', said)   one more message that has gone (of a trip after this one: this one came late)
 *   H.quiet(a, wheel, byHabit)   the partner rule (report_calc.js slowWheels) has nothing to add about this wheel
 *   H.view(rows, state)   the numbers of «Состояние» (below)
 *
 * ---- The API: GET /ui/api/car[?car=<id>] (lib/ui_web.js, report_pages.js carData), behind the login -----------------
 *
 * { cars: ['<id>', ...],           the cars with reports, by name; [] before the first report
 *   car: '<id>' | null,            the one asked for when it is in cars, else the car of the newest trip
 *   counting: n,                   after an update: the older trips whose row is still to come (three a minute; without one
 *                                  that failed); above 0 the rest is of a part of the history only: both pages say so and
 *                                  show none of it
 *   tyres: {
 *     wheels: { fl, fr, rl, rr: {  always all four, bar gauge at 20 °C, null when unknown
 *         now,                     the median of the wheel's last (up to) 3 qualified trips since it was last pumped; the last
 *                                  one alone when a wheel is 0.30 under its habit in it, or this one no longer 0.10 under
 *         base,                    its habit: the median of the first (up to) 5 since then; null under 3 trips
 *         loss,                    base - now (above 0: lower than its habit); null without base
 *         level,                   0 holds; 1 lost 0.15 bar, one more per 0.10 (never back down until pumped)
 *         since,                   ms: the t of the first trip since it was last pumped (series[].t); null: no trip
 *         need,                    trips still needed before the wheel is judged: 0..3
 *         raw } },                 the car's own last reading, bar, not brought to 20 °C
 *     series: [{ t, trip, tripThere, fl, fr, rl, rr }],   the qualified trips, oldest first, the newest 200; t: ms, the
 *                                  start; tripThere: false when the trip was deleted from the server (no page to link)
 *     verdict: '...' | null,       in words, when a wheel is lower than its habit now; else null
 *     enough: bool, need: 0..3,    at least one wheel is judged; else need: the trips still to go
 *     seen: bool },                false: 3 trips or more and never a pressure with its temperature, so none will be judged
 *   fuel: {
 *     level_l, range_km, at,       at the end of the newest trip (at: ms); null when unknown
 *     seen: bool,                  false: there are trips, and never a level in them
 *     current: { km, litres, l100, since, gap } | null,     since the last refuel; l100 from 50 km and 6 l on; null: no level
 *                                  ever; gap: a refuel went by unrecorded, so this tank gets no number
 *     tanks: [{ from, to, km, litres, l100 }] } }      the closed ones, newest first, at most 24; l100 from 100 km and 8 l on
 *
 * and in /ui/api/trip: report.warnings has the new texts among the others, and
 *   report.refuel: { text: '...', litres, tank: { km, l100 } | null } | null   (a report before 0.35.0: null)
 * --------------------------------------------------------------------------------------------------------------------
 *
 * Why this way (measured on 15 trips of an F40): a pressure comes in steps of 0.1 bar, but the mean over a trip's rows
 * at speed, brought to 20 °C, repeats within 0.012..0.024 bar from trip to trip, while the plain medians move by
 * 0.1..0.2 with the heat and the step. A wheel is judged against itself: a car may have 0.1 bar between left and right
 * as its own setting. The fuel comes in whole litres and sloshes by 1: a trip says nothing, a tank is good to about 5 %.
 */
const WHEELS = ['fl', 'fr', 'rl', 'rr'];
/** The calculation (report_web.js CALC) since which a report measured its trip for the history and has a row in health.json. */
const CALC = 4;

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
    tankKm: 100, tankL: 8,  // a closed tank has a number from both on ...
    curKm: 50, curL: 6,     // ... the current one
    series: 200,            // the page's trips ...
    tanks: 24               // ... and tanks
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
    return row;
}

/** What is usable of a health.json, by sort (then by trip). */
function clean(rows) {
    return (Array.isArray(rows) ? rows : []).filter((r) => r && typeof r === 'object' && typeof r.trip === 'string' && isNum(r.sort))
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

/** The refuels measured inside a trip (report_calc.js FuelUps): [{ from, to, odo, at }], what is usable of them. */
const upsOf = (r) => (Array.isArray(r.ups) ? r.ups : []).filter((u) => u && isNum(u.from) && isNum(u.to) && u.to - u.from >= TH.refuelL - EPS);

/* ---------------- both, trip by trip ---------------- */

/**
 * The history replayed, oldest trip first; what a trip says needs only the trips before it. sent(trip): what that trip's
 * message said of the tyres (due().said, kept in index.json), for due(); undefined: nothing.
 * -> { facts: Map(trip -> { warnings, refuel }) (only trips with something to say), wheels, tank (open, or null), tanks,
 *      last: the last qualified trip { trip, end } or null, n: the place of the last row }.
 */
function walk(rows, sent) {
    const facts = new Map();
    const st = {};
    WHEELS.forEach((w) => { st[w] = new Wheel(); });
    const tanks = [];
    let tank = null, last = null;

    /** The open tank ends: what the message says of it. */
    const close = () => {
        if (!tank.moved) return null;          // topped up twice in a row: nothing was driven
        const s = tank.sum(TH.tankKm, TH.tankL);
        tanks.push(s);
        return s.l100 === null ? null : { km: s.km, l100: s.l100 };
    };

    /** The trip's refuel, or null: before it, or inside (the car was not switched off for it). Several: their litres together. */
    function fuel(r) {
        const f0 = r.fuel0, f1 = r.fuel1, t0 = startOf(r), t1 = endOf(r);
        // no clock: it stands where it was received. An odometer wholly behind says that it was driven before the last
        // ones: its level would make a fall here and a refuel of the next trip
        const top = isNum(r.odo1) ? r.odo1 : r.odo0;
        if (tank && r.start === null && isNum(top) && tank.top !== null && top < tank.top) return null;
        if (!isNum(f0) || !isNum(f1)) {
            if (tank) { tank.odo(r.odo0); tank.odo(r.odo1); }
            return null;
        }
        const ups = upsOf(r);
        const whole = !ups.length && f1 - f0 >= TH.refuelL - EPS;           // seen by the two ends only (a short trip)
        if (whole) ups.push({ from: f0, to: f1, odo: r.odo1, at: t1 - t0 });
        let out = null;
        const filled = (litres, was) => { out = { litres: r1((out ? out.litres : 0) + litres), tank: was || (out && out.tank) }; };
        if (tank && f0 - tank.l1 >= TH.refuelL - EPS) {
            const from = tank.l1, u = ups[0];
            // the gauge still climbing after the pump: that refuel and the rise at the trip's start are one
            const same = !!u && (whole || (u.from <= f0 + 1 && (!isNum(u.odo) || !isNum(r.odo0) || u.odo - r.odo0 <= 2)));
            filled((same ? u.to : f0) - from, close());
            if (same) ups.shift();
            tank = same ? new Tank(u.to, u.odo, t0 + (u.at || 0)) : new Tank(f0, r.odo0, t0);
        } else if (!tank) tank = new Tank(f0, r.odo0, t0);
        else {
            const km = isNum(r.odo0) && tank.o1 !== null ? r.odo0 - tank.o1 : 0;
            if (km >= TH.gapKm && tank.l1 - f0 < km * TH.gapL100 / 100) tank.gap = true;
            tank.at(f0, r.odo0, t0);
        }
        ups.forEach((u) => {
            const t = t0 + (isNum(u.at) ? u.at : 0);
            if (!whole) tank.at(u.from, u.odo, t);
            filled(u.to - u.from, close());
            tank = new Tank(u.to, u.odo, t);
        });
        if (!whole) tank.at(f1, r.odo1, t1);
        return out;
    }

    rows.forEach((r, i) => {
        let warnings = [];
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
        const refuel = fuel(r);
        if (warnings.length || refuel) facts.set(r.trip, { warnings, refuel });
    });
    return { facts, wheels: st, tank, tanks, last, n: rows.length - 1 };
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
 * The numbers of «Состояние» (the API above but cars and car): rows as from clean(), state: state.json or null.
 * tyres.verdict is a list of warnings here ([]: none); report_pages.js puts it into words.
 */
function view(rows, state) {
    const w = walk(rows);
    const s = state && typeof state === 'object' ? state : {};
    const raw = s.tyres && typeof s.tyres === 'object' ? s.tyres : {};
    const good = rows.filter(qualified);
    const last = rows.length ? rows[rows.length - 1] : null;
    const wheels = {};
    WHEELS.forEach((k) => {
        const x = w.wheels[k];
        wheels[k] = {
            now: x.now === null ? null : r3(x.now), base: x.base === null ? null : r3(x.base), loss: x.loss === null ? null : r3(x.loss), level: x.level,
            since: x.period.length ? x.period[0].t0 : null, need: Math.max(0, TH.baseMin - x.period.length), raw: numOr(raw[k])
        };
    });
    const need = Math.min.apply(null, WHEELS.map((k) => wheels[k].need));
    const down = WHEELS.filter((k) => w.wheels[k].level > 0 && w.wheels[k].lower);
    const cur = w.tank ? w.tank.sum(TH.curKm, TH.curL) : null;
    return {
        tyres: {
            wheels,
            series: good.slice(-TH.series).map((r) => {
                const o = { t: startOf(r), trip: r.trip };
                WHEELS.forEach((k) => { o[k] = numOr(r.p20[k]); });
                return o;
            }),
            verdict: down.length ? verdict(w.wheels, down, endOf(good[good.length - 1])) : [],
            enough: need === 0, need,
            seen: rows.length < TH.baseMin || rows.some((r) => !!r.p20 && WHEELS.some((k) => isNum(r.p20[k])))
        },
        fuel: {
            level_l: isNum(s.fuel_l) ? s.fuel_l : null, range_km: numOr(s.range_km), at: isNum(s.at) ? s.at : last ? last.end : null,
            seen: !rows.length || rows.some((r) => isNum(r.fuel0) || isNum(r.fuel1)),
            current: cur ? { km: cur.km, litres: cur.litres, l100: cur.l100, since: cur.from, gap: w.tank.gap } : null,
            tanks: w.tanks.slice(-TH.tanks).reverse()
        }
    };
}

module.exports = { TH, WHEELS, CODES: ['tyre_loss', 'tyres_all'], CALC, at20, median, rowOf, clean, put, cut, upTo, qualified, walk, due, note, quiet, view };
