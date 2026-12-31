'use strict';
/**
 * dash_web.js - the owner's own dashboards in the receiver (Receiver 0.44.0; a module of server/receiver.js, server/DASH.md): drawn on «Приборы»,
 * sent with a button, taken by the car the next time it asks. The files are dash_store.js's, the document's rules shared/dash/'s.
 *
 *   GET  /api/v1/dash/index?f=1&h=<state>&e=<fault>   the car (Bearer): what was sent to it; in h and e it says what it has and what it refused
 *   GET  /api/v1/dash?id=u_xxxxxx                     the car: one file, the bytes that were checked when it was sent (ETag, X-Sha256; 304)
 *   GET  /ui/api/dash, /ui/api/dash/<id>              the page's data (lib/ui_web.js asks data.list and data.one)
 *   POST /dash/save                                   the page's draft: multipart, its CSRF token checked here (receiver.js uploads)
 *   POST /dash/send | copy | rename | delete          ordinary buttons (receiver.js actions), a 303 with a code (MSG)
 *   GET  /dash, /dash/<id>                            the old look: the list in words, no script, so nothing to draw with
 *
 * RECV_DASH=off, or an image without shared/dash/: none of these exist (404, a POST 405), the menu has no «Приборы», the files stay.
 *
 * The car's answers are never a 5xx for a trouble of this module: its link would take that for a trouble of the whole server and hold the trips back
 * (shared/rec_upload.js _jobAfter). They are 404 none_yet, which is this job's alone; the car keeps what it has.
 *
 * Logged: events, counts, codes. Never a dashboard's name, its id or a word of it.
 */
const path = require('path');
const Config = require('./config');
const Log = require('./log');
const H = require('./http');
const T = require('./trips');
const Pages = require('./pages');
const { HELP } = require('./help');
const U = require('./racebox_upload');
const { CAR_RE } = require('./format');
const { clustersOf } = require('./keys');
const St = require('./dash_store');

const REFUSED = Log.allow(['rev', 'have']);
const ACTIONS = ['send', 'copy', 'rename', 'delete'];
const SAVE_MAX = 96 * 1024;                     // a save's body: the document (64 KB) and the form around it
const PAGE_RE = /^\/dash(?:\/([a-z0-9_]{1,32}))?$/;
/** The first Cat Clusters that takes these files, and those that brought a feature of `need` later. */
const APP_MIN = '0.40.0';
const APP_FOR = { arc: '0.40.0', rim: '0.40.0' };

/**
 * Why the car refused, after «Машина отказалась: »: the codes of its checker (an older one than ours, else it would not refuse what passed here) and
 * what its trial found (shared/user_dash.js). A code that is not here: «файл не подошёл».
 */
const WHY = {
    json: 'файл не читается', checker: 'файл не прошёл проверку', check: 'файл не прошёл проверку',
    v: 'нужна новая версия Cat Clusters', format: 'нужна новая версия Cat Clusters', need: 'нужна новая версия Cat Clusters',
    heavy: 'слишком тяжёлые', shader: 'слишком тяжёлые', moving: 'слишком тяжёлые', pixels: 'слишком тяжёлые', flow: 'слишком тяжёлые', fonts: 'слишком много шрифтов', layers: 'слишком много слоёв',
    area: 'слишком много закрашено', big: 'слишком много закрашено', elements: 'слишком много элементов', texts: 'слишком много надписей', bytes: 'слишком большой файл',
    link: 'на пробе погасли приборы', died: 'на пробе приложение перезапустилось', 'throw': 'не открылись', draw: 'не открылись', disk: 'в машине нет места', full: 'в машине нет места'
};
const MSG = {
    sent: 'Отправлено. Машина заберёт приборы, когда выйдет на связь.',
    same: 'Эта версия уже отправлена.',
    copied: 'Копия готова.',
    renamed: 'Название изменено.',
    deleted: 'Приборы удалены. Из машины они уйдут на ближайшей остановке.',
    e_check: 'Отправить нельзя: в приборах есть ошибки. Откройте их и исправьте.',
    e_newer: 'Приборы изменились в другом окне. Обновите страницу.',
    e_nocar: 'Сначала привяжите машину.',
    e_car_full: 'В машину помещается ' + St.SENT_MAX + ' приборов. Удалите лишние и отправьте снова.',
    e_full: 'Приборов уже ' + St.ALL_MAX + '. Удалите лишние.',
    e_name: 'Название: от 1 до 24 букв и цифр.',
    e_gone: 'Этих приборов уже нет.',
    e_rev: 'Версий больше нельзя: сделайте копию и отправьте её.',
    e_storage: 'Не удалось записать: на сервере нет места или нет доступа к файлам. То, что уже сохранено, цело. ' + HELP.rights,
    e_bad: 'Не получилось. Обновите страницу и попробуйте снова.'
};
/** The save's refusals: the status and the words. */
const SAVE = {
    bad_request: [400, 'Не получилось сохранить: обновите страницу.'],
    csrf: [403, 'Вход обновился. Попробуйте ещё раз.'],
    newer: [409, 'Открыта новее: взять её или сохранить свою копией.'],
    gone: [410, 'Эти приборы удалены. Их можно сохранить копией.'],
    too_large: [413, 'Приборы слишком большие: файл больше 64 КБ.'],
    bad_document: [422, 'Этот файл не похож на приборы.'],
    full: [422, MSG.e_full],
    storage: [507, MSG.e_storage]
};

