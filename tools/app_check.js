'use strict';
/**
 * app_check.js - checks the receiver's side of the phone app (server/APP.md, server/lib/app_web.js): the real receiver on
 * 127.0.0.1, trips made by the real shared/rec_format.js, requests as the app sends them. Offline; every number is made up.
 *
 *   node tools/app_check.js [--verbose]
 *
 * One line per failed check (every one with --verbose), exit 1 on any failure or after the 60 s watchdog.
 *   1. The code: only with the login, 10 minutes, one phone, a new one ends the old one; wrong codes, wrong bodies, the block.
 *   2. The key: nothing without it, a car's key opens nothing of the app and the phone's nothing of the car's or the site's.
 *   3. The data: each path is the site's own answer; the first screen's; a photo of a paper; no trips yet.
 *   4. «Отключить», from the site and from the phone; a restart; phones.json broken, not readable, not writable.
 *   6. What the review of 0.39.0 found: a revoke that did not reach the disk, bodies dropped without keeping them, guesses at once.
 *   5. The log and phones.json: no key, no code, no name; the note in Telegram.
 */
const fs = require('fs');
const os = require('os');
const v8 = require('v8');
const vm = require('vm');
const http = require('http');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const ROOT = path.resolve(__dirname, '..');
const F = require(path.join(ROOT, 'shared', 'rec_format.js'));
const R = require(path.join(ROOT, 'server', 'receiver.js'));
const RC = require(path.join(__dirname, 'receiver_check.js'));
const App = require(path.join(ROOT, 'server', 'lib', 'app_web.js'));
const VERBOSE = process.argv.indexOf('--verbose') >= 0;

let failed = 0, passed = 0;
function ok(cond, name, detail) {
    if (cond) { passed++; if (VERBOSE) console.log('ok   ' + name); } else { failed++; console.log('FAIL ' + name + (detail !== undefined ? ' -- ' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 900) : '')); }
}
function is(got, want, name) { ok(JSON.stringify(got) === JSON.stringify(want), name, 'got ' + JSON.stringify(got) + ' want ' + JSON.stringify(want)); }
process.on('unhandledRejection', (e) => { console.log('FAIL unhandled rejection: ' + (e && e.stack || e)); process.exit(1); });

const MIN = 60000, HOUR = 60 * MIN, T0 = Date.UTC(2026, 11, 16, 17, 30), CAR = 'car-app001', TOK = 'r'.repeat(40), CHAT = 555000123, NAME = 'NameCanary iPhone';
const TMP = [], LOGS = [], CODES = [], KEYS = [];
let NOW = T0, dir = null, srv = null;
const file = (...a) => path.join(dir, ...a), readJ = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return null; } };
async function start(env, over) {
    srv = await R.start({
        env: RC.envFor(dir, { RECV_TOKENS: CAR + ':' + TOK, RECV_DOMAIN: 'rec.example.test', RECV_TZ: 'Europe/Belgrade', RECV_TG_SUMMARY: 'off', RECV_TRUST_PROXY: '1', ...env }), sink: (l) => LOGS.push(l),
        over: { now: () => NOW, scrypt: RC.SCRYPT_FAST, reportFirstMs: 100 * HOUR, reportPriceMs: 100 * HOUR, reportHook: (h) => { start.hook = h; }, ...over }
    });
}
async function begin() {
    if (srv) await srv.close();
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'app-check-'));
    TMP.push(dir);
    NOW = T0;
    await start();
}
/** A trip of 5 minutes ending at `end`, with a level, a range and an odometer. */
async function drive(name, end, odo) {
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
    const gz = zlib.gzipSync(Buffer.from(F.segmentText(meta, F.KEYS, rows))), r = await RC.upload(srv, TOK, { gz, sha: crypto.createHash('sha256').update(gz).digest('hex'), meta });
    if (r.status !== 201) throw new Error('upload ' + r.status + ' ' + r.text);
}

