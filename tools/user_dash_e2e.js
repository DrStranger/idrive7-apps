'use strict';
/**
 * user_dash_e2e.js - one own dashboard from the site to the car's folder, every real part in one process and in real time: the receiver
 * (server/receiver.js) on 127.0.0.1, an HTTPS front with a test certificate, the car's link (shared/rec_upload.js) with its job
 * (shared/dash_job.js) and its store (shared/user_dash.js). Run by tools/user_dash_check.js, whose own clock is a made-up one; Node 20 or later.
 *
 *   node tools/user_dash_e2e.js        its last line: { ok, index, file, sent, sha, item, body, states, why } or { ok: false, why }
 *
 * The page's requests are made as the page makes them: a document saved, then sent. Everything it makes is in a temporary folder.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const https = require('https');
const crypto = require('crypto');
const Module = require('module');

const ROOT = path.resolve(__dirname, '..'), SHARED = path.join(ROOT, 'shared'), KIT = path.join(ROOT, 'kit', 'runtime');
// the car's layout: a shared file's require('./kit/x') is kit/runtime/x here
const realResolve = Module._resolveFilename;
Module._resolveFilename = function (req, parent, isMain, opts) {
    const m = /^\.\/kit\/(.+)$/.exec(req);
    if (m && parent && parent.filename && path.dirname(parent.filename) === SHARED) return realResolve.call(this, path.join(KIT, m[1]), parent, isMain, opts);
    return realResolve.call(this, req, parent, isMain, opts);
};
const R = require(path.join(ROOT, 'server', 'receiver.js'));
const RC = require(path.join(__dirname, 'receiver_check.js'));
const testPki = require(path.join(__dirname, 'lib', 'test_pki.js'));
const Uploader = require(path.join(SHARED, 'rec_upload.js'));
const UserDash = require(path.join(SHARED, 'user_dash.js'));
const DashJob = require(path.join(SHARED, 'dash_job.js'));
const D = require(path.join(SHARED, 'dash'));

const HOST = 'rec.test', CAR = 'car-dashe2e', NAME = 'Проба пути';
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'user_dash_e2e-'));
const out = (o) => { try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* left */ } process.stdout.write(JSON.stringify(o) + '\n', () => process.exit(o.ok ? 0 : 1)); };
const fail = (why) => out({ ok: false, why: String(why && why.stack || why).slice(0, 900) });
process.on('uncaughtException', fail);
process.on('unhandledRejection', fail);
setTimeout(() => fail('not done in 60 s'), 60000).unref();
const until = async (what, fn) => { for (let i = 0; i < 2000; i++) { const v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 10)); } throw new Error('never: ' + what); };

