'use strict';
/**
 * say_terms.js - the service intervals in what a person said (server/VOICE.md «Intervals»): what Claude is asked about them, and what of its answer is
 * believed. A part of say.js; the rows, their bounds and the words of the answer are lib/terms.js's, the numbers in his words say_sum.js's. Pure
 * functions; nothing here is written or logged.
 *
 *   const T = require('./say_terms');
 *   T.ITEM, T.RULES              the entry of the schema, and the rules of it in the prompt
 *   T.read(t, words)             what a piece of his words says of how often: { km: [..], months: [..], bare, runs } or { bad, runs }; null: he did not say that.
 *                                bare: a number alone («раз в 40»), taken for thousands of kilometres. runs: the numbers of it
 *   T.believed(list, q, t, taken)   the entries of an answer -> { terms: [{ rows, km, months }], car: its id | null } (Terms.clean's shape), or
 *                                { ask: 'terms' | 'limit' | 'car' | 'nocar' | 'none' | 'many' }: what he is asked or told instead; all or nothing.
 *                                q: say.js's, with cars: [{ car, here, names }] and mine: { all, last } (rows with an interval of his own, and those of
 *                                his last one) out of the hand-over; t: Sum.scan of his words; taken: the runs that a record has taken as money
 *
 * Two have to agree on every number: Claude, and the reading of his words here. A sum with its money, a mileage («на 40 тысячах»), a range, litres,
 * weeks and hours are no interval; nor is a number that nothing calls a distance («раз в год 4 тысячи», «каждый раз отдаю 8 тысяч»); a row counts only when he named it or a word for several.
 */
const Terms = require('../lib/terms');
const Me = require('../lib/me');
const Sum = require('./say_sum');

const ITEM = {
    type: 'object', additionalProperties: false, required: ['rows', 'words', 'km', 'months', 'car', 'action'],
    properties: {
        rows: { type: 'array', items: { type: 'string', enum: Terms.IDS }, description: 'What it is for' },
        words: { type: 'string', description: 'The words of how often, exactly as they stand in what he said' },
        km: { type: ['number', 'null'], description: 'Kilometres' },
        months: { type: ['number', 'null'], description: 'Months' },
        car: { type: 'string', description: 'The car, only when he names one; else empty' },
        action: { type: 'string', enum: ['set', 'back', 'back_all'], description: 'back: he wants his own interval gone' }
    }
};

const RULES = `Intervals: how often he wants something changed on his own car from now on. Not what others do or advise, and not when it was done last: «поменял масло на 40 тысячах» is a record with a mileage. A sum of money is never an interval, an interval never money or a mileage.
- One entry for each different interval, all its things in "rows". 4, «4к», «4 тысячи» are 4000 km, «раз в 40» is 40000; a mile is 1.609 km; a year is 12 months.
- «Масло» and «масляный фильтр» are oil. «Фильтра», «фильтры» are air_filter and cabin_filter, also beside the oil; «масло и фильтр» is oil alone. «Коробка» gearbox_oil, «раздатка» transfer_oil, «редуктор», «мост» axle_oil, «муфта», «халдекс» coupling_oil; «и так далее» after one of these: all four. «Тормозуха» brake_fluid.
- «Верни как было» is back: "rows" as he names them, else empty; back_all when he means all of them.
- A thing with a bare number («масло 4к») can be a price, a mileage or an interval: the verdict interval with an empty list.`;

const isNum = (v) => typeof v === 'number' && isFinite(v);
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const uniq = (l) => l.filter((x, i) => l.indexOf(x) === i);

/* ---------------- how often ---------------- */

