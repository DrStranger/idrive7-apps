'use strict';
/**
 * closed_check.js - checks that closing means closed (Receiver 0.50.0): the real receiver, the real passwd.js and the real Telegram bridge on 127.0.0.1
 * over temp folders, a fake Bot API. Offline; every key, chat and paper here is made up.
 *
 *   node tools/closed_check.js [--verbose]      about 40 s
 *
 * One line per failed check (every one with --verbose), exit 1 on any failure.
 *   1. The chat that is unbound or bound over is told, after the note about the login that did it; also when Telegram is silent then.
 *   2. --logout-all and a new password: the phones, a waiting code and the chat go, the cars' keys only with --cars; with the receiver stopped, with a list
 *      that cannot be written, and who comes in afterwards stays.
 *   3. The key is asked again when the body is in (phone and car); a good key goes on from an address that wrong keys have blocked.
 *   4. What a phone that is out left behind is gone, and one phone cannot use up what the others need.
 */
const fs = require('fs');
const os = require('os');
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const { Writable, PassThrough } = require('stream');
const ROOT = path.resolve(__dirname, '..');
const at = (...p) => path.join(ROOT, ...p);
const RC = require(at('tools', 'receiver_check.js'));
const R = require(at('server', 'receiver.js'));
const TG = require(at('server', 'tg', 'main.js'));
const PW = require(at('server', 'lib', 'passwd.js'));
const VERBOSE = process.argv.indexOf('--verbose') >= 0;

let failed = 0, passed = 0;
function ok(cond, name, detail) {
    if (cond) { passed++; if (VERBOSE) console.log('ok   ' + name); } else { failed++; console.log('FAIL ' + name + (detail !== undefined ? ' -- ' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 900) : '')); }
}
const is = (got, want, name) => ok(JSON.stringify(got) === JSON.stringify(want), name, 'got ' + JSON.stringify(got) + ' want ' + JSON.stringify(want));

const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR, T0 = Date.UTC(2026, 11, 16, 10, 0), TMP = [], LOGS = [];
const TOKEN = '123456:' + 'x'.repeat(35), CAR = 'car-one001', STATIC = 'a'.repeat(40);
let NOW = T0;
const tmpDir = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'closed-')); TMP.push(d); return d; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms) => { const t = Date.now(); while (Date.now() - t < (ms || 15000)) { if (await f()) return true; await sleep(20); } return false; };
const readJ = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return null; } };
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const newKey = () => crypto.randomBytes(32).toString('base64url');
const auth = (k) => ({ authorization: 'Bearer ' + k });

async function start(dir, env, over) {
    return R.start({
        env: RC.envFor(dir, Object.assign({ RECV_MIN_FREE: '0', RECV_TILES: 'off', RECV_DOMAIN: 'rec.example.test', RECV_TRUST_PROXY: '1', RECV_TOKENS: CAR + ':' + STATIC }, env)), sink: (l) => LOGS.push(l),
        over: Object.assign({ now: () => NOW, scrypt: RC.SCRYPT_FAST, reportFirstMs: 100 * HOUR, reportPriceMs: 100 * HOUR }, over)
    });
}
/** The CLI as he runs it, in this process: -> { code, out }. */
async function passwd(dir, args, line) {
    const o = [], sink = () => new Writable({ write(b, e, cb) { o.push(String(b)); cb(); } }), stdin = new PassThrough();
    if (line) stdin.end(line + '\n');
    const code = await PW.main(args, { stdin, stdout: sink(), stderr: sink(), env: { RECV_DATA: dir }, now: () => NOW, scrypt: RC.SCRYPT_FAST });
    return { code, out: o.join('') };
}
const app = (srv, p, k, o) => RC.send(srv, Object.assign({ path: '/api/app/v1/' + p, headers: auth(k) }, o));
const json = (srv, p, k, body, o) => RC.send(srv, Object.assign({ method: 'POST', path: '/api/app/v1/' + p, body: JSON.stringify(body), headers: Object.assign({ 'content-type': 'application/json' }, k ? auth(k) : {}) }, o));
async function phoneCode(srv) { await RC.formPost(srv, '/phones/open', {}); return JSON.parse((await RC.get(srv, '/ui/api/phones')).text).code; }
async function phone(srv, name) {
    const k = newKey(), r = await json(srv, 'pair', null, { code: await phoneCode(srv), key_sha256: sha(k), name: name || 'iPhone', app: '0.10.0' });
    return { k, status: r.status, id: r.json && r.json.id };
}

