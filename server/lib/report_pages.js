'use strict';
/**
 * report_pages.js - the owner's pages of the trip reports (server/REPORTS.md "Pages"), in Russian, no script:
 *
 *   the «Отчёт» box on /t/<car>/<trip>   warnings, the refuel, the drive modes' shares, runs (conditions, «рекорд», «неточно»), tyres,
 *                                        the Telegram line
 *   /car «Состояние»                         the tyres at 20 °C against their own habit, the fuel per tank (car_health.js); ?car=<id>;
 *                                        «Сменил колёса» and «Отменить» (POST /car/wheels, /car/wheels-undo: report_web.js); what was done
 *                                        to the car last, by the owner's papers (report_papers.js service()); the block «По данным BMW»
 *                                        (report_bmw.js): first once BMW is set up, one quiet line at the bottom until then
 *   /car/health «Техсостояние»            the table of the car's state (report_health.js; server/HEALTH.md), to read: he marks in the phone app
 *   /papers «Документы»                   his receipts and work orders (report_papers.js looks()): the sums of the years, each paper, its
 *                                        photos (/ui/papers/<file>), «Удалить» (POST /papers/delete)
 *   /records «Рекорды»                    best 0-100 and 80-120, the tens, the latest 20, other records, tyres
 *   /tg «Telegram»                        off / not answering / the binding code / bound (check, unbind), send errors
 *
 * Everything from a file goes through esc(): the bridge's files (tg/out) and the BMW helper's (cardata/out) are written by
 * another process. Times on these pages are in RECV_TZ like the rest of the site.
 */
const H = require('./http');
const S = require('./svg');
const X = require('./report_text');
const C = require('./report_calc');
const Health = require('./car_health');
const Pay = require('./report_price');
const Price = require('./fuel_price');
const Paper = require('./paper');
const Papers = require('./report_papers');
const BmwText = require('./bmw_text');

const esc = S.esc;
const isNum = (v) => typeof v === 'number' && isFinite(v);
const { HELP, PARTS } = require('./help');
/** Under what a page counts with, when older rows lie in the files of their years (older.js). */
const OLDER_TRIPS = 'Давление и расход считаются по последней тысяче поездок. Более ранние строки истории сервер хранит в архиве по годам, они входят в «Скачать всё».';
const OLDER_FAULTS = 'Здесь ошибки, которые есть сейчас или исчезли не раньше месяца назад. Остальные сервер хранит в архиве по годам, они входят в «Скачать всё».';
const PULSE_STALE_MS = 15 * 60000;
/** Another program reads the bot's messages (status.json `conflict`: when Telegram said so last): shown for an hour after. */
const inConflict = (st, now) => isNum(st.conflict) && Math.abs(now - st.conflict) < 3600000;
const TG_CONFLICT = 'Сообщения этого бота читает ещё одна программа с тем же токеном: часть ваших фото и команд до сервера не доходит. Остановите её (например, старый сервер). ' +
    'Если такой нет, токен знает кто-то чужой: получите у @BotFather новый. ' + HELP.token;
const TG_GROUP = 'Привязана группа: отчёты приходят в неё, но команды, чеки и цены из группы не принимаются, их мог бы прислать любой её участник. Нажмите «Отвязать» и привяжите личный чат с ботом.';
const EMPTY = 'Разгонов пока нет. 0–100 с места и 80–120 замеряет сама машина (Cat Clusters 0.31 и новее), в поездках старых версий их находит сервер.';
const CAR_NOTE = '«Машина» — время замерила сама машина; без пометки — сервер нашёл разгон в записи поездки.';
const SKIP_RU = {
    short: 'короткая поездка', old: 'поездка старше суток', bridge_off: 'Telegram был выключен', no_chat: 'чат не был привязан',
    no_dir: 'ошибка папок на сервере', error: 'ошибка на сервере'
};
const FAIL_RU = { 400: 'Telegram отказал', 403: 'бот заблокирован в чате', expired: 'больше суток в очереди', blocked: 'бот заблокирован в чате' };
/**
 * The drive modes in Russian: report_calc modeCode's names (a plug-in hybrid's without PHEV_) and a run's mode bucket
 * from the car (sport, comfort, eco). A code not here shows as it came.
 */
const MODE_RU = Object.freeze({
    SPORT: 'Спорт', SPORT_DYNAMIC: 'Спорт', SPORT_STANDARD: 'Спорт', SPORT_PLUS: 'Спорт+', SPORT_EXPERT: 'Спорт+',
    SPORT_INDIVIDUAL: 'Спорт индивидуальный',
    COMFORT: 'Комфорт', COMFORT_PLUS: 'Комфорт+', COMFORT_INDIVIDUAL: 'Комфорт индивидуальный',
    ECO: 'Эко Про', ECO_PRO: 'Эко Про', ECO_PRO_EFFICIENT: 'Эко Про', ECO_PRO_PLUS: 'Эко Про+', ECO_PRO_INDIVIDUAL: 'Эко Про индивидуальный',
    ADAPTIVE: 'Адаптивный',
    HYBRID_STANDARD: 'Гибрид', HYBRID_ECO: 'Гибрид Эко Про', HYBRID_COMFORT: 'Гибрид Комфорт',
    ELECTRIC_STANDARD: 'Электро', ELECTRIC_INDIVIDUAL: 'Электро индивидуальный', BATTERYCONTROL: 'Контроль заряда', BOOST: 'Boost'
});
const MODES_SHOWN = 8;

/**
 * The kind of a message the bridge sent, by its queue id: 'trip-' a trip's report, 'fuel-' a refuel, 'price-' the answer to
 * what the owner paid for one, 'paper-' to a photo of his, 'sum-' a week's or a month's summary, 'test-' «Проверить», 'auth-login-' and 'auth-storm-'
 * the receiver's notes of a login (receiver.js noteMaker), 'health-' what is due by the table of the car's state, 'bmw-lock-' and 'bmw-open-' the two warnings by BMW's data, any other 'bmw-' the note
 * of a lost access to BMW (report_bmw.js). Anything else counts as a trip.
 */
function sentKind(id) {
    if (typeof id !== 'string') return 'trip';
    if (id.indexOf('test-') === 0) return 'test';
    if (id.indexOf('fuel-') === 0) return 'fuel';
    if (id.indexOf('price-') === 0) return 'price';
    if (id.indexOf('paper-') === 0) return 'paper';
    if (id.indexOf('sum-') === 0) return 'sum';
    if (id.indexOf('health-') === 0) return 'health';
    if (id.indexOf('auth-storm-') === 0) return 'storm';
    if (id.indexOf('auth-') === 0) return 'login';
    if (id.indexOf('bmw-lock-') === 0) return 'lock';
    if (id.indexOf('bmw-open-') === 0) return 'open';
    if (id.indexOf('bmw-') === 0) return 'bmw';
    return 'trip';
}
const TEMP_NOTE = 'Давление приведено к 20 °C, чтобы мороз и нагрев не мешали сравнивать.';
const SENT_RU = {
    trip: 'поездка', fuel: 'заправка', price: 'цена', paper: 'документ', sum: 'итоги', health: 'техсостояние', test: 'проверка', login: 'вход на сайт', storm: 'попытки входа',
    lock: 'машина не закрыта', open: 'что-то открыто', bmw: 'доступ к BMW'
};

/** A drive_mode (a CSV cell, a wire number, a run's bucket) in Russian; an unknown one as it came; null for none. */

function modeName(x) {
    const code = C.modeCode(x);
    if (code === null) return null;
    return MODE_RU[code.toUpperCase().replace(/\s+/g, '_').replace(/^PHEV_/, '')] || code;
}

/**
 * A report's drive modes (report_calc: [{ mode, ms }]) -> { text: «Спорт индивидуальный 62%, Комфорт 38%», list: [{ code,
 * label, ms, pct }] } or null (none, an older report, a broken entry only). One entry per Russian name (code: its longest
 * code), the longest first, at most MODES_SHOWN; pct whole, of the whole time, summing to 100 by the largest remainders
 * (0 shows as «<1%»; next to one, the longest says 99, not 100).
 */