const MILE = /^мил[ьяиюе]/, MILE_KM = 1.609, KM = /^(?:км|километр(?:а|ы|ов)?)$/, YEAR = /^(?:год(?:а|у|ик|ика|иков)?|лет)$/, MONTH = /^месяц(?:а|ев|у)?$/, TIMES = /^раза?$/;
/** «На 40 тысячах»: where the car was, and not how often. */
const WHERE = /^(?:тысячах|тыщах|километрах|пробеге)$/;
/** Units that no interval of ours has, and what is counted and not driven. */
const ODD = /^(?:л$|литр|недел|дн(?:я|ей)$|день$|час(?:а|ов)?$|минут|моточ|мото$|процент|бар$|градус|кг$|килограмм|раза?$)/;
/** Said of a number with «на»: a new interval, «поставь на 8 тысяч». */
const NEW = /(?<!\p{L})(?:интервал|срок|постав|став(?:ь|им)|смен|измен|увелич|уменьш|сделай)/u;
/** He speaks of how often at all. */
const OFTEN = /(?<!\p{L})(?:кажд(?!\p{L}* раз(?!\p{L}))|раза? (?:в|на) |ежегодн|ежемесячн|интервал|срок|период|регламент|не реже|чаще)/u;
/** What is said of money: a number beside it without «км» is a sum. */
const PAY = /(?<!\p{L})(?:отда(?:ю|ем|л|ешь|ет)|ухо(?:дит|дят|дило)|ушл[оа]|плач|плат|запл|выхо(?:дит|дят|дило)|вышл[оа]|обхо(?:дит|дят)|обош|сто(?:ит|ят|ил)|трач|трат|потра|цен[аыуе]|дорог|дешев|берут|бер[её]т|беру)/u;

function read(t, words) {
    const at = typeof words === 'string' ? Sum.at(t, words) : [];
    if (!at.length) return null;
    // the piece, with each number of it in its full length and the word after
    let [from, to] = at.find((a) => t.runs.some((r) => r.from < a[1] && r.to > a[0])) || at[0];
    const runs = t.runs.filter((r) => r.from < to && r.to > from), w = t.words, km = [], months = [];
    let bare = false, taken = -1;
    const bad = (why) => ({ bad: why, runs });
    for (const r of runs) {
        from = Math.min(from, r.from);
        to = Math.max(to, r.to);
        const a = w[r.to] || '';
        if (r.cur) return bad('money');
        if (r.back) return bad('back');
        if (!r.can.length || WHERE.test(a)) return bad('number');
        if (!r.every && w[r.from - 1] === 'на' && !NEW.test(w.join(' '))) return bad('where');
        if (TIMES.test(a) && w[r.to + 1] === 'в' && YEAR.test(w[r.to + 2] || '')) { months.push(12 / r.can[0]); taken = r.to + 2; continue; }
        if (YEAR.test(a) || MONTH.test(a)) { months.push(r.can[0] * (YEAR.test(a) ? 12 : 1)); taken = r.to; continue; }
        if (r.unit === 'litre' || (ODD.test(a) && !(TIMES.test(a) && r.big))) return bad('unit');
        // a distance has to be called one: «каждые», «раз в», «км», or the new number of an interval
        const mile = MILE.test(a), text = w.join(' ');
        if (!mile && !KM.test(a) && r.unit !== 'km' && (PAY.test(text) || !(r.every || w[r.from - 1] === 'или' || NEW.test(text)))) return bad('sum');
        const one = uniq(r.can.map((v) => (v < 500 && !r.big && !(KM.test(a)) ? v * 1000 : v)));
        if (one.length !== 1) return bad('number');
        if (!r.big && r.can[0] < 500) bare = true;
        km.push(mile ? Math.round(one[0] * MILE_KM / 100) * 100 : one[0]);
    }
    // a time without a number: «раз в год», «каждые полгода», «ежегодно»
    for (let i = from; i < Math.min(w.length, to + 1); i++) {
        if (i === taken || !w[i]) continue;
        const once = Sum.everyAt(w, i);
        if (/^ежегодн/.test(w[i]) || (once && YEAR.test(w[i]))) months.push(12);
        else if (once && /^полгода$/.test(w[i])) months.push(6);
        else if (/^ежемесячн/.test(w[i]) || (once && MONTH.test(w[i]))) months.push(1);
    }
    const k = uniq(km), m = uniq(months);
    if (k.length > 1 || m.length > 1 || k.length + m.length === 0 || m.some((x) => !Number.isInteger(x))) return bad('number');
    return { km: k, months: m, bare, runs };
}

/* ---------------- of what ---------------- */

