'use strict';
/**
 * http.js - the receiver's HTTP helpers: JSON answers with the car's retry hint (API.md "Errors"), the security headers
 * of every answer, capped body reads (readBody into memory, saveBody into a file), draining a body before an early
 * answer, the client's address, the same-origin check of the web page's POSTs, Set-Cookie values appended
 * (appendCookie), the session's CSRF token put into every form of an old page (formToken: one choke point, sendHtml).
 */
const net = require('net');
const fsp = require('fs').promises;

/**
 * On every answer (API.md "Web UI"). Referrer-Policy is same-origin, not no-referrer: see sameOrigin() below. HSTS: a
 * browser that saw the page once over HTTPS never asks it over http again (a hostile Wi-Fi cannot strip it and show a
 * login page of its own); browsers ignore it over plain http (local tests, the car). Not includeSubDomains: the
 * owner's other names may be http.
 */
const SECURITY = Object.freeze({
    'content-security-policy': "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    'strict-transport-security': 'max-age=31536000',
    'referrer-policy': 'same-origin',
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'DENY',
    'cache-control': 'private, no-store'
});

function headers(extra) {
    return Object.assign({}, SECURITY, extra || {});
}

const PIECE = 300000;            // (over 256 KB each goes back to the system as soon as it is sent: by musl itself, by glibc with MALLOC_MMAP_THRESHOLD_ in server/Dockerfile)
/**
 * JSON.stringify(v) as UTF-8, byte for byte, in pieces: the entries of its lists one after another. In one string the full list of papers, 10 MB, takes 40 MB beside them.
 */
function jsonPieces(v) {
    const out = [], none = (x) => x === undefined || typeof x === 'function' || typeof x === 'symbol';
    let s = '';
    const put = (x) => { s += x; if (s.length >= PIECE) { out.push(Buffer.from(s)); s = ''; } };
    const walk = (x, deep) => {
        if (deep > 1 || !x || typeof x !== 'object' || typeof x.toJSON === 'function') return put(JSON.stringify(x));
        if (Array.isArray(x)) {
            put('[');
            for (let i = 0; i < x.length; i++) { if (i) put(','); walk(none(x[i]) ? null : x[i], deep + 1); }
            return put(']');
        }
        put('{');
        Object.keys(x).filter((k) => !none(x[k])).forEach((k, i) => { put((i ? ',' : '') + JSON.stringify(k) + ':'); walk(x[k], deep + 1); });
        put('}');
    };
    walk(v, 0);
    if (s || !out.length) out.push(Buffer.from(s));
    return out;
}

/** A JSON answer. Never throws; a second answer to the same request is dropped. */
function sendJson(res, status, obj, extra) {
    try {
        if (res.headersSent || res.writableEnded) return;
        const body = jsonPieces(obj);
        res.writeHead(status, headers(Object.assign({
            'content-type': 'application/json; charset=utf-8',
            'content-length': body.reduce((n, b) => n + b.length, 0)
        }, extra || {})));
        const last = body.pop();
        body.forEach((b) => res.write(b));
        res.end(last);
    } catch (e) { try { res.destroy(); } catch (e2) { /* gone */ } }
}

/**
 * The API's error answer: {"ok":false,"error":code,"retry":"never|later|backoff"} plus Retry-After (seconds) for later
 * and backoff (API.md). extra: more JSON fields (detail, line).
 */
function apiError(res, status, code, retry, retryAfter, extra, hdrs) {
    const body = Object.assign({ ok: false, error: code, retry }, extra || {});
    const h = Object.assign({}, hdrs || {});
    if (retry !== 'never' && retryAfter > 0) h['retry-after'] = String(Math.ceil(retryAfter));
    sendJson(res, status, body, h);
}

const FORM_HOOK = Symbol('formToken');

/**
 * formToken(res, fn): every HTML page this answer sends through sendHtml goes through fn first (receiver.js, after the
 * session gate: login.js injectToken, the session's CSRF token as the first child of every <form method="post">).
 * Answers before the gate (the login page, refusals) never get one.
 */
function formToken(res, fn) {
    res[FORM_HOOK] = typeof fn === 'function' ? fn : null;
}

/**
 * Adds one Set-Cookie value to the answer, keeping those already set (a rotated session id and the cc_view choice on
 * the same answer: setHeader would drop the first). Never throws.
 */
