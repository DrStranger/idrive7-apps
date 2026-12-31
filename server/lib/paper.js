'use strict';
/**
 * paper.js - a receipt, a work order or another paper about the car, as Claude reads it from the owner's photo (server/PAPERS.md):
 * the shape the bridge asks for (tg/claude.js sends SCHEMA) and what of an answer is believed. Pure functions. The bridge and the
 * receiver both clean: the answer is made from a stranger's paper, and the bridge's files are another process's.
 *
 *   const P = require('./paper');
 *   P.SCHEMA                     output_config.format.schema: { papers: [...] }, [] when the photo shows no paper
 *   P.clean(answer, now)         { papers: [paper, ...] } or null (not an answer at all): the API's names -> ours
 *   P.again(paper, now)          a cleaned paper out of another process's file, by the same rules, or null
 *   P.typed(set, paper, now)     what the owner typed over a paper in the app, checked: { set } or { bad: the field that is no such thing | null }
 *   P.valueOf(paper, field)      a paper's value under the name that a set has for it;   P.whole(paper): its total is the fuel's amount
 *   P.withMine(paper, mine)      the paper as it was read with the owner's values (mine: a set, or several one over the other) in their places
 *   P.merge(field, from, mine, read, said)      what he did to a list (P.LISTS) on top of a later reading of it -> { mine, from }
 *   P.KIND_RU, P.SERVICE_RU      the kinds and the works in Russian
 *
 * A paper: { kind, title, pages: [1..], date: 'YYYY-MM-DD' | null, time: 'HH:MM' | null, seller, cur, total, odo,
 *   fuel: { litres, perL, sum, type, odd } | null       (kind 'fuel' only; the third number by the other two; odd: they do not agree)
 *   items: [{ name, orig, type, qty, sum }], services: [code], next: { km, date } | null, until: 'YYYY-MM-DD' | null, unclear,
 *                                                       (until: the last day of an insurance and the like; a paper read before 0.43.0 has no such member)
 *   doubts: [{ field, values }]                         (what Claude is not sure of: at most 3 fields, with at most 3 values each may have; the question's
 *                                                       words are ours, report_text.js: a sentence of Claude's could be one that a stranger's paper put there)
 *   said: [field] }                                     (after the owner's words: the fields they were about)
 * A field here is a key of a set: { kind, title, date, time, seller, cur, total, odo, litres, perL, items, services, next, until }.
 * Strings are short, of one line, with no control characters and no links that have a scheme, www. or t.me (a bare shop.eu can stay: a
 * seller may be called so); numbers are plausible, else null.
 */
const Price = require('./fuel_price');
const { CLOCK_MAX } = require('./shape');

