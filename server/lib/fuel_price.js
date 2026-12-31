'use strict';
/**
 * fuel_price.js - what the owner paid for a refuel (server/REPORTS.md «The price»): the words of a Telegram answer read
 * as a price, and the money of a tank or of a period. Pure functions; the bridge (tg/main.js) uses parse() alone, to
 * know a price from anything else, the receiver all of it.
 *
 *   const P = require('./fuel_price');
 *   P.parse('9 500 дин')          { values: [9500], per: null, cur: 'RSD' }        null: not a price
 *   P.parse('1.629 €/л')          { values: [1629, 1.629], per: 'l', cur: 'EUR' }   values: how the number may be read, the likelier first
 *   P.judge(parsed, { litres, more, cur })   { value, per: 'sum' | 'l', cur } or null: no reading of it is a price of this fuel
 *   P.perLitre(p)                 the price of a litre by a record of prices.json, or null (a sum, and the litres not known well)
 *   P.at(prices, t)               { perL, cur }: the price in force at t (the newest refuel before it with one), or null
 *   P.money(9500, 'RSD')          '9 500 дин';   P.litre(198.5, 'RSD') '198,50 дин/л';   P.about(7643, 'RSD') '≈7 640 дин';   P.each(31.87, 'RSD') '≈32 дин'
 *   P.exact(120.5, 'EUR')         '120,50 €': a sum as a paper has it, without its cents from a thousand on
 *   P.example('RSD', 48)          { sum: '9500', litre: '198/л' }: how a price for so many litres may be written, as parse() reads it
 *
 * A record of reports/<car>/prices.json: { n, id, odo, lo, t, litres, more, value, per, cur, at }: n: the answer's number
 * (tg/out/prices.json), id: the message answered, odo, lo, t: the refuel's place and time as in index.json tg_fuel, litres
 * and more: as the history has them today (report_price.js refresh), at: when it was answered. One from a paper (report_papers.js)
 * has no n: { id: 'paper-<n>', odo, lo, t, litres, more, value, per: 'l', cur, at, doc: the paper's id, typed?: the answer it replaced }.
 */
const S = require('./svg');
const Shape = require('./shape');

/** [the signs and words of a currency, its Russian short form, a litre's plausible price from .. to (at most four times)]. */
const CUR = {
    RSD: [['дин', 'динар', 'динара', 'динаров', 'din', 'dinara', 'rsd', 'рсд'], 'дин', 100, 400],
    EUR: [['€', 'eur', 'euro', 'евро'], '€', 0.9, 3.5],
    BAM: [['bam', 'марка', 'марки', 'марок'], 'BAM', 1.5, 6],
    HUF: [['ft', 'huf', 'форинт', 'форинта', 'форинтов'], 'Ft', 350, 1400],
    RON: [['ron', 'lei', 'leu', 'лей', 'лея', 'леев'], 'RON', 4, 16],
    BGN: [['лв', 'bgn', 'лев', 'лева', 'левов'], 'лв', 1.7, 6.5],
    MKD: [['ден', 'денар', 'денара', 'денаров', 'mkd'], 'MKD', 50, 200],
    ALL: [['all', 'lek', 'leke', 'лек', 'лека', 'леков'], 'ALL', 110, 440],
    CHF: [['chf', 'франк', 'франка', 'франков'], 'CHF', 1, 4],
    PLN: [['pln', 'zł', 'zl', 'злотый', 'злотых'], 'zł', 3.5, 14],
    CZK: [['czk', 'kč', 'kc', 'крон', 'кроны'], 'Kč', 22, 88],
    GBP: [['£', 'gbp', 'фунт', 'фунта', 'фунтов'], '£', 0.8, 3.2],
    USD: [['$', 'usd', 'доллар', 'доллара', 'долларов'], '$', 0.5, 2],
    TRY: [['₺', 'tl', 'try', 'лира', 'лиры', 'лир'], '₺', 25, 100],
    RUB: [['₽', 'руб', 'рубль', 'рубля', 'рублей', 'rub'], '₽', 35, 140],
    UAH: [['₴', 'грн', 'гривна', 'гривны', 'гривен', 'uah'], '₴', 35, 140]
};
const WORDS = new Map();
Object.keys(CUR).forEach((c) => CUR[c][0].forEach((w) => WORDS.set(w, c)));
const MAX_LEN = 40;
const MAX = 1e8;                         // from here on it is a telephone number
const DAY = 86400000;
const AHEAD_MS = DAY;                    // the price of a refuel a day after t counts at t too: the tank that ended there
const isNum = (v) => typeof v === 'number' && isFinite(v);
const known = (cur) => Object.prototype.hasOwnProperty.call(CUR, cur);