/** A Bot API of our own: what was sent to whom; down: it answers 502. */
async function telegram() {
    const s = { sent: [], up: [], n: 0, down: false };
    s.sv = http.createServer((q, r) => {
        let b = '';
        q.on('data', (d) => { b += d; });
        q.on('end', () => {
            const m = q.url.split('/').pop(), j = (() => { try { return JSON.parse(b); } catch (e) { return {}; } })();
            const out = (x) => { r.setHeader('content-type', 'application/json'); r.end(JSON.stringify({ ok: true, result: x })); };
            if (m === 'getMe') return out({ id: 1, username: 'made_up_bot' });
            if (m === 'getUpdates') { const l = s.up.filter((u) => u.update_id >= (j.offset || 0)); return l.length ? out(l) : setTimeout(() => out([]), 50); }
            if (m === 'sendMessage') { if (s.down) { r.statusCode = 502; return r.end('{}'); } s.sent.push(j); return out({ message_id: s.sent.length }); }
            return out(true);
        });
    });
    await new Promise((r) => s.sv.listen(0, '127.0.0.1', r));
    s.url = 'http://127.0.0.1:' + s.sv.address().port;
    s.write = (chat, text) => s.up.push({ update_id: ++s.n, message: { message_id: 1000 + s.n, date: Math.floor(NOW / 1000), chat: { id: chat, type: 'private' }, from: { id: chat }, text } });
    s.to = (chat) => s.sent.filter((x) => x.chat_id === chat).map((x) => x.text);
    s.stop = () => { s.sv.close(); s.sv.closeAllConnections(); };
    return s;
}
const bridge = (dir, tg, queueMs) => TG.start({ env: { TG_DATA: path.join(dir, 'tg'), RECV_TG_TOKEN: TOKEN }, sink: (l) => LOGS.push(l), over: { now: () => NOW, api: tg.url, pollTimeoutS: 1, queueEveryMs: queueMs || 50 } });
const chatOf = (dir) => (readJ(path.join(dir, 'tg', 'out', 'chat.json')) || {}).chat_id;
async function bind(srv, dir, tg, chat) {
    await RC.formPost(srv, '/tg/code', {});
    // (the page shows the code only while no chat is bound: one of ours in its place)
    const f = path.join(dir, 'tg', 'in', 'control.json'), c = readJ(f), code = String(crypto.randomInt(0, 1e8)).padStart(8, '0');
    c.bind.code_sha256 = sha(code);
    fs.writeFileSync(f, JSON.stringify(c));
    tg.write(chat, '/start ' + code);
    const n = tg.to(chat).filter((x) => /^Готово/.test(x)).length;
    return until(() => chatOf(dir) === chat && tg.to(chat).filter((x) => /^Готово/.test(x)).length > n);
}

/* ======================= 1. the chat that goes is told ======================= */

