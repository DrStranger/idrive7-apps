'use strict';
/**
 * app_web.js - the owner's phone app (Receiver 0.39.0, server/APP.md): its keys, its pairing, the data it reads, and from 0.40.0 the
 * papers it sends, from 0.42.0 what is changed of them there.
 *
 * RECV_DATA/phones.json (atomic writes, one at a time): { "v": 1, "phones": [{ id, sha, name, app, added, used }] }
 *   sha: the sha256 of the phone's key, hex. The phone makes the key itself (32 random bytes, base64url) and keeps it in its
 *   keychain; the server sees it only as Bearer, never stores it. id: 16 hex, what «Отключить» names.
 *
 * Pairing: logged in, the owner presses «Подключить телефон» on /cars: a code of 8 characters for 10 minutes, in memory, for
 * one phone. He opens the link of the page on that phone, or types the code. POST /api/app/v1/pair {code, key_sha256, name, app}
 * answers 201 and the code is used up. A phone's key opens nothing but /api/app/v1/*, a car's key nothing of it.
 *
 * Wrong keys and wrong codes count by the address, each apart from the car's and the login's (auth.js Limiter).
 *
 * GET (Bearer), JSON: the site's own shapes (server/web/src/lib/types.ts), so there is one truth for both:
 *   /api/app/v1/state?car=   the car at a glance: fuel, range, odometer, tyres, oil, the last trip
 *   /api/app/v1/trips?p=     /api/app/v1/trip?car=&trip=[&more=1]     /api/app/v1/thumbs?car=&trips=
 *   /api/app/v1/faults?car=  what BMW's saved faults are (faults.js)
 *   /api/app/v1/car?car=     /api/app/v1/records     /api/app/v1/papers     /api/app/v1/paper?f=<file>  (a photo or a PDF)
 * POST /api/app/v1/unpair   the phone gives its key back
 *
 * A paper from the phone (APP.md «Sending a paper»; the files and the bounds are report_uploads.js's):
 *   POST /api/app/v1/upload/page?id=<32 hex>&i=<1..10>   one page as the raw body: image/jpeg up to 4 MiB, or one application/pdf up to
 *                                                        15 MiB. Streamed to the disk, never held in memory; one in flight a phone, two in all
 *   POST /api/app/v1/upload/send                         JSON { id, pages, note }: from its 201 on the paper is the server's
 *                                                        (of: the id of a paper that is there: the pages are added to it)
 *   and /api/app/v1/papers also says whether a paper would be taken now (send) and which are not read yet (waiting).
 * A paper looked over on the phone (APP.md «Looking a paper over»; report_papers.js edit, confirm, remove; report_uploads.js say):
 *   POST /api/app/v1/paper/ok { ids }     /paper/set { id, rev, set }     /paper/say { id, say, text }     /paper/delete { id }
 * Something said, and how he is talked to (VOICE.md; me.js, report_uploads.js said):
 *   POST /api/app/v1/say { id, text, at, tz }            his words: for the bridge, and nowhere else
 *   GET  /api/app/v1/me     POST /api/app/v1/me { tone | adapt | forget }     -> { tone, adapt, may, lines: [{ id, text }] }
 * So a phone's key reads, it adds papers, and it corrects and deletes them: with them fuel prices and the service history, and Claude money
 * within those bounds. It reaches nothing else of the site or of a car, and chooses no file name.
 *
 * The table of the car's state (APP.md «Техсостояние», HEALTH.md; report_health.js):
 *   GET /api/app/v1/health?car=     POST /api/app/v1/health/mark?car= { id, rev, do, ... }   what he marks himself
 *   POST /api/app/v1/car/card?car=  { id, rev, set: { <member>: value | null }, skip }   what he says of the car itself (car_card.js)
 *
 * For the site: GET /ui/api/phones, POST /phones/open, /phones/close, /phones/revoke (id).
 * Never logged: the code, a key, a phone's name (it may be a person's), a paper's id, its note, a file's name or type, what was said or its length.
 */
const crypto = require('crypto');
const fsp = require('fs').promises;
const path = require('path');
const A = require('./auth');
const Files = require('./files');
const H = require('./http');
const Ingest = require('./ingest');
const Me = require('./me');
const Paper = require('./paper');
const { HELP } = require('./help');
const Ups = require('./report_uploads');
const { addrBucket, timeOf } = require('./keys');

