'use strict';
/**
 * bot.js - the Telegram Bot API client of the bridge (server/tg/main.js): POST JSON to <base>/bot<token>/<method>,
 * over the core https module only (http only for a test server on 127.0.0.1, when the caller allows it).
 *
 *   const B = require('./bot');
 *   const bot = B.make({ token, base: 'https://api.telegram.org', ua: 'catrec-tg/0.31.0' });
 *   const r = await bot.call('getMe', {}, 30000);
 *   // -> { ok, status (HTTP, 0 for a network error), json, retryAfter (s | null), net (an error code | null), ms }; an answer over MAX_BODY is not
 *   //    read: net 'too_big', and first: the number of the first update in it (null: not seen)
 *   const d = await bot.download(file_path, file, maxBytes, 120000);     // getFile's file_path: GET <base>/file/bot<token>/<file_path>
 *   // -> { ok, status, bytes, net ('bad_path', 'too_big', 'cut', an error code | null), ms }; `file` is new, 0600, gone unless ok
 *   bot.close();                       // drops the requests in progress
 *
 * Never rejects and never throws. The token is in the request path only: it is not in any result, error or log line
 * (a network error gives its code, never its message: Node's messages can carry the address).
 */
const fsp = require('fs').promises;
const http = require('http');
const https = require('https');

const MAX_BODY = 4 * 1024 * 1024;
const PATH_RE = /^[A-Za-z0-9_./-]{1,200}$/;

/** The base must be https, or http://127.0.0.1:<port> when allowLocal. -> URL or null. */
function baseUrl(base, allowLocal) {
    let u;
    try { u = new URL(base); } catch (e) { return null; }
    if (u.protocol === 'https:') return u;
    if (allowLocal && u.protocol === 'http:' && u.hostname === '127.0.0.1') return u;
    return null;
}

function make(o) {
    const token = String(o.token || '');
    const u = baseUrl(o.base, !!o.allowLocal);
    const mod = u && u.protocol === 'http:' ? http : https;
    const ua = o.ua || 'catrec-tg';
    const inflight = new Set();
    let closed = false;

    function call(method, params, timeoutMs) {
        const t0 = Date.now();
        return new Promise((resolve) => {
            let done = false, deadline = null, req = null;
            const finish = (r) => {
                if (done) return;
                done = true;
                clearTimeout(deadline);
                resolve(Object.assign({ ok: false, status: 0, json: null, retryAfter: null, net: null, ms: Date.now() - t0 }, r));
            };
            if (closed || !u) { finish({ net: closed ? 'closed' : 'bad_base' }); return; }
            const body = Buffer.from(JSON.stringify(params || {}));
            const ms = timeoutMs > 0 ? timeoutMs : 30000;
            deadline = setTimeout(() => { try { if (req) req.destroy(); } catch (e) { /* gone */ } finish({ net: 'ETIMEDOUT' }); }, ms + 1000);
            try {
                req = mod.request({
                    protocol: u.protocol, hostname: u.hostname, port: u.port || undefined, method: 'POST',
                    path: (u.pathname.replace(/\/$/, '')) + '/bot' + token + '/' + method,
                    headers: { 'content-type': 'application/json', 'content-length': body.length, 'user-agent': ua, accept: 'application/json' },
                    timeout: ms
                }, (res) => {
                    const parts = [];
                    let n = 0;
                    res.on('data', (d) => {
                        n += d.length;
                        parts.push(d);
                        if (n > MAX_BODY) {
                            const id = /^\s*\{"ok"\s*:\s*true\s*,\s*"result"\s*:\s*\[\s*\{\s*"update_id"\s*:\s*(\d{1,15})\b/.exec(Buffer.concat(parts).toString('latin1', 0, 1000));
                            try { req.destroy(); } catch (e) { /* gone */ }
                            finish({ status: res.statusCode, net: 'too_big', first: id ? Number(id[1]) : null });
                        }
                    });
                    res.on('end', () => {
                        let json = null;
                        try { json = JSON.parse(Buffer.concat(parts).toString('utf8')); } catch (e) { json = null; }
                        const ra = json && json.parameters && typeof json.parameters.retry_after === 'number' ? json.parameters.retry_after : null;
                        finish({ ok: res.statusCode === 200 && !!(json && json.ok === true), status: res.statusCode, json, retryAfter: ra });
                    });
                    res.on('error', (e) => finish({ status: res.statusCode, net: (e && e.code) || 'error' }));
                });
                inflight.add(req);
                req.on('close', () => inflight.delete(req));
                req.on('timeout', () => { try { req.destroy(Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' })); } catch (e) { /* gone */ } });
                req.on('error', (e) => finish({ net: (e && e.code) || 'error' }));
                req.end(body);
            } catch (e) {
                finish({ net: (e && e.code) || 'error' });
            }
        });
    }

    async function download(filePath, file, max, timeoutMs) {
        const t0 = Date.now(), r = { ok: false, status: 0, bytes: 0, net: null, ms: 0 };
        if (closed || !u) return Object.assign(r, { net: closed ? 'closed' : 'bad_base' });
        if (typeof filePath !== 'string' || !PATH_RE.test(filePath) || filePath.indexOf('..') >= 0) return Object.assign(r, { net: 'bad_path' });
        let req = null, fh = null, late = false;
        const deadline = setTimeout(() => { late = true; if (req) req.destroy(); }, timeoutMs > 0 ? timeoutMs : 120000);
        try {
            fh = await fsp.open(file, 'wx', 0o600);
            const res = await new Promise((resolve, reject) => {
                req = mod.request({
                    protocol: u.protocol, hostname: u.hostname, port: u.port || undefined, method: 'GET',
                    path: (u.pathname.replace(/\/$/, '')) + '/file/bot' + token + '/' + filePath, headers: { 'user-agent': ua }
                }, resolve);
                inflight.add(req);
                req.on('close', () => { inflight.delete(req); reject(new Error('closed')); });
                req.on('error', reject);
                req.end();
            });
            r.status = res.statusCode;
            if (r.status !== 200) req.destroy();
            else {
                for await (const d of res) {
                    r.bytes += d.length;
                    if (r.bytes > max) { r.net = 'too_big'; break; }
                    await fh.appendFile(d);
                }
                if (!r.net && !res.complete) r.net = 'cut';
                if (!r.net) { await fh.sync(); r.ok = true; }
            }
        } catch (e) {
            r.net = late ? 'ETIMEDOUT' : closed ? 'closed' : (e && e.code) || 'error';
        } finally {
            clearTimeout(deadline);
            if (fh) await fh.close().catch(() => {});
            if (fh && !r.ok) await fsp.unlink(file).catch(() => {});
        }
        r.ms = Date.now() - t0;
        return r;
    }

    function close() {
        closed = true;
        inflight.forEach((r) => { try { r.destroy(); } catch (e) { /* gone */ } });
        inflight.clear();
    }

    return { call, download, close, usable: !!u };
}

module.exports = { make, baseUrl, MAX_BODY };
