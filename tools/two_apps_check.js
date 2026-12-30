'use strict';
/**
 * two_apps_check.js - checks a car with two apps, Cat Clusters and Cat Link, and the flag «моя машина» (Receiver 0.49.0): the real receiver and the real
 * camera builder on 127.0.0.1 over temp folders. Offline; every car, trip, place, camera and "bought" base here is made up.
 *
 *   node tools/two_apps_check.js [--verbose]      about 15 s
 *
 * One line per failed check (every one with --verbose), exit 1 on any failure.
 *   1. Who asks: both forms of the User-Agent; the app and the version of each key, on the disk, on both pages and for «Приборы»; a strange one changes nothing.
 *   2. Copies: which trips of one car are one drive (server/lib/trips.js copies), as a table.
 *   3. ... through the receiver: the list, the sums, the car's page, the phone and a trip's page in both looks; the longer one deleted: the copy counts.
 *   4. ... in the reports: no report, no record, no row in the history, nothing told twice.
 *   5. «Моя машина»: cars known at the update carry it, a new one does not; the button; a broken file; who may press it.
 *   6. Cameras: the flagged car gets the packs with the bought base; another car the open ones, without a camera, a limit or a name of it;
 *      nothing made yet: «not yet», never an empty list or an error; lost files are made again.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const ROOT = path.resolve(__dirname, '..');
const at = (...p) => path.join(ROOT, ...p);
const RC = require(at('tools', 'receiver_check.js'));
const R = require(at('server', 'receiver.js'));
const T = require(at('server', 'lib', 'trips.js'));
const K = require(at('server', 'lib', 'keys.js'));
const CM = require(at('server', 'cams', 'main.js'));
const S = require(at('server', 'cams', 'settings.js'));
const G = require(at('server', 'cams', 'geo.js'));
const P = require(at('shared', 'cams_pack.js'));
const VERBOSE = process.argv.indexOf('--verbose') >= 0;

let failed = 0, passed = 0;
function ok(cond, name, detail) {
    if (cond) { passed++; if (VERBOSE) console.log('ok   ' + name); } else { failed++; console.log('FAIL ' + name + (detail !== undefined ? ' -- ' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 700) : '')); }
}
const is = (got, want, name) => ok(JSON.stringify(got) === JSON.stringify(want), name, 'got ' + JSON.stringify(got) + ' want ' + JSON.stringify(want));

const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR, T0 = Date.UTC(2026, 11, 16, 10, 0), TMP = [], LOGS = [];
let NOW = T0;
const tmpDir = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'two-apps-')); TMP.push(d); return d; };
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const readJ = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return null; } };
const put = (dir, rel, v) => { const f = path.join(dir, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, Buffer.isBuffer(v) || typeof v === 'string' ? v : JSON.stringify(v)); };
const LINK = 'cat-link/0.1.0 (cat-clusters/0.46.0)', CAR = 'car-two01';

async function start(dir, over, env) {
    const srv = await R.start({
        env: RC.envFor(dir, Object.assign({ RECV_TZ: 'Europe/Belgrade' }, env)), sink: (l) => LOGS.push(l),
        over: Object.assign({ now: () => NOW, scrypt: RC.SCRYPT_FAST, reportFirstMs: 100 * HOUR, reportHook: (h) => { srv0 = h; } }, over)
    });
    srv.sweep = async (n) => { const h = srv0; for (let i = 0; i < (n || 3); i++) { NOW += MIN; await h.sweep(); } };
    return srv;
}
let srv0 = null;
const bearer = (car, key, ua) => Object.assign({ authorization: 'Bearer ' + key, 'x-car-id': car }, ua ? { 'user-agent': ua } : {});
const ping = (srv, car, key, ua) => RC.send(srv, { path: '/api/v1/ping', headers: bearer(car, key, ua) });
const ui = async (srv, p) => (await RC.get(srv, '/ui/api/' + p)).json;
/** A car asks to be paired with this User-Agent, the owner lets it. -> its key; box.pending: what the page showed. */
async function pair(srv, car, ua, app, box) {
    const k = RC.newKey();
    await RC.formPost(srv, '/cars/open');
    const r = await RC.send(srv, { method: 'POST', path: '/api/v1/pair', body: JSON.stringify({ car, key_sha256: sha(k), app }), headers: { 'content-type': 'application/json', 'user-agent': ua } });
    const p = (await ui(srv, 'cars')).pending.find((x) => x.code === r.json.code);
    if (box) box.pending = p;
    await RC.formPost(srv, '/cars/approve', { id: p.id });
    return k;
}