const CODE_MS = 10 * 60000;
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';           // none that look alike
const CODE_LEN = 8;
const PHONES_MAX = 20;
const USE_SAVE_MS = 5 * 60000;
const RETRY_MS = 30000;
const BODY_MAX = 4096;
const SHA_RE = /^[0-9a-f]{64}$/, ID_RE = /^[0-9a-f]{16}$/, APP_RE = /^[0-9.]{1,16}$/;
const UP_RE = /^[0-9a-f]{32}$/, UP_I_RE = /^([1-9]|10)$/;      // a paper's id, made by the phone; its page
const UP_TYPES = { 'image/jpeg': 'jpg', 'application/pdf': 'pdf' };
const PAPER_RE = /^\d{1,15}-\d{1,2}$/;                           // a paper's id
const IDS_MAX = 100, SAY_MAX = 500;
const OK_BODY = 16 * 1024;                                       // 100 ids with their `rev`
const SAY_BODY = 16 * 1024;                                      // 1000 characters, every one written as \uXXXX
const SET_BODY = 256 * 1024;                                    // 60 lines of two names each, every letter written as \uXXXX
const CHANGES = 60, CHANGES_MS = 60000;                         // of papers by hand, a phone (cfg.appChanges: a test's)
const TAKEN = 30, TAKEN_TELL = 10, DAY_MS = 86400000;            // papers deleted (and, counted apart, marks taken back) by a phone in 24 hours; from the 10th on Telegram says so once
const MARKS = ['done', 'checked', 'interval', 'hide', 'mute', 'undo'];     // of the table of the car's state (health.js), for the log
const FLY_PHONE = 1, FLY_ALL = 2;                               // pages in flight: a phone sends them one by one
const UP_IDLE_MS = 60000;                                       // a page whose body stops coming: its socket goes after a minute of silence (cfg.upIdleMs: a test's)
const UP_WHOLE_MS = 900000;                                     // ... and a slow one that keeps coming has a quarter of an hour, more than the phone gives it (13 minutes): 15 MiB at 18 KB/s (cfg.upWholeMs: a test's)
const REFUSED_LOG_MS = 60000;
/** The site's words without the names of the server's settings: who holds the phone may run no server. */
const plain = (s) => s && s.replace(/\. Как исправить: README[^.]*\.?$/, '').replace(/(ключ Claude не подошёл)$/, '$1 на сервере');
/** Why a paper would not be taken now, for the app, to stand after a colon (APP.md; reading_off: the words of `state`). */
const SEND_WHY = {
    reading_off: 'чтение документов на сервере не настроено',
    month_limit: Paper.WAIT_RU.limit,
    day_limit: 'на сегодня достаточно: сервер берёт 30 документов в сутки',
    too_many_waiting: 'на сервере уже много документов ждут чтения',
    storage_full: 'на сервере мало места',
    not_ready: 'сервер не может записать файлы'
};
const MSG = {
    open: 'Код готов. Он на один телефон и живёт 10 минут.',
    closed: 'Код отменён.',
    revoked: 'Телефон отключён: его ключ больше не действует.',
    gone: 'Этого телефона уже нет в списке.',
    full: 'Телефонов уже ' + PHONES_MAX + ': отключите лишний.',
    unread: 'Сервер не может прочитать свой список телефонов. Он не удалён, телефоны ждут, остальное работает. ' + HELP.rights
};
const isNum = (v) => typeof v === 'number' && isFinite(v);
const sha256hex = (s) => crypto.createHash('sha256').update(s).digest('hex');
/** A phone's name as it is shown: one line, 40 characters. */
const nameOf = (s) => (typeof s === 'string' ? s.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]+/g, ' ').trim() : '').slice(0, 40).toWellFormed().trim() || 'iPhone';
/** As he types it: small letters, spaces, a dash. */
const codeOf = (s) => (typeof s === 'string' && s.length <= 32 ? s.toUpperCase().replace(/[^0-9A-Z]/g, '') : '');

