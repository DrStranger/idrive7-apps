'use strict';
/**
 * app_check.js - checks the receiver's side of the phone app (server/APP.md, server/lib/app_web.js): the real receiver on
 * 127.0.0.1, trips made by the real shared/rec_format.js, requests as the app sends them. Offline; every number is made up.
 *
 *   node tools/app_check.js [--verbose]
 *
 * One line per failed check (every one with --verbose), exit 1 on any failure or after the 120 s watchdog.
 *   1. The code: only with the login, 10 minutes, one phone, a new one ends the old one; wrong codes, wrong bodies, the block.
 *   2. The key: nothing without it, a car's key opens nothing of the app and the phone's nothing of the car's or the site's.
 *   3. The data: each path is the site's own answer; the first screen's; a photo of a paper; no trips yet; BMW's data on the first screen (0.41.0):
 *      the car alone, never BMW's code or anything of the connection (the helper is played by its two files).
 *   4. «Отключить», from the site and from the phone; a restart; phones.json broken, not readable, not writable.
 *   6. What the review of 0.39.0 found: a revoke that did not reach the disk, bodies dropped without keeping them, guesses at once.
 *   5. The log and phones.json: no key, no code, no name; the note in Telegram.
 *   7. A paper from the phone (server/lib/report_uploads.js), the bridge played by tg/out/status.json and papers.json written here:
 *      http.js saveBody alone, the key, a bridge that does not read, a page and «send» and both again, what is refused, pages in flight, the day's count, those
 *      waiting, the folder's room, the disk, the month's share, the hand-over to the bridge's job and its rows, what a sweep removes,
 *      crashes between the steps, folders and a list that cannot be used, the log.
 *   8. A paper looked over on the phone (0.42.0): the four requests' key, shapes and pace, two phones at once, words and added pages with their
 *      bounds, `busy` and the rows with `of`, a paper deleted meanwhile.
 *   9. Something said (server/VOICE.md): a bridge that does not know it, the key, the shapes, the one file that has his words, its own day's count,
 *      the end of the job and what is learnt then (once, also after a crash in between), its rows; `me`: read, changed, broken, not readable.
 */
const fs = require('fs');
const os = require('os');
const v8 = require('v8');
const vm = require('vm');
const net = require('net');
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
    is([(await api('state', 'k'.repeat(30), { ip: '203.0.113.7' })).status, (await api('state', a.k, { ip: '203.0.113.7' })).status, (await RC.send(srv, { path: '/api/v1/ping', headers: { authorization: 'Bearer ' + TOK }, ip: '203.0.113.7' })).status], [429, 200, 200], '2 guessing keys: that address is blocked, but not the phone that is in (0.50.0) nor the car there');
}

async function checkData() {
    await begin();
    const a = key();
    await pair(await code(), a);
    const e = (await api('state', a.k)).json;
    is([e.v, e.car, e.cars, e.odo, e.last, e.oil, e.fuel], [1, null, [], null, null, null, { level_l: null, range_km: null, at: null, l100: null, tank_km: null }], '3 no trips yet: an empty first screen');
    is(['bmw' in e, e.bmw, Object.keys(e).pop()], [true, null, 'bmw'], '3 ... and nothing of BMW: `bmw` null, the last key (0.41.0)');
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
    // 0.45.0: what he says of the car itself (all of it: tools/health_web_check.js, part 11)
    const say = async (k, set, rev) => { const x = await RC.send(srv, { method: 'POST', path: '/api/app/v1/car/card?car=' + CAR, body: JSON.stringify({ id: crypto.randomBytes(16).toString('hex'), rev, set }), headers: Object.assign({ 'content-type': 'application/json' }, k ? { authorization: 'Bearer ' + k } : {}) }); return [x.status, x.json && (x.json.error || x.json.health.card.title)]; };
    is([await say(a.k, { make: 'Kia', model: 'Ceed', power: 'petrol', turbo: true }, 0), (await api('health', a.k)).json.card.title, (await say(a.k, { gear: 'x' }, 1))[0], (await say('x'.repeat(43), { gear: 'auto' }, 1))[0], (await say(null, { gear: 'auto' }, 1))[0], (await api('car/card', a.k)).status],
        [[201, 'Kia Ceed'], 'Kia Ceed', 422, 401, 401, 405], '3 the car\'s card: said on the phone, there in the table; a wrong value, a wrong key, none, another method');
    ok(LOGS.some((l) => /"ev":"app_health"/.test(l) && /"kind":"card"/.test(l) && /"result":"ok"/.test(l)) && !LOGS.some((l) => /Ceed/.test(l)), '3 ... the log has the kind and the result, no car');
    // 0.41.0: the car between the trips, by BMW CarData; the helper is played by its two files (made-up values; the receiver's half is tools/cardata_web_check.js)
    const t = NOW - 20 * MIN, fv = (v) => ({ v, t }), f = { lock: fv('locked'), fuel_l: fv(27), fuel_pct: fv(54), range_km: fv(380), odo_km: fv(61480), volt: fv(12.43), tyre_fl: fv(2.4), tyre_fl_t: fv(2.5), service_km: fv(9000), dtc_n: fv(4), lat: fv(44.123456) };
    ['door_fd', 'door_fp', 'door_rd', 'door_rp', 'win_fd', 'win_fp', 'win_rd', 'win_rp', 'boot', 'hood'].forEach((k) => { f[k] = fv('closed'); });
    const played = (state, code) => ({ v: 1, at: NOW, state, why: null, code, lost_n: 0, applied: { connect_n: 0, disconnect_n: 0, refresh_n: 0 }, api: { ok: NOW - MIN, try: NOW - MIN, next: NOW + 35 * MIN, every_s: 2160, rest: null, used: 9, hand: 3 },
        stream: { state: 'off', proved: false, since: null, msg: null, next: null } });
    fs.mkdirSync(file('cardata', 'out'), { recursive: true });
    fs.writeFileSync(file('cardata', 'out', 'status.json'), JSON.stringify(played('on', null)));
    fs.writeFileSync(file('cardata', 'out', 'state.json'), JSON.stringify({ v: 1, at: NOW, polled: NOW - MIN, f }));
    const b = (await api('state', a.k)).json, appCar = await api('car', a.k), siteCar = await RC.get(srv, '/ui/api/car');
    is(b.bmw, { at: t, head: 'Машина закрыта', tone: 'ok', sub: 'Двери, окна, багажник и капот закрыты', old: null, nums_at: t, fuel_l: 27, fuel_pct: 54, range_km: 380, odo_km: 61480,
        tyres: { fl: { bar: 2.4, target: 2.5 }, fr: { bar: null, target: null }, rl: { bar: null, target: null }, rr: { bar: null, target: null } }, volt: 12.43, service: { text: 'через 9 000 км', late: false }, faults: 4,
        faults_more: false, faults_care: null, faults_part: false, lock: 'locked', open: [], times: { fuel_l: t, range_km: t, odo_km: t, tyres: t, volt: t } },
    '3 BMW\'s data on the first screen (0.41.0): `bmw` is the car as BMW last told it, with BMW\'s own time');
    ok(siteCar.json && siteCar.json.bmw && JSON.stringify(b.bmw) === JSON.stringify(siteCar.json.bmw.car) && appCar.status === 200 && appCar.text === siteCar.text && appCar.text.indexOf('"bmw":{"state":"on"') > 0,
        '3 ... the very `car` object of the site\'s answer; /api/app/v1/car is still the site\'s text', [appCar.status, appCar.text.length, siteCar.text.length]);
    is([b.fuel.level_l, b.fuel.range_km, b.odo.km, Object.keys(b.fuel), Object.keys(b.odo)], [35, 420, 1080, ['level_l', 'range_km', 'at', 'l100', 'tank_km'], ['km', 'at']], '3 ... the trip\'s own fuel and odometer stay the trip\'s, with their keys');
    ok(!/"(lat|lon|ll|pts)"/.test(JSON.stringify(b)) && JSON.stringify(b).indexOf('44.12') < 0, '3 ... still nothing of where the car is');
    fs.writeFileSync(file('cardata', 'out', 'status.json'), JSON.stringify(played('wait', { user: 'KQ7M-2XPD', link: 'https://customer.bmwgroup.com/oneid/link?user_code=KQ7M-2XPD', exp: NOW + 4 * MIN })));
    const w = await api('state', a.k), wCar = await api('car', a.k), wSite = await RC.get(srv, '/ui/api/car');
    ok(wSite.json.bmw.code && wSite.json.bmw.code.code === 'KQ7M-2XPD' && wCar.text === wSite.text && w.json.bmw && w.json.bmw.tone === 'dim' && !/KQ7M|bmwgroup|"(code|link|foot|can|note)"/.test(w.text),
        '3 ... while BMW\'s code waits on the site: the first screen has the car alone, no code, no link, nothing of the connection', w.text.slice(-300));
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
    return { all, go: () => { all.forEach((h) => h.req.end(h.last)); return Promise.all(all.map((h) => h.done)); } };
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
    let grown = 0;
    for (let i = 0; i < 10; i++) {                                  // what is just being read goes with the next look; what is kept stays
        gc();
        grown = (process.memoryUsage().arrayBuffers - m0) / (1 << 20);
        if (grown < 75) break;
        await wait(300);
    }
    is(Array.from(new Set(await fat.go())), [415], '6 sixty bodies of 1 MiB of the wrong kind: refused');
    ok(grown < 75, '6 ... and not kept (60 MiB of them are this check\'s own copies)', grown.toFixed(1) + ' MiB');
    // a file that cannot be read: the phones wait, the car does not
    await srv.close();
    const was = fs.readFileSync(file('phones.json'));
    fs.chmodSync(file('phones.json'), 0);
    await start();
    await drive('g1h2j3k4', NOW, [1000, 1005]);
    const u = await phones();
    is([(await api('state', a.k)).status, (await pair('ABCD-EFGH', key())).status, u.unread, /список телефонов.*README, раздел «Нет доступа к файлам»/.test(u.message) && !/\.json|data\//.test(u.message), (await RC.formPost(srv, '/phones/open', {})).headers.location, (await phones()).code], [503, 503, true, true, '/cars?m=unread', null], '6 phones.json not readable: the car uploads, the phones are told to wait');
    fs.chmodSync(file('phones.json'), 0o600);
    await srv.close();
    is(fs.readFileSync(file('phones.json')).equals(was), true, '6 ... and nothing is written over it');
    // no address of its own
    await start({ RECV_DOMAIN: '' });
    await RC.formPost(srv, '/phones/open', {});
    const n = await phones();
    is([/^.{4}-.{4}$/.test(n.code), n.link], [true, null], '6 without RECV_DOMAIN: a code and no link');
}

/* ---------------- 7. a paper from the phone ---------------- */

const DAY = 24 * HOUR, MiB = 1 << 20, UPS = [], NOTE = 'NoteCanary масло, 42 310 км';
const WHEN = '16.12.2026 18:30', SEND_MAX = { pages: 10, jpeg: 4 * MiB, pdf: 15 * MiB, note: 500 };
const PaperLib = require(path.join(ROOT, 'server', 'lib', 'paper.js'));
let JOBS = [], SEQ = 0;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(cond) { for (let i = 0; i < 400; i++) { if (cond()) return true; await wait(10); } return false; }
const upId = () => { const id = crypto.randomBytes(16).toString('hex'); UPS.push(id); return id; };
const jpg = (tag, n) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('made up ' + (tag || '')), Buffer.alloc(n || 0, 7)]);
const PDF = Buffer.from('%PDF-1.4 made up');
const bearer = (k, type) => Object.assign({ 'content-type': type }, k ? { authorization: 'Bearer ' + k } : {});
const pagePath = (id, i) => '/api/app/v1/upload/page?id=' + id + '&i=' + i;
const upPage = (k, id, i, body, type, o) => RC.send(srv, Object.assign({ method: 'POST', path: pagePath(id, i), body, headers: bearer(k, type || 'image/jpeg') }, o));
const upSend = (k, body, type) => RC.send(srv, { method: 'POST', path: '/api/app/v1/upload/send', body: typeof body === 'string' ? body : JSON.stringify(body), headers: bearer(k, type || 'application/json') });
const no = (r) => [r.status, r.json && r.json.error, r.json && r.json.retry, r.headers['retry-after'] || null];
const upFile = (name) => file('tg', 'in', 'up', name);
const upDir = () => { try { return fs.readdirSync(file('tg', 'in', 'up')).sort(); } catch (e) { return null; } };
const tmpFiles = () => fs.readdirSync(file('reports', 'tmp'));
const ups = () => (readJ(file('papers', 'uploads.json')) || { ups: [] }).ups.map((x) => x.id);
const appPapers = async (k) => (await api('papers', k)).json;
const rowsOf = async (k) => (await appPapers(k)).waiting;
/** As the bridge writes: a new file each time. */
function outFile(name, o) { const f = file('tg', 'out', name); fs.writeFileSync(f + '.new', JSON.stringify(o)); fs.renameSync(f + '.new', f); }
/** The bridge is alive and reads; p: its `papers`, o: the rest. */
const reader = (p, o) => outFile('status.json', Object.assign({ on: true, why: null, at: NOW, chat: false, papers: Object.assign({ on: true, why: null, month_usd: 0, limit_usd: 10, month_n: 0 }, p) }, o));
/** The bridge's job of an upload, as tg/papers.js keeps it; named: it has its own copies of the `pages` pages. */
function bjob(up, o, named, pages) {
    const n = T0 + 1000 + (++SEQ), j = Object.assign({                  // (as the bridge: never a number twice)
        n, u: [], up, mg: null, at: NOW, note: null, re: null, of: null, state: 'new', tries: 0, bills: 0, next: 0, why: null, told: null, result: null, model: null, usd: 0, done: null,
        pages: Array.from({ length: pages || 1 }, (v, i) => ({ f: null, kind: 'photo', mid: null, name: named ? n + '-' + (i + 1) + '.jpg' : null, size: 100 }))
    }, o);
    JOBS.push(j);
    return j;
}
const bridgeFile = () => outFile('papers.json', { v: 1, spent: {}, papers: JOBS });
/** The bridge's list as it is now, and the receiver looks at once. */
const bridge = async () => { bridgeFile(); await start.hook.priceLook(); };
/** A new folder, a receiver, a bridge that reads, one phone. -> its key */
async function world(env, over) {
    if (srv) await srv.close();
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'app-check-'));
    TMP.push(dir);
    NOW = T0;
    JOBS = [];
    await start(env, over);
    reader();
    const a = key();
    await pair(await code(), a);
    return a;
}
/** A whole paper of `n` pages, sent. -> its id */
async function paper(k, n, note) {
    const id = upId();
    for (let i = 1; i <= (n || 1); i++) { const p = await upPage(k, id, i, jpg('p' + i)); if (p.status !== 201) throw new Error('page ' + p.status + ' ' + p.text); }
    const s = await upSend(k, { id, pages: n || 1, note });
    if (s.status !== 201) throw new Error('send ' + s.status + ' ' + s.text);
    return id;
}
/** A POST that says `total` bytes and sends the first KiB (or `sent` bytes) only: the answer comes without the rest, or not at all (status -1). */
function unsent(p, headers, total, sent) {
    return new Promise((yes) => {
        const parts = [], req = http.request({ host: '127.0.0.1', port: srv.port, method: 'POST', path: p, headers: Object.assign({ 'content-length': total }, headers) }, (res) => {
            res.on('data', (d) => parts.push(d));
            res.on('end', () => { let json = null; try { json = JSON.parse(Buffer.concat(parts).toString('utf8')); } catch (e) { json = null; } yes({ status: res.statusCode, close: res.headers.connection === 'close', json }); req.destroy(); });
        });
        req.on('error', () => yes({ status: 0 }));
        req.write(Buffer.alloc(sent || 1024, 120));
        setTimeout(() => { yes({ status: -1 }); req.destroy(); }, 3000).unref();
    });
}
/** A request nobody waits for (its receiver is about to stand still). */
function hang(p, headers, body) {
    const req = http.request({ host: '127.0.0.1', port: srv.port, method: 'POST', path: p, headers: Object.assign({ 'content-length': body.length }, headers) }, (res) => res.resume());
    req.on('error', () => {});
    req.end(body);
    return req;
}