function modeShares(list) {
    if (!Array.isArray(list)) return null;
    const by = new Map();
    list.slice(0, 64).forEach((x) => {
        if (!x || typeof x !== 'object' || !isNum(x.ms) || x.ms <= 0) return;
        const label = modeName(x.mode);
        if (label === null) return;
        const e = by.get(label);
        if (!e) by.set(label, { code: C.modeCode(x.mode), label, ms: x.ms, top: x.ms });
        else {
            e.ms += x.ms;
            if (x.ms > e.top) { e.top = x.ms; e.code = C.modeCode(x.mode); }
        }
    });
    const all = Array.from(by.values()).sort((a, b) => b.ms - a.ms || (a.label < b.label ? -1 : a.label > b.label ? 1 : 0));
    if (!all.length) return null;
    const total = all.reduce((a, e) => a + e.ms, 0);
    all.forEach((e) => { const q = e.ms * 100 / total; e.pct = Math.floor(q); e.rest = q - e.pct; });
    let left = 100 - all.reduce((a, e) => a + e.pct, 0);
    all.slice().sort((a, b) => b.rest - a.rest || b.ms - a.ms).forEach((e) => { if (left > 0) { e.pct++; left--; } });
    if (all.length > 1 && all[0].pct === 100) all[0].pct = 99;          // «99%, Эко Про <1%», not «100%, <1%»
    const shown = all.slice(0, MODES_SHOWN).map((e) => ({ code: e.code, label: e.label, ms: Math.round(e.ms), pct: e.pct }));
    return { text: shown.map((e) => e.label + ' ' + (e.pct ? e.pct + '%' : '<1%')).join(', '), list: shown };
}

const MSG = {
    code: 'Код готов.',
    unbind: 'Чат отвязан. Через несколько секунд мост перестанет туда писать.',
    test: 'Пробное сообщение поставлено в очередь.',
    nochat: 'Чат не привязан: сначала получите код и отправьте его боту.',
    nodir: 'У сервера нет доступа к папке обмена с Telegram. Ваши поездки и документы это не трогает. ' + HELP.rights,
    error: 'Не получилось записать файл на сервере. То, что было, цело. ' + HELP.journal
};

/** /car after a button (?m=): the wheels', and those of the block «По данным BMW» (bmw_text.js MSG: bmw_connect, bmw_busy, ...). */
const CAR_MSG = Object.assign({
    wheels: 'Готово, отмечено.',
    wheelsfull: 'Не отмечено: смен колёс уже ' + Health.TH.marks + ', больше сервер не хранит. Все прежние отметки на месте.',
    undo: 'Отметка снята, давление считаю как раньше.',
    notrip: 'Такой поездки нет. Обновите страницу и выберите ещё раз.',
    nomark: 'Этой отметки уже нет.',
    nocar: 'Такой машины нет.',
    norep: 'У сервера нет доступа к папке с отчётами. Они не удалены. ' + HELP.rights,
    error: MSG.error
}, BmwText.MSG);
/** /papers after a button (?m=). */
const PAPER_MSG = {
    deleted: 'Удалил.',
    nopaper: 'Этого документа уже нет.',
    broken: 'Список документов на сервере был повреждён. Сервер отложил его и ничего из него не удалил, а здесь то, что удалось собрать заново. Фотографии целы. Повреждённая копия лежит, пока вы сами не удалите её на странице «Данные». ' + HELP.broken,
    full: 'Список документов полон, в нём ' + Papers.KEEP + '. Новые документы ждут и не пропадут, но здесь не появятся, пока вы не удалите ненужные.',
    norep: CAR_MSG.norep,
    error: MSG.error
};
/** Why the bridge reads no photos (its status.json papers.why). */
const READ_WHY = {
    no_key: 'не задан ключ Claude. Как исправить: README, раздел «' + PARTS.claude + '»', key: 'ключ Claude не подошёл. Как исправить: README, раздел «' + PARTS.claude + '»', model: 'модель Claude недоступна этому ключу',
    money: 'на счёте Claude кончились деньги или упёрлись в лимит', limit: 'лимит на этот месяц исчерпан'
};
/** ... for the phone app, where they stand after a colon: who holds the phone knows of no bridge and may have no Telegram. */
const APP_WHY = {
    off: 'чтение документов на сервере не настроено', quiet: 'чтение временно не работает, документ прочитается сам', limit: Paper.WAIT_RU.limit
};
const msgOf = (list, m) => (Object.prototype.hasOwnProperty.call(list, m) ? list[m] : null);