/* ---------------- 1. who asks ---------------- */

async function checkWho() {
    const f = K.appOf || (() => 'none');
    const table = [
        ['cat-clusters/0.45.2 node/v8.16.2', { name: 'cat-clusters', app: '0.45.2', cc: null }], ['cat-clusters/0.45.2', { name: 'cat-clusters', app: '0.45.2', cc: null }],
        [LINK, { name: 'cat-link', app: '0.1.0', cc: '0.46.0' }], [LINK + ' node/v8.16.2', { name: 'cat-link', app: '0.1.0', cc: '0.46.0' }], ['cat-link/0.1.0', { name: 'cat-link', app: '0.1.0', cc: null }],
        ['cat-link/0.1.0 (made-up/1)', { name: 'cat-link', app: '0.1.0', cc: null }], ['cat-link/x', null], ['cat-link/0.1.0(cat-clusters/1)', null], ['Mozilla/5.0 cat-link/0.1.0', null], ['', null], [undefined, null]
    ];
    is(table.map((x) => f(x[0])), table.map((x) => x[1]), '1 the User-Agent: cat-clusters/y, cat-link/x (cat-clusters/y), any other');

    const dir = tmpDir();
    let srv = await start(dir);
    const a = await RC.pairCar(srv, CAR), box = {}, b = await pair(srv, CAR, LINK, '0.1.0', box);
    is([box.pending.name, box.pending.app], ['Cat Link', '0.1.0'], '1 a waiting request says which app asks');
    NOW += MIN;
    await ping(srv, CAR, a, 'cat-clusters/0.45.2 node/v8.16.2');
    NOW += MIN;
    is((await ping(srv, CAR, b, LINK)).status, 200, '1 Cat Link\'s key works');
    const keys = async () => (await ui(srv, 'cars')).cars.find((c) => c.car === CAR).keys.map((k) => [k.name, k.app, k.cc]).sort();
    const want = [['Cat Clusters', '0.45.2', null], ['Cat Link', '0.1.0', '0.46.0']];
    is(await keys(), want, '1 each key has the name and the version of its own app');
    const dash = async () => { const d = await ui(srv, 'dash'), c = d && (d.cars || []).find((x) => x.car === CAR); return c && c.app; };
    is(await dash(), '0.46.0', '1 «Приборы»: the Cat Clusters that Cat Link names, not Cat Link\'s own number');
    NOW += MIN;
    await ping(srv, CAR, b, 'cat-link/0.1.1');
    is(await dash(), '0.45.2', '1 «Приборы»: Cat Link was heard last and names none: the version the Cat Clusters key said');
    NOW += MIN;
    await ping(srv, CAR, b, 'curl/8.0');
    is(await keys(), [want[0], ['Cat Link', '0.1.1', null]], '1 a User-Agent of neither changes nothing');
    await ping(srv, CAR, b, LINK);
    const old = (await RC.get(srv, '/cars?old=1')).text;
    ok(/<th>Приложение<\/th>/.test(old) && /Cat Link 0\.1\.0/.test(old) && /Cat Clusters 0\.45\.2/.test(old), '1 the old page names both apps');
    await srv.close();
    srv = await start(dir);
    is(await keys(), want, '1 ... after a restart too');
    await srv.close();
    // keys.json as 0.48.0 left it
    const kj = readJ(path.join(dir, 'keys.json'));
    kj.cars[CAR].keys.forEach((k) => { delete k.name; delete k.cc; });
    put(dir, 'keys.json', kj);
    srv = await start(dir);
    is((await keys()).map((x) => x[0]), ['Cat Clusters', 'Cat Clusters'], '1 the keys of an older server are Cat Clusters\'');
    await ping(srv, CAR, b, LINK);
    is(await keys(), want, '1 ... until Cat Link speaks');
    await srv.close();
}

/* ---------------- 2. which trips are copies ---------------- */

