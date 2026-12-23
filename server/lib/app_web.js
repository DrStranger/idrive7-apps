'use strict';
/**
 * app_web.js - the owner's phone app (Receiver 0.39.0, server/APP.md): its keys, its pairing, and the data it reads.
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
 *   /api/app/v1/car?car=     /api/app/v1/records     /api/app/v1/papers     /api/app/v1/paper?f=<file>  (a photo or a PDF)
 * POST /api/app/v1/unpair   the phone gives its key back
 *
 * For the site: GET /ui/api/phones, POST /phones/open, /phones/close, /phones/revoke (id).
 * Never logged: the code, a key, a phone's name (it may be a person's).
 */
const crypto = require('crypto');
const fsp = require('fs').promises;
const path = require('path');
const A = require('./auth');
const H = require('./http');
const Ingest = require('./ingest');
const { addrBucket } = require('./keys');

const CODE_MS = 10 * 60000;
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';           // none that look alike
const CODE_LEN = 8;
const PHONES_MAX = 20;
const USE_SAVE_MS = 5 * 60000;
const RETRY_MS = 30000;
const BODY_MAX = 4096;
const SHA_RE = /^[0-9a-f]{64}$/, ID_RE = /^[0-9a-f]{16}$/, APP_RE = /^[0-9.]{1,16}$/;
const MSG = {
    open: 'Код готов. Он на один телефон и живёт 10 минут.',
    closed: 'Код отменён.',
    revoked: 'Телефон отключён: его ключ больше не действует.',
    gone: 'Этого телефона уже нет в списке.',
    full: 'Телефонов уже ' + PHONES_MAX + ': отключите лишний.',
    unread: 'Сервер не может прочитать свой список телефонов (data/phones.json): телефоны ждут, остальное работает. Нужны права на этот файл и перезапуск.'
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

    const index = () => { bySha = new Map(phones.map((p) => [p.sha, p])); };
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
        try { raw = await fsp.readFile(file, 'utf8'); } catch (e) {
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
        phones = d.phones.filter((p) => p && ID_RE.test(p.id) && SHA_RE.test(p.sha)).slice(0, PHONES_MAX).map((p) => ({
            id: p.id, sha: p.sha, name: nameOf(p.name), app: APP_RE.test(p.app) ? p.app : null, added: isNum(p.added) ? p.added : 0, used: isNum(p.used) ? p.used : null
        }));
    }
    await load();
    index();

    const codeLeft = () => (open && open.exp > cfg.now() ? open.exp - cfg.now() : 0);
    const early = (req, res, status, code, retry, after) => ctx.api.early(req, res, status, code, retry, after);

    /** The phone of a request, or null after the answer. */
    async function who(req, res, ip) {
        const blocked = limiter.blocked('app', ip);
        if (blocked) { await early(req, res, 429, 'too_many_failures', 'backoff', blocked); return null; }
        const key = A.bearer(req);
        if (key === null) { await early(req, res, 401, 'no_token', 'never', 0); return null; }
        if (unread) { await early(req, res, 503, 'phones_unread', 'backoff', 300); return null; }
        const p = key ? bySha.get(sha256hex(key)) : null;   // '': an Authorization that is no key at all
        if (!p) {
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

    /** A GET of the app: the phone first, then the site's own function. */
    const get = (run) => ({
        GET: async (req, res, ip) => {
            if (!(await who(req, res, ip))) return undefined;
            return run(req, res, new URL(req.url, 'http://receiver'));
        }
    });
    const ui = (fn) => get((req, res, url) => mod('ui').data[fn](req, res, url));
    /** The reports' data, or 404 where there is no such module. */
    const reports = (run) => get(async (req, res, url) => {
        const r = mod('reports');
        if (!r || !r.data) return H.apiError(res, 404, 'no_reports', 'later', 3600);
        const out = await run(r.data, url, req, res);
        return out === undefined ? undefined : H.sendJson(res, 200, out);
    });

    /** One answer for the first screen and the widget: numbers and ready words, nothing of where the car is. */
    async function state(d, url) {
        const c = await d.car(url.searchParams.get('car'), null), odo = c.car === null ? null : await d.odo(c.car), f = c.fuel, t = c.tyres, w = {};
        Object.keys(t.wheels || {}).forEach((k) => { const x = t.wheels[k]; w[k] = { bar: x.now, raw: x.raw, level: x.level }; });
        const last = store.list().find((x) => x.car === c.car && x.timeKnown) || null;
        return {
            v: 1, now: cfg.now(), tz: cfg.tz, version: ctx.version || null, car: c.car, cars: c.cars, counting: c.counting,
            fuel: { level_l: f.level_l, range_km: f.range_km, at: f.at, l100: f.current ? f.current.l100 : null, tank_km: f.current ? f.current.km : null },
            odo, tyres: { enough: t.enough, seen: t.seen, verdict: t.verdict, wheels: w },
            oil: c.service && c.service.oil ? { ago: c.service.oil.ago, next: c.service.oil.next, left: c.service.oil.left, leftDays: c.service.oil.leftDays } : null,
            last: last && { car: last.car, trip: last.trip, start: last.start, duration_ms: last.duration_ms, km: Math.round(last.dist_m / 100) / 10 }
        };
    }

    /** «Документы» with the photos' addresses of the app. */
    async function papers(d) {
        const p = await d.papers(null);
        return Object.assign({}, p, { papers: p.papers.map((x) => Object.assign({}, x, { pages: x.pages.map((g) => ({ href: '/api/app/v1/paper?f=' + encodeURIComponent(g.href.split('/').pop()), pdf: g.pdf })) })) });
    }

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
        api: {
            '/api/app/v1/pair': { POST: pair },
            '/api/app/v1/unpair': { POST: unpair },
            '/api/app/v1/state': reports((d, url) => state(d, url)),
            '/api/app/v1/trips': ui('trips'),
            '/api/app/v1/trip': ui('trip'),
            '/api/app/v1/thumbs': ui('thumbs'),
            '/api/app/v1/car': reports((d, url) => d.car(url.searchParams.get('car'), null)),
            '/api/app/v1/records': reports((d) => d.records()),
            '/api/app/v1/papers': reports((d) => papers(d)),
            '/api/app/v1/paper': reports((d, url, req, res) => d.page(req, res, String(url.searchParams.get('f') || '')))
        },
        page: (p) => (p === '/ui/api/phones' ? list : null),
        actions: { prefix: '/phones/', back: '/cars', names: ['open', 'close', 'revoke'], run: action },
        nav: [],
        async close() {
            await saving;
            clearTimeout(retry);
            if (dirty) await save().catch(() => {});
            clearTimeout(retry);
        }
    };
}

module.exports = { make, ALPHABET, nameOf, codeOf };