function make(o) {
    const { cfg, store, rs, text, ui } = o;
    const num = X.num;
    const when = (ms) => (isNum(ms) ? text.day(ms) + ' ' + text.hm(ms) : '—');
    const gearTxt = (g) => (isNum(g) && g >= 1 && g <= 10 ? String(g) : '—');
    /** After a run's time: «машина» for the car's own, «неточно» for a low rate. */
    const tags = (r, rec) => (r.source === 'car' ? ' <span class="muted">' + X.CAR_WORD + '</span>' : '') +
        (r.quality !== 'ok' ? ' <span class="muted">неточно</span>' : rec ? ' <b>рекорд</b>' : '');
    const tripLink = (car, trip, label) => (store.index.has(car + '/' + trip)
        ? '<a href="/t/' + esc(car) + '/' + esc(trip) + '">' + label + '</a>'
        : label + ' <span class="muted">(поездка удалена)</span>');

    /** A run's drive mode in Russian and its gearbox program: «Спорт индивидуальный / S», or ''. */
    const modeProg = (r) => [modeName(r.drive_mode), r.program].filter((x) => typeof x === 'string' && x).join(' / ');

    /** A run's conditions for a table row. */
    function condCells(r) {
        return '<td>' + gearTxt(r.gear_start) + (isNum(r.gear_end) && r.gear_end !== r.gear_start ? '→' + gearTxt(r.gear_end) : '') + '</td>' +
            '<td>' + (isNum(r.ambient_c) ? num(r.ambient_c, 0) + ' °C' : '—') + '</td><td>' + (isNum(r.oil_c) ? num(r.oil_c, 0) + ' °C' : '—') + '</td>' +
            '<td>' + esc(modeProg(r) || '—') + '</td>';
    }
    const condHead = '<th>Передача</th><th>Снаружи</th><th>Масло</th><th>Режим / КПП</th>';

    /* ---------------- the trip page's box ---------------- */

    /** The Telegram line of a report, plain text (the trip page escapes it; the new page's JSON carries it as is). */
    async function tgText(rep) {
        const q = rep.queued;
        if (q && q.copy) return 'Сообщение в Telegram: об этой дороге уже было, по второй записи.';
        if (!q || typeof q.id !== 'string') {
            return 'Сообщение в Telegram: не отправлялось' + (SKIP_RU[rep.tg_skip] ? ' (' + SKIP_RU[rep.tg_skip] + ')' : '') + '.';
        }
        const sent = await rs.readTgSent();
        const list = sent && Array.isArray(sent.sent) ? sent.sent : [];
        let s = null;
        for (let i = list.length - 1; i >= 0; i--) if (list[i] && list[i].id === q.id) { s = list[i]; break; }
        if (s && s.ok === true && isNum(s.at)) return 'Сообщение в Telegram: отправлено ' + text.hm(s.at) + '.';
        if (s && s.ok === false) return 'Сообщение в Telegram: не отправлено (' + (FAIL_RU[s.code] || 'ошибка') + ').';
        if (await rs.inQueue(q.id)) return 'Сообщение в Telegram: ждёт отправки.';
        return 'Сообщение в Telegram: передано мосту ' + (isNum(q.at) ? text.hm(q.at) : '') + '.';
    }
    const tgLine = async (rep) => esc(await tgText(rep));

    async function tripBox(car, trip, view) {
        const rep = await rs.readReport(car, trip);
        const now = cfg.now();
        const ready = o.readiness(view, now, o.waitH);
        let b = '<h2>Отчёт</h2><div class="box">';
        if (!rep || rep.v !== 1) {
            b += ready ? '<p class="muted">' + (await o.leftOf(car) > 1 ? X.counting(await o.leftOf(car)) : 'Отчёт считается: обновите страницу через минуту.') + '</p>'
                : '<p>Отчёт появится, когда придёт конец записи (или через ' + o.waitH + ' ч).</p>';
            return b + '</div>';
        }
        if (!o.sameSegs(rep.basis, o.basisOf(view))) b += '<p class="muted">Пришла ещё часть записи: отчёт скоро пересчитается.</p>';
        else if (!o.sameBasis(rep.basis, o.basisOf(view))) b += '<p class="muted">Отчёт скоро пересчитается.' + (await o.leftOf(car) > 1 ? ' ' + X.counting(await o.leftOf(car)) : '') + '</p>';
        if (rep.complete === 'partial') b += '<p class="muted">Часть записи не дошла: отчёт по тому, что есть.</p>';
        (rep.warnings || []).forEach((w) => { b += '<p class="warn">⚠ ' + esc(X.warnText(w)) + '</p>'; });
        X.refuelsOf(rep).forEach((r) => { b += '<p>' + esc(X.refuelText(r)) + '</p>'; });
        const md = modeShares(rep.modes);
        if (md) b += '<p>' + (md.list.length > 1 ? 'Режимы езды' : 'Режим езды') + ': ' + esc(md.text) + '</p>';
        const runs = Array.isArray(rep.runs) ? rep.runs : [];
        if (runs.length) {
            const bestOk = {};
            ['0-100', '80-120'].forEach((k) => { bestOk[k] = C.bestRun(runs, k, true); });
            b += '<h3>Разгоны</h3><div class="wrap"><table><tr><th>Замер</th><th>Время</th><th>Когда</th>' + condHead + '<th>Макс. g</th></tr>';
            runs.slice(0, 30).forEach((r) => {
                const rec = (rep.records || []).indexOf(r.kind) >= 0 && bestOk[r.kind] === r;
                b += '<tr><td>' + esc(X.KIND_RU[r.kind] || r.kind) + '</td><td>' + num(r.t_s, 2) + ' с' + tags(r, rec) + '</td><td>' +
                    (isNum(r.at) ? text.hm(r.at) : '—') + '</td>' + condCells(r) + '<td>' + (isNum(r.max_g_long) ? num(r.max_g_long, 2) : '—') + '</td></tr>';
            });
            b += '</table></div>';
            if (runs.length > 30) b += '<p class="muted">И ещё ' + (runs.length - 30) + '.</p>';
            if (runs.some((r) => r.quality !== 'ok')) b += '<p class="muted">«Неточно»: скорость приходила реже 8 раз в секунду; в рекорды такие не идут.</p>';
            if (runs.some((r) => r.source === 'car')) b += '<p class="muted">' + CAR_NOTE + '</p>';
        } else b += '<p>Разгонов 0–100 и 80–120 в этой поездке нет.</p>';
        const ty = rep.tyres || {};
        const W = ['fl', 'fr', 'rl', 'rr'];
        const anyTyre = ['start', 'end', 'med'].some((k) => ty[k] && W.some((w) => isNum(ty[k][w])));
        if (anyTyre) {
            const cell = (obj, w, dec) => '<td>' + (obj && isNum(obj[w]) ? num(obj[w], dec) : '—') + '</td>';
            b += '<h3>Шины, бар</h3><div class="wrap"><table><tr><th></th>' + W.map((w) => '<th>' + X.WHEEL_RU[w] + '</th>').join('') + '</tr>' +
                '<tr><td>В начале</td>' + W.map((w) => cell(ty.start, w, 2)).join('') + '</tr>' +
                '<tr><td>В движении (медиана)</td>' + W.map((w) => cell(ty.med, w, 2)).join('') + '</tr>' +
                '<tr><td>В конце</td>' + W.map((w) => cell(ty.end, w, 2)).join('') + '</tr>' +
                '<tr><td>Разница с соседним колесом оси</td>' + W.map((w) => cell(ty.delta, w, 2)).join('') + '</tr></table></div>';
        }
        b += '<p>' + await tgLine(rep) + '</p>';
        return b + '</div>';
    }

    /* ---------------- /car ---------------- */

    /** «Состояние» as data (the shape: the top of car_health.js): want, the car asked for, else the one that drove last; m: ?m=. */
    async function carData(want, m) {
        const cars = await rs.cars();
        const car = cars.indexOf(want) >= 0 ? want : await o.newestCar();
        // a history that cannot be read now: the page without it (the next report says so in the log)
        const rows = car === null ? [] : await rs.health(car).then((h) => h.rows, () => []);
        const marks = car === null ? [] : await rs.wheels(car).then((w) => w.marks, () => []);
        const v = Health.view(rows, car === null ? null : await rs.readState(car), marks, cfg.now());
        v.tyres.before = car === null ? [] : Array.from(await o.sortsOf(car, rows)).map((x) => ({ trip: x[0], t: x[1] })).sort((a, b) => b.t - a.t).slice(0, Health.TH.before);
        v.tyres.series.forEach((s) => { s.tripThere = store.index.has(car + '/' + s.trip); });
        Pay.costs(v.fuel, car === null ? [] : await rs.prices(car));
        const said = v.tyres.verdict.map((w) => X.warnText(w));
        v.tyres.verdict = said.length ? said.join('. ') : null;
        // bmw: the car between the trips as BMW tells it, with BMW's own times; null for another car than the one that drove last. faults: what the car read
        // out of its own memory, where the block has no list to hold it
        const bmw = await o.bmw.view(car), past = car === null ? {} : await rs.olderOf(car);
        const older = (past.trips ? [OLDER_TRIPS] : []).concat(past.faults ? [OLDER_FAULTS] : []);
        return Object.assign(older.length ? { older } : {}, { message: msgOf(CAR_MSG, m), cars, car, counting: car === null ? 0 : await o.leftOf(car) }, v, { service: await serviceData(car).catch(() => null), faults: bmw && bmw.faults ? null : await o.bmw.carOwn(car), bmw });
    }

    /**
     * «Обслуживание» as data: null, or { oil: { dateText, odo, ago, next, left, leftDays, est } | null, last: [{ label, and the same but est }] }.
     * dateText: null when the paper has no date that could be read; left: '−…', leftDays: below 0 when overdue, 0: today.
     */
    async function serviceData(car) {
        const s = car === null ? null : await o.papers.service(car), now = cfg.now();
        if (!s) return null;
        // whole days by the calendar, as the table of the car's state counts them; the oil comes from there with its words
        const dayOf = (ms) => { const p = text.parts(ms); return Date.UTC(p.y, p.mo - 1, p.d); };
        const daysOf = (x) => (dayOf(now) - dayOf(x.when)), base = (x) => ({
            dateText: x.when === null ? null : text.day(x.when), odo: x.odo && X.odoText(x.odo),
            ago: x.ago ? x.ago : x.when !== null ? (daysOf(x) <= 0 ? 'сегодня' : X.agoRu(daysOf(x), x.km)) : x.km >= 1 ? X.agoRu(0, x.km) : 'дата не видна',
            next: X.nextText(x.next), left: x.left === null ? null : X.thousands(x.left) + ' км', leftDays: x.days
        });
        return {
            oil: s.oil && Object.assign(base(s.oil), { est: !!s.oil.odo && s.oil.odo.est }),
            last: s.last.map((x) => { const b = base(x); return Object.assign({ label: Paper.SERVICE_RU[x.code] }, b, { odo: b.odo && (x.odo.est ? '≈' : '') + b.odo }); })
        };
    }

    /** The change as the two figures above it give it: «2,44» and «2,44» is 0,00, whatever the third decimals say. */
    function change(w) {
        if (!isNum(w.now) || !isNum(w.base)) return '—';
        const d = Math.round(Number(w.now.toFixed(2)) * 100) - Math.round(Number(w.base.toFixed(2)) * 100);
        return (d > 0 ? '+' : '') + num(d / 100, 2);
    }
    const about = (x, unit) => (isNum(x) ? '≈' + num(x, 0) + ' ' + unit : '—');
    /** A wheel's state in words. idle: the wheels were changed and have no trip yet. */
    function wheelState(w, idle) {
        if (w.base === null) return w.now === null && !idle ? 'нет данных' : 'рано судить';
        if (w.level > 0) return w.loss >= Health.TH.othersBar ? '<span class="warn">теряет</span>' : 'проседала';
        return w.loss >= Health.TH.othersBar ? 'чуть ниже' : w.loss <= -Health.TH.othersBar ? 'чуть выше' : 'держит';
    }

    /** A form of one of this page's buttons; the page works without a script. */
    const carForm = (d, name, inner) => '<form method="post" action="/car/' + name + '"><input type="hidden" name="car" value="' + esc(d.car) + '">' + inner + '</form>';
    /** «Сменил колёса»: now, or before one of the last trips. */
    function swapForm(d) {
        return '<h3>Сменили колёса?</h3><p class="muted">Обычное давление каждой шины посчитаю заново, на это уйдёт 3 поездки. ' +
            'Если поездки на новых колёсах ещё не загрузились, отметку можно поправить позже: выберите «Перед поездкой», когда они появятся.</p>' + carForm(d, 'wheels',
            '<label>Когда: <select name="before"><option value="">Сейчас, после последней поездки</option>' +
            d.tyres.before.map((x) => '<option value="' + esc(x.trip) + '">Перед поездкой ' + text.shortTime(x.t) + '</option>').join('') + '</select></label> <button>Сменил колёса</button>');
    }

    function tyresHtml(d) {
        const t = d.tyres, W = Health.WHEELS, idle = t.changed.length > 0 && W.every((w) => t.wheels[w].since === null);
        let b = '<h2>Шины</h2>';
        if (t.swap && t.swap.undo) {
            b += '<div class="box">Колёса сменены ' + text.shortTime(t.swap.at).slice(0, 5) + (t.seen && !t.enough ? ': считаю заново' : '') + '. ' +
                carForm(d, 'wheels-undo', '<input type="hidden" name="set" value="' + t.swap.set + '"><button>Отменить</button>') + '</div>';
        }
        // these wheels send nothing (a set without sensors); the way back is there when another set did
        if (!t.seen) return b + '<p>' + X.NO_TYRES + '</p>' + (t.changed.length ? swapForm(d) : '');
        if (t.verdict) b += '<p class="warn">⚠ ' + esc(t.verdict) + '</p>';
        else if (!t.enough) b += '<p>' + (t.need === 1 ? 'Нужна' : 'Нужно') + ' ещё ' + t.need + ' ' + X.plural(t.need, 'поездка', 'поездки', 'поездок') + ', чтобы судить о давлении.</p>';
        if (!t.series.length) return b;
        const row = (name, f) => '<tr><td>' + name + '</td>' + W.map((w) => '<td>' + f(t.wheels[w]) + '</td>').join('') + '</tr>';
        b += '<p class="muted">' + TEMP_NOTE + '</p><div class="wrap"><table><tr><th>Бар</th>' + W.map((w) => '<th>' + X.WHEEL_RU[w] + '</th>').join('') + '</tr>' +
            row('Сейчас', (w) => num(w.now, 2)) + row('Обычно', (w) => num(w.base, 2)) + row('Разница', change) +
            row('Состояние', (w) => wheelState(w, idle)) + row('На приборе', (w) => num(w.raw, 1)) + '</table></div>' +
            '<h3>По поездкам, бар при 20 °C</h3><div class="wrap"><table><tr><th>Поездка</th>' + W.map((w) => '<th>' + X.WHEEL_RU[w] + '</th>').join('') + '</tr>';
        t.series.slice(-20).reverse().forEach((s) => {
            // the mark on its own line: the four wheels stay on a phone's screen
            b += '<tr><td>' + (s.tripThere ? tripLink(d.car, s.trip, when(s.t)) : when(s.t) + '<br><span class="muted">удалена</span>') + '</td>' + W.map((w) => '<td>' + num(s[w], 2) + '</td>').join('') + '</tr>';
        });
        return b + '</table></div>' + swapForm(d);
    }

    function fuelHtml(d) {
        const f = d.fuel, c = f.current;
        let b = '<h2>Топливо</h2><div class="box"><dl><dt>В баке</dt><dd>' + about(f.level_l, 'л') + '</dd><dt>Запас хода</dt><dd>' + (isNum(f.range_km) ? X.thousands(f.range_km) + ' км' : '—') +
            '</dd>' + (isNum(f.at) ? '<dt>На когда</dt><dd>' + when(f.at) + '</dd>' : '') + '<dt>Этот бак, пока</dt><dd>';
        if (c && isNum(c.l100)) b += about(c.l100, 'л/100 км') + ' · ' + X.thousands(c.km) + ' км, ' + about(c.litres, 'л');
        else if (!f.seen) b += X.NO_FUEL;
        else if (c && c.gap) b += X.GAP;
        else if (c && !isNum(c.km)) b += 'пробег неизвестен';
        else b += (c && c.km >= Health.TH.curKm ? 'Расход посчитаю, когда уйдёт ' + Health.TH.curL + ' л' : 'Расход посчитаю после ' + Health.TH.curKm + ' км') + (c ? ' (пока ' + X.thousands(c.km) + ' км)' : '');
        b += '</dd></dl></div>';
        if (!f.tanks.length) return b;
        const paid = f.tanks.some((x) => x.cost);              // no column of dashes for who never told a price
        b += '<h3>Прошлые баки</h3><div class="wrap"><table><tr><th>С</th><th>По</th><th>Пробег</th><th>Топливо</th><th>Расход</th>' + (paid ? '<th>Цена</th>' : '') + '</tr>';
        f.tanks.forEach((x) => {
            b += '<tr><td>' + when(x.from) + '</td><td>' + when(x.to) + '</td><td>' + (isNum(x.km) ? X.thousands(x.km) + ' км' : '—') + '</td><td>' + (x.gap ? 'одна заправка прошла без записи' : x.more ? 'от ' + num(x.litres, 0) + ' л' : about(x.litres, 'л')) + '</td><td>' + about(x.l100, 'л/100 км') + '</td>' + (paid ? '<td>' + (x.cost ? esc(x.cost.text) : '—') + '</td>' : '') + '</tr>';
        });
        return b + '</table></div>';
    }

    /** When the next one is due and how far that is (the page has the same words: web/src/pages/car.tsx leftOf). */
    function dueHtml(x) {
        const d = x.leftDays, days = (n) => n + ' ' + X.plural(n, 'день', 'дня', 'дней'), rest = [x.left, d > 0 ? days(d) : null].filter(Boolean).join(' и ');
        const late = /^−/.test(x.left || '') ? 'пройдено лишних ' + x.left.slice(1) : d < 0 ? 'срок прошёл ' + days(-d) + ' назад' : null;
        return esc(x.next + (late ? '' : (rest && ', осталось ' + rest) + (d === 0 ? ', срок сегодня' : ''))) + (late ? ' <span class="warn">⚠ ' + esc(late) + '</span>' : '');
    }

    function serviceHtml(s) {
        if (!s) return '';
        const oil = s.oil, row = (label, x, odo) => '<tr><td>' + label + '</td><td>' + esc(x.ago) + '</td><td>' + esc(x.dateText || '—') + '</td><td>' + esc(odo || '—') + '</td></tr>';
        const next = (x) => (x.next ? '<br><span class="muted">Следующее ТО: ' + dueHtml(x) + '</span>' : '');
        return '<h2>Обслуживание</h2>' + (oil && oil.next ? '<p>Следующая замена масла: ' + dueHtml(oil) + '</p>' : '') +
            '<div class="wrap"><table><tr><th>Что</th><th>Когда</th><th>Дата</th><th>Пробег</th></tr>' +
            (oil ? row(esc(Paper.SERVICE_RU.oil), oil, oil.odo && (oil.est ? '≈' : '') + oil.odo) : '') + s.last.map((x) => row(esc(x.label) + next(x), x, x.odo)).join('') +
            '</table></div><p class="muted">По вашим <a href="/papers">документам</a>.</p>';
    }

    async function car(req, res, url) {
        const d = await carData(url.searchParams.get('car'), url.searchParams.get('m'));
        let b = '<h1>Состояние</h1>' + (d.message ? '<p class="box">' + esc(d.message) + '</p>' : '');
        if (d.cars.length > 1) b += '<p>' + d.cars.map((c) => (c === d.car ? '<b>' + esc(c) + '</b>' : '<a href="/car?car=' + esc(c) + '">' + esc(c) + '</a>')).join(' · ') + '</p>';
        // «По данным BMW» does not hang on the trips: above everything once BMW is set up, else one quiet line after the rest
        const bmw = o.bmw.html(d.bmw), first = !!(d.bmw && d.bmw.first);
        b += (first ? bmw : '') + (d.car === null ? '<p>Поездок пока нет: давление и расход появятся после первых поездок.</p>' :
            d.counting ? '<p>' + X.COUNTING + d.counting + '.</p>' : tyresHtml(d) + fuelHtml(d));
        // while a button is being done or BMW's code waits, the page reads itself again
        H.sendHtml(res, 200, ui.page('Состояние', b + (await headHtml(d.car)) + serviceHtml(d.service) + (d.faults ? '<h2>' + esc(BmwText.LABEL.faultsOwn) + '</h2>' + o.bmw.faultsHtml(d.faults) : '') + (first ? '' : bmw) + (d.older || []).map((x) => '<p class="muted">' + esc(x) + '</p>').join(''), d.bmw && d.bmw.busy ? '<meta http-equiv="refresh" content="5">' : ''));
    }

    /* ---------------- /car/health ---------------- */

    /** The way there from «Состояние», with what is due; nothing when it cannot be counted now. */
    async function headHtml(car) {
        const t = await o.health(car).catch(() => null);
        return t ? '<p><a href="/car/health' + (car === null ? '' : '?car=' + esc(car)) + '">Техсостояние</a>: ' + esc(t.head) + '</p>' : '';
    }

    /** «Техсостояние» for the page: the app's answer, and the cars to choose from. */
    const tableData = async (want) => tableOf(await o.health(want));
    async function tableOf(d) {
        return Object.assign({ cars: await rs.cars() }, d, { counting: d && d.car ? await o.leftOf(d.car) : 0 });
    }

    /** The old page: every row with its last time and its next one, the history folded. The words are all health.js's. */
    async function health(req, res, url) {
        const d = await tableData(url.searchParams.get('car')), small = (l) => l.map((s) => '<br><span class="muted">' + esc(s) + '</span>').join('');
        let b = '<h1>Техсостояние</h1>' + (d.counting ? '<p class="box">' + X.counting(d.counting) + '</p>' : '') + '<p><b>' + esc(d.head) + '</b></p>';
        if (d.cars.length > 1) b += '<p>' + d.cars.map((c) => (c === d.car ? '<b>' + esc(c) + '</b>' : '<a href="/car/health?car=' + esc(c) + '">' + esc(c) + '</a>')).join(' · ') + '</p>';
        [d.odo && 'Пробег ' + X.odoText(d.odo) + ' на ' + X.dateRu(d.odo.date), d.bmw && d.bmw.text, d.visit && d.visit.text].filter(Boolean).forEach((s) => { b += '<p class="muted">' + esc(s) + '</p>'; });
        d.asks.forEach((a) => { b += '<p class="box">' + esc(a.text) + ' <span class="muted">Ответить можно в приложении</span></p>'; });
        const list = d.rows.filter((r) => r.state !== 'none'), none = d.rows.filter((r) => r.state === 'none');
        if (list.length) {
            b += '<div class="wrap"><table><tr><th>Что</th><th>Когда</th><th>Дальше</th><th></th></tr>' + list.map((r) => '<tr><td>' + esc(r.name) + small(r.notes.slice(0, 1)) + '</td><td>' + (r.last ? esc(r.last.text) + small([r.last.agoText].filter(Boolean)) : '—') + '</td><td>' +
                (r.next ? esc((r.next.by !== 'usual' ? '' : r.state === 'due' ? 'по обычному сроку ' : 'обычно ') + r.next.text) + small([r.next.byText, r.also].filter(Boolean)) : '—') + '</td><td>' + (r.state === 'due' && !(r.next && r.next.by === 'usual') ? '<span class="warn">' + esc(r.stateText) + '</span>' : esc(r.stateText || '')) + '</td></tr>').join('') + '</table></div>';
        }
        if (none.length) b += '<p class="muted">Нет данных: ' + esc(none.map((r) => r.name).join(', ')) + '.</p>';
        const past = d.rows.filter((r) => r.history.length);
        if (past.length) {
            b += '<h2>История</h2>' + past.map((r) => '<details><summary>' + esc(r.name) + ' (' + r.history.length + ')</summary><ul>' +
                r.history.map((h) => '<li>' + esc([h.dateText, h.kind === 'done' ? null : h.kindText, h.kmText, h.set, h.part, h.sumText, h.seller].filter(Boolean).join(' · ')) + '</li>').join('') + '</ul></details>').join('');
        }
        H.sendHtml(res, 200, ui.page('Техсостояние', b + '<p class="muted">По вашим <a href="/papers">документам</a>, вашим отметкам и данным BMW. Отметить сделанное можно в приложении.</p>'));
    }

    /* ---------------- /papers ---------------- */

    /** A group is bound: what is sent there is not read, only what comes from the app. */
    async function inGroup() { const c = await rs.readTgChat(); return c && Number(c.chat_id) < 0 ? { group: true } : {}; }

    /** Whether photos are read (app: in the phone app's words), by the bridge's status.json: { on, why: words | null, month: '1,24 $ из 10 $' | null, seen: the bridge ran }; on with a why: they wait. */
    async function readingData(app) {
        const st = await rs.readTgStatus(), p = st && st.papers && typeof st.papers === 'object' ? st.papers : null, on = !!(p && st.on === true && p.on === true);
        const quiet = !!st && !(cfg.now() - st.at <= PULSE_STALE_MS);             // (no time in it: the same)
        const words = app ? APP_WHY : { off: 'Telegram выключен', quiet: 'мост Telegram не отвечает' };
        const usd = (v) => (isNum(v) && v >= 0 && v < 1e6 ? Price.exact(v, 'USD') : null), spent = p && usd(p.month_usd), limit = p && usd(p.limit_usd);
        return { on, why: st && st.on !== true ? words.off : quiet ? words.quiet : p ? msgOf(app ? APP_WHY : READ_WHY, p.why) || msgOf(READ_WHY, p.why) : null, month: on && spent && limit ? spent + ' из ' + limit : null, seen: !!st, ...(app ? {} : await inGroup()) };
    }

    function paperData(v) {
        const x = v.x, p = x.paper, total = X.totalOf(p), sum = (s) => (s === null ? null : Price.exact(s, v.cur));
        return {
            id: x.id, car: x.car, kind: p.kind, label: Paper.KIND_RU[p.kind], title: p.title, dateText: p.date && X.dateRu(p.date), time: p.time, sentText: when(x.at), seller: p.seller,
            total: sum(total), odo: v.odo && X.odoText(v.odo), odoEst: !!v.odo && v.odo.est,
            fuel: p.fuel && { text: X.pumpText(p.fuel, v.cur), refuel: v.refuel && text.shortTime(v.refuel.t), waiting: v.waiting },
            items: p.items.map((i) => ({ name: i.name, orig: i.orig, type: i.type, qty: i.qty === null || i.qty === 1 ? null : X.short(i.qty), sum: sum(i.sum) })),
            services: p.services.map((c) => Paper.SERVICE_RU[c]), next: X.nextText(p.next), until: p.until ? X.dateRu(p.until) : null, note: x.note, warn: X.paperWarnings(v),
            pages: x.files.map((f) => ({ href: '/ui/papers/' + f, pdf: /\.pdf$/.test(f) })), ...(x.src === 'say' ? { src: 'say' } : {})
        };
    }

    /**
     * The same for the phone app (APP.md «Looking a paper over»): what is asked, the raw values that he may change, which are his. at: when he changed
     * or confirmed it last, last: the job it comes from (app_web.js takes both out again); unclear: what Claude could not read, a line that asks for
     * nothing; table: what it changed in the table of the car's state; twin: one of the notes is that this paper is there already; up: by a job's n the phone's id of its upload, for a record from before 0.42.0.
     * Of something said (VOICE.md): said: the phone's id of it, line: the answer for him, on one of its records.
     */
    function paperApp(v, busy, up) {
        const x = v.x, p = x.paper, all = X.openConcerns(v), open = all.filter((c) => !c.quiet), quiet = all.find((c) => c.quiet), rev = Papers.revOf(x);
        return Object.assign(paperData(v), {
            up: x.up || up.get(x.n) || null, rev, at: Math.max(0, x.ok ? x.ok.at : 0, ...Object.values(x.mineAt || {})), last: x.last, ok: !!x.ok && !open.length,
            asks: open.map((c) => c.ask).filter(Boolean).slice(0, 3), notes: open.filter((c) => !c.ask).map((c) => c.text),
            unclear: quiet ? quiet.text : null, twin: open.some((c) => /^twin /.test(c.key)),
            edit: {
                kind: p.kind, title: p.title, date: p.date, time: p.time, seller: p.seller, cur: v.cur, total: X.totalOf(p), odo: p.odo, litres: Paper.valueOf(p, 'litres'), perL: Paper.valueOf(p, 'perL'),
                items: p.items, services: p.services, next: p.next, until: p.until || null
            },
            table: typeof x.table === 'string' ? x.table : null,
            mine: Object.keys(x.mine || {}).filter((k) => (x.asRead || []).indexOf(k) < 0), busy: busy.get(x.n) || null,
            said: x.said || null, line: x.line || null
        });
    }
    const coded = (o1) => Object.keys(o1).map((code) => ({ code, label: o1[code] }));
    /** The codes of `edit` in words. */
    const CHOICES = {
        kinds: coded(Paper.KIND_RU), services: coded(Paper.SERVICE_RU),
        currencies: Price.CURRENCIES.map((code) => ({ code, label: Price.exact(1, code).slice(2) }))
    };

    /** What the papers of each year come to, by kind and currency, the newest year first; one without a date is of the day it was sent. */
    function totalsOf(list) {
        const years = new Map();
        list.forEach((v) => {
            const p = v.x.paper, y = p.date ? Number(p.date.slice(0, 4)) : text.parts(v.x.at).y, sum = X.totalOf(p);
            if (!years.has(y)) years.set(y, new Map());
            const kinds = years.get(y), k = kinds.get(p.kind) || { n: 0, sums: new Map() };
            k.n++;
            if (sum !== null) k.sums.set(v.cur, (k.sums.get(v.cur) || 0) + sum);
            kinds.set(p.kind, k);
        });
        return Array.from(years).sort((a, b) => b[0] - a[0]).map(([year, kinds]) => ({
            year, rows: Object.keys(Paper.KIND_RU).filter((k) => kinds.has(k)).map((kind) => ({
                kind, label: Paper.KIND_RU[kind], sums: Array.from(kinds.get(kind).sums, ([cur, s]) => Price.exact(s, cur)), n: kinds.get(kind).n
            }))
        }));
    }

    const sorted = (list) => list.sort((a, b) => b.when - a.when || b.x.n - a.x.n || a.x.k - b.x.k);

    /** «Документы» as data; m: ?m=. */
    async function papersData(m) {
        const list = sorted(await o.papers.looks());
        const lost = (await o.papers.unread()).map((x) => ({
            id: x.said ? x.n + '-1' : x.pages[0].replace(/\.[a-z]+$/, ''), sentText: when(x.at), why: x.said ? 'Так и не вышло записать' : msgOf(Paper.WHY_RU, x.why) || Paper.WHY_RU.answer, note: x.note, ...(x.said ? { said: true } : {}),
            pages: x.pages.map((f) => ({ href: '/ui/papers/' + f, pdf: /\.pdf$/.test(f) }))
        }));
        return Object.assign({ state: await readingData(), totals: totalsOf(list), papers: list.map(paperData), message: msgOf(PAPER_MSG, m || (await rs.papAside() ? 'broken' : rs.papFull ? 'full' : '')) }, lost.length ? { unread: lost } : {});
    }

    /** «Документы» for the app: the same list with paperApp's members. */
    async function appPapers() {
        const list = sorted(await o.papers.looks()), busy = await o.ups.busy(), up = await uploadsOf();
        return { state: await readingData(true), totals: totalsOf(list), papers: list.map((v) => paperApp(v, busy, up)), message: null, choices: CHOICES };
    }
    /** One of them, or null. */
    async function appPaper(id) {
        const v = (await o.papers.looks(parseInt(id, 10))).find((y) => y.x.id === id);
        return v ? paperApp(v, await o.ups.busy(), await uploadsOf()) : null;
    }
    const uploadsOf = async () => new Map((await o.papers.jobs()).list.filter((j) => j.up && !j.fix).map((j) => [j.n, j.up]));

    async function papers(req, res, url) {
        const d = await papersData(url.searchParams.get('m')), s = d.state;
        let b = '<h1>Документы</h1>' + (d.message ? '<p class="box">' + esc(d.message) + '</p>' : '') +
            '<p class="muted">Чтение фото: ' + esc((s.why || (s.on ? s.group ? 'работает для фото из приложения, из группы в Telegram фото не беру' : 'работает' : 'выключено')) + (s.month ? '. За месяц ' + s.month : '')) + '.' +
            (/Telegram/.test(s.why || '') ? ' Подробности на странице <a href="/tg">Telegram</a>.' : '') + '</p>';
        if (!d.papers.length) b += '<p>Документов пока нет. ' + (s.group ? 'Сначала привяжите личный чат с ботом вместо группы, потом пришлите ему фото чека или заказ-наряда, можно PDF.' : 'Пришлите боту в Telegram фото чека или заказ-наряда, можно PDF.') + '</p>';
        d.totals.forEach((t) => {
            b += '<h2>' + t.year + '</h2><div class="box"><dl>' + t.rows.map((r) => '<dt>' + esc(r.label) + '</dt><dd>' + esc(r.sums.join(' + ') || '—') + ' <span class="muted">(' + r.n + ')</span></dd>').join('') + '</dl></div>';
        });
        d.papers.forEach((p) => {
            const line = (label, v) => (v ? '<p>' + (label ? label + ': ' : '') + esc(v) + '</p>' : '');
            b += '<h3>' + esc([p.dateText ? p.dateText + (p.time ? ' ' + p.time : '') : 'Без даты', p.title || p.label, p.seller].filter(Boolean).join(' · ')) + '</h3><div class="box">' +
                line('Итого', p.total) + (p.fuel ? line('Топливо', p.fuel.text) + line('Заправка', p.fuel.refuel || (p.fuel.waiting ? 'ещё не пришла с машины' : 'такой в журнале нет')) : '') +
                line('Пробег', p.odo && (p.odoEst ? '≈' : '') + p.odo) +
                (p.items.length ? '<ul>' + p.items.map((i) => '<li>' + esc(i.name + (i.qty ? ' × ' + i.qty : '') + (i.sum ? ' — ' + i.sum : '')) + '</li>').join('') + '</ul>' : '') +
                line('Сделано', p.services.join(', ')) + line('Следующее ТО', p.next) + line('Действует до', p.until) + line(p.src === 'say' ? 'Заметка' : 'Вы написали', p.note) + p.warn.map((w) => '<p class="warn">⚠ ' + esc(w) + '</p>').join('') +
                '<p>' + p.pages.map((x, i) => '<a href="' + esc(x.href) + '">' + (x.pdf ? 'PDF' : 'Фото') + (p.pages.length > 1 ? ' ' + (i + 1) : '') + '</a>').join(' · ') + '</p>' +
                '<details><summary>Удалить</summary><p>' + (p.src === 'say' ? 'Удалить эту запись?' : 'Удалить этот документ?') + (d.papers.some((q) => q !== p && q.pages.some((x) => p.pages.some((y) => y.href === x.href))) ? ' Фото останется: на нём есть ещё один документ.' : '') + ' Вернуть будет нельзя.</p>' +
                '<form method="post" action="/papers/delete"><input type="hidden" name="id" value="' + esc(p.id) + '"><button>Да, удалить</button></form></details></div>';
        });
        if (d.unread) b += '<h2>Не прочитано</h2><p class="muted">Фото и слова, из которых не вышло записи. Они лежат здесь, пока вы их не удалите.</p>';
        (d.unread || []).forEach((p) => {
            b += '<div class="box"><p>' + esc(p.sentText + ': ' + p.why) + '</p>' + (p.note ? '<p>' + (p.said ? 'Ваши слова: ' : 'Вы написали: ') + esc(p.note) + '</p>' : '') +
                '<p>' + p.pages.map((x, i) => '<a href="' + esc(x.href) + '">' + (x.pdf ? 'PDF' : 'Фото') + (p.pages.length > 1 ? ' ' + (i + 1) : '') + '</a>').join(' · ') + '</p>' +
                '<details><summary>Удалить</summary><p>Удалить ' + (p.said ? 'эти слова' : 'эти фото') + '? Вернуть будет нельзя.</p>' +
                '<form method="post" action="/papers/delete"><input type="hidden" name="id" value="' + esc(p.id) + '"><button>Да, удалить</button></form></details></div>';
        });
        H.sendHtml(res, 200, ui.page('Документы', b));
    }

    /* ---------------- /records ---------------- */

    function bestLine(r, car) {
        if (!r) return '—';
        return num(r.t_s, 2) + ' с' + tags(r, false) + ' · ' + tripLink(car, r.trip, when(isNum(r.at) ? r.at : r.sort)) + ' · передача ' + gearTxt(r.gear_start) +
            ' · снаружи ' + (isNum(r.ambient_c) ? num(r.ambient_c, 0) + ' °C' : '—') + ' · масло ' + (isNum(r.oil_c) ? num(r.oil_c, 0) + ' °C' : '—') +
            ' · ' + esc(modeProg(r) || 'режим неизвестен');
    }

    function runTable(list, car, withKind) {
        let b = '<div class="wrap"><table><tr>' + (withKind ? '<th>Замер</th>' : '<th>№</th>') + '<th>Время</th><th>Поездка</th>' + condHead + '</tr>';
        list.forEach((r, i) => {
            b += '<tr><td>' + (withKind ? esc(X.KIND_RU[r.kind] || r.kind) : i + 1) + '</td><td>' + num(r.t_s, 2) + ' с' + tags(r, false) +
                '</td><td>' + tripLink(car, r.trip, when(isNum(r.at) ? r.at : r.sort)) + '</td>' + condCells(r) + '</tr>';
        });
        return b + '</table></div>';
    }

    async function records(req, res) {
        const cars = await rs.cars();
        const many = cars.length > 1;
        const left = await o.leftOf(null);
        let b = '<h1>Рекорды</h1>' + (left ? '<p class="box">' + X.counting(left) + '</p>' : '');
        let shown = 0;
        for (const car of cars) {
            const rec = await rs.readRecords(car);
            if (!rec || rec.v !== 1) continue;
            shown++;
            if (many) b += '<h2>' + esc(car) + '</h2>';
            const top = rec.top || {};
            const has = ['0-100', '80-120'].some((k) => Array.isArray(top[k]) && top[k].length) || (Array.isArray(rec.last) && rec.last.length);
            if (has) {
                b += '<div class="box"><dl><dt>0–100</dt><dd>' + bestLine((top['0-100'] || [])[0], car) + '</dd><dt>80–120</dt><dd>' +
                    bestLine((top['80-120'] || [])[0], car) + '</dd></dl></div>';
                ['0-100', '80-120'].forEach((k) => {
                    if (Array.isArray(top[k]) && top[k].length) b += '<h3>' + X.KIND_RU[k] + ': десять лучших</h3>' + runTable(top[k], car, false);
                });
                if (Array.isArray(rec.last) && rec.last.length) b += '<h3>Последние разгоны</h3>' + runTable(rec.last, car, true);
                const shownRuns = [].concat(top['0-100'] || [], top['80-120'] || [], Array.isArray(rec.last) ? rec.last : []);
                if (shownRuns.some((r) => r && r.source === 'car')) b += '<p class="muted">' + CAR_NOTE + '</p>';
            } else b += '<p>' + EMPTY + '</p>';
            const other = [];
            if (rec.max_kmh) other.push('<dt>Наибольшая скорость</dt><dd>' + num(rec.max_kmh.v, 0) + ' км/ч · ' + tripLink(car, rec.max_kmh.trip, when(rec.max_kmh.at)) + '</dd>');
            if (rec.g_lat) other.push('<dt>Наибольшее боковое ускорение</dt><dd>' + num(rec.g_lat.v, 2) + ' g · ' + tripLink(car, rec.g_lat.trip, when(rec.g_lat.at)) + '</dd>');
            if (rec.g_brake) other.push('<dt>Сильнейшее торможение</dt><dd>' + num(Math.abs(rec.g_brake.v), 2) + ' g · ' + tripLink(car, rec.g_brake.trip, when(rec.g_brake.at)) + '</dd>');
            if (rec.longest) other.push('<dt>Самая длинная поездка</dt><dd>' + num(rec.longest.dist_km, 1) + ' км · ' + tripLink(car, rec.longest.trip, when(rec.longest.at)) + '</dd>');
            if (other.length) b += '<h3>Прочие рекорды</h3><div class="box"><dl>' + other.join('') + '</dl></div>';
            const hist = (await rs.tyres(car)).slice(-5).reverse();
            if (hist.length) {
                const W = ['fl', 'fr', 'rl', 'rr'];
                const ix = await rs.index(car);
                b += '<h3>Шины за последние поездки, бар</h3><p class="muted">В скобках — разница с соседним колесом той же оси.</p><div class="wrap"><table><tr><th>Поездка</th>' +
                    W.map((w) => '<th>' + X.WHEEL_RU[w] + '</th>').join('') + '</tr>';
                hist.forEach((h) => {
                    const e = ix.trips[h.trip] || {};
                    b += '<tr><td>' + tripLink(car, h.trip, when(isNum(e.start) ? e.start : h.sort)) + '</td>' + W.map((w) => '<td>' +
                        (h.med && isNum(h.med[w]) ? num(h.med[w], 2) : '—') + (h.delta && isNum(h.delta[w]) ? ' (' + (h.delta[w] > 0 ? '+' : '') + num(h.delta[w], 2) + ')' : '') + '</td>').join('') + '</tr>';
                });
                b += '</table></div>';
            }
        }
        if (!shown) b += '<p>' + EMPTY + '</p>';
        H.sendHtml(res, 200, ui.page('Рекорды', b));
    }

    /* ---------------- /tg ---------------- */

    async function tg(req, res, url) {
        const now = cfg.now();
        const mk = url.searchParams.get('m');
        let b = '<h1>Telegram</h1>' + (Object.prototype.hasOwnProperty.call(MSG, mk) ? '<p class="box">' + esc(MSG[mk]) + '</p>' : '');
        const st = await rs.readTgStatus();
        if (!o.dirsOk().tg) b += '<p class="warn">' + esc(MSG.nodir) + '</p>';
        if (!st || st.on !== true) {
            if (st && st.why === 'bad_token') b += '<p class="warn">Telegram не принял токен бота. ' + HELP.token + '</p>';
            else {
                b += '<p>Telegram выключен. Как включить: README, раздел «' + PARTS.telegram + '».</p>';
            }
            return H.sendHtml(res, 200, ui.page('Telegram', b));
        }
        if (!isNum(st.at) || now - st.at > PULSE_STALE_MS) {
            b += '<p class="warn">Мост Telegram не отвечает' + (isNum(st.at) ? ' с ' + when(st.at) : '') + '. Сообщения ждут в очереди. ' + HELP.silent + '</p>';
        } else if (st.why === 'connecting') {
            b += '<p class="warn">Мост запущен, но связи с Telegram пока нет. Сообщения ждут в очереди. Если так долго: README, раздел «' + PARTS.silent + '».</p>';
        }
        const bot = typeof st.bot === 'string' && /^[A-Za-z0-9_]{3,64}$/.test(st.bot) ? st.bot : null;
        if (bot) b += '<p>Бот: @' + esc(bot) + '</p>';
        const chat = await rs.readTgChat();
        const bound = chat && chat.chat_id !== null && chat.chat_id !== undefined;
        let refresh = '';
        if (bound) {
            const tail = String(Math.abs(Number(chat.chat_id)) || '').slice(-4);
            b += '<p>Отчёты приходят в чат ••••' + esc(tail) + (isNum(chat.bound_at) ? ' с ' + text.day(chat.bound_at) : '') + '.</p>' +
                '<form method="post" action="/tg/test"><button>Проверить</button></form> ' +
                '<form method="post" action="/tg/unbind"><button>Отвязать</button></form>';
        } else {
            const c = o.code();
            const burned = c && isNum(st.burned_n) && st.burned_n === c.n;
            if (c && !burned) {
                const k = c.code;
                const left = Math.max(1, Math.ceil((c.exp - now) / 60000));
                b += '<p>Код: <span class="code">' + esc(k.slice(0, 4) + ' ' + k.slice(4)) + '</span></p><p>Действует ещё ' + left + ' мин.</p>' +
                    (bot ? '<p><a rel="noreferrer noopener" href="https://t.me/' + encodeURIComponent(bot) + '?start=' + esc(k) + '">Открыть бота с кодом</a></p>' : '') +
                    '<p>или отправьте боту: /start ' + esc(k) + '</p><p class="muted">Страница обновляется сама.</p>';
                refresh = '<meta http-equiv="refresh" content="10">';
            } else {
                if (burned) b += '<p class="warn">Код больше не действует, получите новый.</p>';
                b += '<p>Чтобы получать отчёты о поездках, привяжите свой чат с ботом.</p>';
            }
            b += '<form method="post" action="/tg/code"><button>Получить код</button></form>';
        }
        if (st.last_err === 'blocked') b += '<p class="warn">Бот заблокирован в чате: разблокируйте его в Telegram.</p>';
        if (inConflict(st, now)) b += '<p class="warn">' + esc(TG_CONFLICT) + '</p>';
        if (bound && Number(chat.chat_id) < 0) b += '<p class="warn">' + esc(TG_GROUP) + '</p>';
        const sent = await rs.readTgSent();
        const list = sent && Array.isArray(sent.sent) ? sent.sent.slice(-5).reverse() : [];
        if (list.length) {
            b += '<h2>Последние сообщения</h2><div class="wrap"><table><tr><th>Когда</th><th>Что</th><th>Итог</th></tr>';
            list.forEach((s) => {
                if (!s || typeof s !== 'object') return;
                const kind = SENT_RU[sentKind(s.id)];
                b += '<tr><td>' + when(s.at) + '</td><td>' + kind + '</td><td>' + (s.ok === true ? 'отправлено' : '<span class="warn">не отправлено: ' + esc(FAIL_RU[s.code] || 'ошибка') + '</span>') + '</td></tr>';
            });
            b += '</table></div>';
        }
        H.sendHtml(res, 200, ui.page('Telegram', b, refresh));
    }

    /* ---------------- the same, as data for the new page (lib/ui_web.js) ---------------- */

    /** A run as data: the numbers and the words the tables show. */
    function runData(car, r, rec) {
        return {
            kind: r.kind, label: X.KIND_RU[r.kind] || r.kind, t_s: isNum(r.t_s) ? r.t_s : null, at: isNum(r.at) ? r.at : (isNum(r.sort) ? r.sort : null),
            trip: typeof r.trip === 'string' ? r.trip : null, tripThere: typeof r.trip === 'string' ? store.index.has(car + '/' + r.trip) : false,
            gear: [isNum(r.gear_start) && r.gear_start >= 1 && r.gear_start <= 10 ? r.gear_start : null, isNum(r.gear_end) && r.gear_end >= 1 && r.gear_end <= 10 ? r.gear_end : null],
            ambient_c: isNum(r.ambient_c) ? r.ambient_c : null, oil_c: isNum(r.oil_c) ? r.oil_c : null,
            mode: modeProg(r) || null,
            max_g: isNum(r.max_g_long) ? r.max_g_long : null, car: r.source === 'car', inexact: r.quality !== 'ok', record: !!rec
        };
    }

    /** One of a report's refuels as data, with its words (car_health.js, the API). */
    function refuelData(r) {
        const k = r.tank, n = (v) => (isNum(v) ? v : null);
        return { text: X.refuelText(r), litres: r.litres, more: !!r.more, tank: k ? { km: n(k.km), litres: n(k.litres), l100: n(k.l100), from: n(k.from), first: !!k.first, gap: !!k.gap, more: !!k.more } : null };
    }

    /** The «Отчёт» box as data: state none (not yet: the last segment or waitH hours), computing, or ok. */
    async function tripData(car, trip, view) {
        const rep = await rs.readReport(car, trip);
        const ready = o.readiness(view, cfg.now(), o.waitH);
        if (!rep || rep.v !== 1) return { state: ready ? 'computing' : 'wait', waitH: o.waitH, counting: await o.leftOf(car) };
        const runs = Array.isArray(rep.runs) ? rep.runs : [];
        const bestOk = {};
        ['0-100', '80-120'].forEach((k) => { bestOk[k] = C.bestRun(runs, k, true); });
        const ty = rep.tyres || {};
        const W = ['fl', 'fr', 'rl', 'rr'];
        const anyTyre = ['start', 'end', 'med'].some((k) => ty[k] && W.some((w) => isNum(ty[k][w])));
        const pick = (obj) => (obj ? W.reduce((a, w) => { a[w] = isNum(obj[w]) ? obj[w] : null; return a; }, {}) : null);
        return {
            state: 'ok', counting: await o.leftOf(car),
            stale: !o.sameSegs(rep.basis, o.basisOf(view)) ? 'segs' : !o.sameBasis(rep.basis, o.basisOf(view)) ? 'rules' : null,
            partial: rep.complete === 'partial',
            warnings: (rep.warnings || []).map((w) => X.warnText(w)),
            refuels: X.refuelsOf(rep).map(refuelData),
            modes: modeShares(rep.modes),
            runs: runs.slice(0, 30).map((r) => runData(car, r, (rep.records || []).indexOf(r.kind) >= 0 && bestOk[r.kind] === r)),
            runsMore: Math.max(0, runs.length - 30),
            notes: { inexact: runs.some((r) => r.quality !== 'ok'), car: runs.some((r) => r.source === 'car') },
            tyres: anyTyre ? { start: pick(ty.start), med: pick(ty.med), end: pick(ty.end), delta: pick(ty.delta) } : null,
            tg: await tgText(rep)
        };
    }

    async function recordsData() {
        const cars = await rs.cars();
        const out = [];
        for (const car of cars) {
            const rec = await rs.readRecords(car);
            if (!rec || rec.v !== 1) continue;
            const top = rec.top || {};
            const list = (k) => (Array.isArray(top[k]) ? top[k] : []).map((r) => runData(car, r, false));
            const at = (x) => (x ? { v: isNum(x.v) ? x.v : null, trip: x.trip || null, tripThere: typeof x.trip === 'string' && store.index.has(car + '/' + x.trip), at: isNum(x.at) ? x.at : null } : null);
            const ix = await rs.index(car);
            const W = ['fl', 'fr', 'rl', 'rr'];
            const pick = (obj) => (obj ? W.reduce((a, w) => { a[w] = isNum(obj[w]) ? obj[w] : null; return a; }, {}) : null);
            out.push({
                car,
                top: { '0-100': list('0-100'), '80-120': list('80-120') },
                last: (Array.isArray(rec.last) ? rec.last : []).map((r) => runData(car, r, false)),
                other: {
                    max_kmh: at(rec.max_kmh), g_lat: at(rec.g_lat),
                    g_brake: rec.g_brake ? Object.assign(at(rec.g_brake), { v: isNum(rec.g_brake.v) ? Math.abs(rec.g_brake.v) : null }) : null,
                    longest: rec.longest ? { v: isNum(rec.longest.dist_km) ? rec.longest.dist_km : null, trip: rec.longest.trip || null, tripThere: typeof rec.longest.trip === 'string' && store.index.has(car + '/' + rec.longest.trip), at: isNum(rec.longest.at) ? rec.longest.at : null } : null
                },
                tyres: (await rs.tyres(car)).slice(-5).reverse().map((h) => {
                    const e = ix.trips[h.trip] || {};
                    return { trip: h.trip, tripThere: store.index.has(car + '/' + h.trip), at: isNum(e.start) ? e.start : (isNum(h.sort) ? h.sort : null), med: pick(h.med), delta: pick(h.delta) };
                })
            });
        }
        return { cars: out, counting: await o.leftOf(null), empty: EMPTY, carNote: CAR_NOTE };
    }

    /** «Telegram» as data; m: the message code after a button (as /tg?m=). */
    async function tgData(m) {
        const now = cfg.now();
        const st = await rs.readTgStatus();
        const out = { message: Object.prototype.hasOwnProperty.call(MSG, m) ? MSG[m] : null, dirOk: !!o.dirsOk().tg, nodir: MSG.nodir, on: !!(st && st.on === true), papers: await readingData() };
        if (!out.on) {
            out.why = st && st.why === 'bad_token' ? 'bad_token' : 'off';
            return out;
        }
        out.stale = !isNum(st.at) || now - st.at > PULSE_STALE_MS ? { since: isNum(st.at) ? st.at : null } : null;
        out.connecting = !out.stale && st.why === 'connecting';
        out.bot = typeof st.bot === 'string' && /^[A-Za-z0-9_]{3,64}$/.test(st.bot) ? st.bot : null;
        const chat = await rs.readTgChat();
        const bound = chat && chat.chat_id !== null && chat.chat_id !== undefined;
        if (inConflict(st, now)) out.conflict = TG_CONFLICT;
        if (bound && Number(chat.chat_id) < 0) out.group = TG_GROUP;
        out.bound = bound ? { tail: String(Math.abs(Number(chat.chat_id)) || '').slice(-4), since: isNum(chat.bound_at) ? chat.bound_at : null } : null;
        if (!bound) {
            const c = o.code();
            const burned = !!(c && isNum(st.burned_n) && st.burned_n === c.n);
            out.code = c && !burned ? { code: c.code, left_min: Math.max(1, Math.ceil((c.exp - now) / 60000)), link: out.bot ? 'https://t.me/' + encodeURIComponent(out.bot) + '?start=' + c.code : null } : null;
            out.burned = burned;
        }
        out.blocked = st.last_err === 'blocked';
        const sent = await rs.readTgSent();
        out.sent = (sent && Array.isArray(sent.sent) ? sent.sent.slice(-5).reverse() : []).filter((x) => x && typeof x === 'object').map((x) => ({
            at: isNum(x.at) ? x.at : null, kind: sentKind(x.id), ok: x.ok === true,
            why: x.ok === true ? null : (FAIL_RU[x.code] || 'ошибка')
        }));
        return out;
    }

    return { tripBox, car, health, papers, records, tg, data: { trip: tripData, car: carData, table: tableData, tableOf, papers: papersData, appPapers, appPaper, records: recordsData, tg: tgData } };
}

module.exports = { make, SKIP_RU, FAIL_RU, MSG, CAR_MSG, PAPER_MSG, MODE_RU, PULSE_STALE_MS, EMPTY, CAR_NOTE, TEMP_NOTE, modeName, modeShares };