/** The readings of a number as people write it: «9 500», «9.500,00», «9500,5», «1.629»; [] for none. */
function numbers(s) {
    if (/^\d{1,3}( \d{3})+([.,]\d{1,2})?$/.test(s)) return [Number(s.replace(/ /g, '').replace(',', '.'))];
    if (/^\d{1,3}(\.\d{3})+,\d{1,2}$/.test(s)) return [Number(s.replace(/\./g, '').replace(',', '.'))];
    if (/^\d{1,3}(,\d{3})+\.\d{1,2}$/.test(s)) return [Number(s.replace(/,/g, ''))];
    // three digits after one sign: thousands to a Serbian, the tenth of a cent on a German pump
    if (/^\d{1,3}[.,]\d{3}$/.test(s)) return [Number(s.replace(/[.,]/, '')), Number(s.replace(',', '.'))];
    if (/^\d{1,3}([.,]\d{3}){2,}$/.test(s)) return [Number(s.replace(/[.,]/g, ''))];
    if (/^\d{1,7}([.,]\d{1,2})?$/.test(s)) return [Number(s.replace(',', '.'))];
    return [];
}

/** A whole message as a price, or null. Nothing but the number, a currency and «за литр» may stand in it. */
function parse(text) {
    if (typeof text !== 'string' || text.length > MAX_LEN) return null;
    let s = text.toLowerCase().replace(/[\s\u00a0\u202f]+/g, ' ').trim(), per = null, cur = null;
    const l = /^(.*?)(?: ?\/ ?(?:л|l|литр|liter|litre)| за (?:л|литр)| per (?:l|liter|litre))\.?$/.exec(s);
    if (l) { per = 'l'; s = l[1].trim(); }
    const m = /^([^\d\s.,]+)?\.? ?(\d[\d., ]*?) ?([^\d\s.,]+)?\.?$/.exec(s);
    if (!m || (m[1] && m[3])) return null;
    const word = m[1] || m[3];
    if (word) {
        cur = WORDS.get(word) || null;
        if (!cur) return null;
    }
    const values = numbers(m[2].trim()).filter((v) => v > 0 && v < MAX);
    return values.length ? { values, per, cur } : null;
}

/**
 * Which reading it is for a refuel of so many litres: the whole sum, or the price of a litre. No number is both: a refuel has 5 l at least,
 * and a currency's dearest litre costs at most four times its cheapest. more: the litres are only the least there may be.
 * o.cur: the currency when the words name none. -> { value, per, cur } or null.
 */
function judge(p, o) {
    const cur = p.cur || (known(o.cur) ? o.cur : 'EUR'), lo = CUR[cur][2], hi = CUR[cur][3];
    const fits = (v) => v >= lo && v <= hi;
    if (p.per !== 'l' && isNum(o.litres) && o.litres > 0) {
        const sum = p.values.find((v) => (o.more ? v / o.litres >= lo && v / o.litres <= hi * 10 : fits(v / o.litres)));
        if (sum !== undefined) return { value: sum, per: 'sum', cur };
    }
    const one = p.values.find(fits);
    return one === undefined ? null : { value: one, per: 'l', cur };
}