const KIND_RU = Object.freeze({ fuel: 'Заправка', service: 'Сервис', insurance: 'Страховка и регистрация', road: 'Дороги, парковка, штрафы', other: 'Другое' });
const SERVICE_RU = Object.freeze({
    oil: 'масло в двигателе', oil_filter: 'масляный фильтр', air_filter: 'воздушный фильтр', cabin_filter: 'фильтр салона', fuel_filter: 'топливный фильтр',
    spark_plugs: 'свечи', gearbox_oil: 'масло в коробке', drive_oil: 'масло в муфте или редукторе', coolant: 'антифриз', brake_fluid: 'тормозная жидкость',
    brake_pads: 'тормозные колодки', brake_discs: 'тормозные диски', tyres: 'новые шины', wheel_swap: 'смена колёс', alignment: 'развал-схождение',
    battery: 'аккумулятор', wipers: 'щётки', aircon: 'кондиционер', inspection: 'техосмотр', diagnostics: 'диагностика', software: 'обновление ПО',
    suspension: 'подвеска', body: 'кузов', wash: 'мойка',
    // (0.43.0, for the table of the car's state, health_rows.js: drive_oil stays for the papers that do not say which one, and for the old ones)
    belt: 'ремень', transfer_oil: 'масло в раздатке', axle_oil: 'масло в редукторе', coupling_oil: 'масло в муфте',
    registration: 'регистрация', vignette: 'виньетка', insurance: 'страховка'
});
/** Why an app paper could not be read, by the job's `why`: for the app's row and the bridge's word in Telegram. Lower case, to stand after a colon. */
const WHY_RU = Object.freeze({
    type: 'такой файл не читаю, нужны фото или PDF', size: 'слишком большой файл', pixels: 'слишком большая картинка',
    pages: 'слишком длинный документ (больше ~15 страниц)', long: 'слишком длинный документ', nothing: 'не вижу здесь чека или документа',
    refused: 'Claude отказался это читать', file: 'файл не разобрать, снимите почётче и отправьте ещё раз',
    answer: 'так и не вышло, отправьте ещё раз', tries: 'так и не вышло, отправьте ещё раз', gone: 'файл пропал на сервере, отправьте ещё раз'
});
/** What an app paper waits for, by the job's `why`: for the app's row. */
const WAIT_RU = Object.freeze({
    busy: 'Claude сейчас не отвечает', request: 'Claude не принял запрос сервера, попробую ещё', disk: 'сервер пока не может прочитать файл',
    money: 'на счёте Claude кончились деньги или упёрлись в лимит', account: 'на счёте Claude кончились деньги или упёрлись в лимит',
    key: 'ключ Claude на сервере не подошёл', model: 'модель Claude недоступна этому ключу', limit: 'лимит на чтение в этом месяце исчерпан, прочитаю с 1-го числа'
});
/** The same for a paper that is there already, when his words or a page added in the app could not be read; else WHY_RU. */
const FIX_RU = Object.freeze({
    answer: 'Claude не справился, попробуйте ещё раз или исправьте руками', tries: 'Claude не справился, попробуйте ещё раз или исправьте руками', file: 'Claude не справился, попробуйте ещё раз или исправьте руками',
    nothing: 'Claude не справился, попробуйте ещё раз или исправьте руками', gone: 'страниц этого документа на сервере больше нет, исправьте его руками'
});
const TYPES = ['work', 'part', 'fluid', 'other'];
const MAX = Object.freeze({ papers: 10, items: 60, pages: 10, title: 60, seller: 60, name: 120, unclear: 200, fuelType: 30, doubts: 3, values: 3 });
/** What a list of lines typed by him may come to, bytes of its JSON; a longer one that was read may still be corrected, and grow by ITEMS_MORE. */
const ITEMS_BYTES = 16384, ITEMS_MORE = 1024;
/** The names of the fields: the API's -> ours. */
const FIELD = Object.freeze({
    kind: 'kind', title: 'title', date: 'date', time: 'time', seller: 'seller', currency: 'cur', total: 'total', odometer_km: 'odo', litres: 'litres', per_litre: 'perL', items: 'items', services: 'services', next_service: 'next', valid_until: 'until'
});
/** What may be asked about: only what changes a number, a date or the kind. */
const DOUBT = ['kind', 'date', 'currency', 'total', 'odometer_km', 'litres', 'per_litre'];
const DAY = 86400000;
/** How far ahead a paper may be good: a driving licence or a registration of many years; what is later was misread. */
const UNTIL = 20 * 366 * DAY;
const isNum = (v) => typeof v === 'number' && isFinite(v);

const str = (d) => ({ type: ['string', 'null'], description: d });
const num = (d) => ({ type: ['number', 'null'], description: d });
const obj = (properties) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
const orNull = (schema, description) => ({ anyOf: [schema, { type: 'null' }], description });

const SCHEMA = Object.freeze(obj({
    papers: {
        type: 'array',
        description: 'One entry per purchase or document. A receipt and the card slip of the same payment are one entry. Empty when nothing shown is a paper.',
        items: obj({
            kind: { type: 'string', enum: Object.keys(KIND_RU) },
            title: str('What the paper is, in Russian, a few words'),
            pages: { type: 'array', items: { type: 'integer' }, description: 'The numbers of the images it stands on, from 1' },
            date: str('The date of the purchase or the work, YYYY-MM-DD'),
            time: str('Its time, HH:MM, 24 hours'),
            seller: str('The brand or company name of the station, the workshop or the shop, as printed, no address'),
            currency: str('ISO 4217 code'),
            total: num('The amount to pay, tax included'),
            odometer_km: num('The mileage of the car written on the paper, km'),
            fuel: orNull(obj({
                litres: num('Litres of fuel'), per_litre: num('The price of a litre as charged'), sum: num('The amount for the fuel alone'), type: str('The fuel as printed')
            }), 'Only for kind fuel'),
            items: {
                type: 'array',
                description: 'Every work, part, fluid and other line, in the order of the paper; empty for a plain fuel receipt',
                items: obj({
                    name: { type: 'string', description: 'In Russian, short' }, orig: str('The line as printed, when it is not in Russian'),
                    type: { type: 'string', enum: TYPES }, qty: num('How many'), sum: num('The amount of the line')
                })
            },
            services: { type: 'array', items: { type: 'string', enum: Object.keys(SERVICE_RU) }, description: 'What was done or replaced; empty when none of these. drive_oil only when the paper does not say which of the three' },
            next_service: orNull(obj({ km: num('At which mileage, km'), date: str('YYYY-MM-DD') }), 'When the paper says when the next service is due'),
            valid_until: str('The last day of an insurance, a registration, an inspection, a vignette, YYYY-MM-DD'),
            unclear: str('What could not be read and is not asked in doubts, one short sentence in Russian; null when all is clear'),
            doubts: {
                type: 'array', description: 'At most 3 fields that can be read in more than one way, to be asked of the owner; as a rule empty',
                items: obj({
                    field: { type: 'string', enum: DOUBT },
                    values: { type: 'array', items: { type: 'string' }, description: 'The 2 or 3 values it may have, the likeliest first, each written as in its own field: 9195.5, 2026-11-05, fuel; empty when there are none' }
                })
            },
            said: { type: 'array', items: { type: 'string', enum: Object.keys(FIELD) }, description: 'Only with an owner_correction: the fields of this entry that his words give a value for; else empty' }
        })
    }
}));