/** http.js saveBody alone: a server that puts every body into `dest`, then reads the rest away and answers with what came of it. */
async function checkSaveBody() {
    const HL = require(path.join(ROOT, 'server', 'lib', 'http.js')), d = fs.mkdtempSync(path.join(os.tmpdir(), 'app-check-body-')), dest = path.join(d, 'body'), got = [];
    TMP.push(d);
    let cap = 10000;
    const own = http.createServer((req, res) => {
        HL.saveBody(req, dest, cap).then(async (r) => { got.push(r); const rest = r.aborted ? 'aborted' : await HL.drain(req, 1 << 20); if (rest !== 'aborted') HL.sendJson(res, 200, { rest }); });
    });
    await new Promise((yes) => own.listen(0, '127.0.0.1', yes));
    const put = (body) => RC.send({ port: own.address().port }, { method: 'POST', path: '/', body }), there = () => fs.existsSync(dest), body = Buffer.concat([jpg('whole'), crypto.randomBytes(5000)]);
    const a = await put(body), r1 = got.pop();
    is([a.json, r1.bytes, r1.head.equals(body.subarray(0, 16)), fs.readFileSync(dest).equals(body), (fs.statSync(dest).mode & 0o777).toString(8)], [{ rest: 'ok' }, body.length, true, true, '600'], '7 saveBody: the body in the file, its length and its first 16 bytes');
    const b = await put(body), r2 = got.pop();
    is([b.json, r2, fs.readFileSync(dest).equals(body)], [{ rest: 'ok' }, { io: 'EEXIST' }, true], '7 ... never over a file that is there; the request can still be read away and answered');
    fs.unlinkSync(dest);
    const short = await put(Buffer.from('abc')), r3 = got.pop();
    is([short.status, r3.bytes, r3.head.toString()], [200, 3, 'abc'], '7 ... a body shorter than 16 bytes: all of it is the head');
    fs.unlinkSync(dest);
    // over the cap while the body is still coming: the rest can be read away and the answer sent
    cap = 3000;
    const c = new Promise((yes) => {
        const rq = http.request({ host: '127.0.0.1', port: own.address().port, method: 'POST', path: '/', headers: { 'content-length': body.length } }, (res) => { const parts = []; res.on('data', (x) => parts.push(x)); res.on('end', () => yes(Buffer.concat(parts).toString())); });
        rq.on('error', (e) => yes(e.code));
        rq.write(body.subarray(0, -1));
        until(() => got.length === 1).then(() => wait(30)).then(() => rq.end(body.subarray(-1)));
        setTimeout(() => yes('no answer'), 3000).unref();
    });
    is([await c, got.pop(), there()], ['{"rest":"ok"}', { over: true }, false], '7 ... over the cap: reading stops, no file is left, and the request is not torn down: the rest is read away, the answer sent');
    cap = 1 << 20;
    const cut = http.request({ host: '127.0.0.1', port: own.address().port, method: 'POST', path: '/', headers: { 'content-length': 50000 } });
    cut.on('error', () => {});
    cut.write(body);
    const begun = await until(there);
    cut.destroy();
    const ended = await until(() => got.length === 1), r5 = got.pop();
    is([begun, ended, r5, there()], [true, true, { aborted: true }, false], '7 ... cut off on the way: no file is left');
    await new Promise((yes) => own.close(yes));
    // the client went before anybody read its body: 'close' has come and comes no second time
    const late = [], dead = http.createServer((req) => { req.on('error', () => {}); req.on('close', () => Promise.race([HL.drain(req, 1 << 20), wait(500).then(() => 'never')]).then((r) => late.push(r))); });
    await new Promise((yes) => dead.listen(0, '127.0.0.1', yes));
    const went = http.request({ host: '127.0.0.1', port: dead.address().port, method: 'POST', path: '/', headers: { 'content-length': 1000 } });
    went.on('error', () => {});
    went.flushHeaders();
    await wait(50);
    went.destroy();
    await until(() => late.length === 1);
    is(late, ['aborted'], '7 drain of a request that is closed already: aborted at once, not a wait without end');
    await new Promise((yes) => dead.close(yes));
}

async function checkUpKey() {
    const a = await world(), id = upId(), cookie = (await RC.login(srv)).cookie, body = jpg('key');
    const both = async (k, extra) => [(await upPage(k, id, 1, body, null, extra)).status, (await RC.send(srv, Object.assign({ method: 'POST', path: '/api/app/v1/upload/send', body: JSON.stringify({ id, pages: 1 }), headers: bearer(k, 'application/json') }, extra))).status];
    const cookies = [(await RC.send(srv, { method: 'POST', path: pagePath(id, 1), body, headers: { 'content-type': 'image/jpeg', cookie } })).status, (await RC.send(srv, { method: 'POST', path: '/api/app/v1/upload/send', body: '{}', headers: { 'content-type': 'application/json', cookie } })).status];
    is([await both(null), await both('x'.repeat(43)), await both(TOK), cookies, upDir(), tmpFiles()], [[401, 401], [401, 401], [401, 401], [401, 401], [], []], '7 a page and «send»: nothing without a key, with a wrong one, with the car\'s, with the site\'s session');
    const g1 = await api('upload/page?id=' + id + '&i=1', a.k), g2 = await api('upload/send', a.k);
    is([g1.status, g1.headers.allow, g2.status, g2.headers.allow], [405, 'POST', 405, 'POST'], '7 ... GET: no such method');
    const big = await unsent(pagePath(id, 1), { 'content-type': 'image/jpeg' }, 20 * MiB);
    is([big.status, big.close, big.json && big.json.error], [401, true, 'no_token'], '7 ... 20 MB without a key: answered and closed, the body is not read');
}

async function checkUpReading() {
    const a = await world(), id = upId(), lines = () => LOGS.filter((l) => /"ev":"app_upload"/.test(l) && /"reason":"reading_off"/.test(l)).length, l0 = lines();
    const off = async () => { const p = await upPage(a.k, id, 1, jpg('off')), s = await upSend(a.k, { id, pages: 1 }); return [no(p), no(s), (await appPapers(a.k)).send]; };
    const want = (why) => [[409, 'reading_off', 'later', '600'], [409, 'reading_off', 'later', '600'], { on: false, why, max: SEND_MAX, say: false }];
    fs.unlinkSync(file('tg', 'out', 'status.json'));
    is(await off(), want('чтение документов на сервере не настроено'), '7 no bridge was ever here: a page and «send» are refused, the app is told why');
    reader(null, { on: false, why: 'no_token' });
    is(await off(), want('чтение документов на сервере не настроено'), '7 ... Telegram off');
    reader({ on: false, why: 'no_key' });
    is(await off(), want('не задан ключ Claude'), '7 ... no Claude key');
    outFile('status.json', { on: true, why: null, at: NOW, chat: false });
    is(await off(), want('чтение документов на сервере не настроено'), '7 ... a bridge that knows no papers');
    reader({ why: 'key' });
    is(await off(), want('ключ Claude не подошёл на сервере'), '7 ... a key that Claude refuses: nobody knows for how long, the phone keeps the paper');
    is(lines() - l0, 1, '7 ... ten refusals within a minute are one line of the log');
    reader();
    NOW += 15 * MIN;
    const fresh = (await appPapers(a.k)).send.on;
    NOW += 1000;
    is([fresh, await off(), lines() - l0], [true, want('чтение временно не работает, документ прочитается сам'), 2], '7 ... a bridge silent for over 15 minutes; a refusal a minute later is logged again');
    is([upDir(), tmpFiles(), (await appPapers(a.k)).waiting], [[], [], []], '7 ... nothing of it is kept');
    reader({ why: 'money' });
    const p = await upPage(a.k, id, 1, jpg('money')), g = await appPapers(a.k);
    is([p.status, g.send.on, g.state.why], [201, true, 'на счёте Claude кончились деньги или упёрлись в лимит'], '7 a bridge that reads but waits (no money): the paper is taken and waits like a photo');
}

async function checkUpTake() {
    const a = await world(), id = upId(), one = jpg('one', 3000), two = jpg('two', 100), mode = (f) => (fs.statSync(f).mode & 0o777).toString(8);
    const p1 = await upPage(a.k, id, 1, one), p2 = await upPage(a.k, id, 2, two);
    is([p1.status, p1.json, p2.status], [201, { ok: true }, 201], '7 a page: 201');
    is([upDir(), fs.readFileSync(upFile(id + '-1.jpg')).equals(one), mode(upFile(id + '-1.jpg')), mode(file('tg', 'in', 'up')), tmpFiles()], [[id + '-1.jpg', id + '-2.jpg'], true, '600', '700', []], '7 ... in tg/in/up byte for byte, the server\'s own to read, no tmp left');
    is([(await rowsOf(a.k)), (await appPapers(a.k)).send], [[], { on: true, why: null, max: SEND_MAX, say: false }], '7 ... pages alone are no paper yet; the app is told that one would be taken, and how large');
    NOW += MIN;
    reader();
    const s = await upSend(a.k, { id, pages: 2, note: NOTE });
    is([s.status, s.json, readJ(upFile(id + '.json'))], [201, { ok: true, id }, { v: 1, id, at: NOW, note: NOTE, pages: [{ ext: 'jpg', size: one.length }, { ext: 'jpg', size: two.length }] }], '7 «send»: 201, the manifest');
    const g = await appPapers(a.k), site = (await RC.get(srv, '/ui/api/papers')).json;
    is(g.waiting, [{ id, state: 'waiting', text: null, sentText: '16.12.2026 18:31', pages: 2 }], '7 ... one row that waits');
    is([Object.keys(site).filter((x) => x === 'send' || x === 'waiting'), Object.keys(g).sort()], [[], Object.keys(site).concat(['choices', 'send', 'waiting']).sort()], '7 ... the site\'s own answer has neither field');
    // again
    const was = fs.readFileSync(upFile(id + '.json'), 'utf8');
    NOW += MIN;
    const s2 = await upSend(a.k, { id, pages: 2, note: 'another' }), s3 = await upSend(a.k, { id, pages: 99, note: 7 }), p3 = await upPage(a.k, id, 1, jpg('late', 50));
    is([s2.status, s2.json, s3.json, fs.readFileSync(upFile(id + '.json'), 'utf8') === was, upDir().length], [200, { ok: true, id, known: true }, { ok: true, id, known: true }, true, 3], '7 «send» again: known, whatever else it says; the manifest is the first one');
    is([p3.status, p3.json, fs.readFileSync(upFile(id + '-1.jpg')).equals(one), tmpFiles()], [200, { ok: true, known: true }, true, []], '7 a page of a paper that was sent: known, the page stays as it was');
    // before «send» a page may be sent again, as another type too
    const id2 = upId(), v2 = jpg('v2', 20);
    await upPage(a.k, id2, 1, jpg('v1', 10));
    const r2 = await upPage(a.k, id2, 1, v2);
    is([r2.status, fs.readFileSync(upFile(id2 + '-1.jpg')).equals(v2)], [201, true], '7 the same page again before «send» replaces it');
    const r3 = await upPage(a.k, id2, 1, PDF, 'application/pdf'), mine = upDir().filter((f) => f.indexOf(id2) === 0), s4 = await upSend(a.k, { id: id2, pages: 1 });
    is([r3.status, mine, s4.status, readJ(upFile(id2 + '.json')).pages], [201, [id2 + '-1.pdf'], 201, [{ ext: 'pdf', size: PDF.length }]], '7 ... a PDF in the place of a photo: one file of that page');
    is((await rowsOf(a.k)).map((x) => [x.id, x.pages]), [[id2, 1], [id, 2]], '7 ... the rows, the newest first');
}