const DRIVE = ['gearbox_oil', 'transfer_oil', 'axle_oil', 'coupling_oil'];
const IN_DRIVE = 'короб|раздат|редукт|мост|муфт|халдекс|акпп|мкпп|кпп|дифф|привод|трансмисс';
/** «Фильтра», «фильтры»: several of them; «масляного фильтра» is one. */
const FILTERS = '(?<!ого )(?<!\\p{L})фильтр(?:а|ы|ов|ам|ами|ах)(?!\\p{L})';
const re = (s) => new RegExp(s, 'u'), B = '(?<!\\p{L})';
const NAMED = {
    oil: re(B + 'масл(?!\\p{L}* (?:в|во|из|для|от) (?:\\p{L}+ )?(?:' + IN_DRIVE + '))'), air_filter: re('воздуш|воздух|' + FILTERS), cabin_filter: re('салон|пылев|микрофильтр|кабин|' + FILTERS), spark_plugs: re(B + 'свеч'),
    fuel_filter: re('топлив|соляр'), coolant: re('антифриз|тосол|охлажд'), belt: re(B + '(?:грм|ремен|ремн)'), aux_belt: re(B + '(?:ремен|ремн)'), brake_fluid: re('тормозух|тормозн\\p{L}* жидк|жидк\\p{L}* тормоз'),
    gearbox_oil: re('короб|акпп|кпп|dsg|трансмисс|вариатор|автомат'), transfer_oil: re('раздат'), axle_oil: re('редукт|' + B + 'мост|дифф'), coupling_oil: re('муфт|халдекс|haldex'),
    pads_front: re('колод'), pads_rear: re('колод'), discs_front: re('диск'), discs_rear: re('диск'), tyres_summer: re('резин|шин|покрыш'), tyres_winter: re('резин|шин|покрыш'), tyres_all: re('резин|шин|покрыш'),
    wheel_swap: re('переобу|колес|резин|шин'), alignment: re('развал|схожд'), wipers: re('щетк|дворник'), aircon: re('кондиц|кондер|климат|фреон'), battery: re('аккум|акб|батаре')
};
/** «И так далее» after one of the drive's: the others of it too. */
const REST = re('так далее|тому подобн|' + B + '(?:т д|тд|итд)(?!\\p{L})|остальн|трансмисс|привод');
function named(row, said) {
    return NAMED[row].test(said) || (DRIVE.indexOf(row) >= 0 && REST.test(said) && (DRIVE.some((r) => NAMED[r].test(said)) || /привод/.test(said)));
}
/** Rows whose usual end is a day: «антифриз раз в 5» is years as easily as thousands. */
const BY_TIME = ['coolant', 'brake_fluid', 'aircon', 'wipers', 'battery', 'wheel_swap'];

/* ---------------- on what car ---------------- */

const CAR = /^(?:(?:машин|тачк|автомоб)[а-я]*|авто|мо(?:й|я|ю|е|ей|ем|его|ему)|сво(?:й|я|ю|ей|ем|его)|наш(?:а|у|ей)?|эт(?:а|у|ой|ом|от)|эту|на|в|у|для|меня|ней|нее)$/, BMW = /^(?:бмв|бэх|бех|беха|бумер|bmw)/;
/** The car that he names: its id; null: one that we do not know, or that may be any of several. */
function carOf(name, q) {
    const cars = Array.isArray(q.cars) ? q.cars : [], here = cars.find((c) => c.here) || cars[0], w = Me.tokens(typeof name === 'string' ? name : '').filter((x) => !CAR.test(x));
    if (!w.length) return here.car;
    const his = (c) => Me.tokens(c.names.join(' ')), makes = (c) => !c.names.length || his(c).indexOf('bmw') >= 0;
    const hit = (c, x) => (BMW.test(x) ? makes(c) : his(c).some((y) => y === x || (x.length >= 3 && Me.fold(y) === Me.fold(x)) || (x.length >= 2 && /\d/.test(x) && Me.fold(y).indexOf(Me.fold(x)) >= 0)));
    // every word of the name has to fit («эм 135»: a letter by its sound says nothing)
    const fit = cars.filter((c) => w.some((x) => hit(c, x)) && w.every((x) => hit(c, x) || (x.length <= 3 && !/\d/.test(x))));
    if (fit.length) return fit.length === 1 ? fit[0].car : null;
    // (the name that he gave it, and it is the only one)
    const called = (q.me && Array.isArray(q.me.lines) ? q.me.lines : []).some((x) => x.kind === 'car' && w.some((y) => Me.fold(y).slice(0, 4) === Me.fold(x.word).slice(0, 4)));
    return called && cars.length === 1 ? here.car : null;
}