/** One line, no control or direction characters, no links (https://..., www..., t.me/..., telegram.me/..., also with a digit or a «_» right before them); null when nothing is left. */
function line(v, max) {
    if (typeof v !== 'string') return null;
    const s = v.slice(0, max * 4).replace(/[a-z][a-z0-9+.-]{1,15}:\/\/\S*/gi, ' ').replace(/(?<![a-z])(?:www\.|t(?:elegram)?\.me\/)\S*/gi, ' ').replace(/[\p{C}\p{Z}\s]+/gu, ' ').trim();
    if (!s) return null;
    const c = Array.from(s);
    return c.length > max ? c.slice(0, max - 1).join('').trim() + '…' : s;
}

const within = (v, lo, hi) => (isNum(v) && v >= lo && v <= hi ? v : null);
const money = (v) => { const x = within(v, 0.01, Price.MAX); return x === null ? null : Math.round(x * 1000) / 1000; };

/** 'YYYY-MM-DD' of a real day from 2000 to `to` (ms), or null. */
function day(v, to) {
    const m = typeof v === 'string' ? /^(\d{4})-(\d\d)-(\d\d)$/.exec(v.trim()) : null;
    if (!m) return null;
    const t = Date.UTC(+m[1], +m[2] - 1, +m[3]), d = new Date(t);
    return d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3] && +m[1] >= 2000 && t <= to ? m[0] : null;
}

/** The fuel of a receipt: two of the three numbers give the third. null: not even a litre's price or the litres. */
function fuelOf(f, total) {
    if (!f || typeof f !== 'object') return null;
    let litres = within(f.litres, 0.5, 400), perL = money(f.per_litre), sum = money(f.sum);
    const odd = litres !== null && perL !== null && sum !== null && Math.abs(litres * perL - sum) > Math.max(0.02 * sum, 0.02);
    if (sum === null && litres !== null && perL !== null) sum = Math.round(litres * perL * 100) / 100;
    if (sum === null) sum = total;
    if (perL === null && litres !== null && sum !== null) perL = Math.round(sum / litres * 1000) / 1000;
    if (litres === null && perL !== null && sum !== null) litres = within(Math.round(sum / perL * 100) / 100, 0.5, 400);
    if (perL === null && litres === null) return null;
    return { litres, perL, sum, type: line(f.type, MAX.fuelType), odd };
}

/** A code of ours as it is written here: models up to 5.5 (Haiku, the fallback ones) may begin it with a capital. */
const code = (v) => (typeof v === 'string' ? v.trim().toLowerCase() : null);

/* ---------------- a field by itself: a doubt's value, and what the owner typed ---------------- */

const has = (o, k) => !!o && Object.prototype.hasOwnProperty.call(o, k);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const bytes = (v) => Buffer.byteLength(JSON.stringify(v));
const round = (v, n) => Math.round(v * Math.pow(10, n)) / Math.pow(10, n);
/** A line of his: null for an empty one, undefined when it is too long or holds what line() takes out. */
function words(v, max) {
    if (v === null) return null;
    if (typeof v !== 'string' || v.length > max * 8) return undefined;
    const s = v.replace(/[\p{C}\p{Z}\s]+/gu, ' ').trim();
    return !s ? null : Array.from(s).length <= max && line(s, max) === s ? s : undefined;
}
/** null stands for «not on the paper»; else fn's value, undefined for one that is none. */
const orNone = (fn) => (v, now) => { if (v === null) return null; const x = fn(v, now); return x === null ? undefined : x; };
function itemOf(x) {
    if (!x || typeof x !== 'object') return undefined;
    const opt = (k, fn) => (x[k] === undefined ? null : orNone(fn)(x[k]));
    const type = x.type === undefined || x.type === null ? 'other' : TYPES.indexOf(x.type) >= 0 ? x.type : undefined, name = words(x.name === undefined ? null : x.name, MAX.name);
    const y = { name: name === null ? undefined : name, orig: words(x.orig === undefined ? null : x.orig, MAX.name), type, qty: opt('qty', (v) => within(v, 0.001, 100000)), sum: opt('sum', money) };
    return Object.keys(y).some((k) => y[k] === undefined) ? undefined : y;
}
/** What each field may be: (value, now) -> the value as it is kept, undefined: no such thing. As strict as paperOf. */
const CHECK = {
    kind: (v) => (typeof v === 'string' && has(KIND_RU, v) ? v : undefined),
    title: (v) => words(v, MAX.title),
    date: orNone((v, now) => day(v, now + 2 * DAY)),
    time: orNone((v) => (typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : null)),
    seller: (v) => words(v, MAX.seller),
    cur: orNone((v) => (typeof v === 'string' && /^[A-Z]{3}$/.test(v) ? v : null)),
    total: orNone(money),
    odo: orNone((v) => (Number.isInteger(v) ? odo(v) : null)),
    litres: orNone((v) => { const x = within(v, 0.5, 400); return x === null ? null : round(x, 3); }),
    perL: orNone(money),
    items: (v) => {
        const l = Array.isArray(v) && v.length <= MAX.items ? v.map(itemOf) : null;
        return l && l.indexOf(undefined) < 0 ? l : undefined;
    },
    services: (v) => (Array.isArray(v) && v.every((c, i) => typeof c === 'string' && has(SERVICE_RU, c) && v.indexOf(c) === i) ? v.slice() : undefined),
    next: (v, now) => {
        if (v === null) return null;
        if (!v || typeof v !== 'object') return undefined;
        const km = v.km === undefined ? null : CHECK.odo(v.km), date = v.date === undefined ? null : orNone((x) => day(x, now + 6 * 366 * DAY))(v.date);
        return km === undefined || date === undefined ? undefined : km === null && date === null ? null : { km, date };
    },
    until: orNone((v, now) => day(v, now + UNTIL))
};
const FUEL = ['litres', 'perL'];