const phones = async (m) => (await RC.get(srv, '/ui/api/phones' + (m ? '?m=' + m : ''))).json;
/** «Подключить телефон». -> the code as it is shown */
async function code() { await RC.formPost(srv, '/phones/open', {}); const c = (await phones()).code; CODES.push(c); return c; }
function key() { const k = crypto.randomBytes(32).toString('base64url'); KEYS.push(k); return { k, sha: crypto.createHash('sha256').update(k).digest('hex') }; }
const post = (p, body, o) => RC.send(srv, Object.assign({ method: 'POST', path: p, body: typeof body === 'string' ? body : JSON.stringify(body), headers: { 'content-type': 'application/json' } }, o));
const pair = (c, k, o) => post('/api/app/v1/pair', Object.assign({ code: c, key_sha256: k.sha, name: NAME, app: '0.1.0' }, o && o.body), o && { ip: o.ip });
const api = (p, k, o) => RC.send(srv, Object.assign({ path: '/api/app/v1/' + p, headers: k ? { authorization: 'Bearer ' + k } : {} }, o));
const PATHS = ['state', 'trips', 'trip?car=' + CAR + '&trip=20261216-1000-app002', 'thumbs?car=' + CAR + '&trips=20261216-1000-app002', 'car', 'records', 'papers', 'paper?f=1-1.jpg'];

