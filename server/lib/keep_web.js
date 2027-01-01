'use strict';
/**
 * keep_web.js - the page «Данные» (server/KEEP.md), a receiver module: everything out, everything in, everything away. Only behind the owner's
 * login; the key of a car or of a phone opens none of it (receiver.js route: /api/* never comes here).
 *
 *   GET  /ui/api/keep              { n, bytes, cars: [{ car, trips, keys }], phones, empty, why: [words], unknown: [names], aside: [names of the broken files that stay here], waiting: papers not read yet, last: keep_job.js last() | null, connected: { bmw, telegram }, room, busy,
 *                                    names: { unknown, aside, kept, left }: those lists as the owner reads them (keep_words.js); counting: how many trips the reports still count,
 *                                    unread: { n, list: [{ path, name, text }], cut: { n, names }, checking, text }: files that would go into the archive's unread/ (keep_fit.js), the first hundred; cut: recordings that
 *                                    end in the middle: they go along as they are; checking: not all is looked at yet, ask again;
 *                                    copies: [{ path, name, day, out }]: what the server put aside of a broken file, each since when; out: it is in no archive;
 *                                    older: [names of the years of his lists that no page counts with, older.js], logs: { mb, n }: the room for a car's logs,
 *                                    text: why there would be no archive at all, or null; kept: [names in unread/ here],
 *                                    broke: null | { at, text }: why the last archive broke off in the middle (until the next one, or a restart) }
 *   POST /ui/api/keep/export       JSON { pass, keys: true | false }: the password again. -> { ok, path, unread: as above }: where the archive is, once, for a minute. Refused (500 `unreadable`,
 *                                  the text names the file) when something that must be in it cannot be read; 409 `too_many`
 *   GET  /data/export?t=<ticket>   the archive (keep_out.js), as it is read from the disk; keys: with the hashes of the keys. Without a good ticket: 403, a page
 *   POST /data/import[?keys=1]     the archive as the body, application/x-tar, x-csrf-token: into an empty server (keep_in.js). JSON
 *   POST /ui/api/keep/copy         JSON { path }: one of `copies`, by his press alone: it goes. -> { ok }; 404 when it is not there any more
 *   POST /ui/api/keep/delete       JSON { what: 'all' | 'car' | 'trip', car, trip, pass, word }: the password again and the word УДАЛИТЬ
 *
 * Out, in and away exclude each other and themselves: one at a time (`busy`). An import and a deletion are done by keep_job.js while every module is stopped
 * (ctx.redo); the answer is given when the server runs again. Every refusal: { ok: false, error, text, after? }, text in the owner's words.
 * Logged: keep { kind, what, result, n, bytes, ms, why }; and `name`, the file of this server's own for which there is no archive (README «Повреждённый файл»); never a name out of an archive, the password, the word.
 */
const H = require('./http');
const Log = require('./log');
const F = require('./format');
const Map1 = require('./keep_map');
const Out = require('./keep_out');
const In = require('./keep_in');
const Job = require('./keep_job');
const IO = require('./report_io');
const path = require('path');
const fsp = require('fs').promises;
const Bad = require('./bad_files');
const { HELP } = require('./help');
const crypto = require('crypto');
const Fit = require('./keep_fit');
const Words = require('./keep_words');
const { memory } = require('./turn');

const REFUSED = Log.allow(['what']);
const WORD = 'УДАЛИТЬ', MIN = 60000, STUCK_MS = 5 * MIN, LOOK_MS = 1500, TICKET_MS = MIN;
const obj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
/** One line for each thing: a trip whose list and minutes are all broken is one trip. */
function once(list) {
    const by = new Map();
    list.forEach((x) => { const y = by.get(x.name); if (!y) by.set(x.name, Object.assign({}, x)); else if (y.text.split('; ').indexOf(x.text) < 0) y.text += '; ' + x.text; });
    return Array.from(by.values());
}
const plural = (n, a, b, c) => (n % 10 === 1 && n % 100 !== 11 ? a : n % 10 >= 2 && n % 10 <= 4 && !(n % 100 >= 12 && n % 100 <= 14) ? b : c);