async function checkUpRefuse() {
    const a = await world(), id = upId(), body = jpg('no', 500), bad = [400, 'bad_upload', 'never', null];
    const pages = [];
    for (const [x, i] of [['xyz', 1], [id.toUpperCase(), 1], [id + '0', 1], ['', 1], [id, 0], [id, 11], [id, '1x'], [id, '01'], [id, '']]) pages.push(no(await upPage(a.k, x, i, body)));
    is(Array.from(new Set(pages.map((x) => x.join()))), [bad.join()], '7 a page with an id that is none, or a number that is none: 400');
    is([no(await upPage(a.k, id, 2, PDF, 'application/pdf')), no(await upPage(a.k, id, 1, Buffer.alloc(0)))], [bad, bad], '7 ... a PDF as a second page, an empty body');
    is([no(await upPage(a.k, id, 1, body, null, { chunked: true })), no(await upPage(a.k, id, 1, body, 'text/plain')), no(await RC.send(srv, { method: 'POST', path: pagePath(id, 1), body, headers: { authorization: 'Bearer ' + a.k } })), no(await upPage(a.k, id, 1, body, 'image/heic'))],
        [[411, 'length_required', 'never', null], [415, 'bad_content_type', 'never', null], [415, 'bad_content_type', 'never', null], [415, 'bad_content_type', 'never', null]], '7 ... no length: 411; another type or none: 415');
    const fat = held(1, pagePath(id, 1), () => bearer(a.k, 'text/plain'), () => Buffer.alloc(2 * MiB, 120)), first = await Promise.race([fat.all[0].done, wait(200).then(() => 'waits')]);
    is([first, await fat.go()], ['waits', [415]], '7 ... a refusal of 2 MiB comes when the body is through, so the phone reads it (a connection closed under its hands it would not)');
    const h = { authorization: 'Bearer ' + a.k, 'content-type': 'image/jpeg' }, over = await unsent(pagePath(id, 1), h, 4 * MiB + 1), overPdf = await unsent(pagePath(id, 1), Object.assign({}, h, { 'content-type': 'application/pdf' }), 15 * MiB + 1);
    is([over.status, over.json && over.json.error, over.close, overPdf.status, overPdf.close, upDir(), tmpFiles()], [413, 'too_large', true, 413, true, [], []], '7 a photo of 4 MiB + 1, a PDF of 15 MiB + 1: 413 and closed, not read, not kept');
    const heic = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypheic made up')]);
    is([no(await upPage(a.k, id, 1, heic)), no(await upPage(a.k, id, 1, Buffer.from('junk %PDF-1.4 made up'), 'application/pdf')), no(await upPage(a.k, id, 1, body, 'application/pdf')), no(await upPage(a.k, id, 1, PDF)), upDir(), tmpFiles()],
        [[422, 'bad_page', 'never', null], [422, 'bad_page', 'never', null], [422, 'bad_page', 'never', null], [422, 'bad_page', 'never', null], [], []], '7 bytes that do not begin as their type (HEIC as a photo, %PDF- at byte 5, each as the other): 422, nothing written');
    const top = await upPage(a.k, id, 1, jpg('top', 4 * MiB - jpg('top').length));
    is([top.status, fs.existsSync(upFile(id + '-1.jpg')) && fs.statSync(upFile(id + '-1.jpg')).size], [201, 4 * MiB], '7 a photo of 4 MiB exactly is taken');
    // «send»
    const sends = [];
    for (const b of ['{', 'null', '[]', '7', {}, { id: 7, pages: 1 }, { id: 'xyz', pages: 1 }, { id, pages: 0 }, { id, pages: 11 }, { id, pages: '1' }, { id, pages: 1.5 }, { id }, { id, pages: 1, note: 7 }, { id, pages: 1, note: ['x'] }]) sends.push(no(await upSend(a.k, b)));
    is(Array.from(new Set(sends.map((x) => x.join()))), [bad.join()], '7 «send» that is no such JSON, no id, 0 or 11 pages, a note that is no text: 400');
    is([no(await upSend(a.k, { id, pages: 1 }, 'text/plain')), no(await upSend(a.k, JSON.stringify({ id, pages: 1, note: 'x'.repeat(5000) }))), upDir()], [[415, 'bad_content_type', 'never', null], [413, 'too_large', 'never', null], [id + '-1.jpg']], '7 ... another type: 415; 5 KiB: 413; no manifest of any of them');
    const id2 = upId();
    await upPage(a.k, id2, 2, jpg('second'));
    const miss = await upSend(a.k, { id: id2, pages: 3 });
    is([miss.status, miss.json], [409, { ok: false, error: 'no_pages', retry: 'never', missing: [1, 3] }], '7 ... pages that never came: 409 and which');
    await upPage(a.k, id2, 1, PDF, 'application/pdf');
    is([no(await upSend(a.k, { id: id2, pages: 2 })), upDir().filter((f) => /json$/.test(f))], [bad, []], '7 ... a PDF among two pages: 400');
    const s = await upSend(a.k, { id, pages: 1, note: 'a'.repeat(300) + '\n' + 'b'.repeat(300) + ' https://example.test/x' }), kept = readJ(upFile(id + '.json')).note;
    is([s.status, Array.from(kept).length, /[\n]|example/.test(kept), kept.slice(-1), kept.slice(298, 303)], [201, 500, false, '…', 'aa bb'], '7 a note of 600 characters in two lines: one line, cut to 500');
}

async function checkUpSlots() {
    const a = await world(), b = key(), c = key(), ha = (k) => () => bearer(k, 'image/jpeg');
    await pair(await code(), b);
    await pair(await code(), c);
    const idA = upId(), idB = upId(), idC = upId(), one = held(1, pagePath(idA, 1), ha(a.k), () => jpg('held', 2000));
    const there = await until(() => tmpFiles().length === 1);
    const second = await upPage(a.k, upId(), 1, jpg('second'));
    is([there, no(second)], [true, [429, 'busy', 'backoff', '5']], '7 a phone has one page in flight: a second one waits its turn');
    const two = held(1, pagePath(idB, 1), ha(b.k), () => jpg('held', 2000));
    await until(() => tmpFiles().length === 2);
    const third = await upPage(c.k, idC, 1, jpg('third'));
    is([no(third), await one.go(), await two.go(), (await upPage(c.k, idC, 1, jpg('third'))).status, tmpFiles()], [[429, 'busy', 'backoff', '5'], [201], [201], 201, []], '7 ... two in all: a third phone waits; they end, and it is taken');
    // cut off on the way
    const idD = upId(), cut = held(1, pagePath(idD, 1), ha(a.k), () => jpg('cut', 2000));
    const begun = await until(() => tmpFiles().length === 1);
    cut.all[0].req.destroy();
    const gone = await until(() => tmpFiles().length === 0);
    is([begun, gone, upDir().filter((f) => f.indexOf(idD) === 0), (await upPage(a.k, idD, 1, jpg('cut'))).status], [true, true, [], 201], '7 a page cut off on the way: nothing kept, the phone\'s slot is free again');
}

/** A page's headers, and the phone is gone at once. */
function goneAfterHeaders(k, id) {
    return new Promise((yes) => {
        const s = net.connect(srv.port, '127.0.0.1', () => s.write('POST ' + pagePath(id, 1) + ' HTTP/1.1\r\nHost: x\r\nAuthorization: Bearer ' + k + '\r\nContent-Type: image/jpeg\r\nContent-Length: 1000\r\n\r\n', () => { s.destroy(); yes(); }));
        s.on('error', () => yes());
    });
}
/** A page that is refused after the server looked at its files, from a phone that is gone by then: nobody waits for its body, the slot comes back. */
async function checkUpGone() {
    const a = await world(), b = key(), c = key();
    await pair(await code(), b);
    await pair(await code(), c);
    // the folder is full (a key may fill it): a page is refused after the folder was listed, its body not read yet
    for (let i = 0; i < 400; i++) fs.writeFileSync(upFile(upId() + '-1.jpg'), Buffer.from([0xff, 0xd8, 0xff]));
    const full = [429, 'too_many_waiting', 'backoff', '3600'];
    await goneAfterHeaders(a.k, upId());
    await goneAfterHeaders(b.k, upId());
    // both slots back within 5 s: a busy machine needs a quarter of a second for it, and two taken ones never come back
    for (let i = 0; i < 100; i++) { await wait(50); if (no(await upPage(a.k, upId(), 1, jpg('look')))[1] !== 'busy' && no(await upPage(b.k, upId(), 1, jpg('look')))[1] !== 'busy') break; }
    is([no(await upPage(a.k, upId(), 1, jpg('after'))), no(await upPage(b.k, upId(), 1, jpg('after'))), no(await upPage(c.k, upId(), 1, jpg('after')))], [full, full, full],
        '7 a refused page whose phone went right behind its headers: the slot is free again, for that phone and for the others');
}

/** A page whose body stops coming: after a time of silence its socket goes, and the slot with it. A slow body that keeps coming is not cut. */
async function checkUpIdle() {
    const a = await world(null, { upIdleMs: 300 }), ha = () => bearer(a.k, 'image/jpeg'), rs = start.hook.rs;
    const idS = upId(), stuck = held(1, pagePath(idS, 1), ha, () => jpg('stuck', 2000));
    const begun = await until(() => tmpFiles().length === 1), t0 = Date.now();
    const busy = no(await upPage(a.k, upId(), 1, jpg('second'))).slice(0, 2);
    const freed = await until(() => tmpFiles().length === 0), took = Date.now() - t0;
    const ended = await Promise.race([stuck.all[0].done, wait(300).then(() => 'still open')]);
    stuck.all[0].req.destroy();
    is([begun, busy, freed, took >= 200 && took < 3000, ended, (await upPage(a.k, idS, 1, jpg('after'))).status, upDir().filter((f) => f.indexOf(idS) === 0)], [true, [429, 'busy'], true, true, 0, 201, [idS + '-1.jpg']],
        '7 a page whose body stops coming: after a time of silence its socket goes, nothing of it is kept, the slot is free again', took);
    const idP = upId(), body = jpg('slow', 3000), slow = await new Promise((yes) => {
        const r = http.request({ host: '127.0.0.1', port: srv.port, method: 'POST', path: pagePath(idP, 1), headers: Object.assign({ 'content-length': body.length }, ha()) }, (res) => { res.resume(); res.on('end', () => yes(res.statusCode)); });
        let i = 0;
        const step = () => { r.write(body.subarray(i, i + 600)); i += 600; if (i < body.length) setTimeout(step, 150); else r.end(); };
        r.on('error', () => yes(0));
        step();
    });
    is([slow, (fs.statSync(upFile(idP + '-1.jpg')) || {}).size], [201, body.length], '7 ... one that comes in pieces, each sooner than that, for longer than that: taken whole');
    // past the time that a whole page has: the app's own words, nothing kept, and Node's two minutes are longer only meanwhile
    ok(/^const UP_WHOLE_MS = 900000;/m.test(fs.readFileSync(path.join(ROOT, 'server/lib/app_web.js'), 'utf8')), '7 a page that keeps coming has 15 minutes, more than the 13 of the phone');
    const b = await world(null, { upIdleMs: 300, upWholeMs: 400 }), hb = () => bearer(b.k, 'image/jpeg'), idL = upId(), seen = new Set(), long = await new Promise((yes) => {
        const r = http.request({ host: '127.0.0.1', port: srv.port, method: 'POST', path: pagePath(idL, 1), headers: Object.assign({ 'content-length': 6000 }, hb()) }, (res) => { const l = []; res.on('data', (d) => l.push(d)); res.on('end', () => { clearInterval(t); yes([res.statusCode, Object.assign({}, JSON.parse(Buffer.concat(l))).error]); }); });
        const t = setInterval(() => { r.write(jpg('long', 10)); seen.add(srv.server.requestTimeout); }, 100);
        r.on('error', () => { clearInterval(t); yes([0, null]); });
    });
    await until(() => srv.server.requestTimeout === 120000);
    is([long, upDir(), tmpFiles(), Array.from(seen).some((x) => x > 120000), srv.server.requestTimeout, (await upPage(b.k, idL, 1, jpg('after'))).status], [[429, 'busy'], [], [], true, 120000, 201], '7 ... one that takes longer than a page may (15 minutes): «busy» in the app\'s words, nothing kept, the slot free');
    await world(null, { upIdleMs: 300 }).then((x) => { a.k = x.k; });
    // the body is whole and the server is the slow one (the reports' queue is busy): that clock is the body's alone, the answer still comes
    const rs2 = start.hook.rs, place = rs2.upPlace;
    rs2.upPlace = async function () { await wait(800); return place.apply(rs2, arguments); };
    const late = await upPage(a.k, upId(), 1, jpg('late')).catch(() => ({ status: 0 }));
    rs2.upPlace = place;
    is(late.status, 201, '7 ... and a page that is all here is not cut while the server takes its time with it');
}