async function checkCode() {
    await begin();
    const a = key();
    is([(await RC.send(srv, { path: '/ui/api/phones' })).status, (await RC.send(srv, { method: 'POST', path: '/phones/open', body: '', headers: { 'content-type': 'application/x-www-form-urlencoded' } })).status], [401, 401], '1 the code is behind the login');
    is([(await pair('ABCD-EFGH', a)).json, (await phones()).left], [{ ok: false, error: 'bad_code', retry: 'never' }, 0], '1 no code open: refused');
    const opened = await RC.formPost(srv, '/phones/open', {}), p = await phones('open');
    CODES.push(p.code);
    is([opened.status, opened.headers.location, /^[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/.test(p.code), p.left, p.link, p.phones, p.message], [303, '/cars?m=open', true, 10 * MIN, 'catclusters://pair?u=https%3A%2F%2Frec.example.test&c=' + p.code.replace('-', ''), [], 'Код готов. Он на один телефон и живёт 10 минут.'], '1 the button: a code for 10 minutes and its link');
    const c2 = await code();
    is([(await pair(p.code, a)).status, c2 !== p.code], [403, true], '1 a new code ends the one before');
    is([(await post('/api/app/v1/pair', '{')).status, (await pair(c2, { sha: 'x' })).status, (await pair('ABC', a)).status, (await pair(null, a)).status, (await post('/api/app/v1/pair', 'null')).status, (await post('/api/app/v1/pair', 'x'.repeat(5000))).status,
        (await RC.send(srv, { method: 'POST', path: '/api/app/v1/pair', body: '{}' })).status, (await RC.send(srv, { path: '/api/app/v1/pair' })).status], [400, 400, 400, 400, 400, 413, 415, 405], '1 bodies that are none');
    const r = await pair(' ' + c2.toLowerCase().replace('-', ' ') + ' ', a, { body: { name: '  Name\u202eCanary\n iPhone ' + 'x'.repeat(80) } }), l = await phones();
    ok(r.status === 201 && r.json.ok && /^[0-9a-f]{16}$/.test(r.json.id) && r.json.version === R.VERSION && r.json.name.length === 40 && !/[\n\u202e]/.test(r.json.name), '1 the code as he types it, small letters and spaces: paired; the name on one line', r.json);
    is([l.left, l.code, l.link, l.phones.length, l.phones[0].app, l.phones[0].added], [0, null, null, 1, '0.1.0', T0], '1 ... the code is used up, the phone is in the list');
    is((await pair(c2, key())).status, 403, '1 ... no second phone with it');
    const c3 = await code();
    is([(await pair(c3, a)).json.error, (await phones()).code], ['known_key', c3], '1 the same key again: refused, the code stays');
    const two = await Promise.all([pair(c3, key()), pair(c3, key()), pair(c3, key())]);
    is(two.map((x) => x.status).sort(), [201, 403, 403], '1 three phones at once with one code: one is taken');
    const c4 = await code();
    NOW += 10 * MIN;
    is([(await pair(c4, key())).status, (await phones('open')).message, (await phones()).code], [403, null, null], '1 after 10 minutes the code is no more');
    const c5 = await code();
    await RC.formPost(srv, '/phones/close', {});
    is([(await pair(c5, key())).status, (await phones('closed')).message], [403, 'Код отменён.'], '1 «Отменить»');
    // guessing: 20 different wrong codes from one address, then even the right one is refused there and taken elsewhere
    const c6 = await code(), st = [];
    for (let i = 0; i < 20; i++) st.push((await pair('2222-222' + App.ALPHABET[i], key(), { ip: '203.0.113.9' })).status);
    const b = await pair(c6, key(), { ip: '203.0.113.9' });
    is([Array.from(new Set(st)), b.status, b.json.error, Number(b.headers['retry-after']) > 0, (await RC.send(srv, { path: '/login', ip: '203.0.113.9' })).status, (await pair(c6, key(), { ip: '203.0.113.10' })).status], [[403], 429, 'too_many_failures', true, 200, 201], '1 guessing: that address is blocked, for this alone');
}

async function checkKey() {
    await begin();
    const a = key();
    await pair(await code(), a);
    const st = async (k, o) => { const l = []; for (const p of PATHS) l.push((await api(p, k, o)).status); return Array.from(new Set(l)); };
    is([await st(null), await st('x'.repeat(43)), await st(TOK), (await RC.send(srv, { method: 'POST', path: '/api/app/v1/unpair', headers: { authorization: 'Bearer ' + TOK } })).status], [[401], [401], [401], 401], '2 without a key, with a wrong one, with the car\'s: nothing');
    const cookie = (await RC.login(srv)).cookie;
    is((await RC.send(srv, { path: '/api/app/v1/state', headers: { cookie } })).status, 401, '2 the site\'s session is no key either');
    const h = { authorization: 'Bearer ' + a.k };
    is([(await RC.send(srv, { path: '/api/v1/ping', headers: h })).status, (await RC.send(srv, { path: '/api/v1/cams/index', headers: h })).status, (await RC.send(srv, { path: '/ui/api/car', headers: h })).status, (await RC.send(srv, { path: '/', headers: h })).status, (await RC.send(srv, { path: '/ui/api/phones', headers: h })).status],
        [401, 401, 401, 303, 401], '2 the phone\'s key: nothing of the car\'s API and of the site');
    is([(await api('state', a.k, { method: 'POST', body: '' })).status, (await api('nothing', a.k)).status], [405, 404], '2 no other method, no other path');
    for (let i = 0; i < 20; i++) await api('state', 'k'.repeat(20) + i, { ip: '203.0.113.7' });
    is([(await api('state', a.k, { ip: '203.0.113.7' })).status, (await api('state', a.k)).status, (await RC.send(srv, { path: '/api/v1/ping', headers: { authorization: 'Bearer ' + TOK }, ip: '203.0.113.7' })).status], [429, 200, 200], '2 guessing keys: that address is blocked, the car there is not');
}

async function checkData() {
    await begin();
    const a = key();
    await pair(await code(), a);
    const e = (await api('state', a.k)).json;
    is([e.v, e.car, e.cars, e.odo, e.last, e.oil, e.fuel], [1, null, [], null, null, null, { level_l: null, range_km: null, at: null, l100: null, tank_km: null }], '3 no trips yet: an empty first screen');
    await drive('20261216-0900-app001', T0 - 3 * HOUR, [1000, 1040]);
    await drive('20261216-1000-app002', T0 - HOUR, [1040, 1080]);
    NOW += MIN;
    await start.hook.sweep();
    const s = (await api('state', a.k)).json;
    is([s.car, s.cars, s.odo, s.fuel.level_l, s.fuel.range_km, s.last && s.last.trip, s.last && s.last.duration_ms > 290000, s.tz, s.version, Object.keys(s.tyres.wheels)], [CAR, [CAR], { km: 1080, at: s.odo && s.odo.at }, 35, 420, '20261216-1000-app002', true, 'Europe/Belgrade', R.VERSION, ['fl', 'fr', 'rl', 'rr']], '3 the first screen');
    ok(Math.abs(s.odo.at - (T0 - HOUR)) < 2000, '3 ... the odometer at the end of the last trip', s.odo);
    ok(!/"(lat|lon|ll|pts)"/.test(JSON.stringify(s)), '3 ... nothing of where the car is');
    const site = { trips: 'trips', car: 'car', records: 'records' };
    for (const p of PATHS.filter((x) => /^(trips|trip\?|thumbs|car|records)/.test(x))) {
        const x = await api(p, a.k), y = await RC.get(srv, '/ui/api/' + p);
        ok(x.status === 200 && x.text === y.text && x.text.length > 50, '3 ' + p.split('?')[0] + ': the site\'s own answer', [x.status, y.status, site[p]]);
    }
    is([(await api('trip?car=' + CAR + '&trip=20261216-1000-nothere', a.k)).status, (await api('trip', a.k)).status, (await api('state?car=../x', a.k)).json.car], [404, 404, CAR], '3 a trip that is not there; a car that is none');
    // a paper with its photo, as the reports module keeps it
    const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('made up')]), n = T0 - HOUR, Paper = require(path.join(ROOT, 'server', 'lib', 'paper.js'));
    fs.mkdirSync(file('tg', 'out', 'papers'), { recursive: true });
    fs.writeFileSync(file('tg', 'out', 'papers', n + '-1.jpg'), jpg);
    fs.writeFileSync(file('tg', 'out', 'papers.json'), JSON.stringify({ v: 1, spent: {}, papers: [{ n, u: [1], mg: null, at: n, note: null, re: null, of: null, pages: [{ f: 'x', kind: 'photo', mid: 1, name: n + '-1.jpg', size: jpg.length }], state: 'read', tries: 1, bills: 1, next: 0,
        why: null, told: null, model: 'claude-opus-5-6', usd: 0.03, done: n, result: Paper.clean({ papers: [{ kind: 'service', title: 'Заказ-наряд', pages: [1], date: '2026-12-01', total: 100, currency: 'RSD', services: ['oil'], next_service: { km: 9000, date: null } }] }, NOW).papers }] }));
    await start.hook.priceLook();
    const p = (await api('papers', a.k)).json, href = p.papers.length ? p.papers[0].pages[0].href : '';
    is([p.papers.length, href, (await api('state', a.k)).json.oil], [1, '/api/app/v1/paper?f=' + n + '-1.jpg', { ago: '15 дней назад', next: '9 000 км', left: '7 920 км', leftDays: null }], '3 a paper, its photo\'s address of the app; the oil on the first screen');
    const pic = await RC.send(srv, { path: href, headers: { authorization: 'Bearer ' + a.k } });
    is([pic.status, pic.headers['content-type'], pic.buf.equals(jpg), (await RC.send(srv, { path: href })).status], [200, 'image/jpeg', true, 401], '3 ... the photo itself, with the key alone');
    is([(await api('paper?f=..%2Findex.json', a.k)).status, (await api('paper', a.k)).status, (await api('paper?f=' + n + '-9.jpg', a.k)).status], [404, 404, 404], '3 ... no other file');
}