/** Why an archive is not taken (keep_in.js .why): what is wrong, with f for the file it is about, and what to do. */
const AGAIN = ' Скачайте архив на прежнем сервере ещё раз и загрузите его сюда.', CHANGED = ' Похоже, архив изменили после скачивания. Загрузите его таким, каким вы его скачали.';
const WHY = {
    format: () => 'Это не архив этого сервера, или он повреждён.' + AGAIN, newer: () => 'Архив сделан более новым сервером. Сначала обновите этот.', kind: (f) => 'В архиве есть то, чего там быть не должно' + f + '.' + CHANGED,
    name: (f) => 'В архиве есть файл, которого сервер не знает' + f + '.' + CHANGED + ' Если прежний сервер новее этого, сначала обновите этот.', twice: (f) => 'Один и тот же файл лежит в архиве дважды' + f + '.' + CHANGED,
    big: (f, e) => tooBig(f, e) + CHANGED, cut: (f) => 'Архив пришёл не целиком, он обрывается' + (f ? ' на файле' + f.slice(1) : '') + '.' + AGAIN,
    sum: (f) => 'Архив повреждён, в нём не всё такое, каким его записал прежний сервер' + f + '.' + AGAIN, list: (f) => 'Архив повреждён, его список не совпадает с тем, что в нём лежит' + f + '.' + AGAIN,
    content: (f) => (f ? 'Сервер не может прочитать запись в архиве' + f + '.' : 'В архиве есть запись, которую сервер не может прочитать.') + CHANGED, slow: () => 'Загрузка остановилась. Попробуйте ещё раз.'
};
const size = (n) => (n >= 1048576 ? Math.floor(n / 1048576) + ' МБ' : Math.floor(n / 1024) + ' КБ');
/** A name out of an archive, for the answer's `file`: short, and nothing in it that is no letter. In the text it is said in words. */
const nameOf = (s) => (typeof s === 'string' && s ? s.replace(/[^\x20-\x7e\u0400-\u04ff]/g, '?').slice(0, 160) : '');
function tooBig(f, e) {
    if (e.rule === 'deep') return 'Файл в архиве не открыть, он устроен слишком сложно' + f + '.';
    if (e.rule === 'many') return 'В архиве слишком много файлов одного вида, столько сервер не хранит' + f + '.';
    if (e.rule === 'count') return 'В архиве больше ' + e.max / 1000 + ' 000 файлов.';
    if (e.rule === 'held') return 'Списки в архиве вместе слишком большие: серверу не хватит на них памяти. Он остановился на файле' + f.slice(1) + '.';
    return e.rule === 'heavy' ? 'Файл в архиве такой большой, что серверу не хватит памяти его открыть' + f + '.' : 'Файл в архиве слишком большой, такой может быть не больше ' + size(e.max || Fit.FILE_MAX) + f + '.';
}
const refusal = (e) => (Object.prototype.hasOwnProperty.call(WHY, e.why) ? WHY[e.why] : WHY.format)(e.file ? ': ' + Words.titleOf(e.file) : '', e);

/** Why a file goes into the archive's unread/ (keep_out.js refused), in his words. */
function asideText(x) {
    const papers = x.path === 'papers/index.json' ? '. Вместе с ним отдельно уйдут и фотографии документов' : '', box = /^racebox\//.test(x.path) ? '. После переезда загрузите этот файл RaceBox на новый сервер ещё раз' : '';
    const again = /^cars\//.test(x.path) && /\.json$/.test(x.path) && x.why !== 'twice' ? '. Сама запись поездки цела: новый сервер посчитает всё по ней заново' : papers || box;
    if (x.why === 'twice') return 'имя отличается от соседнего только большими буквами, новый сервер их не различит';
    if (x.why === 'content' || x.rule === 'deep') return 'данные повреждены' + again;
    if (x.rule === 'many') return 'таких файлов здесь больше, чем сервер хранит';
    if (papers) return 'список слишком большой' + papers;
    return (x.rule === 'size' ? 'слишком большой, сервер открывает такие до ' + size(x.max) : 'слишком большой, чтобы открыть его в памяти сервера') + again;
}

