'use strict';
/**
 * report_text.js - the words of the trip reports (server/REPORTS.md "Texts"): the warnings, the Telegram message of a
 * trip, the answers to /status, /last and /help. Plain text (Telegram gets no parse_mode), Russian, short. Never a
 * coordinate, a place or an address: a report has none to give.
 *
 * Times: in the car's own time zone of that trip (the segments' tz_min, from the car's clock since 0.30.0) when it is
 * known, else in RECV_TZ. A tz_min of 0 is taken only when RECV_TZ is UTC too (0 is also what an unset zone looks like).
 *
 *   const X = require('./report_text').make({ tz, domain });
 *   X.message(report, { multi, fuel }) -> '...'      X.fuelMessage(car, report.refuels[0], tz_min, { multi, ask }) -> '...'
 *   X.summaryMessage(car, sum.numbers(...), { multi, price }) -> '...'      the week's or the month's (car_sum.js)
 *   X.priceMessage(car, { r, rec, cur, cost }, { multi }) -> '...'     (the answer to a price, report_price.js)
 *   X.paperMessage(papers.looks(n), { multi }) -> '...'                (what was read from a photo, report_papers.js)
 *   X.healthMessage(car, said, { multi }) -> '...'                     (what is due, report_health.js)
 *   X.status([{ car, state }], multi) -> '...'
 */
const T = require('./trips');
const S = require('./svg');
const Price = require('./fuel_price');
const Paper = require('./paper');
const { COST_KM } = require('./report_price');

const WHEEL_RU = { fl: 'ПЛ', fr: 'ПП', rl: 'ЗЛ', rr: 'ЗП' };
const PARTNER = { fl: 'fr', fr: 'fl', rl: 'rr', rr: 'rl' };
const MONTHS = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
const DAYS = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
const MAX_CHARS = 1000;
const PAPER_CHARS = 4000;         // Telegram takes 4096
const PAPER_ITEMS = [12, 6, 3, 0];      // lines of a paper in its message, the fewer the more papers there are
const HELP = '/status — запас, пробег и шины на последнем выключении; /last — последняя поездка; на сообщение о заправке можно ответить ценой: суммой или за литр; ' +
    'пришлите фото чека или заказ-наряда — прочитаю и запишу; ответом на мой ответ можно поправить или добавить фото и PDF';
const NONE = 'Пока нет поездок';
const KIND_RU = { '0-100': '0–100', '80-120': '80–120' };
const CAR_WORD = 'машина';        // a run the car timed itself (Cat Clusters 0.31 and later), not the server's search
// «Состояние»: what a car does not send, so that nothing is promised (the React page has the same words: web/src/pages/car.tsx)
const NO_TYRES = 'Машина не передаёт давление или температуру шин: судить не по чему.';
const NO_FUEL = 'Уровень топлива неизвестен: расход не посчитать';
const GAP = 'Заправка прошла без записи: расход этого бака не посчитать';
const COUNTING = 'Сервер считает старые поездки: осталось ';
/** While trips are being counted (again): what is not whole yet, and how much is left. */
const counting = (n) => 'Сервер пересчитывает поездки: осталось ' + thousands(n) + '. Пока он не закончит, рекорды, пробег работ и расход топлива могут быть неполными.';
const isNum = (v) => typeof v === 'number' && isFinite(v);
const isInt = (v, lo, hi) => typeof v === 'number' && Math.floor(v) === v && v >= lo && v <= hi;

/** A number with a decimal comma (svg.js num), '—' for none. */
function num(v, dec) {
    return isNum(v) ? S.num(v, dec) : '—';
}