function typed(set, paper, now) {
    const keys = set && typeof set === 'object' && !Array.isArray(set) ? Object.keys(set) : [], out = {};
    if (!keys.length) return { bad: null };
    for (const k of keys) {
        const v = has(CHECK, k) ? CHECK[k](set[k], now) : undefined;
        if (v === undefined || (k === 'items' && bytes(v) > Math.max(ITEMS_BYTES, bytes(paper.items || []) + ITEMS_MORE))) return { bad: /^[A-Za-z_]{1,20}$/.test(k) ? k : null };
        out[k] = v;
    }
    const after = (k) => (has(out, k) ? out[k] : paper[k]);
    if (has(out, 'time') && out.time !== null && after('date') === null) return { bad: 'time' };
    const f = after('kind') === 'fuel' ? null : FUEL.find((k) => has(out, k));
    return f ? { bad: f } : { set: out };
}

function valueOf(p, field) {
    if (FUEL.indexOf(field) >= 0) return p.fuel ? p.fuel[field] : null;
    return field === 'total' && p.total === null && p.fuel ? p.fuel.sum : p[field] === undefined ? null : p[field];     // (until: not there in an old record)
}

/** The total stands for the fuel's amount only when nothing else is on the receipt. */
const whole = (p) => p.items.every((x) => x.sum === p.total);

/** litres * perL is the sum, as near as the figures of a pump are written. */
const agree = (l, p, s) => Math.abs(l * p - s) <= 0.01 * p + 0.005 * l + (Number.isInteger(s) ? 0.51 : 0.006);

/**
 * The fuel after the owner's values: what he typed stands. When the three no longer agree, the price of a litre follows from the litres and
 * the sum, unless he typed it: then nothing else is changed (a number read right must not go wrong unseen), and `odd` asks him. The total is
 * what was paid, it is never worked out from the other two.
 */
function fuelWith(read, p, mine) {
    if (p.kind !== 'fuel') return null;
    const f = read.fuel || { litres: null, perL: null, sum: null, type: null, odd: false }, all = whole(read) || whole(p), paid = has(mine, 'total') && all;
    const l = has(mine, 'litres'), u = has(mine, 'perL');
    if (!l && !u && !paid) return read.fuel;
    let litres = l ? mine.litres : f.litres, perL = u ? mine.perL : f.perL, sum = paid ? p.total : f.sum === null && all ? p.total : f.sum;
    if (litres !== null && perL !== null && sum !== null && !agree(litres, perL, sum)) {
        if (!u) perL = null; else if (l && !all) sum = null;
    }
    if (sum === null && litres !== null && perL !== null) sum = round(litres * perL, 2);
    if (perL === null && litres !== null && sum !== null && !(u && mine.perL === null)) perL = round(sum / litres, 3);
    if (litres === null && perL !== null && sum !== null && !(l && mine.litres === null)) litres = within(round(sum / perL, 2), 0.5, 400);
    if (perL === null && litres === null) return null;
    return { litres, perL, sum, type: f.type, odd: litres !== null && perL !== null && sum !== null && Math.abs(litres * perL - sum) > Math.max(0.02 * sum, 0.02) };
}

function withMine(read, mine) {
    const p = Object.assign({}, read);
    ['kind', 'title', 'date', 'time', 'seller', 'cur', 'total', 'odo', 'items', 'services', 'next', 'until'].forEach((k) => { if (has(mine, k)) p[k] = mine[k]; });
    if (p.date === null) p.time = null;
    p.fuel = fuelWith(read, p, mine);
    return p;
}

