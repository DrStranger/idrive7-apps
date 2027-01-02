'use strict';
/**
 * unread_check.js - checks that nothing of his is written over because it could not be read (Receiver 0.50.0): the real receiver and the real Telegram
 * bridge on 127.0.0.1 over temp folders, a fake Bot API. Offline; every key, chat, camera, code and paper here is made up. Not as root: root reads all.
 *
 *   node tools/unread_check.js [--verbose] [n ...]      about 30 s; n: only these sections
 *
 * One line per failed check (every one with --verbose), exit 1 on any failure.
 *   1. The reader (report_io.js readOwn): missing, unreadable, broken, broken again, two at once, a hundred broken copies.
 *   2. His cameras, marks and settings (data/cams/in): refused while unreadable, kept beside when broken.
 *   3. keys.json: a key taken away and a session ended while the disk is full stay so; an unreadable list asks the cars to wait and is not written over.
 *   4. chat.json: the bridge waits, confirms nothing to Telegram, and goes on when the file is back or he lets go of it.
 *   5. The codes' history with the server's clock behind, and ahead once.
 *   6. The reports' index and the papers: kept beside and said, another car goes on.
 *   7. RaceBox: a file that was cut off is no obstacle, a whole one that cannot be read is never deleted.
 */
const fs = require('fs');
const os = require('os');
const cp = require('child_process');
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const ROOT = path.resolve(__dirname, '..');
const at = (...p) => path.join(ROOT, ...p);
const RC = require(at('tools', 'receiver_check.js'));
const R = require(at('server', 'receiver.js'));
const IO = require(at('server', 'lib', 'report_io.js'));
const FC = require(at('server', 'lib', 'faults_car.js'));
const FB = require(at('server', 'lib', 'faults.js'));
const zlib = require('zlib');
const TG = require(at('server', 'tg', 'main.js'));
const CAMS = require(at('server', 'cams', 'main.js'));
const VERBOSE = process.argv.indexOf('--verbose') >= 0;

let failed = 0, passed = 0;
function ok(cond, name, detail) {
    if (cond) { passed++; if (VERBOSE) console.log('ok   ' + name); } else { failed++; console.log('FAIL ' + name + (detail !== undefined ? ' -- ' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 900) : '')); }
}
const is = (got, want, name) => ok(JSON.stringify(got) === JSON.stringify(want), name, 'got ' + JSON.stringify(got) + ' want ' + JSON.stringify(want));

const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR, T0 = Date.UTC(2026, 11, 16, 10, 0), TMP = [], LOGS = [];
const TOKEN = '123456:' + 'x'.repeat(35), CAR = 'car-one001', STATIC = 'a'.repeat(40);
let NOW = T0;
const tmpDir = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'unread-')); TMP.push(d); return d; };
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
            if (m === 'getUpdates') { const l = s.up.filter((u) => u.update_id >= (j.offset || 0)).slice(0, j.limit || 100); s.most = Math.max(s.most || 0, l.length); return l.length ? out(l) : setTimeout(() => out([]), 50); }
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
const bridge = (dir, tg, queueMs) => TG.start({ env: { TG_DATA: path.join(dir, 'tg'), RECV_TG_TOKEN: TOKEN }, sink: (l) => LOGS.push(l), over: { now: () => NOW, api: tg.url, pollTimeoutS: 1, queueEveryMs: queueMs || 50, sleep: (ms) => sleep(Math.min(ms, 100)) } });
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

async function pairCar(srv, ua) {
    const k = newKey();
    await RC.formPost(srv, '/cars/open', {});
    await RC.send(srv, { method: 'POST', path: '/api/v1/pair', headers: { 'content-type': 'application/json', 'user-agent': ua || 'cat-clusters/0.45.2' }, body: JSON.stringify({ car: CAR, key_sha256: sha(k), app: '0.45.2' }) });
    const p = srv.keys.pendingList().find((x) => x.sha === sha(k));
    await RC.formPost(srv, '/cars/approve', { id: p.id });
    return k;
}
const ping = async (srv, k) => (await RC.send(srv, { path: '/api/v1/ping', headers: auth(k) })).status;

