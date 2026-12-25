'use strict';
/**
 * say_sum.js - the numbers in what a person said (server/VOICE.md): which stand there, what they can mean, in what money. say.js holds every
 * number of Claude's answer against them. Pure functions; nothing here is written or logged.
 *
 *   const Sum = require('./say_sum');
 *   Sum.sumOf('полтора косаря')      1500; null when it cannot be read, or in more than one way («двадцатка»)
 *   const t = Sum.scan(text)         { words, runs, all, named }
 *     runs: [{ from, to, can, cur, unit, big, back, every }], the numbers one after another, each as long as it was said: its words, what it can mean (one value, two,
 *           or none: this cannot tell), the currency beside it, 'litre' | 'km' | 'other' | null, whether it has a word for a thousand, and
 *           the number that he put in its place («восемьсот, ой, нет, девятьсот»), and whether it says how often («каждые 4 тысячи», «раз в 40»): no money and no mileage
 *     all: every value that a number of it can have; named: the currencies that he names
 *   Sum.at(t, words)                 where that piece of his words stands in t.words: [[from, to]], [] when he did not say it
 *   Sum.everyAt(words, i)            «каждые», «раз в» stands before the word at i
 *   Sum.find(t, words)               the run that a piece of his words belongs to, in its full length: «десять» of «десять тысяч» is ten thousand. undefined: he
 *                                    did not say that; null: he did, and there is no number in it
 *   Sum.has(t, value)                did he say this number
 */
const NUMBER = {
    ноль: 0, один: 1, одна: 1, одну: 1, два: 2, две: 2, три: 3, четыре: 4, пять: 5, шесть: 6, семь: 7, восемь: 8, девять: 9, десять: 10, одиннадцать: 11, двенадцать: 12, тринадцать: 13, четырнадцать: 14,
    пятнадцать: 15, шестнадцать: 16, семнадцать: 17, восемнадцать: 18, девятнадцать: 19, двадцать: 20, тридцать: 30, сорок: 40, пятьдесят: 50, шестьдесят: 60, семьдесят: 70, восемьдесят: 80, девяносто: 90,
    сто: 100, двести: 200, триста: 300, четыреста: 400, пятьсот: 500, шестьсот: 600, семьсот: 700, восемьсот: 800, девятьсот: 900, полтора: 1.5, полторы: 1.5, пара: 2, пару: 2,
    // «на сорока пяти тысячах», «около восьми тысяч»
    двух: 2, трех: 3, четырех: 4, пяти: 5, шести: 6, семи: 7, восьми: 8, девяти: 9, десяти: 10, двенадцати: 12, пятнадцати: 15, двадцати: 20, тридцати: 30, сорока: 40, пятидесяти: 50, шестидесяти: 60, семидесяти: 70, восьмидесяти: 80, девяноста: 90, ста: 100
};
/** One word for a sum; two values: units or thousands, nobody can tell. */
const WHOLE = {
    сотка: [100], сотку: [100], сотня: [100], сотню: [100], полтинник: [50], полтос: [50], пятихатка: [500], пятихатку: [500], полкосаря: [500], полляма: [500000], поллимона: [500000], полмиллиона: [500000], полторашка: [1500], полторашку: [1500],
    трешка: [3, 3000], трешку: [3, 3000], пятерка: [5, 5000], пятерку: [5, 5000], десятка: [10, 10000], десятку: [10, 10000], пятнашка: [15, 15000], пятнашку: [15, 15000], двадцатка: [20, 20000], двадцатку: [20, 20000], тридцатка: [30, 30000], тридцатку: [30, 30000]
};
const THOUSAND = /^(?:к|k|тыс|тысяч[аиу]?|тыщ[аиу]?|штук[аиу]?|косар(?:ь|я|ей|и)|кус(?:ок|ка|ков)|тонн[аыу]?)$/;
/** ... that says a number without one before it. */
const ALONE = /^(?:тысяч[ау]|тыщ[ау]|штук[ау]|косарь|кусок|тонн[ау])$/;
const MANY = /^(?:тысяч|тыщ|штук|косарей|кусков|тонн)$/;
const MILLION = /^(?:лям(?:а|ов|ы)?|лимон(?:а|ов)?|миллион(?:а|ов)?|млн)$/;
const PIECES = /^штук[аиу]?$/;
const CURRENCY = [
    ['RSD', /^(?:дин|динар(?:а|ы|ов|чик[а-я]*)?|рсд|rsd|din|dinar[a-z]*)$/], ['EUR', /^(?:евро|евр[ыа]|еврик[а-я]*|eur|euro)$/], ['RUB', /^(?:руб|рубл(?:ь|я|и|ей)|рублик[а-я]*|деревянн(?:ых|ые)|rub)$/], ['USD', /^(?:доллар(?:а|ы|ов)?|бакс(?:а|ы|ов)?|usd)$/],
    ['UAH', /^(?:гривн(?:а|ы|у)|гривен|грн|uah)$/], ['BAM', /^(?:марк[аиу]|марок|bam|km)$/], ['HUF', /^(?:форинт(?:а|ы|ов)?|huf|ft)$/], ['RON', /^(?:лей|лея|леев|леи|ron)$/], ['BGN', /^(?:лев|лева|левов|bgn)$/], ['MKD', /^(?:денар(?:а|ы|ов)?|mkd)$/],
    ['ALL', /^(?:лек|лека|леки|леков)$/], ['CHF', /^(?:франк(?:а|и|ов)?|chf)$/], ['PLN', /^(?:злот(?:ый|ых|ые)|pln|zl)$/], ['CZK', /^(?:крон(?:а|ы|у)?|czk)$/], ['GBP', /^(?:фунт(?:а|ы|ов)?|gbp)$/], ['TRY', /^(?:лир(?:а|ы|у)?|try|tl)$/]
];
/** Words that are money only beside a number: «марка масла», «лев», «крона». */
const ONLY_BESIDE = ['BAM', 'BGN', 'CZK', 'ALL', 'RON', 'GBP', 'TRY', 'HUF'];
const LITRE = /^(?:л|литр(?:а|ы|ов|ик[а-я]*)?)$/, KM = /^(?:км|километр(?:а|ы|ов)?)$/;
const OTHER = /^(?:числа|январ[ья]|феврал[ья]|марта|апрел[ья]|мая|июн[ья]|июл[ья]|августа|сентябр[ья]|октябр[ья]|ноябр[ья]|декабр[ья]|год[а]?|лет|месяц(?:а|ев)?|недел[иья]|дн(?:я|ей)|день|час(?:а|ов)?|минут[аы]?|раз[а]?|процент(?:а|ов)?|мм|см|м|бар[а]?|атмосфер[ыа]?|градус(?:а|ов)?|колес[ао]?|колодк[иу]|свеч[иу]|шт|кг|кило|литров[а-я]*)$/;
const BACK = /^(?:ой|нет|точнее|вернее|верней|стоп|погоди(?:те)?|ошиб(?:ся|лась)|пардон|тьфу|есть)$/;
const FILLER = /^(?:за|на|в|и|а|ой|нет|не|то|есть|точнее|вернее|верней|стоп|погоди|погодите|там|ну|это|все|уже|было|вышло|всего|блин|раз|каждые|каждый)$/;
/** Between a number and nothing: these stand around a sum. */
const AROUND = /^(?:за|на|в|и|всего|где|то|примерно|около|вышло|отдал|заплатил)$/;
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const NEARLY = /^(?:примерно|где|то|около|этак|ну|так|эти)$/;
/** «каждые», «раз в», «раз на» before the word at i. */
function everyAt(w, i) {
    let k = i - 1;
    while (k >= 0 && NEARLY.test(w[k])) k--;
    return k >= 0 && (/^кажд(?:ые|ый|ую|ых|ое|ая)$/.test(w[k]) || (/^(?:в|на)$/.test(w[k]) && w[k - 1] === 'раз'));
}
const curOf = (w) => { const x = CURRENCY.find((c) => c[1].test(w)); return x ? x[0] : null; };