async function checkRevoke() {
    await begin();
    const a = key(), b = key();
    await pair(await code(), a);
    NOW += MIN;
    await pair(await code(), b);
    const l = (await phones()).phones;
    is([l.length, l[0].added > l[1].added], [2, true], '4 two phones, the newest first');
    await srv.close();
    await start();
    is([(await api('state', a.k)).status, (await phones()).phones.length], [200, 2], '4 a restart: both still in');
    const r = await RC.formPost(srv, '/phones/revoke', { id: l[1].id });
    is([r.headers.location, (await phones('revoked')).message, (await api('state', a.k)).status, (await api('state', b.k)).status], ['/cars?m=revoked', 'Телефон отключён: его ключ больше не действует.', 401, 200], '4 «Отключить»: that one at once, the other stays');
    is([(await RC.formPost(srv, '/phones/revoke', { id: l[1].id })).headers.location, (await RC.formPost(srv, '/phones/revoke', {})).headers.location], ['/cars?m=gone', '/cars?m=gone'], '4 ... twice, or none named');
    is([(await api('unpair', b.k, { method: 'POST', body: '' })).status, (await api('state', b.k)).status, readJ(file('phones.json')).phones], [200, 401, []], '4 the phone goes by itself');
    // the file
    const c = key();
    fs.chmodSync(dir, 0o500);
    const cd = await code(), no = await pair(cd, c), st = (await api('state', c.k)).status;
    fs.chmodSync(dir, 0o700);
    is([no.status, st, (await phones()).code, (await pair(cd, c)).status, (await api('state', c.k)).status], [500, 401, cd, 201, 200], '4 a disk that takes nothing: not paired, the same code again when it does');
    await srv.close();
    fs.writeFileSync(file('phones.json'), '{"v":1,"phones":[');
    await start();
    is([(await api('state', c.k)).status, (await phones()).phones, fs.readdirSync(dir).filter((f) => /^phones\.json\.broken-/.test(f)).length], [401, [], 1], '4 a broken file is set aside: no phone gets in, the receiver runs');
}

