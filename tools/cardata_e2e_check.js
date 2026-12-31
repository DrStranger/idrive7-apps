'use strict';
/**
 * cardata_e2e_check.js - the car's state from BMW to the owner's page and chat (server/CARDATA.md), all parts together: the real receiver, the
 * real cardata helper with its real MQTT client, the real Telegram bridge, on one data folder and one keys folder; a fake BMW, a fake broker
 * and a fake Telegram on 127.0.0.1. The halves alone, with every odd case: cardata_check.js (the helper), cardata_mqtt_check.js (the client),
 * cardata_web_check.js (the receiver). Offline: a network fuse fails the run on any other host. Every value is made up.
 *
 *   node tools/cardata_e2e_check.js [--verbose] [--only=1,2,3]
 *
 * One line per failed check (every one with --verbose), exit 1 on any failure or after the 150 s watchdog.
 *   1. «Подключить BMW» on the site -> the code on the page -> the owner approves at BMW -> the start-up calls -> the values on the page and in the
 *      app's answers -> the stream -> «locked» and «unlocked» come by it -> the poll ten and a half minutes later -> one message in Telegram, the
 *      queue empty, «Telegram» lists it; nothing twice; he drives on and leaves a window open: one more; the token's hour: a new connection
 *      with a new token; «Отключить BMW»: no token left, the keys' container deleted at BMW, the page as before.
 *   2. The helper's table of the 31 fields and the receiver's: the same kinds and ranges; what the helper makes at both ends of every range passes
 *      the receiver, and what lies beyond passes neither.
 *   3. The queue's names: the receiver's pattern and the bridge's are one.
 *   4. One writer a folder, all through section 1: the receiver works with the helper's out/ at 0500 and the helper with in/ at 0500, and none of
 *      the three processes has a warning to say.
 *   5. Secrets: no VIN, account number, token, Client ID, container's id, device code or place in any log line, page, answer, message or
 *      file under data/; the login in keep.json alone, the Client ID in no file at all; BMW's code on the page only while he is asked. The broker
 *      never saw two connections at once.
 */
const fs = require('fs');
const os = require('os');
const net = require('net');
const tls = require('tls');
const dns = require('dns');
const path = require('path');
const http = require('http');
const https = require('https');

/* ---------------- the network fuse: nothing but 127.0.0.1, by any way out ---------------- */

const NET_BAD = [];
const LOCAL = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);
function hostOf(args) {
    let a = args[0];
    if (Array.isArray(a)) a = a[0];                                   // net's own, already sorted arguments
    if (typeof a === 'number') return typeof args[1] === 'string' ? args[1] : 'localhost';
    if (typeof a === 'string') { try { return new URL(a).hostname; } catch (e) { return 'path ' + a; } }
    if (a instanceof URL) return a.hostname;
    if (a && typeof a === 'object') return a.path && !a.host && !a.hostname && !a.port ? 'path ' + a.path : a.hostname || a.host || 'localhost';
    return 'localhost';
}
function fuse(obj, name, label) {
    const orig = obj[name];
    obj[name] = function () {
        const h = String(hostOf(arguments)).replace(/:\d+$/, '');
        if (!LOCAL.has(h)) { NET_BAD.push(label + ' ' + h); throw Object.assign(new Error('network fuse'), { code: 'EFUSE' }); }
        return orig.apply(this, arguments);
    };
}
fuse(http, 'request', 'http.request'); fuse(http, 'get', 'http.get'); fuse(https, 'request', 'https.request'); fuse(https, 'get', 'https.get');
fuse(net, 'connect', 'net.connect'); fuse(net, 'createConnection', 'net.createConnection'); fuse(net.Socket.prototype, 'connect', 'socket.connect'); fuse(tls, 'connect', 'tls.connect');
const dnsLookup = dns.lookup;
dns.lookup = function (h) {
    if (LOCAL.has(String(h))) return dnsLookup.apply(this, arguments);
    NET_BAD.push('dns ' + h);
    const cb = arguments[arguments.length - 1];
    if (typeof cb === 'function') process.nextTick(() => cb(Object.assign(new Error('network fuse'), { code: 'EFUSE' })));
    return {};
};

const ROOT = path.resolve(__dirname, '..');
const F = require(path.join(__dirname, 'lib', 'fake_bmw.js'));
const Broker = require(path.join(__dirname, 'lib', 'mqtt_broker.js'));
const RC = require(path.join(__dirname, 'receiver_check.js'));
const R = require(path.join(ROOT, 'server', 'receiver.js'));
const TG = require(path.join(ROOT, 'server', 'tg', 'main.js'));
const C = require(path.join(ROOT, 'server', 'cardata', 'main.js'));
const K = require(path.join(ROOT, 'server', 'cardata', 'keys.js'));
const St = require(path.join(ROOT, 'server', 'lib', 'bmw_state.js'));
const VERBOSE = process.argv.indexOf('--verbose') >= 0;
const ONLY = (() => { const a = process.argv.find((x) => x.indexOf('--only=') === 0); return a ? new Set(a.slice(7).split(',').map(Number)) : null; })();
const want = (n) => !ONLY || ONLY.has(n);
const ROOT_USER = !!(process.getuid && process.getuid() === 0);        // a mode of 0500 stops nobody then