function appendCookie(res, value) {
    try {
        if (res.headersSent || typeof value !== 'string' || !value) return;
        const prev = res.getHeader('set-cookie');
        const list = prev === undefined ? [] : Array.isArray(prev) ? prev.slice() : [String(prev)];
        list.push(value);
        res.setHeader('set-cookie', list);
    } catch (e) { /* gone */ }
}

/** An HTML answer. An old page's forms get the session's token (formToken above). */
function sendHtml(res, status, html, extra) {
    try {
        if (res.headersSent || res.writableEnded) return;
        if (typeof res[FORM_HOOK] === 'function') html = res[FORM_HOOK](html);
        res.writeHead(status, headers(Object.assign({
            'content-type': 'text/html; charset=utf-8',
            'content-length': Buffer.byteLength(html)
        }, extra || {})));
        res.end(html);
    } catch (e) { try { res.destroy(); } catch (e2) { /* gone */ } }
}

/** 303 to a page of this site (after a POST). */
function redirect(res, where) {
    try {
        if (res.headersSent || res.writableEnded) return;
        res.writeHead(303, headers({ location: where, 'content-length': 0 }));
        res.end();
    } catch (e) { /* gone */ }
}

/**
 * Reads a body of at most cap bytes. onChunk(buf) sees each piece (the sha256 is taken on the way).
 *   -> Promise of { buf } | { over: true } (more than cap; reading stopped) | { aborted: true } (cut off on the way, or
 *      before this call).
 * Never rejects, always settles. drop: nothing is kept, buf is empty.
 */
function readBody(req, cap, onChunk, drop) {
    return new Promise((resolve) => {
        let done = false, n = 0;
        const parts = [];
        const finish = (r) => { if (!done) { done = true; resolve(r); } };
        // cut off (or read to its end by someone) before anyone listened here: it will not say so a second time, and a caller
        // that awaited something first (the disk, a list) would wait for ever, with whatever it holds (a slot, a limit's token)
        if (req.destroyed || req.readableEnded) { finish({ aborted: true }); return; }
        req.on('data', (d) => {
            if (done) return;
            n += d.length;
            if (n > cap) { finish({ over: true }); try { req.pause(); } catch (e) { /* gone */ } return; }
            try { if (onChunk) onChunk(d); } catch (e) { finish({ aborted: true }); return; }
            if (!drop) parts.push(d);
        });
        req.on('end', () => finish({ buf: drop ? Buffer.alloc(0) : Buffer.concat(parts, n) }));
        req.on('error', () => finish({ aborted: true }));
        req.on('close', () => { if (!req.complete) finish({ aborted: true }); });
    });
}

/**
 * A body of at most cap bytes into the new file `file` ('wx', 0600), here by `until` (ms, or none), never held in memory: the request is read only as fast
 * as the disk writes (a page of a paper from the phone app, app_web.js).
 *   -> Promise of { bytes, head } (head: its first 16 bytes; on the disk, fsynced) | { over: true } (more than cap; reading
 *      stopped) | { late: true } (past `until`; the same) | { aborted: true } (cut off on the way) | { io: code } (the file could not be made or written).
 * Never rejects. Anything but success leaves no file; the request is never destroyed here, the caller answers.
 */
async function saveBody(req, file, cap, until) {
    let fh = null, n = 0, out = null;
    const head = Buffer.alloc(16);
    try { fh = await fsp.open(file, 'wx', 0o600); } catch (e) { return { io: e.code || 'error' }; }
    try {
        // (destroyOnReturn: leaving the loop early must not take the socket along: the answer is still to be sent)
        for await (const d of req.iterator({ destroyOnReturn: false })) {
            if (n + d.length > cap) { out = { over: true }; break; }
            if (until && Date.now() > until) { out = { late: true }; break; }
            if (n < 16) d.copy(head, n, 0, Math.min(d.length, 16 - n));
            n += d.length;
            try {
                for (let off = 0; off < d.length;) off += (await fh.write(d, off, d.length - off)).bytesWritten;
            } catch (e) { out = { io: e.code || 'error' }; break; }
        }
    } catch (e) { out = { aborted: true }; }
    if (!out && !req.complete) out = { aborted: true };
    if (!out) {
        try { await fh.sync(); } catch (e) { out = { io: e.code || 'error' }; }
    }
    await fh.close().catch((e) => { if (!out) out = { io: e.code || 'error' }; });
    if (out) { await fsp.unlink(file).catch(() => {}); return out; }
    return { bytes: n, head: head.subarray(0, Math.min(n, 16)) };
}