/* ---------------- what he did to a list, over a later reading of it ---------------- */

/** The fields that are made of parts: he changes a line, not «the lines», so a later reading brings its other lines. */
const LISTS = Object.freeze(['items', 'services', 'next']);
const LINE = ['name', 'orig', 'type', 'qty', 'sum'];
/** A name without what two readings of one line may write otherwise. */
const plain = (s) => (s === null || s === undefined ? '' : String(s).toLowerCase().replace(/ё/g, 'е').replace(/[^\p{L}\p{N}]+/gu, ' ').trim());
const alike = (k, a, b) => (k === 'name' || k === 'orig' ? plain(a) === plain(b) : a === b);
const sameOrig = (a, b) => plain(a.orig) !== '' && plain(a.orig) === plain(b.orig), sameName = (a, b) => plain(a.name) === plain(b.name);

/** Which line of `mine` each line of `from` became (its place, -1: he took it out): the same one, by the printed words, by the name, by its place between two known ones. */
function became(from, mine) {
    const to = from.map(() => -1), free = mine.map(() => true);
    const join = (i, j) => { if (j >= 0) { to[i] = j; free[j] = false; } };
    from.forEach((l, i) => { if (mine[i] && same(l, mine[i])) join(i, i); });
    [same, sameOrig, sameName].forEach((fits) => from.forEach((l, i) => { if (to[i] < 0) join(i, mine.findIndex((m, j) => free[j] && fits(l, m))); }));
    from.forEach((l, i) => {
        if (to[i] >= 0) return;
        const lo = i ? to.slice(0, i).reduce((a, j) => Math.max(a, j), -1) : -1, after = to.slice(i + 1).filter((j) => j > lo), hi = after.length ? Math.min(...after) : mine.length;
        join(i, mine.findIndex((m, j) => free[j] && j > lo && j < hi));
    });
    return to;
}

/**
 * The lines: from: as they were read, without his doing; mine: as he left them; read: a later reading; said: his words of that reading are about the lines. Each
 * line he changed, took out or added stays so in the new reading, what he did not touch is as it is read now, and lines not known before (a page more) come
 * in. Claude is told his values and repeats them as a rule, so a line is known by either of its two forms. His later words change a line of his only
 * when they give it a third value: the one he typed is what Claude was told, the one read before is what the photo still shows.
 */
function mergeItems(from, mine, read, said) {
    const to = became(from, mine), out = read.map((l) => ({ line: l, base: l, free: true })), still = [], did = [];
    from.forEach((l, i) => { if (to[i] >= 0 && same(l, mine[to[i]])) still.push(l); else did.push({ was: l, now: to[i] < 0 ? null : mine[to[i]], at: to[i] < 0 ? i : to[i] }); });
    mine.forEach((l, j) => { if (to.indexOf(j) < 0) did.push({ was: null, now: l, at: j }); });
    const find = (fits) => { const x = out.find((y) => y.free && fits(y.line)); if (x) x.free = false; return x || null; };
    const settle = (fits) => did.forEach((d) => { if (!d.x) d.x = find((l) => fits(d, l)); });
    // what he left alone takes its own line first: of two alike he took out one, the other is not it
    const left = still.filter((l) => !find((y) => same(y, l)));
    settle((d, l) => d.now && same(d.now, l));
    settle((d, l) => d.was && same(d.was, l));
    left.forEach((l) => find((y) => sameOrig(y, l) || sameName(y, l)));
    settle((d, l) => {
        const known = [d.was, d.now].filter((y) => y && (sameOrig(y, l) || sameName(y, l)));
        // (a line taken out, or added, is this one only with its amount: else it may be another of that name, and is shown)
        return d.was && d.now ? known.length > 0 : known.some((y) => y.sum === l.sum || (!d.was && (y.sum === null || l.sum === null)));
    });
    // named otherwise this time: by its amount, when only one line has it
    settle((d, l) => d.was && d.now && l.sum !== null && (l.sum === d.was.sum || l.sum === d.now.sum) && out.filter((y) => y.free && y.line.sum === l.sum).length === 1);
    did.forEach((d) => {
        const x = d.x;
        if (d.was && d.now) {
            if (!x) { if (!said) d.add = { line: d.now, base: d.was }; return; }                    // (his words took it out)
            const l = Object.assign({}, x.line), b = Object.assign({}, x.line);
            LINE.filter((k) => !same(d.was[k], d.now[k])).forEach((k) => {
                if (said && !alike(k, x.line[k], d.was[k]) && !alike(k, x.line[k], d.now[k])) return;
                l[k] = d.now[k];
                if (alike(k, x.line[k], d.now[k])) b[k] = d.was[k];
            });
            x.line = l;
            x.base = b;
        } else if (d.was) {
            if (x) x.line = null; else d.add = { line: null, base: d.was };
        } else if (!x) d.add = { line: d.now, base: null };
        else if (d.now.sum !== null || x.line.sum === null) { x.line = d.now; x.base = null; }       // (else the paper has the amount that he left open)
    });
    // at its place among the lines that are shown (one taken out: among all)
    did.filter((d) => d.add).sort((a, b) => a.at - b.at).forEach((d) => {
        let i = 0, n = 0;
        while (i < out.length && n < d.at) { if (!d.add.line || out[i].line) n++; i++; }
        out.splice(i, 0, d.add);
    });
    return { mine: out.map((x) => x.line).filter(Boolean).slice(0, MAX.items), from: out.map((x) => x.base).filter(Boolean).slice(0, MAX.items) };
}