const logged = (n, re) => LOGS.slice(n).map((l) => (typeof l === 'string' ? l : JSON.stringify(l))).filter((l) => re.test(l)).length;
const cut = (f) => fs.writeFileSync(f, fs.readFileSync(f).slice(0, -5));
const put = (f, o) => { fs.mkdirSync(path.dirname(f), { recursive: true, mode: 0o700 }); fs.writeFileSync(f, typeof o === 'string' ? o : JSON.stringify(o), { mode: 0o600 }); };
const where = (r) => String(r.headers.location || '').replace(/#.*$/, '');

/* ======================= 1. the reader ======================= */

async function checkReader() {
    const d = tmpDir(), f = path.join(d, 'a.json'), said = [], log = { error: (ev, x) => said.push(ev + ' ' + x.name) }, name = path.basename(d);
    const read = (o) => IO.readOwn(f, Object.assign({ fits: (v) => Array.isArray(v.list), log }, o)).then((r) => [r.value, r.aside], (e) => e.code);
    is(await read(), [null, null], '1 no file: nothing, and nothing said');
    put(f, { list: [1] });
    is(await read(), [{ list: [1] }, null], '1 a good one');
    fs.chmodSync(f, 0);
    is([await read(), fs.readdirSync(d)], ['EACCES', ['a.json']], '1 one that cannot be read: refused, it stays');
    fs.chmodSync(f, 0o600);
    is([await read({ max: 5 }), said.length], ['too_big', 0], '1 one that is too long: refused');
    put(f, '{"list":[1');
    is(await Promise.all([read(), read()]), [[null, 'a.json.bad'], [null, 'a.json.bad']], '1 a broken one, read twice at once: put aside once');
    put(f, { other: 1 });
    is([await read(), fs.readFileSync(f + '.bad', 'utf8'), said], [[null, 'a.json.bad2'], '{"list":[1', ['file_broken ' + name + '/a.json.bad', 'file_broken ' + name + '/a.json.bad2']], '1 another shape is broken too; the earlier copy stays, each is said');
    for (let i = 3; i < 100; i++) put(f + '.bad' + i, '');
    put(f, '{');
    is([await read(), fs.existsSync(f)], ['aside_full', true], '1 no name left for a copy: refused');
}

/* ======================= 2. the cameras ======================= */

async function checkCams() {
    const dir = tmpDir(), srv = await start(dir), f = (n) => path.join(dir, 'cams', 'in', n + '.json'), all = ['manual', 'marks', 'settings'];
    const add = (lat) => RC.formPost(srv, '/cams/manual_add', { t: 'fixed', p: lat + ', 20.5', v: '50', d: '90', c: 'RS' });
    const mark = (id) => RC.send(srv, { method: 'POST', path: '/api/v1/cams/marks', headers: Object.assign({ 'content-type': 'application/json' }, auth(STATIC)), body: JSON.stringify({ v: 1, marks: [{ id, t: NOW, lat: 44.5, lon: 20.5, hdg: 90, kmh: 50, kind: 'camera' }] }) });
    for (let i = 0; i < 3; i++) await add(44 + i / 10);
    const m1 = await mark('mark-0001');
    await RC.formPost(srv, '/cams/modes', { cs: 'FR', m_FR: 'off' });
    const was = all.map((n) => fs.readFileSync(f(n), 'utf8'));
    is([m1.status, readJ(f('manual')).items.length, Object.keys(readJ(f('settings')).countries)], [201, 3, ['FR']], '2 three cameras, a mark, a country');
    all.forEach((n) => fs.chmodSync(f(n), 0));
    const n0 = LOGS.length, r = [await add(45), await RC.formPost(srv, '/cams/refresh', {}), await RC.formPost(srv, '/cams/mark_reject', { id: 'mark-0001' })], m2 = await mark('mark-0002');
    const page = (await RC.get(srv, '/ui/api/cams')).json, old = (await RC.get(srv, '/cams?old=1')).text;
    all.forEach((n) => { try { fs.chmodSync(f(n), 0o600); } catch (e) { /* judged below */ } });
    is([r.map(where), [m2.status, m2.json], all.map((n) => fs.readFileSync(f(n), 'utf8')).join() === was.join()], [Array(3).fill('/cams?m=e_read'), [404, { ok: false, error: 'none_yet', retry: 'later' }], true], '2 unreadable: every change is refused, the car keeps its mark, not a byte is changed');
    ok(page.message && page.message.code === 'e_read' && /не может прочитать/.test(old) && logged(n0, /cams_read|"unread"/) === 4, '2 ... the page says so, the log too', [page.message, logged(n0, /cams_read|"unread"/)]);
    is([(await mark('mark-0002')).status, readJ(f('marks')).marks.length], [201, 2], '2 readable again: the same mark is taken, beside the first');
    all.forEach((n) => cut(f(n)));
    const broken = fs.readFileSync(f('manual'), 'utf8'), n1 = LOGS.length;
    is([where(await add(45)), where(await RC.formPost(srv, '/cams/refresh', {})), (await mark('mark-0003')).status], ['/cams?m=man_added', '/cams?m=refresh', 201], '2 broken: he can go on');
    is([fs.existsSync(f('manual') + '.bad') && fs.readFileSync(f('manual') + '.bad', 'utf8') === broken, all.every((n) => fs.existsSync(f(n) + '.bad')), logged(n1, /file_broken/)], [true, true, 3], '2 ... each is kept beside and said once');
    is(((await RC.get(srv, '/ui/api/cams')).json.message || {}).code, 'e_broken', '2 ... and the page tells of it');
    await srv.close();
    await checkBuilder();
}

/** The builder of the packs beside it: what it cannot read is not empty. */
async function checkBuilder() {
    const dir = tmpDir(), cd = path.join(dir, 'cams'), srv = await start(dir), f = (n) => path.join(cd, 'in', n + '.json'), S = require(at('server', 'cams', 'settings.js')), P = require(at('shared', 'cams_pack.js'));
    for (let i = 0; i < 5; i++) await RC.formPost(srv, '/cams/manual_add', { t: 'fixed', p: (44 + i / 10) + ', 20.5', v: '50', d: '90', c: 'RS' });
    await RC.send(srv, { method: 'POST', path: '/api/v1/cams/marks', headers: Object.assign({ 'content-type': 'application/json' }, auth(STATIC)), body: JSON.stringify({ marks: [{ id: 'mark-0001', t: NOW, lat: 45.5, lon: 20.5, hdg: 90, kmh: 50, kind: 'camera' }] }) });
    await RC.formPost(srv, '/cams/mark_accept', { id: 'mark-0001', t: 'fixed', p: '45.5, 20.5', v: '50', d: '90', c: 'RS' });
    const set = { v: 1, countries: {}, sources: {}, accept: [], refresh_n: 0 };
    S.COUNTRIES.forEach((c) => { set.countries[c.cc] = { mode: 'warn', mobile: true, fetch: false }; });
    S.SOURCES.forEach((x) => { set.sources[x.id] = false; });
    put(f('settings'), set);
    const rows = () => { const e = ((readJ(path.join(cd, 'out', 'packs', 'current.json')) || {}).sets || {}).rs; return e ? P.decode(JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(cd, 'out', 'packs', e.file))))).n : 0; };
    let b = null;
    const lines = [], open = async () => { if (b) await b.close(); b = await CAMS.start({ env: { RECV_TZ: 'UTC' }, sink: (l) => lines.push(String(l)), over: { now: () => NOW, sleep: async (ms) => { NOW += ms; await sleep(1); }, endpoints: [], dataDir: cd, noTimer: true } }); }, pass = async () => { NOW += MIN; await b.pass(); };
    await open();
    await pass();
    const n0 = rows(), got = [], said = () => lines.filter((l) => /"cams_in"/.test(l) && /"error"/.test(l)).length;
    for (const n of ['manual', 'marks', 'settings']) {
        const text = fs.readFileSync(f(n), 'utf8'), s0 = said();
        fs.chmodSync(f(n), 0);
        await open();
        await pass();
        await pass();
        const a = [rows(), said() - s0];
        fs.chmodSync(f(n), 0o600);
        await pass();
        a.push(rows());
        // one comma too many while it runs, and over a restart
        fs.writeFileSync(f(n), text.replace('{', '{,'));
        await pass();
        a.push(rows());
        await open();
        await pass();
        a.push(rows());
        fs.writeFileSync(f(n), text);
        await pass();
        got.push(a.concat(rows()));
    }
    is([n0, got], [6, Array(3).fill([6, 1, 6, 6, 6, 6])], '2 the builder: his cameras stay in the pack while manual, marks or settings.json cannot be read or is broken, also over its restart; it is said once');
    fs.chmodSync(f('marks'), 0);
    await open();
    await RC.formPost(srv, '/cams/manual_add', { t: 'fixed', p: '44.9, 20.5', v: '50', d: '90', c: 'RS' });
    await pass();
    const waits = rows();
    fs.chmodSync(f('marks'), 0o600);
    await pass();
    is([waits, rows()], [6, 7], '2 ... a change of his meanwhile comes when it can be read again');
    fs.unlinkSync(f('manual'));
    await pass();
    is(rows(), 1, '2 ... a file that is not there is an empty one, as before');
    await b.close();
    await srv.close();
}