/**
 * Reads and drops a body of at most cap bytes, so the client sees the answer that follows instead of a reset
 * connection (a Node 8 client still writing its body would get ECONNRESET). -> Promise of 'ok' | 'over' | 'aborted'.
 */
function drain(req, cap) {
    if (req.complete) return Promise.resolve('ok');
    return readBody(req, cap, null, true).then((r) => (r.buf ? 'ok' : r.over ? 'over' : 'aborted'));
}

/** An answer that also closes the connection, then drops the socket once it is sent (a body over the cap). */
function closeAfter(req, res) {
    res.on('finish', () => { try { req.socket.destroy(); } catch (e) { /* gone */ } });
    return { connection: 'close' };
}

function isPrivate(ip) {
    if (typeof ip !== 'string') return false;
    let a = ip;
    if (a.indexOf('::ffff:') === 0 && net.isIPv4(a.slice(7))) a = a.slice(7);
    if (net.isIPv4(a)) {
        const p = a.split('.').map(Number);
        return p[0] === 10 || p[0] === 127 || (p[0] === 172 && p[1] >= 16 && p[1] <= 31) || (p[0] === 192 && p[1] === 168) ||
            (p[0] === 169 && p[1] === 254) || (p[0] === 100 && p[1] >= 64 && p[1] <= 127);
    }
    if (net.isIPv6(a)) {
        const l = a.toLowerCase();
        return l === '::1' || /^f[cd]/.test(l) || /^fe[89ab]/.test(l);
    }
    return false;
}

/**
 * The client's address. With RECV_TRUST_PROXY=1 and a private peer (Caddy, nginx on the same host), the RIGHTMOST
 * entry of X-Forwarded-For: the one our own proxy added. A client can put anything in front of it, so the leftmost
 * entry would let anyone dodge the failure limiter.
 */
function clientIp(req, trustProxy) {
    const peer = (req.socket && req.socket.remoteAddress) || '';
    const clean = (a) => (a.indexOf('::ffff:') === 0 && net.isIPv4(a.slice(7)) ? a.slice(7) : a);
    if (trustProxy && isPrivate(peer)) {
        const xff = req.headers['x-forwarded-for'];
        const s = Array.isArray(xff) ? xff[xff.length - 1] : xff;
        if (typeof s === 'string' && s.trim()) {
            const parts = s.split(',');
            const last = parts[parts.length - 1].trim();
            if (net.isIP(last)) return clean(last);
        }
    }
    return clean(peer);
}

/**
 * A POST of the web page came from the page itself (CSRF guard), by Sec-Fetch-Site and Origin:
 *  - Sec-Fetch-Site, when sent, must be same-origin;
 *  - Origin, when sent and not "null", must name this host (the Host header, or RECV_DOMAIN), http or https;
 *  - at least one of the two must have said yes.
 * Origin "null" happens for a same-site form when the page's Referrer-Policy is no-referrer (Fetch standard,
 * "append a request Origin header"), which is why the pages say same-origin instead.
 */
function sameOrigin(req, domain) {
    const site = req.headers['sec-fetch-site'];
    const origin = req.headers.origin;
    let yes = false;
    if (site !== undefined) {
        if (site !== 'same-origin') return false;
        yes = true;
    }
    if (origin !== undefined && origin !== 'null') {
        const m = /^https?:\/\/([^/?#\s]+)$/i.exec(String(origin));
        if (!m) return false;
        const o = m[1].toLowerCase();
        const host = String(req.headers.host || '').toLowerCase();
        const okHost = (o === host) || (domain && (o === domain || o === domain + ':443'));
        if (!okHost) return false;
        yes = true;
    }
    return yes;
}

module.exports = { SECURITY, headers, jsonPieces, sendJson, apiError, sendHtml, redirect, readBody, saveBody, drain, closeAfter, isPrivate, clientIp, sameOrigin, formToken, appendCookie };