async function checkFarewell() {
    const dir = tmpDir(), tg = await telegram(), srv = await start(dir);
    let b = bridge(dir, tg, 400);
    await until(() => (readJ(path.join(dir, 'tg', 'out', 'status.json')) || {}).on === true);
    ok(await bind(srv, dir, tg, 111), '1 the owner binds his chat');
    await until(() => !fs.readdirSync(path.join(dir, 'tg', 'queue')).length);
    tg.sent.length = 0;
    const s = await RC.login(srv, { ip: '198.51.100.66' });
    await until(() => fs.readdirSync(path.join(dir, 'tg', 'queue')).some((f) => /^auth-/.test(f)));
    await RC.formPost(srv, '/tg/unbind', {});
    await until(() => tg.to(111).length >= 2);
    ok(s.r.status === 303 && tg.to(111).length === 2 && /^Вход на сайт/.test(tg.to(111)[0]) && /отвязан/.test(tg.to(111)[1]) && /смените пароль/.test(tg.to(111)[1]) && chatOf(dir) === null, '1 a login and «Отвязать» at once: the chat hears of the login, then that it is out', tg.to(111));
    await bind(srv, dir, tg, 111);
    tg.sent.length = 0;
    ok(await bind(srv, dir, tg, 666), '1 another chat is bound over it');
    await until(() => tg.to(111).length >= 1);
    await sleep(500);
    ok(tg.to(111).length === 1 && /другой чат/.test(tg.to(111)[0]) && tg.to(666).length === 1 && !tg.to(666).some((x) => /другой чат|отвязан/.test(x)), '1 ... the former one is told, the new one only greeted', tg.sent);
    await bind(srv, dir, tg, 666);
    await sleep(600);
    is([tg.to(111).length, tg.to(666).filter((x) => /другой чат|отвязан/.test(x)).length], [1, 0], '1 the same chat once more: nobody is told that he is out');
    // Telegram does not answer, and the bridge ends meanwhile
    tg.sent.length = 0;
    tg.down = true;
    await RC.formPost(srv, '/tg/unbind', {});
    await until(() => chatOf(dir) === null);
    await b.close();
    tg.down = false;
    is([chatOf(dir), tg.sent.length, (readJ(path.join(dir, 'tg', 'out', 'state.json')).bye || []).length], [null, 0, 1], '1 Telegram is silent: the chat is out all the same, its message is kept');
    b = bridge(dir, tg);
    await until(() => tg.to(666).length >= 1);
    await sleep(200);
    ok(tg.to(666).length === 1 && /отвязан/.test(tg.to(666)[0]) && !readJ(path.join(dir, 'tg', 'out', 'state.json')).bye.length, '1 ... and sent once by the next bridge', tg.sent);
    await b.close();
    await srv.close();
    tg.stop();
}

/* ======================= 2. everybody out ======================= */

async function pairCar(srv, ua) {
    const k = newKey();
    await RC.formPost(srv, '/cars/open', {});
    await RC.send(srv, { method: 'POST', path: '/api/v1/pair', headers: { 'content-type': 'application/json', 'user-agent': ua || 'cat-clusters/0.45.2' }, body: JSON.stringify({ car: CAR, key_sha256: sha(k), app: '0.45.2' }) });
    const p = srv.keys.pendingList().find((x) => x.sha === sha(k));
    await RC.formPost(srv, '/cars/approve', { id: p.id });
    return k;
}
const ping = async (srv, k) => (await RC.send(srv, { path: '/api/v1/ping', headers: auth(k) })).status;
const state = async (srv, k) => (await app(srv, 'ping', k)).status;
const quiet = (dir) => until(() => !fs.existsSync(path.join(dir, 'auth', 'close.json')) && !fs.existsSync(path.join(dir, 'auth', 'closing.json')), 10000);

