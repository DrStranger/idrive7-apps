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
 *   5. A phone's key cannot empty the history in a minute, and the 1001st mark pushes out nothing.
 *   6. Who is logged in is shown and the others can be ended; a copy of a replaced cookie ends its session.
 *   7. The password of .env opens nothing once the command has set another one.
 */
const fs = require('fs');
const os = require('os');
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');
const { Writable, PassThrough } = require('stream');
const ROOT = path.resolve(__dirname, '..');
const at = (...p) => path.join(ROOT, ...p);
const F = require(at('shared', 'rec_format.js'));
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
        over: Object.assign({ now: () => NOW, scrypt: RC.SCRYPT_FAST, reportFirstMs: 100 * HOUR, reportPriceMs: 100 * HOUR, reportHook: (h) => { start.hook = h; } }, over)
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

/** A Bot API of our own: what was sent to whom; down: it answers 502 (a RegExp: but to such texts). */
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
            if (m === 'sendMessage') { if (s.down === true || (s.down && !s.down.test(j.text))) { r.statusCode = 502; return r.end('{}'); } s.sent.push(j); return out({ message_id: s.sent.length }); }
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
async function bind(srv, dir, tg, chat, ms) {
    await RC.formPost(srv, '/tg/code', {});
    // (the page shows the code only while no chat is bound: one of ours in its place)
    const f = path.join(dir, 'tg', 'in', 'control.json'), c = readJ(f), code = String(crypto.randomInt(0, 1e8)).padStart(8, '0');
    c.bind.code_sha256 = sha(code);
    fs.writeFileSync(f, JSON.stringify(c));
    tg.write(chat, '/start ' + code);
    const n = tg.to(chat).filter((x) => /^Готово/.test(x)).length;
    return until(() => chatOf(dir) === chat && tg.to(chat).filter((x) => /^Готово/.test(x)).length > n, ms);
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
    // the disk takes nothing: the new chat is not bound, so the one that stays must not hear that it is out, and the note about the login is still his
    await b.close();
    fs.chmodSync(path.join(dir, 'tg', 'tmp-n'), 0o700);
    b = bridge(dir, tg, 200);
    await until(() => b.state.ready);
    tg.sent.length = 0;
    fs.chmodSync(path.join(dir, 'tg', 'tmp-n'), 0o500);
    await bind(srv, dir, tg, 777, 1500);
    await RC.login(srv, { ip: '198.51.100.67' });
    await until(() => tg.to(666).length >= 1);
    is([chatOf(dir), tg.to(777).map((x) => x.slice(0, 22)), tg.to(666).map((x) => x.slice(0, 12)), b.state.state.bye.length], [666, ['Не получилось записать'], ['Вход на сайт'], 0], '1 a chat that cannot be written down is not bound: the bound one is told nothing of it and still hears of a login');
    fs.chmodSync(path.join(dir, 'tg', 'tmp-n'), 0o700);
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
    // what waits for the chats that are out has a bound, also when Telegram is silent for long and every note is as long as a message may be
    b = bridge(dir, tg);
    await until(() => b.state.ready);
    tg.down = /^Готово/;
    for (let i = 0; i < 7; i++) {
        for (let k = 0; k < 50; k++) fs.writeFileSync(path.join(dir, 'tg', 'queue', 'auth-login-' + NOW + '-' + i + 'x' + k + '.json'), JSON.stringify({ id: 'auth-login-' + NOW + '-' + i + 'x' + k, kind: 'login', text: '\u0416'.repeat(4096), silent: false, created: NOW }));
        await RC.formPost(srv, '/tg/code', {});
        const f = path.join(dir, 'tg', 'in', 'control.json'), c = readJ(f), code = String(crypto.randomInt(0, 1e8)).padStart(8, '0');
        c.bind.code_sha256 = sha(code);
        fs.writeFileSync(f, JSON.stringify(c));
        tg.write(900 + i, '/start ' + code);
        if (!(await until(() => chatOf(dir) === 900 + i))) break;
    }
    await b.close();
    const st = path.join(dir, 'tg', 'out', 'state.json'), size = fs.statSync(st).size, waits = readJ(st).bye;
    is([chatOf(dir), waits.length, waits.every((x) => x.say.length === 51), size < 1048576], [906, 5, true, true], '1 seven chats in a row, Telegram silent, fifty notes each: five wait, and the file can be read back (' + size + ' bytes)');
    b = bridge(dir, tg);
    ok(await until(() => b.state.ready, 5000), '1 ... by the next bridge too');
    tg.down = false;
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

/** A form, a JSON and a file of the site that were on their way when the login ended. */
async function checkHeldForms() {
    const dir = tmpDir(), srv = await start(dir), one = await RC.login(srv, { ip: '198.51.100.20' }), origin = 'https://rec.example.test';
    const get = async (who, p) => (await RC.send(srv, { path: p, headers: { cookie: who.cookie } }));
    const csrf = (s) => (/name="csrf"\s+value="([^"]+)"|name="_csrf" value="([^"]+)"/.exec(s) || []).slice(1).find(Boolean);
    const tok = csrf((await get(one, '/cars?old=1')).text), h = { cookie: one.cookie, origin, 'sec-fetch-site': 'same-origin', 'x-csrf-token': tok, host: 'rec.example.test' };
    const form = Object.assign({ 'content-type': 'application/x-www-form-urlencoded' }, h), b = 'BoUnD', file = '--' + b + '\r\ncontent-disposition: form-data; name="file"; filename="a.csv"\r\n\r\nmade up\r\n--' + b + '--\r\n';
    const good = slow(srv, '/cars/open', form, 'x=1234567');
    await sleep(100);
    good.go();
    is([(await good.answer)[0], srv.keys.windowLeft() > 0], [303, true], '3 the site: a slow form of a login that stands is carried out');
    await RC.formPost(srv, '/cars/close', {});
    const held = [slow(srv, '/cars/open', form, 'x=1234567'), slow(srv, '/ui/api/health/mark?car=' + CAR, Object.assign({ 'content-type': 'application/json' }, h), JSON.stringify({ do: 'mute' })),
        slow(srv, '/racebox/upload', Object.assign({ 'content-type': 'multipart/form-data; boundary=' + b }, h), file), slow(srv, '/dash/save', Object.assign({ 'content-type': 'multipart/form-data; boundary=' + b }, h), file)];
    await sleep(200);
    const was = srv.keys.windowLeft();
    await passwd(dir, ['--logout-all']);
    await sleep(50);
    held.forEach((x) => x.go());
    const got = await Promise.all(held.map((x) => x.answer));
    is([was, got.map((x) => x[0]), srv.keys.windowLeft()], [0, [401, 401, 401, 401], 0], '3 ... --logout-all while they were on their way: all refused, no pairing is opened');
    await srv.close();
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
    const z = zlib.gzipSync('made up'), h = { 'content-type': 'application/gzip', 'x-car-id': CAR, 'x-log-name': 'app.log', 'x-sha256': crypto.createHash('sha256').update(z).digest('hex'), 'user-agent': 'cat-clusters/0.45.2' };
    const held = slow(srv, '/api/v1/logs', Object.assign({}, h, auth(car)), z), sg = slow(srv, '/api/v1/segments', Object.assign({ 'x-rec-format': '1', 'x-trip-id': '20261216-0900-aaaa01', 'x-seq': '1' }, h, auth(car)), z);
    await sleep(150);
    await RC.formPost(srv, '/cars/revoke', { car: CAR, fp: sha(car).slice(0, 8) });
    held.go();
    sg.go();
    is([await held.answer, await sg.answer, await ping(srv, car)], [[401, 'bad_token'], [401, 'bad_token'], 401], '3 the same for the car: 401 as for a key that is not known (it keeps its files)');
    // the other bodies of a car, and the site's
    for (const [p, body] of [['cams/marks', { marks: [{ id: 'mark-held1', t: NOW, lat: 44.5, lon: 20.5, hdg: 90, kmh: 50, kind: 'camera' }] }], ['faults', { v: 1 }]]) {
        const k = await pairCar(srv), r = slow(srv, '/api/v1/' + p, Object.assign({ 'x-car-id': CAR }, js, auth(k)), JSON.stringify(body));
        await sleep(150);
        await RC.formPost(srv, '/cars/revoke', { car: CAR, fp: sha(k).slice(0, 8) });
        r.go();
        is(await r.answer, [401, 'bad_token'], '3 ' + p + ' as well');
    }
    ok(!fs.existsSync(path.join(dir, 'cams', 'in', 'marks.json')) && !fs.existsSync(path.join(dir, 'faults', CAR + '.json')), '3 ... nothing of it stored');
    await checkHeldForms();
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

/* ======================= 5. what a phone may take away ======================= */

/** A trip of 5 minutes ending at `end`, with a level, a range and an odometer. */
async function drive(srv, name, end, odo) {
    const n = 750, mono0 = 7200000, off = end - (mono0 + 300000), rows = [], held = {};
    const vals = { speed_kmh: (t) => (t < 5 ? t * 10 : 50), range_km: () => 420, fuel_l: () => 35, odo_km: (t) => Math.round(odo[0] + (odo[1] - odo[0]) * Math.min(1, t / 290)) };
    for (let i = 0; i < n; i++) {
        const flags = new Array(F.KEYS.length).fill(false);
        Object.keys(vals).forEach((k) => { const c = F.cell(k, vals[k](i * 0.4)); if (held[k] !== c) { held[k] = c; flags[F.INDEX[k]] = true; } });
        const m = mono0 + i * 400;
        rows.push([m + off, m, F.freshHex(flags, F.KEYS.length)].concat(F.KEYS.map((k) => held[k] || '')).join(','));
    }
    const meta = {
        v: 1, car: CAR, trip: name, seq: 0, n: 1, final: true, why: 'end', app: '0.30.0', node: 'v8.16.2', boot: '3f1c2b9a-0000-4000-8000-0000000000b1', clock: 'ok', off_ms: off, tz_min: 60,
        mono0, mono1: mono0 + (n - 1) * 400, rows: n, cols: F.KEYS.length + 3, upd: {}, lost: 0
    };
    const gz = zlib.gzipSync(Buffer.from(F.segmentText(meta, F.KEYS, rows))), r = await RC.upload(srv, STATIC, { gz, sha: sha(gz), meta });
    if (r.status !== 201) throw new Error('upload ' + r.status + ' ' + r.text);
}

async function checkTaken() {
    const dir = tmpDir(), H = require(at('server', 'lib', 'health.js')), rm = [], tg = path.join(dir, 'tg');
    playBridge(dir);
    fs.writeFileSync(path.join(tg, 'out', 'chat.json'), JSON.stringify({ chat_id: 111, bound_at: 1, bind_n: 1 }));
    const srv = await start(dir), a = await phone(srv, 'made-up phone'), b = await phone(srv, 'b');
    const notes = () => fs.readdirSync(path.join(tg, 'queue')).filter((f) => /^auth-taken/.test(f)).map((f) => readJ(path.join(tg, 'queue', f)).text);
    // 62 papers as the bridge gives them
    const Paper = require(at('server', 'lib', 'paper.js')), N0 = T0 - DAY, ids = Array.from({ length: 62 }, (_, i) => (N0 + i * 1000) + '-1'), left = async () => (await app(srv, 'papers', b.k)).json.papers.length;
    const result = Paper.clean({ papers: [{ kind: 'service', title: 'made up', pages: [1], currency: 'EUR', date: '2026-12-01', total: 10 }] }, T0).papers;
    fs.mkdirSync(path.join(tg, 'out', 'papers'), { recursive: true });
    ids.forEach((x) => fs.writeFileSync(path.join(tg, 'out', 'papers', x + '.jpg'), JPG));
    fs.writeFileSync(path.join(tg, 'out', 'papers.json'), JSON.stringify({ v: 1, spent: {}, papers: ids.map((x, i) => ({ n: N0 + i * 1000, u: [i + 1], mg: null, at: N0, note: null, re: null, of: null, pages: [{ f: 'made-up', kind: 'photo', mid: i + 1, name: x + '.jpg', size: JPG.length }], state: 'read', tries: 1, bills: 1, next: 0, why: null, told: null, result, model: 'made-up', usd: 0, done: N0 })) }));
    await start.hook.priceLook();
    is(await left(), 62, '5 62 papers are here');
    for (let i = 0; i < 40; i++) { NOW += 2000; rm.push(await json(srv, 'paper/delete', a.k, { id: (1690000000000 + i) + '-1' })); }
    is([rm.filter((r) => r.status === 200).length, notes().length], [40, 0], '5 40 deletions of papers that are gone already: 200 each, and none counts');
    rm.length = 0;
    for (let i = 0; i < 32; i++) { NOW += 2000; rm.push(await json(srv, 'paper/delete', a.k, { id: ids[i] })); }
    const last = rm[31];
    is([await left(), /^За сутки с одного телефона можно удалить 30 документов\. Следующий — через 24 часа/.test(last.json.text)], [32, true], '5 ... 30 papers went, and the refusal has words of its own');
    is([rm.slice(0, 30).every((r) => r.status === 200), rm[30].status, last.json && last.json.error, last.json && last.json.retry, Number(last.headers['retry-after']) > 80000, (await json(srv, 'paper/delete', b.k, { id: '1790000000000-1' })).status],
        [true, 429, 'too_many_changes', 'backoff', true, 200], '5 30 papers deleted by one phone in a day, then it waits; the other phone goes on');
    await until(() => notes().length > 0);
    ok(notes().length === 1 && /made-up phone за сутки удалил документов: 10\. Больше 30/.test(notes()[0]), '5 ... Telegram says so once, at the 10th', notes());
    NOW += DAY;
    is((await json(srv, 'paper/delete', a.k, { id: ids[30] })).status, 200, '5 ... a day later it may again');
    // all at once: the count goes by what has begun
    NOW += DAY;
    const burst = await Promise.all(ids.slice(31).map((id) => json(srv, 'paper/delete', a.k, { id })));
    is([burst.filter((r) => r.status === 200).length, burst.filter((r) => r.status === 429).length, await left()], [30, 1, 1], '5 31 deletions sent at once: 30 are done, the last paper stays');

    await drive(srv, '20261217-0900-aaa001', NOW - HOUR, [50000, 50004]);
    NOW += MIN;
    await start.hook.sweep();
    const undo = [], T = async () => (await app(srv, 'health', a.k)).json;
    for (let i = 0; i < 31; i++) {
        NOW += 4000;
        const m = hex(), r = await json(srv, 'health/mark', a.k, { id: m, rev: (await T()).rev, do: 'done', row: 'oil', date: '2026-11-1' + i % 10, km: 1000 + i });
        undo.push([r.status, (await json(srv, 'health/mark', a.k, { id: hex(), rev: r.json.rev, do: 'undo', of: m })).status]);
    }
    ok(undo.slice(0, 30).every((x) => x.join() === '201,201') && undo[30].join() === '201,429', '5 marks: 30 taken back in a day, then 429; to add goes on', undo);
    const no = await json(srv, 'health/mark', a.k, { id: hex(), rev: (await T()).rev, do: 'undo', of: 'f'.repeat(32) });
    is([no.status, no.json.error, no.json.retry, /^За сутки с одного телефона можно отменить 30 отметок\. Следующую — через 24 часа/.test(no.json.text), Number(no.headers['retry-after']) > 80000], [429, 'bad_value', 'backoff', true, true], '5 ... in words that the app shows as they are, not «in a minute»');
    NOW += DAY;
    const many = [], put = [];
    for (let i = 0; i < 33; i++) { NOW += 2000; const m = hex(); put.push((await json(srv, 'health/mark', a.k, { id: m, rev: (await T()).rev, do: 'done', row: 'oil', date: '2026-11-01', km: 3000 + i })).status); many.push(m); }
    NOW += 61000;
    const rev = (await T()).rev, back = await Promise.all(many.map((of) => json(srv, 'health/mark', a.k, { id: hex(), rev, do: 'undo', of })));
    const done = back.filter((r) => r.status === 201).length;
    ok(put.every((x) => x === 201) && done <= 30 && back.some((r) => r.status === 429) && back.every((r) => [201, 409, 429].indexOf(r.status) >= 0), '5 ... 33 at once: no more than 30', back.map((r) => r.status));
    await srv.close();

    const mk = (i, o) => Object.assign({ id: String(i).padStart(32, '0'), n: i, at: T0, on: true }, o), oil = (i) => mk(i, { do: 'done', rows: ['oil'], date: '2025-11-01', km: 30000 + i, paper: null, set: null, next: null });
    const asks = (n) => ({ v: 1, n: 1000, list: Array.from({ length: 1000 }, (_, i) => (i < n ? mk(i + 1, { do: 'hide', rows: null, ask: (i + 1) + '-1:oil' }) : oil(i + 1))), seen: [], gone: [], told: [] });
    const c = { now: T0, T: { answer: { today: '2026-12-16', odo: null, rows: [] }, S: { now: null } }, papers: [], again: () => c.T }, body = { id: hex(), rev: 1000, do: 'hide', ask: '5000-1:oil' };
    const has = (m) => m && [m.list.length, m.list.filter((x) => x.do === 'done').length];
    const full = H.mark(asks(0), body, c), one = H.mark(asks(1), body, c), work = H.mark(asks(1), { id: hex(), rev: 1000, do: 'mute', row: 'oil' }, c), room = H.mark(Object.assign(asks(1), { list: asks(1).list.slice(1) }), body, c);
    is([full.status, full.body.error, /1000/.test(full.body.text), full.marks, one.marks, work.marks, has(room.marks)], [422, 'bad_value', true, null, null, null, [1000, 999]],
        '5 the 1001st mark is refused in words: nothing that he wrote down goes for it, no «Больше не спрошу» either');
}

/* ======================= 6. the logins of the site ======================= */

async function checkLogins() {
    const dir = tmpDir(), nm = (srv) => srv.auth.names.sid, notes = () => fs.readdirSync(path.join(dir, 'tg', 'queue')).filter((f) => /^auth-replaced/.test(f)).map((f) => readJ(path.join(dir, 'tg', 'queue', f)).text);
    playBridge(dir);
    fs.writeFileSync(path.join(dir, 'tg', 'out', 'chat.json'), JSON.stringify({ chat_id: 111, bound_at: 1, bind_n: 1 }));
    let srv = await start(dir);
    const go = async (c, p) => { const r = await RC.send(srv, { path: p || '/ui/api/logins', headers: { cookie: c.v } }), s = RC.setCookie(r, nm(srv)); if (s) c.v = nm(srv) + '=' + s; return r; };
    const mine = await RC.login(srv), other = await RC.login(srv, { ua: 'Mozilla/5.0 (Windows NT 10.0) OPR/99', ip: '198.51.100.66' }), me = { v: mine.cookie }, him = { v: other.cookie };
    const l = (await go(me)).json;
    is([l.message, l.logins.map((x) => [x.ua, x.me]).sort(), Object.keys(l.logins[0])], [null, [['Mac · Safari', true], ['Windows · Opera', false]], ['ua', 'created', 'seen', 'me']], '6 GET /ui/api/logins: both devices, which one is his, no address');
    const old = (await go(me, '/cars?old=1')).text;
    ok(/Windows · Opera/.test(old) && /Mac · Safari \(это вы\)/.test(old) && /action="\/logins\/others"/.test(old), '6 the plain page shows them too');
    const post = (csrf) => RC.send(srv, { method: 'POST', path: '/logins/others', body: '', headers: Object.assign({ cookie: me.v, origin: 'http://127.0.0.1:' + srv.port, 'sec-fetch-site': 'same-origin' }, csrf ? { 'x-csrf-token': csrf } : {}) });
    is([(await post(null)).status, (await go(him)).status], [403, 200], '6 without the token of the page nothing ends');
    const r = await post(mine.csrf);
    is([r.status, r.headers.location, (await go(me)).json.logins.length, (await go(him)).status], [303, '/cars?m=others', 1, 401], '6 «Закрыть остальные»: his own stays, the other one is out');

    // his cookie was copied; the copy is used first after 24 h
    const copy = { v: me.v };
    NOW += 25 * HOUR;
    is([(await go(copy)).status, copy.v !== me.v], [200, true], '6 the copy comes first and gets the new id');
    NOW += 60000;
    const early = { v: me.v };
    is((await go(early)).status, 200, '6 within 120 s the replaced id works (answers that were on their way)');
    NOW += HOUR;
    await srv.close();
    srv = await start(dir);
    const back = await go(me, '/cars');
    is([back.status, back.headers.location, (await go(copy)).status], [303, '/login?next=%2Fcars', 401], '6 later, over a restart too: his browser logs in as today, and the copy is out');
    await until(() => notes().length > 0);
    ok(notes().length === 1 && /Mac · Safari/.test(notes()[0]) && /старой копией/.test(notes()[0]) && LOGS.some((x) => /session_replaced/.test(typeof x === 'string' ? x : JSON.stringify(x))), '6 ... Telegram and the log say so', notes());
    // three months of a well-behaved browser
    const c = { v: (await RC.login(srv)).cookie };
    let good = 0;
    for (let d = 0; d < 80; d++) { NOW += 25 * HOUR; if ((await go(c)).status === 200) good++; }
    is([good, notes().length], [80, 1], '6 one browser alone: 80 new ids, never out, no word');
    await srv.close();
}

/* ======================= 7. the password of .env ======================= */

async function checkEnv() {
    const NEW = 'another-made-up-password', wipe = (d) => fs.rmSync(path.join(d, 'auth'), { recursive: true }), mark = (d) => path.join(d, 'password_set.json');
    const tries = async (d, env) => { const srv = await start(d, env), a = [(await RC.login(srv)).r.status, (await RC.login(srv, { pass: NEW })).r.status, srv.auth.owner.state]; await srv.close(); return a; };
    const d = tmpDir();
    is([await tries(d), fs.existsSync(mark(d))], [[303, 401, 'ok'], false], '7 the first start: the password of .env, no mark');
    wipe(d);
    is(await tries(d), [303, 401, 'ok'], '7 data/auth gone and no other password was ever set: as before');
    await passwd(d, ['--stdin'], NEW);
    is([await tries(d), fs.existsSync(mark(d))], [[401, 303, 'ok'], true], '7 the command sets another one');
    fs.unlinkSync(path.join(d, 'auth', 'owner.json'));
    const n = LOGS.length;
    is([await tries(d), LOGS.slice(n).some((x) => /auth_env_refused/.test(typeof x === 'string' ? x : JSON.stringify(x)))], [[401, 401, 'none'], true], '7 owner.json lost: the old one of .env is refused, the page says that none is set');
    wipe(d);
    is(await tries(d), [401, 401, 'none'], '7 ... and with all of data/auth lost');
    await passwd(d, ['--stdin'], NEW);
    is(await tries(d), [401, 303, 'ok'], '7 ... the command opens it again');
    // set by a passwd.js from before the mark
    fs.unlinkSync(mark(d));
    await tries(d);
    ok(fs.existsSync(mark(d)), '7 set before 0.50.0: the first start makes the mark');
}

(async () => {
    const only = process.argv.slice(2).filter((x) => /^\d$/.test(x)), all = [checkFarewell, checkClosing, checkKeys, checkLeft, checkTaken, checkLogins, checkEnv];
    for (let i = 0; i < all.length; i++) if (!only.length || only.indexOf(String(i + 1)) >= 0) { NOW = T0; await all[i](); }
    const text = LOGS.map((l) => (typeof l === 'string' ? l : JSON.stringify(l))).join('\n');
    ok(!/another-made-up-password|made_up_bot|"chat_id"/.test(text), 'the log has no password and no chat');
    TMP.forEach((d) => { try { fs.rmSync(d, { recursive: true, force: true }); } catch (e) { /* the system cleans it */ } });
    console.log('closed_check: ' + passed + ' passed, ' + failed + ' failed');
    process.exit(failed ? 1 : 0);
})().catch((e) => { console.log('FAIL ' + (e && e.stack || e)); process.exit(1); });