/** 12345 -> '12 345'. */
function thousands(v) {
    if (!isNum(v)) return '—';
    const s = String(Math.round(Math.abs(v)));
    return (v < 0 ? '−' : '') + s.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

/** день, дня, дней. */
function plural(n, one, few, many) {
    const a = Math.abs(n) % 100, b = a % 10;
    return a > 10 && a < 20 ? many : b === 1 ? one : b > 1 && b < 5 ? few : many;
}
const daysRu = (n) => n + ' ' + plural(n, 'день', 'дня', 'дней');
/** A loss of pressure to 0.05 bar: «≈0,2 бара», «≈0,15 бара», «≈1 бар». */
function lossRu(v) {
    const x = isNum(v) ? Math.round(v * 20) / 20 : null;
    return x === null ? '—' : '≈' + num(x, 2).replace(/,?0+$/, '') + (x === 1 ? ' бар' : ' бара');
}

/** The text of a warning ({ code, value, wheel, habit, and car_health.js verdict()'s fields }). */
function warnText(w) {
    switch (w.code) {
        case 'oil_hot': return 'Масло до ' + num(w.value, 0) + ' °C';
        case 'coolant_hot': return 'Антифриз до ' + num(w.value, 0) + ' °C';
        case 'gearbox_hot': return 'Масло КПП до ' + num(w.value, 0) + ' °C';
        case 'cold_revs': return 'Высокие обороты на холодном масле';
        case 'tyre_slow': return (WHEEL_RU[w.wheel] || '?') + (w.habit ? ' ниже обычного относительно ' : ' ниже, чем ') + (WHEEL_RU[PARTNER[w.wheel]] || '?') + ', три поездки подряд — проверьте давление';
        case 'tyre_drop': return (WHEEL_RU[w.wheel] || '?') + ' теряет давление в поездке';
        case 'tyre_loss': return (WHEEL_RU[w.wheel] || '?') + ' потеряла ' + lossRu(w.loss) + ' за ' + daysRu(w.days) + (w.more ? '' : ', другие держат') + ' — ' +
            (w.fast ? 'проверьте колесо сейчас' : w.pair ? 'проверьте давление' : 'похоже на медленный прокол');
        case 'tyres_all': return 'Шины ниже на ' + lossRu(w.loss) + ', чем ' + daysRu(w.days) + ' назад' + (w.worst ? ', сильнее всего ' + (WHEEL_RU[w.worst] || '?') : '') + ' — пора подкачать';
        default: return String(w.code);
    }
}

/**
 * What was driven and burned on the tank that ended at a refuel (car_health.js: { km, litres, l100, first, gap, more }): «240 км, ≈38 л
 * (≈16 л/100 км)»; null for none. more: its last kilometres went by unrecorded.
 */
function tankText(t) {
    if (!t || typeof t !== 'object') return null;
    const km = isNum(t.km) ? thousands(t.km) + ' км' : null;
    if (t.gap) return (km ? km + ', литры' : 'литры') + ' не посчитать, одна заправка прошла без записи';
    if (!isNum(t.litres)) return isNum(t.l100) && km ? km + ' (≈' + num(t.l100, 0) + ' л/100 км)' : null;      // a report of 0.35.0
    return (km ? km + ', ' : '') + (t.more ? 'не меньше ' : '≈') + num(t.litres, 0) + ' л' + (isNum(t.l100) ? ' (≈' + num(t.l100, 0) + ' л/100 км)' : '') + (km ? '' : ', пробег неизвестен');
}
const litresText = (r) => (r.more ? 'не меньше ' : '≈') + num(r.litres, 0) + ' л';

/** The refuels of a report, in their order; one of 0.35.0 has at most one (refuel). */
const refuelsOf = (rep) => (Array.isArray(rep.refuels) ? rep.refuels : [rep.refuel]).filter((r) => r && typeof r === 'object' && isNum(r.litres));

/** One of them ({ litres, more, tank | null }): «Заправка: ≈25 л. Прошлый бак: 240 км, ≈38 л (≈16 л/100 км)»; null for none (an older report too). */
function refuelText(r) {
    if (!r || typeof r !== 'object' || !isNum(r.litres)) return null;
    const t = tankText(r.tank);
    return 'Заправка: ' + litresText(r) + (t ? '. ' + (r.tank.first ? 'С начала записи' : 'Прошлый бак') + ': ' + t : '');
}

/* ---------------- a paper (paper.js), as its message and the page show it; cur: its currency, or the server's when it names none ---------------- */

/** '2026-12-23' -> '23.12.2026'. */
const dateRu = (date) => date.split('-').reverse().join('.');
/** 46.32 -> '46,32', 2 -> '2'. */
const short = (v) => num(v, 3).replace(/,?0+$/, '');
/** '46,32 л × 198,50 дин/л', or the one of the two that is known. */
const pumpText = (f, cur) => [f.litres === null ? null : num(f.litres, 2) + ' л', f.perL === null ? null : Price.litre(f.perL, cur)].filter(Boolean).join(' × ');
const totalOf = (p) => (p.total === null && p.fuel ? p.fuel.sum : p.total);
/** When the paper wants the next service: '57 310 км или 12.11.2027', null for nothing. */
const nextText = (n) => (n ? [n.km === null ? null : thousands(n.km) + ' км', n.date && dateRu(n.date)].filter(Boolean).join(' или ') : null);
/** '42 310 км'; one by the trips to ten kilometres. */
const odoText = (odo) => thousands(odo.est ? Math.round(odo.km / 10) * 10 : odo.km) + ' км';
/** A value of a field in words, as an answer to a question. */
function valueText(field, v, cur) {
    if (v === null) return 'нет на бумаге';
    if (field === 'kind') return Paper.KIND_RU[v];
    if (field === 'date') return dateRu(v);
    if (field === 'odo') return thousands(v) + ' км';
    if (field === 'litres') return num(v, 2) + ' л';
    // (with its cents, which the paper's line leaves out from a thousand on: two answers may differ by them alone)
    return field === 'total' ? (v < 1000 || Number.isInteger(v) ? Price.exact(v, cur) : thousands(Math.trunc(v)) + num(v % 1, 2).slice(1) + ' ' + Price.exact(1, cur).slice(2)) : field === 'perL' ? Price.litre(v, cur) : String(v);
}
/** The keys of what he has confirmed («Всё верно»). */
const confirmed = (x) => (x.ok && Array.isArray(x.ok.keys) ? x.ok.keys : []);
const odoKey = (odo) => 'odo ' + odo;
/** How a field is called in a question, and what is asked when nothing can be made out. */
const ASK_RU = {
    kind: ['Вид документа', 'что это за документ'], date: ['Дата', 'какая дата'], cur: ['Валюта', 'какая валюта'], total: ['Итог', 'сколько всего'], odo: ['Пробег', 'какой пробег'],
    litres: ['Литры', 'сколько литров'], perL: ['Цена литра', 'сколько стоит литр']
};
/** ... in a record that was said: there is no paper to look at. */
const ASK_SAID = Object.assign({}, ASK_RU, { kind: ['Вид', 'что это было'] });
/** The question about a field that Claude was not sure of: our own words round the values. What is printed on a paper never speaks to him as the app. */
function askText(field, values, aloud) {
    const [name, what] = (aloud ? ASK_SAID : ASK_RU)[field], n = values.length, unit = values.map((v) => (/\d(\s\D+)$/.exec(v) || [])[1]);
    // (the unit once: «Итог: 5 240,40 или 5 940,40 дин?»)
    const bare = values.map((v, i) => (unit[0] && unit.every((u) => u === unit[0]) && i < n - 1 ? v.slice(0, -unit[0].length) : v));
    return n > 1 ? name + ': ' + bare.slice(0, -1).join(', ') + ' или ' + bare[n - 1] + '?' : n ? name + ' ' + values[0] + ', верно?' : aloud ? 'Не разобрал, ' + what : 'Не разобрать, ' + what + '. Посмотрите на бумаге';
}
/**
 * What the owner should look at in a paper (v: one of report_papers.js looks()): [{ key, keys, text, ask: { id, field, text, options } | null, quiet }]. text: a
 * sentence without a dot; ask: the same as a question for the app, its answers are sets (paper.js typed); null: nothing to choose from. key: the
 * same again while what it is about is the same: what he has confirmed is known by it (keys: with those of what it stands for). Of a field that he
 * typed nothing is asked. quiet: said once, and it asks for nothing: no mark, no count. A record that was said and has no pages has words without a paper.
 */
function concerns(v) {
    const p = v.x.paper, f = p.fuel, cur = v.cur, his = (k) => Paper.has(v.x.mine, k), aloud = v.x.src === 'say' && !(v.x.files || []).length, out = [];
    const add = (key, text, ask, also) => out.push({ key, keys: [key].concat(also || []), text, ask: ask || null, quiet: false });
    const doubts = (p.doubts || []).filter((d) => !his(d.field) && (Paper.FUEL.indexOf(d.field) < 0 || p.kind === 'fuel'));
    // (one of these numbers is asked about already: its answer may settle the rest)
    const known = confirmed(v.x), keyOf = (d) => 'doubt ' + d.field + ' ' + Paper.valueOf(p, d.field);
    const sums = doubts.some((d) => ['total', 'litres', 'perL'].indexOf(d.field) >= 0 && known.indexOf(keyOf(d)) < 0), wide = v.misfit === null ? null : doubts.find((d) => d.field === 'odo');
    doubts.filter((d) => d !== wide).forEach((d) => {
        const is = Paper.valueOf(p, d.field), values = (is === null ? [] : [is]).concat(d.values).filter((x, i, a) => a.indexOf(x) === i).slice(0, Paper.MAX.values);
        const options = values.map((x) => ({ label: valueText(d.field, x, cur), set: { [d.field]: x } })), text = askText(d.field, options.map((x) => x.label), aloud);
        add(keyOf(d), text, { id: 'doubt-' + d.field, field: d.field, text, options });
    });
    if (f && f.odd) {
        const l = f.litres, u = f.perL, s = f.sum, all = Paper.whole(p), r3 = (x) => Math.round(x * 1000) / 1000, r2 = (x) => Math.round(x * 100) / 100;
        const odd1 = aloud ? 'Числа не сходятся' : 'Числа на чеке не сходятся', w = { l: valueText('litres', l), u: Price.litre(u, cur), s: valueText('total', s, cur) }, set = (a, b, c) => Object.assign({ litres: a, perL: b }, all ? { total: c } : {});
        const ask = sums || ['litres', 'perL'].concat(all ? 'total' : []).every(his) ? null : {
            id: 'sums', field: 'total', text: odd1 + ': ' + w.l + ' × ' + w.u + ' — это не ' + w.s + '. Что верно?',
            options: [
                { label: w.l + ' и ' + w.s, set: set(l, r3(s / l), s) },
                { label: w.u + ' и ' + w.s, set: set(r2(s / u), u, s) },
                { label: w.l + ' и ' + w.u, set: set(l, u, r2(l * u)) }
            ].filter((x) => !Paper.typed(x.set, p, Date.now()).bad)
        };
        add('sums ' + [l, u, s].join(' '), odd1 + ', проверьте', ask);
    }
    if (v.refuel && f && f.perL !== null && !v.price && !v.typed) add('price ' + f.perL + ' ' + cur, 'Цена литра не похожа на настоящую: к заправке не записал');
    if (v.misfit !== null) {
        const then = odoText({ km: v.misfit, est: true }), others = (wide ? wide.values : []).filter((x) => x !== p.odo).slice(0, 1);
        add(odoKey(p.odo), (aloud ? 'Пробег' : 'Пробег на бумаге') + ' не похож на машину: тогда было ≈' + then, {
            id: 'odo', field: 'odo', text: 'Пробег ' + thousands(p.odo) + ' км не похож на машину: по поездкам тогда было ≈' + then + '. Какой верный?',
            options: [p.odo].concat(others).map((x) => ({ label: valueText('odo', x), set: { odo: x } })).concat(v.byTrips ? { label: 'По поездкам, ≈' + then, set: { odo: null } } : [])
        }, wide ? [keyOf(wide)] : []);
    }
    if (v.twin) add('twin ' + [p.kind, p.date, p.time, p.total, p.cur].join(' '), aloud ? 'Похоже, такая запись уже есть' : 'Похоже, такой документ уже есть');
    // (worded anew at every reading: known by the fact alone. Once he has corrected anything since that reading, he has looked at the paper)
    if (p.unclear && !Object.values(v.x.mineAt || {}).some((t) => t > v.x.last)) {
        add('unclear', 'Не разобрал: ' + p.unclear);
        out[out.length - 1].quiet = true;
    }
    return out;
}
/** The same without what he has confirmed («Всё верно»). */
function openConcerns(v) {
    const known = confirmed(v.x);
    return concerns(v).filter((c) => known.indexOf(c.key) < 0);
}
/** ... as the message and the pages say them. */
const paperWarnings = (v) => openConcerns(v).map((c) => c.text);
/** How long ago and how far: «12 400 км и 7 мес. назад»; km: null when not known. health.js agoRu() counts the same: two pages say it of one work. */
function agoRu(ms, km) {
    const days = Math.floor(ms / 86400000), months = Math.round(days / 30.44);
    const t = days < 1 ? null : days < 60 ? daysRu(days) : months < 24 ? months + ' мес.' : Math.floor(months / 12) + ' ' + plural(Math.floor(months / 12), 'год', 'года', 'лет');
    const all = [isNum(km) && km >= 1 ? thousands(km) + ' км' : null, t].filter(Boolean);
    return all.length ? all.join(' и ') + ' назад' : 'сегодня';
}

/** h:mm of a duration. */
function hmm(ms) {
    if (!isNum(ms) || ms < 0) return '—';
    const m = Math.round(ms / 60000);
    return Math.floor(m / 60) + ':' + String(m % 60).padStart(2, '0');
}

/** «3 ч 36 мин», «45 мин», «2 ч». */
function hoursRu(ms) {
    const m = Math.round(ms / 60000), h = Math.floor(m / 60);
    return [h ? h + ' ч' : '', m % 60 || !h ? m % 60 + ' мин' : ''].filter(Boolean).join(' ');
}

function make(opts) {
    const o = opts || {};
    const tz = o.tz || 'UTC';
    const tzClock = T.tzClock(tz);
    const tzUtc = tz === 'UTC' || tz === 'Etc/UTC';
    const p2 = (n) => String(n).padStart(2, '0');

    const isTz = (tzMin) => isInt(tzMin, -720, 840) && (tzMin !== 0 || tzUtc);

    /** Local parts of ms: by the trip's tz_min when known (see the top), else RECV_TZ. */
    function parts(ms, tzMin) {
        if (isTz(tzMin)) {
            const d = new Date(ms + tzMin * 60000);
            return { y: d.getUTCFullYear(), mo: d.getUTCMonth() + 1, d: d.getUTCDate(), h: d.getUTCHours(), mi: d.getUTCMinutes() };
        }
        return tzClock.parts(ms);
    }
    /** The other way round: '2026-12-16', '18:42' -> ms. */
    function utc(date, time, tzMin) {
        const [y, mo, d] = date.split('-').map(Number), [h, mi] = time.split(':').map(Number);
        return isTz(tzMin) ? Date.UTC(y, mo - 1, d, h, mi) - tzMin * 60000 : tzClock.at(y, mo, d, h, mi);
    }
    /** 'Вт 16.12 18:42'. */
    function dayTime(ms, tzMin) {
        const p = parts(ms, tzMin);
        return DAYS[new Date(Date.UTC(p.y, p.mo - 1, p.d)).getUTCDay()] + ' ' + p2(p.d) + '.' + p2(p.mo) + ' ' + p2(p.h) + ':' + p2(p.mi);
    }
    /** '16.12 19:23'. */
    function shortTime(ms, tzMin) {
        const p = parts(ms, tzMin);
        return p2(p.d) + '.' + p2(p.mo) + ' ' + p2(p.h) + ':' + p2(p.mi);
    }
    /** '18:45'. */
    function hm(ms, tzMin) {
        const p = parts(ms, tzMin);
        return p2(p.h) + ':' + p2(p.mi);
    }
    /** '16.12.2026'. */
    function day(ms, tzMin) {
        const p = parts(ms, tzMin);
        return p2(p.d) + '.' + p2(p.mo) + '.' + p.y;
    }
    function link(r) {
        return o.domain ? 'https://' + o.domain + '/t/' + r.car + '/' + r.trip : null;
    }

    /** One run for a line: '0–100 4,9 с (рекорд)'; the car's own time says so: '0–100 4,9 с (машина, рекорд)'. */
    function runText(run, rec) {
        const tags = [];
        if (run.source === 'car') tags.push(CAR_WORD);
        if (run.quality !== 'ok') tags.push('неточно');
        else if (rec) tags.push('рекорд');
        return KIND_RU[run.kind] + ' ' + num(run.t_s, 1) + ' с' + (tags.length ? ' (' + tags.join(', ') + ')' : '');
    }

    /**
     * A refuel's own message (REPORTS.md "The refuel's message"): r: one of a report's refuels, tzMin: its trip's; o2.ask: Price.example()
     * while the owner may not know that he can answer; o2.paid: what his receipt says of it (report_papers.js paid()) or null.
     */
    function fuelMessage(car, r, tzMin, o2) {
        const t = tankText(r.tank);
        const first = t && r.tank.first ? 'С начала записи' + (isNum(r.tank.from) ? ' ' + day(r.tank.from, tzMin).slice(0, 5) : '') : 'На прошлом баке';
        const lines = ['⛽ ' + ((o2 && o2.multi) ? car + ' · ' : '') + 'Заправка' + (isNum(r.at) ? ' ' + shortTime(r.at, tzMin) : '') + ': ' + litresText(r)];
        const paid = o2 && o2.paid, cost = paid && costOf(r.tank, paid.cost, paid.rec.cur);
        if (t) lines.push(first + ': ' + t + (cost ? ', ' + cost.sum : ''));
        if (paid) {
            const f = paid.fuel, per = Price.litre(paid.rec.value, paid.rec.cur);
            lines.push('По чеку: ' + (f.litres === null ? per : num(f.litres, 2) + ' л, ' + Price.exact(f.sum, paid.rec.cur) + ' (' + per + ')'));
            if (cost && cost.km) lines.push(cost.km);
        }
        // (kilometres unrecorded before the pump: how much was filled is not known, so only a litre's price is of use)
        if (o2 && o2.ask) lines.push('Ответьте ценой' + (r.more ? ' литра, например ' + o2.ask.litre : ', например ' + o2.ask.sum) + ': посчитаю, во сколько вышел километр');
        if (o.domain) lines.push('https://' + o.domain + '/car' + ((o2 && o2.multi) ? '?car=' + car : ''));
        return lines.join('\n');
    }

    /** The week's or the month's message (REPORTS.md «The summary»): s: car_sum.js numbers(), o2.price: fuel_price.js at() or null. What is not known has no line. */
    function summaryMessage(car, s, o2) {
        const multi = !!(o2 && o2.multi), price = o2 && o2.price, week = s.kind === 'week';
        const dm = (x) => p2(x.d) + '.' + p2(x.mo);
        const per100 = (v) => '≈' + num(v, 0) + ' л/100 км';
        const lines = ['📊 ' + (multi ? car + ' · ' : '') + (week ? 'Неделя ' + dm(s.first) + ' – ' + dm(s.last) : MONTHS[s.first.mo - 1] + ' ' + s.first.y)];
        lines.push([
            isNum(s.km) && s.km >= 0.5 ? thousands(s.km) + ' км' : null, s.trips + ' ' + plural(s.trips, 'поездка', 'поездки', 'поездок'),
            s.drive_ms >= 60000 ? hoursRu(s.drive_ms) + ' за рулём' : null
        ].filter(Boolean).join(' · '));
        if (isNum(s.litres) && s.litres >= 0.5) {
            const sum = price ? Price.about(s.litres * price.perL, price.cur) : null;
            lines.push((s.more ? 'Не меньше ' : '≈') + num(s.litres, 0) + ' л' + (isNum(s.l100) ? ' (' + per100(s.l100) + ')' : '') + (sum ? ', ' + (s.more ? sum.replace('≈', 'от ') : sum) : ''));
        }
        if (s.idle) {
            const l = s.idle.litres;
            lines.push('Стоял с заведённым мотором ' + hoursRu(s.idle.ms) + ' (' + s.idle.pct + ' %)' + (l ? ', это ' + (l[0] === l[1] ? 'около ' + l[0] : 'примерно ' + l[0] + '–' + l[1]) + ' л' : ''));
        }
        if (s.before) lines.push((week ? 'Неделей' : 'Месяцем') + ' раньше: ' + thousands(s.before.km) + ' км' + (isNum(s.before.l100) ? ', ' + per100(s.before.l100) : ''));
        if (isNum(s.from)) lines.push('Запись идёт с ' + day(s.from).slice(0, 5));
        if (o.domain) lines.push('https://' + o.domain + '/car' + (multi ? '?car=' + car : ''));
        return lines.join('\n');
    }

    /** What the fuel of a tank cost (c: report_price.js tankCost()): { sum: '≈7 640 дин', km: 'Километр: ≈32 дин' | null }; null: not known, or too few kilometres. */
    function costOf(t, c, cur) {
        if (!t || !c || !isNum(t.km) || t.km < COST_KM) return null;
        const sum = Price.about(c.sum, cur);
        return { sum: t.more ? sum.replace('≈', 'не меньше ') : sum, km: c.km === null ? null : 'Километр: ' + Price.each(c.km, cur) };
    }
    /** The same as lines of an answer that has not named the tank yet. */
    function tankLines(t, c, cur) {
        const cost = costOf(t, c, cur);
        return cost ? [(t.first ? 'С начала записи' : 'Прошлый бак') + ': ' + thousands(t.km) + ' км, ' + litresText(t) + ', ' + cost.sum].concat(cost.km || []) : [];
    }

    /**
     * The answer to a price (REPORTS.md «The price»). p.r: the refuel it was put to, null: none; p.rec: its record (fuel_price.js), null: no
     * price of these litres; p.cur: the currency of the examples; p.cost: report_price.js tankCost() of the tank that ended there.
     */
    function priceMessage(car, p, o2) {
        const r = p.r, rec = p.rec, head = (o2 && o2.multi && car) ? car + ' · ' : '';
        if (!r) return head + 'Не знаю, к какой заправке это. Ответьте ценой на сообщение о ней';
        const ex = Price.example(rec ? rec.cur : p.cur, r.litres);
        if (!rec) {
            return head + 'Не похоже на цену' + (r.more ? '. Напишите цену литра, например ' + ex.litre
                : ' за ' + litresText(r) + '. Напишите сумму, например ' + ex.sum + ', или цену литра: ' + ex.litre);
        }
        const paid = Price.money(rec.value, rec.cur), perL = Price.perLitre(rec);
        const lines = [head + 'Записал: ' + (rec.per === 'l'
            ? Price.litre(rec.value, rec.cur) + (r.more ? '' : ', за ' + litresText(r) + ' вышло ' + Price.about(r.litres * rec.value, rec.cur))
            : perL === null ? paid + '. Цену литра не посчитать: километры перед заправкой не записаны. Можно ответить ценой литра: ' + ex.litre
                : paid + ' за ' + litresText(r) + ', ' + Price.each(perL, rec.cur) + '/л')];
        return lines.concat(tankLines(r.tank, p.cost, rec.cur)).join('\n');
    }

    /** What became of a fuel receipt (v: one of looks()): its refuel and the price there. */
    function refuelLines(v) {
        const f = v.x.paper.fuel;
        if (!f) return ['Литров и цены литра на чеке не видно: к заправке не привязал'];
        // (without a date: the sweeps go on looking, his own refuel may be the one still to come)
        if (v.busy) return ['У этой заправки уже есть другой чек' + (v.waiting ? '. Когда с машины придёт следующая, проверю и её' : '')];
        if (!v.refuel) return [v.waiting ? 'Заправка ещё не пришла с машины: привяжу сам' : 'Такой заправки в журнале нет'];
        const at = 'заправк' + (v.price ? 'е ' : 'а ') + shortTime(v.refuel.t, v.tz);
        if (!v.price) return ['Это ' + at + (v.typed ? '. Цену оставил вашу' : f.perL === null ? '. Цены литра на чеке не видно' : '')];
        return ['Цена записана к ' + at].concat(tankLines(v.f && v.f.r.tank, v.cost, v.price.cur));
    }

    /** The lines of one paper, at most `max` of its items. */
    function paperLines(v, max, multi) {
        const p = v.x.paper, cur = v.cur, fuel = p.kind === 'fuel', total = totalOf(p), sum = p.fuel ? p.fuel.sum : null;
        const sameYear = p.date && p.date.slice(0, 4) === String(parts(v.x.at).y);
        const lines = [(fuel ? '🧾 ' : p.kind === 'service' ? '🔧 ' : '📄 ') + (multi && v.x.car ? v.x.car + ' · ' : '') + [
            fuel ? 'Чек с заправки' : p.title || Paper.KIND_RU[p.kind],
            p.date ? (fuel && sameYear ? dateRu(p.date).slice(0, 5) : dateRu(p.date)) + (fuel && p.time ? ' ' + p.time : '') : 'дата не видна', p.seller
        ].filter(Boolean).join(' · ')];
        if (p.fuel) lines.push(pumpText(p.fuel, cur) + (p.fuel.sum === null ? '' : ' = ' + Price.exact(p.fuel.sum, cur)));
        if (v.odo && (!v.odo.est || !fuel)) lines.push('Пробег ' + (v.odo.est ? 'тогда ≈' : '') + odoText(v.odo));
        p.items.slice(0, max).forEach((i) => lines.push('· ' + i.name + (i.qty === null || i.qty === 1 ? '' : ' × ' + short(i.qty)) + (i.sum === null ? '' : ' — ' + Price.exact(i.sum, cur))));
        if (p.items.length > max) lines.push((max ? '· и ещё ' : 'Строк: ') + (p.items.length - max));
        if (!p.items.length && p.services.length) lines.push('Сделано: ' + p.services.map((c) => Paper.SERVICE_RU[c]).join(', '));
        if (total !== null && (sum === null || Math.abs(total - sum) >= 0.01)) lines.push('Итого ' + Price.exact(total, cur));
        if (p.next) lines.push('Следующее ТО: ' + nextText(p.next));
        if (p.until) lines.push('Действует до ' + dateRu(p.until));
        return lines.concat(fuel ? refuelLines(v) : [], paperWarnings(v));
    }

    /** What was read from a photo (list: report_papers.js looks() of its papers, a refuel's with the tz_min of its trip as tz): at most 4000 characters. o2.table: what it changed in the table of the car's state. */
    function paperMessage(list, o2) {
        const tail = '\n\nНе так? Ответьте на это сообщение, что исправить, или «удали»' + (o.domain ? '\nhttps://' + o.domain + '/papers' : ''), said = o2 && o2.table ? '\n\n' + o2.table : '', room = PAPER_CHARS - tail.length - said.length;
        const all = PAPER_ITEMS.map((max) => list.map((v) => paperLines(v, max, !!(o2 && o2.multi)).join('\n')).join('\n\n'));
        const body = all.find((x) => x.length <= room) || all.pop().slice(0, room - 1).replace(/[\ud800-\udbff]$/, '') + '…';
        return body + said + tail;
    }

    /** What is due of the car's work (said: health.js remind, a line each), for Telegram; the table itself behind the link. */
    function healthMessage(car, said, o2) {
        const many = !!(o2 && o2.multi);
        return '🔧 ' + (many ? car + ' · ' : '') + 'Техсостояние\n' + said + (o.domain ? '\nhttps://' + o.domain + '/car/health' + (many ? '?car=' + car : '') : '');
    }

    /** The trip's message (REPORTS.md "The message"): at most 1000 characters, plain text. o2.multi: the car's id first; o2.fuel false: without its refuels, which have messages of their own. */
    function message(r, o2) {
        const lines = [];
        const head = [];
        head.push(r.time_known && isNum(r.start) ? dayTime(r.start, r.tz_min) : 'Поездка (время неизвестно)');
        head.push(num(r.dist_km, 1) + ' км');
        head.push(hmm(r.duration_ms));
        if (isNum(r.avg_kmh)) head.push('Ø ' + num(r.avg_kmh, 0) + ' км/ч');
        if (isNum(r.max_kmh)) head.push('макс ' + num(r.max_kmh, 0));
        lines.push(((o2 && o2.multi) ? r.car + ' · ' : '') + head.join(' · '));
        const runs = [];
        ['0-100', '80-120'].forEach((k) => {
            const b = r.best && r.best[k];
            if (b) runs.push(runText(b, (r.records || []).indexOf(k) >= 0 && b.quality === 'ok'));
        });
        if (runs.length) lines.push(runs.join(' · '));
        const t = r.temps || {};
        const temps = [];
        if (isNum(t.oil_max)) temps.push('масло ' + num(t.oil_max, 0) + '°');
        if (isNum(t.coolant_max)) temps.push('антифриз ' + num(t.coolant_max, 0) + '°');
        if (isNum(t.gearbox_max)) temps.push('КПП ' + num(t.gearbox_max, 0) + '°');
        if (temps.length) lines.push(temps[0].charAt(0).toUpperCase() + temps[0].slice(1) + (temps.length > 1 ? ' · ' + temps.slice(1).join(' · ') : ''));
        (r.warnings || []).forEach((w) => lines.push('⚠ ' + warnText(w)));
        if (!(o2 && o2.fuel === false)) refuelsOf(r).forEach((x) => lines.push(refuelText(x)));
        if (r.complete === 'partial') lines.push('Часть сегментов не дошла');
        const l = link(r);
        let text = lines.join('\n');
        if (l) {
            if (text.length + 1 + l.length > MAX_CHARS) text = text.slice(0, MAX_CHARS - l.length - 2) + '…';
            text += '\n' + l;
        } else if (text.length > MAX_CHARS) text = text.slice(0, MAX_CHARS - 1) + '…';
        return text;
    }

    /** /status: per car, the state at the end of its last trip. list: [{ car, state }] (state: state.json or null). */
    function status(list, multi) {
        const out = [];
        (list || []).forEach((x) => {
            const s = x.state;
            if (!s) return;
            const pieces = [];
            if (isNum(s.odo_km)) pieces.push('пробег ' + thousands(s.odo_km) + ' км');
            if (isNum(s.range_km)) pieces.push('запас ' + thousands(s.range_km) + ' км');
            if (isNum(s.fuel_l)) pieces.push('бак ' + num(s.fuel_l, 0) + ' л');
            else if (isNum(s.fuel_pct)) pieces.push('бак ' + num(s.fuel_pct, 0) + ' %');
            const ty = s.tyres || {};
            const tw = ['fl', 'fr', 'rl', 'rr'].filter((w) => isNum(ty[w]));
            if (tw.length) pieces.push('шины, бар: ' + tw.map((w) => WHEEL_RU[w] + ' ' + num(ty[w], 1)).join(' · '));
            const when = isNum(s.at) ? 'На ' + shortTime(s.at, s.tz_min) + ', конец поездки: ' : 'Конец последней поездки: ';
            out.push((multi ? x.car + ': ' : '') + when + (pieces.length ? pieces.join(' · ') : 'данных нет'));
        });
        return out.length ? out.join('\n') : NONE;
    }

    return { message, fuelMessage, priceMessage, paperMessage, healthMessage, concerns, summaryMessage, status, dayTime, shortTime, hm, day, utc, runText, link, parts, HELP, NONE };
}

module.exports = { counting, make, warnText, refuelText, refuelsOf, plural, num, thousands, dateRu, short, pumpText, totalOf, nextText, odoText, paperWarnings, openConcerns, confirmed, odoKey, agoRu, hmm, WHEEL_RU, KIND_RU, CAR_WORD, HELP, NONE, NO_TYRES, NO_FUEL, GAP, COUNTING, MAX_CHARS };