async function checkClosing() {
    const dir = tmpDir(), tg = await telegram();
    let srv = await start(dir);
    const b = bridge(dir, tg);
    await until(() => (readJ(path.join(dir, 'tg', 'out', 'status.json')) || {}).on === true);
    await bind(srv, dir, tg, 111);
    const a = await phone(srv), car = await pairCar(srv);
    is([a.status, await state(srv, a.k), await ping(srv, car), await ping(srv, STATIC)], [201, 200, 200, 200], '2 a phone, a car and the chat are in');
    let r = await passwd(dir, ['--unlock']);
    await sleep(2500);
    is([r.code, await state(srv, a.k), chatOf(dir)], [0, 200, 111], '2 --unlock closes nothing');
    const code = await phoneCode(srv);
    await RC.formPost(srv, '/cars/open', {});
    tg.sent.length = 0;
    r = await passwd(dir, ['--logout-all']);
    ok(r.code === 0 && /Телефоны с приложением отключены \(1\)/.test(r.out) && /Чат Telegram отвязан/.test(r.out) && /Ключи машин остались[^]*car-one001, Cat Clusters/.test(r.out) && !r.out.includes(sha(car).slice(0, 8)), '2 --logout-all says what else it ends and names the cars that stay', r.out);
    await quiet(dir);
    await until(() => tg.to(111).length > 0 && chatOf(dir) === null);
    const late = await json(srv, 'pair', null, { code, key_sha256: sha(newKey()), name: 'x', app: '0.10.0' });
    const out = await app(srv, 'state', a.k);
    is([out.status, out.json, late.status, srv.keys.windowLeft(), await ping(srv, car), await ping(srv, STATIC)], [401, { ok: false, error: 'bad_token', retry: 'never' }, 403, 0, 200, 200],
        '2 ... the phone is out with the answer of «Отключить», so is a waiting code, the pairing of cars is closed; the cars go on');
    ok(chatOf(dir) === null && tg.to(111).length === 1 && /закрыли все входы/.test(tg.to(111)[0]) && readJ(path.join(dir, 'phones.json')).phones.length === 0, '2 ... the chat is out and told why', tg.sent);

    // who comes in afterwards stays, over a restart too
    RC.forget(srv);
    const c = await phone(srv);
    await sleep(2300);
    await srv.close();
    srv = await start(dir);
    is([c.status, await state(srv, c.k), await state(srv, a.k)], [201, 200, 401], '2 a phone paired afterwards stays, also after a restart; the old one stays out');

    // the receiver is stopped meanwhile; a new password; the cars too
    await bind(srv, dir, tg, 111);
    await srv.close();
    r = await passwd(dir, ['--stdin', '--cars'], 'another-made-up-password');
    ok(r.code === 0 && /Ключи машин отключены \(1\)/.test(r.out), '2 a new password with --cars, the receiver stopped', r.out);
    srv = await start(dir);
    is([await state(srv, c.k), await ping(srv, car), await ping(srv, STATIC), readJ(path.join(dir, 'keys.json')).cars[CAR].keys.length], [401, 401, 200, 0], '2 ... the first request finds the phone and the car out; the test key of .env stays');
    await until(() => chatOf(dir) === null);
    is(chatOf(dir), null, '2 ... and the chat');
    await srv.close();

    // phones.json cannot be written: out at once all the same, and the note stays until it is on the disk
    const dir2 = tmpDir();
    srv = await start(dir2);
    const p = await phone(srv), real = srv.store.writeAtomic;
    let bad = true;
    srv.store.writeAtomic = function (f, ...x) { return bad && /phones\.json$/.test(f) ? Promise.reject(Object.assign(new Error('full'), { code: 'ENOSPC' })) : real.call(this, f, ...x); };
    await passwd(dir2, ['--logout-all']);
    await until(async () => (await state(srv, p.k)) === 401, 6000);
    is([await state(srv, p.k), readJ(path.join(dir2, 'phones.json')).phones.length, fs.existsSync(path.join(dir2, 'auth', 'closing.json'))], [401, 1, true], '2 a full disk: the phone is out at once, the note stays');
    await srv.close();
    bad = false;
    srv = await start(dir2);
    is([await state(srv, p.k), readJ(path.join(dir2, 'phones.json')).phones.length, fs.existsSync(path.join(dir2, 'auth', 'closing.json'))], [401, 0, false], '2 ... and the next start finishes it');
    await srv.close();
    // the note cannot be written: said, exit 3
    fs.mkdirSync(path.join(dir2, 'auth', 'close.json', 'x'), { recursive: true });
    r = await passwd(dir2, ['--logout-all']);
    ok(r.code === 3 && /НЕ отключены/.test(r.out), '2 the note cannot be written: he is told that the phones are still in', r);
    r = await passwd(dir2, ['--status', '--cars']);
    is(r.code, 2, '2 --cars goes only with what closes');
    await b.close();
    tg.stop();
}

/* ======================= 3. the key: again after the body, and never blocked by others ======================= */

/** A request whose body waits in the middle until go(): -> { go, answer }. */
function slow(srv, p, headers, body) {
    const buf = Buffer.from(body);
    const req = http.request({ host: '127.0.0.1', port: srv.port, method: 'POST', path: p, headers: Object.assign({ 'content-length': String(buf.length) }, headers) });
    const answer = new Promise((resolve, reject) => {
        req.on('response', (r) => { let t = ''; r.on('data', (d) => { t += d; }); r.on('end', () => resolve([r.statusCode, (() => { try { return JSON.parse(t).error || null; } catch (e) { return t; } })()])); });
        req.on('error', reject);
    });
    req.write(buf.subarray(0, 5));
    return { answer, go: () => req.end(buf.subarray(5)) };
}