/** The same for a list of works: what he ticked stays, what he took off stays off. */
function mergeServices(from, mine, read) {
    const on = mine.filter((c) => from.indexOf(c) < 0), off = from.filter((c) => mine.indexOf(c) < 0);
    return { mine: read.filter((c) => off.indexOf(c) < 0 && on.indexOf(c) < 0).concat(on), from: read.filter((c) => on.indexOf(c) < 0 && off.indexOf(c) < 0).concat(off) };
}

/** ... and for the next service: its kilometres and its day apart. */
function mergeNext(from, mine, read, said) {
    const none = { km: null, date: null }, f = from || none, m = mine || none, t = read || none, a = {}, b = {};
    ['km', 'date'].forEach((k) => {
        const his = f[k] !== m[k] && !(said && t[k] !== f[k] && t[k] !== m[k]);
        a[k] = his ? m[k] : t[k];
        b[k] = his && t[k] === m[k] ? f[k] : t[k];
    });
    const whole1 = (x) => (x.km === null && x.date === null ? null : x);
    return { mine: whole1(a), from: whole1(b) };
}

/** from equal to mine in the answer: nothing of his is left. */
const merge = (field, from, mine, read, said) => (field === 'items' ? mergeItems : field === 'services' ? mergeServices : mergeNext)(from, mine, read, said);

/** What Claude is not sure of (or our own list of it, looked at again): only fields that the paper has, with values that can be ones. */
function doubtsOf(list, fuel, now) {
    const out = [];
    (Array.isArray(list) ? list : []).slice(0, 20).forEach((d) => {
        const name = d && typeof d === 'object' ? code(d.field) : null, field = DOUBT.map((k) => FIELD[k]).find((k) => k.toLowerCase() === name) || (DOUBT.indexOf(name) >= 0 ? FIELD[name] : null);
        if (!field || out.length >= MAX.doubts || out.some((x) => x.field === field) || (FUEL.indexOf(field) >= 0 && !fuel)) return;
        const num = ['total', 'odo', 'litres', 'perL'].indexOf(field) >= 0;
        const values = (Array.isArray(d.values) ? d.values : []).slice(0, 10).map((v) => {
            const s = typeof v === 'string' ? v.trim() : v;
            const x = typeof s !== 'string' ? s : num ? (/^\d{1,9}([.,]\d{1,3})?$/.test(s) ? Number(s.replace(',', '.')) : null) : field === 'cur' ? s.toUpperCase() : field === 'kind' ? code(s) : s;
            return x === null || x === undefined ? undefined : CHECK[field](x, now);
        }).filter((v, i, a) => v !== undefined && a.indexOf(v) === i).slice(0, MAX.values);
        out.push({ field, values });
    });
    return out;
}
const saidOf = (list) => (Array.isArray(list) ? list : []).slice(0, 40).map((v) => (has(FIELD, code(v)) ? FIELD[code(v)] : Object.keys(FIELD).map((k) => FIELD[k]).find((k) => k === v) || null))
    .filter((v, i, a) => v !== null && a.indexOf(v) === i);

/* ---------------- the whole of it ---------------- */