function checkTable() {
    if (!T.copies) return ok(false, '2 trips.js has copies()');
    const B1 = 'b0000000-0000-4000-8000-000000000001', B2 = 'b0000000-0000-4000-8000-000000000002', OFF = T0 - 5000000;
    /** from: where it begins (and `to` where it ends), or its segments [[from, to], ...]. */
    const t = (trip, boot, from, to, off, o) => {
        const segs = Array.isArray(from) ? from : [[from, to]], long = segs[segs.length - 1][1] - segs[0][0];
        return {
            trip, spans: T.bootSpans(segs.map((x) => ({ boot, mono0: x[0], mono1: x[1], clock: off === null ? 'unset' : 'ok', off_ms: off === undefined ? OFF : off }))), view: Object.assign({ duration_ms: long, rows: long / 100, received_first: 1 }, o)
        };
    };
    const run = (...l) => Array.from(T.copies(l)).sort();
    const m = 60000;
    [
        ['the shorter one of two', [t('a', B1, 0, 10 * m), t('b', B1, m, 9 * m)], [['b', 'a']]],
        ['whatever order they come in', [t('b', B1, m, 9 * m), t('a', B1, 0, 10 * m)], [['b', 'a']]],
        ['half of it nobody else has: both count', [t('a', B1, 0, 10 * m), t('b', B1, 5 * m, 14 * m)], []],
        ['a minute in common of an hour and forty: both count', [t('a', B1, 0, 60 * m), t('b', B1, 59 * m, 100 * m)], []],
        ['its last tenth is its own: a copy', [t('a', B1, 0, 10 * m), t('b', B1, 1.9 * m, 10.9 * m)], [['b', 'a']]],
        ['four fifths of it, and a second less', [t('a', B1, 0, 10 * m), t('b', B1, 6 * m, 11 * m), t('c', B1, 21 * m, 26 * m), t('d', B1, 20 * m, 24.99 * m)], [['b', 'a']]],
        ['a hole in the longer one: what the other has of it counts', [t('a', B1, [[0, m], [58 * m, 60 * m]]), t('b', B1, 20 * m, 50 * m)], []],
        ['... and it is the longer one by what it recorded', [t('a', B1, [[0, m], [58 * m, 60 * m]]), t('b', B1, 0, 50 * m), t('c', B1, 58 * m, 60 * m)], [['c', 'a']]],
        ['a segment ends a row before the next begins: no hole', [t('a', B1, Array.from({ length: 10 }, (x, i) => [i * m, (i + 1) * m - 400])), t('b', B1, m, 9 * m)], [['b', 'a']]],
        ['one long, recorded by the other app in two halves', [t('a', B1, 0, 10 * m), t('b', B1, 0, 5 * m), t('c', B1, 5 * m, 10 * m)], [['b', 'a'], ['c', 'a']]],
        ['the middle of three halves', [t('a', B1, 0, 10 * m), t('b', B1, 10 * m, 20 * m), t('c', B1, 6 * m, 13 * m)], [['c', 'a']]],
        ['one after the other', [t('a', B1, 0, 10 * m), t('b', B1, 10 * m, 19 * m)], []],
        ['another boot', [t('a', B1, 0, 10 * m), t('b', B2, m, 9 * m)], []],
        ['no boot known', [t('a', '', 0, 10 * m), t('b', '', m, 9 * m)], []],
        ['one boot id, but a clock a day apart: not one drive', [t('a', B1, 0, 10 * m), t('b', B1, m, 9 * m, OFF + DAY)], []],
        ['a wall clock that was never set does not matter', [t('a', B1, 0, 10 * m), t('b', B1, m, 9 * m, null)], [['b', 'a']]],
        ['as long as each other: more rows, then the first that came, then the name', [t('a', B1, 0, m, OFF, { rows: 5 }), t('b', B1, 0, m, OFF, { rows: 9 })], [['a', 'b']]],
        ['... the first that came', [t('a', B1, 0, m, OFF, { received_first: 7 }), t('b', B1, 0, m, OFF, { received_first: 3 })], [['a', 'b']]],
        ['one long and two short in it', [t('a', B1, 0, 10 * m), t('b', B1, m, 3 * m), t('c', B1, 5 * m, 9 * m)], [['b', 'a'], ['c', 'a']]],
        ['a copy counts for nobody: what only it touches is counted', [t('a', B1, 0, 10 * m), t('b', B1, 2 * m, 11 * m), t('c', B1, 10 * m, 11 * m)], [['b', 'a']]]
    ].forEach((x) => is(run(...x[1]), x[2], '2 ' + x[0]));
    // years of one car, a drive or two a boot: it runs in the server's one thread after every segment that came
    const years = [], ids = Array.from({ length: 2000 }, (x, i) => 'b0000000-0000-4000-8000-' + String(i).padStart(12, '0'));
    ids.forEach((b, i) => { years.push(t('x' + i, b, 0, 10 * m)); if (i % 2) years.push(t('y' + i, b, 20 * m, 30 * m)); });
    let looked = 0;
    years.forEach((e) => e.spans.forEach((x) => { const p = x.parts; Object.defineProperty(x, 'parts', { get() { looked++; return p; } }); }));
    is([run(...years).length, looked < 10 * years.length], [0, true], '2 3000 trips: each is compared with those of its own boot only (looked at ' + looked + ' times)');
}