async function make(ctx) {
    const { cfg, store, limiter, log } = ctx, file = path.join(store.root, 'phones.json');
    const mod = (name) => ctx.mods.find((m) => m.name === name) || null;
    let phones = [], bySha = new Map(), saving = Promise.resolve(), savedAt = 0;
    let dirty = false, retry = null;                        // the list is not on the disk as it is here; the timer that tries again
    let unread = false;                                     // the file is there and cannot be read: no phone comes in, nothing is written
    let open = null, turn = 0;                              // { code, exp }: the one waiting code; turn: how often he opened or closed one
    const flying = new Map(), refusedAt = new Map();        // phone id -> its pages in flight; a refusal's word -> when it was logged last
    let flight = 0;                                         // pages in flight in all
    const sending = new Set();                              // the phones with a «send» or a «say» in the reports' queue
    const taken = new Map();                                // kind + phone id -> what it deleted or took back within a day: { at, did } (takes)
    const seenCar = new Map();                              // phone id -> the car of the table that it got last without naming one
    const changes = new Map();                              // phone id -> the times of its last changes of papers

    /** The uploads hear of every change: what a phone that is out left behind goes. */
    const index = () => {
        bySha = new Map(phones.map((p) => [p.sha, p]));
        const r = mod('reports');
        if (r && r.data && r.data.up) r.data.up.phones(unread ? null : phones.map((p) => p.id));
    };
    /** The list as it is when its turn comes. A write that fails is tried again until one succeeds: a key taken away must not come back after a restart. */
    function save() {
        dirty = true;
        savedAt = cfg.now();
        const next = saving.then(() => { dirty = false; return store.writeAtomic(file, JSON.stringify({ v: 1, phones })); });
        saving = next.catch((e) => {
            dirty = true;
            log.error('phones_save', { reason: e.code || 'error' });
            if (retry) return;
            retry = setTimeout(() => { retry = null; if (dirty) save().catch(() => {}); }, cfg.phonesRetryMs || RETRY_MS);
            retry.unref();
        });
        return next;
    }

    async function load() {
        let raw;
        try { raw = await Files.read(file, 'utf8').catch((e) => { if (e.code === 'not_file') return ''; throw e; }); } catch (e) {
            if (e.code === 'ENOENT') return;
            unread = true;                                  // the car's uploads go on; the file is never written over with an empty list
            log.error('phones_unread', { reason: e.code || 'error' });
            return;
        }
        let d = null;
        try { d = JSON.parse(raw); } catch (e) { d = null; }
        if (!d || d.v !== 1 || !Array.isArray(d.phones)) {
            const aside = file + '.broken-' + cfg.now();
            try { await fsp.rename(file, aside); } catch (e) { unread = true; }
            log.error('phones_broken', { name: unread ? null : path.basename(aside) });
            return;
        }
        const time = timeOf(cfg.now());
        phones = d.phones.filter((p) => p && ID_RE.test(p.id) && SHA_RE.test(p.sha)).slice(0, PHONES_MAX).map((p) => ({
            id: p.id, sha: p.sha, name: nameOf(p.name), app: APP_RE.test(p.app) ? p.app : null, added: time(p.added) || 0, used: time(p.used)
        }));
    }
    await load();
    index();

    const codeLeft = () => (open && open.exp > cfg.now() ? open.exp - cfg.now() : 0);
    const early = (req, res, status, code, retry, after) => ctx.api.early(req, res, status, code, retry, after);

    /** The phone of a request, or null after the answer. */
    async function who(req, res, ip) {
        // a phone that is in is never held up by the wrong keys of others behind its address (a carrier's NAT, the car's hotspot); what is no key waits
        const key = A.bearer(req), p = key && !unread ? bySha.get(sha256hex(key)) : null, blocked = p ? 0 : limiter.blocked('app', ip);
        if (blocked) { await early(req, res, 429, 'too_many_failures', 'backoff', blocked); return null; }
        if (key === null) { await early(req, res, 401, 'no_token', 'never', 0); return null; }
        if (unread) { await early(req, res, 503, 'phones_unread', 'backoff', 300); return null; }
        if (!p) {                                           // ('': an Authorization that is no key at all)
            if (limiter.fail('app', ip, key || String(req.headers.authorization))) log.warn('blocked', { ip, kind: 'app' });
            log.warn('auth_failed', { ip, kind: 'app' });
            await early(req, res, 401, 'bad_token', 'never', 0);
            return null;
        }
        p.used = cfg.now();
        dirty = true;
        if (cfg.now() - savedAt >= USE_SAVE_MS) save().catch(() => {});
        return p;
    }

    /**
     * Asked once more when a body is in: a body may take minutes, and he may have pressed «Отключить» meanwhile. True: the phone is still in; else it is
     * answered as any key that is not.
     */
    const still = (p) => bySha.get(p.sha) === p;
    function stays(res, p) {
        if (still(p)) return true;
        H.apiError(res, 401, 'bad_token', 'never', 0);
        return false;
    }

    async function pair(req, res, ip) {
        const from = addrBucket(ip);                        // an IPv6 host has a whole /64
        let blocked = limiter.blocked('app-code', from);
        if (blocked) return early(req, res, 429, 'too_many_failures', 'backoff', blocked);
        if (unread) return early(req, res, 503, 'phones_unread', 'backoff', 300);
        if (Ingest.mediaType(req) !== 'application/json') return early(req, res, 415, 'bad_content_type', 'never', 0);
        const b = await H.readBody(req, BODY_MAX, null);
        if (!b.buf) { if (b.over) H.apiError(res, 413, 'too_large', 'never', 0, null, H.closeAfter(req, res)); return undefined; }
        blocked = limiter.blocked('app-code', from);        // many at once from one place, their bodies held back
        if (blocked) return H.apiError(res, 429, 'too_many_failures', 'backoff', blocked);
        let j = null;
        try { j = JSON.parse(b.buf.toString('utf8')); } catch (e) { j = null; }
        const code = codeOf(j && j.code);
        if (!j || typeof j !== 'object' || code.length !== CODE_LEN || typeof j.key_sha256 !== 'string' || !SHA_RE.test(j.key_sha256)) return H.apiError(res, 400, 'bad_pair', 'never', 0);
        // (everything from the check of the code to its end happens at once: one code never takes two phones)
        const want = codeLeft() ? open.code : null;
        if (want === null || !crypto.timingSafeEqual(Buffer.from(sha256hex(want)), Buffer.from(sha256hex(code)))) {
            if (limiter.fail('app-code', from, code)) log.warn('blocked', { ip, kind: 'app-code' });
            log.warn('phone_pair', { ip, result: want === null ? 'closed' : 'wrong' });
            return H.apiError(res, 403, 'bad_code', 'never', 0);
        }
        if (bySha.has(j.key_sha256)) return H.apiError(res, 409, 'known_key', 'never', 0);
        if (phones.length >= PHONES_MAX) return H.apiError(res, 409, 'too_many_phones', 'never', 0);
        const waiting = open, was = turn, p = { id: crypto.randomBytes(8).toString('hex'), sha: j.key_sha256, name: nameOf(j.name), app: APP_RE.test(j.app) ? j.app : null, added: cfg.now(), used: cfg.now() };
        open = null;
        phones.push(p);
        index();
        try { await save(); } catch (e) {
            // not on the disk: not paired, and the code may be tried again
            phones = phones.filter((x) => x !== p);
            index();
            if (turn === was) open = waiting;               // unless he closed it or opened another meanwhile
            return H.apiError(res, 500, 'internal', 'backoff', 30);
        }
        log.info('phone_pair', { ip, result: 'ok', n: phones.length });
        if (ctx.notify) ctx.notify({ kind: 'phone', device: p.name, at: cfg.now() });
        return H.sendJson(res, 201, { ok: true, id: p.id, name: p.name, version: ctx.version || null });
    }

    /** Is the server there, does this key work, and what does it have (features: names with a version, from 0.49.0 on). */
    async function ping(req, res, ip) {
        if (!(await who(req, res, ip))) return undefined;
        return H.sendJson(res, 200, { ok: true, time: cfg.now(), version: ctx.version || null, features: ctx.features ? ctx.features('phone') : [] });
    }
    const features = (mod('ui') ? ['trips.1'] : []).concat(mod('reports') && mod('reports').data ? ['car.1', 'records.1', 'health.1', 'faults.1', 'papers.1', 'upload.1', 'say.1', 'me.1'] : []);

    async function unpair(req, res, ip) {
        const p = await who(req, res, ip);
        if (!p) return undefined;
        if ((await H.drain(req, BODY_MAX)) === 'aborted') return undefined;
        await remove(p.id);
        return H.sendJson(res, 200, { ok: true });
    }

    /** Off the list at once, then on the disk; a write that fails says so and is tried again (save). */
    async function remove(id) {
        const n = phones.length;
        phones = phones.filter((p) => p.id !== id);
        if (phones.length === n) return false;
        index();
        await save();
        log.info('phone_revoke', { result: 'ok', n: phones.length });
        return true;
    }

    /** Everybody out, and the code that waits (logins.js). A list that cannot be read is not written over: nobody comes in by it, and it is tried again. */
    async function closeAll() {
        if (unread) throw Object.assign(new Error('unread'), { code: 'phones_unread' });
        const n = phones.length;
        open = null;
        turn++;
        phones = [];
        index();
        if (n) log.info('phone_revoke', { result: 'all', n });
        await saved();
    }
    /** The list as it is here is on the disk; rejects when it is not. */
    async function saved() {
        if (unread) throw Object.assign(new Error('unread'), { code: 'phones_unread' });
        await save();
    }

    /** A GET of the app: the phone first, then the site's own function. */
    const get = (run) => ({
        GET: async (req, res, ip) => {
            const p = await who(req, res, ip);
            return p ? run(req, res, new URL(req.url, 'http://receiver'), p) : undefined;
        }
    });
    const ui = (fn) => get((req, res, url) => mod('ui').data[fn](req, res, url));
    /** The reports' data, or 404 where there is no such module. */
    const reports = (run) => get(async (req, res, url, p) => {
        const r = mod('reports');
        if (!r || !r.data) return H.apiError(res, 404, 'no_reports', 'later', 3600);
        const out = await run(r.data, url, req, res, p);
        return out === undefined ? undefined : H.sendJson(res, 200, out);
    });

    /** One answer for the first screen and the widget: numbers and ready words, nothing of where the car is. */
    async function state(d, url) {
        const c = await d.car(url.searchParams.get('car'), null), odo = c.car === null ? null : await d.odo(c.car), f = c.fuel, t = c.tyres, w = {};
        Object.keys(t.wheels || {}).forEach((k) => { const x = t.wheels[k]; w[k] = { bar: x.now, raw: x.raw, level: x.level }; });
        const last = store.list().find((x) => x.car === c.car && x.timeKnown && !x.copy) || null;
        return {
            v: 1, now: cfg.now(), tz: cfg.tz, version: ctx.version || null, car: c.car, cars: c.cars, counting: c.counting,
            fuel: { level_l: f.level_l, range_km: f.range_km, at: f.at, l100: f.current ? f.current.l100 : null, tank_km: f.current ? f.current.km : null },
            odo, tyres: { enough: t.enough, seen: t.seen, verdict: t.verdict, wheels: w },
            oil: c.service && c.service.oil ? { ago: c.service.oil.ago, next: c.service.oil.next, left: c.service.oil.left, leftDays: c.service.oil.leftDays } : null,
            last: last && { car: last.car, trip: last.trip, start: last.start, duration_ms: last.duration_ms, km: Math.round(last.dist_m / 100) / 10 },
            // the car as BMW last told it (report_bmw.js), with BMW's own time, not the trip's: the values alone, no code, no button
            bmw: c.bmw ? c.bmw.car : null
        };
    }

    /**
     * «Документы» with the photos' addresses of the app, and what only the app has: send: would a new paper be taken now (say: something said); waiting: those
     * handed over that are no paper yet (asked after the papers, with their ids: one is never both a row and a paper).
     */
    async function papers(d, phone) {
        const p = await d.appPapers();
        p.state = Object.assign({}, p.state, { why: plain(p.state.why) });
        const no = await d.up.state(phone);
        const why = !no ? null : no.error === 'reading_off' ? p.state.why || SEND_WHY.reading_off : SEND_WHY[no.error] || null;
        return Object.assign({}, p, { papers: p.papers.map(shape), send: { on: !no, why, max: Ups.MAX, say: !(await d.up.sayState(phone)) }, waiting: await d.up.rows(p.papers) });
    }
    /** A paper as the app gets it: its photos under the app's own address, without what is only for us. */
    function shape(x) {
        const y = Object.assign({}, x, { pages: x.pages.map((g) => ({ href: '/api/app/v1/paper?f=' + encodeURIComponent(g.href.split('/').pop()), pdf: g.pdf })) });
        delete y.at;
        delete y.last;
        return y;
    }

    /* ---------------- a paper from the phone ---------------- */

    /** One line an upload: counts and words only. A refusal's word at most once a minute: a phone that asks again and again fills no log. */
    function said(ip, kind, out, n, bytes) {
        const f = Object.assign({ ip, kind }, n ? { n } : {}, bytes ? { bytes } : {});
        if (out.status < 300) return log.info('app_upload', Object.assign(f, { result: out.known ? 'known' : 'ok' }));
        if (out.error === 'internal') return log.error('app_upload', Object.assign(f, { result: 'error', reason: out.reason || 'error' }));
        if (cfg.now() - (refusedAt.has(out.error) ? refusedAt.get(out.error) : -Infinity) < REFUSED_LOG_MS) return undefined;
        refusedAt.set(out.error, cfg.now());
        return log.warn('app_upload', Object.assign(f, { result: 'refused', reason: out.error }));
    }
    /** The uploads of the reports module, or null after the answer. */
    async function ups(req, res) {
        const r = mod('reports');
        if (r && r.data && r.data.up) return r.data.up;
        await early(req, res, 404, 'no_reports', 'later', 3600);
        return null;
    }

    /** POST upload/page?id=&i=: one page of a paper. A phone has one in flight, all of them two: the slot is given back whatever happens. */
    async function upPage(req, res, ip) {
        const p = await who(req, res, ip);
        if (!p) return undefined;
        const up = await ups(req, res);
        if (!up) return undefined;
        if (flight >= FLY_ALL || (flying.get(p.id) || 0) >= FLY_PHONE) {
            said(ip, 'page', { status: 429, error: 'busy' }, null, null);
            return early(req, res, 429, 'busy', 'backoff', 5);
        }
        flight++;
        flying.set(p.id, (flying.get(p.id) || 0) + 1);
        // the phone's path may die without a word (Wi-Fi to cellular): its slot must not stay taken for the request's whole two minutes, past the
        // app's next tries, or for ever where no proxy closes the other side. Nobody listens for 'timeout', so Node drops the socket and the body's read ends
        req.setTimeout(typeof cfg.upIdleMs === 'number' && cfg.upIdleMs > 0 ? cfg.upIdleMs : UP_IDLE_MS);
        req.once('end', () => { try { req.setTimeout(0); } catch (e) { /* gone */ } });
        // (the server's own two minutes would cut a slow phone with a bare 400: it waits a little longer than we do, so that our answer goes out)
        const whole = typeof cfg.upWholeMs === 'number' && cfg.upWholeMs > 0 ? cfg.upWholeMs : UP_WHOLE_MS, done = ctx.patient(whole + 2 * UP_IDLE_MS);
        try { return await pageIn(req, res, ip, up, p, Date.now() + whole); } finally {
            done();
            flight--;
            if (flying.get(p.id) > 1) flying.set(p.id, flying.get(p.id) - 1); else flying.delete(p.id);
        }
    }

    async function pageIn(req, res, ip, up, p, until) {
        const q = new URL(req.url, 'http://receiver').searchParams, id = String(q.get('id') || ''), i = UP_I_RE.test(String(q.get('i'))) ? Number(q.get('i')) : 0;
        const type = Ingest.mediaType(req), ext = Object.prototype.hasOwnProperty.call(UP_TYPES, type) ? UP_TYPES[type] : null;
        const cl = Ingest.contentLength(req), cap = ext === 'pdf' ? Ups.MAX.pdf : Ups.MAX.jpeg;
        /** The answer once the body is read away (within the type's cap), so that the phone sees the word and not a reset connection. */
        const answer = async (out, unread) => {
            const big = unread && cl !== null && cl > cap, d = unread && !big ? await H.drain(req, cap) : 'ok';
            if (d === 'aborted') return undefined;
            said(ip, 'page', out, i || null, cl);
            const close = big || d === 'over' ? H.closeAfter(req, res) : null;
            if (out.status < 300) return H.sendJson(res, out.status, out.known ? { ok: true, known: true } : { ok: true }, close);
            return H.apiError(res, out.status, out.error, out.retry, out.after, null, close);
        };
        const no = (status, error) => answer({ status, error, retry: 'never', after: 0 }, true);
        if (!UP_RE.test(id) || !i || (ext === 'pdf' && i > 1) || cl === 0) return no(400, 'bad_upload');
        if (cl === null) return no(411, 'length_required');
        if (!ext) return no(415, 'bad_content_type');
        if (cl > cap) return no(413, 'too_large');
        const out = await up.page(id, i, ext, cl, (file) => H.saveBody(req, file, cap, until), () => still(p), p.id);
        if (out.cut) { try { res.destroy(); } catch (e) { /* gone */ } return undefined; }        // cut off on the way: nothing kept, nobody to answer
        if (out.late) {
            said(ip, 'page', out, i, cl);
            return H.apiError(res, out.status, out.error, out.retry, out.after, null, H.closeAfter(req, res));       // (what is still coming is not read)
        }
        return answer(out, !!out.unread);
    }

    /** POST upload/send {id, pages, note}: the paper is whole. From the 201 on it is the server's; the same id again is answered «known». */
    async function upSend(req, res, ip) {
        const p = await who(req, res, ip);
        if (!p) return undefined;
        const up = await ups(req, res);
        if (!up) return undefined;
        if (Ingest.mediaType(req) !== 'application/json') return early(req, res, 415, 'bad_content_type', 'never', 0);
        const b = await H.readBody(req, BODY_MAX, null);
        if (!b.buf) { if (b.over) H.apiError(res, 413, 'too_large', 'never', 0, null, H.closeAfter(req, res)); return undefined; }
        if (!stays(res, p)) return undefined;
        let j = null;
        try { j = JSON.parse(b.buf.toString('utf8')); } catch (e) { j = null; }
        const n = j && Number.isInteger(j.pages) && j.pages >= 1 && j.pages <= Ups.MAX.pages ? j.pages : 0;
        let out = null;
        if (!j || typeof j !== 'object' || typeof j.id !== 'string' || !UP_RE.test(j.id)) out = { status: 400, error: 'bad_upload', retry: 'never', after: 0 };
        else if (await up.known(j.id)) out = { status: 200, known: true };          // before anything else: what a repeated «send» gets, whatever came after it
        else if (!n || !(j.note === undefined || j.note === null || typeof j.note === 'string') || !(j.of === undefined || j.of === null || (typeof j.of === 'string' && PAPER_RE.test(j.of)))) out = { status: 400, error: 'bad_upload', retry: 'never', after: 0 };
        // one in flight a phone, two in all, as for a page (a phone sends them one by one): each takes a turn in the reports' one queue, which the
        // trips' messages and the hand-overs share, and nothing there refuses it sooner. No await between this look and the count
        else if (sending.size >= FLY_ALL || sending.has(p.id)) out = { status: 429, error: 'busy', retry: 'backoff', after: 5 };
        else {
            sending.add(p.id);
            try { out = await up.send(j.id, n, Paper.line(j.note, Ups.MAX.note), j.of || null, p.id); } finally { sending.delete(p.id); }
        }
        said(ip, 'send', out, n || null, null);
        if (out.status < 300) return H.sendJson(res, out.status, Object.assign({ ok: true, id: j.id }, out.known ? { known: true } : {}));
        return H.apiError(res, out.status, out.error, out.retry, out.after, out.missing ? { missing: out.missing } : null);
    }

    /**
     * POST say {id, text, at, tz}: something said (VOICE.md). From the 201 on it is the server's; the same id again is answered «known», before anything else. His
     * words are in this body and then in the hand-over alone: no log, no error and no answer has them, nor how many there were.
     */
    async function sayIn(req, res, ip) {
        const p = await who(req, res, ip);
        if (!p) return undefined;
        const up = await ups(req, res);
        if (!up) return undefined;
        if (Ingest.mediaType(req) !== 'application/json') return early(req, res, 415, 'bad_content_type', 'never', 0);
        const b = await H.readBody(req, SAY_BODY, null);
        if (!b.buf) { if (b.over) H.apiError(res, 413, 'too_large', 'never', 0, null, H.closeAfter(req, res)); return undefined; }
        if (!stays(res, p)) return undefined;
        let j = null;
        try { j = JSON.parse(b.buf.toString('utf8')); } catch (e) { j = null; }       // (its message quotes the text)
        const id = j && typeof j === 'object' && typeof j.id === 'string' && UP_RE.test(j.id) ? j.id : null;
        let out = null;
        if (id === null) out = Ups.no('bad_say');
        else if (await up.known(id)) out = { status: 200, known: true };
        else {
            const s = Me.sayOf(j, cfg.now()).say;
            if (!s) out = Ups.no('bad_say');
            else if (sending.size >= FLY_ALL || sending.has(p.id)) out = { status: 429, error: 'busy', retry: 'backoff', after: 5 };
            else {
                sending.add(p.id);
                try { out = await up.said(s, p.id); } finally { sending.delete(p.id); }
            }
        }
        said(ip, 'say', out, null, null);
        if (out.status < 300) return H.sendJson(res, out.status, Object.assign({ ok: true, id }, out.known ? { known: true } : {}));
        return H.apiError(res, out.status, out.error, out.retry, out.after, null);
    }

    /* ---------------- a paper looked over on the phone ---------------- */

    /** One line a change: which kind, how many papers, or the refusal's word (at most once a minute a word). */
    function noted(ip, kind, out, n) {
        const f = Object.assign({ ip, kind }, n ? { n } : {});
        if (out.status < 300) return log.info('app_paper', Object.assign(f, { result: out.known ? 'known' : 'ok' }));
        const word = kind + ' ' + out.error;
        if (cfg.now() - (refusedAt.has(word) ? refusedAt.get(word) : -Infinity) < REFUSED_LOG_MS) return undefined;
        refusedAt.set(word, cfg.now());
        return log[out.status >= 500 ? 'error' : 'warn']('app_paper', Object.assign(f, { result: out.status >= 500 ? 'error' : 'refused', reason: out.error }));
    }
    /** Seconds until this phone may change one more paper, 0: now, and this one is counted. */
    function pace(id) {
        const now = cfg.now(), max = isNum(cfg.appChanges) ? cfg.appChanges : CHANGES, list = (changes.get(id) || []).filter((t) => now - t < CHANGES_MS && t <= now);
        if (list.length < max) list.push(now);
        else return Math.max(1, Math.ceil((list[0] + CHANGES_MS - now) / 1000));
        changes.set(id, list);
        return 0;
    }

    /**
     * What a phone took away for good within a day, a kind: a key in the wrong hands must not empty the history unseen. -> { wait: seconds until one more } or { end(did) }. The place is taken
     * before the work begins, so requests sent at once are counted too; end(false) gives it back: nothing went.
     */
    function takes(kind, p) {
        const now = cfg.now(), key = kind + p.id, list = (taken.get(key) || []).filter((x) => now - x.at < DAY_MS && x.at <= now), mine = { at: now, did: false };
        taken.set(key, list);
        if (list.length >= TAKEN) return { wait: Math.max(1, Math.ceil((list[0].at + DAY_MS - now) / 1000)) };
        list.push(mine);
        return {
            wait: 0,
            end(did) {
                const l = taken.get(key) || [];
                if (!did) { taken.set(key, l.filter((x) => x !== mine)); return; }
                mine.did = true;
                const n = l.filter((x) => x.did).length;
                if (n !== TAKEN_TELL) return;
                log.warn('phone_takes', { kind, n });
                if (ctx.notify) ctx.notify({ kind: 'taken', what: kind, n, max: TAKEN, device: p.name, at: cfg.now() });
            }
        };
    }
    /** run() with a place of the day; did(answer): something went. -> its answer, or null and the seconds in t.wait. */
    async function taking(t, run, did) {
        let out = null;
        try { out = await run(); } finally { t.end(!!out && did(out)); }
        return out;
    }
    const inHours = (s) => { const h = Math.max(1, Math.ceil(s / 3600)); return 'через ' + h + ' ' + (h % 10 === 1 && h % 100 !== 11 ? 'час' : h % 10 >= 2 && h % 10 <= 4 && !(h % 100 >= 12 && h % 100 <= 14) ? 'часа' : 'часов'); };

    /**
     * A POST of paper/*: the phone, its pace, the JSON; run(data, body, phone) -> { status, error, retry, after, known, n, more: members of the answer }.
     * check(body): it is a request of this kind at all.
     */
    const paperPost = (kind, cap, check, run) => async (req, res, ip) => {
        const p = await who(req, res, ip);
        if (!p) return undefined;
        const up = await ups(req, res);
        if (!up) return undefined;
        if (Ingest.mediaType(req) !== 'application/json') return early(req, res, 415, 'bad_content_type', 'never', 0);
        const b = await H.readBody(req, cap, null);
        if (!b.buf) { if (b.over) H.apiError(res, 413, 'too_large', 'never', 0, null, H.closeAfter(req, res)); return undefined; }
        if (!stays(res, p)) return undefined;
        let j = null;
        try { j = JSON.parse(b.buf.toString('utf8')); } catch (e) { j = null; }
        const wait = pace(p.id);
        const out = wait ? { status: 429, error: 'too_many_changes', retry: 'backoff', after: wait }
            : !j || typeof j !== 'object' || Array.isArray(j) || !check(j) ? { status: 400, error: 'bad_request', retry: 'never', after: 0 } : await run(mod('reports').data, j, p);
        noted(ip, kind, out, out.n);
        if (out.status < 300) return H.sendJson(res, out.status, Object.assign({ ok: true }, out.known ? { known: true } : {}, out.more));
        return H.apiError(res, out.status, out.error, out.retry, out.after, out.more);
    };
    const isPaper = (v) => typeof v === 'string' && PAPER_RE.test(v);

    /** revs (an app from before it sends none): the `rev` of each paper as he saw it; a paper that is another by now is passed over. */
    const isRevs = (v) => v === undefined || (!!v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length <= IDS_MAX && Object.values(v).every((x) => Number.isSafeInteger(x)));
    const paperOk = paperPost('ok', OK_BODY, (j) => Array.isArray(j.ids) && j.ids.length >= 1 && j.ids.length <= IDS_MAX && j.ids.every((x) => typeof x === 'string' && x.length <= 40) && isRevs(j.revs),
        async (d, j) => Object.assign({ n: j.ids.length }, await d.change.ok(j.ids, j.revs || {})));
    const paperSet = paperPost('set', SET_BODY, (j) => isPaper(j.id) && Number.isSafeInteger(j.rev) && !!j.set && typeof j.set === 'object' && !Array.isArray(j.set) && Object.keys(j.set).length > 0, async (d, j) => {
        const r = await d.change.set(j.id, j.rev, j.set);
        return Object.assign({}, r, { more: Object.assign({}, r.field === undefined ? {} : { field: r.field }, r.paper ? { paper: shape(r.paper) } : {}, r.status === 200 ? { health: r.health } : {}) });
    });
    /** id: a paper's, or that of an upload that is none (it failed, it waits). left: so many papers of the same photo are still there, and the photo with them. */
    const paperDelete = paperPost('delete', BODY_MAX, (j) => isPaper(j.id) || (typeof j.id === 'string' && UP_RE.test(j.id)), async (d, j, p) => {
        const t = takes('paper', p);
        if (t.wait) return { status: 429, error: 'too_many_changes', retry: 'backoff', after: t.wait, more: { text: 'За сутки с одного телефона можно удалить ' + TAKEN + ' документов. Следующий — ' + inHours(t.wait) + ' или на сайте' } };
        const r = await taking(t, () => d.change.remove(j.id), (x) => x.status === 200 && x.gone);
        return Object.assign({}, r, r.status === 200 ? { more: Object.assign({ health: r.health }, r.left ? { left: r.left } : {}) } : {});
    });
    /** His words about a paper: Claude reads it again. The bounds are those of a «send», and so is the turn: one in flight a phone, two in all. */
    const paperSay = paperPost('say', BODY_MAX * 2, (j) => isPaper(j.id) && typeof j.say === 'string' && UP_RE.test(j.say) && typeof j.text === 'string', async (d, j, p) => {
        if (await d.up.known(j.say)) return { status: 200, known: true };
        const said = Array.from(j.text.trim()).length <= SAY_MAX ? Paper.line(j.text, SAY_MAX) : null;
        if (said === null) return Ups.no('bad_value', { more: { field: 'text' } });
        if (sending.size >= FLY_ALL || sending.has(p.id)) return { status: 429, error: 'busy', retry: 'backoff', after: 5 };
        sending.add(p.id);
        try { return await d.up.say(j.say, said, j.id, p.id); } finally { sending.delete(p.id); }
    });

    /* ---------------- the table of the car's state ---------------- */

    /**
     * POST health/mark and car/card: one change of the table (health.js mark, car_card.js change: their answers are sent as they are). Of the log: what he did and how it went, never of which
     * row, what was said or typed. Its pace is the papers' (pace): both write files that the whole server waits for.
     */
    const tablePost = (fn) => async function (req, res, ip) {
        const p = await who(req, res, ip);
        if (!p) return undefined;
        const r = mod('reports');
        if (!r || !r.data) return early(req, res, 404, 'no_reports', 'later', 3600);
        if (Ingest.mediaType(req) !== 'application/json') return early(req, res, 415, 'bad_content_type', 'never', 0);
        const b = await H.readBody(req, BODY_MAX, null);
        if (!b.buf) { if (b.over) H.apiError(res, 413, 'too_large', 'never', 0, null, H.closeAfter(req, res)); return undefined; }
        if (!stays(res, p)) return undefined;
        let j = null;
        try { j = JSON.parse(b.buf.toString('utf8')); } catch (e) { j = null; }
        const what = fn === 'carCard' ? 'card' : j && typeof j === 'object' && MARKS.indexOf(j.do) >= 0 ? j.do : null, wait = pace(p.id), t = wait || what !== 'undo' ? null : takes('mark', p), car = new URL(req.url, 'http://receiver').searchParams.get('car');
        const run = () => r.data[fn](car, j, seenCar.get(p.id));
        const out = wait ? { status: 429, error: 'busy', retry: 'backoff', after: wait }
            // (bad_value: the one refusal whose words the app shows as they are; «busy» would have him try again in a minute)
            : t && t.wait ? { status: 429, error: 'bad_value', retry: 'backoff', after: t.wait, more: { field: 'do', text: 'За сутки с одного телефона можно отменить ' + TAKEN + ' отметок. Следующую — ' + inHours(t.wait) + ' или на сайте' } }
                : t ? await taking(t, run, (x) => x.status === 201) : await run();
        const error = out.error || (out.body && out.body.error) || null, f = Object.assign({ ip }, what ? { kind: what } : {});
        if (!error) log.info('app_health', Object.assign(f, { result: out.body.known ? 'known' : 'ok' }));
        else {
            const word = 'health ' + error;
            if (!(cfg.now() - (refusedAt.has(word) ? refusedAt.get(word) : -Infinity) < REFUSED_LOG_MS)) {
                refusedAt.set(word, cfg.now());
                log[out.status >= 500 ? 'error' : 'warn']('app_health', Object.assign(f, { result: out.status >= 500 ? 'error' : 'refused', reason: error }));
            }
        }
        return out.body ? H.sendJson(res, out.status, out.body) : H.apiError(res, out.status, out.error, out.retry, out.after, out.more || null);
    };

    /** How he is talked to and what is remembered of him (me.js). A change is answered with the whole of it anew. */
    const me = get(async (req, res) => {
        const r = mod('reports'), out = r && r.data && r.data.change ? await r.data.change.me() : null;
        if (!out) return H.apiError(res, 404, 'no_reports', 'later', 3600);
        return out.me ? H.sendJson(res, 200, out.me) : H.apiError(res, out.status, out.error, out.retry, out.after);
    });
    const meSet = paperPost('me', BODY_MAX, (j) => Object.keys(j).length > 0, async (d, j) => {
        const r = await d.change.me(j);
        return Object.assign({}, r, { more: r.me || (r.field ? { field: r.field } : null) });
    });

    /* ---------------- the site's side ---------------- */

    /** null without RECV_DOMAIN: the server does not know its address, he types it. */
    const link = (code) => (cfg.domain ? 'catclusters://pair?u=' + encodeURIComponent('https://' + cfg.domain) + '&c=' + code : null);
    const shown = (code) => code.slice(0, 4) + '-' + code.slice(4);
    function list(req, res, url) {
        const left = codeLeft(), m = url.searchParams.get('m');
        return H.sendJson(res, 200, {
            message: unread ? MSG.unread : Object.prototype.hasOwnProperty.call(MSG, m) && (m !== 'open' || left) ? MSG[m] : null,
            unread, left, code: left ? shown(open.code) : null, link: left ? link(open.code) : null,
            phones: phones.map((p) => ({ id: p.id, name: p.name, app: p.app, added: p.added, used: p.used })).sort((a, b) => b.added - a.added)
        });
    }

    async function action(req, res, name, form) {
        const back = (m) => H.redirect(res, '/cars?m=' + m);
        if (name === 'open') {
            if (unread) return back('unread');
            turn++;
            if (phones.length >= PHONES_MAX) return back('full');
            open = { code: Array.from({ length: CODE_LEN }, () => ALPHABET[crypto.randomInt(ALPHABET.length)]).join(''), exp: cfg.now() + CODE_MS };
            log.info('phone_code', { result: 'open' });
            return back('open');
        }
        if (name === 'close') { open = null; turn++; return back('closed'); }
        return back(await remove(String(form.get('id') || '')) ? 'revoked' : 'gone');
    }

    return {
        name: 'app',
        features: { phone: features },
        api: {
            '/api/app/v1/ping': { GET: ping },
            '/api/app/v1/pair': { POST: pair },
            '/api/app/v1/unpair': { POST: unpair },
            '/api/app/v1/state': reports((d, url) => state(d, url)),
            '/api/app/v1/trips': ui('trips'),
            '/api/app/v1/trip': ui('trip'),
            '/api/app/v1/thumbs': ui('thumbs'),
            '/api/app/v1/car': reports((d, url) => d.car(url.searchParams.get('car'), null)),
            '/api/app/v1/faults': reports((d, url) => d.faults(url.searchParams.get('car'))),
            '/api/app/v1/records': reports((d) => d.records()),
            '/api/app/v1/health': reports(async (d, url, req, res, p) => {
                const want = url.searchParams.get('car'), t = await d.health(want);
                // the app sends no car while he has chosen none: what he does then is about the table that he sees (tablePost). Known once it has gone out
                if (!want) res.on('finish', () => { if (t && t.car) seenCar.set(p.id, t.car); });
                return t;
            }),
            '/api/app/v1/health/mark': { POST: tablePost('healthMark') },
            '/api/app/v1/car/card': { POST: tablePost('carCard') },
            '/api/app/v1/papers': reports((d, url, req, res, p) => papers(d, p.id)),
            '/api/app/v1/paper': reports((d, url, req, res) => d.page(req, res, String(url.searchParams.get('f') || ''))),
            '/api/app/v1/paper/ok': { POST: paperOk },
            '/api/app/v1/paper/set': { POST: paperSet },
            '/api/app/v1/paper/say': { POST: paperSay },
            '/api/app/v1/paper/delete': { POST: paperDelete },
            '/api/app/v1/say': { POST: sayIn },
            '/api/app/v1/me': { GET: me.GET, POST: meSet },
            '/api/app/v1/upload/page': { POST: upPage },
            '/api/app/v1/upload/send': { POST: upSend }
        },
        page: (p) => (p === '/ui/api/phones' ? list : null),
        actions: { prefix: '/phones/', back: '/cars', names: ['open', 'close', 'revoke'], run: action },
        nav: [], closeAll, saved,
        async close() {
            await saving;
            clearTimeout(retry);
            if (dirty) await save().catch(() => {});
            clearTimeout(retry);
        }
    };
}

module.exports = { make, ALPHABET, nameOf, codeOf };