/* ---------------- all of it ---------------- */

function believed(list, q, t, taken) {
    const l = (Array.isArray(list) ? list : []).filter(isObj).slice(0, Terms.MAX + 1), said = t.words.filter(Boolean).join(' '), mine = q.mine || { all: [], last: [] };
    if (!l.length) return { ask: 'terms' };
    // (a hand-over without them is of a receiver that would not write it down)
    if (!Array.isArray(q.cars)) return { ask: 'terms' };
    if (!q.cars.length) return { ask: 'nocar' };
    const cars = uniq(l.map((x) => carOf(x.car, q)));
    if (cars.length !== 1 || cars[0] === null) return { ask: 'car' };
    const by = new Map();
    let missed = false;
    for (const x of l) {
        const back = x.action === 'back' || x.action === 'back_all', asked = uniq((Array.isArray(x.rows) ? x.rows : []).slice(0, 40).map((r) => (typeof r === 'string' ? r.trim().toLowerCase() : '')).filter((r) => Terms.IDS.indexOf(r) >= 0));
        let rows = asked.filter((r) => named(r, said)), km = null, months = null;
        if (back) {
            // (his own words have to ask for it; what is his is known of the car that he drives alone)
            if (!/(?<!\p{L})(?:верн|возвра|убер|отмен|сброс|забудь|удал|как был|обратно|обычн|свой расчет|по расчету)/u.test(said)) return { ask: 'terms' };
            if (!asked.length) rows = (cars[0] === (q.cars.find((c) => c.here) || q.cars[0]).car ? (x.action === 'back_all' ? mine.all : mine.last) : []).filter((r) => Terms.IDS.indexOf(r) >= 0);
            if (!asked.length && !rows.length) return { ask: 'none' };
        } else {
            const r = read(t, x.words), near = (a, b) => isNum(a) && Math.abs(a - b) <= b * 0.03;
            if (!r || r.bad || !OFTEN.test(said + ' ') || r.runs.some((y) => taken.indexOf(y) >= 0)) return { ask: 'terms' };
            // both read the same: a number that one of the two has not seen is asked about
            if (r.km.length ? !near(x.km, r.km[0]) : isNum(x.km)) return { ask: 'terms' };
            if (r.months.length ? !near(x.months, r.months[0]) : isNum(x.months)) return { ask: 'terms' };
            if (r.bare && (r.km[0] < 3000 || rows.some((y) => BY_TIME.indexOf(y) >= 0))) return { ask: 'terms' };
            km = r.km.length ? r.km[0] : null;
            months = r.months.length ? r.months[0] : null;
        }
        if (!rows.length) { missed = true; continue; }
        for (const r of rows) {
            const was = by.get(r);
            // «масло каждые 4 тысячи или раз в год» may come as two entries; two numbers of one kind for one thing cannot
            if (was && (back || was.back || (was.km !== null && km !== null && was.km !== km) || (was.months !== null && months !== null && was.months !== months))) return { ask: 'terms' };
            by.set(r, { back, km: was && was.km !== null ? was.km : km, months: was && was.months !== null ? was.months : months });
        }
    }
    if (!by.size || missed) return { ask: 'terms' };
    if (Array.from(by.values()).filter((x) => !x.back).length > Terms.MAX) return { ask: 'many' };
    for (const [r, x] of by) if (!Terms.sane([r], x.km, x.months)) return { ask: 'limit' };
    const same = new Map();
    Terms.IDS.filter((r) => by.has(r)).forEach((r) => { const x = by.get(r), k = x.km + '/' + x.months; if (!same.has(k)) same.set(k, { rows: [], km: x.km, months: x.months }); same.get(k).rows.push(r); });
    return { terms: Terms.split(Array.from(same.values())), car: cars[0] };
}

module.exports = { ITEM, RULES, read, believed, named, carOf };