// (no 403 for a wrong password: the page takes that one for an old token and sends the request again, which would be a second wrong password)
const CONFIRM = {
    wrong: [422, 'wrong_pass', () => 'Пароль не подошёл.'], none: [503, 'no_pass', () => 'Пароль сейчас нельзя проверить. Попробуйте позже.'], busy: [503, 'busy', () => 'Сервер занят. Попробуйте через несколько секунд.'],
    too_fast: [429, 'too_fast', () => 'Слишком часто. Попробуйте через несколько секунд.'],
    blocked: [429, 'blocked', (s) => { const m = Math.max(1, Math.ceil(s / 60)); return 'Слишком много неверных паролей. Попробуйте через ' + m + ' ' + plural(m, 'минуту', 'минуты', 'минут') + '.'; }]
};

/** Why there is no archive (keep_out.js: an error with `file`). */
function unreadable(e, when) {
    const name = Words.titleOf(e.file, when);
    if (e.code === 'over') return 'Архив не собрать: ' + name + ' занимает больше 8 ГБ, столько в архив не помещается. Файл цел. ' + HELP.broken;
    const why = e.code === 'broken' ? 'он повреждён' : e.code === 'too_big' ? 'он слишком большой' : e.code === 'link' || e.code === 'not_file' ? 'это не обычный файл' : e.code === 'EACCES' || e.code === 'EPERM' ? 'нет прав' : 'ошибка диска ' + String(e.code || 'error');
    return 'Архив не собрать: сервер не может прочитать «' + name + '» (' + why + '). Без него архив был бы неполным. ' + 'Ничего не изменилось. ' + (e.code === 'EACCES' || e.code === 'EPERM' ? HELP.rights : HELP.broken);
}

