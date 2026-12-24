'use strict';
/**
 * cardata/bmw.js - the only HTTPS client of the cardata container (server/CARDATA.md), for BMW's two hosts and no other: the one that
 * gives the tokens (a form goes there) and the CarData API (a bearer token goes there). Over the core https module only; http only for a
 * check's fake BMW on 127.0.0.1, when the caller allows it.
 *
 *   const B = require('./bmw');
 *   const bmw = B.make({ ua, timeoutMs, now });      // checks: auth, api: 'http://127.0.0.1:<port>' with allowLocal, and nothing else
 *   await bmw.form(path, fields)                     POST <auth host><path>, the fields as a form; the answer is at most 64 KiB
 *   await bmw.call(method, path, bearer, body, ms)   GET, POST (body as JSON) or DELETE <api host><path>; the answer is at most 1 MiB;
 *                                                    ms: a shorter time limit for this one
 *   // -> { status (0: no answer), json, retryAfter (ms | null), net (an error's code | null), sent (the request left whole), ms }
 *   bmw.close()        the API's requests in progress are dropped and none is started; a form that is on the wire is left to end:
 *                      it may be bringing new tokens, and BMW has then forgotten the old ones
 *   bmw.kill()         everything is dropped
 *   B.verdict(r, fits) 'ok' (2xx, and fits(json) when given) | 'token' (401) | 'limit' (429, or BMW's CU-429) |
 *                      'denied' (any other 4xx) | 'again' (no answer, a time-out, 5xx, 3xx, an answer over the cap, cut short, not JSON)
 *   B.word(r)          OAuth's `error` of an answer that is not 2xx, when it is a plain word; B.cu(r): BMW's error id, CU-nnn
 *   B.retryAfter(headers, now)     ms to wait by Retry-After (seconds or an HTTP date), or null
 *
 * Never rejects and never throws. No redirect is followed: a 3xx is an answer like any other. A time-out is real time (30 s, timeoutMs
 * in a check) and a request is cut at it wherever it stands.
 * Of an answer that is not 2xx only two things are kept, each by its own pattern: `error` and `exveErrorId`. An error's text
 * (error_description, exveErrorMsg, exveNote) can quote the request and is dropped here, so no caller can log it. A network error gives
 * its code, never its message. The tokens and the Client ID are in the requests only: in no result.
 */
const http = require('http');
const https = require('https');

const AUTH = 'https://customer.bmwgroup.com';
const API = 'https://api-cardata.bmwgroup.com';
const AUTH_MAX = 64 * 1024, API_MAX = 1024 * 1024;
const TIMEOUT_MS = 30000;
const WORD_RE = /^[a-z_]{1,40}$/;
const CU_RE = /^CU-\d{3}$/;
const PATH_RE = /^\/[A-Za-z0-9/_.~%?=&+-]{1,1000}$/;
const BEARER_RE = /^[\x21-\x7E]{16,8192}$/;
const SECONDS_RE = /^\d{1,6}$/;
const DATE_RE = /^[A-Za-z]{3}, \d{2} [A-Za-z]{3} \d{4} \d{2}:\d{2}:\d{2} GMT$/;
const METHODS = ['GET', 'POST', 'DELETE'];

const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const plain = (x) => typeof x === 'object' && x !== null && !Array.isArray(x);

/** A check's fake BMW: http://127.0.0.1:<port> and nothing more. -> URL or null. */
function localUrl(base) {
    let u;
    try { u = new URL(String(base)); } catch (e) { return null; }
    return u.protocol === 'http:' && u.hostname === '127.0.0.1' && /^\d{1,5}$/.test(u.port) && !u.username && !u.password && u.pathname === '/' && !u.search && !u.hash ? u : null;
}

/** ms to wait by a Retry-After header: whole seconds, or an HTTP date against our clock. Anything else: null. */
function retryAfter(headers, now) {
    const v = headers && typeof headers === 'object' ? headers['retry-after'] : undefined;
    if (typeof v !== 'string') return null;
    const s = v.trim();
    if (SECONDS_RE.test(s)) return Number(s) * 1000;
    if (!DATE_RE.test(s)) return null;
    const t = Date.parse(s);
    return isFinite(t) ? Math.max(0, t - now) : null;
}

/** OAuth's `error` of an answer that is not 2xx, when it is a plain word; else null. */
const word = (r) => (r && plain(r.json) && own(r.json, 'error') && typeof r.json.error === 'string' && WORD_RE.test(r.json.error) ? r.json.error : null);
/** BMW's error id (CU-nnn) of an answer that is not 2xx; else null. */
const cu = (r) => (r && plain(r.json) && own(r.json, 'exveErrorId') && typeof r.json.exveErrorId === 'string' && CU_RE.test(r.json.exveErrorId) ? r.json.exveErrorId : null);

/** What an API answer means. fits(json): is a 2xx answer of the shape that was asked for. */
function verdict(r, fits) {
    const s = r.status;
    if (s === 401) return 'token';
    if (s === 429 || (s > 0 && cu(r) === 'CU-429')) return 'limit';
    if (s >= 200 && s < 300) return !r.net && (typeof fits !== 'function' || fits(r.json)) ? 'ok' : 'again';
    if (s >= 400 && s < 500) return 'denied';
    return 'again';
}