/** What is usable of a prices.json, by the refuel's time. */
function clean(list) {
    return (Array.isArray(list) ? list : []).filter((p) => p && typeof p === 'object' && isNum(p.value) && p.value > 0 && (p.per === 'l' || p.per === 'sum') && known(p.cur))
        .sort((a, b) => (a.t || 0) - (b.t || 0));
}

const KEEP = 500;               // records kept per car
/** reports/<car>/prices.json as report_store.js writes it: nothing in it that clean() would drop, each with the numbers and times that its price goes by. */
const ONE = Shape.obj({}, { id: Shape.str(64), n: Shape.whole(0, 1e15 - 1), at: Shape.time, t: Shape.opt(Shape.time), odo: Shape.opt(Shape.num), lo: Shape.opt(Shape.num), litres: Shape.opt(Shape.num), value: Shape.num });
const soundFile = (v) => Shape.isObj(v) && v.v === 1 && Shape.list(ONE, KEEP)(v.prices) && clean(v.prices).length === v.prices.length;

function perLitre(p) {
    if (!p || !isNum(p.value) || !(p.value > 0)) return null;
    if (p.per === 'l') return p.value;
    return p.more || !isNum(p.litres) || !(p.litres > 0) ? null : p.value / p.litres;
}

function at(prices, t) {
    const a = clean(prices).filter((p) => isNum(p.t) && p.t <= t + AHEAD_MS && perLitre(p) !== null);
    const p = a[a.length - 1];
    return p ? { perL: perLitre(p), cur: p.cur } : null;
}

const sign = (cur) => (known(cur) ? CUR[cur][1] : String(cur));
const spaced = (s) => s.replace(/^\d+/, (d) => d.replace(/\B(?=(\d{3})+$)/g, ' '));
/** v with as many decimals as it needs (none from 100 on, or when it is whole). */
const digits = (v) => spaced(S.num(v, v >= 100 || Math.abs(v - Math.round(v)) < 0.005 ? 0 : 2));
const sig = (v, n) => { const k = Math.pow(10, Math.max(0, Math.floor(Math.log10(v)) + 1 - n)); return Math.round(v / k) * k; };

const money = (v, cur) => (isNum(v) ? digits(v) + ' ' + sign(cur) : '—');
const exact = (v, cur) => (isNum(v) && v < 1000 && Math.abs(v - Math.round(v)) >= 0.005 ? S.num(v, 2) + ' ' + sign(cur) : money(v, cur));
/** A litre's price as he wrote it: a pump has up to three decimals, from 10 on two. */
const litre = (v, cur) => (isNum(v) ? spaced(S.num(v, Math.abs(v - Math.round(v)) < 1e-9 ? 0 : v >= 10 || Math.abs(v - Number(v.toFixed(2))) < 1e-9 ? 2 : 3)) + ' ' + sign(cur) + '/л' : '—');
/** An estimate: three digits that count. */
const about = (v, cur) => (isNum(v) && v > 0 ? '≈' + (v >= 10 ? spaced(S.num(sig(v, 3), 0)) : S.num(v, 1)) + ' ' + sign(cur) : '—');
/** The price of a kilometre or a litre: whole from 10 on, else two decimals. */
const each = (v, cur) => (isNum(v) && v > 0 ? '≈' + spaced(S.num(v, v >= 10 ? 0 : 2)) + ' ' + sign(cur) : '—');

/** What an answer could look like: the middle of the currency's prices (by their ratio), a little under a round number, as at a pump. */
function example(cur, litres) {
    const c = CUR[known(cur) ? cur : 'EUR'], one = Math.sqrt(c[2] * c[3]) * 0.99;
    return { sum: String(sig(one * (isNum(litres) && litres > 0 ? litres : 40), 2)), litre: S.num(one, one >= 10 ? 0 : 2) + '/л' };
}

/** One of a price's file for a year (older.js). */
const sound = (p) => ONE(p) && clean([p]).length === 1;

module.exports = { KEEP, soundFile, sound, parse, judge, clean, perLitre, at, money, exact, litre, about, each, example, CURRENCIES: Object.keys(CUR), MAX_LEN, MAX };
