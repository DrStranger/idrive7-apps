'use strict';
/**
 * terms.js - the service intervals that a person says aloud («масло каждые 4 тысячи», server/VOICE.md «Intervals»), as the bridge hands them to the
 * receiver: which rows of the table of the car's state (health_rows.js) they can be of, between what bounds a number that was only heard is
 * believed, and how they are said back. Pure. What he sets by hand in the app has the wider bounds of health.js.
 *
 *   const Terms = require('./terms');
 *   Terms.IDS                       the rows that can have an interval by voice, the most usual first
 *   Terms.sane(rows, km, months)    are these numbers believable for every one of the rows (null: not said)
 *   Terms.clean(value)              another process's list -> [{ rows, km, months }] or null: anything odd in it, and nothing of it is believed.
 *                                   km and months both null: his own interval is put away
 *   Terms.textOf(list, bare)        «Записал: масло, воздушный и салонный фильтр каждые 4 000 км; масло в коробке каждые 40 000 км»; bare: without «Записал:»
 *   Terms.idOf(up)                  the id under which what was said as `up` is written down: the same each time, so a second try changes nothing
 *   Terms.isSaid(id)                is it such an id, and not one of the app's
 *   Terms.split(list)               the same with at most MAX rows an entry, as a mark takes them
 *   Terms.MAX                       rows in an entry, and entries in a list
 */
const crypto = require('crypto');
const Rows = require('./health_rows');

/** row: [km from, to, months from, to]. */
const LIMIT = Object.freeze({
    oil: [1000, 30000, 1, 36], air_filter: [1000, 100000, 1, 72], cabin_filter: [1000, 100000, 1, 60], gearbox_oil: [10000, 300000, 6, 240], transfer_oil: [10000, 300000, 6, 240], axle_oil: [10000, 300000, 6, 240],
    coupling_oil: [10000, 300000, 6, 240], spark_plugs: [5000, 200000, 6, 180], fuel_filter: [3000, 200000, 3, 180], coolant: [10000, 300000, 6, 180], belt: [20000, 300000, 12, 240], aux_belt: [10000, 300000, 6, 240],
    brake_fluid: [5000, 200000, 3, 96], pads_front: [3000, 200000, 3, 180], pads_rear: [3000, 200000, 3, 180], discs_front: [5000, 300000, 6, 240], discs_rear: [5000, 300000, 6, 240], tyres_summer: [5000, 150000, 12, 180],
    tyres_winter: [5000, 150000, 12, 180], tyres_all: [5000, 150000, 12, 180], wheel_swap: [3000, 60000, 3, 24], alignment: [3000, 200000, 3, 60], wipers: [3000, 100000, 1, 60], aircon: [5000, 200000, 3, 96], battery: [10000, 300000, 12, 180]
});
const MAX = 8;
const IDS = Object.freeze(Object.keys(LIMIT));
const whole = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const own = (o, k) => (Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined);

const sane = (rows, km, months) => rows.every((r) => { const l = LIMIT[r]; return (km === null || whole(km, l[0], l[1])) && (months === null || whole(months, l[2], l[3])); });

function clean(v) {
    if (!Array.isArray(v) || !v.length || v.length > MAX) return null;
    const out = [], had = new Set();
    for (const x of v) {
        if (!x || typeof x !== 'object' || !Array.isArray(own(x, 'rows')) || !x.rows.length || x.rows.length > MAX) return null;
        const km = own(x, 'km'), months = own(x, 'months'), rows = x.rows.slice();
        if (km === undefined || months === undefined || !rows.every((r) => typeof r === 'string' && IDS.indexOf(r) >= 0 && !had.has(r) && had.add(r)) || !sane(rows, km, months)) return null;
        out.push({ rows, km, months });
    }
    return out;
}
const split = (list) => [].concat(...list.map((x) => { const out = []; for (let i = 0; i < x.rows.length; i += MAX) out.push(Object.assign({}, x, { rows: x.rows.slice(i, i + MAX) })); return out; }));

/** The oils of the drive are one thing in several places: «масло в коробке, раздатке и редукторе», never «коробка» alone, that would be a new gearbox. The others as the table has them. */
const SHORT = { cabin_filter: 'салонный фильтр' }, PLACE = { gearbox_oil: 'коробке', transfer_oil: 'раздатке', axle_oil: 'редукторе', coupling_oil: 'муфте' };
const oilIn = (places) => 'масло в ' + (places.length > 1 ? places.slice(0, -1).join(', ') + ' и ' : '') + places[places.length - 1];
function names(rows) {
    const drive = rows.some((r) => own(PLACE, r)), at = (r) => (r === 'oil' && drive ? 'двигателе' : own(PLACE, r)), places = rows.filter(at);
    return rows.filter((r) => r === places[0] || !at(r)).map((r) => (at(r) ? oilIn(places.map(at)) : own(SHORT, r) || Rows.row(r).short)).join(', ').replace('воздушный фильтр, салонный фильтр', 'воздушный и салонный фильтр');
}
const plural = (n) => (n % 10 === 1 && n % 100 !== 11 ? 'год' : n % 10 >= 2 && n % 10 <= 4 && !(n % 100 >= 12 && n % 100 <= 14) ? 'года' : 'лет');
const everyKm = (km) => 'каждые ' + String(km).replace(/\B(?=(\d{3})+$)/g, ' ') + ' км';
const everyMonths = (m) => (m === 1 ? 'раз в месяц' : m === 6 ? 'раз в полгода' : m === 12 ? 'раз в год' : m === 18 ? 'раз в полтора года' : m % 12 ? 'раз в ' + m + ' мес.' : 'раз в ' + m / 12 + ' ' + plural(m / 12));

function textOf(list, bare) {
    const sorted = (rows) => rows.slice().sort((a, b) => IDS.indexOf(a) - IDS.indexOf(b));
    const set = list.filter((x) => x.km !== null || x.months !== null), back = [].concat(...list.filter((x) => set.indexOf(x) < 0).map((x) => x.rows));
    const said = set.map((x) => names(sorted(x.rows)) + ' ' + [x.km === null ? null : everyKm(x.km), x.months === null ? null : everyMonths(x.months)].filter(Boolean).join(' или ')).join('; ');
    const put = !back.length ? '' : back.length > 6 ? 'вернул расчёт, всего сроков: ' + back.length : 'вернул расчёт: ' + names(sorted(back));
    const s = [said && !bare ? 'Записал: ' + said : said, put].filter(Boolean).join('. ');
    return s.replace(/(^|\. )вернул/, (m, a) => a + 'Вернул');
}

/** An app's ids are 128 random bits: none begins like this. */
const SAID = '5a1d5a1d';
const idOf = (up) => SAID + crypto.createHash('sha256').update('term:' + up).digest('hex').slice(0, 24);
const isSaid = (id) => typeof id === 'string' && id.indexOf(SAID) === 0;

module.exports = { IDS, LIMIT, MAX, sane, clean, split, textOf, idOf, isSaid };