/* ======================= 3. the keys and the sessions ======================= */

async function checkKeys() {
    const dir = tmpDir(), tmps = [path.join(dir, 'tmp'), path.join(dir, 'auth', 'tmp')], f = path.join(dir, 'keys.json');
    let srv = await start(dir);
    const a = await pairCar(srv), who = await RC.login(srv), row = srv.keys.carsList().find((c) => c.car === CAR).keys.find((k) => !k.static);
    const inside = async (s) => (await RC.send(srv, { path: '/ui/api/cars', headers: { cookie: s.cookie } })).status;
    is([await ping(srv, a), await inside(who)], [200, 200], '3 a car and a browser are in');
    await RC.get(srv, '/cars');
    tmps.forEach((d) => fs.chmodSync(d, 0o500));
    const r = await RC.formPost(srv, '/cars/revoke', { car: CAR, fp: row.fp });
    await RC.send(srv, { method: 'POST', path: '/logout', body: new URLSearchParams({ _csrf: who.csrf }).toString(), headers: { cookie: who.cookie, 'content-type': 'application/x-www-form-urlencoded', origin: 'http://127.0.0.1:' + srv.port, 'sec-fetch-site': 'same-origin' } });
    is([r.status, await ping(srv, a), Object.keys(readJ(f).cars[CAR] || {}).length > 0, (await inside(who)) !== 200], [500, 401, true, true], '3 nothing can be written: the key and the session are out here, not on the disk');
    await srv.keys.maybeSaveUse();
    tmps.forEach((d) => fs.chmodSync(d, 0o700));
    const beside = (srv2) => srv2.keys.lookup(a).state;
    await srv.keys.maybeSaveUse();
    await srv.auth.tick();
    ok(!JSON.stringify(readJ(f).cars).includes(sha(a)), '3 room again: the next minute writes it, without a press');
    await srv.close();
    srv = await start(dir);
    is([beside(srv), (await inside(who)) !== 200], ['unknown', true], '3 ... and after a restart both are still out');

    const b = await pairCar(srv), text = fs.readFileSync(f, 'utf8'), mine = path.join(dir, 'mine.json');
    await srv.close();
    fs.chmodSync(f, 0);
    fs.rmSync(mine, { force: true });
    const n0 = LOGS.length;
    srv = await start(dir);
    const p = await RC.send(srv, { path: '/api/v1/ping', headers: auth(b) });
    is([p.status, p.json && p.json.error, p.json && p.json.retry, p.headers['retry-after'], await ping(srv, STATIC)], [503, 'keys_unread', 'backoff', '300', 200], '3 keys.json cannot be read: a car is asked to wait, not told that its key is bad; a key of .env goes on');
    await RC.formPost(srv, '/cars/open', {});
    const q = await RC.send(srv, { method: 'POST', path: '/api/v1/pair', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ car: 'car-two002', key_sha256: sha('x'), app: '0.45.2' }) });
    const said = (await RC.get(srv, '/ui/api/cars')).json;
    is([q.status, q.json && q.json.error, /не может прочитать список ключей/.test(said.message || ''), logged(n0, /keys_unread/), fs.existsSync(mine)], [503, 'keys_unread', true, 1, false], '3 ... nobody new, the page and the log say so, «моя машина» waits');
    const press = (await RC.get(srv, '/ui/api/cars?m=open')).json, old = (await RC.get(srv, '/cars?old=1&m=open')).text;
    is([said.warn, press.warn, press.message === said.message, /<p class="box warn">Сервер не может прочитать список ключей/.test(old)], [true, true, true, true], '3 ... as a warning and not as a success, and a press on a button does not take it away');
    await srv.keys.closeAll(true).catch(() => {});
    fs.chmodSync(f, 0o600);
    is(fs.readFileSync(f, 'utf8') === text, true, '3 ... not a byte of it is changed');
    await srv.keys.maybeSaveUse();
    is([srv.keys.unread, await ping(srv, b), fs.existsSync(mine)], [null, 401, true], '3 readable again: read without a restart, and «everybody out» of meanwhile is done');
    const fine = (await RC.get(srv, '/ui/api/cars')).json;
    is([fine.message, fine.warn], [null, false], '3 ... and the warning goes with its cause');
    await srv.close();
}