let failed = 0, passed = 0;
function ok(cond, name, detail) {
    if (cond) { passed++; if (VERBOSE) console.log('ok   ' + name); }
    else { failed++; console.log('FAIL ' + name + (detail !== undefined ? ' -- ' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 1200) : '')); }
    return !!cond;
}
function is(got, wanted, name) { return ok(JSON.stringify(got) === JSON.stringify(wanted), name, 'got ' + JSON.stringify(got) + ' want ' + JSON.stringify(wanted)); }
process.on('uncaughtException', (e) => { console.log('FAIL uncaught exception: ' + (e && e.stack || e)); process.exit(1); });
process.on('unhandledRejection', (e) => { console.log('FAIL unhandled rejection: ' + (e && e.stack || e)); process.exit(1); });

const TMP = [], sleep = (ms) => new Promise((r) => setTimeout(r, ms)), tick = () => new Promise((r) => setImmediate(r));
const readJ = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return null; } };
const list = (d) => { try { return fs.readdirSync(d).sort(); } catch (e) { return []; } };
/** What cond gives once it is true; after ms of real time a failed check, and the last it gave. */
async function until(cond, what, ms) {
    for (const t0 = Date.now(); Date.now() - t0 < (ms || 8000);) { const v = await cond(); if (v) return v; await sleep(4); }
    const v = await cond();
    if (!v) ok(false, 'waited in vain: ' + what);
    return v;
}

const SEC = 1000, MIN = 60 * SEC, HOUR = 60 * MIN;
const T0 = Date.UTC(2026, 11, 24, 9, 30, 0);           // Thu 24.12.2026 10:30 in Belgrade
const CN = F.CANARY, TOPIC = CN.gcid + '/' + CN.vin;
const CHAT = 555000123, DOMAIN = 'rec.example.test', TOKEN = '123456:TEST-tokenCanary-0123456789abcdef';
const LOGS = { receiver: [], cardata: [], tg: [] }, SAID = [], ANSWERS = [];       // every log line, message, page and answer of the run
/** Our field -> BMW's key, asked of the helper's own reader: the first of our 31 keys that it takes for that field, with a value of some kind. */
const KEY = {};
K.LIST.forEach((key) => ['CLOSED', '12', '250', '[{"date":"2027-04"}]', '<dtcData dtcCount="3"/>'].forEach((value) => {
    const x = K.take(key, { value, timestamp: new Date(T0).toISOString() }, T0);
    if (x && !KEY[x.f]) KEY[x.f] = key;
}));

/* ---------------- one clock for all three: the helper's loops sleep on it, it moves only when they all sleep ---------------- */

const clk = { t: T0, q: [], loops: 0 };
const now = () => clk.t;
function vsleep(ms) {
    let ent = null;
    const p = new Promise((resolve) => { ent = { at: clk.t + Math.max(0, ms), resolve }; clk.q.push(ent); });
    p.cancel = () => { const i = clk.q.indexOf(ent); if (i >= 0) clk.q.splice(i, 1); };
    return p;
}
async function settle() {
    await tick();
    for (const t0 = Date.now(); clk.q.length < clk.loops && Date.now() - t0 < 10000;) await tick();
}
/** Moves the clock by ms, sleeper by sleeper, or until cond() (looked at while they all sleep). -> did cond() come true */
async function run(ms, cond) {
    const end = clk.t + ms;
    for (;;) {
        await settle();
        if (cond && cond()) return true;
        const next = clk.q.reduce((m, e) => Math.min(m, e.at), Infinity);
        if (next > end) { clk.t = end; break; }
        clk.t = Math.max(clk.t, next);
        clk.q.filter((e) => e.at <= clk.t).forEach((e) => { clk.q.splice(clk.q.indexOf(e), 1); e.resolve(); });
    }
    await settle();
    return cond ? !!cond() : true;
}

/* ---------------- a small Telegram: one chat. hold: a message is answered only after let() ---------------- */

