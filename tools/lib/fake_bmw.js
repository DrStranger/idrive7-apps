'use strict';
/**
 * fake_bmw.js - a small BMW for the checks of the cardata container (tools/cardata_check.js, tools/cardata_e2e_check.js): the address that
 * gives the tokens and the CarData API, each a plain HTTP listener on 127.0.0.1, and a third one that nothing may ever ask. Nothing here is
 * BMW's: the routes and the forms are what server/CARDATA.md says the container sends, every value is made up, and every error body
 * carries the words SECRET-DETAIL, which no log line and no file may repeat.
 *
 *   const F = require('./lib/fake_bmw');
 *   const f = await F.start({ now, grace, limitAfter, clientId });
 *   f.auth, f.api          'http://127.0.0.1:<port>': what the container gets as over.auth and over.api
 *   f.other                a third listener: the target of a redirect. Whatever reaches it is in f.reqs with on: 'other'
 *   f.reqs                 every request: { on: 'auth' | 'api' | 'other', route, method, path, headers, body, form | json, at: now() }
 *   f.count(route), f.of(route)
 *   f.hook = (req) => {}   called when a request has come, before it is answered (a check reads the disk at that moment)
 *   f.approve(), f.decline()      the owner at BMW's page
 *   f.car({ vin, data })   the car: data is { '<BMW's key>': { value, unit, timestamp } }; f.put(key, value, unit, ms) sets one value
 *   f.extra                keys that are in every telematic answer whether they were asked for or not (a place, for the canary)
 *   f.mappings             null (a list with the car as PRIMARY), or what GET .../mappings is to answer
 *   f.basic                what GET .../basicData answers: the car itself, with members that nobody may keep (options, colour, country, the VIN)
 *   f.containers           the containers of keys: [{ containerId, name, purpose, state, created, technicalDescriptors }]
 *   f.deleted              the ids that were deleted
 *   f.next(route, ...answers)     scripted answers, used before the default one, in their order:
 *                            { status, json, headers }   (also raw: the body as it is; cut: true: the body ends in the middle;
 *                                                         after: ms before it is sent)
 *                            'drop'  the line is cut without an answer     'hold'  no answer until f.release() (then the default one)
 *                            'html'  200 with a page                       { redirect: true }  302 to f.other
 *   f.release()            answers what is held
 *   f.gen, f.tokens        the generation of the tokens that are good now (0: none yet), and the set
 *   f.scope, f.expiresIn, f.codeLife, f.interval, f.limitAfter     what the answers say; all can be changed
 *   await f.stop()
 *
 * Routes: code (POST /gcdm/oauth/device/code), token (POST /gcdm/oauth/token, the device grant), refresh (the same address, the refresh
 * grant), mappings, containers, create, delete, poll (GET .../telematicData), basic (GET .../basicData).
 * By default it is a working BMW: a device code, authorization_pending until f.approve(), tokens in generations
 * (ACCESS-canary-g<n>-xxxxxxxx ...), a refresh that rotates the refresh token (with `grace` the one before works once more), and the
 * API's routes, which want `Authorization: Bearer <an access token that was issued and has not run out>` and `x-version: v1`.
 * With limitAfter: n the API refuses the request after the n-th of any 24 hours with 403 CU-429.
 * Node 20 or later; core modules only.
 */
const http = require('http');
const crypto = require('crypto');

const CANARY = Object.freeze({
    client: 'test-client-canary-0001', gcid: 'gcid-canary-0001', vin: 'WBA0CANARY0000017', box: 'BOX-canary-0001', device: 'DEVICE-canary-0001',
    user: 'CNRY-0001', secret: 'SECRET-DETAIL', lat: '44.123456', place: 'vehicle.cabin.infotainment.navigation.currentLocation.latitude'
});
const LINK = 'https://customer.bmwgroup.com/oneid/link';
const SCOPE = 'authenticate_user openid cardata:api:read cardata:streaming:read';
const DAY = 86400000;
const b64url = (buf) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const s256 = (s) => b64url(crypto.createHash('sha256').update(String(s)).digest());
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