/* ======================= 4. the chat ======================= */

async function checkChat() {
    const dir = tmpDir(), tg = await telegram(), srv = await start(dir), f = path.join(dir, 'tg', 'out', 'chat.json'), offset = () => readJ(path.join(dir, 'tg', 'out', 'state.json')).offset;
    let b = bridge(dir, tg);
    await until(() => (readJ(path.join(dir, 'tg', 'out', 'status.json')) || {}).on === true);
    ok(await bind(srv, dir, tg, 111), '4 the owner binds his chat');
    await until(() => offset() === tg.n + 1);
    const down = async (hurt) => { await b.close(); hurt(); tg.sent.length = 0; tg.write(111, '/status'); const n = LOGS.length, o = offset(); b = bridge(dir, tg); await sleep(700); return [offset() === o, tg.sent.length, logged(n, /tg_file.*chat\.json/) > 0]; };
    is(await down(() => fs.chmodSync(f, 0)), [true, 0, true], '4 chat.json cannot be read: his message is not confirmed to Telegram, the log says why');
    fs.chmodSync(f, 0o600);
    ok(await until(() => tg.to(111).length === 1), '4 ... readable again: he has his answer without a restart', tg.sent);
    await until(() => offset() === tg.n + 1);
    is(await down(() => cut(f)), [true, 0, true], '4 broken: the same');
    const o = offset();
    await RC.formPost(srv, '/tg/unbind', {});
    ok(await until(() => fs.existsSync(f + '.bad') && b.state.ready), '4 ... «Отвязать» lets go of it, the broken one is kept');
    tg.write(333, '/status');
    await sleep(400);
    is([offset(), tg.sent.length], [o, 0], '4 ... still nothing is confirmed: what he wrote waits for him');
    await RC.formPost(srv, '/tg/code', {});
    tg.write(111, '/start 0000 0000');
    ok(await until(() => tg.to(111).length === 1), '4 ... a wrong code is answered');
    await sleep(400);
    ok(tg.sent.length === 1 && offset() === o, '4 ... once', tg.sent);
    ok(await bind(srv, dir, tg, 111), '4 ... and he binds the chat again');
    ok(await until(() => offset() === tg.n + 1 && tg.to(111).length === 3) && !tg.to(333).length, '4 ... and is answered what he asked before; a stranger is not', tg.sent);
    await b.close();
    cut(f);
    b = bridge(dir, tg);
    await sleep(300);
    ok(await bind(srv, dir, tg, 222) && fs.existsSync(f + '.bad2'), '4 broken once more: a new code lets go of it too');
    // what waits at Telegram while the chat is not known: at most a hundred notes at once, in memory only
    await b.close();
    cut(f);
    b = bridge(dir, tg);
    await sleep(300);
    for (let i = 0; i < 60; i++) tg.write(444, '/start 0000 ' + (1000 + i));
    await RC.formPost(srv, '/tg/unbind', {});
    ok(await until(() => b.state.hold && b.state.hold.size === 60), '4 many notes wait for him: each is looked at once', b.state.hold && b.state.hold.size);
    for (let i = 0; i < 90; i++) tg.write(555, 'x'.repeat(3000));
    ok(await until(() => offset() === tg.n + 1), '4 ... over a hundred: they are read as always, for his own could be behind them', [offset(), tg.n]);
    is([b.state.hold, tg.most <= 100, fs.statSync(path.join(dir, 'tg', 'out', 'state.json')).size < 16384], [null, true, true], '4 ... never more than a hundred at once, and nothing of them on the disk');
    ok(await bind(srv, dir, tg, 222), '4 ... and he can bind his chat');
    await b.close();
    await srv.close();
    tg.stop();
}