/** '0.40.0' against '0.39.2': -1, 0, 1; null when one of them is not a version. */
function versionCmp(a, b) {
    const p = (s) => (typeof s === 'string' && /^\d{1,5}(\.\d{1,5}){1,3}$/.test(s) ? s.split('.').map(Number) : null);
    const x = p(a), y = p(b);
    if (!x || !y) return null;
    for (let i = 0; i < 4; i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d < 0 ? -1 : 1; }
    return 0;
}
/** The first app that draws a file with these features; one we do not know needs the newest we know of. */
function appFor(need) {
    return (need || []).map((n) => APP_FOR[n]).filter(Boolean).reduce((a, b) => (versionCmp(b, a) > 0 ? b : a), APP_MIN);
}
/** e= of the car: '<id>.<code>', the id with or without u_. -> { id, code } or null. */
function parseFault(s) {
    const m = typeof s === 'string' ? /^(?:u_)?([a-z0-9]{6})\.([a-z0-9_-]{1,32})$/.exec(s) : null;
    return m ? { id: 'u_' + m[1], code: m[2] } : null;
}
const inmHit = (header, etag) => typeof header === 'string' && header.split(',').map((s) => s.trim().replace(/^W\//, '')).some((t) => t === etag || t === '*');

async function make(ctx) {
    const { cfg, log, store, keys } = ctx;
    const off = { name: 'dash', off: true };
    if (Config.choice(ctx.env || {}, 'RECV_DASH', 'on', ['on', 'off']) !== 'on') return off;
    let core = cfg.dashCore || null;            // cfg.dashCore: tests only
    if (!core) {
        try { core = require('../../shared/dash'); } catch (e) {
            log.error('dash_load', { reason: String(e && (e.code || e.message) || e).slice(0, 80) });
            return off;
        }
    }
    const S = new St.DashStore({ dir: path.join(store.root, 'dash'), write: (f, d) => store.writeAtomic(f, d), mkdirs: (d) => store.mkdirs(d), core, now: cfg.now, log });
    await S.load();
    const clock = T.tzClock(cfg.tz), esc = Pages.esc;
    const p2 = (n) => String(n).padStart(2, '0');
    const when = (ms) => { const p = clock.parts(ms); return p2(p.d) + '.' + p2(p.mo) + ' в ' + p2(p.h) + ':' + p2(p.mi); };

    /* ---------------- the cars ---------------- */

    /** Every car that is paired or has dashboards here, the one heard last first. */
    function cars() {
        const map = new Map();
        keys.carsList().forEach((c) => {
            if (!c.keys.length) return;
            const last = c.keys.reduce((a, k) => (!a || (k.used || 0) > (a.used || 0) ? k : a), null);
            map.set(c.car, { car: c.car, paired: true, seen: last.used || null, asked: null, app: clustersOf(c.keys) });
        });
        S.cars.forEach((c, car) => {
            if (car === St.NOCAR) return;
            if (!map.has(car)) { if (!c.items.size) return; map.set(car, { car, paired: false, seen: null, asked: null, app: null }); }
            const x = map.get(car);
            x.asked = c.asked;
            if (c.asked && c.asked > (x.seen || 0)) x.seen = c.asked;
        });
        const list = Array.from(map.values()).sort((a, b) => Number(b.paired) - Number(a.paired) || (b.seen || 0) - (a.seen || 0) || (a.car < b.car ? -1 : 1));
        list.forEach((x) => { const v = versionCmp(x.app, APP_MIN); x.canDraw = v === null ? null : v >= 0; });
        return list;
    }
    /** Whose dashboards the page shows: the asked one, else the one heard last; none yet: '_'. */
    const carOf = (list, q) => (list.find((x) => x.car === q) || list[0] || { car: St.NOCAR, paired: false, seen: null, asked: null, app: null, canDraw: null });

    /* ---------------- a card ---------------- */

    function stateOf(c, d, car) {
        if (!car.paired) return { state: 'nocar', text: 'Сначала привяжите машину' };
        if (!d.sent) return { state: 'draft', text: 'Черновик' };
        const have = c.h && c.h[d.id.slice(2)], rev = d.sent.rev;
        if (have && have.rev === rev) {
            if (have.s === 's') return { state: 'on', text: 'На приборах' };
            if (have.s === 'o') return { state: 'car', text: 'В машине' };
            const why = have.why || null;
            return { state: 'refused', why, text: 'Машина отказалась' + (why ? ': ' + (Object.prototype.hasOwnProperty.call(WHY, why) ? WHY[why] : 'файл не подошёл') : '') };
        }
        const need = appFor(d.sent.need);
        if (versionCmp(car.app, need) === -1) return { state: 'update', needApp: need, text: 'Обновите Cat Clusters до ' + need };
        if (have && have.rev < rev && have.s !== 'r') return { state: 'old', text: 'Новая версия ждёт машину' };
        return { state: 'sent', text: 'Отправлено, ждёт машину' + (car.seen ? ' · машина была на связи ' + when(car.seen) : '') };
    }
    function card(c, d, car) {
        const a = d.draft, s = d.sent;
        return Object.assign({
            id: d.id, name: a.name, n: a.n, at: a.at, bytes: a.bytes, ok: a.ok, errors: a.errors, share: a.share, thumb: a.thumb, from: a.from,
            why: null, needApp: null, edited: !!s && s.core !== a.core, sent: s ? { rev: s.rev, at: s.at, bytes: s.bytes } : null
        }, stateOf(c, d, car));
    }
    const MAX = { all: St.ALL_MAX, sent: St.SENT_MAX, versions: St.REV_MAX, bytes: S.textMax };
    function msgOf(m) { return Object.prototype.hasOwnProperty.call(MSG, m) ? { code: m, tone: /^e_/.test(m) ? 'warn' : 'muted', text: MSG[m] } : null; }
    /** What is wrong with the folder, for the page; null when all is well. */
    function troubleOf(c) {
        if (S.why === 'EACCES' || S.why === 'EPERM') return 'У сервера нет доступа к вашим приборам. Они не удалены. ' + HELP.rights;
        if (S.why === 'ENOSPC' || S.why === 'EDQUOT') return 'На сервере кончилось место: приборы не сохраняются.';
        if (S.why) return 'Сервер не может записать приборы (' + S.why + ').';
        const lost = c ? Array.from(c.items.values()).filter((d) => (d.sent && d.sent.lost) || c.hurt.has(d.id)) : [];
        return lost.length ? 'Отправленный файл повреждён на диске. Отправьте ещё раз: ' + lost.map((d) => '«' + d.draft.name + '»').join(', ') + '.' : null;
    }
    /** Before the page is told anything: the folder read again when it could not be, a failed write tried again. */
    async function fresh(c) {
        await S.ensure();
        if (c && S.why && !c.blind) await S.serial(() => S.persist(c));
    }

    async function listData(q, m) {
        await S.ensure();
        const list = cars(), car = carOf(list, q);
        if (car.paired) await S.serial(() => S.adopt(car.car));
        const c = S.car(car.car);
        await fresh(c);
        const items = c ? Array.from(c.items.values()) : [];
        const leaving = c && c.h ? Object.keys(c.h).filter((k) => !c.items.has('u_' + k)).length : 0;
        return {
            car: car.car === St.NOCAR ? '' : car.car, cars: list, needApp: APP_MIN, max: MAX, message: msgOf(m), trouble: troubleOf(c), leaving,
            items: items.sort((a, b) => b.draft.at - a.draft.at || (a.id < b.id ? -1 : 1)).map((d) => card(c, d, car))
        };
    }

    /** One dashboard with its document; rev: of a version that was sent. -> the answer, or null (no such one). */
    async function oneData(id, rev, m) {
        if (!St.ID_RE.test(id)) return null;
        await S.ensure();
        return S.serial(async () => {
            const hit = S.find(id);
            if (!hit) return null;
            const { c, d } = hit, list = cars(), car = list.find((x) => x.car === c.car) || carOf([], '');
            const r = rev === null ? await S.draftDoc(c, id) : /^[1-9]\d{0,2}$/.test(rev) ? await S.versionDoc(c, id, Number(rev)) : { err: 'gone' };
            if (!r.doc) return null;
            return Object.assign(card(c, d, car), {
                car, needApp: APP_MIN, max: MAX, message: msgOf(m), trouble: troubleOf(c), doc: r.doc, check: S.verdict(r.doc), versions: await S.versions(c, id)
            });
        });
    }

    /* ---------------- the car's requests ---------------- */

    /** Bearer and the car's limits; the answer is fn's. */
    async function forCar(req, res, ip, fn) {
        const a = await ctx.api.authCar(req, res, ip);
        if (!a) return;
        const lim = ctx.limits.take(a.car);
        if (!lim.ok) return ctx.api.early(req, res, 429, 'rate_limited', 'backoff', lim.wait);
        try {
            const q = new URL(req.url, 'http://receiver').searchParams, f = q.get('f');
            if (f !== null && !/^[1-9]\d{0,2}$/.test(f)) return await ctx.api.early(req, res, 400, 'bad_request', 'never', 0);
            if (f !== null && Number(f) > 1) return await ctx.api.early(req, res, 422, 'format_unsupported', 'later', 86400);
            if (await H.drain(req, cfg.maxBody) === 'aborted') return;
            await S.ensure();
            await fn(a.car, q);
        } finally { lim.done(); }
    }

    const apiIndex = (req, res, ip) => forCar(req, res, ip, async (car, q) => {
        const have = q.has('h') ? St.parseHave(q.get('h')) : null, fault = parseFault(q.get('e'));
        const items = await S.serial(async () => {
            const news = await S.asked(car, have, fault);
            if (news) log.info('dash_car', { car, have: have ? Object.keys(have).length : 0, result: fault ? 'refused' : 'ok', reason: fault ? fault.code : undefined });
            return S.list(car);
        });
        if (q.has('h') && !have) log.warn('dash_car', { car, result: 'bad_state' });
        if (!items) { log.warn('dash_index', { car, status: 404 }); return H.apiError(res, 404, 'none_yet', 'later', 3600); }
        H.sendJson(res, 200, { ok: true, format: 1, items });
    });

    const apiFile = (req, res, ip) => forCar(req, res, ip, async (car, q) => {
        const id = q.get('id') || '';
        if (!St.ID_RE.test(id)) return H.apiError(res, 400, 'bad_id', 'never', 0);
        const b = await S.serial(() => S.bytes(car, id));
        if (!b) { log.info('dash_file', { car, status: 404 }); return H.apiError(res, 404, 'none_yet', 'later', 3600); }
        const etag = '"' + b.sha + '"';
        if (inmHit(req.headers['if-none-match'], etag)) {
            log.info('dash_file', { car, status: 304 });
            res.writeHead(304, H.headers({ etag }));
            return void res.end();
        }
        log.info('dash_file', { car, status: 200, bytes: b.buf.length });
        res.writeHead(200, H.headers({ 'content-type': 'application/json; charset=utf-8', 'content-length': b.buf.length, etag, 'x-sha256': b.sha }));
        res.end(b.buf);
    });

    /* ---------------- the page's POSTs ---------------- */

    async function saveRoute(req, res, name, o) {
        const no = (err, more, close) => {
            log.warn('dash_save', { status: SAVE[err][0], result: err, detail: more && more.detail });
            return H.sendJson(res, SAVE[err][0], Object.assign({ ok: false, error: err }, more, { text: SAVE[err][1] }), close ? H.closeAfter(req, res) : null);
        };
        if (Number(req.headers['content-length']) > SAVE_MAX) return no('too_large', null, true);
        // the session's token first, before anything of the body is looked at. Only as a header: the old look has no form for this
        const boundary = U.boundaryOf(req.headers['content-type']), mine = o.beforeFile({}) === true;
        if (!mine || !boundary) {
            const d = await H.drain(req, SAVE_MAX);
            return d === 'aborted' ? undefined : no(mine ? 'bad_request' : 'csrf', null, d === 'over');
        }
        const parts = [];
        const r = await U.receive(req, { boundary, cap: SAVE_MAX, fileField: 'file', onData: async (b) => { parts.push(b); } });
        if (r.error === 'aborted') return;
        if (r.error) return no(r.error === 'too_big' ? 'too_large' : 'bad_request', null, !req.complete);
        if (o.ended && await o.ended()) return o.gone();
        const f = r.fields, id = f.id || '', base = f.base === undefined ? '' : f.base, wanted = f.car || '';
        if ((id && !St.ID_RE.test(id)) || !/^(0|[1-9]\d{0,14})$/.test(base) || (wanted && !CAR_RE.test(wanted))) return no('bad_request');
        const text = Buffer.concat(parts).toString('utf8');
        if (Buffer.byteLength(text) > S.textMax) return no('too_large');
        const p = St.parse(text);
        if (!p.doc) return no('bad_document', { detail: p.bad });
        await S.ensure();
        const list = cars(), car = carOf(list, wanted);
        const out = await S.serial(() => S.save({ id, base: Number(base), car: car.car, doc: p.doc }));
        if (out.err) return no(out.err, out.err === 'newer' ? { n: out.n, at: out.at } : null);
        log.info('dash_save', { bytes: r.bytes, n: out.check.errors.length, result: 'ok' });
        return H.sendJson(res, 200, { ok: true, id: out.id, car: out.car === St.NOCAR ? '' : out.car, n: out.n, at: out.at, check: out.check });
    }

    async function run(req, res, name, form) {
        const id = form.get('id') || '';
        await S.ensure();
        const out = !St.ID_RE.test(id) ? { err: 'bad' } : await S.serial(async () => {
            if (name === 'copy') return S.copy(id);
            if (name === 'rename') return S.rename(id, String(form.get('name') || '').trim());
            if (name === 'delete') return S.remove(id);
            const hit = S.find(id), n = form.get('n');
            if (n && !/^[1-9]\d{0,14}$/.test(n)) return { err: 'bad' };
            if (hit && !cars().some((x) => x.car === hit.c.car && x.paired)) return { err: 'nocar' };
            return S.send(id, n ? Number(n) : null);
        });
        const code = out.err ? 'e_' + (MSG['e_' + out.err] ? out.err : out.err === 'too_large' ? 'check' : 'bad') : out.same ? 'same' : { send: 'sent', copy: 'copied', rename: 'renamed', delete: 'deleted' }[name];
        (out.err ? log.warn : log.info)('dash_action', { name, result: code, rev: out.rev });
        const to = name === 'copy' && out.id ? out.id : name === 'delete' && !out.err ? '' : id;
        return H.redirect(res, '/dash' + (to && S.find(to) ? '/' + to : '') + '?m=' + code);
    }

    /* ---------------- the old look ---------------- */

    async function pageList(req, res, url, id) {
        if (id && !(St.ID_RE.test(id) && S.find(id))) return ctx.ui.notFound(res);
        const d = await listData(url.searchParams.get('car'), url.searchParams.get('m'));
        let b = '<h1>Приборы</h1>' + (d.message ? '<p class="' + (d.message.tone === 'warn' ? 'warn' : 'box') + '">' + esc(d.message.text) + '</p>' : '') +
            (d.trouble ? '<p class="warn">' + esc(d.trouble) + '</p>' : '') +
            '<p>Свои приборы для машины рисуются в новом виде сайта' + (ctx.uiLink ? ': <a href="/dash?old=0">открыть</a>.' : '.') + '</p>';
        if (d.items.length) {
            b += '<div class="wrap"><table><tr><th>Название</th><th>Состояние</th></tr>' +
                d.items.map((x) => '<tr><td>' + esc(x.name) + '</td><td>' + esc(x.text) + (x.edited ? '; правки не отправлены' : '') + '</td></tr>').join('') + '</table></div>';
        } else b += '<p>Своих приборов пока нет.</p>';
        return H.sendHtml(res, 200, ctx.ui.page('Приборы', b));
    }

    return {
        name: 'dash',
        nav: [{ href: '/dash', label: 'Приборы' }],
        features: { car: ['dash.1'] },
        api: { '/api/v1/dash/index': { GET: apiIndex }, '/api/v1/dash': { GET: apiFile } },
        page: (p) => { const m = PAGE_RE.exec(p); return m ? (req, res, url) => pageList(req, res, url, m[1] || '') : null; },
        actions: { prefix: '/dash/', names: ACTIONS, run },
        uploads: { prefix: '/dash/', names: ['save'], max: SAVE_MAX, run: saveRoute },
        data: { list: listData, one: oneData },         // the same as data for the new page (lib/ui_web.js)
        store: S,
        close: () => S.serial(() => S.close())
    };
}

module.exports = { make, versionCmp, appFor, parseFault, MSG, SAVE, WHY, ACTIONS, SAVE_MAX, APP_MIN, REFUSED };
