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
 *   P.KIND_RU, P.SERVICE_RU      the kinds and the works in Russian
 *
 * A paper: { kind, title, pages: [1..], date: 'YYYY-MM-DD' | null, time: 'HH:MM' | null, seller, cur, total, odo,
 *   fuel: { litres, perL, sum, type, odd } | null       (kind 'fuel' only; the third number by the other two; odd: they do not agree)
 *   items: [{ name, orig, type, qty, sum }], services: [code], next: { km, date } | null, unclear }
 * Strings are short, of one line, with no control characters and no links that have a scheme, www. or t.me (a bare shop.eu can stay: a
 * seller may be called so); numbers are plausible, else null.
 */
const Price = require('./fuel_price');

const KIND_RU = Object.freeze({ fuel: 'Заправка', service: 'Сервис', insurance: 'Страховка и регистрация', road: 'Дороги, парковка, штрафы', other: 'Другое' });
const SERVICE_RU = Object.freeze({
    oil: 'масло в двигателе', oil_filter: 'масляный фильтр', air_filter: 'воздушный фильтр', cabin_filter: 'фильтр салона', fuel_filter: 'топливный фильтр',
    spark_plugs: 'свечи', gearbox_oil: 'масло в коробке', drive_oil: 'масло в муфте или редукторе', coolant: 'антифриз', brake_fluid: 'тормозная жидкость',
    brake_pads: 'тормозные колодки', brake_discs: 'тормозные диски', tyres: 'новые шины', wheel_swap: 'смена колёс', alignment: 'развал-схождение',
    battery: 'аккумулятор', wipers: 'щётки', aircon: 'кондиционер', inspection: 'техосмотр', diagnostics: 'диагностика', software: 'обновление ПО',
    suspension: 'подвеска', body: 'кузов', wash: 'мойка'
});
/** A paper sent from the phone app (APP.md «Sending a paper») is read only while the month is under this share of RECV_CLAUDE_USD: the rest stays for Telegram's photos. */
const APP_SHARE = 0.8;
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
    key: 'ключ Claude не подошёл, проверьте RECV_CLAUDE_KEY на сервере', model: 'модель Claude недоступна этому ключу', limit: 'лимит на этот месяц исчерпан'
});
const TYPES = ['work', 'part', 'fluid', 'other'];
const MAX = Object.freeze({ papers: 10, items: 60, pages: 10, title: 60, seller: 60, name: 120, unclear: 200, fuelType: 30 });
const DAY = 86400000;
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
            services: { type: 'array', items: { type: 'string', enum: Object.keys(SERVICE_RU) }, description: 'What was done or replaced; empty when none of these' },
            next_service: orNull(obj({ km: num('At which mileage, km'), date: str('YYYY-MM-DD') }), 'When the paper says when the next service is due'),
            unclear: str('What could not be read or is doubtful, one short sentence in Russian; null when all is clear')
        })
    }
}));

/** One line, no control or direction characters, no links (https://..., www..., t.me/...); null when nothing is left. */
function line(v, max) {
    if (typeof v !== 'string') return null;
    const s = v.slice(0, max * 4).replace(/\b[a-z][a-z0-9+.-]{1,15}:\/\/\S*/gi, ' ').replace(/\b(?:www\.|t\.me\/)\S*/gi, ' ').replace(/[\p{C}\p{Z}\s]+/gu, ' ').trim();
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
    const whole = items.every((x) => x.sum === total) ? total : null;
    return {
        kind, title: line(p.title, MAX.title),
        pages: list(p.pages, MAX.pages).filter((v, i, a) => Number.isInteger(v) && v >= 1 && v <= MAX.pages && a.indexOf(v) === i),
        date, time: date && time ? time[0] : null, seller: line(p.seller, MAX.seller), cur, total,
        odo: odo(p.odometer_km), fuel: kind === 'fuel' ? fuelOf(p.fuel, whole) : null, items,
        services: list(p.services, 40).map(code).filter((v, i, a) => Object.prototype.hasOwnProperty.call(SERVICE_RU, v) && a.indexOf(v) === i),
        next: n && (n.km !== null || n.date !== null) ? n : null, unclear: line(p.unclear, MAX.unclear)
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
    return paperOf(Object.assign({}, p, { currency: p.cur, odometer_km: p.odo, next_service: p.next, fuel: f }), now);
}

module.exports = { SCHEMA, KIND_RU, SERVICE_RU, TYPES, MAX, APP_SHARE, WHY_RU, WAIT_RU, clean, again, line };