function paperOf(p, now) {
    const kind = p && typeof p === 'object' ? code(p.kind) : null;
    if (kind === null || !Object.prototype.hasOwnProperty.call(KIND_RU, kind)) return null;
    const cur = typeof p.currency === 'string' && /^[A-Za-z]{3}$/.test(p.currency.trim()) ? p.currency.trim().toUpperCase() : null;
    const total = money(p.total), time = typeof p.time === 'string' ? /^([01]\d|2[0-3]):[0-5]\d/.exec(p.time.trim()) : null;
    const list = (v, max) => (Array.isArray(v) ? v.slice(0, max) : []);
    const date = day(p.date, now + 2 * DAY);
    const items = list(p.items, MAX.items).map((x) => {
        const name = x && typeof x === 'object' ? line(x.name, MAX.name) : null;
        return name === null ? null : { name, orig: line(x.orig, MAX.name), type: TYPES.indexOf(code(x.type)) >= 0 ? code(x.type) : 'other', qty: within(x.qty, 0.001, 100000), sum: money(x.sum) };
    }).filter(Boolean);
    const n = p.next_service && typeof p.next_service === 'object' ? { km: odo(p.next_service.km), date: day(p.next_service.date, now + 6 * 366 * DAY) } : null;
    // the total stands for the fuel's amount only when nothing else is on the receipt
    const fuel = kind === 'fuel' ? fuelOf(p.fuel, whole({ items, total }) ? total : null) : null;
    return {
        kind, title: line(p.title, MAX.title),
        pages: list(p.pages, MAX.pages).filter((v, i, a) => Number.isInteger(v) && v >= 1 && v <= MAX.pages && a.indexOf(v) === i),
        date, time: date && time ? time[0] : null, seller: line(p.seller, MAX.seller), cur, total,
        odo: odo(p.odometer_km), fuel, items,
        services: list(p.services, 40).map(code).filter((v, i, a) => Object.prototype.hasOwnProperty.call(SERVICE_RU, v) && a.indexOf(v) === i),
        next: n && (n.km !== null || n.date !== null) ? n : null, until: day(p.valid_until, now + UNTIL), unclear: line(p.unclear, MAX.unclear),
        doubts: doubtsOf(p.doubts, kind === 'fuel', now), said: saidOf(p.said)
    };
}

function odo(v) {
    const x = within(v, 1, 2000000);
    return x === null ? null : Math.round(x);
}

function clean(answer, now) {
    if (!answer || typeof answer !== 'object' || !Array.isArray(answer.papers)) return null;
    return { papers: answer.papers.slice(0, MAX.papers).map((p) => paperOf(p, now)).filter(Boolean) };
}

/** A paper that was cleaned and stored, looked at again (the bridge's file): the same rules under its own names. */
function again(p, now) {
    if (!p || typeof p !== 'object') return null;
    const f = p.fuel && typeof p.fuel === 'object' ? { litres: p.fuel.litres, per_litre: p.fuel.perL, sum: p.fuel.sum, type: p.fuel.type } : null;
    return paperOf(Object.assign({}, p, { currency: p.cur, odometer_km: p.odo, next_service: p.next, valid_until: p.until, fuel: f }), now);
}

/* ---------------- on the disk ---------------- */

const text = (v) => v === undefined || v === null || (typeof v === 'string' && v.length <= 400);
/** Is this a paper as paperOf() and withMine() leave it? Each field by CHECK; one that is not there is an old record's. (A day as some clock of a server may have let it in: shape.js. Texts by their length alone: what line() takes out has changed) */
function keeps(p) {
    if (!p || typeof p !== 'object' || Array.isArray(p) || !has(KIND_RU, p.kind)) return false;
    const fine = (k) => !has(p, k) || CHECK[k](p[k], CLOCK_MAX) !== undefined, num = (v) => v === null || isNum(v), f = p.fuel, works = (k) => !has(p, k) || (Array.isArray(p[k]) && p[k].length <= 100 && p[k].every((c) => typeof c === 'string' && c.length <= 40));
    return ['date', 'time', 'cur', 'total', 'odo', 'next', 'until'].every(fine) && ['title', 'seller', 'unclear'].every((k) => text(p[k])) && works('services') && works('works') && works('said') &&
        (!has(p, 'items') || (Array.isArray(p.items) && p.items.length <= MAX.items && p.items.every((x) => !!x && typeof x === 'object' && typeof x.name === 'string' && text(x.name) && text(x.orig) && text(x.type) && (!has(x, 'qty') || num(x.qty)) && (!has(x, 'sum') || num(x.sum))))) &&
        (f === undefined || f === null || (typeof f === 'object' && !Array.isArray(f) && ['litres', 'perL', 'sum'].every((k) => !has(f, k) || num(f[k])) && text(f.type))) &&
        (!has(p, 'pages') || (Array.isArray(p.pages) && p.pages.length <= MAX.pages && p.pages.every((v) => Number.isInteger(v)))) &&
        (!has(p, 'doubts') || (Array.isArray(p.doubts) && p.doubts.length <= MAX.doubts && p.doubts.every((d) => !!d && typeof d === 'object' && has(CHECK, d.field) && Array.isArray(d.values) && d.values.length <= MAX.values)));
}
/** What he typed ({ field: value }): each as typed() let it in. (`works`: stored() below) */
const kept = (mine) => !!mine && typeof mine === 'object' && !Array.isArray(mine) && Object.keys(mine).every((k) => (has(CHECK, k) || k === 'works') && (mine[k] === null || (['title', 'seller'].indexOf(k) >= 0 ? text(mine[k]) : k === 'services' || k === 'works' ? Array.isArray(mine[k]) && mine[k].length <= 100 && mine[k].every((c) => typeof c === 'string' && c.length <= 40) : CHECK[k](mine[k], CLOCK_MAX) !== undefined)));