/** The bridge as the receiver sees it, reading papers (no bridge runs here). */
function playBridge(dir) {
    fs.mkdirSync(path.join(dir, 'tg', 'out'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'tg', 'out', 'status.json'), JSON.stringify({ on: true, why: null, at: NOW, chat: false, papers: { on: true, why: null, month_usd: 0, limit_usd: 10, month_n: 0 } }));
}

async function checkKeys() {
    const dir = tmpDir(), srv = await start(dir, { RECV_TG_TOKEN: TOKEN, RECV_CLAUDE_KEY: 'made-up' });
    const car = await pairCar(srv), mine = await phone(srv);
    playBridge(dir);
    const js = { 'content-type': 'application/json' }, id = 'ab'.repeat(16), jpg = Buffer.concat([Buffer.from([255, 216, 255, 224]), Buffer.alloc(400, 1)]);
    const posts = [
        ['paper/delete', js, JSON.stringify({ id: '1790000000000-1' })], ['paper/ok', js, JSON.stringify({ ids: ['1790000000000-1'] })], ['me', js, JSON.stringify({ tone: 'plain' })],
        ['health/mark', js, JSON.stringify({ do: 'mute', key: 'x' })], ['car/card', js, JSON.stringify({ do: 'x' })], ['say', js, JSON.stringify({ id, text: 'made up', at: T0, tz: 'UTC' })],
        ['upload/send', js, JSON.stringify({ id, pages: 1 })], ['upload/page?id=' + id + '&i=1', { 'content-type': 'image/jpeg' }, jpg]
    ];
    const got = [];
    for (const [p, h, body] of posts) {
        const x = await phone(srv), r = slow(srv, '/api/app/v1/' + p, Object.assign({}, h, auth(x.k)), body);
        await sleep(120);
        await RC.formPost(srv, '/phones/revoke', { id: x.id });
        r.go();
        const a = await r.answer;
        got.push(p.split('?')[0] + ' ' + a.join(' '));
    }
    is(got, posts.map((x) => x[0].split('?')[0] + ' 401 bad_token'), '3 «Отключить» while a body is on its way: 401 as for any key that is not in, nothing done');
    const up = path.join(dir, 'tg', 'in', 'up');
    is([fs.existsSync(up) ? fs.readdirSync(up) : [], fs.existsSync(path.join(dir, 'me.json'))], [[], false], '3 ... no page kept, no setting changed');
    const zlib = require('zlib'), z = zlib.gzipSync('made up'), h = { 'content-type': 'application/gzip', 'x-car-id': CAR, 'x-log-name': 'app.log', 'x-sha256': crypto.createHash('sha256').update(z).digest('hex'), 'user-agent': 'cat-clusters/0.45.2' };
    const held = slow(srv, '/api/v1/logs', Object.assign({}, h, auth(car)), z), sg = slow(srv, '/api/v1/segments', Object.assign({ 'x-rec-format': '1', 'x-trip-id': '20261216-0900-aaaa01', 'x-seq': '1' }, h, auth(car)), z);
    await sleep(150);
    await RC.formPost(srv, '/cars/revoke', { car: CAR, fp: sha(car).slice(0, 8) });
    held.go();
    sg.go();
    is([await held.answer, await sg.answer, await ping(srv, car)], [[401, 'bad_token'], [401, 'bad_token'], 401], '3 the same for the car: 401 as for a key that is not known (it keeps its files)');
    ok(!fs.existsSync(path.join(dir, 'cars', CAR, 'logs')) || !fs.readdirSync(path.join(dir, 'cars', CAR, 'logs')).length, '3 ... nothing stored');

    const from = '203.0.113.9', at2 = (p, k) => RC.send(srv, { path: p, headers: k ? auth(k) : {}, ip: from });
    for (let i = 0; i < 21; i++) { await at2('/api/app/v1/ping', 'p'.repeat(30) + i); await at2('/api/v1/ping', 'c'.repeat(30) + i); }
    const c2 = await pairCar(srv);
    is([(await at2('/api/app/v1/ping', newKey())).status, (await at2('/api/app/v1/ping')).status, (await at2('/api/v1/ping', newKey())).status, (await at2('/api/app/v1/ping', mine.k)).status, (await at2('/api/v1/ping', c2)).status, (await at2('/api/v1/ping', STATIC)).status],
        [429, 429, 429, 200, 200, 200], '3 21 wrong keys from an address: wrong ones wait, the phone and the cars there go on');
    await srv.close();
}