/** «send» in flight: one a phone, two in all. Each takes a turn in the reports' one queue, so they are bounded like the pages. */
async function checkUpSends() {
    const a = await world(), b = key(), c = key(), rs = start.hook.rs, was = rs.upList, busy = [429, 'busy', 'backoff', '5'], none = [409, 'no_pages', 'never', null];
    await pair(await code(), b);
    await pair(await code(), c);
    const send = (k, id) => upSend(k, { id: id || upId(), pages: 1 }).then(no), soon = (p) => Promise.race([p, wait(500).then(() => 'waits')]);
    const first = await send(a.k), had = await paper(c.k);              // (the lists are read at the first use: not what is held below)
    // a «send» stands in its turn of the reports' queue (the folder's listing does not come back)
    let let1 = null, at = 0;
    const gate = new Promise((yes) => { let1 = yes; });
    rs.upList = async function () { at++; await gate; return was.apply(rs, arguments); };
    const s1 = send(a.k);
    const there = await until(() => at === 1);
    const s2 = await soon(send(a.k)), s3 = send(b.k);
    await wait(50);
    const s4 = await soon(send(c.k)), s5 = await soon(upSend(c.k, { id: had, pages: 1 }).then((r) => [r.status, r.json && r.json.known]));
    rs.upList = was;
    let1();
    is([first, there, s2, s4, await s1, await s3, await send(a.k)], [none, true, busy, busy, none, none, none], '7 «send» in flight: one a phone, two in all, the others are told to come again; they end, and the next is taken');
    is(s5, [200, true], '7 ... a «send» of a paper the server has is answered «known» all the same: that one never waits and is never refused');
}

/** The list of known ids is cut by age: never the id whose hand-over is being removed (it is older than those sent after it). */
async function checkUpKnownCut() {
    const a = await world(null, { upKnownMax: 3 }), first = await paper(a.k), later = [];
    for (let i = 0; i < 4; i++) { NOW += MIN; reader(); later.push(await paper(a.k)); }
    const read = (id) => bjob(id, { state: 'read', tries: 1, bills: 1, done: NOW, result: [] }, true);
    later.slice(0, 3).forEach(read);
    await bridge();
    read(later[3]);
    await bridge();
    is([ups().slice().sort(), upDir().filter((f) => /json$/.test(f))], [later.slice(1).sort(), [first + '.json']], '7 the list of known ids holds its newest (3 here): the oldest leaves it');
    // the first paper was sent before all of them and is read last: its id is older than everything in the list
    read(first);
    await bridge();
    const kept = ups();
    is([kept.indexOf(first) >= 0, kept.length, upDir()], [true, 3, []], '7 ... but never the id whose hand-over is being removed: it is in the list before its files go');
    JOBS = [];
    await bridge();
    const again = await upSend(a.k, { id: first, pages: 1 });
    is([again.status, again.json && again.json.known], [200, true], '7 ... so a «send» that comes again is still known, and no second paper');
}

async function checkUpDay() {
    const over = { upWaitMax: 1000 }, a = await world(null, over), ids = [];
    for (let i = 0; i < 30; i++) { NOW += MIN; reader(); ids.push(await paper(a.k)); }
    // the bridge is done with the first ten: those are in uploads.json now, the others still manifests
    ids.slice(0, 10).forEach((id) => bjob(id, { state: 'failed', why: 'nothing', done: NOW, pages: [] }));
    await bridge();
    NOW += MIN;
    reader();
    const id = upId(), p = await upPage(a.k, id, 1, jpg('31')), r = await upSend(a.k, { id, pages: 1 }), g = await appPapers(a.k);
    is([ups().length, upDir().filter((f) => /json$/.test(f)).length, p.status, no(r)], [10, 20, 201, [429, 'day_limit', 'backoff', String(24 * 3600 - 30 * 60)]], '7 the 31st «send» within 24 hours: refused until the oldest of the 30 is a day old');
    is(g.send, { on: false, why: 'на сегодня достаточно: сервер берёт 30 документов в сутки', max: SEND_MAX, say: false }, '7 ... the app is told before it sends');
    await srv.close();
    await start(null, over);
    is(no(await upSend(a.k, { id, pages: 1 })), [429, 'day_limit', 'backoff', String(24 * 3600 - 30 * 60)], '7 ... a restart forgets none of them');
    NOW = T0 + MIN + DAY - 1000;
    reader();
    const almost = no(await upSend(a.k, { id, pages: 1 }));
    NOW += 1000;
    reader();
    is([almost, (await upSend(a.k, { id, pages: 1 })).status], [[429, 'day_limit', 'backoff', '1'], 201], '7 ... and 24 hours after the first one the next is taken');
}

async function checkUpBounds() {
    let a = await world();
    const ids = [];
    for (let i = 0; i < 20; i++) ids.push(await paper(a.k));
    // five the bridge has copied and not read yet (and the manifests of two are gone, as a server before 0.50 left them): they wait all the same
    ids.slice(0, 5).forEach((id) => bjob(id, null, true));
    ids.slice(0, 2).forEach((id) => [id + '.json', id + '-1.jpg'].forEach((x) => fs.unlinkSync(upFile(x))));
    await start.hook.sweep();
    await bridge();
    const id = upId(), p = await upPage(a.k, id, 1, jpg('21')), r = await upSend(a.k, { id, pages: 1 });
    is([upDir().filter((f) => /json$/.test(f)).length, ups().length, p.status, no(r), (await appPapers(a.k)).send.why], [18, 0, 201, [429, 'too_many_waiting', 'backoff', '3600'], 'на сервере уже много документов ждут чтения'], '7 twenty papers not read yet (manifests and the bridge\'s new jobs): the 21st is refused');
    Object.assign(JOBS[0], { state: 'failed', why: 'nothing', done: NOW });
    await bridge();
    is((await upSend(a.k, { id, pages: 1 })).status, 201, '7 ... one of them is done: room for one more');
    // the folder's room
    a = await world(null, { upRoomBytes: 5000, upRoomFiles: 3 });
    const x = upId(), y = upId();
    is([(await upPage(a.k, x, 1, jpg('', 2900))).status, no(await upPage(a.k, x, 2, jpg('', 2900))), (await upPage(a.k, x, 1, jpg('', 4000))).status, upDir(), tmpFiles()], [201, [429, 'too_many_waiting', 'backoff', '3600'], 201, [x + '-1.jpg'], []], '7 tg/in/up has its room in bytes: a page past it is refused, one that replaces its former self is not');
    is([(await upPage(a.k, y, 1, jpg())).status, (await upPage(a.k, y, 2, jpg())).status, no(await upPage(a.k, y, 3, jpg())), upDir().length], [201, 201, [429, 'too_many_waiting', 'backoff', '3600'], 3], '7 ... and in files');
    // the disk
    a = await world({ RECV_MIN_FREE: String(Number.MAX_SAFE_INTEGER) });
    const z = upId(), full = await upPage(a.k, z, 1, jpg('full'));
    is([no(full), upDir(), tmpFiles(), (await appPapers(a.k)).send], [[507, 'storage_full', 'later', '3600'], [], [], { on: false, why: 'на сервере мало места', max: SEND_MAX, say: false }], '7 a disk with less free than RECV_MIN_FREE + 512 MiB: 507');
}

const MONTH = 'лимит на чтение в этом месяце исчерпан, прочитаю с 1-го числа';

async function checkUpMonth() {
    const a = await world();
    reader({ month_usd: 9.99 });
    const id = upId(), mine = upId(), p0 = await upPage(a.k, id, 1, jpg('under')), s0 = await upSend(a.k, { id, pages: 1 });
    is([p0.status, s0.status, (await appPapers(a.k)).send.on, upDir().length], [201, 201, true, 2], '7 the month under its limit, to the last cent: taken');
    reader({ month_usd: 10 });
    const p = await upPage(a.k, mine, 1, jpg('month')), s = await upSend(a.k, { id: mine, pages: 1 });
    is([no(p), no(s), (await appPapers(a.k)).send, upDir().length], [[409, 'month_limit', 'later', '3600'], [409, 'month_limit', 'later', '3600'],
        { on: false, why: MONTH, max: SEND_MAX, say: false }, 2], '7 the month\'s limit used up: nothing new is taken, and the words name no setting and no Telegram');
    bjob(id);
    await bridge();
    is((await rowsOf(a.k)).map((x) => [x.id, x.state, x.text]), [[id, 'waiting', MONTH]], '7 ... the one taken before waits for the next month, and says so');
    is([(await upSend(a.k, { id, pages: 1 })).status, (await upPage(a.k, id, 1, jpg('again'))).status], [200, 200], '7 ... and a known one is never refused');
    reader({ month_usd: 10, why: 'limit' });
    is([(await appPapers(a.k)).send.why, (await appPapers(a.k)).state.why, /лимит на этот месяц исчерпан/.test((await RC.get(srv, '/ui/api/papers')).json.state.why)], [MONTH, MONTH, true], '7 ... also in `state`, and on the site');
}

async function checkUpBridge() {
    const a = await world(), id = await paper(a.k, 2, NOTE), files = [id + '-1.jpg', id + '-2.jpg', id + '.json'];
    // the bridge has a job and not yet the pages: ours stay
    const j = bjob(id, { note: NOTE }, false, 2);
    await bridge();
    is([upDir(), ups(), await rowsOf(a.k)], [files, [], [{ id, state: 'waiting', text: null, sentText: WHEN, pages: 2 }]], '7 the bridge\'s job without its own pages yet: the hand-over stays');
    // a job of another id takes nothing along
    const other = bjob('f'.repeat(32), { state: 'failed', why: 'file', done: NOW, pages: [] });
    await bridge();
    is([upDir(), ups()], [files, []], '7 a job of an upload that is not here removes nothing');
    JOBS = JOBS.filter((x) => x !== other);
    j.pages.forEach((p, i) => { p.name = j.n + '-' + (i + 1) + '.jpg'; });
    Object.assign(j, { why: 'busy', tries: 1, bills: 1 });
    await bridge();
    is([upDir(), ups(), await rowsOf(a.k)], [files, [], [{ id, state: 'waiting', text: 'Claude сейчас не отвечает', sentText: WHEN, pages: 2 }]], '7 its pages are named, nobody has read them: ours stay, the row waits with the bridge\'s reason');
    j.why = 'surprise';
    await bridge();
    is((await rowsOf(a.k))[0].text, null, '7 ... a reason without words: none');
    // it could not be read
    Object.assign(j, { state: 'failed', why: 'nothing', done: NOW });
    await bridge();
    is(await rowsOf(a.k), [{ id, state: 'failed', text: 'не вижу здесь чека или документа', sentText: WHEN, pages: 2 }], '7 a failed job: a row that says why');
    is([upDir(), ups(), aside()], [[], [id], [j.n + '-1.jpg', j.n + '-2.jpg', j.n + '.json']], '7 ... the hand-over goes, its pages lie in papers/unread: the phone has forgotten them');
    ok(fs.readFileSync(file('papers', 'unread', j.n + '-2.jpg')).equals(jpg('p2')) && LOGS.some((l) => /"ev":"report_papers"/.test(l) && /"kind":"upload"/.test(l) && /"result":"handed"/.test(l)), '7 ... byte for byte, and the log says that it went');
    j.why = 'constructor';
    await bridge();
    is((await rowsOf(a.k))[0].text, 'так и не вышло, отправьте ещё раз', '7 ... a code without words: the common ones');
    j.why = 'nothing';
    NOW += 7 * DAY;
    await bridge();
    const still = (await rowsOf(a.k)).length;
    NOW += 1000;
    is([still, await rowsOf(a.k)], [1, []], '7 ... shown for 7 days');
    // what could not be read is seen and deleted on the site, for as long as it takes
    const href = '/ui/papers/' + j.n + '-1.jpg', site = (await RC.get(srv, '/ui/api/papers')).json.unread, page = await RC.get(srv, href), old = (await RC.get(srv, '/papers')).text;
    is(site, [{ id: j.n + '-1', sentText: WHEN, why: 'не вижу здесь чека или документа', note: NOTE, pages: [{ href, pdf: false }, { href: '/ui/papers/' + j.n + '-2.jpg', pdf: false }] }], '7 the site shows what could not be read');
    ok(page.status === 200 && page.headers['content-type'] === 'image/jpeg' && old.indexOf('Не прочитано') > 0 && old.indexOf('name="id" value="' + j.n + '-1"') > 0 && !('unread' in (await appPapers(a.k))), '7 ... its photo opens, the old page has it too, the app\'s answer is as it was');
    // the bridge forgot the job: the list still knows the id
    JOBS = [];
    await bridge();
    reader();
    const again = await upSend(a.k, { id, pages: 2 });
    is([again.status, again.json, (await upPage(a.k, id, 1, jpg('again'))).json, upDir()], [200, { ok: true, id, known: true }, { ok: true, known: true }, []], '7 the bridge has forgotten the job, the manifest is gone: «send» again is still known');
    // read: the row waits until the paper is filed, and then the paper is in the same answer
    const id2 = await paper(a.k), r = bjob(id2, { state: 'read', tries: 1, bills: 1, done: NOW, model: 'claude-opus-5-6', usd: 0.03 }, true);
    r.result = PaperLib.clean({ papers: [{ kind: 'other', title: 'Справка', pages: [1], date: '2026-12-01', total: 100, currency: 'RSD' }] }, NOW).papers;
    fs.mkdirSync(file('tg', 'out', 'papers'), { recursive: true });
    fs.writeFileSync(file('tg', 'out', 'papers', r.n + '-1.jpg'), jpg('read'));
    bridgeFile();
    const before = await appPapers(a.k);
    await start.hook.priceLook();
    const after = await appPapers(a.k), said = fs.readdirSync(file('tg', 'queue')).filter((f) => /^paper-/.test(f));
    is([before.papers.length, before.waiting.map((x) => [x.id, x.state, x.text]), after.papers.map((x) => x.id), after.waiting, upDir()], [0, [[id2, 'waiting', null]], [r.n + '-1'], [], []], '7 a job that is read: a row until it is filed, then the paper and no row, in one answer');
    is([said, after.papers[0].up], [[], id2], '7 ... nothing is said of it in Telegram, and the paper names its upload');
    const del = await RC.formPost(srv, '/papers/delete', { id: r.n + '-1' }), gone = await appPapers(a.k);
    is([del.headers.location, gone.papers, gone.waiting], ['/papers?m=deleted', [], []], '7 ... he deletes that paper on the site: its job is done with, no row comes back');
    const site2 = await RC.formPost(srv, '/papers/delete', { id: j.n + '-1' });
    is([site2.headers.location, aside(), (await RC.get(srv, href)).status, 'unread' in (await RC.get(srv, '/ui/api/papers')).json], ['/papers?m=deleted', [], 404, false], '7 ... and the one that could not be read: its photos are gone');
    // the app: by the phone's own id, and no «ok» for what is not there
    const id3 = await paper(a.k), bad = bjob(id3, { state: 'failed', why: 'tries', done: NOW }, true);
    fs.writeFileSync(file('tg', 'out', 'papers', bad.n + '-1.jpg'), jpg('p1'));
    await bridge();
    const there = aside(), d1 = await pp(a.k, 'paper/delete', { id: id3 }), told = readJ(file('tg', 'in', 'papers.json')).gone.indexOf(bad.n) >= 0;
    is([there, d1.status, d1.json, told, aside(), await rowsOf(a.k)], [[bad.n + '-1.jpg', bad.n + '.json'], 200, { ok: true, health: null }, true, [], []], '7 the app deletes a failed one by its upload\'s id: photo and row go, the bridge is told');
    // one that the bridge has not taken yet
    const id4 = await paper(a.k), d2 = await pp(a.k, 'paper/delete', { id: id4 });
    is([d2.status, upDir(), await rowsOf(a.k), (await upSend(a.k, { id: id4, pages: 1 })).json.known], [200, [], [], true], '7 ... and one that still waits');
    // its pages cannot be put aside now: ours stay where they are
    const id5 = await paper(a.k), j5 = bjob(id5, { state: 'failed', why: 'tries', done: NOW }, true), dirU = file('papers', 'unread');
    fs.chmodSync(dirU, 0o500);
    await bridge();
    const kept5 = upDir();
    fs.chmodSync(dirU, 0o700);
    await bridge();
    is([kept5, upDir(), aside()], [[id5 + '-1.jpg', id5 + '.json'], [], [j5.n + '-1.jpg', j5.n + '.json']], '7 papers/unread takes nothing: the hand-over stays until it does');
    // two papers on one photo: the app is told that the photo stays
    const two = await filed(a.k, [{ title: 'Парковка', total: 5 }, { title: 'Мойка', total: 6 }]), n2 = two.split('-')[0];
    is([(await pp(a.k, 'paper/delete', { id: n2 + '-1' })).json, (await pp(a.k, 'paper/delete', { id: n2 + '-2' })).json], [{ ok: true, health: null, left: 1 }, { ok: true, health: null }], '7 one paper of two on a photo deleted: `left`, the photo stays; the last one: it goes');
}
const aside = () => { try { return fs.readdirSync(file('papers', 'unread')).sort(); } catch (e) { return []; } };