/** The words with the numbers made one: «9 500», «10.000», «1,5», «10к». '' stands for a stop between two of them. */
function split(text) {
    let s = ' ' + String(text).toLowerCase().replace(/ё/g, 'е').replace(/€/g, ' евро ').replace(/\$/g, ' долларов ').replace(/₽/g, ' рублей ') + ' ';
    s = s.replace(/(\d)[ .\u00a0\u202f](?=\d{3}(?!\d))/g, '$1').replace(/(\d),(\d{1,2})(?!\d)/g, '$1.$2').replace(/(\d)(\p{L})/gu, '$1 $2');
    return (s.match(/\d+(?:\.\d+)?|\p{L}+|[,;:.!?…—()]+/gu) || []).map((x) => (/^[\p{L}\d]/u.test(x) ? x : ''));
}
const isDigit = (w) => /^\d+(?:\.\d+)?$/.test(w);
const valueOf = (w) => (isDigit(w) ? Number(w) : own(NUMBER, w) ? NUMBER[w] : null);
const round = (v) => Math.round(v * 100) / 100;

/** What the words of one number mean: [] when this cannot tell. */
function read(w) {
    if (w.length === 1 && own(WHOLE, w[0])) return WHOLE[w[0]];
    // «тысяч пять» is five of them, about
    if (w.length === 2 && MANY.test(w[0]) && valueOf(w[1]) !== null) return read([w[1], w[0]]);
    let all = 0, part = null, last = Infinity, big = 0, half = false, two = false, digits = false;
    for (let i = 0; i < w.length; i++) {
        const x = w[i], n = valueOf(x);
        if (half && !THOUSAND.test(x) && !MILLION.test(x)) return [];
        if (n !== null) {
            if (part === null) part = n;
            // «198 90» on a pump
            else if (digits && isDigit(x) && x.length === 2 && w.length === 2) { part += n / 100; two = false; }
            // «восемь пятьсот»: the word for a thousand is left out
            else if (!big && !two && part >= 1 && part < 100 && part % 1 === 0 && n >= 100 && n < 1000 && n % 1 === 0) { all = part * 1000; part = n; two = true; }
            // «сто двадцать пять» grows smaller; anything else is two numbers
            else if (n >= last || last < 20 || n % 1 || digits || (last < 100 && n >= 10)) return [];
            else part += n;
            last = n; digits = isDigit(x);
        } else if (x === 'с' && w[i + 1] === 'половиной') {
            i++;
            if (part !== null) { part += 0.5; half = true; } else if (big) all += big / 2; else return [];
        } else if (THOUSAND.test(x) || MILLION.test(x)) {
            const by = THOUSAND.test(x) ? 1000 : 1e6;
            if ((big && by >= big) || two || (part === null && big)) return [];
            all += (part === null ? 1 : part) * by;
            part = null; last = Infinity; big = by; half = false; digits = false;
        } else return [];
    }
    if (part === null && !big) return [];
    // «десять двести» is not said to the end, «две с половиной» are units or thousands
    if (big && part !== null && part >= 1000) return [];
    const v = round(all + (part || 0));
    return half && !big ? [v, round(v * 1000)] : [v];
}