async function checkQuiet() {
    await begin();
    fs.mkdirSync(file('tg', 'out'), { recursive: true });
    fs.writeFileSync(file('tg', 'out', 'status.json'), JSON.stringify({ on: true, at: NOW }));
    fs.writeFileSync(file('tg', 'out', 'chat.json'), JSON.stringify({ chat_id: CHAT, bound_at: T0, bind_n: 1 }));
    const a = key();
    await pair(await code(), a);
    let q = [];
    for (let i = 0; i < 100 && q.length < 2; i++) { q = fs.existsSync(file('tg', 'queue')) ? fs.readdirSync(file('tg', 'queue')).filter((f) => /^auth-/.test(f)) : []; await new Promise((r) => setTimeout(r, 10)); }
    is(q.map((f) => readJ(file('tg', 'queue', f)).text).filter((t) => !/^Вход/.test(t)), ['Подключён телефон: ' + NAME + ', 16.12 в 18:30. Если это были не вы, отключите его на странице «Машины».'], '5 Telegram says that a phone was connected');
    const disk = fs.readFileSync(file('phones.json'), 'utf8'), log = LOGS.join('');
    ok(KEYS.every((k) => disk.indexOf(k) < 0 && log.indexOf(k) < 0) && log.length > 1000, '5 no key on the disk or in the log');
    ok(CODES.length > 5 && CODES.every((c) => c && log.indexOf(c) < 0 && log.indexOf(c.replace('-', '')) < 0) && !/NameCanary/.test(log), '5 no code and no phone\'s name in the log');
    ok(!/refused log fields/.test(log) && (fs.statSync(file('phones.json')).mode & 0o077) === 0, '5 phones.json is the server\'s own to read', (fs.statSync(file('phones.json')).mode & 0o777).toString(8));
    is([App.nameOf(null), App.nameOf('\n'), App.codeOf({}), App.codeOf('ab-1'), App.ALPHABET.length], ['iPhone', 'iPhone', '', 'AB1', 31], '5 names and codes that are none');
}

/** n requests to `path` whose bodies wait for their last byte; go(): all of them end. -> the statuses */
function held(n, path0, headers, body) {
    const all = [];
    for (let i = 0; i < n; i++) {
        const b = Buffer.from(body(i)), h = {};
        h.done = new Promise((yes) => {
            h.req = http.request({ host: '127.0.0.1', port: srv.port, method: 'POST', path: path0, headers: Object.assign({ 'content-length': b.length }, headers(i)) }, (res) => { res.resume(); res.on('end', () => yes(res.statusCode)); });
            h.req.on('error', () => yes(0));
            h.req.write(b.slice(0, -1));
        });
        h.last = b.slice(-1);
        all.push(h);
    }
    return { go: () => { all.forEach((h) => h.req.end(h.last)); return Promise.all(all.map((h) => h.done)); } };
}