/* ======================= 5. the history of the codes and the clock ======================= */

async function checkClock() {
    const dir = tmpDir(), f = path.join(dir, 'faults', CAR + '.json');
    NOW = T0 - 40 * DAY;
    const srv = await start(dir);
    const post = (t, list) => RC.send(srv, { method: 'POST', path: '/api/v1/faults', headers: Object.assign({ 'content-type': 'application/json', 'x-car-id': CAR, 'x-car-now': String(t + 1000) }, auth(STATIC)), body: JSON.stringify({ v: 1, at: t, scope: 'stored', units: [[18, null, 'ok'], [96, null, 'ok']], list, cleared: null }) });
    const seen = () => { const s = readJ(f).seen; return Object.keys(s).sort().map((k) => [k, Math.round((s[k].first - T0) / HOUR), s[k].gone === null]); };
    await post(NOW, [[18, '100001', 8], [96, '200002', 9]]);
    NOW = T0;
    await post(T0, [[96, '200002', 9]]);
    const want = [['18:100001', -960, false], ['96:200002', -960, true]];
    is(seen(), want, '5 two codes since 40 days, one of them gone now');
    NOW = T0 - HOUR;
    is([(await post(T0 + MIN, [[96, '200002', 9]])).status, seen()], [200, want], '5 our clock an hour behind: the next reading takes nothing of it away');
    const late = readJ(f).last.got;
    ok(late >= T0, '5 ... and what we know of the time does not go back', late - T0);
    NOW = T0 + 300 * DAY;
    await post(NOW, [[96, '200002', 9]]);
    NOW = T0 + DAY;
    await post(NOW, [[96, '200002', 9]]);
    const M = readJ(f);
    is([M.last.got, M.last.t, M.seen['96:200002'].first < T0], [NOW, NOW, true], '5 our clock was far ahead once: right again by the car\'s, the times are of now, the code stays');
    const n = LOGS.length;
    fs.chmodSync(f, 0);
    const r = await post(NOW + MIN, [[96, '200002', 9]]);
    fs.chmodSync(f, 0o600);
    cut(f);
    await post(NOW + 2 * MIN, [[96, '200002', 9]]);
    is([r.status, r.json.retry, fs.existsSync(f + '.bad'), logged(n, /file_broken/)], [404, 'later', true, 1], '5 unreadable: the car keeps the reading; broken: kept beside');
    await srv.close();
    // BMW's own list
    const L = { v: 1, car: 'ab'.repeat(8), at: T0, n: 1, whole: true, base: true, seen: { '18:100001': { first: T0 - 40 * DAY, last: T0, gone: null } } };
    const read = (now) => FB.settle(FB.cleanLedger(L), now);
    is([read(T0 - HOUR), read(T0).at], [FB.cleanLedger(L), T0], '5 BMW\'s list with our clock an hour behind: whole');
    const back = read(T0 - 2 * DAY);
    is([back.at, back.seen['18:100001']], [T0 - 2 * DAY, { first: T0 - 40 * DAY, last: T0 - 2 * DAY, gone: null }], '5 ... written with a clock days ahead: its times are of now');
    ok(FC.cleanMemory({ v: 1, car: CAR, last: { at: 1, t: null, got: 9e15 }, units: {}, seen: {} }, CAR, T0).last === null, '5 a time of no century is still no memory');
}