const isNumber = (w, i) => valueOf(w[i]) !== null || own(WHOLE, w[i]) || ALONE.test(w[i]) || (MILLION.test(w[i]) && !/^лимон/.test(w[i])) || (MANY.test(w[i]) && i + 1 < w.length && valueOf(w[i + 1]) !== null);

function scan(text) {
    const w = split(text), runs = [], all = new Set(), named = new Set();
    for (let i = 0; i < w.length; i++) {
        if (!w[i] || !isNumber(w, i)) continue;
        let j = i + 1;
        while (j < w.length && w[j] && !own(WHOLE, w[j]) && (valueOf(w[j]) !== null || ((THOUSAND.test(w[j]) || MILLION.test(w[j])) && !(MANY.test(w[j]) && MANY.test(w[i]))) || (w[j] === 'с' && w[j + 1] === 'половиной') || (w[j] === 'половиной' && w[j - 1] === 'с'))) j++;
        const piece = w.slice(i, j), after = w[j] || '', can = read(piece);
        const r = { from: i, to: j, can, cur: curOf(after) || (i && w[i - 1] && ['евро', 'долларов', 'рублей'].indexOf(w[i - 1]) >= 0 ? curOf(w[i - 1]) : null), unit: LITRE.test(after) ? 'litre' : KM.test(after) ? 'km' : OTHER.test(after) ? 'other' : null, big: piece.some((x) => THOUSAND.test(x) || MILLION.test(x)), back: null, every: everyAt(w, i) };
        runs.push(r);
        can.forEach((v) => all.add(v));
        // «четыре штуки» are four things as well; of a number that cannot be read, its pieces
        if (piece.length === 2 && PIECES.test(piece[1]) && valueOf(piece[0]) !== null) all.add(valueOf(piece[0]));
        if (!can.length) piece.forEach((x) => { if (valueOf(x) !== null) all.add(valueOf(x)); });
        i = j - 1;
    }
    // a pump writes three figures after the sign: «1,629»
    for (const m of String(text).matchAll(/(?<![\d.,])(\d{1,3})[.,](\d{3})(?![\d])/g)) all.add(Number(m[1] + '.' + m[2]));
    w.forEach((x, i) => { const c = x && curOf(x); if (c && (ONLY_BESIDE.indexOf(c) < 0 || runs.some((r) => r.to === i))) named.add(c); });
    runs.forEach((r, k) => {
        const n = runs[k + 1], between = n ? w.slice(r.to, n.from).filter(Boolean).filter((x, i) => !(i === 0 && (curOf(x) || LITRE.test(x) || KM.test(x)))) : [];
        if (n && between.length <= 5 && between.every((x) => FILLER.test(x)) && between.some((x) => BACK.test(x)) && (r.unit === n.unit || !r.unit || !n.unit)) r.back = n;
    });
    return { words: w, runs, all, named };
}

function at(t, words) {
    const w = split(words).filter(Boolean), out = [], pos = [];
    t.words.forEach((x, i) => { if (x) pos.push(i); });
    for (let i = 0; w.length && i + w.length <= pos.length; i++) if (w.every((x, k) => t.words[pos[i + k]] === x)) out.push([pos[i], pos[i + w.length - 1] + 1]);
    return out;
}
function find(t, words) {
    const l = at(t, words);
    if (!l.length) return undefined;
    const hit = l.map((a) => t.runs.filter((r) => r.from < a[1] && r.to > a[0])).filter((l) => l.length === 1).map((l) => l[0]);
    // the last one that is no litres and no kilometres
    return hit.filter((r) => !r.unit).pop() || hit.pop() || null;
}

const has = (t, v) => { for (const x of t.all) if (Math.abs(x - v) < 0.005) return true; return false; };

function sumOf(words) {
    const w = split(words).filter((x) => x && !AROUND.test(x) && !curOf(x)), can = w.length ? read(w) : [];
    return can.length === 1 ? can[0] : null;
}

module.exports = { scan, at, everyAt, find, has, sumOf, curOf };