async function fakeTelegram() {
    const s = { updates: [], said: [], mid: 100, hold: false, held: [] };
    const server = http.createServer((req, res) => {
        const parts = [];
        req.on('error', () => {});
        req.on('data', (d) => parts.push(d));
        req.on('end', () => {
            const send = (st, j) => { res.writeHead(st, { 'content-type': 'application/json' }); res.end(JSON.stringify(j)); }, good = (result) => send(200, { ok: true, result });
            const m = /^\/bot([^/]+)\/([A-Za-z]+)$/.exec(req.url);
            if (!m || m[1] !== TOKEN) return send(404, { ok: false, error_code: 404 });
            const body = JSON.parse(Buffer.concat(parts).toString('utf8') || '{}');
            if (m[2] === 'getMe') return good({ id: 42, is_bot: true, username: 'catrec_test_bot' });
            if (m[2] === 'getUpdates') { s.asked = body.offset || s.asked || 0; const l = s.updates.filter((u) => u.update_id >= s.asked); return l.length ? good(l) : setTimeout(() => good([]), 10); }
            if (m[2] !== 'sendMessage') return good(true);
            const x = { message_id: ++s.mid, date: Math.floor(now() / 1000), chat: { id: body.chat_id, type: 'private' }, text: body.text, silent: body.disable_notification === true };
            s.said.push(x);
            SAID.push(x.text);
            return s.hold ? s.held.push(() => good(x)) : good(x);
        });
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    s.base = 'http://127.0.0.1:' + server.address().port;
    s.write = (text) => s.updates.push({ update_id: 7000 + s.updates.length, message: { message_id: ++s.mid, date: Math.floor(now() / 1000), chat: { id: CHAT, type: 'private' }, text } });
    s.let = () => { s.hold = false; s.held.splice(0).forEach((go) => go()); };
    s.bmw = () => s.said.filter((x) => /BMW/.test(x.text));
    s.stop = () => new Promise((r) => { server.close(() => r()); server.closeAllConnections(); });
    return s;
}

/* ---------------- the three processes ---------------- */

async function world() {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cardata-e2e-'));
    TMP.push(root);
    const w = { root, data: path.join(root, 'data'), keys: path.join(root, 'bmw-keys'), snaps: [], dials: [], hook: null };
    const inDir = path.join(w.data, 'cardata', 'in'), out = path.join(w.data, 'cardata', 'out');
    fs.mkdirSync(inDir, { recursive: true });                      // the owner's command
    fs.mkdirSync(path.join(w.data, 'tg'), { recursive: true });
    fs.mkdirSync(w.keys);
    w.f = await F.start({ now });
    w.b = await Broker.start();
    w.tg = await fakeTelegram();
    w.f.extra = { [CN.place]: { value: CN.lat, unit: null, timestamp: new Date(T0 - HOUR).toISOString() } };        // BMW gives the place though nobody asked
    /** The other side's folder shut for writing while fn works: what must not be written cannot be. */
    const shut = async (dir, fn) => {
        const there = fs.existsSync(dir);
        if (there) fs.chmodSync(dir, 0o500);
        try { return await fn(); } finally { if (there) fs.chmodSync(dir, 0o700); }
    };
    const recv = async (fn) => { await settle(); await sleep(15); return shut(out, fn); };          // the helper stands still: its clock does
    w.run = (ms, cond) => shut(inDir, () => run(ms, cond));
    w.srv = await R.start({
        env: RC.envFor(w.data, { RECV_DOMAIN: DOMAIN, RECV_TZ: 'Europe/Belgrade', RECV_TG_SUMMARY: 'off' }), sink: (l) => LOGS.receiver.push(l),
        over: { now, scrypt: RC.SCRYPT_FAST, reportFirstMs: 100 * HOUR, reportPriceMs: 100 * HOUR, reportHook: (h) => { w.hook = h; } }
    });
    w.get = async (p) => { const r = await recv(() => RC.get(w.srv, p)); ANSWERS.push({ p, text: r.text, code: w.asked }); return r; };
    w.car = async (m) => (await w.get('/ui/api/car' + (m ? '?m=' + m : ''))).json;
    w.press = async (name) => (await recv(() => RC.formPost(w.srv, '/bmw/' + name, {}))).headers.location;
    /** A minute passes, then the receiver's sweep. */
    w.sweep = async () => { await w.run(MIN); await recv(() => w.hook.sweep()); };
    w.file = (...a) => path.join(w.data, ...a);
    w.keep = () => readJ(path.join(w.keys, 'keep.json')) || {};
    w.status = () => readJ(path.join(out, 'status.json')) || {};
    w.val = (f) => ((readJ(path.join(out, 'state.json')) || { f: {} }).f[f] || {}).v;
    w.queue = () => list(w.file('tg', 'queue')).filter((n) => /^bmw-/.test(n));
    w.tgUp = async () => {
        w.bot = TG.start({
            env: { TG_DATA: path.join(w.data, 'tg'), RECV_TG_TOKEN: TOKEN }, sink: (l) => LOGS.tg.push(l),
            over: { now, sleep: (ms) => sleep(Math.min(60, Math.max(1, ms / 200))), api: w.tg.base, pollTimeoutS: 1, queueEveryMs: 1000 }
        });
        await until(() => w.bot.state.ready && !w.bot.state.needMe, 'the bridge is up');
        await RC.formPost(w.srv, '/tg/code', {});
        w.tg.write('/start ' + (await RC.get(w.srv, '/ui/api/tg')).json.code.code);
        await until(() => (readJ(w.file('tg', 'out', 'chat.json')) || {}).chat_id === CHAT, 'the chat is bound');
    };
    w.up = async () => {
        clk.loops = 0;
        await shut(inDir, async () => {
            w.c = C.start({
                env: { CARDATA_DATA: w.file('cardata'), CARDATA_KEYS: w.keys, RECV_BMW_CLIENT_ID: CN.client }, sink: (l) => LOGS.cardata.push(l),
                over: { now, sleep: vsleep, auth: w.f.auth, api: w.f.api, connect: () => { w.dials.push(clk.t); return w.b.connect(); }, timeoutMs: 5000, closeMs: 6000 }
            });
            await until(() => w.c.state.ready, 'the helper is up');
            clk.loops = 3;
            await settle();
        });
    };
    /** One message of BMW's stream: { our field: value } at time t. -> how many connections got it */
    w.push = (vals, t) => {
        const data = {};
        Object.keys(vals).forEach((f) => { data[KEY[f]] = { value: vals[f], unit: null, timestamp: new Date(t).toISOString() }; w.f.put(KEY[f], vals[f], null, t); });
        data[CN.place] = { value: CN.lat, unit: null, timestamp: new Date(t).toISOString() };
        return w.b.publish(TOPIC, JSON.stringify({ vin: CN.vin, entityId: 'x', topic: TOPIC, timestamp: new Date(t).toISOString(), data }));
    };
    /** Every file of both folders as it stands now. */
    w.snap = (asked) => {
        const walk = (dir) => list(dir).forEach((n) => {
            const p = path.join(dir, n), st = fs.lstatSync(p);
            if (st.isDirectory()) walk(p); else if (st.isFile()) { try { w.snaps.push({ file: path.relative(root, p), text: fs.readFileSync(p, 'latin1'), asked: !!asked, mode: st.mode & 0o777 }); } catch (e) { /* gone meanwhile */ } }
        });
        walk(root);
    };
    w.end = async () => { clk.loops = 0; await w.c.close(); await w.bot.close(); await w.srv.close(); await w.b.stop(); await w.f.stop(); await w.tg.stop(); };
    return w;
}

/** A parked and locked car, as BMW would say it at time t. */
function parked(f, t) {
    f.put(KEY.lock, 'SECURED', null, t);
    St.PARTS.forEach((p) => f.put(KEY[p], 'CLOSED', null, t));
    f.put(KEY.fuel_l, '33', null, t); f.put(KEY.fuel_pct, '61', '%', t); f.put(KEY.range_km, '410', 'km', t); f.put(KEY.odo_km, '58210', 'km', t);
    ['tyre_fl', 'tyre_fr', 'tyre_rl', 'tyre_rr'].forEach((k) => { f.put(KEY[k], '230', 'kPa', t); f.put(KEY[k + '_t'], '240', 'kPa', t); });
    f.put(KEY.volt, '12.61', 'V', t); f.put(KEY.service_km, '8200', null, t);
}

/* ======================= 1. all together ======================= */

let WORLD = null;
async function checkAll() {
    const w = WORLD = await world(), f = w.f, b = w.b;
    parked(f, T0 - 2 * HOUR);
    await w.up();
    await w.tgUp();
    let c = (await w.car()).bmw;
    is([c.state, c.note.title, c.can.connect, c.car, f.reqs.length, b.seen.tcp], ['ready', 'BMW ещё не подключён', true, null, 0, 0], '1 before the first press: «BMW ещё не подключён» with its button, nothing was asked of BMW');

    // the button, the code, the owner at BMW's page
    is(await w.press('connect'), '/car?m=bmw_connect', '1 «Подключить BMW»');
    ok(await w.run(10 * SEC, () => w.status().state === 'wait'), '1 ... the helper takes the press and has a code', w.status());
    w.asked = true;
    c = await w.car('bmw_connect');
    is([c.message, c.bmw.state, c.bmw.busy, c.bmw.code], ['Запросил код у BMW: он появится здесь через несколько секунд.', 'wait', true, { code: CN.user, link: 'https://customer.bmwgroup.com/oneid/link?user_code=' + CN.user, left_min: 5 }],
        '1 ... the page has BMW\'s code and the link');
    const old = (await w.get('/car?old=1')).text;
    ok(old.indexOf(CN.user) > 0 && /href="https:\/\/customer\.bmwgroup\.com\/oneid\/link\?user_code=CNRY-0001"/.test(old), '1 ... the old page too');
    await w.run(30 * SEC);
    ok(f.count('token') >= 5 && w.status().state === 'wait' && f.count('mappings') === 0, '1 ... until he approves the helper asks every five seconds and calls nothing else', [f.count('token'), w.status().state]);
    w.snap(true);
    f.approve();
    w.asked = false;
    ok(await w.run(MIN, () => w.status().state === 'on' && w.status().why === null), '1 he approves: connected', w.status());
    is([f.count('code'), f.count('mappings'), f.count('containers'), f.count('create'), f.count('poll')], [1, 1, 1, 1, 1], '1 ... one code, one look at the cars, one at the containers, one made, one poll');
    is(f.containers.map((x) => [x.name, x.technicalDescriptors.length, x.technicalDescriptors.some((k) => /currentLocation/.test(k))]), [['catrec-state-1', 31, false]], '1 ... the container has our 31 keys, no place among them');
    c = (await w.car()).bmw;
    is([c.state, c.note, c.code, c.car.head, c.car.tone, c.car.sub, c.car.fuel_l, c.car.range_km, c.car.odo_km, c.car.tyres.fl, c.car.volt, c.car.service.text],
        ['on', null, null, 'Машина закрыта', 'ok', 'Двери, окна, багажник и капот закрыты', 33, 410, 58210, { bar: 2.3, target: 2.4 }, 12.61, 'через 8 200 км'], '1 ... the page has the car: locked, shut, fuel, range, mileage, tyres, 12 V, the service');
    w.snap();

    // the stream: up, then proved by a value of the lock
    ok(await w.run(2 * MIN, () => b.seen.subscribes.length === 1), '1 the stream connects half a minute after the start');
    await until(() => w.status().stream.state === 'up', 'the stream is up');
    is([b.seen.connects[0].clientId, b.seen.connects[0].username, b.seen.connects[0].password, b.seen.connects[0].level, b.seen.subscribes[0].topic], [CN.gcid, CN.gcid, 'IDTOKEN-canary-g1-xxxxxxxx', 4, CN.gcid + '/+'],
        '1 ... MQTT 3.1.1, the account as the client and the user, the ID token as the password, one topic');
    ok((await w.car()).bmw.foot[0].indexOf('Поток BMW: подключён, сообщений пока не было.') === 0, '1 ... the page: connected, no message yet');
    is(await w.push({ lock: 'SECURED', ignition: 'false' }, clk.t), 1, '1 a message of the stream');
    await until(() => (readJ(path.join(w.data, 'cardata', 'out', 'state.json')) || { f: { lock: {} } }).f.lock.t === clk.t, 'the message is on the disk');
    ok(await w.run(10 * SEC, () => w.status().stream.proved), '1 ... the stream is proved', w.status().stream);
    is([w.status().api.every_s, (await w.car()).bmw.foot[1].indexOf('Опрос BMW: раз в 3 часа')], [10800, 0], '1 ... with the lock in it the stream is trusted: BMW is asked every three hours instead of every 36 minutes');

    // left unlocked
    await w.run(5 * MIN);
    const open = clk.t, polls = f.count('poll');
    await w.push({ lock: 'UNLOCKED' }, open);
    await until(() => w.val('lock') === 'unlocked', 'the stream\'s value is on the disk');
    is([(await w.car()).bmw.car.head, f.count('poll')], ['Машина не закрыта', polls], '1 he leaves it unlocked: the page says so at once, no request');
    for (let i = 0; i < 10; i++) await w.sweep();
    is([w.queue(), w.tg.bmw().length, f.count('poll')], [[], 0, polls], '1 ... ten minutes of sweeps: no message, no poll yet');
    ok(await w.run(MIN, () => f.count('poll') === polls + 1 && w.status().api.ok >= open + 10 * MIN), '1 ... then BMW is asked once more', f.count('poll') - polls);
    const at = f.of('poll')[polls].at - open;
    ok(at >= 10.5 * MIN && at <= 10.5 * MIN + 5 * SEC, '1 ... ten and a half minutes after the car said it', at);
    w.tg.hold = true;                                            // Telegram answers only when told to: the queue's file stays to be seen
    await w.sweep();
    await until(() => w.tg.held.length === 1, 'the bridge sends');
    is(w.queue(), ['bmw-lock-o58210.json'], '1 the message waits under the parking\'s own name, by the odometer');
    w.snap();
    w.tg.let();
    await until(() => !w.queue().length, 'the bridge removes what it sent');
    is(w.tg.bmw().map((x) => [x.text, x.chat.id, x.silent]), [['⚠ Машина не закрыта\nТак BMW сообщил 24.12 в ' + new Intl.DateTimeFormat('ru-RU', { timeZone: 'Europe/Belgrade', hour: '2-digit', minute: '2-digit' }).format(open) +
        ', новее данных о замке нет. Закрыть можно в приложении My BMW.\nhttps://' + DOMAIN + '/car', CHAT, false]], '1 ... Telegram has it once, with BMW\'s time and with a sound');
    const sent = (await w.get('/ui/api/tg')).json.sent;
    is(sent.filter((x) => ['lock', 'open', 'bmw'].indexOf(x.kind) >= 0).map((x) => [x.kind, x.ok]), [['lock', true]], '1 ... the page «Telegram» lists it');
    ok((await w.get('/tg?old=1')).text.indexOf('машина не закрыта') > 0, '1 ... the old page says «машина не закрыта»');
    for (let i = 0; i < 3; i++) await w.sweep();
    await sleep(100);
    is([w.queue(), w.tg.bmw().length], [[], 1], '1 the next sweeps: nothing more of this parking');
    await w.push({ lock: 'SECURED' }, clk.t);
    await until(() => w.val('lock') === 'locked', 'locked again');
    is((await w.car()).bmw.car.head, 'Машина закрыта', '1 he locks it: the page says so by the stream alone');

    // the next parking: a window
    await w.run(25 * MIN);
    await w.push({ odo_km: '58231', win_fp: 'OPEN' }, clk.t);
    await until(() => w.val('win_fp') === 'open' && w.val('odo_km') === 58231, 'the window');
    for (let i = 0; i < 13; i++) await w.sweep();
    await until(() => w.tg.bmw().length === 2 && !w.queue().length, 'the window\'s message');
    is([w.tg.bmw()[1].text.split('\n')[0], (readJ(w.file('reports', 'bmw_said.json')) || {}).open.key], ['⚠ Открыто: окно пассажира', 'o58231'], '1 another parking with a window down: one message of its own');

    // the token's hour
    const n = b.seen.connects.length;
    ok(await w.run(40 * MIN, () => b.seen.connects.length === n + 1), '1 the token\'s hour: a new connection', b.seen.connects.length - n);
    await until(() => b.seen.subscribes.length === b.seen.connects.length, 'the new connection is up');
    is([f.count('refresh'), b.seen.connects[n].password, w.keep().tok.id, b.seen.open], [f.gen - 1, 'IDTOKEN-canary-g' + f.gen + '-xxxxxxxx', 'IDTOKEN-canary-g' + f.gen + '-xxxxxxxx', 1], '1 ... with the token that was refreshed before it, and only that one is open');
    const gaps = w.dials.slice(1).map((t, i) => t - w.dials[i]);
    ok(gaps.length >= 2 && gaps.every((g) => g > 43 * MIN && g < 47 * MIN), '1 ... every 45 minutes: before the hour of the token is over', gaps);
    is(await w.push({ win_fp: 'CLOSED' }, clk.t), 1, '1 ... it brings messages');
    await until(() => w.val('win_fp') === 'closed', 'the window is shut');
    const app = (await w.car()).bmw;
    is([app.car.sub, app.foot[0].indexOf('Поток BMW: подключён, последнее сообщение')], ['Двери, окна, багажник и капот закрыты', 0], '1 ... and the page has them');
    w.snap();

    // a new container of the helper: nothing is asked again
    const asked = f.reqs.length;
    await w.c.close();
    clk.q.splice(0);
    await w.up();
    is([w.status().state, f.reqs.length, (await w.car()).bmw.car.odo_km], ['on', asked, 58231], '1 the helper starts anew: the login and the values are there, no request for it');
    ok(await w.run(2 * MIN, () => b.seen.open === 1 && w.status().stream.state === 'up'), '1 ... and one connection again', b.seen.open);

    // «Отключить BMW»
    is(await w.press('disconnect'), '/car?m=bmw_disconnect', '1 «Отключить BMW»');
    ok(await w.run(20 * SEC, () => w.status().state === 'ready'), '1 ... done', w.status());
    const keep = w.keep();
    is([keep.tok, keep.pend, keep.car, keep.box, f.count('delete'), f.deleted.length, b.seen.open], [null, null, null, null, 1, 1, 0], '1 ... no token, no VIN, no container on the disk; one DELETE at BMW; the stream is closed');
    c = (await w.car()).bmw;
    is([c.state, c.note.title, c.car, c.can.connect], ['ready', 'BMW ещё не подключён', null, true], '1 ... the page is as before the first press');
    const quiet = f.reqs.length;
    await w.run(2 * HOUR);
    is([f.reqs.length, b.seen.open], [quiet, 0], '1 ... and for two hours nothing is asked of BMW');
    w.snap();
    is([f.reqs.filter((r) => r.on === 'other').length, f.hookErrors.length], [0, 0], '1 nothing went anywhere but to BMW\'s two addresses');
    await w.end();
}

/* ======================= 2. the two tables ======================= */

function checkTables() {
    const row = (r) => (r ? { kind: r.kind, min: r.min, max: r.max, whole: !!r.whole, ym: !!r.ym } : null), names = Object.keys(K.FIELDS);
    is(names, Object.keys(St.FIELDS), '2 the helper and the receiver name the same ' + names.length + ' fields');
    ok(names.length === 31, '2 ... 31 of them', names.length);
    names.forEach((n) => is(row(K.FIELDS[n]), row(St.FIELDS[n]), '2 ' + n + ': the same kind and range on both sides'));
    is(K.WATCH, St.WATCH, '2 the lock and the ten things that can stand open: the same on both sides');
    const stamp = new Date(T0).toISOString();
    const ask = (f, v) => (f === 'service_ym' ? JSON.stringify([{ date: String(v).slice(0, 4) + '-' + String(v).slice(4) }]) : f === 'dtc_n' ? '<dtcData dtcCount="' + v + '"/>' : String(v));
    const unit = (f) => (/^tyre/.test(f) ? 'bar' : null);
    const pass = (f, raw) => {
        const x = K.take(KEY[f], { value: raw, unit: unit(f), timestamp: stamp }, T0);
        return { took: x, kept: x ? St.cleanState({ v: 1, at: T0, polled: null, f: { [f]: { v: x.v, t: x.t } } }, T0).f[f] || null : null };
    };
    const known = (f, v) => St.cleanState({ v: 1, at: T0, polled: null, f: { [f]: { v, t: T0 } } }, T0).f[f] || null;
    names.filter((n) => K.FIELDS[n].kind === 'number').forEach((n) => {
        const r = K.FIELDS[n], step = r.dec ? 0.5 : 1, ends = [r.min, r.max].map((v) => pass(n, ask(n, v)));
        const beyond = [r.min - step, r.max + step].map((v) => [pass(n, ask(n, v)).took, known(n, v)]);
        ok(ends.every((e, i) => e.took && e.took.f === n && e.took.v === [r.min, r.max][i] && e.kept && e.kept.v === e.took.v && e.kept.t === T0), '2 ' + n + ': ' + r.min + ' and ' + r.max + ' of BMW\'s come through both', ends);
        ok(beyond.every((x) => x[0] === null && x[1] === null), '2 ' + n + ': a step beyond either end passes neither', beyond);
    });
    const said = JSON.stringify([{ id: 1, title: 'Engine oil', status: 'OK', date: '2027-09', unitOfLengthRemaining: '200000 km' }, { id: 9999, title: 'TitleCanary', status: 'OVERDUE', date: '2099-12', unitOfLengthRemaining: '-100000 km' }].concat(new Array(50).fill({ id: 0 })));
    const cbs = K.services({ value: said, timestamp: stamp }, T0);
    ok(cbs && cbs.v.length === 40 && K.valid('cbs', cbs.v) && JSON.stringify(known('cbs', cbs.v)) === JSON.stringify({ v: cbs.v, t: T0 }), '2 cbs: what the helper makes of BMW\'s services, forty and the ends of every range, comes through whole', [cbs, known('cbs', cbs && cbs.v)]);
    [['lock', ['SECURED', 'UNLOCKED', 'SELECTIVE_LOCKED', 'NEVER_HEARD']], ['door_fd', ['CLOSED', 'OPEN', 'NEVER_HEARD']], ['moving', ['true', 'false', 'NEVER_HEARD']]].forEach(([f, words]) => {
        const got = words.map((v) => pass(f, v));
        ok(got.every((x) => x.took && x.kept && x.kept.v === x.took.v) && new Set(got.map((x) => x.took.v)).size === words.length && got[words.length - 1].took.v === null, '2 ' + f + ': every word the helper writes, «unknown» too, the receiver takes', got);
    });
}

/* ======================= 3. the queue's names ======================= */

function checkQueue() {
    const line = (f) => (/^const QUEUE_RE = (.+);$/m.exec(fs.readFileSync(path.join(ROOT, 'server', f), 'utf8')) || [])[1];
    const a = line('lib/report_store.js'), b = line('tg/main.js');
    ok(!!a && a === b, '3 the queue\'s names: the receiver and the bridge have the same pattern', [a, b]);
    ok(/\|bmw\|health\)/.test(a || ''), '3 ... with bmw and health in it', a);
}

/* ======================= 4. one writer ======================= */

function checkWriters() {
    if (ROOT_USER) console.log('note: run as root, a mode of 0500 stops nobody: section 4 proves less');
    Object.keys(LOGS).forEach((who) => {
        const lines = LOGS[who].map((l) => JSON.parse(l)), loud = lines.filter((l) => l.lvl !== 'info' && l.ev !== 'auth_env_ignored');
        ok(lines.length > 5 && !loud.length, '4 ' + who + ': all of section 1 with the other side\'s folder shut for writing, no warning and no error (' + lines.length + ' lines)', loud);
    });
    const cardata = WORLD.file('cardata');
    is([list(cardata), list(path.join(cardata, 'in')), list(path.join(cardata, 'out')), list(WORLD.keys), list(path.join(cardata, 'tmp-c')), list(path.join(WORLD.keys, 'tmp'))],
        [['in', 'out', 'tmp-c'], ['control.json'], ['state.json', 'status.json'], ['keep.json', 'tmp'], [], []], '4 each file is where it belongs, nothing half-written is left');
}

/* ======================= 5. secrets ======================= */

function checkSecrets() {
    const w = WORLD, lines = [].concat(LOGS.receiver, LOGS.cardata, LOGS.tg).map((l) => l.replace(/"t":"[^"]*"/, ''));      // without the time: its seconds may look like a part of the place
    const secret = [CN.client, CN.gcid, CN.vin, CN.box, 'BOX-canary', 'DEVICE-canary', 'ACCESS-canary', 'REFRESH-canary', 'IDTOKEN-canary', CN.secret, CN.lat, '44.12', 'currentLocation'];
    const hits = (texts, words) => words.filter((s) => texts.some((t) => t.indexOf(s) >= 0));
    is(hits(lines, secret.concat(['CNRY-', 'oneid', 'bmwgroup', '58210', '58231', TOKEN, String(CHAT)])), [], '5 no log line of the three has a secret, BMW\'s code or link, a host, the odometer (' + lines.length + ' lines)');
    is(hits(ANSWERS.map((a) => a.text), secret), [], '5 no page and no answer has one (' + ANSWERS.length + ')');
    const code = ANSWERS.filter((a) => a.text.indexOf('CNRY-') >= 0);
    ok(code.length === 2 && code.every((a) => a.code), '5 BMW\'s code: only on the page, only while he is asked', code.map((a) => a.p));
    is(hits(SAID, secret.concat(['CNRY-'])), [], '5 no message in Telegram has one (' + SAID.length + ')');
    const data = w.snaps.filter((s) => /^data\//.test(s.file)), keys = w.snaps.filter((s) => /^bmw-keys\//.test(s.file));
    is(hits(data.map((s) => s.text), secret), [], '5 no file under data/ has one, at any moment looked at (' + data.length + ' files)');
    ok(data.filter((s) => s.text.indexOf('CNRY-') >= 0).every((s) => s.asked && s.file === 'data/cardata/out/status.json'), '5 ... BMW\'s code only in status.json while he is asked');
    is(Array.from(new Set(keys.map((s) => s.file))), ['bmw-keys/keep.json'], '5 the keys\' folder has one file');
    ok(keys.some((s) => s.text.indexOf('REFRESH-canary') > 0) && keys.every((s) => s.mode === 0o600) && !hits(keys.map((s) => s.text), [CN.client, CN.lat, 'currentLocation', CN.secret]).length,
        '5 ... which has the login, readable by its owner alone; the Client ID is in no file, the place nowhere', keys.map((s) => s.mode.toString(8)));
    ok(!hits([keys[keys.length - 1].text], ['ACCESS-canary', 'REFRESH-canary', 'IDTOKEN-canary', CN.vin, CN.gcid, 'BOX-canary']).length, '5 ... and after «Отключить BMW» has nothing of it');
    ok(w.b.seen.maxOpen === 1 && w.b.seen.connects.length >= 3 && !w.b.seen.other.length && w.b.seen.takeovers === 0, '5 the broker: ' + w.b.seen.connects.length + ' connections, never two at once, nothing it must not get', [w.b.seen.maxOpen, w.b.seen.other, w.b.seen.takeovers]);
}

/** The fuse stops what it is there for (else a green last line would prove nothing). */
async function checkFuse() {
    const stopped = [() => https.request({ host: 'example.invalid', path: '/' }), () => net.connect(80, '192.0.2.1'), () => tls.connect(443, '192.0.2.1')].map((go) => { try { go(); return 'went'; } catch (e) { return e.code; } });
    const looked = await new Promise((yes) => { dns.lookup('example.invalid', (e) => yes(e && e.code)); });
    ok(stopped.every((c) => c === 'EFUSE') && looked === 'EFUSE' && NET_BAD.splice(0).length === 4, 'the network fuse stops a request, a socket, a TLS connection and a lookup towards any other host', [stopped, looked]);
}

async function main() {
    const t0 = Date.now();
    const watchdog = setTimeout(() => { console.log('FAIL cardata_e2e_check did not finish in 150 s'); process.exit(1); }, 150000);
    watchdog.unref();
    try {
        await checkFuse();
        if (want(1) || want(4) || want(5)) await checkAll();
        if (want(2)) checkTables();
        if (want(3)) checkQueue();
        if (want(4)) checkWriters();
        if (want(5)) checkSecrets();
    } finally {
        TMP.forEach((d) => { try { (function open(p) { if (fs.lstatSync(p).isDirectory()) { fs.chmodSync(p, 0o700); fs.readdirSync(p).forEach((x) => open(path.join(p, x))); } })(d); fs.rmSync(d, { recursive: true, force: true }); } catch (e) { /* gone */ } });
    }
    ok(!NET_BAD.length, 'the network fuse: nothing but 127.0.0.1', NET_BAD);
    console.log((failed ? 'FAIL' : 'ok') + ' cardata_e2e_check: ' + passed + ' passed, ' + failed + ' failed (' + ((Date.now() - t0) / 1000).toFixed(1) + ' s)');
    process.exit(failed ? 1 : 0);
}

main();