async function checkUpOld() {
    const a = await world(), orphan = upId(), young = upId(), mtime = (name, t) => fs.utimesSync(upFile(name), t / 1000, t / 1000), sent = NOW;
    await upPage(a.k, orphan, 1, jpg('orphan'));
    await upPage(a.k, young, 1, jpg('young'));
    mtime(orphan + '-1.jpg', NOW - 24 * HOUR - MIN);
    mtime(young + '-1.jpg', NOW - 23 * HOUR);
    const never = await paper(a.k), mine = [never + '-1.jpg', never + '.json'];
    mtime(never + '-1.jpg', NOW - 30 * DAY);
    await start.hook.sweep();
    is(upDir(), mine.concat([young + '-1.jpg', orphan + '-1.jpg']).sort(), '7 a sweep: a page that no «send» followed stays while there is room, however old');
    const more = Array.from({ length: 210 }, () => upId());
    more.forEach((id, i) => { fs.writeFileSync(upFile(id + '-1.jpg'), 'x'); mtime(id + '-1.jpg', NOW - 25 * HOUR - (i + 1) * MIN); });
    await start.hook.sweep();
    const rest = upDir().filter((f) => mine.concat([young + '-1.jpg']).indexOf(f) < 0);
    is([upDir().length, mine.concat([young + '-1.jpg']).every((f) => upDir().indexOf(f) >= 0), rest.indexOf(more[209] + '-1.jpg'), rest.indexOf(orphan + '-1.jpg') >= 0], [200 + 1, true, -1, true], '7 ... with half of the room taken the oldest of a day go, down to that half; a younger one and a sent paper\'s stay');
    more.concat(orphan, young).forEach((id) => fs.rmSync(upFile(id + '-1.jpg'), { force: true }));
    NOW = sent + 15 * DAY;
    reader();
    await start.hook.sweep();
    is([upDir(), ups(), (await rowsOf(a.k)).map((x) => x.id)], [mine, [], [never]], '7 a paper the bridge never took: it stays, there is no other copy of it');
    fs.writeFileSync(file('tg', 'out', 'papers.json'), '{"v":1,"papers":[');
    const no1 = (await pp(a.k, 'paper/delete', { id: '123-1' })).status;
    await start.hook.sweep();
    is([no1, upDir(), ups()], [500, mine, []], '7 ... also while the bridge\'s list cannot be read; and then nobody says «deleted» of what may be in it');
    fs.unlinkSync(file('tg', 'out', 'papers.json'));
    // something said is as good as a paper: there is no other copy of it either
    const spoken = upId();
    fs.writeFileSync(upFile(spoken + '.json'), JSON.stringify({ v: 1, id: spoken, at: NOW - 15 * DAY, note: null, pages: [], say: { text: 'x', at: NOW - 15 * DAY, tz: ZONE } }));
    await start.hook.sweep();
    await start.hook.sweep();
    const saidThere = upDir().indexOf(spoken + '.json') >= 0;
    fs.rmSync(upFile(spoken + '.json'));
    await start.hook.sweep();
    await pp(a.k, 'paper/delete', { id: never });
    ok(saidThere, '7 something said that the bridge never took stays, as a paper does', upDir());
    const again = await upSend(a.k, { id: never, pages: 1 });
    is([upDir(), ups(), again.status, again.json.known, await rowsOf(a.k)], [[], [never], 200, true, []], '7 he deletes it: it goes, and its id is still known');
    ok(LOGS.some((l) => /"ev":"report_papers"/.test(l) && /"kind":"upload"/.test(l) && /"result":"old"/.test(l)), '7 ... and the log says so');
    NOW = sent + 60 * DAY;
    await start.hook.sweep();
    const kept = ups().filter((x) => x === never);
    NOW += 1000;
    reader();
    await start.hook.sweep();
    is([kept, ups(), no(await upSend(a.k, { id: never, pages: 1 }))], [[never], [], [409, 'no_pages', 'never', null]], '7 an id is known for 60 days');
}

async function checkUpCrash() {
    const a = await world(), h = bearer(a.k, 'image/jpeg');
    /** The receiver stands still for ever in the store's `name` (its nth call), before it (instead) or right after; run() makes it get there; then another one starts on the folder. */
    const die = async (name, nth, instead, run, there) => {
        const rs = start.hook.rs, was = rs[name];
        let i = 0;
        rs[name] = async function () { if (++i !== nth) return was.apply(rs, arguments); if (!instead) await was.apply(rs, arguments); return new Promise(() => {}); };
        const rq = run();
        const got = await until(there);
        await wait(30);
        await start();                                                  // (the dead one is not closed: that would wait for ever, too)
        if (rq) rq.destroy();
        return got;
    };
    // K0: in the middle of a body
    const id0 = upId(), mid = held(1, pagePath(id0, 1), () => h, () => jpg('k0', 2000)), in0 = await until(() => tmpFiles().length === 1);
    await start();
    is([in0, tmpFiles(), upDir()], [true, [], []], '7 a crash in the middle of a page: the next start clears the tmp');
    mid.all[0].req.destroy();
    // K1: the page is in place, the answer never left
    const id = upId(), body = jpg('k1', 500);
    const k1 = await die('upPlace', 1, false, () => hang(pagePath(id, 1), h, body), () => upDir().length === 1);
    is([k1, (await upPage(a.k, id, 1, body)).status, upDir(), tmpFiles()], [true, 201, [id + '-1.jpg'], []], '7 ... after the page was placed, before the answer: sent again, it replaces itself');
    // K2: the manifest is on the disk, the answer never left
    const sendBody = Buffer.from(JSON.stringify({ id, pages: 1 }));
    const k2 = await die('upSend', 1, false, () => hang('/api/app/v1/upload/send', bearer(a.k, 'application/json'), sendBody), () => upDir().length === 2);
    const s = await upSend(a.k, { id, pages: 1 });
    is([k2, s.status, s.json.known, upDir(), (await rowsOf(a.k)).map((x) => x.id)], [true, 200, true, [id + '-1.jpg', id + '.json'], [id]], '7 ... after the manifest, before the answer: «send» again is known, one manifest, one row');
    // K3: the id is in uploads.json, nothing removed yet
    bjob(id, { state: 'failed', why: 'nothing', done: NOW }, true);
    const k3 = await die('upDrop', 1, true, () => { bridgeFile(); start.hook.priceLook(); return null; }, () => ups().indexOf(id) >= 0);
    const mid3 = [ups(), upDir()];
    await start.hook.priceLook();
    is([k3, mid3, upDir(), (await upSend(a.k, { id, pages: 1 })).status], [true, [[id], [id + '-1.jpg', id + '.json']], [], 200], '7 ... between uploads.json and the removal: the id is in the list first, the next look removes the files');
    // K4: the manifest is gone, the pages are not
    const id4 = await paper(a.k, 2);
    bjob(id4, { state: 'failed', why: 'nothing', done: NOW }, true, 2);
    const k4 = await die('upRemove', 2, true, () => { bridgeFile(); start.hook.priceLook(); return null; }, () => upDir().indexOf(id4 + '.json') < 0);
    const mid4 = [ups(), upDir()];
    await start.hook.priceLook();
    await start.hook.sweep();
    const s4 = await upSend(a.k, { id: id4, pages: 2 });
    is([k4, mid4, upDir(), s4.status, s4.json.known], [true, [[id, id4], [id4 + '-1.jpg', id4 + '-2.jpg']], [], 200, true], '7 ... between the manifest and its pages: the next sweep removes the pages, the paper is known');
    // K5: the paper is filed, its job does not count as done yet
    const id5 = await paper(a.k), r5 = bjob(id5, { state: 'read', tries: 1, bills: 1, done: NOW, model: 'claude-opus-5-6', usd: 0.03 }, true), index = () => readJ(file('papers', 'index.json')) || { papers: [] };
    r5.result = PaperLib.clean({ papers: [{ kind: 'other', title: 'Справка', pages: [1], date: '2026-12-01', total: 100, currency: 'RSD' }] }, NOW).papers;
    fs.mkdirSync(file('tg', 'out', 'papers'), { recursive: true });
    fs.writeFileSync(file('tg', 'out', 'papers', r5.n + '-1.jpg'), jpg('read'));
    const k5 = await die('savePapers', 2, true, () => { bridgeFile(); start.hook.priceLook(); return null; }, () => index().papers.length === 1);
    const g5 = await appPapers(a.k);
    is([k5, index().seen < r5.n, g5.papers.map((x) => x.id), g5.waiting.filter((x) => x.id === id5), upDir()], [true, true, [r5.n + '-1'], [], [id5 + '-1.jpg', id5 + '.json']], '7 ... after the paper was filed, before its job counts as done: the paper is in the answer, and no row of it beside; our copy still stands');
    await start.hook.priceLook();
    is([upDir(), index().papers.length, (await appPapers(a.k)).waiting.filter((x) => x.id === id5)], [[], 1, []], '7 ... the next look files nothing twice, and then it goes');
}