/* ---------------- 3, 4. through the receiver ---------------- */

const BOOT = (n) => 'c0000000-0000-4000-8000-00000000000' + n, MONO = 5000000;
/** n minutes of a drive from minute `from` of the boot's clock. */
async function drive(srv, key, ua, trip, boot, from, n, off) {
    for (let i = 0; i < n; i++) {
        const s = RC.segment({ car: CAR, trip, seq: i, tripMono0: MONO, mono0: MONO + (from + i) * MIN, off, boot, final: i === n - 1 });
        const r = await RC.upload(srv, key, s, { 'user-agent': ua });
        if (r.status !== 201) throw new Error('upload ' + r.status + ' ' + r.text);
    }
}
async function phoneKey(srv) {
    await RC.formPost(srv, '/phones/open', {});
    const code = (await ui(srv, 'phones')).code, k = crypto.randomBytes(32).toString('base64url');
    await RC.send(srv, { method: 'POST', path: '/api/app/v1/pair', body: JSON.stringify({ code, key_sha256: sha(k), name: 'Made-up phone', app: '0.9.0' }), headers: { 'content-type': 'application/json' } });
    return k;
}

async function checkCopies() {
    const CC = 'cat-clusters/0.46.0 node/v8.16.2', dir = tmpDir(), one = '20261215-1000-aaaa01', two = '20261215-1001-bbbb01', apart = '20261214-1000-cccc01';
    NOW = T0;
    let srv = await start(dir);
    const a = await RC.pairCar(srv, CAR), b = await pair(srv, CAR, LINK, '0.1.0'), phone = await phoneKey(srv), off = T0 - 2 * HOUR - MONO;
    put(dir, 'tg/out/status.json', { on: true, bot: 'made_up_bot', at: NOW });
    put(dir, 'tg/out/chat.json', { chat_id: 1, bound_at: NOW - 30 * DAY, bind_n: 1 });
    const queue = () => { try { return fs.readdirSync(path.join(dir, 'tg/queue')).filter((f) => /^trip-/.test(f)).sort(); } catch (e) { return []; } };
    const alive = async () => { put(dir, 'tg/out/status.json', { on: true, bot: 'made_up_bot', at: NOW }); await srv.sweep(3); };
    await drive(srv, a, CC, apart, BOOT(2), 0, 2, off - 30 * HOUR);
    // the short one, by Cat Link, is there first, alone: a trip as any other, with its report and its message
    await drive(srv, b, LINK, two, BOOT(1), 1, 2, off);
    await alive();
    const list = async () => ui(srv, 'trips'), rowOf = (l, id) => l.trips.find((x) => x.trip === id), files = (d) => fs.readdirSync(path.join(dir, d)).sort();
    const l0 = await list(), r0 = await ui(srv, 'trip?car=' + CAR + '&trip=' + two), q0 = queue();
    is([l0.total, 'copy' in rowOf(l0, two), !!r0.report, r0.copy === undefined ? 'none' : r0.copy, q0.length], [2, false, true, null, 1], '3 alone it is a trip as any other: a report, a message (the other is a day old: none)');
    const said = (trip) => ['trip.json', 'seg/000000.json'].map((x) => readJ(path.join(dir, 'cars', CAR, 'trips', trip, x)).by);
    is([said(two), said(apart)], [['cat-link', 'cat-link'], [undefined, undefined]], '3 the disk says whose recording it is; a trip of Cat Clusters is written as before');
    // then the long one of Cat Clusters
    await drive(srv, a, CC, one, BOOT(1), 0, 4, off);
    const before = files('cars/' + CAR + '/trips/' + two + '/seg'), l1 = await list();
    is([l1.trips.length, rowOf(l1, two).copy, 'copy' in rowOf(l1, one), l1.total, l1.month.trips], [3, one, false, 2, 2], '3 the list has all three; the shorter is marked; the sums have two');
    ok(Math.abs(l1.month.km - rowOf(l1, one).km - rowOf(l1, apart).km) < 0.11 && Math.abs(l1.month.moving_ms - rowOf(l1, one).moving_ms - rowOf(l1, apart).moving_ms) < 2, '3 ... the kilometres and the time of two', l1.month);
    await alive();
    const t2 = await ui(srv, 'trip?car=' + CAR + '&trip=' + two), t1 = await ui(srv, 'trip?car=' + CAR + '&trip=' + one);
    is([t2.copy, t2.report, t2.view.by, t2.view.rows > 0, t1.copy, !!t1.report, t1.view.by], [one, null, 'Cat Link', true, null, true, 'Cat Clusters'], '3 the pages of the two');
    is(files('cars/' + CAR + '/trips/' + two + '/seg'), before, '3 nothing of it is deleted');
    const old = (await RC.get(srv, '/?old=1')).text, page = (await RC.get(srv, '/t/' + CAR + '/' + two + '?old=1')).text;
    is([(old.match(/>копия</g) || []).length, /копия/i.test(page), page.indexOf('/t/' + CAR + '/' + one) > 0, /<h2>Отчёт<\/h2>/.test(page)], [1, true, true, false], '3 the old look: «копия» in the list, on its page a link to the other one and no report');
    const csv = await RC.get(srv, '/t/' + CAR + '/' + two + '.csv');
    ok(csv.status === 200 && csv.text.split('\n').length > 1000, '3 its files are still there to download');
    const ph = await RC.send(srv, { path: '/api/app/v1/state', headers: { authorization: 'Bearer ' + phone } });
    ok(ph.status !== 200 || !ph.text.includes(two), '3 the phone\'s last trip is not the copy', ph.text);

    const rep = path.join('reports', CAR), ix = readJ(path.join(dir, rep, 'index.json'));
    is([Object.keys(ix.trips).sort(), Object.keys(ix.copies || {}), files(rep).filter((f) => /^2026/.test(f))], [[apart, one], [two], [apart + '.json', one + '.json']], '4 the reports: of the two that count');
    const hist = readJ(path.join(dir, rep, 'health.json')), recs = fs.readFileSync(path.join(dir, rep, 'records.json'), 'utf8');
    ok(!hist.trips.some((h) => h.trip === two) && !recs.includes(two) && !JSON.stringify(await ui(srv, 'records')).includes(two), '4 not in the history, not in the records');
    is([queue(), ix.trips[one].queued && ix.trips[one].queued.copy], [q0, true], '4 of this drive the owner was told once');
    ok(/об этой дороге уже было, по второй записи/.test((await RC.get(srv, '/t/' + CAR + '/' + one + '?old=1')).text), '4 ... and the page says so');
    await alive();
    is([queue(), Object.keys(readJ(path.join(dir, rep, 'index.json')).copies || {})], [q0, [two]], '4 another sweep changes nothing');
    await srv.close();
    srv = await start(dir);
    is(rowOf(await list(), two).copy, one, '3 a restart: still a copy');
    // the longer one goes: the shorter one counts again
    const del = await RC.request(srv, { method: 'POST', path: '/ui/api/keep/delete', body: JSON.stringify({ pass: RC.PASS, word: 'удалить', what: 'trip', car: CAR, trip: one }), headers: { authorization: RC.SESSION, 'content-type': 'application/json', origin: 'http://127.0.0.1:' + srv.port, 'sec-fetch-site': 'same-origin' } });
    await alive();
    const l2 = await list(), r2 = await ui(srv, 'trip?car=' + CAR + '&trip=' + two), i2 = readJ(path.join(dir, rep, 'index.json'));
    is([del.status, l2.total, 'copy' in rowOf(l2, two), !!r2.report, i2.copies ? Object.keys(i2.copies) : [], queue().filter((f) => q0.indexOf(f) < 0)], [200, 2, false, true, [], []], '4 the longer one deleted: the shorter counts, has its report, and is not told of again');
    await srv.close();
}