/* ======================= 6. the reports and the papers ======================= */

async function checkReports() {
    const dir = tmpDir(), TWO = 'car-two002', two = 'b'.repeat(40), env = { RECV_TOKENS: CAR + ':' + STATIC + ',' + TWO + ':' + two }, f = (car) => path.join(dir, 'reports', car, 'index.json');
    let srv = await start(dir, env);
    const drive = async (car, key, day, t) => {
        const seg = RC.segment({ car, trip: '202612' + day + '-083000-ab01', seq: 0, tripMono0: 1000, mono0: 1000, off: t - 1000, final: true }), r = await RC.upload(srv, key, seg);
        if (r.status !== 201) throw new Error('segment ' + r.status + ' ' + r.text);
    };
    const sweep = async () => { NOW += 7 * HOUR; await start.hook.sweep(); };
    await drive(CAR, STATIC, '14', T0 - 2 * DAY);
    await drive(TWO, two, '14', T0 - 2 * DAY);
    await sweep();
    const trips = (car) => Object.keys((readJ(f(car)) || { trips: {} }).trips).length;
    is([trips(CAR), trips(TWO)], [1, 1], '6 two cars, a report each');
    await srv.close();
    fs.chmodSync(f(CAR), 0);
    let n = LOGS.length;
    srv = await start(dir, env);
    await drive(CAR, STATIC, '15', T0 - DAY);
    await drive(TWO, two, '15', T0 - DAY);
    await sweep();
    is([trips(TWO), logged(n, /index EACCES/) > 0], [2, true], '6 the index of one cannot be read: the other goes on, the log says it');
    fs.chmodSync(f(CAR), 0o600);
    is(trips(CAR), 1, '6 ... it is as it was');
    await sweep();
    is(trips(CAR), 2, '6 readable again: the trip of meanwhile is added, without a restart');
    fs.chmodSync(path.join(dir, 'reports', 'tmp'), 0o500);
    await start.hook.sweep();
    await srv.close();
    fs.chmodSync(path.join(dir, 'reports', 'tmp'), 0o700);
    cut(f(CAR));
    const was = fs.readFileSync(f(CAR), 'utf8'), pap = path.join(dir, 'papers', 'index.json');
    put(pap, '{"v":1,"papers":[');
    n = LOGS.length;
    srv = await start(dir, env);
    await sweep();
    is([fs.readFileSync(f(CAR) + '.bad', 'utf8') === was, trips(CAR), logged(n, /file_broken.*index\.json\.bad/)], [true, 2, 2], '6 broken: kept beside and said, made again from the trips; the papers\' list too');
    const page = (await RC.get(srv, '/ui/api/papers')).json;
    ok(fs.existsSync(pap + '.bad') && /повреждён/.test(page.message || ''), '6 ... «Документы» tells of it', page.message);
    await srv.close();
    // the warning is of the disk, not of this process: a year on and after a restart it is there, and so is the copy; it goes with the copy
    NOW += 366 * DAY;
    srv = await start(dir, env);
    await sweep();
    const later = (await RC.get(srv, '/ui/api/papers')).json.message, kept = fs.existsSync(pap + '.bad');
    fs.unlinkSync(pap + '.bad');
    is([kept, /повреждён/.test(later || ''), (await RC.get(srv, '/ui/api/papers')).json.message], [true, true, null], '6 ... a year later, after a restart, the copy and the warning are there, and the warning goes with the copy');
    await srv.close();
    NOW -= 366 * DAY;
    // twice broken: the first copy, which has more, is not lost
    cut(f(CAR));
    srv = await start(dir, env);
    await sweep();
    is([fs.readFileSync(f(CAR) + '.bad', 'utf8') === was, fs.existsSync(f(CAR) + '.bad2')], [true, true], '6 broken again: the first copy stays');
    await srv.close();
}