async function checkUpDisk() {
    let a = await world();
    const up = file('tg', 'in', 'up'), id = upId(), body = jpg('disk', 300), bad = [500, 'internal', 'backoff', '30'];
    // a folder that takes nothing
    fs.chmodSync(up, 0o500);
    const p = await upPage(a.k, id, 1, body);
    fs.chmodSync(up, 0o700);
    is([no(p), upDir(), tmpFiles(), (await upPage(a.k, id, 1, body)).status], [bad, [], [], 201], '7 tg/in/up takes nothing: 500, no part of the page anywhere; taken when it does');
    fs.chmodSync(up, 0o500);
    const s = await upSend(a.k, { id, pages: 1 });
    fs.chmodSync(up, 0o700);
    is([no(s), upDir(), tmpFiles(), await rowsOf(a.k), (await upSend(a.k, { id, pages: 1 })).status], [bad, [id + '-1.jpg'], [], [], 201], '7 ... «send» likewise: no manifest, no row');
    fs.chmodSync(file('reports', 'tmp'), 0o500);
    const big = held(1, pagePath(upId(), 1), () => bearer(a.k, 'image/jpeg'), () => jpg('tmp', 2 * MiB)), first = await Promise.race([big.all[0].done, wait(200).then(() => 'waits')]), last = await big.go();
    fs.chmodSync(file('reports', 'tmp'), 0o700);
    is([first, last, tmpFiles()], ['waits', [500], []], '7 ... nowhere to put the body: 500 once the body is through, so the phone reads it');
    ok(LOGS.some((l) => /"lvl":"error","ev":"app_upload"/.test(l) && /"result":"error","reason":"EACCES"/.test(l)), '7 ... and the log has the error\'s code');
    // a link in the place of the folder
    const away = fs.mkdtempSync(path.join(os.tmpdir(), 'app-check-away-')), id2 = upId();
    TMP.push(away);
    fs.renameSync(up, up + '.real');
    fs.symlinkSync(away, up);
    const lp = await upPage(a.k, id2, 1, body), ls = await upSend(a.k, { id: id2, pages: 1 });
    await start.hook.sweep();
    const lp2 = await upPage(a.k, id2, 1, body);
    fs.unlinkSync(up);
    fs.renameSync(up + '.real', up);
    await start.hook.sweep();
    is([no(lp), no(ls), no(lp2), fs.readdirSync(away), tmpFiles(), (await upPage(a.k, id2, 1, body)).status], [[503, 'not_ready', 'backoff', '300'], [503, 'not_ready', 'backoff', '300'], [503, 'not_ready', 'backoff', '300'], [], [], 201],
        '7 tg/in/up replaced by a link: refused, nothing is written through it; taken again when it is a folder');
    // uploads.json
    a = await world();
    const known = await paper(a.k), list = file('papers', 'uploads.json');
    bjob(known, { state: 'failed', why: 'nothing', done: NOW - 8 * DAY, pages: [] });
    await bridge();
    JOBS = [];
    await bridge();
    const was = fs.readFileSync(list);
    await srv.close();
    fs.chmodSync(list, 0);
    await start();
    const np = await upPage(a.k, upId(), 1, body), ns = await upSend(a.k, { id: known, pages: 1 }), g = await appPapers(a.k);
    try { fs.chmodSync(list, 0o600); } catch (e) { /* gone: the check says so */ }
    is([no(np), no(ns), g.send, g.waiting, upDir(), fs.existsSync(list) && fs.readFileSync(list).equals(was)], [[503, 'not_ready', 'backoff', '300'], [503, 'not_ready', 'backoff', '300'], { on: false, why: 'сервер не может записать файлы', max: SEND_MAX, say: false }, [], [], true],
        '7 uploads.json not readable: 503, nothing is taken and nothing is written over it');
    is((await upSend(a.k, { id: known, pages: 1 })).json, { ok: true, id: known, known: true }, '7 ... readable again: its ids are known');
    await srv.close();
    fs.writeFileSync(list, '{"v":1,"ups":[');
    await start();
    const fresh = await paper(a.k);
    bjob(fresh, { state: 'failed', why: 'nothing', done: NOW }, true);
    await bridge();
    is([no(await upSend(a.k, { id: known, pages: 1 })), fs.existsSync(list + '.bad'), ups()], [[409, 'no_pages', 'never', null], true, [fresh]], '7 uploads.json broken: set aside, begun anew');
}

/* ---------------- 8. a paper looked over on the phone (0.42.0; the values themselves: tools/papers_check.js 11) ---------------- */

const sayId = upId;
const pp = (k, p, body, o) => RC.send(srv, Object.assign({ method: 'POST', path: '/api/app/v1/' + p, body: typeof body === 'string' ? body : JSON.stringify(body), headers: bearer(k, 'application/json') }, o));
const sendOf = (k, id, pages, of) => upSend(k, { id, pages, of });
/** A paper from the phone that is read. -> its id */
async function filed(k, more, n) {
    const id = await paper(k, n), j = bjob(id, { state: 'read', tries: 1, bills: 1, done: NOW, model: 'claude-opus-5-6', usd: 0.03 }, true, n);
    j.result = PaperLib.clean({ papers: [].concat(more || {}).map((x) => Object.assign({ kind: 'other', title: 'Полис', pages: [1], date: '2026-12-01', total: 100, currency: 'RSD' }, x)) }, NOW).papers;
    fs.mkdirSync(file('tg', 'out', 'papers'), { recursive: true });
    j.pages.forEach((p) => fs.writeFileSync(file('tg', 'out', 'papers', p.name), jpg('read')));
    await bridge();
    return j.n + '-1';
}
const onePaper = async (k, id) => (await appPapers(k)).papers.find((x) => x.id === id);
const NOTE2 = 'NoteCanary скидка учтена';

async function checkLookKey() {
    const a = await world(), id = await filed(a.k), cookie = (await RC.login(srv)).cookie, was = fs.readFileSync(file('papers', 'index.json'), 'utf8');
    const four = { ok: { ids: [id] }, set: { id, rev: (await onePaper(a.k, id)).rev, set: { total: 1 } }, say: { id, say: sayId(), text: NOTE2 }, delete: { id } }, st = {}, cap = { ok: 16 * 1024, set: 256 * 1024, say: 8 * 1024, delete: 4 * 1024 };
    for (const p of Object.keys(four)) {
        st[p] = [(await pp(null, 'paper/' + p, four[p])).status, (await pp('x'.repeat(43), 'paper/' + p, four[p])).status, (await pp(TOK, 'paper/' + p, four[p])).status, (await pp(null, 'paper/' + p, four[p], { headers: { 'content-type': 'application/json', cookie } })).status,
            (await api('paper/' + p, a.k)).status, (await pp(a.k, 'paper/' + p, four[p], { headers: bearer(a.k, 'text/plain') })).status, (await pp(a.k, 'paper/' + p, '{')).json.error, (await pp(a.k, 'paper/' + p, 'null')).status, (await pp(a.k, 'paper/' + p, {})).json.error,
            (await unsent('/api/app/v1/paper/' + p, bearer(a.k, 'application/json'), 300 * 1024, cap[p] + 1)).status];      // one byte over its bound, and none under way as the connection closes
    }
    const want = [401, 401, 401, 401, 405, 415, 'bad_request', 400, 'bad_request', 413];
    is([st, fs.readFileSync(file('papers', 'index.json'), 'utf8') === was, upDir()], [{ ok: want, set: want, say: want, delete: want }, true, []], '8 each of the four: nothing without the key, with a stranger\'s, the car\'s, the site\'s session; no GET, no other type, no other body; nothing changes');
    const bad = [['ok', { ids: [] }], ['ok', { ids: Array(101).fill(id) }], ['ok', { ids: [7] }], ['set', { id, rev: '1', set: { total: 1 } }], ['set', { id, rev: 1, set: {} }], ['set', { id, rev: 1, set: [1] }], ['set', { id: '../x', rev: 1, set: { total: 1 } }], ['say', { id, say: 'x', text: 'a' }], ['say', { id, say: sayId() }], ['delete', { id: 7 }]], l = [];
    for (const [p, b] of bad) l.push((await pp(a.k, 'paper/' + p, b)).json.error);
    is(new Set(l).size === 1 && l[0], 'bad_request', '8 ... bodies of another shape');
    NOW += MIN;
    // a phone that was disconnected
    const p = (await phones()).phones[0];
    await RC.formPost(srv, '/phones/revoke', { id: p.id });
    is((await pp(a.k, 'paper/ok', four.ok)).status, 401, '8 ... a disconnected phone changes nothing');
}

/** 60 changes a minute a phone; two of them at once on one paper. */
async function checkLookPace() {
    const a = await world(), id = await filed(a.k), b = key();
    await pair(await code(), b);
    const rev = (await onePaper(a.k, id)).rev, both = await Promise.all([pp(a.k, 'paper/set', { id, rev, set: { total: 101 } }), pp(b.k, 'paper/set', { id, rev, set: { total: 102 } })]), st = both.map((r) => r.status).sort(), won = both.find((r) => r.status === 200), lost = both.find((r) => r.status === 409);
    is([st, won.json.paper.edit.total === lost.json.paper.edit.total, (await onePaper(a.k, id)).edit.total === won.json.paper.edit.total, won.json.paper.pages[0].href.indexOf('/api/app/v1/paper?f='), Object.keys(won.json.paper).indexOf('at')], [[200, 409], true, true, 0, -1], '8 two phones at once: one is first, the other gets the paper as it is now');
    const l = [];
    for (let i = 0; i < 60; i++) l.push((await pp(a.k, 'paper/ok', { ids: [id] })).status);
    const r = await pp(a.k, 'paper/set', { id, rev: 1, set: { total: 5 } });
    is([l.filter((x) => x === 200).length, no(r), (await pp(b.k, 'paper/ok', { ids: [id] })).status], [59, [429, 'too_many_changes', 'backoff', '60'], 200], '8 the 61st change of a phone within a minute: later; another phone may');
    NOW += MIN;
    is((await pp(a.k, 'paper/ok', { ids: [id] })).status, 200, '8 ... a minute later again');
}

/** His words and more pages: the bounds of «send», one count for all. */
async function checkSay() {
    const a = await world(), id = await filed(a.k), n = Number(id.split('-')[0]), say = sayId(), r = await pp(a.k, 'paper/say', { id, say, text: '  скидка NoteCanary\n учтена ' }), g = await appPapers(a.k);
    is([r.status, r.json, readJ(upFile(say + '.json')), upDir()], [201, { ok: true }, { v: 1, id: say, at: NOW, note: 'скидка NoteCanary учтена', pages: [], of: n, k: 1 }, [say + '.json']], '8 «say»: a manifest without pages, which names the paper');
    is([g.papers[0].busy, g.waiting, readJ(file('tg', 'in', 'now.json')).papers.map((x) => [x.n, x.last, x.list.length])], ['Перечитываю', [], [[n, n, 1]]], '8 ... the paper is being read again, no row; the bridge is told how it stands');
    is([(await pp(a.k, 'paper/say', { id, say, text: 'x' })).json, no(await pp(a.k, 'paper/say', { id: '5-1', say: sayId(), text: 'x' })), [' ', 'x'.repeat(501), 'http://a.example/b'].length], [{ ok: true, known: true }, [404, 'no_paper', 'never', null], 3], '8 ... the same one again: known; of no paper: 404');
    const wrong = [];
    for (const t of [' \n ', 'я'.repeat(501)]) { const w = await pp(a.k, 'paper/say', { id, say: sayId(), text: t }); wrong.push([w.status, w.json.error, w.json.field]); }
    is([wrong, (await pp(a.k, 'paper/say', { id, say: sayId(), text: 'я'.repeat(500) })).status, upDir().length], [[[422, 'bad_value', 'text'], [422, 'bad_value', 'text']], 201, 2], '8 ... no words, over 500 characters: bad_value; 500 are taken');
    // the bridge has it: waits, fails
    const j = bjob(say, { of: n, k: 1, note: 'x', pages: [] });
    await bridge();
    is([upFile(say + '.json') && upDir().indexOf(say + '.json'), ups().indexOf(say) >= 0, (await onePaper(a.k, id)).busy], [upDir().indexOf(say + '.json'), false, 'Перечитываю'], '8 the bridge has the job, nobody has read it: the hand-over stays');
    j.why = 'busy';
    await bridge();
    is((await onePaper(a.k, id)).busy, 'Жду: Claude сейчас не отвечает', '8 ... what it waits for');
    fs.unlinkSync(upFile(upDir().find((x) => x !== say + '.json')));
    await srv.close(); await start();
    NOW += 1000;
    Object.assign(j, { state: 'failed', why: 'answer', done: NOW });
    await bridge();
    const f = await appPapers(a.k);
    is([f.papers[0].busy, f.waiting], [null, [{ id: say, state: 'failed', text: 'Claude не справился, попробуйте ещё раз или исправьте руками', sentText: WHEN, pages: 0, of: id, note: 'x' }]], '8 ... it failed: the paper stands, a row of that paper says why and has his words');
    is([upDir(), ups().indexOf(say) >= 0], [[], true], '8 ... and only now the hand-over goes, its id is kept');
    ok(!fs.readdirSync(file('tg', 'queue')).some((x) => /^paper-/.test(x)), '8 ... nothing in Telegram');
    NOW += 1000;
    await pp(a.k, 'paper/ok', { ids: [id] });
    is((await rowsOf(a.k)).length, 0, '8 ... «Всё верно» takes that row away');
    // read: the paper is another
    const s2 = sayId();
    await pp(a.k, 'paper/say', { id, say: s2, text: 'итог 90' });
    const j2 = bjob(s2, { of: n, k: 1, note: 'итог 90', pages: [], state: 'read', bills: 1, done: NOW });
    j2.result = PaperLib.clean({ papers: [{ kind: 'other', title: 'Полис', pages: [1], date: '2026-12-01', total: 90, currency: 'RSD', said: ['total'] }] }, NOW).papers;
    await bridge();
    const p = await onePaper(a.k, id);
    is([p.total, p.busy, p.up !== null && p.up !== s2, (await rowsOf(a.k)).length, fs.readdirSync(file('tg', 'queue')).filter((x) => /^paper-/.test(x))], ['90 дин', null, true, 0, []], '8 read again: the paper has what he said, and still names its own upload; nothing in Telegram');

    // two corrections right after one another: the second has failed before the first one's reading is filed
    const s4 = sayId(), s5 = sayId();
    NOW += 1000;
    await pp(a.k, 'paper/say', { id, say: s4, text: 'итог 80' });
    await pp(a.k, 'paper/say', { id, say: s5, text: 'ещё' });
    const j4 = bjob(s4, { of: n, k: 1, note: 'итог 80', pages: [], state: 'read', bills: 1, done: NOW }), j5 = bjob(s5, { of: n, k: 1, note: 'ещё', pages: [], state: 'failed', why: 'answer', bills: 1, done: NOW });
    j4.result = PaperLib.clean({ papers: [{ kind: 'other', title: 'Полис', pages: [1], date: '2026-12-01', total: 80, currency: 'RSD', said: ['total'] }] }, NOW).papers;
    NOW += 2000;
    await bridge();
    is([j4.n < j5.n, (await onePaper(a.k, id)).total, (await rowsOf(a.k)).map((x) => [x.id, x.state, x.of])], [true, '80 дин', [[s5, 'failed', id]]], '8 two corrections, the second failed before the first was filed: its row is there all the same');
    NOW += 1000;
    await pp(a.k, 'paper/set', { id, rev: (await onePaper(a.k, id)).rev, set: { total: 81 } });
    is((await rowsOf(a.k)).length, 0, '8 ... a change by hand takes it away');

    // one paper of two deleted while words and a page wait for it: they go with it, those for the other stay
    const two = await filed(a.k, [{ title: 'Парковка', total: 5 }, { title: 'Мойка', total: 6 }]), n2 = two.split('-')[0], w1 = sayId(), w2 = sayId(), p2 = upId();
    await pp(a.k, 'paper/say', { id: n2 + '-2', say: w2, text: 'итог 7' });
    await upPage(a.k, p2, 1, jpg('gone'));
    await sendOf(a.k, p2, 1, n2 + '-2');
    await pp(a.k, 'paper/say', { id: n2 + '-1', say: w1, text: 'итог 8' });
    await pp(a.k, 'paper/delete', { id: n2 + '-2' });
    is([upDir(), (await rowsOf(a.k)).length, (await onePaper(a.k, n2 + '-1')).busy, readJ(file('tg', 'in', 'now.json')).papers.find((x) => x.n === Number(n2)).list.map((x) => x.k)], [[w1 + '.json'], 0, 'Перечитываю', [1]], '8 one paper of a photo deleted: the words and the page that wait for it go too, those about the other stay; the bridge is told which are left');
    await pp(a.k, 'paper/delete', { id: n2 + '-1' });

    // the paper deleted while words wait
    const s3 = sayId();
    await pp(a.k, 'paper/say', { id, say: s3, text: 'ещё' });
    const del = [(await pp(a.k, 'paper/delete', { id })).status, (await pp(a.k, 'paper/delete', { id })).status];
    is([del, (await appPapers(a.k)).papers, upDir(), await rowsOf(a.k)], [[200, 200], [], [], []], '8 the paper deleted while his words wait: they go with it; deleting it again: also 200');
    is((await pp(a.k, 'paper/say', { id, say: s3, text: 'ещё' })).json, { ok: true, known: true }, '8 ... and that «say» again is known, not a new one');
}