/* ---------------- 5. the flag ---------------- */

const mineOf = async (srv) => (await ui(srv, 'cars')).cars.map((c) => [c.car, c.mine]);
async function checkFlag() {
    NOW = T0;
    const dir = tmpDir(), file = path.join(dir, 'mine.json');
    let srv = await start(dir);
    const k = await RC.pairCar(srv, CAR);
    await srv.close();
    fs.rmSync(file, { force: true });                       // as an update from 0.48.0 finds it
    put(dir, 'cars/car-old001/trips/.keep', '');            // a car whose key is gone
    LOGS.length = 0;
    srv = await start(dir, null, { RECV_TOKENS: 'car-env001:' + crypto.randomBytes(32).toString('hex') });
    is(readJ(file), { v: 1, cars: ['car-env001', 'car-old001', CAR] }, '5 the first start: every car the server knows carries the flag, with nothing done by the owner');
    ok(LOGS.some((l) => /car_mine/.test(l) && /first/.test(l)), '5 ... the log says so');
    const N = await RC.pairCar(srv, 'car-new001');
    is((await mineOf(srv)).filter((x) => !x[1]), [['car-new001', false]], '5 a car paired later does not');
    const post = (f, h) => RC.formPost(srv, '/cars/mine', f, h), m = (r) => [r.status, String(r.headers.location || '').replace(/.*[?&]m=/, '')];
    is([m(await post({ car: 'car-new001', on: '1' })), (await mineOf(srv)).every((x) => x[1]), readJ(file).cars.length], [[303, 'mine'], true, 4], '5 the owner gives it the flag');
    is([m(await post({ car: 'car-new001', on: '0' })), readJ(file).cars.indexOf('car-new001')], [[303, 'notmine'], -1], '5 ... and takes it away');
    const odd = [await post({ car: 'car-nobody', on: '1' }), await post({ car: '../x', on: '1' }), await post({ car: CAR, on: '2' }), await post({ car: CAR, on: '0' }, { origin: 'http://evil.example', 'sec-fetch-site': 'cross-site' }), await post({ car: CAR, on: '0' }, { 'x-csrf-token': null, authorization: '' })];
    ok(readJ(file).cars.length === 3 && readJ(file).cars.indexOf(CAR) >= 0 && odd[3].status === 403, '5 no such car, a bad word, another site, no login: nothing changes', odd.map((r) => m(r)));
    const byKey = await RC.send(srv, { method: 'POST', path: '/cars/mine', body: 'car=car-new001&on=1', headers: Object.assign(bearer('car-new001', N), { 'content-type': 'application/x-www-form-urlencoded' }) });
    ok(byKey.status !== 200 && readJ(file).cars.length === 3, '5 a car cannot set it with its key', byKey.status);
    const old = (await RC.get(srv, '/cars?old=1')).text;
    ok(/моя машина/i.test(old) && (old.match(/action="\/cars\/mine"/g) || []).length >= 4, '5 the old page has the button for every car');
    await srv.close();
    srv = await start(dir);
    is((await mineOf(srv)).filter((x) => x[1]).map((x) => x[0]), [CAR, 'car-old001'], '5 a restart keeps it');
    await srv.close();
    put(dir, 'mine.json', '{"v":1,"cars":[');
    srv = await start(dir);
    is([(await mineOf(srv)).filter((x) => x[1]).length, readJ(file), fs.readdirSync(dir).filter((f) => /^mine\.json\.broken-\d+$/.test(f)).length, (await ping(srv, CAR, k)).status], [0, { v: 1, cars: [] }, 1, 200], '5 a broken file: nobody carries it (never everybody), the file is put aside, the car goes on');
    await srv.close();
}