/* ======================= 7. RaceBox ======================= */

function session() {
    const out = ['Record,Time,Latitude,Longitude,Altitude,Speed,GForceX,GForceY,GForceZ,Lap,GyroX,GyroY,GyroZ'], t = Date.UTC(2026, 5, 1, 10);
    for (let i = 0; i < 600; i++) out.push([i + 1, new Date(t + i * 40).toISOString(), (44 + i / 1e5).toFixed(7), '20.0000000', '100.0', (50 + i / 60).toFixed(2), '0.0', '0.0', '1.0', 0, 0, 0, 0].join(','));
    return out.join('\r\n') + '\r\n';
}
async function checkRacebox() {
    const dir = tmpDir(), root = path.join(dir, 'racebox', CAR), text = session(), b = 'bnd' + 'x'.repeat(20);
    let srv = await start(dir);
    const send = async () => {
        const s = await RC.sessionOf(srv);
        const body = '--' + b + '\r\nContent-Disposition: form-data; name="car"\r\n\r\n' + CAR + '\r\n--' + b + '\r\nContent-Disposition: form-data; name="file"; filename="made-up.csv"\r\nContent-Type: text/csv\r\n\r\n' + text + '\r\n--' + b + '--\r\n';
        const r = await RC.send(srv, { method: 'POST', path: '/racebox/upload', body, headers: { cookie: s.cookie, 'x-csrf-token': s.csrf, 'content-type': 'multipart/form-data; boundary=' + b, origin: 'http://127.0.0.1:' + srv.port, 'sec-fetch-site': 'same-origin' } });
        return (/m=(\w+)/.exec(where(r)) || [])[1];
    };
    const ls = (d) => { try { return fs.readdirSync(d).sort(); } catch (e) { return []; } };
    is(await send(), 'ok', '7 a session is taken');
    const id = ls(root)[0], one = path.join(root, id);
    await srv.close();
    // what a stop between the two files left, and a folder that was being made
    ['info.json', 'summary.json', 'match.json'].forEach((x) => fs.rmSync(path.join(one, x), { force: true }));
    fs.mkdirSync(path.join(dir, 'racebox', 'tmp', id + '.0a0b0c0d'));
    let n = LOGS.length;
    srv = await start(dir);
    is([logged(n, /racebox_file.*missing/), ls(path.join(dir, 'racebox', 'tmp'))], [1, []], '7 the half of one: said at the start; what was being made is cleared');
    is([await send(), ls(one)], ['ok', ['info.json', 'match.json', 'src.gz', 'summary.json']], '7 ... the same file again takes its place');
    await srv.close();
    fs.chmodSync(path.join(one, 'info.json'), 0);
    srv = await start(dir);
    is([await send(), ls(one)], ['error', ['info.json', 'match.json', 'src.gz', 'summary.json']], '7 a whole one that cannot be read, sent again: refused, nothing is deleted');
    fs.chmodSync(path.join(one, 'info.json'), 0o600);
    await srv.close();
    srv = await start(dir);
    is(await send(), 'dup', '7 ... readable again: it is there');
    await srv.close();
}

(async () => {
    const only = process.argv.slice(2).filter((x) => /^\d$/.test(x)), all = [checkReader, checkCams, checkKeys, checkChat, checkClock, checkReports, checkRacebox];
    for (let i = 0; i < all.length; i++) {
        if (only.length && only.indexOf(String(i + 1)) < 0) continue;
        NOW = T0;
        try { await all[i](); } catch (e) { ok(false, (i + 1) + ' the section ran to its end', String(e && e.stack || e)); }
    }
    TMP.forEach((d) => { try { cp.execFileSync('chmod', ['-R', 'u+rwx', d]); fs.rmSync(d, { recursive: true, force: true }); } catch (e) { /* the system cleans it */ } });
    console.log('unread_check: ' + passed + ' passed, ' + failed + ' failed');
    process.exit(failed ? 1 : 0);
})().catch((e) => { console.log('FAIL ' + (e && e.stack || e)); process.exit(1); });