async function checkSayBounds() {
    const over = { upWaitMax: 3 }, a = await world(null, over), id = await filed(a.k), words = () => pp(a.k, 'paper/say', { id, say: sayId(), text: NOTE2 });
    reader({ on: false, why: 'no_key' });
    const off = [no(await words()), (await appPapers(a.k)).send.why, (await appPapers(a.k)).state.why];
    is(off, [[409, 'reading_off', 'later', '600'], 'не задан ключ Claude', 'не задан ключ Claude'], '8 nothing reads: «say» is refused as «send» is; the app\'s words name no setting of the server');
    reader({ month_usd: 10 });
    is(no(await words()), [409, 'month_limit', 'later', '3600'], '8 ... the month\'s limit');
    reader();
    is([(await words()).status, (await words()).status, (await words()).status, no(await words())], [201, 201, 201, [429, 'too_many_waiting', 'backoff', '3600']], '8 ... those waiting are counted with the papers');
    const b = await world(null, { upDayMax: 2 }), id2 = await filed(b.k), say = (t) => pp(b.k, 'paper/say', { id: id2, say: sayId(), text: t });
    is([(await say('раз')).status, no(await say('два')), no(await upSend(b.k, { id: upId(), pages: 1 }))[1]], [201, [429, 'day_limit', 'backoff', '86400'], 'day_limit'], '8 ... one count a day for papers and words');
}

/** «Добавить страницу»: a «send» with `of`. */
async function checkAddPage() {
    const a = await world(), id = await filed(a.k, null, 2), n = Number(id.split('-')[0]), up = upId();
    await upPage(a.k, up, 1, jpg('add'));
    is([no(await sendOf(a.k, up, 1, '7-1')), no(await sendOf(a.k, up, 1, 'x')), upDir()], [[404, 'no_paper', 'never', null], [400, 'bad_upload', 'never', null], [up + '-1.jpg']], '8 a page for no paper: refused, the page stays');
    const r = await sendOf(a.k, up, 1, id), g = await appPapers(a.k);
    is([r.status, r.json, readJ(upFile(up + '.json')).of, g.papers[0].busy, g.waiting], [201, { ok: true, id: up }, n, 'Перечитываю', [{ id: up, state: 'waiting', text: null, sentText: WHEN, pages: 1, of: id }]], '8 a page for a paper: its manifest names it, the row says whose it is');
    await srv.close(); await start();
    is([(await appPapers(a.k)).papers[0].busy, (await rowsOf(a.k))[0].of], ['Перечитываю', id], '8 ... after a restart too');
    const big = upId();
    for (let i = 1; i <= 8; i++) await upPage(a.k, big, i, jpg('b' + i));
    is([no(await sendOf(a.k, big, 8, id)), (await sendOf(a.k, big, 7, id)).status], [[409, 'paper_full', 'never', null], 201], '8 more than 10 pages with those that are there and those on their way: refused');
    // the bridge took it and read it: one paper with three pages
    const j = bjob(up, { of: n, k: 1, state: 'read', bills: 1, done: NOW }, true, 1);
    j.pages[0].name = n + '-3.jpg';
    fs.writeFileSync(file('tg', 'out', 'papers', j.pages[0].name), jpg('add'));
    j.result = PaperLib.clean({ papers: [{ kind: 'other', title: 'Полис', pages: [1, 2, 3], date: '2026-12-01', total: 120, currency: 'RSD' }] }, NOW).papers;
    await bridge();
    const p = await onePaper(a.k, id);
    is([p.total, p.pages.length, (await rowsOf(a.k)).map((x) => x.id), fs.readdirSync(file('tg', 'queue')).filter((x) => /^paper-/.test(x))], ['120 дин', 3, [big], []], '8 ... read: the paper has three pages, its row is gone, nothing in Telegram');
}

/* ---------------- 9. something said (server/VOICE.md; what Claude makes of it: tools/say_check.js) ---------------- */

const WORDS = 'WordCanary подвёз Гургена, химчистка вышла в 10к', ZONE = 'Europe/Belgrade';
const thing = (o) => Object.assign({ id: upId(), text: WORDS, at: NOW - 3 * DAY, tz: ZONE }, o);
const tell = (k, o, more) => pp(k, 'say', thing(o), more);
const meFile = () => readJ(file('papers', 'me.json'));
/** The files of the whole data folder that have a word of his. */
function withWords() {
    const l = [];
    (function walk(d) { fs.readdirSync(d, { withFileTypes: true }).forEach((x) => { const f = path.join(d, x.name); if (x.isDirectory()) walk(f); else if (/wordcanary|гурген/i.test(x.name + fs.readFileSync(f, 'utf8'))) l.push(path.relative(dir, f)); }); })(dir);
    return l;
}
/** The bridge's job of something said, and its end: `o` over it. */
const sjob = (id, o) => bjob(id, Object.assign({ say: true, pages: [] }, o));
const EURO = { asked: true, style: 'plain', drop: null, add: { kind: 'currency', manner: 'none', subject: 'none', word: '', currency: 'EUR', amount: null } };