async function make(ctx) {
    const { cfg, store, keys, log } = ctx, root = store.root;
    let busy = null;                    // 'out' | 'in' | 'wipe'
    let ticket = null;                  // { t, until, keys }: the one archive that he may fetch now
    let broke = null;
    // what the archive would have in unread/. Every JSON is looked at for that, which may take a while the first time: `seen` knows the trips that did not change
    const seen = new Map();
    let looking = null, found = null, closed = false;
    if (REFUSED.length) log.warn('keep_log', { msg: 'refused log fields: ' + REFUSED.join(',') });

    const json = (res, status, v, extra) => H.sendJson(res, status, v, extra);
    const no = (res, status, error, text, more, extra) => json(res, status, Object.assign({ ok: false, error, text }, more || {}), extra);
    const BUSY = { out: 'Сейчас скачивается архив. Дождитесь конца.', in: 'Сейчас загружается архив. Дождитесь конца.', wipe: 'Сервер уже удаляет. Подождите.' };
    async function room() {
        const free = await store.freeBytes(true);
        return Math.min(cfg.maxBytes, free === null ? Infinity : Math.max(0, free - cfg.minFree));
    }

    // every file is counted for the page: once for all who ask now; the look in the background and the reports' recount (report_web.js) wait for it
    let counted = null;
    const count = () => {
        if (!counted) { const p = Map1.own(root), end = () => { counted = ctx.filesCounted = null; }; counted = ctx.filesCounted = p.then(end, end); counted.own = p; }
        return counted.own;
    };

    /** One look at a time; fresh: one that begins now. -> { n, list, text, ms }; rejects as keep_out.js look(). */
    async function survey(fresh, withKeys) {
        while (looking && fresh) await looking.catch(() => {});
        if (looking) return looking;
        const t0 = Date.now(), p = (async () => {
            const r = await Out.look({ root, cfg, version: ctx.version, keys: !!withKeys, now: cfg.now(), seen, stop: () => closed, wait: () => counted });
            return { n: r.unread, list: once(r.refused.map((x) => ({ path: x.path, name: Words.titleOf(x.path, when), text: asideText(x) }))), cut: { n: r.cut.length, names: Words.titles(r.cut, when) }, text: null };
        })();
        looking = p;
        const done = (v) => { found = Object.assign(v, { at: Date.now(), ms: Date.now() - t0 }); looking = null; };
        p.then(done, (e) => done({ n: 0, list: [], cut: NO_CUT, text: e.file ? unreadable(e, when) : e.code === 'too_many' ? TOO_MANY : null }));
        return p;
    }
    const day = new Intl.DateTimeFormat('ru-RU', { timeZone: cfg.tz, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    const NO_CUT = { n: 0, names: [] };
    /** The day of a trip that is here, as the pages say it. */
    const when = (car, trip) => { const x = store.index.get(car + '/' + trip), t = x && x.view && x.view.start; return typeof t === 'number' && t > 0 && isFinite(t) ? day.format(t) : null; };
    /** How many trips the reports still count, all cars' together (report_web.js). */
    const counting = async () => { const rep = ctx.mods.find((m) => m.name === 'reports'); return rep && rep.data && rep.data.counting ? rep.data.counting(null).catch(() => 0) : 0; };
    const TOO_MANY = 'Файлов больше, чем помещается в один архив (' + Out.FILES_MAX / 1000 + ' 000). Удалите поездки, которые вам не нужны, и попробуйте ещё раз.';
    /** For the page: what is known by now. It is not kept waiting for long, and a look that took long is good for a while. */
    async function unread() {
        if (!busy && !closed && !(found && found.ms > 1000 && Date.now() - found.at < 10 * found.ms)) {
            const p = survey(false).then(() => {}, () => {});
            let timer = null;
            await Promise.race([p, new Promise((r) => { timer = setTimeout(r, LOOK_MS); })]);
            clearTimeout(timer);
        }
        const x = found || { n: 0, list: [], cut: NO_CUT, text: null };
        return { n: x.n, list: x.list, cut: x.cut, text: x.text, checking: !!looking };
    }

    async function state(req, res) {
        // (the look has a place in memory of its own, and counting thousands of files takes seconds: this answer takes its place after both, and holds up nobody meanwhile)
        const look = await unread();
        const o = await count(), n = o.n, cars = new Map(o.cars.map((c) => [c, { car: c, trips: 0, keys: 0 }]));
        const of = (c) => { if (!cars.has(c)) cars.set(c, { car: c, trips: 0, keys: 0 }); return cars.get(c); };
        store.index.forEach((x) => { of(x.car).trips++; });
        Object.keys(keys.data.cars).forEach((c) => { of(c).keys = keys.data.cars[c].keys.length; });
        const phones = await IO.readJson(path.join(root, 'phones.json')), chat = await IO.readJson(path.join(root, 'tg', 'out', 'chat.json')), bmw = await IO.readJson(path.join(root, 'cardata', 'out', 'status.json'));
        const copies = [];
        for (const rel of o.copies) {
            const st = await fsp.lstat(path.join(root, rel)).catch(() => null), s = Map1.sideOf(rel);
            if (st && st.isFile()) copies.push({ path: rel, name: Words.titleOf(rel, when), day: day.format(Bad.since(st)), out: s.side !== 'in' });
        }
        const last = await Job.last(root), left = await counting(), waiting = await Map1.waiting(root), free = await room();
        if (!(await memory.take(res))) return undefined;
        const names = { unknown: Words.titles(o.unknown, when), aside: Words.titles(o.aside, when), kept: Words.titles(o.unread, when), left: Words.titles(last ? last.left : [], when) };
        return json(res, 200, {
            names, counting: left, n, bytes: n.bytes, cars: Array.from(cars.values()), phones: obj(phones) && Array.isArray(phones.phones) ? phones.phones.length : 0, empty: !o.list.length, why: o.list, unknown: o.unknown, aside: o.aside, copies, older: Words.titles(o.older, when), logs: { mb: Math.round(cfg.logsMaxBytes / 1048576), n: cfg.logsKeep }, kept: o.unread, unread: look, waiting, last,
            connected: { telegram: obj(chat) && chat.chat_id !== null && chat.chat_id !== undefined, bmw: obj(bmw) && bmw.state === 'on' }, room: free, busy, broke
        });
    }

    /** The password again. -> true, or false: answered. */
    async function confirmed(req, res, b) {
        const c = await ctx.auth.confirm({ ip: H.clientIp(req, cfg.trustProxy), pass: obj(b) ? b.pass : null });
        if (c.ok) return true;
        const x = CONFIRM[c.why] || CONFIRM.none;
        no(res, x[0], x[1], x[2](c.after), c.after ? { after: c.after } : null, c.after ? { 'retry-after': String(c.after) } : null);
        return false;
    }

    /* ---------------- out ---------------- */

    async function ask(req, res, b) {
        if (!(await confirmed(req, res, b))) return undefined;
        if (busy) return no(res, 409, 'busy', BUSY[busy]);
        const withKeys = b.keys === true;
        let what = null;
        try { what = await survey(true, withKeys); } catch (e) {
            log.warn('keep', { kind: 'export', result: 'refused', why: String(e.code || 'error'), name: e.file });
            if (e.code === 'too_many') return no(res, 409, 'too_many', TOO_MANY);
            if (!e.file) throw e;
            return no(res, 500, 'unreadable', unreadable(e, when));
        }
        ticket = { t: crypto.randomBytes(32).toString('base64url'), until: cfg.now() + TICKET_MS, keys: withKeys };
        return json(res, 200, { ok: true, path: '/data/export?t=' + ticket.t, unread: { n: what.n, list: what.list, cut: what.cut } });
    }
    /** One ticket, one archive. */
    function mayTake(t) {
        const x = ticket, a = Buffer.from(String(t || '')), b = Buffer.from(x ? x.t : '');
        if (!x || a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
        ticket = null;
        return cfg.now() < x.until ? x : null;
    }

    async function download(req, res, url) {
        if (req.method !== 'GET') return json(res, 405, { ok: false, error: 'method' }, { allow: 'GET' });
        if (req.headers['sec-fetch-site'] === 'cross-site') return H.redirect(res, '/data');          // a link on somebody else's page starts nothing
        if (busy) return H.sendHtml(res, 409, ctx.ui.page('Подождите', '<h1>Подождите</h1><p>' + BUSY[busy] + ' <a href="/data">Назад</a></p>'));
        const may = mayTake(url.searchParams.get('t'));
        if (!may) return H.sendHtml(res, 403, ctx.ui.page('Нужен пароль', '<h1>Нужен пароль</h1><p>Архив скачивается со страницы «Данные»: сервер каждый раз спрашивает пароль, а ссылка действует один раз и одну минуту. <a href="/data">Назад</a></p>'));
        busy = 'out';
        broke = null;
        const t0 = Date.now(), now = cfg.now();
        let gone = false, wake = null;
        const failure = (code) => Object.assign(new Error(code), { code });
        res.on('close', () => { gone = true; if (wake) wake(failure('gone')); });
        /** The next piece; done when it has left this process: the disk is read only as fast as he takes it, and the buffer is free again. */
        const out = (b) => (!b.length ? Promise.resolve() : new Promise((resolve, reject) => {
            if (gone || res.destroyed) return reject(failure('gone'));
            const timer = setTimeout(() => wake(failure('stuck')), STUCK_MS);
            wake = (e) => { clearTimeout(timer); wake = null; if (e) reject(e); else resolve(); };
            res.write(b, (e) => { if (wake) wake(e || null); });
        }));
        try {
            res.writeHead(200, H.headers({ 'content-type': 'application/x-tar', 'content-disposition': 'attachment; filename="catkeep-' + new Date(now).toISOString().slice(0, 10) + '.tar"' }));
            const r = await Out.write({ root, cfg, version: ctx.version, keys: may.keys, out, now });
            res.end();
            log.info('keep', { kind: 'export', result: 'ok', n: r.files, bytes: r.bytes, ms: Date.now() - t0, why: r.unread ? 'unread' : r.unknown ? 'unknown' : r.missing ? 'pages' : null });
        } catch (e) {
            // cut off: the browser says that the download failed, no server takes a half, and the page says why
            if (e.file || e.code === 'too_many') broke = { at: cfg.now(), text: e.file ? unreadable(e, when) : TOO_MANY };
            log.warn('keep', { kind: 'export', result: 'error', why: String(e.code || 'error'), ms: Date.now() - t0, name: e.file });
            res.destroy();
        } finally { busy = null; }
        return undefined;
    }

    /* ---------------- in ---------------- */

    async function upload(req, res, o) {
        const shut = (status, error, text, more) => no(res, status, error, text, more, H.closeAfter(req, res));       // (whatever is still coming is not read)
        if (!o.beforeFile(null)) return shut(403, 'csrf', 'Страница устарела. Обновите её и попробуйте ещё раз.');
        if (String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase() !== 'application/x-tar') return shut(415, 'bad_content_type', WHY.format());
        if (busy) return shut(409, 'busy', BUSY[busy]);
        busy = 'in';
        const t0 = Date.now(), done = ctx.patient(), url = new URL(req.url, 'http://receiver'), len = /^\d{1,15}$/.test(String(req.headers['content-length'])) ? Number(req.headers['content-length']) : null;
        try {
            const full = async () => { const x = await Map1.own(root); return x.list.length ? x.list : null; };
            const why = await full();
            if (why) return shut(409, 'not_empty', 'Архив загружается только на пустой сервер. Здесь уже есть: ' + why.join(', ') + '.', { why });
            let got = null;
            try { got = await In.take({ root, chunks: req, bytes: len, room: await room(), keys: url.searchParams.get('keys') === '1', idleMs: cfg.keepIdleMs, now: cfg.now }); } catch (e) {
                const bad = e.code === 'archive' ? String(e.why) : null, disk = e.code === 'disk' || e.code === 'ENOSPC';
                log.warn('keep', { kind: 'import', result: 'refused', why: bad || String(e.code || 'error'), ms: Date.now() - t0 });
                if (bad) return shut(422, 'archive', refusal(e), Object.assign({ why: bad }, e.file ? { file: nameOf(e.file) } : {}));
                return disk ? shut(507, 'no_room', 'На сервере не хватает места для этого архива. Ничего не изменилось. ' + HELP.room) : shut(500, 'internal', 'Не получилось записать архив на сервере. Ничего не изменилось.');
            }
            if (o.ended && await o.ended()) { await In.drop(root); return o.gone(); }
            // (a car may have been paired, a trip may have come while it arrived)
            const late = await full();
            const came = (list) => shut(409, 'not_empty', 'Пока архив загружался, на сервере появилось: ' + list.join(', ') + '. Архив не загружен, а то, что появилось, осталось.', { why: list });
            if (late) { await In.drop(root); return came(late); }
            await Job.put(root, { kind: 'import', look: true });
            const r = await ctx.redo(res);
            if (r && r.failed === 'not_empty') return came(r.why);
            if (!r || r.failed) return shut(422, 'archive', 'Сервер не смог запуститься с этим архивом. Всё возвращено как было.', { why: 'content' });
            // (what is here now: a trip whose list was damaged is made again from its recording at the start)
            const here = (await Map1.own(root)).n;
            return json(res, 200, { ok: true, files: got.files, bytes: got.bytes, n: Object.assign({}, got.n, { trips: here.trips, papers: here.papers }), unread: got.unread, keys: got.keys, settings: got.settings, here: { tz: cfg.tz, currency: cfg.currency } });
        } finally { busy = null; done(); }
    }

    /* ---------------- away ---------------- */

    async function remove(req, res, b) {
        const what = obj(b) ? b.what : null, car = obj(b) ? b.car : null, trip = obj(b) ? b.trip : null;
        if (['all', 'car', 'trip'].indexOf(what) < 0 || (what !== 'all' && !(typeof car === 'string' && F.CAR_RE.test(car))) || (what === 'trip' && !(typeof trip === 'string' && F.TRIP_RE.test(trip)))) return no(res, 400, 'bad_request', 'Непонятно, что удалить.');
        if (typeof b.word !== 'string' || b.word.trim().toUpperCase() !== WORD) return no(res, 422, 'bad_word', 'Наберите слово ' + WORD + '.');
        if (!(await confirmed(req, res, b))) return undefined;
        if (what === 'trip' && !store.index.has(car + '/' + trip)) return no(res, 404, 'no_trip', 'Такой поездки здесь уже нет.');
        if (what === 'car' && !(await Map1.own(root)).cars.concat(Object.keys(keys.data.cars)).includes(car)) return no(res, 404, 'no_car', 'Такой машины здесь уже нет.');
        if (busy) return no(res, 409, 'busy', BUSY[busy]);
        busy = 'wipe';
        try {
            // (what Claude said of this car lies at the bridge under a key that only the living server can count)
            const rep = ctx.mods.find((m) => m.name === 'reports'), asked = what === 'car' && rep && rep.data && rep.data.askedOf ? await rep.data.askedOf(car).catch(() => []) : [];
            await Job.put(root, { kind: 'wipe', what, asked, car: what === 'all' ? null : car, trip: what === 'trip' ? trip : null });
            const r = await ctx.redo(res);
            return json(res, 200, { ok: true, what, files: r ? r.gone : 0, bytes: r ? r.bytes : 0, left: r ? r.left : [] });
        } finally { busy = null; }
    }

    /** One copy of a broken file goes. No other file has such a name, and its place is made of plain folders. */
    async function dropCopy(req, res, b) {
        const rel = obj(b) ? b.path : null;
        if (!Map1.copyAt(rel)) return no(res, 400, 'bad_request', 'Непонятно, что удалить.');
        if (busy) return no(res, 409, 'busy', BUSY[busy]);
        const parts = rel.split('/');
        for (let i = 1; i < parts.length; i++) if (!(await IO.realDir(path.join(root, ...parts.slice(0, i))))) return no(res, 404, 'no_copy', 'Такой копии здесь уже нет.');
        const file = path.join(root, rel), there = () => fsp.lstat(file).then(() => true, () => false);
        if (!(await there())) return no(res, 404, 'no_copy', 'Такой копии здесь уже нет.');
        await fsp.unlink(file).catch(() => {});
        if (await there()) { log.warn('keep', { kind: 'copy', result: 'left' }); return no(res, 500, 'left', 'Сервер не смог удалить эту копию. ' + HELP.rights); }
        log.info('keep', { kind: 'copy', result: 'deleted' });
        return json(res, 200, { ok: true });
    }

    const page = async (req, res) => {
        const n = await Map1.waiting(root), wait = n ? '<p>Ещё не прочитано и в архив не попадёт: ' + n + ' ' + plural(n, 'документ или сообщение', 'документа или сообщения', 'документов или сообщений') + ' из приложения и Telegram.</p>' : '';
        return H.sendHtml(res, 200, ctx.ui.page('Данные', '<h1>Данные</h1><p>Скачать всё одним архивом, загрузить архив и удалить данные можно на новой странице сайта: <a href="/data?old=0">открыть</a>.</p>' + wait));
    };
    return {
        name: 'keep',
        close: async () => { closed = true; await Promise.resolve(looking).catch(() => {}); },
        page: (p) => (p === '/ui/api/keep' ? state : p === '/data/export' ? download : p === '/data' ? page : null),
        uploads: { prefix: '/data/', names: ['import'], max: 0, run: (req, res, name, o) => upload(req, res, o) },
        posts: { '/ui/api/keep/copy': dropCopy, '/ui/api/keep/delete': remove, '/ui/api/keep/export': ask }         // (no nav: the old pages' header stays as it is)
    };
}

module.exports = { make, WORD, WHY, REFUSED };