function start(opts) {
    const o = opts || {};
    const now = typeof o.now === 'function' ? o.now : Date.now;
    const f = {
        reqs: [], hook: null, hookErrors: [], script: {}, held: [],
        clientId: o.clientId || CANARY.client, gcid: CANARY.gcid, vin: CANARY.vin, data: {}, extra: {}, mappings: null,
        containers: [], deleted: [], boxes: 0, codes: 0, pending: null,
        gen: 0, tokens: null, prev: null, grace: 0, access: new Map(), scope: SCOPE, expiresIn: 3600, codeLife: 300, interval: 5,
        basic: {
            brand: 'BMW', modelName: 'M240i xDrive', modelKey: 'KEYC', modelRange: '2', series: '2', seriesDevt: 'G42', bodyType: 'Coupe', engine: 'B58B', driveTrain: 'CONV', propulsionType: 'BE',
            constructionDate: '2022-05-04T00:00:00.000+0000', vin: CANARY.vin, colourCode: 'ColourCanary', colourDescription: 'ColourCanary blue', countryCode: 'CountryCanary', countryCodeISO: 'CountryCanary',
            fullSAList: 'OptionCanary1, OptionCanary2', headUnit: 'HeadCanary', simStatus: 'SimCanary', steering: 'LL', numberOfDoors: 2, hasNavi: true, chargingModes: []
        },
        limitAfter: o.limitAfter === undefined ? null : o.limitAfter, day: []
    };
    const oauth = (status, error) => ({ status, json: { error, error_description: CANARY.secret + ' ' + error + ' for the request' } });
    const exve = (status, id) => ({ status, json: { exveErrorId: id, exveErrorRef: 'ref-0001', exveErrorMsg: CANARY.secret + ' quotes the request', exveNote: CANARY.secret } });

    /** A new generation of tokens; the access token is good for expiresIn seconds of the clock. */
    function issue() {
        f.gen++;
        f.prev = f.tokens ? f.tokens.refresh : null;
        f.grace = o.grace && f.prev ? 1 : 0;
        const name = (kind) => kind + '-canary-g' + f.gen + '-xxxxxxxx';
        f.tokens = { access: name('ACCESS'), refresh: name('REFRESH'), id: name('IDTOKEN') };
        f.access.set(f.tokens.access, now() + f.expiresIn * 1000);
        const j = { access_token: f.tokens.access, refresh_token: f.tokens.refresh, id_token: f.tokens.id, gcid: f.gcid, token_type: 'Bearer', expires_in: f.expiresIn };
        if (f.scope !== null) j.scope = f.scope;
        return j;
    }

    function authDefault(e) {
        const q = e.form || {};
        if (q.client_id !== f.clientId) return oauth(400, 'invalid_client');
        if (e.route === 'code') {
            if (q.response_type !== 'device_code' || q.code_challenge_method !== 'S256' || !q.code_challenge) return oauth(400, 'invalid_request');
            f.codes++;
            const n = String(f.codes).padStart(4, '0'), device = 'DEVICE-canary-' + n, user = 'CNRY-' + n;
            f.pending = { device, user, challenge: q.code_challenge, exp: now() + f.codeLife * 1000, approved: false, declined: false };
            return { status: 200, json: { device_code: device, user_code: user, verification_uri: LINK, verification_uri_complete: LINK + '?user_code=' + user, expires_in: f.codeLife, interval: f.interval } };
        }
        if (e.route === 'token') {
            const p = f.pending;
            if (!p || q.device_code !== p.device || s256(q.code_verifier || '') !== p.challenge) return oauth(400, 'invalid_grant');
            if (now() >= p.exp) { f.pending = null; return oauth(400, 'expired_token'); }
            if (p.declined) { f.pending = null; return oauth(400, 'access_denied'); }
            if (!p.approved) return oauth(400, 'authorization_pending');
            f.pending = null;                                               // a device code is good for one set of tokens
            return { status: 200, json: issue() };
        }
        if (e.route === 'refresh') {
            const cur = !!f.tokens && q.refresh_token === f.tokens.refresh, old = f.grace > 0 && !!f.prev && q.refresh_token === f.prev;
            if (!cur && !old) return oauth(400, 'invalid_grant');
            return { status: 200, json: issue() };
        }
        return oauth(404, 'not_found');
    }

    function apiDefault(e, u) {
        const m = /^Bearer (.+)$/.exec(e.headers.authorization || '');
        if (!m) return exve(401, 'CU-100');
        if (!f.access.has(m[1]) || f.access.get(m[1]) <= now()) return exve(401, 'CU-102');
        if (e.headers['x-version'] !== 'v1') return exve(400, 'CU-400');
        if (f.limitAfter !== null && f.day.length > f.limitAfter) return exve(403, 'CU-429');
        if (e.route === 'mappings') return { status: 200, json: f.mappings !== null ? f.mappings : [{ vin: f.vin, mappingType: 'PRIMARY' }] };
        if (e.route === 'containers') {
            return { status: 200, json: { containers: f.containers.map((c) => ({ containerId: c.containerId, name: c.name, purpose: c.purpose, state: c.state, created: c.created })) } };
        }
        if (e.route === 'create') {
            const b = e.json;
            if (!b || typeof b.name !== 'string' || typeof b.purpose !== 'string' || !Array.isArray(b.technicalDescriptors) || !b.technicalDescriptors.every((k) => typeof k === 'string')) return exve(400, 'CU-400');
            if (f.containers.filter((c) => c.state !== 'DELETED').length >= 10) return exve(400, 'CU-124');
            f.boxes++;
            const c = { containerId: 'BOX-canary-' + String(f.boxes).padStart(4, '0'), name: b.name, purpose: b.purpose, state: 'ACTIVE', created: new Date(now()).toISOString(), technicalDescriptors: b.technicalDescriptors.slice() };
            f.containers.push(c);
            return { status: 201, json: c };
        }
        if (e.route === 'delete') {
            const id = decodeURIComponent(u.pathname.split('/').pop()), i = f.containers.findIndex((c) => c.containerId === id);
            if (i < 0) return exve(404, 'CU-105');
            f.containers.splice(i, 1);
            f.deleted.push(id);
            return { status: 204 };
        }
        if (e.route === 'poll') {
            const vin = decodeURIComponent(u.pathname.split('/')[3]), c = f.containers.find((x) => x.containerId === u.searchParams.get('containerId') && x.state !== 'DELETED');
            if (vin !== f.vin) return exve(403, 'CU-104');
            if (!c) return exve(404, 'CU-105');
            const td = {};
            (c.technicalDescriptors || []).forEach((k) => { if (own(f.data, k)) td[k] = f.data[k]; });
            Object.keys(f.extra).forEach((k) => { td[k] = f.extra[k]; });
            return { status: 200, json: { telematicData: td } };
        }
        if (e.route === 'basic') return decodeURIComponent(u.pathname.split('/')[3]) === f.vin ? { status: 200, json: f.basic } : exve(403, 'CU-104');
        return exve(404, 'CU-400');
    }

    function routeOf(which, method, u, form) {
        const p = u.pathname;
        if (which === 'auth') {
            if (method === 'POST' && p === '/gcdm/oauth/device/code') return 'code';
            if (method === 'POST' && p === '/gcdm/oauth/token') return form && form.grant_type === 'refresh_token' ? 'refresh' : 'token';
            return 'none';
        }
        if (which === 'api') {
            if (method === 'GET' && p === '/customers/vehicles/mappings') return 'mappings';
            if (method === 'GET' && p === '/customers/containers') return 'containers';
            if (method === 'POST' && p === '/customers/containers') return 'create';
            if (method === 'DELETE' && /^\/customers\/containers\/[^/]+$/.test(p)) return 'delete';
            if (method === 'GET' && /^\/customers\/vehicles\/[^/]+\/telematicData$/.test(p)) return 'poll';
            if (method === 'GET' && /^\/customers\/vehicles\/[^/]+\/basicData$/.test(p)) return 'basic';
            return 'none';
        }
        return 'other';
    }

    function send(res, a) {
        const body = a.raw !== undefined ? Buffer.from(a.raw) : a.json === undefined ? Buffer.alloc(0) : Buffer.from(JSON.stringify(a.json));
        const go = () => {
            try {
                const head = Object.assign(body.length || a.raw !== undefined ? { 'content-type': 'application/json' } : {}, a.headers || {});
                if (a.cut) {                                                // says more than it sends, then the line goes
                    res.writeHead(a.status || 200, Object.assign(head, { 'content-length': body.length + 100 }));
                    res.write(body);
                    setTimeout(() => { try { res.socket.destroy(); } catch (e) { /* gone */ } }, 10);
                    return;
                }
                res.writeHead(a.status || 200, Object.assign(head, { 'content-length': body.length }));
                res.end(body);
            } catch (e) { /* the client went */ }
        };
        if (a.after > 0) setTimeout(go, a.after); else go();
    }

    function answer(e, req, res, a, u) {
        if (a === 'drop') { try { req.socket.destroy(); } catch (x) { /* gone */ } return; }
        if (a === 'hold') { f.held.push({ e, req, res, u }); return; }
        if (a === 'html') { send(res, { status: 200, raw: '<html><body>' + CANARY.secret + '</body></html>', headers: { 'content-type': 'text/html' } }); return; }
        if (a && a.redirect) { send(res, { status: 302, headers: { location: f.other + e.path } }); return; }
        if (a) { send(res, a); return; }
        send(res, e.on === 'auth' ? authDefault(e) : e.on === 'api' ? apiDefault(e, u) : { status: 200, json: {} });
    }

    function handler(which) {
        return (req, res) => {
            const parts = [];
            req.on('error', () => {});
            req.on('data', (d) => parts.push(d));
            req.on('end', () => {
                const body = Buffer.concat(parts).toString('utf8'), u = new URL(req.url, 'http://127.0.0.1');
                const e = { on: which, route: null, method: req.method, path: req.url, headers: req.headers, body, form: null, json: null, at: now() };
                if (which === 'auth') { e.form = {}; new URLSearchParams(body).forEach((v, k) => { e.form[k] = v; }); }
                else if (body) { try { e.json = JSON.parse(body); } catch (x) { e.json = null; } }
                e.route = routeOf(which, req.method, u, e.form);
                f.reqs.push(e);
                if (which === 'api') { f.day = f.day.filter((t) => t > now() - DAY); f.day.push(now()); }
                if (typeof f.hook === 'function') { try { f.hook(e); } catch (x) { f.hookErrors.push(String((x && x.message) || x)); } }
                const q = which === 'other' ? null : f.script[e.route];
                answer(e, req, res, q && q.length ? q.shift() : null, u);
            });
        };
    }

    const servers = {};
    const listen = (which) => new Promise((resolve) => {
        const s = http.createServer(handler(which));
        servers[which] = s;
        s.listen(0, '127.0.0.1', () => { f[which] = 'http://127.0.0.1:' + s.address().port; resolve(); });
    });

    f.next = (route, ...answers) => { f.script[route] = (f.script[route] || []).concat(answers); return f; };
    f.release = () => { const l = f.held; f.held = []; l.forEach((h) => answer(h.e, h.req, h.res, null, h.u)); return l.length; };
    f.of = (route) => f.reqs.filter((x) => x.route === route);
    f.count = (route) => f.of(route).length;
    f.approve = () => { if (f.pending) f.pending.approved = true; return !!f.pending; };
    f.decline = () => { if (f.pending) f.pending.declined = true; return !!f.pending; };
    f.car = (c) => { if (c && typeof c.vin === 'string') f.vin = c.vin; if (c && c.data) f.data = c.data; return f; };
    f.put = (key, value, unit, ms) => {
        f.data[key] = Object.assign({ value: typeof value === 'string' ? value : String(value), timestamp: new Date(ms).toISOString() }, unit === null || unit === undefined ? {} : { unit });
        return f;
    };
    f.stop = () => Promise.all(Object.keys(servers).map((k) => new Promise((resolve) => {
        f.held.forEach((h) => { try { h.req.socket.destroy(); } catch (e) { /* gone */ } });
        f.held = [];
        servers[k].close(() => resolve());
        servers[k].closeAllConnections();
    })));

    return Promise.all([listen('auth'), listen('api'), listen('other')]).then(() => f);
}

module.exports = { start, CANARY, LINK, SCOPE, s256 };