async function checkSaid() {
    const a = await world(), can = async () => (await appPapers(a.k)).send.say;
    is([no(await tell(a.k)), await can(), (await appPapers(a.k)).send.on], [[409, 'reading_off', 'later', '600'], false, true], '9 a bridge from before does not know what is said: refused, papers are taken as ever');
    reader({ say: true });
    const cookie = (await RC.login(srv)).cookie, b = thing(), type = { headers: bearer(a.k, 'text/plain') };
    is([await can(), (await pp(null, 'say', b)).status, (await pp('x'.repeat(43), 'say', b)).status, (await pp(TOK, 'say', b)).status, (await pp(null, 'say', b, { headers: { 'content-type': 'application/json', cookie } })).status, (await api('say', a.k)).status, (await pp(a.k, 'say', b, type)).status, upDir()],
        [true, 401, 401, 401, 401, 405, 415, []], '9 a bridge that does: the phone\'s key alone, a POST, JSON');
    const bad = [];
    for (const x of ['{"id":"' + upId() + '","text":"' + WORDS, 'null', '[]', '{}', thing({ id: 'x' }), thing({ id: '../../me' }), thing({ text: 5 }), thing({ text: ' \n' }), thing({ text: 'я'.repeat(1001) }), thing({ at: '1' }), thing({ tz: 'Mars/Base' }), thing({ tz: undefined })]) { const r = await pp(a.k, 'say', x); bad.push([r.status, r.text]); }
    ok(bad.every(([st, t]) => st === 422 && t === '{"ok":false,"error":"bad_say","retry":"never"}') && !upDir().length, '9 another shape: one answer for all, never again, and nothing of what was sent in it', bad);
    is([no(await pp(a.k, 'say', JSON.stringify(b) + ' '.repeat(17 * 1024))), upDir()], [[413, 'too_large', 'never', null], []], '9 ... over 16 KiB');

    // taken: his words are in one file
    const r = await pp(a.k, 'say', b), m = readJ(upFile(b.id + '.json'));
    is([r.status, r.json, m, withWords()], [201, { ok: true, id: b.id }, { v: 1, id: b.id, at: NOW, note: null, pages: [], say: { text: WORDS, at: b.at, tz: ZONE, me: meFile(), recent: [], cars: [], mine: { all: [], last: [] } } }, ['tg/in/up/' + b.id + '.json']], '9 taken: a manifest with his words, when and where he said it, and how to talk to him; no other file has a word of it');
    is([(await fs.promises.stat(upFile(b.id + '.json'))).mode & 0o777, (await fs.promises.stat(file('papers', 'me.json'))).mode & 0o777, await rowsOf(a.k)], [0o600, 0o600, [{ id: b.id, state: 'waiting', text: null, sentText: WHEN, pages: 0 }]], '9 ... for this server alone; the app has a row');
    reader({ on: false, why: 'no_key', say: true });
    const again = await pp(a.k, 'say', b), other = await pp(a.k, 'say', { id: b.id, text: 7 });
    is([again.status, again.json, other.status, no(await tell(a.k)), await can()], [200, { ok: true, id: b.id, known: true }, 200, [409, 'reading_off', 'later', '600'], false], '9 the same one again is known, before anything else is looked at; a new one is refused while nothing is read');
    reader({ say: true, month_usd: 10 });
    is([no(await tell(a.k)), await can()], [[409, 'month_limit', 'later', '3600'], false], '9 ... and when the month\'s money is used up');
    reader({ say: true });
    is([(await tell(a.k, { text: 'я'.repeat(1000) })).status, (await pp(a.k, 'say', JSON.stringify(thing({ text: '\u0001' + 'я'.repeat(999) })).replace(/я/g, '\\u044f'))).status], [201, 201], '9 1000 characters, however they are written');

    // the bridge has the job: his words are needed until it is over
    const j = sjob(b.id);
    await bridge();
    is([fs.existsSync(upFile(b.id + '.json')), ups(), (await rowsOf(a.k))[0].state], [true, [], 'waiting'], '9 the bridge has the job: the hand-over stays, for the words are read out of it');
    // meanwhile he changes the tone; then it is over, with something to learn
    is((await pp(a.k, 'me', { tone: 'mate' })).json, { ok: true, tone: 'mate', adapt: true, may: null, lines: [] }, '9 «me»: the tone');
    const was = fs.readFileSync(upFile(b.id + '.json'));
    Object.assign(j, { state: 'read', bills: 1, done: NOW, model: 'claude-opus-5-6', notes: ['пятно на сиденье'], line: 'Записал: химчистка салона, 10 000 дин', heard: EURO, day: '2026-12-13' });
    j.result = PaperLib.clean({ papers: [{ kind: 'service', title: 'Химчистка салона', pages: [], date: '2026-12-13', total: 10000, currency: 'RSD' }] }, NOW).papers;
    await bridge();
    const g = await appPapers(a.k), p = g.papers[0];
    is([g.papers.length, p.said, p.line, p.note, p.src, p.up, p.title, p.total, p.pages, g.waiting.some((x) => x.id === b.id)], [1, b.id, 'Записал: химчистка салона, 10 000 дин', 'пятно на сиденье', 'say', b.id, 'Химчистка салона', '10 000 дин', [], false], '9 over: a record that names what was said, with the line for him');
    is([fs.existsSync(upFile(b.id + '.json')), withWords(), readJ(file('papers', 'uploads.json')).ups], [false, [], [{ id: b.id, at: NOW, say: true }]], '9 ... his words are nowhere any more; the id is kept');
    const s1 = meFile();
    is([s1.tone, s1.lines.map((x) => [x.kind, x.currency]), (await api('me', a.k)).json.lines.map((x) => x.id)], ['mate', [['currency', 'EUR']], [s1.lines[0].id]], '9 ... what he asked to remember is there, and the tone that he changed meanwhile stands');
    // it died after that was learnt and before the hand-over went: the next one does it once more
    await srv.close();
    fs.writeFileSync(upFile(b.id + '.json'), was, { mode: 0o600 });
    fs.rmSync(file('papers', 'uploads.json'));
    await start();
    await bridge();
    is([meFile(), fs.existsSync(upFile(b.id + '.json')), ups(), (await appPapers(a.k)).papers.length], [s1, false, [b.id], 1], '9 a crash between the two: nothing is learnt twice, the hand-over goes');

    // its ends without a record
    const [w1, w2, w3] = [upId(), upId(), upId()], ends = { memory: upId(), question: upId(), harm: upId(), refused: upId(), long: upId(), answer: upId() };
    for (const id of [w1, w2, w3].concat(Object.values(ends))) await tell(a.k, { id });
    is(meFile(), s1, '9 (nothing is learnt before it is over)');
    sjob(w1, { state: 'failed', why: 'other', text: 'Не вижу здесь записи о машине. Скажи, что сделали и сколько вышло', heard: { style: 'plain', asked: false, drop: null, add: null }, day: '2026-12-13', done: NOW });
    sjob(w2, { state: 'failed', why: 'tries', done: NOW });
    sjob(w3, { why: 'limit' });
    Object.keys(ends).forEach((why) => sjob(ends[why], { state: 'failed', why, text: 'Слова моста', heard: null, day: '2026-12-13', done: NOW }));
    await bridge();
    const all = await rowsOf(a.k), rows = [w1, w2, w3].map((id) => all.find((x) => x.id === id) || {}).map((x) => [x.id, x.state, x.text]);
    is([rows, fs.existsSync(upFile(w1 + '.json')), fs.existsSync(upFile(w2 + '.json')), fs.existsSync(upFile(w3 + '.json'))],
        [[[w1, 'failed', 'Не вижу здесь записи о машине. Скажи, что сделали и сколько вышло'], [w2, 'failed', 'Так и не вышло записать. Скажите ещё раз'], [w3, 'waiting', 'лимит на чтение в этом месяце исчерпан, прочитаю с 1-го числа']], false, false, true], '9 no record: a row with the bridge\'s words, or ours, or what it waits for');
    is(Object.keys(ends).map((why) => ends[why]).concat(w1, w2, w3).map((id) => (all.find((x) => x.id === id) || {}).kind || null), ['memory', 'question', 'harm', null, null, null, 'other', null, null], '9 ... what was understood and answered says so (`kind`), what could not be read or waits has none');
    ok(all.every((x) => 'kind' in x === (x.kind !== undefined)) && all.filter((x) => x.pages).every((x) => !('kind' in x)), '9 ... and a document never has one');
    ok(!fs.readdirSync(file('tg', 'queue')).some((x) => /^paper-/.test(x)), '9 ... of all this nothing in Telegram');
    // the words that came to nothing: the phone has forgotten them, so they lie on the site until he deletes them. Those that were understood are nowhere
    const heap = (await RC.get(srv, '/ui/api/papers')).json.unread || [], lost = fs.readdirSync(file('papers', 'unread')).map((f) => readJ(file('papers', 'unread', f)));
    is([lost.map((x) => x.up).sort(), lost.every((x) => x.said === true && typeof x.note === 'string' && x.note.length > 0), heap.filter((x) => x.said).length, heap.every((x) => x.pages.length === 0 && /не вышло записать/.test(x.why))], [[w2, ends.refused, ends.long, ends.answer].sort(), true, 4, true], '9 ... and what nobody could make a record of is on «Документы», word for word');
    const del1 = await RC.formPost(srv, '/papers/delete', { id: heap[0].id });
    is([/m=deleted/.test(del1.headers.location), ((await RC.get(srv, '/ui/api/papers')).json.unread || []).length, fs.readdirSync(file('papers', 'unread')).length], [true, 3, 3], '9 ... each goes by his press');

    // words about it, in the app: a correction, whose manifest says that no paper is behind it
    const c = sayId();
    is([(await pp(a.k, 'paper/say', { id: p.id, say: c, text: 'WordCanary не 10, а 12' })).status, [readJ(upFile(c + '.json'))].map((m) => [m.v, m.said])[0], (await onePaper(a.k, p.id)).busy], [201, [2, true], 'Перечитываю'], '9 a correction of it: marked, for the bridge keeps no word of that one either');
    const j2 = bjob(c, { of: j.n, k: 1, said: true, note: null, words: true, pages: [], state: 'read', bills: 1, done: NOW });
    j2.result = PaperLib.clean({ papers: [{ kind: 'service', title: 'Химчистка салона', pages: [], date: '2026-12-13', total: 12000, currency: 'RSD', said: ['total'] }] }, NOW).papers;
    await bridge();
    const p2 = await onePaper(a.k, p.id);
    is([p2.total, p2.said, p2.note, p2.busy, p2.line, withWords().filter((f) => f.indexOf(w3) < 0 && !/up\/|papers\/unread\//.test(f))], ['12 000 дин', b.id, 'пятно на сиденье', null, null, []], '9 ... corrected: it still names what was said and has its note, the line of the first reading is gone');

    // a paper is no thing said, and the other way round
    const id = await filed(a.k), f = await onePaper(a.k, id);
    is([f.said, f.line, 'src' in f], [null, null, false], '9 a paper that was read says nothing of the kind');
}

/** What is said has a day's count of its own. */
async function checkSaidDay() {
    const over = { upDayMax: 1, saidDayMax: 2 }, a = await world(null, over), day = [429, 'day_limit', 'backoff', '86400'];
    reader({ say: true });
    const st = [(await tell(a.k)).status, (await tell(a.k)).status, no(await tell(a.k)), (await appPapers(a.k)).send.say, (await appPapers(a.k)).send.on];
    await paper(a.k);
    is([st, no(await upSend(a.k, { id: upId(), pages: 1 }))], [[201, 201, day, false, true], day], '9 so many a day, and as many papers as before beside them');
    upDir().filter((x) => /json$/.test(x)).map((x) => readJ(upFile(x))).filter((m) => m.say).forEach((m) => sjob(m.id, { state: 'failed', why: 'other', text: 'x', done: NOW }));
    await bridge();
    await srv.close(); await start(null, over);
    is([ups().length, no(await tell(a.k))], [2, day], '9 ... also when they are over, and after a restart');
    NOW += DAY;
    reader({ say: true });
    is((await tell(a.k)).status, 201, '9 ... a day later again');
}

/** GET and POST me: how he is talked to, and what is remembered. */
async function checkMe() {
    const a = await world(), get = async () => (await api('me', a.k)).json, set = async (b) => { const r = await pp(a.k, 'me', b); return [r.status, r.json]; }, calm = { tone: 'calm', adapt: true, may: null, lines: [] };
    is([(await api('me')).status, (await api('me', TOK)).status, (await pp(null, 'me', { tone: 'own' })).status, await get(), meFile()], [401, 401, 401, calm, null], '9 «me»: the phone\'s key alone; looking writes nothing');
    is([await set({ tone: 'own' }), await set({ adapt: false }), (await get()).adapt, meFile().tone], [[200, Object.assign({ ok: true }, calm, { tone: 'own' })], [200, Object.assign({ ok: true }, calm, { tone: 'own', adapt: false })], false, 'own'], '9 ... the tone, the switch');
    const l = [];
    for (const b of [{ tone: 'boss' }, { adapt: 1 }, { forget: 'x' }, { lines: [] }, { tone: 'calm', adapt: 'x' }]) { const [st, j] = await set(b); l.push([st, j.error, JSON.stringify(j).indexOf('boss') < 0]); }
    is([l, (await set({}))[0], (await set('['))[0], (await pp(a.k, 'me', { tone: 'calm' }, { headers: bearer(a.k, 'text/plain') })).status, (await get()).tone], [Array(5).fill([422, 'bad_value', true]), 400, 400, 415, 'own'], '9 ... another shape: refused, nothing changes');
    // lines: one goes, then all
    const st = Object.assign(meFile(), { adapt: true, lines: [{ id: 'a'.repeat(12), at: NOW, kind: 'currency', currency: 'EUR' }, { id: 'b'.repeat(12), at: NOW, kind: 'car', word: 'Ласточка' }] });
    fs.writeFileSync(file('papers', 'me.json'), JSON.stringify(st));
    const two = (await get()).lines, left = (await set({ forget: ['a'.repeat(12)] }))[1].lines.map((x) => x.id), none = (await set({ forget: 'all' }))[1].lines;
    is([two.length, two.every((x) => typeof x.text === 'string' && x.text && Object.keys(x).join() === 'id,text'), left, none, (await get()).lines], [2, true, ['b'.repeat(12)], [], []], '9 ... the lines in words; one forgotten, then all');
    // what is forgotten goes out of a copy that broke and out of a note that waits for the bridge, too
    const bad2 = file('papers', 'me.json.bad'), full = JSON.stringify(st);
    fs.writeFileSync(file('papers', 'me.json'), full); fs.writeFileSync(bad2, full.slice(0, -2));
    await set({ forget: ['b'.repeat(12)] });
    const cut = fs.readFileSync(bad2, 'utf8');
    await set({ forget: 'all' });
    is([/Ласточка/.test(cut), /EUR/.test(cut), cut.length > 0, fs.existsSync(bad2)], [false, true, true, false], '9 ... a line forgotten goes out of the broken list as well, and the list with all of them');
    for (const o of [{ forget: ['b'.repeat(12)] }, { adapt: false }]) {
        fs.writeFileSync(file('papers', 'me.json'), full);
        reader({ say: true });
        const w = await tell(a.k), name = upDir().find((x) => /json$/.test(x)), told = () => fs.readFileSync(upFile(name), 'utf8'), had = /Ласточка/.test(told());
        await set(o);
        is([w.status, had, /Ласточка/.test(told()), /EUR/.test(told()), JSON.parse(told()).id === name.slice(0, -5)], [201, true, false, !!o.forget, true], '9 ... and out of what he said that still waits for the bridge: ' + Object.keys(o)[0]);
        fs.unlinkSync(upFile(name));
        await set({ adapt: true });
    }
    await set({ forget: 'all' });
    // a file that cannot be read is not written over; a broken one is set aside
    const f = file('papers', 'me.json'), text = fs.readFileSync(f, 'utf8');
    fs.chmodSync(f, 0);
    reader({ say: true });
    const shut = [(await api('me', a.k)).status, (await set({ tone: 'calm' }))[0], (await tell(a.k)).status, upDir().length];
    fs.chmodSync(f, 0o600);
    is([shut.map((x) => x >= 500 || x === 0), fs.readFileSync(f, 'utf8') === text], [[true, true, true, true], true], '9 «me» cannot be read: said so, nothing is taken and nothing is written over it');
    fs.writeFileSync(f, '{"v":1,"to');
    is([await get(), fs.existsSync(f + '.bad'), (await set({ tone: 'mate' }))[1].tone, meFile().tone], [calm, true, 'mate', 'mate'], '9 ... broken: set aside, begun anew');
    let n = 0;
    for (let i = 0; i < 61; i++) if ((await set({ tone: 'calm' }))[0] === 429) n++;
    ok(n > 0, '9 ... changes have the pace of the papers\'', n);
}

function checkUpLogs() {
    const log = LOGS.join(''), lines = LOGS.filter((l) => /"ev":"app_upload"/.test(l)), has = (re) => lines.some((l) => re.test(l));
    ok(has(/"kind":"page","n":1,"bytes":\d+,"result":"ok"/) && has(/"kind":"send","n":2,"result":"ok"/) && has(/"result":"known"/) && has(/"result":"refused","reason":"day_limit"/) && has(/"result":"refused","reason":"busy"/) && has(/"result":"error"/),
        '7 the log: a line an upload with its kind, page or count, bytes, and how it ended', lines.slice(0, 3).join(''));
    ok(UPS.length > 50 && UPS.every((id) => log.indexOf(id) < 0), '7 ... no upload\'s id in it', UPS.find((id) => log.indexOf(id) >= 0));
    ok(!/NoteCanary|42 310|NameCanary/.test(log) && KEYS.every((k) => log.indexOf(k) < 0), '7 ... no note, no phone\'s name, no key');
    ok(!/\.jpg|\.pdf|jpeg/.test(log) && !/"name"/.test(lines.join('')), '7 ... no file\'s name or type', LOGS.find((l) => /\.jpg|\.pdf|jpeg/.test(l)));
    const looked = LOGS.filter((l) => /"ev":"app_paper"/.test(l));
    ok(['ok', 'set', 'say', 'delete'].every((k) => looked.some((l) => l.indexOf('"kind":"' + k + '"') > 0 && /"result":"ok"/.test(l))) && looked.some((l) => /"reason":"changed"/.test(l)) && !/скидк|Полис|итог|"total"|"id"/.test(looked.join('')),
        '8 the log of what is changed on the phone: the kind and how it ended, no word, no field, no id', looked.slice(0, 4).join(''));
    const spoken = lines.filter((l) => /"kind":"say"/.test(l));
    ok(spoken.some((l) => /"result":"ok"/.test(l)) && spoken.some((l) => /"result":"known"/.test(l)) && spoken.some((l) => /"reason":"bad_say"/.test(l)) && !/WordCanary|Гурген/i.test(log) && !/"(?:n|bytes|len|chars)":/.test(spoken.join('')),
        '9 the log of what is said: that it was and how it ended, no word and not how long it was', spoken.slice(0, 4).join(''));
    ok(!/refused log fields/.test(log), '7 ... every field is one the log takes');
}

(async () => {
    const t0 = Date.now();
    setTimeout(() => { console.log('FAIL app_check did not finish in 120 s'); process.exit(1); }, 120000).unref();
    const parts = [checkCode, checkKey, checkData, checkRevoke, checkQuiet, checkReview, checkSaveBody, checkUpKey, checkUpReading, checkUpTake, checkUpRefuse, checkUpSlots, checkUpGone, checkUpIdle, checkUpSends, checkUpDay, checkUpBounds, checkUpMonth, checkUpBridge, checkUpKnownCut, checkUpOld,
        checkUpCrash, checkUpDisk, checkLookKey, checkLookPace, checkSay, checkSayBounds, checkAddPage, checkSaid, checkSaidDay, checkMe, async () => checkUpLogs()];
    for (const f of parts) await f().catch((e) => ok(false, f.name + ' threw', e.stack));
    await srv.close();
    TMP.forEach((d) => { try { fs.chmodSync(d, 0o700); } catch (e) { /* gone */ } fs.rmSync(d, { recursive: true, force: true }); });
    console.log((failed ? 'FAIL' : 'ok') + ' app_check: ' + passed + ' passed, ' + failed + ' failed (' + ((Date.now() - t0) / 1000).toFixed(1) + ' s)');
    process.exit(failed ? 1 : 0);
})();