/* ---------------- 6. cameras ---------------- */

const SC = [43.45, 20.6];
const place = (n, e) => { const p = G.dest(SC[0], SC[1], 0, n), q = G.dest(p[0], p[1], 90, e); return [G.r6(q[0]), G.r6(q[1])]; };
const osm = (cc, i, p, lim) => ({ id: 'osm:n' + i, source: 'osm', ref: 'n' + i, lat: p[0], lon: p[1], type: 'fixed', maxspeed: lim, bearing: 90, bidir: false, road: null, country: cc, edited: null, fetched: '2026-12-16', conf: 0.6 });
async function checkCams() {
    const data = tmpDir(), cams = path.join(data, 'cams'), J = (...p) => readJ(path.join(cams, 'out', ...p));
    // an invented OpenStreetMap: ten cameras in Serbia, two in Croatia; one has no limit
    const rs = Array.from({ length: 10 }, (x, i) => osm('RS', 7100 + i, place(20000, i * 1000), i === 1 ? 0 : 60)), hr = [0, 1].map((i) => { const p = G.dest(45.5, 16.5, 90, i * 1000); return osm('HR', 8100 + i, [G.r6(p[0]), G.r6(p[1])], 80); });
    [['RS', rs], ['HR', hr]].forEach((x) => put(cams, 'out/src/osm/' + x[0] + '.json.gz', zlib.gzipSync(JSON.stringify({ v: 1, source: 'osm', cc: x[0], at: T0, count: x[1].length, records: x[1] }))));
    // an invented "bought" base in its format: twelve cameras of its own, and one that gives a camera of the map its limit
    const near = G.dest(rs[1].lat, rs[1].lon, 0, 15), pts = Array.from({ length: 12 }, (x, i) => place(0, i * 1000)).concat([[G.r6(near[0]), G.r6(near[1])]]);
    const pdir = path.join(cams, 'in/paid/scdb'), asc = pts.map((p, i) => p[1].toFixed(6) + ', ' + p[0].toFixed(6) + ', "[' + (i + 1) + ']"').join('\n');
    put(cams, 'in/paid/scdb/SCDB_Speed_50.asc', asc);
    fs.utimesSync(path.join(pdir, 'SCDB_Speed_50.asc'), new Date(T0 - 2 * DAY), new Date(T0 - 2 * DAY));
    const countries = {};
    S.COUNTRIES.forEach((c) => { countries[c.cc] = { fetch: false }; });
    put(cams, 'in/settings.json', { v: 1, countries, sources: {}, accept: [], refresh_n: 0 });
    const clock = { now: T0 };
    const builder = () => CM.start({ env: { RECV_TZ: 'Europe/Belgrade' }, sink: (l) => LOGS.push(l), over: { now: () => clock.now, sleep: async (ms) => { clock.now += ms; }, random: () => 0.25, endpoints: ['http://127.0.0.1:9/'], allowHttpLocal: true, urls: {}, dataDir: cams, noTimer: true } });
    let B = await builder();
    const pass = async (n) => { for (let i = 0; i < (n || 3); i++) { clock.now += 30000; await B.pass(); } };

    NOW = T0;
    const srv = await start(data), mine = await RC.pairCar(srv, 'car-mine01'), other = await RC.pairCar(srv, 'car-other1');
    await RC.formPost(srv, '/cars/mine', { car: 'car-mine01', on: '1' });
    const index = (car, key) => RC.send(srv, { path: '/api/v1/cams/index', headers: bearer(car, key) });
    const pack = (car, key, set, h) => RC.send(srv, { path: '/api/v1/cams?set=' + set, headers: Object.assign(bearer(car, key), h) });
    const open = (r) => { const raw = zlib.gunzipSync(r.buf).toString('utf8'); return { raw, d: P.decode(JSON.parse(raw)) }; };
    const limits = (d) => Array.from(d.lim).sort((a, b) => a - b).join();
    await pass();
    const im = await index('car-mine01', mine), io = await index('car-other1', other), cur = J('packs', 'current.json');
    is([im.status, io.status, Object.keys(im.json).sort(), im.json.sets.map((s) => s.set || s.id)], [200, 200, Object.keys(io.json).sort(), io.json.sets.map((s) => s.set || s.id)], '6 both cars get a list of the same shape and the same sets');
    const m = await pack('car-mine01', mine, 'rs'), o = await pack('car-other1', other, 'rs');
    ok(m.status === 200 && m.buf.equals(fs.readFileSync(path.join(cams, 'out/packs', cur.sets.rs.file))) && m.headers.etag === cur.sets.rs.etag, '6 the flagged car: the pack as the builder made it for it');
    const dm = open(m), dO = open(o);
    ok(dm.d.n === 22 && /scdb/i.test(dm.raw) && limits(dm.d).split(',').filter((x) => x === '0').length === 0, '6 ... with the bought cameras, their limit and their name', [dm.d.n, limits(dm.d)]);
    is([o.status, dO.d.n, /scdb|poibase/i.test(dO.raw), limits(dO.d)], [200, 10, false, '0,60,60,60,60,60,60,60,60,60'], '6 the other car: the ten of the map, no name of the base, not even the limit that only it knew');
    ok(o.headers.etag !== m.headers.etag && (await pack('car-other1', other, 'rs', { 'if-none-match': o.headers.etag })).status === 304 && (await pack('car-other1', other, 'rs', { 'if-none-match': m.headers.etag })).status === 200, '6 its own ETag: 304 to it, a new pack to a car that still has the other one');
    const hm = await pack('car-mine01', mine, 'hr'), ho = await pack('car-other1', other, 'hr');
    ok(hm.status === 200 && ho.status === 200 && hm.buf.equals(ho.buf) && hm.headers.etag === ho.headers.etag, '6 a country without a bought camera: the same file for both', [hm.status, ho.status]);
    const eu = open(await pack('car-other1', other, 'europe'));
    is([eu.d.n, /scdb|poibase/i.test(eu.raw)], [12, false], '6 the big set too');
    await RC.formPost(srv, '/cars/mine', { car: 'car-other1', on: '1' });
    ok((await pack('car-other1', other, 'rs')).buf.equals(m.buf), '6 with the flag it gets what the flagged one gets');
    await RC.formPost(srv, '/cars/mine', { car: 'car-other1', on: '0' });

    // the owner's packs do not change when the open ones are lost, and they come back
    const f = (rel) => path.join(cams, 'out', rel), sets0 = JSON.stringify(cur.sets);
    await B.close();
    fs.rmSync(f('packs/' + ((cur.open || {}).rs || { file: 'none' }).file), { force: true });
    const gone = await pack('car-other1', other, 'rs');
    ok(gone.status === 404 || gone.status === 503 || gone.status === 500, '6 its file is gone: never the other one instead', gone.status);
    B = await builder();
    await pass();
    const again = await pack('car-other1', other, 'rs');
    ok(again.status === 200 && open(again).d.n === 10 && JSON.stringify(J('packs', 'current.json').sets) === sets0, '6 ... the builder makes it again; the flagged car\'s list is what it was', again.status);
    // current.json itself is lost: both lists come back from the files, with their numbers
    const both = () => { const c = J('packs', 'current.json'); return c && JSON.stringify([c.sets, c.open, c.open_serial]); }, was = both();
    await B.close();
    fs.rmSync(f('packs/current.json'), { force: true });
    B = await builder();
    await pass();
    ok(was === both() && was.indexOf('open/rs-') > 0, '6 ... the index lost: both lists are what they were, no car takes a pack again', both());
    // a builder of 0.48.0: nothing open was made yet
    const c48 = J('packs', 'current.json');
    delete c48.open; delete c48.open_serial;
    put(cams, 'out/packs/current.json', c48);
    const no = await index('car-other1', other), noP = await pack('car-other1', other, 'rs'), yes = await index('car-mine01', mine);
    is([no.status, no.json.sets, noP.status, noP.json && noP.json.error, yes.json.sets.length], [200, [], 404, 'none_yet', im.json.sets.length], '6 no open pack was made yet: «not yet», as a server without a base says it; the flagged car goes on');
    await B.close();
    B = await builder();
    await pass();
    is([(await pack('car-other1', other, 'rs')).status, JSON.stringify(J('packs', 'current.json').sets) === sets0], [200, true], '6 ... until the new builder\'s first passes; they leave the flagged car\'s packs as they are');
    // the bought base is taken away
    fs.rmSync(pdir, { recursive: true, force: true });
    await B.close();
    B = await builder();
    clock.now += DAY;
    await pass(4);
    const p1 = await pack('car-mine01', mine, 'rs'), p2 = await pack('car-other1', other, 'rs');
    if (open(p1).d.n === 10) ok(p1.buf.equals(p2.buf), '6 without the bought base both get one file');
    else ok(open(p2).d.n === 10, '6 the open pack is what it was');
    await B.close();
    await srv.close();
}

(async () => {
    const t0 = Date.now();
    for (const f of [checkWho, checkTable, checkCopies, checkFlag, checkCams]) {
        try { await f(); } catch (e) { ok(false, f.name + ' could not go on', String(e && e.stack || e)); }
    }
    TMP.forEach((d) => fs.rmSync(d, { recursive: true, force: true }));
    console.log((failed ? 'FAIL' : 'ok') + ' two_apps_check: ' + passed + ' passed, ' + failed + ' failed (' + ((Date.now() - t0) / 1000).toFixed(1) + ' s)');
    process.exit(failed ? 1 : 0);
})();
