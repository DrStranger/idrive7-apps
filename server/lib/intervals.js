'use strict';
/**
 * intervals.js - how often a work is due on this very car, driven as it is driven (server/HEALTH.md «Intervals for the car», with the sources of every
 * number). Pure: tables and functions. The card: car_card.js; whose word counts: health.js.
 *
 *   const Intervals = require('./intervals');
 *   Intervals.of(row, card, use, said)     { km, months, parts, why } | null: nothing is known that would count it, so the usual one stands. row: health_rows.js;
 *                                          card: car_card.js make(); use: Intervals.use() or null; said: Claude's answer on this card (cleanSaid) or null
 *   Intervals.use(trips, today)            how it is driven, or null: too little to say. trips: [{ start (ms), km, max_kmh, g_lat, g_brake, runs }]
 *   Intervals.has(row, card, said)         what Claude says of the row itself: true (it has a term), false (this car has none), null (nothing, or it says that of a
 *                                          part that our own rules know this car to have)
 *   Intervals.ASK                          what may be asked of Claude and believed: { <row>: { km: [lo, hi] | null, months: [lo, hi] | null, none: bool } }
 *   Intervals.cleanSaid(raw)               { <row>: { km, months, none } } with what lies in those bounds, {} for none
 *
 * Cautious on purpose: for the person who keeps the car, never looser than the usual interval of health_rows.js, and never called the maker's.
 */
const Rows = require('./health_rows');

const isNum = (v) => typeof v === 'number' && isFinite(v);
const DAY = 86400000;

/* ---------------- how it is driven ---------------- */

const USE = Object.freeze({
    trips: 20, days: 30,            // fewer say nothing
    back: 365,                      // the last year of them
    minKm: 0.3,                     // moved in the yard: no trip
    shortKm: 5, shortShare: 0.5,    // «короче 5 км»: the engine does not get warm
    kmh: 160, g: 0.8, hardShare: 1 / 3     // a third of the trips with a measured run, that speed, or that much sideways or braking
});
/**
 * Only of the trips before the first day of this month: an interval that changed with every trip would move every term with it. What the history has
 * of a trip is its length, its highest speed and g and the runs that were measured; no dust and no town is told by anything.
 */
function use(trips, today) {
    const to = Date.parse(today.slice(0, 8) + '01T00:00:00Z'), l = (trips || []).filter((t) => isNum(t.start) && t.start < to && t.start >= to - USE.back * DAY && isNum(t.km) && t.km >= USE.minKm);
    if (l.length < USE.trips) return null;
    const at = l.map((t) => t.start), days = (Math.max(...at) - Math.min(...at)) / DAY;
    if (days < USE.days) return null;
    const share = (f) => l.filter(f).length / l.length;
    return {
        trips: l.length, days: Math.round(days), short: share((t) => t.km < USE.shortKm) >= USE.shortShare,
        hard: share((t) => t.runs > 0 || (isNum(t.max_kmh) && t.max_kmh >= USE.kmh) || (isNum(t.g_lat) && Math.abs(t.g_lat) >= USE.g) || (isNum(t.g_brake) && t.g_brake <= -USE.g)) >= USE.hardShare
    };
}

/* ---------------- the rules ---------------- */

const OIL_KM = [10000, 7000, 5000, 4000];
const POWERFUL_KW = 180;            // with all-wheel drive: as hard on its oils as a sporty engine
const HARD = 'ездите активно', SHORT = 'половина поездок или больше короче ' + USE.shortKm + ' км';
const engineRu = (c) => (c.sporty ? 'спортивный мотор' + (c.values.turbo ? ' с турбиной' : '') : 'мотор с турбиной');
const burns = (c) => c.values.power !== 'electric';

/** The oils of the drive: ordinary, or worked hard. */
function drive(c, u, easy, hard, what) {
    const strong = c.sporty || (c.values.awd === true && c.values.kw !== null && c.values.kw >= POWERFUL_KW), rough = !!u && u.hard, x = strong || rough ? hard : easy;
    return { km: x[0], months: x[1], parts: [what, strong ? (c.sporty ? engineRu(c) : 'полный привод и мощный мотор') : null, rough ? HARD : null].filter(Boolean) };
}
const GEARBOX = { auto: ['коробка-автомат', [60000, 72], [40000, 60]], dct: ['коробка-робот', [60000, 72], [40000, 60]], cvt: ['вариатор', [60000, 72], [40000, 60]], manual: ['механическая коробка', [80000, 72], [60000, 72]] };