async function checkReview() {
    await begin();
    const a = key(), wait = (ms) => new Promise((r) => setTimeout(r, ms));
    await pair(await code(), a);
    const id = (await phones()).phones[0].id, lock = (on) => fs.chmodSync(dir, on ? 0o500 : 0o700);
    // a revoke whose write fails: dead at once, and dead after the restart too
    lock(true);
    const r1 = await RC.formPost(srv, '/phones/revoke', { id }), s1 = (await api('state', a.k)).status;
    lock(false);
    const kept = readJ(file('phones.json')).phones.length;
    await srv.close();
    await start();
    is([r1.status, s1, kept, (await api('state', a.k)).status, readJ(file('phones.json')).phones.length], [500, 401, 1, 401, 0], '6 a revoke that did not reach the disk is written at the end: the key stays dead after a restart');
    await srv.close();
    await start(null, { phonesRetryMs: 40 });
    const b = key();
    await pair(await code(), b);
    lock(true);
    await RC.formPost(srv, '/phones/revoke', { id: (await phones()).phones[0].id });
    await wait(120);
    lock(false);
    let left = 1;
    for (let i = 0; i < 100 && left; i++) { await wait(20); left = readJ(file('phones.json')).phones.length; }
    is(left, 0, '6 ... and by itself as soon as the disk takes it');
    // «Отменить» while a pairing is being written, which then fails
    const real = fs.promises.rename, c = await code();
    let fail = null;
    const at = new Promise((yes) => { fs.promises.rename = (from, to) => (/phones\.json$/.test(to) && !fail ? new Promise((y, no) => { fail = no; yes(); }) : real.call(fs.promises, from, to)); });
    const p = pair(c, key());
    await Promise.race([at, wait(3000)]);
    await RC.formPost(srv, '/phones/close', {});
    if (fail) fail(Object.assign(new Error('made up'), { code: 'ENOSPC' }));
    fs.promises.rename = real;
    is([!!fail, (await p).status, (await phones()).code], [true, 500, null], '6 a code he cancelled does not come back with a failed write');
    // keys and names that are none
    const e = crypto.createHash('sha256').update('').digest('hex');
    is([(await pair(await code(), { sha: [e] })).status, (await pair(await code(), { sha: e }, { body: { name: 'x'.repeat(39) + '\ud83d\ude97' } })).status], [400, 201], '6 a hash in a list is none');
    is([(await RC.send(srv, { path: '/api/app/v1/state', headers: { authorization: 'Basic zzz' } })).status, (await phones()).phones.map((x) => x.name.isWellFormed() && x.name.length)], [401, [40]], '6 another kind of Authorization opens nothing, a name is never cut inside a character');
    // guesses: an IPv6 host has a whole /64; bodies held back do not get more tries
    const c6 = await code(), st = [];
    for (let i = 0; i < 20; i++) st.push((await pair('3333-333' + App.ALPHABET[i], key(), { ip: '2001:db8:1:2::' + (i + 1).toString(16) })).status);
    is([Array.from(new Set(st)), (await pair(c6, key(), { ip: '2001:db8:1:2:ffff::9' })).status, (await pair('4444-4444', key(), { ip: '2001:db8:1:3::1' })).status], [[403], 429, 403], '6 guessing from many addresses of one /64: blocked, its neighbour not');
    const many = held(60, '/api/app/v1/pair', () => ({ 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.77' }), (i) => JSON.stringify({ code: '5555-55' + App.ALPHABET[i % 31] + App.ALPHABET[i >> 5], key_sha256: e, name: 'x', app: '1' }));
    await wait(150);
    const codes = await many.go();
    is([codes.filter((x) => x === 403).length, codes.filter((x) => x === 429).length], [20, 40], '6 sixty guesses at once, their bodies held back: twenty are looked at');
    // refused bodies are dropped as they come
    v8.setFlagsFromString('--expose_gc');
    const gc = vm.runInNewContext('gc');
    gc();
    const m0 = process.memoryUsage().arrayBuffers, big = Buffer.alloc((1 << 20) - 1, 120), fat = held(60, '/api/app/v1/pair', () => ({ 'content-type': 'text/plain' }), () => big);
    await wait(700);
    gc();
    const grown = (process.memoryUsage().arrayBuffers - m0) / (1 << 20);
    is(Array.from(new Set(await fat.go())), [415], '6 sixty bodies of 1 MiB of the wrong kind: refused');
    ok(grown < 75, '6 ... and not kept (60 MiB of them are this check\'s own copies)', grown.toFixed(1) + ' MiB');
    // a file that cannot be read: the phones wait, the car does not
    await srv.close();
    const was = fs.readFileSync(file('phones.json'));
    fs.chmodSync(file('phones.json'), 0);
    await start();
    await drive('g1h2j3k4', NOW, [1000, 1005]);
    const u = await phones();
    is([(await api('state', a.k)).status, (await pair('ABCD-EFGH', key())).status, u.unread, /phones\.json/.test(u.message), (await RC.formPost(srv, '/phones/open', {})).headers.location, (await phones()).code], [503, 503, true, true, '/cars?m=unread', null], '6 phones.json not readable: the car uploads, the phones are told to wait');
    fs.chmodSync(file('phones.json'), 0o600);
    await srv.close();
    is(fs.readFileSync(file('phones.json')).equals(was), true, '6 ... and nothing is written over it');
    // no address of its own
    await start({ RECV_DOMAIN: '' });
    await RC.formPost(srv, '/phones/open', {});
    const n = await phones();
    is([/^.{4}-.{4}$/.test(n.code), n.link], [true, null], '6 without RECV_DOMAIN: a code and no link');
}

(async () => {
    const t0 = Date.now();
    setTimeout(() => { console.log('FAIL app_check did not finish in 60 s'); process.exit(1); }, 60000).unref();
    for (const f of [checkCode, checkKey, checkData, checkRevoke, checkQuiet, checkReview]) await f().catch((e) => ok(false, f.name + ' threw', e.stack));
    await srv.close();
    TMP.forEach((d) => { try { fs.chmodSync(d, 0o700); } catch (e) { /* gone */ } fs.rmSync(d, { recursive: true, force: true }); });
    console.log((failed ? 'FAIL' : 'ok') + ' app_check: ' + passed + ' passed, ' + failed + ' failed (' + ((Date.now() - t0) / 1000).toFixed(1) + ' s)');
    process.exit(failed ? 1 : 0);
})();