(async () => {
    const pki = testPki.make({ host: HOST });
    if (!pki) throw new Error('no test certificate: ' + testPki.why);
    const data = path.join(TMP, 'data'), car = path.join(TMP, 'car'), logs = [], seen = [];
    [data, car, path.join(car, 'rec')].forEach((d) => fs.mkdirSync(d));
    const key = Uploader.urlB64(crypto.randomBytes(32));
    const srv = await R.start({ env: RC.envFor(data, { RECV_TOKENS: CAR + ':' + key, RECV_TG_SUMMARY: 'off' }), sink: (l) => logs.push(String(l)), over: { scrypt: RC.SCRYPT_FAST } });
    const front = https.createServer({ key: pki.ok.key, cert: pki.ok.cert }, (req, res) => {
        const to = http.request({ host: '127.0.0.1', port: srv.port, method: req.method, path: req.url, headers: req.headers, agent: false }, (r) => {
            seen.push({ path: req.url, status: r.statusCode }); res.writeHead(r.statusCode, r.headers); r.pipe(res);
        });
        to.on('error', () => { res.writeHead(502); res.end(); });
        req.pipe(to);
    });
    await new Promise((r) => front.listen(0, '127.0.0.1', r));

    // the owner: saves a document, sends it
    const doc = D.blank('u_000000'); doc.name = NAME;
    doc.elements.push({ id: 'rev', type: 'bar', src: 'rpm', x: 480, y: 440, w: 960, h: 12, min: 0, max: 7000 });
    const b = '----e2e' + crypto.randomBytes(6).toString('hex'), field = (n, v) => '--' + b + '\r\nContent-Disposition: form-data; name="' + n + '"\r\n\r\n' + v + '\r\n';
    const saved = await RC.request(srv, {
        method: 'POST', path: '/dash/save', body: Buffer.from(field('id', '') + field('base', '0') + '--' + b + '\r\nContent-Disposition: form-data; name="file"; filename="dash.json"\r\nContent-Type: application/json\r\n\r\n' + JSON.stringify(doc) + '\r\n--' + b + '--\r\n'),
        headers: { authorization: RC.SESSION, 'content-type': 'multipart/form-data; boundary=' + b, origin: 'http://127.0.0.1:' + srv.port, 'sec-fetch-site': 'same-origin' },
    });
    if (saved.status !== 200) throw new Error('save: ' + saved.status + ' ' + saved.text.slice(0, 200));
    const id = saved.json.id, sent = await RC.formPost(srv, '/dash/send', { id });
    if (sent.status !== 303) throw new Error('send: ' + sent.status);
    const card = async () => (await RC.get(srv, '/ui/api/dash')).json.items.find((x) => x.id === id);
    const states = [(await card()).state];
    // what lies on the server as the version sent
    const all = []; (function walk(d) { fs.readdirSync(d, { withFileTypes: true }).forEach((x) => { const f = path.join(d, x.name); if (x.isDirectory()) walk(f); else all.push(f); }); })(path.join(data, 'dash'));

    // the car: paired, its link up
    fs.writeFileSync(path.join(car, 'uplink.json'), JSON.stringify({ interface: 'vethuplink', ip: '127.0.0.1', prefix: 28, router: '127.0.0.1', dns: ['10.9.9.9'], leaseSeconds: 3600, updated: 1 }));
    fs.writeFileSync(path.join(car, 'rec', 'server.json'), JSON.stringify({ v: 1, host: HOST, port: front.address().port, prefix: '', key, paired: true, ip: null }));
    const log = {}; ['info', 'warn', 'error', 'debug'].forEach((l) => { log[l] = (t) => logs.push(String(t)); });
    const up = new Uploader({
        carId: () => CAR, dataDir: car, dir: path.join(car, 'rec'), log, version: '0.40.0', ca: pki.ca, bindLocal: false,
        globalLeasePath: path.join(car, 'none.json'), statusPath: path.join(car, 'none2.json'), resolve4: (servers, host, cb) => { setImmediate(() => cb(null, ['127.0.0.1'])); return () => {}; },
    });
    const ud = new UserDash({ dataDir: car, version: '0.40.0', log });
    ud.open();
    const job = new DashJob({ dash: ud, up, log });
    up.start(); job.start();
    await until('the file in the car', () => ud.items.get(id) && ud.items.get(id).fresh);
    await until('the site hears of it', async () => (await card()).state === 'car');
    states.push('car');
    const it = ud.items.get(id), f = it.fresh;
    // the car refuses it afterwards (a loss of the renderer): the reason goes to the site with the next question
    ud._bad(it, f, 'link'); job.kick('now');
    const no = await until('the refusal on the site', async () => { const c = await card(); return c.state === 'refused' && c; });
    states.push(no.state);
    const at = (re) => { const x = seen.find((y) => re.test(y.path)); return x ? x.status : null; };
    const same = all.find((p) => sha(fs.readFileSync(p)) === f.sha), told = logs.filter((l) => l.indexOf(NAME) >= 0 || l.indexOf(key) >= 0 || l.indexOf(id) >= 0);
    if (told.length) throw new Error('in a log: ' + told[0].slice(0, 100));
    job.stop(); up.stop(); ud.stop(0);
    front.close(); await srv.close();
    testPki.cleanup(pki);
    out({ ok: true, index: at(/^\/api\/v1\/dash\/index\?/), file: at(/^\/api\/v1\/dash\?id=/), sent: same ? sha(fs.readFileSync(same)) : null, sha: f.sha, item: { id, rev: f.rev, sha: f.sha, bytes: f.body.length, name: f.name }, body: f.body.toString('base64'), states, why: no.text });
})().catch(fail);