/* ======================= 4. a phone that is out leaves nothing behind ======================= */

const JPG = Buffer.concat([Buffer.from([255, 216, 255, 224]), Buffer.alloc(400, 1)]);
const hex = () => crypto.randomBytes(16).toString('hex');
const pageOf = async (srv, k, id, i) => { const r = await RC.send(srv, { method: 'POST', path: '/api/app/v1/upload/page?id=' + id + '&i=' + i, headers: Object.assign({ 'content-type': 'image/jpeg' }, auth(k)), body: JPG }); return r.status + (r.json && r.json.error ? ' ' + r.json.error : ''); };
async function paperOf(srv, k) {
    const id = hex(), p = await pageOf(srv, k, id, 1), r = p === '201' ? await json(srv, 'upload/send', k, { id, pages: 1 }) : null;
    return r ? r.status + (r.json.error ? ' ' + r.json.error : '') : p;
}
const until429 = async (f) => { let n = 0, r = ''; for (; n < 60; n++) { r = await f(n); if (r !== '201') break; } return [n, r]; };

async function checkLeft() {
    const dir = tmpDir(), up = path.join(dir, 'tg', 'in', 'up'), files = () => fs.readdirSync(up).length;
    playBridge(dir);
    let srv = await start(dir, {}, { upRoomFiles: 60, upDayMax: 12, upWaitMax: 100 });
    const a = await phone(srv, 'a'), one = hex();
    is(await until429((n) => pageOf(srv, a.k, n < 10 ? one : one.slice(1) + n % 10, n % 10 + 1)).then(() => files() >= 10), true, '4 a phone alone sends pages');
    const b = await phone(srv, 'b');
    let k = 0, id = hex();
    const got = await until429(() => { if (k === 10) { k = 0; id = hex(); } return pageOf(srv, a.k, id, ++k); });
    const at1 = files();
    is([got[1], at1, await pageOf(srv, b.k, hex(), 1)], ['429 too_many_waiting', 40, '201'], '4 with a second one on the list it may fill the room up to the part of the other one');
    // over a restart it is still known whose they are
    await srv.close();
    srv = await start(dir, {}, { upRoomFiles: 60, upDayMax: 12, upWaitMax: 100 });
    playBridge(dir);
    await RC.formPost(srv, '/phones/revoke', { id: a.id });
    await until(() => files() === 1);
    is(files(), 1, '4 «Отключить»: its pages without a «send» are gone, the other phone\'s page is there');

    const c = await phone(srv, 'c'), day = await until429(() => paperOf(srv, c.k));
    is([day, (await app(srv, 'papers', c.k)).json.send.on, (await app(srv, 'papers', b.k)).json.send.on, await paperOf(srv, b.k)], [[9, '429 day_limit'], false, true, '201'], '4 the day: one phone takes 9 of 12, 3 are the other one\'s');
    const kept = files();
    await RC.formPost(srv, '/phones/revoke', { id: c.id });
    await sleep(150);
    const stayed = files(), r = await until429(() => paperOf(srv, b.k));
    is([kept - stayed, r], [1, [11, '429 day_limit']], '4 it is taken off: what it had handed over stays (only the page of the refused one goes), and the other one has its whole day');
    await srv.close();
}

(async () => {
    const only = process.argv.slice(2).filter((x) => /^\d$/.test(x)), all = [checkFarewell, checkClosing, checkKeys, checkLeft];
    for (let i = 0; i < all.length; i++) if (!only.length || only.indexOf(String(i + 1)) >= 0) { NOW = T0; await all[i](); }
    const text = LOGS.map((l) => (typeof l === 'string' ? l : JSON.stringify(l))).join('\n');
    ok(!/another-made-up-password|made_up_bot|"chat_id"/.test(text), 'the log has no password and no chat');
    TMP.forEach((d) => { try { fs.rmSync(d, { recursive: true, force: true }); } catch (e) { /* the system cleans it */ } });
    console.log('closed_check: ' + passed + ' passed, ' + failed + ' failed');
    process.exit(failed ? 1 : 0);
})().catch((e) => { console.log('FAIL ' + (e && e.stack || e)); process.exit(1); });