function make(opts) {
    const o = opts || {};
    const base = (given, ours) => (given ? (o.allowLocal ? localUrl(given) : null) : new URL(ours));
    const usable = !!(base(o.auth, AUTH) && base(o.api, API));             // one base that cannot be used: no request to either
    const auth = usable ? base(o.auth, AUTH) : null, api = usable ? base(o.api, API) : null;
    const ua = typeof o.ua === 'string' && o.ua ? o.ua : 'catrec-cardata';
    const clock = typeof o.now === 'function' ? o.now : Date.now;
    const dflt = o.timeoutMs > 0 ? o.timeoutMs : TIMEOUT_MS;
    const forms = new Set(), calls = new Set(), gone = new WeakSet();
    let closed = false;

    /** One exchange with u. set: the requests of its kind that are in progress; bad: an argument that may not go out. */
    function send(u, set, max, method, path, headers, body, ms, bad) {
        const t0 = Date.now();
        return new Promise((resolve) => {
            let done = false, req = null, got = null, sent = false, deadline = null;
            const parts = [];
            const finish = (net, whole) => {
                if (done) return;
                done = true;
                clearTimeout(deadline);
                const status = got ? got.statusCode : 0;
                let json = null;
                if (whole && parts.length) { try { json = JSON.parse(Buffer.concat(parts).toString('utf8')); } catch (e) { json = null; } }
                if (json === null || typeof json !== 'object') json = null;
                else if (!(status >= 200 && status < 300)) {                   // an error's body: its two checked words and nothing else
                    const e = plain(json) && typeof json.error === 'string' && WORD_RE.test(json.error) ? json.error : null;
                    const id = plain(json) && typeof json.exveErrorId === 'string' && CU_RE.test(json.exveErrorId) ? json.exveErrorId : null;
                    json = e || id ? Object.assign({}, e ? { error: e } : {}, id ? { exveErrorId: id } : {}) : null;
                }
                const cut = !!(req && gone.has(req));                          // dropped by close() or kill(): whatever had come is of no use
                if (req) { set.delete(req); try { req.destroy(); } catch (e) { /* gone */ } }
                resolve({ status, json: cut ? null : json, retryAfter: got ? retryAfter(got.headers, clock()) : null, net: cut ? 'closed' : net || null, sent, ms: Date.now() - t0 });
            };
            if (closed || !u) { finish(closed ? 'closed' : 'bad_base', false); return; }
            if (bad || typeof path !== 'string' || !PATH_RE.test(path) || METHODS.indexOf(method) < 0) { finish('bad_arg', false); return; }
            const wait = ms > 0 ? Math.min(ms, dflt) : dflt;               // a call's own limit is never longer than the client's
            deadline = setTimeout(() => finish('ETIMEDOUT', false), wait);
            try {
                req = (u.protocol === 'http:' ? http : https).request({
                    protocol: u.protocol, hostname: u.hostname, port: u.port || undefined, method, path,
                    headers: Object.assign({ accept: 'application/json', 'user-agent': ua }, headers, body ? { 'content-length': body.length } : {}),
                    agent: false, timeout: wait
                }, (res) => {
                    got = res;
                    let n = 0;
                    res.on('data', (d) => { n += d.length; if (n > max) finish('too_big', false); else parts.push(d); });
                    res.on('end', () => finish(res.complete ? null : 'cut', res.complete));
                    res.on('error', () => finish('cut', false));
                    res.on('close', () => finish('cut', false));
                });
                set.add(req);
                req.on('finish', () => { sent = true; });
                req.on('timeout', () => finish('ETIMEDOUT', false));
                req.on('error', (e) => finish((e && typeof e.code === 'string' && e.code) || 'error', false));
                req.on('close', () => { if (!got) finish('closed_early', false); });
                req.end(body || undefined);
            } catch (e) {
                finish((e && typeof e.code === 'string' && e.code) || 'error', false);
            }
        });
    }

    /** POST to the auth host: fields as application/x-www-form-urlencoded. */
    function form(path, fields) {
        const pairs = [];
        Object.keys(fields || {}).forEach((k) => { pairs.push(encodeURIComponent(k) + '=' + encodeURIComponent(String(fields[k]))); });
        return send(auth, forms, AUTH_MAX, 'POST', path, { 'content-type': 'application/x-www-form-urlencoded' }, Buffer.from(pairs.join('&')), 0);
    }

    /** One request to the API: bearer is the access token; body (POST only) goes as JSON; ms: its own time limit. */
    function call(method, path, bearer, body, ms) {
        if (typeof bearer !== 'string' || !BEARER_RE.test(bearer)) return send(api, calls, 0, method, path, {}, null, 0, true);
        const headers = { authorization: 'Bearer ' + bearer, 'x-version': 'v1', 'accept-encoding': 'identity' };
        const data = method === 'POST' && body !== undefined && body !== null ? Buffer.from(JSON.stringify(body)) : null;
        if (data) headers['content-type'] = 'application/json';
        return send(api, calls, API_MAX, method, path, headers, data, ms);
    }

    const drop = (set) => { set.forEach((r) => { gone.add(r); try { r.destroy(); } catch (e) { /* gone */ } }); set.clear(); };
    function close() { closed = true; drop(calls); }
    function kill() { closed = true; drop(calls); drop(forms); }

    return { form, call, close, kill, usable };
}

module.exports = { make, verdict, word, cu, retryAfter, localUrl, AUTH_MAX, API_MAX, TIMEOUT_MS };