const RULES = {
    oil(c, u) {
        const v = c.values, base = c.sporty ? 2 : v.turbo || c.direct ? 1 : v.turbo === false && v.power !== null ? 0 : -1, more = !!u && (u.hard || u.short);
        if (base < 0 || !burns(c)) return null;
        return { km: OIL_KM[Math.min(3, base + (more ? 1 : 0))], months: 12, parts: [base === 2 || v.turbo ? engineRu(c) : base === 1 ? 'мотор с прямым впрыском' : 'мотор без турбины', u && u.hard ? HARD : null, u && u.short ? SHORT : null].filter(Boolean) };
    },
    air_filter: (c) => (c.sporty ? { km: 20000, months: 24, parts: [engineRu(c)] } : null),
    cabin_filter: (c) => (c.sporty ? { km: 15000, months: 12, parts: [engineRu(c)] } : null),
    spark_plugs: (c) => (['petrol', 'hybrid'].indexOf(c.values.power) < 0 ? null : c.sporty ? { km: 40000, months: null, parts: [engineRu(c)] } : c.values.turbo ? { km: 50000, months: null, parts: [engineRu(c)] } : null),
    brake_fluid: (c, u) => (c.sporty || (u && u.hard) ? { km: null, months: 12, parts: [c.sporty ? engineRu(c) : null, u && u.hard ? HARD : null].filter(Boolean) } : null),
    gearbox_oil(c, u) { const g = burns(c) ? GEARBOX[c.values.gear] : null; return g ? drive(c, u, g[1], g[2], g[0]) : null; },
    transfer_oil: (c, u) => (burns(c) && c.values.awd === true ? drive(c, u, [60000, 72], [40000, 60], 'полный привод') : null),
    axle_oil: (c, u) => (burns(c) && c.values.awd === true ? drive(c, u, [60000, 72], [40000, 60], 'полный привод') : null),
    coupling_oil: (c, u) => (burns(c) && c.values.awd === true ? drive(c, u, [60000, 36], [40000, 36], 'полный привод') : null)
};

/* ---------------- Claude's word on what no rule knows ---------------- */

const E = Object.freeze;
const ASK = E({
    oil: E({ km: [4000, 15000], months: [6, 24], none: false }), air_filter: E({ km: [10000, 60000], months: [12, 60], none: false }), spark_plugs: E({ km: [20000, 120000], months: [24, 120], none: true }),
    coolant: E({ km: [40000, 240000], months: [24, 120], none: false }), belt: E({ km: [40000, 240000], months: [36, 180], none: true }), fuel_filter: E({ km: [15000, 120000], months: [12, 96], none: true }),
    gearbox_oil: E({ km: [30000, 120000], months: [36, 120], none: false }), transfer_oil: E({ km: [20000, 120000], months: [36, 120], none: true }), axle_oil: E({ km: [20000, 120000], months: [36, 120], none: true }),
    coupling_oil: E({ km: [20000, 120000], months: [24, 120], none: true })
});
const DRIVE = ['gearbox_oil', 'transfer_oil', 'axle_oil', 'coupling_oil'];
const own = (o, k) => (o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined);

function cleanSaid(raw) {
    const out = {};
    Object.keys(ASK).forEach((id) => {
        const x = own(raw, id), b = ASK[id], n = (k) => { const v = own(x, k); return Number.isInteger(v) && b[k] && v >= b[k][0] && v <= b[k][1] ? v : null; };
        if (own(x, 'none') === true) { if (b.none) out[id] = { km: null, months: null, none: true }; return; }
        const km = n('km'), months = n('months');
        if (km !== null || months !== null) out[id] = { km: km === null ? null : Math.round(km / 1000) * 1000, months, none: false };
    });
    return out;
}
/** Parts that a car surely has by its card, whatever Claude says: the plugs of petrol, the transfer case and the axle of a driven one with shafts. (The coupling is ours to guess.) */
const SURE = { spark_plugs: (c) => ['petrol', 'hybrid'].indexOf(c.values.power) >= 0, transfer_oil: (c) => burns(c) && c.values.awd === true, axle_oil: (c) => burns(c) && c.values.awd === true };
const has = (row, card, said) => { const x = own(said, row.id); return !x ? null : !x.none ? true : SURE[row.id] && SURE[row.id](card) ? null : false; };

/** His own or the usual term is only ever made stricter by Claude; where there is none, its number stands. */
function stricter(row, car, ours, x) {
    const usual = Rows.usual(row, car), base = ours || usual || { km: null, months: null }, least = (a, b) => (a === null ? b : b === null ? a : Math.min(a, b)), km = least(base.km, x.km), months = least(base.months, x.months);
    if (km === base.km && months === base.months) return ours;
    return { km, months, parts: (ours ? ours.parts : []).concat(['по данным Claude ' + (DRIVE.indexOf(row.id) >= 0 ? 'о трансмиссии' : 'о моторе')]) };
}

function of(row, card, u, said) {
    if (!card || row.until) return null;
    const rule = RULES[row.id], x = own(said, row.id);
    let r = rule ? rule(card, u) : null;
    if (x && !x.none) r = stricter(row, card.values, r, x);
    return r ? { km: r.km, months: r.months, parts: r.parts, why: r.parts.join(', ') } : null;
}

module.exports = { of, use, has, cleanSaid, ASK, USE };