/** The works that came with 0.43.0. 0.42.0 has no words for them: its answer of the papers would break the phone app, so a server put back to it must not meet them. */
const LATER = ['belt', 'transfer_oil', 'axle_oil', 'coupling_oil', 'registration', 'vignette', 'insurance'], late = (c) => LATER.indexOf(c) >= 0;
const KEPT = ['paper', 'read', 'mine'];
const listed = (x) => KEPT.filter((k) => x[k] && typeof x[k] === 'object' && Array.isArray(x[k].services));
/**
 * A record of papers/index.json as it is written: `services` has the works that 0.42.0 knows. When there are others anywhere in the record, the whole list stands
 * beside each of its lists as `works`, also beside one that needs none: his choice without them must not look like one made where he could not see them.
 */
function stored(x) {
    const at = listed(x);
    return at.some((k) => x[k].services.some(late)) ? Object.assign({}, x, ...at.map((k) => ({ [k]: Object.assign({}, x[k], { services: x[k].services.filter((c) => !late(c)), works: x[k].services }) }))) : x;
}
/** What every paper and reading has had since the first version: a record without one of these is somebody else's, and the pages count on each being there. */
const BARE = { title: null, date: null, time: null, seller: null, cur: null, total: null, odo: null, fuel: null, next: null, items: [], services: [], pages: [] }, NO_FUEL = { litres: null, perL: null, sum: null, type: null }, NO_ITEM = { orig: null, type: 'other', qty: null, sum: null };
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const filled = (o, d) => { const miss = Object.keys(d).filter((k) => o[k] === undefined || (Array.isArray(d[k]) && !Array.isArray(o[k]))); return miss.length ? Object.assign({}, o, ...miss.map((k) => ({ [k]: d[k] }))) : o; };
/** (a file that somebody else has written may have anything in these places; the pages count on lists and objects) */
function sound(x) {
    const y = {}, m = x.mine;
    for (const k of ['paper', 'read']) {
        if (!isObj(x[k])) continue;
        let p = filled(x[k], BARE);
        if (isObj(p.fuel) && filled(p.fuel, NO_FUEL) !== p.fuel) p = Object.assign({}, p, { fuel: filled(p.fuel, NO_FUEL) });
        if (p.items.some((i) => !isObj(i) || filled(i, NO_ITEM) !== i)) p = Object.assign({}, p, { items: p.items.filter(isObj).map((i) => filled(i, NO_ITEM)) });
        if (p !== x[k]) y[k] = p;
    }
    if (isObj(m)) for (const k of ['items', 'services']) if (m[k] !== undefined && !Array.isArray(m[k])) y.mine = Object.assign({}, y.mine || m, { [k]: [] });
    if (!Array.isArray(x.files)) y.files = [];
    if (typeof x.at !== 'number') y.at = typeof x.n === 'number' ? x.n : 0;
    if (x.ok !== undefined && !(isObj(x.ok) && Array.isArray(x.ok.keys))) y.ok = undefined;
    if (!(x.refuel === undefined || x.refuel === null || typeof x.refuel === 'object')) y.refuel = null;
    return Object.keys(y).length ? Object.assign({}, x, y) : x;
}
/**
 * ... and read again. Under 0.42.0 he may have changed the works that he saw there: `services` is right about those, `works` about the others. What 0.42.0 makes
 * of a record that he corrects there is the reading with the values that it knows: his own last day and works are put back into their places.
 */
function restored(raw) {
    const x = sound(raw);
    if (!listed(x).some((k) => has(x[k], 'works'))) return lastDay(x);
    const y = Object.assign({}, x), join = (all, seen) => all.filter((c) => late(c) || seen.indexOf(c) >= 0).concat(seen.filter((c) => all.indexOf(c) < 0));
    listed(x).forEach((k) => {
        const p = y[k] = Object.assign({}, x[k]), own = k === 'mine' && !has(p, 'works') ? (y.read || {}).services : p.works;     // (the first works that he ticked, and there)
        delete p.works;
        p.services = join(Array.isArray(own) ? own.filter((c) => typeof c === 'string' && has(SERVICE_RU, c)) : [], p.services);
    });
    if (y.mine && Array.isArray(y.mine.services)) y.paper = Object.assign({}, y.paper, { services: y.mine.services });
    return lastDay(y);
}
const lastDay = (x) => (x.mine && has(x.mine, 'until') && x.paper.until !== x.mine.until ? Object.assign({}, x, { paper: Object.assign({}, x.paper, { until: x.mine.until }) }) : x);

module.exports = { keeps, kept, stored, restored, SCHEMA, KIND_RU, SERVICE_RU, TYPES, MAX, WHY_RU, FIX_RU, WAIT_RU, FIELD, FUEL, LISTS, clean, again, line, typed, valueOf, whole, withMine, merge, has, same };
