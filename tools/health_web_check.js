'use strict';
/**
 * health_web_check.js - checks the table of the car's state in the receiver (server/HEALTH.md; server/lib/report_health.js and its places in
 * report_papers.js, report_store.js, report_web.js, report_pages.js, app_web.js, ui_web.js): the real receiver on 127.0.0.1. The Telegram bridge
 * and BMW's helper are played by their files, written here as they write them. The counting itself: tools/health_check.js. Offline: a network fuse
 * fails the run on any other host. Every car, shop and number is made up.
 *
 *   node tools/health_web_check.js [--verbose] [--only=1,2,7]
 *
 * One line per failed check (every one with --verbose), exit 1 on any failure or after the 200 s watchdog.
 *   1. What the car runs on, by the trips, the receipts and BMW; the records as the table reads them.
 *   2. papers/marks.json: written and read again, broken, not readable, too long, hostile names, of two cars.
 *   3. The app's requests: the table, a mark, the same one twice, two at once, every refusal, the pace, a disk that fails.
 *   4. The line of a paper's answer: in Telegram, in the app; a correction, a deletion, by hand; a table that cannot be counted.
 *   5. «Обслуживание» and the table say the same of the oil; BMW's services; the odometer that he confirmed.
 *   6. The pages: the site's answer, the old page, markup in a paper, the way there.
 *   7. Reminders: once, at day, over a restart and a crash; no chat, no bridge, switched off; a car he has marked.
 *   8. Papers read by a receiver without the table: not one record changes, nothing is asked anew; what a server put back to 0.42.0 finds.
 *   9. The log: no word, row, sum or shop; what is counted is counted once; the time it takes.
 *  10. All of 0.43.0 together: something said changes the table and its line stands in the answer; the saved faults and the table say the same, before and
 *      after the work; the changes of papers, of the table and of «me» are one count a minute.
 *  11. The car's card: papers/cards.json written, broken, not readable; BMW's basic.json, whose car it is; the app's and the site's requests with every
 *      refusal; Claude's two files and the switch; the first sweep after the update; back to 0.44.0 and forward again; intervals by voice.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const https = require('https');
const dns = require('dns');
const zlib = require('zlib');
const crypto = require('crypto');

/* ---------------- the network fuse: nothing but 127.0.0.1 ---------------- */

const LOCAL = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']), NET_BAD = [];
function hostOf(a) {
    try { return typeof a === 'string' ? new URL(a).hostname : (a && (a.hostname || a.host)) || 'localhost'; } catch (e) { return '?'; }
}
[[http, 'request'], [http, 'get'], [https, 'request'], [https, 'get']].forEach(([mod, name]) => {
    const orig = mod[name];
    mod[name] = function (a) {
        const h = String(hostOf(a)).replace(/:\d+$/, '');
        if (!LOCAL.has(h)) { NET_BAD.push(name + ' ' + h); throw Object.assign(new Error('network fuse'), { code: 'EFUSE' }); }
        return orig.apply(this, arguments);
    };
});
const lookup = dns.lookup;
dns.lookup = function (h) {
    if (LOCAL.has(String(h))) return lookup.apply(this, arguments);
    NET_BAD.push('dns ' + h);
    throw Object.assign(new Error('network fuse'), { code: 'EFUSE' });
};

const ROOT = path.resolve(__dirname, '..');
const lib = (f) => require(path.join(ROOT, 'server', 'lib', f));
const F = require(path.join(ROOT, 'shared', 'rec_format.js'));
const R = require(path.join(ROOT, 'server', 'receiver.js'));
const RC = require(path.join(__dirname, 'receiver_check.js'));
const H = lib('health.js'), Table = lib('report_health.js'), Paper = lib('paper.js'), Papers = lib('report_papers.js'), RS = lib('report_store.js');
const VERBOSE = process.argv.indexOf('--verbose') >= 0;
const ONLY = (() => { const a = process.argv.find((x) => x.indexOf('--only=') === 0); return a ? new Set(a.slice(7).split(',').map(Number)) : null; })();
const ROOT_USER = typeof process.getuid === 'function' && process.getuid() === 0;

let failed = 0, passed = 0;
function ok(cond, name, detail) {
    if (cond) { passed++; if (VERBOSE) console.log('ok   ' + name); } else { failed++; console.log('FAIL ' + name + (detail !== undefined ? ' -- ' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 900) : '')); }
}
function is(got, want, name) { ok(JSON.stringify(got) === JSON.stringify(want), name, 'got ' + JSON.stringify(got) + ' want ' + JSON.stringify(want)); }
process.on('uncaughtException', (e) => { console.log('FAIL uncaught exception: ' + (e && e.stack || e)); process.exit(1); });
process.on('unhandledRejection', (e) => { console.log('FAIL unhandled rejection: ' + (e && e.stack || e)); process.exit(1); });

const TMP = [];
function tmpDir() { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'health-web-')); TMP.push(d); return d; }
function rmAll() {
    const open = (d) => { try { if (!fs.lstatSync(d).isDirectory()) return; fs.chmodSync(d, 0o700); fs.readdirSync(d).forEach((x) => open(path.join(d, x))); } catch (e) { /* gone */ } };
    TMP.forEach((d) => { open(d); fs.rmSync(d, { recursive: true, force: true }); });
}
const exists = (f) => { try { fs.lstatSync(f); return true; } catch (e) { return false; } };
const readJ = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return null; } };

/* ---------------- the server, the car's trips, the others' files ---------------- */

const T0 = Date.UTC(2026, 11, 16, 11, 30, 0);          // Wed 16.12.2026 12:30 in Belgrade
let NOW = T0;
const MIN = 60000, HOUR = 3600000, DAY = 24 * HOUR;
const CAR = 'car-tab001', TOK = 'r'.repeat(40), CARB = 'car-tab002', TOK2 = 's'.repeat(40);
const DOMAIN = 'rec.example.test', CHAT = 555000123, LOGS = [];
let dir = null, srv = null, jobs = [], PHONE = null, made = 0;
const file = (...a) => path.join(dir, ...a);

async function start(env, over) {
    let hook = null;
    srv = await R.start({
        env: RC.envFor(dir, Object.assign({ RECV_TOKENS: CAR + ':' + TOK + ',' + CARB + ':' + TOK2, RECV_DOMAIN: DOMAIN, RECV_TZ: 'Europe/Belgrade', RECV_TG_SUMMARY: 'off', RECV_CURRENCY: 'EUR' }, env || {})),
        sink: (l) => LOGS.push(l), over: Object.assign({ now: () => NOW, reportBatch: 20, reportFirstMs: 100 * HOUR, reportPriceMs: 100 * HOUR, appChanges: 1e6, reportHook: (h) => { hook = h; } }, over)
    });
    srv.hook = hook;
}
/** As the other process writes: a new file each time. */
function put(o, ...name) { const f = file(...name); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f + '.new', JSON.stringify(o)); fs.renameSync(f + '.new', f); }
const bridge = (o) => { put(Object.assign({ on: true, at: NOW, papers: { on: true, why: null, month_usd: 1, limit_usd: 10, month_n: 3 } }, o), 'tg', 'out', 'status.json'); };
const chat = () => put({ chat_id: CHAT, bound_at: T0 - 9 * DAY, bind_n: 1 }, 'tg', 'out', 'chat.json');
async function begin(env, over) {
    if (srv) await srv.close();
    dir = tmpDir(); NOW = T0; jobs = [];
    await start(env, over);
    bridge();
    chat();
}
const again = async (env, over) => { await srv.close(); await start(env, over); };
const sweep = async (ms) => { NOW += ms === undefined ? MIN : ms; bridge(); await srv.hook.sweep(); };

/** A trip of 5 minutes ending at `end`, from one odometer to the other. fuel: litres, or null: the car tells none. */
function trip(car, end, odo, fuel) {
    const secs = 300, dt = 1, n = secs / dt, mono0 = 7200000, off = end - (mono0 + secs * 1000), rows = [], held = {}, name = new Date(end - secs * 1000).toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 13) + '-tb' + String(++made).padStart(4, '0');
    const vals = Object.assign({ speed_kmh: (t) => (t < 5 ? t * 10 : 50), odo_km: (t) => Math.round(odo[0] + (odo[1] - odo[0]) * Math.min(1, t / (secs - 10))) }, fuel === null ? {} : { fuel_l: () => fuel === undefined ? 30 : fuel });
    for (let i = 0; i < n; i++) {
        const flags = new Array(F.KEYS.length).fill(false);
        Object.keys(vals).forEach((k) => { const c = F.cell(k, vals[k](i * dt)); if (held[k] !== c) { held[k] = c; flags[F.INDEX[k]] = true; } });
        const m = mono0 + i * dt * 1000;
        rows.push([m + off, m, F.freshHex(flags, F.KEYS.length)].concat(F.KEYS.map((k) => held[k] || '')).join(','));
    }
    const meta = {
        v: 1, car, trip: name, seq: 0, n: 1, final: true, why: 'end', app: '0.30.0', node: 'v8.16.2', boot: '3f1c2b9a-0000-4000-8000-0000000000b1', clock: 'ok', off_ms: off,
        tz_min: 60, mono0, mono1: mono0 + (n - 1) * dt * 1000, rows: rows.length, cols: F.KEYS.length + 3, upd: {}, lost: 0
    }, gz = zlib.gzipSync(Buffer.from(F.segmentText(meta, F.KEYS, rows)));
    return { gz, sha: crypto.createHash('sha256').update(gz).digest('hex'), meta };
}
async function drive(end, odo, o) {
    const x = o || {}, car = x.car || CAR, r = await RC.upload(srv, car === CAR ? TOK : TOK2, trip(car, end, odo, x.fuel));
    if (r.status !== 201 && r.status !== 200) throw new Error('upload ' + r.status);
}
/** 40 000 km on 1.12., 41 000 yesterday. */
const two = async () => { await drive(Date.UTC(2026, 11, 1, 9), [39990, 40000]); await drive(T0 - DAY, [40990, 41000]); await sweep(); };

/** A paper as Claude gives it and the bridge keeps it. */
const paper = (o) => Paper.clean({ papers: [Object.assign({ kind: 'service', title: 'Заказ-наряд', pages: [1], currency: 'EUR' }, o)] }, NOW + 400 * DAY).papers[0];
const work = (name, sum) => ({ name, orig: '', type: 'work', qty: 1, sum: sum === undefined ? null : sum });
const oilOf = (date, km, more) => paper(Object.assign({ date, odometer_km: km, seller: 'SellerCanary Servis', total: 120, services: ['oil', 'oil_filter'], items: [work('Замена масла и фильтра', 71.23)] }, more));
/** A job into the bridge's file, as papers_check.js does. -> n */
function job(o) {
    NOW += 1000;
    const n = Math.max(NOW, jobs.reduce((a, j) => Math.max(a, j.n), 0) + 1), x = o || {}, name = n + '-1.jpg';
    fs.mkdirSync(file('tg', 'out', 'papers'), { recursive: true });
    if (!x.of) fs.writeFileSync(file('tg', 'out', 'papers', name), Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]));
    jobs.push(Object.assign({
        n, u: [n % 100000], mg: null, at: NOW, note: null, re: null, of: null, pages: x.of ? [] : [{ f: 'made-up-file-id', kind: 'photo', mid: 70, name, size: 7 }], state: 'read', tries: 1, bills: 1, next: 0, why: null, told: null, result: null,
        model: 'claude-opus-5-6', usd: 0.03, done: NOW
    }, x));
    put({ v: 1, spent: { 202612: 1.2 }, papers: jobs }, 'tg', 'out', 'papers.json');
    return n;
}
const send = async (result, o) => { const n = job(Object.assign({ result: [].concat(result) }, o || {})); await srv.hook.priceLook(); return n; };
const told = (n) => (readJ(file('tg', 'queue', 'paper-' + n + '.json')) || {}).text;
const queue = (re) => fs.readdirSync(file('tg', 'queue')).filter((f) => re.test(f)).sort();
const index = () => readJ(file('papers', 'index.json'));
const recOf = (n, k) => ((index() || {}).papers || []).find((x) => x.id === n + '-' + (k || 1));
const marksOf = (car) => ((readJ(file('papers', 'marks.json')) || { cars: {} }).cars[car || CAR]) || null;
/** What BMW's helper wrote last. */
const bmwSays = (f, t) => {
    const at = t === undefined ? NOW - HOUR : t;
    put({ v: 1, at: NOW, polled: at, f: Object.keys(f).reduce((a, k) => Object.assign(a, { [k]: { v: f[k], t: at } }), {}) }, 'cardata', 'out', 'state.json');
};

async function phone() {
    const k = crypto.randomBytes(32).toString('base64url');
    await RC.formPost(srv, '/phones/open', {});
    const body = JSON.stringify({ code: (await RC.get(srv, '/ui/api/phones')).json.code, key_sha256: crypto.createHash('sha256').update(k).digest('hex'), name: 'iPhone' });
    if ((await RC.send(srv, { method: 'POST', path: '/api/app/v1/pair', body, headers: { 'content-type': 'application/json' } })).status !== 201) throw new Error('pair');
    PHONE = k;
}
const app = (p, body, headers) => RC.send(srv, {
    method: body === undefined ? 'GET' : 'POST', path: '/api/app/v1/' + p, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    headers: Object.assign({ authorization: 'Bearer ' + PHONE }, body === undefined ? {} : { 'content-type': 'application/json' }, headers)
});
const table = async (car) => (await app('health' + (car ? '?car=' + car : ''))).json, rowOf = (t, id) => t.rows.find((r) => r.id === id) || null;
let hexN = 0;
const hex = () => String(++hexN).padStart(32, '0');
const mark = async (o, car) => app('health/mark' + (car ? '?car=' + car : ''), Object.assign({ id: hex(), rev: (await table(car)).rev }, o));
const paperOf = async (id) => (await app('papers')).json.papers.find((x) => x.id === id);

/* ======================= 1. what goes in ======================= */

function checkParts() {
    const P = (o) => ({ id: '1-1', paper: paper(o), chosen: false }), fuelP = (type, date) => P({ kind: 'fuel', date: date || '2026-12-01', fuel: { litres: 30, per_litre: 1.5, sum: 45, type } });
    const r = (f0, f1) => ({ fuel0: f0, fuel1: f1 }), none = [r(null, null), r(null, null), r(null, null)], f = (o) => Object.keys(o).reduce((a, k) => Object.assign(a, { [k]: { v: o[k], t: T0 } }), {}), E = f({ range_km: 300, odo_km: 9000 }), p = Table.powerOf;
    is([p([], [], null), p([r(30, 29)], [], null), p([r(null, 12)], [], null), p([], [], f({ fuel_l: 20 })), p([], [], f({ fuel_pct: 40 }))], [null, 'fuel', 'fuel', 'fuel', 'fuel'], '1 nothing known; a fuel level of the trips or of BMW: it burns something');
    is(['BMB 95', 'Evro 95', 'E10', 'Super 98', 'Бензин АИ-100', 'Evro Dizel', 'Super Diesel', 'ДТ', 'ДТ-З-К5', 'Дизельное', 'B7', 'LPG', ''].map((t) => p([], [fuelP(t)], null)),
        ['petrol', 'petrol', 'petrol', 'petrol', 'petrol', 'diesel', 'diesel', 'diesel', 'diesel', 'diesel', 'diesel', 'fuel', 'fuel'], '1 ... the fuel as the receipt has it; one that is not known: it burns something');
    is([p([], [fuelP('ДТ', '2026-01-01'), fuelP('95', '2026-12-01')], null), p([], [fuelP('', '2026-12-01'), fuelP('ДТ', '2026-01-01')], null)], ['petrol', 'diesel'], '1 ... by the newest receipt that says it');
    is([p(none, [], E), p(none.slice(1), [], E), p(none, [], f({ range_km: 300 })), p(none, [], null), p(none.concat(r(5, 5)), [], E), p(none, [fuelP('')], E), p(none, [P({ services: ['oil'] })], E), p(none, [P({ services: ['spark_plugs'] })], E), p(none, [P({ services: ['brake_pads'] })], E),
        p(none, [], f({ range_km: 300, odo_km: 9000, fuel_l: 0 })), p(none, [], f({ range_km: 300, odo_km: 9000, fuel_l: 20 }))],
    ['electric', null, null, null, 'fuel', 'fuel', null, null, 'electric', 'electric', 'fuel'], '1 electric only when everything says so: a wrong word would put the oil away');
    // the records as the table reads them
    const recs = [{ id: '1-1', car: CAR, paper: paper({ odometer_km: 5 }), src: 'say', mine: { services: ['oil'] } }, { id: '2-1', car: CARB, paper: paper({}) }, { id: '3-1', car: CAR, paper: paper({ odometer_km: 7 }), mine: { odo: 7 } }, { id: '4-1', car: CAR, paper: paper({ odometer_km: 9 }), ok: { keys: ['odo 9'] } }, { id: '5-1', car: CAR, paper: paper({ odometer_km: 9 }), ok: { keys: ['odo 8'] } }];
    is(Papers.recordsOf(recs, CAR).map((x) => [x.id, x.chosen, x.sure, x.src]), [['1-1', true, false, 'say'], ['3-1', false, true, undefined], ['4-1', false, true, undefined], ['5-1', false, false, undefined]], '1 a car\'s records: the works he ticked, the mileage he typed or confirmed, by voice');
    is(Papers.dotsIn([{ start: 20, odo0: 5, end: 30, odo1: null }, { start: 1, odo0: 3, end: 2, odo1: 4 }]), [[1, 3], [2, 4], [20, 5]], '1 the odometer at the ends of the trips, by time');
    const u = paper({ kind: 'insurance', date: '2026-12-01', valid_until: '2027-11-30' });
    is([u.until, paper({ valid_until: '' }).until, paper({ valid_until: '2060-01-01' }).until, Paper.again(u, NOW).until, Paper.again(Object.assign({}, u, { until: undefined }), NOW).until], ['2027-11-30', null, null, '2027-11-30', null], '1 a paper\'s last day: kept, and kept when it is read again from the disk; an old record has none');
}

/* ======================= 2. the marks' file ======================= */

async function checkStore() {
    const root = tmpDir(), f = path.join(root, 'papers', 'marks.json'), open = async () => { const s = new RS.RepStore(root); await s.ensure(); return s; };
    const T = H.count({ today: '2026-12-16', car: { id: 'a', power: null, awd: null }, papers: [], marks: H.cleanMarks(null), bmw: null, dots: [], currency: null });
    const m = H.mark(H.cleanMarks(null), { id: hex(), rev: T.answer.rev, do: 'done', row: 'oil', date: '2026-12-01' }, { now: NOW, T, papers: [], again: () => T }).marks;
    let s = await open();
    const e = await s.marks(CAR);
    is([e.n, e.list.length, e === await s.marks(CAR), exists(f)], [0, 0, true, false], '2 no marks yet: empty ones, the same object each time, no file');
    await s.saveMarks(CAR, m);
    await s.saveMarks('constructor', m);
    await s.marks(CARB);
    s = await open();
    is([(await s.marks(CAR)).list.map((x) => [x.do, x.rows]), (await s.marks('constructor')).n, (await s.marks('valueof')).n, (await s.marks(CARB)).n], [[['done', ['oil']]], 1, 0, 0], '2 written and read again, each car its own; a car named as a member of every object has none by itself');
    is([Object.keys(readJ(f)), Object.keys(readJ(f).cars).sort()], [['v', 'cars'], [CAR, 'constructor'].sort()], '2 ... the file: v and the cars that have marks');
    fs.writeFileSync(f, JSON.stringify({ v: 1, cars: { [CAR]: Object.assign({ evil: 'x' }, m, { list: m.list.concat([{ do: 'x' }, null, 7]) }), '../x': m, [CARB]: 'x' } }));
    s = await open();
    is([(await s.marks(CAR)).list.length, 'evil' in (await s.marks(CAR)), (await s.marks('../x')).n, (await s.marks(CARB)).n], [1, false, 0, 0], '2 ... of what is in it only what fits');
    for (const [name, text] of [['not JSON', '{"v":1,'], ['of another version', '{"v":2,"cars":{}}'], ['a list', '[]'], ['cars a list', '{"v":1,"cars":[]}']]) {
        fs.rmSync(f + '.bad', { force: true });
        fs.writeFileSync(f, text);
        s = await open();
        is([(await s.marks(CAR)).n, exists(f), fs.readFileSync(f + '.bad', 'utf8')], [0, false, text], '2 marks.json ' + name + ': begun anew, the old one is kept as marks.json.bad');
    }
    // there, and not to be read now: nothing may be written over it
    fs.writeFileSync(f, Buffer.alloc(40 * 1024 * 1024, 32));
    s = await open();
    const code = (x) => x.then(() => 'done', (y) => y.code), size = fs.statSync(f).size;
    is([await code(s.marks(CAR)), await code(s.saveMarks(CAR, m)), fs.statSync(f).size === size, exists(f)], ['too_big', 'too_big', true, true], '2 one that is too long: an error, and nothing is written over it');
    if (!ROOT_USER) {
        fs.writeFileSync(f, JSON.stringify({ v: 1, cars: { [CAR]: m } }));
        fs.chmodSync(f, 0);
        s = await open();
        const bad = [await code(s.marks(CAR)), await code(s.saveMarks(CAR, H.cleanMarks(null)))];
        fs.chmodSync(f, 0o600);
        is([bad, (await s.marks(CAR)).n], [['EACCES', 'EACCES'], 1], '2 one that cannot be opened: an error, and there again once it can');
    }
    is([RS.QUEUE_RE.test('health-' + CAR + '-0.json'), RS.QUEUE_RE.test('health-../x.json')], [true, false], '2 the queue takes a reminder\'s name');
}

/* ======================= 3. the app's requests ======================= */

async function checkApi() {
    await begin();
    await phone();
    let r = await app('health');
    is([r.status, r.json.head, r.json.rows.every((x) => x.state === 'none'), (await app('health/mark', { id: hex(), rev: 0, do: 'done', row: 'oil', date: '2026-12-01' })).status], [200, 'Пока пусто: пришлите чек или заказ-наряд, или отметьте сами', true, 404], '3 no car yet: an empty table; a mark has no car to go to (404 no_reports)');
    await two();
    r = await app('health');
    is([r.status, r.headers['content-type'], r.headers['cache-control'], r.json.car, r.json.rev, r.json.today, r.json.odo, r.json.counts], [200, 'application/json; charset=utf-8', 'private, no-store', CAR, 0, '2026-12-16', { km: 41000, date: '2026-12-15', src: 'trips' }, { due: 0, soon: 0 }], '3 the table: the car, the day by RECV_TZ, the odometer of the trips');
    is([(await table(CARB)).car, (await table('../etc')).car, (await table('nobody')).car], [CAR, CAR, CAR], '3 ... of a car that is not there: the one that drove last');
    is([(await app('health', undefined, { authorization: 'Bearer x' })).status, (await app('health/mark', {}, { authorization: 'Bearer x' })).status, (await app('health/mark')).status, (await app('health', {})).status], [401, 401, 405, 405], '3 without a phone\'s key 401, by another method 405');

    // a mark
    const id = hex(), body = { id, rev: 0, do: 'done', row: 'brake_fluid', date: '2026-12-01' }, a = await app('health/mark', body);
    is([a.status, a.json.ok, a.json.mark, a.json.rev, a.json.health.rev, rowOf(a.json.health, 'brake_fluid').last.text, rowOf(a.json.health, 'brake_fluid').last.km], [201, true, id, 1, 1, '01.12.2026 · ≈40 010 км', 40009], '3 a mark: 201 with the new table, the mileage by the trips of that day');
    is([marksOf().list.map((x) => [x.id, x.do, x.rows]), fs.statSync(file('papers', 'marks.json')).mode & 0o777], [[[id, 'done', ['brake_fluid']]], fs.statSync(file('papers', 'marks.json')).mode & 0o777], '3 ... it is on the disk');
    const b = await app('health/mark', body);
    is([b.status, b.json.known, b.json.rev, marksOf().list.length], [200, true, 1, 1], '3 the same one again (its answer was lost): 200, nothing twice');
    const both = await Promise.all([hex(), hex()].map((x, i) => app('health/mark', { id: x, rev: 1, do: 'done', row: i ? 'wipers' : 'battery', date: '2026-12-02' })));
    is([both.map((x) => x.status), marksOf().list.length, both.map((x) => x.json.rev).sort()], [[201, 201], 3, [2, 3]], '3 two at once: both are kept');
    const c = await app('health/mark', { id: hex(), rev: 1, do: 'done', row: 'wipers', date: '2026-12-03' });
    is([c.status, c.json.error, c.json.retry, c.json.health.rev, marksOf().list.length], [409, 'changed', 'never', 3, 3], '3 the same row changed since he looked: 409 with the table as it is, nothing is written');
    await again();
    is([(await table()).rev, rowOf(await table(), 'battery').last.text], [3, '02.12.2026 · ≈40 080 км'], '3 all there after a restart');
    is((await mark({ do: 'undo', of: id })).json.health.rows.find((x) => x.id === 'brake_fluid').state, 'none', '3 ... and taken back');

    // refusals
    const no = async (o, h) => { const x = await app('health/mark', o, h); return [x.status, x.json.error, x.json.retry]; }, was = fs.readFileSync(file('papers', 'marks.json'), 'utf8'), rev = (await table()).rev;
    is([await no('{'), await no('null'), await no('[]'), await no({}), await no({ id: 'x', rev, do: 'done', row: 'oil' }), await no({ id: hex(), rev, do: 'constructor', row: 'oil' })], new Array(6).fill([400, 'bad_mark', 'never']), '3 no such mark: 400 bad_mark');
    is([await no({ id: hex(), rev, do: 'done', row: 'toString', date: '2026-12-01' }), await no({ id: hex(), rev, do: 'done', row: 'oil', paper: '1-1' }), await no({ id: hex(), rev, do: 'undo', of: hex() })], [[404, 'no_row', 'never'], [404, 'no_paper', 'never'], [404, 'no_mark', 'never']], '3 ... no such row, paper, mark: 404');
    r = await app('health/mark', { id: hex(), rev, do: 'done', row: 'oil', date: '2027-01-01' });
    is([r.status, r.json.error, r.json.field, r.json.text], [422, 'bad_value', 'date', 'Эта дата ещё не наступила'], '3 ... a value that cannot be: 422 with the field and a word for it');
    is([await no({ id: hex(), rev, do: 'done', row: 'oil', date: '2026-12-01', x: 'x'.repeat(5000) }), await no('id=1', { 'content-type': 'application/x-www-form-urlencoded' })], [[413, 'too_large', 'never'], [415, 'bad_content_type', 'never']], '3 ... over 4096 bytes, no JSON');
    r = await app('health/mark?car=nobody', { id: hex(), rev, do: 'done', row: 'oil', date: '2026-12-01' });
    is([r.status, r.json.error, r.json.retry, fs.readFileSync(file('papers', 'marks.json'), 'utf8') === was], [404, 'no_reports', 'later', true], '3 ... for a car that is not there: 404, never another car\'s; none of these changed the file');
    // the disk
    if (!ROOT_USER) {
        fs.chmodSync(file('papers'), 0o500);
        fs.chmodSync(file('reports', 'tmp'), 0o500);
        const bad = await no({ id: hex(), rev, do: 'done', row: 'oil', date: '2026-12-01' }), t = await table();
        fs.chmodSync(file('papers'), 0o700);
        fs.chmodSync(file('reports', 'tmp'), 0o700);
        is([bad[0] >= 500, bad[2], t.rev, rowOf(t, 'oil').state, (await mark({ do: 'done', row: 'oil', date: '2026-12-01' })).status], [true, 'backoff', rev, 'none', 201], '3 a disk that takes nothing: an error to try again, and the table does not have it either');
    }
    // the pace
    await again({}, { appChanges: 3 });
    const got = [];
    for (let i = 0; i < 4; i++) got.push((await no({ id: hex(), rev: 1000, do: 'hide', row: 'oil', on: i % 2 === 0 })).slice(0, 2).join(' '));
    is(got.slice(3), ['429 busy'], '3 more than so many changes a minute: 429 busy');
    NOW += 61000;
    is((await no({ id: hex(), rev: 1000, do: 'hide', row: 'oil', on: false }))[0], 201, '3 ... a minute later again');

    // two cars
    await begin();
    await two();
    await phone();
    await drive(T0 - 2 * DAY, [500, 520], { car: CARB });
    await sweep();
    await mark({ do: 'done', row: 'oil', date: '2026-12-10' }, CARB);
    is([rowOf(await table(CARB), 'oil').state !== 'none', rowOf(await table(), 'oil').state, (await table(CARB)).odo.km, Object.keys(readJ(file('papers', 'marks.json')).cars)], [true, 'none', 520, [CARB]], '3 two cars: each its own table and marks');
    // the phone's own table is that of the car that drove last: what it marks without naming a car goes there, whoever drives meanwhile
    const t0 = await table(), m0 = await app('health/mark', { id: hex(), rev: t0.rev, do: 'done', row: 'brake_fluid', date: '2026-12-10' }), c0 = await app('car/card', { id: hex(), rev: t0.card.rev, set: { gear: 'auto' } });
    is([t0.car, m0.status, m0.json.health && m0.json.health.car, c0.status, c0.json.health && c0.json.health.car, rowOf(await table(CARB), 'brake_fluid').state], [CAR, 201, CAR, 201, CAR, 'none'], '3 ... without a car: into the table that the phone was given last');
    await drive(NOW - HOUR, [520, 530], { car: CARB });
    await sweep();
    const m1 = await app('health/mark', { id: hex(), rev: m0.json.rev, do: 'done', row: 'battery', date: '2026-12-11' });
    is([m1.status, m1.json.health && m1.json.health.car, (await table()).car, rowOf(await table(CARB), 'battery').state], [201, CAR, CARB, 'none'], '3 ... also when the other one drove since: it goes by what he sees');
    is((await app('health/mark', { id: hex(), rev: 999, do: 'done', row: 'battery', date: '2026-12-11' })).json.field, 'car', '3 ... not with a number that this table never had');
    await phone();             // one that has asked for no table yet
    const whose = fs.readFileSync(file('papers', 'marks.json'), 'utf8'), lost = [await app('health/mark', { id: hex(), rev: 0, do: 'done', row: 'battery', date: '2026-12-10' }), await app('car/card', { id: hex(), rev: 0, set: { gear: 'auto' } })];
    is([lost.map((x) => [x.status, x.json.error, x.json.field, x.json.retry, /Машин/.test(x.json.text)]), fs.readFileSync(file('papers', 'marks.json'), 'utf8') === whose], [Array(2).fill([422, 'bad_value', 'car', 'never', true]), true],
        '3 ... a mark or a card that names no car is given to none of the two');
}

/* ======================= 4. the line of a paper's answer ======================= */

async function checkLine() {
    await begin();
    await two();
    await phone();
    const n = await send(oilOf('2026-12-01', 40000)), t = told(n), said = 'Обновил: масло. Дальше: масло обычно через 9 000 км или до 01.12.2027';
    ok(t.indexOf('\n\n' + said + '\n\nНе так? Ответьте') > 0, '4 a paper: what it changed in the table, above «Не так?»', t);
    is([recOf(n).table, (await paperOf(n + '-1')).table], [said, said], '4 ... kept in its record, and with the paper in the app');
    const ins = await send(paper({ kind: 'other', title: 'Коврики', date: '2026-12-02', total: 30 }));
    is([/\n\n/.test(told(ins).split('\n\nНе так?')[0]), 'table' in recOf(ins)], [false, false], '4 a paper that changes nothing there: no line');
    // corrected in words, then in the app
    const c = await send(oilOf('2026-12-08', 40500), { of: n, note: 'дата 8 декабря' });
    ok(/\n\nОбновил: масло\. Дальше: масло обычно через 9 500 км или до 08\.12\.2027\n/.test(told(c)) && /08\.12\.2027/.test(recOf(n).table), '4 a correction: the line of what it changed', told(c));
    const p = await paperOf(n + '-1'), s = await app('paper/set', { id: p.id, rev: p.rev, set: { date: '2026-12-10' } });
    ok(s.status === 200 && /до 10\.12\.2027/.test(s.json.health) && s.json.paper.table === s.json.health && recOf(n).table === s.json.health, '4 set by hand: `health` of the answer, and the record', s.json);
    const s2 = await app('paper/set', { id: p.id, rev: s.json.paper.rev, set: { seller: 'Drugi' } });
    is([s2.status, s2.json.health, 'table' in recOf(n), s2.json.paper.table], [200, null, false, null], '4 ... a change that does not touch the table: null, and the old line goes');
    const bad = await app('paper/set', { id: p.id, rev: s2.json.paper.rev, set: { date: 'x' } });
    is([bad.status, 'health' in bad.json], [422, false], '4 ... a refusal has no such member');
    // deleted: in the app, in Telegram, on the site
    const older = await send(oilOf('2026-12-01', 40000)), d = await app('paper/delete', { id: p.id });
    ok(d.status === 200 && /01\.12\.2026/.test(d.json.health) && rowOf(await table(), 'oil').last.date === '2026-12-01', '4 deleted in the app: what the table goes back to', d.json);
    is([(await app('paper/delete', { id: p.id })).json, (await app('paper/delete', { id: '7-1' })).status], [{ ok: true, health: null }, 200], '4 ... once more: nothing changed');
    const del = await send([], { of: older, del: true, note: 'удали', result: null });
    ok(told(del) === 'Удалил\nПересчитал: масло (больше нет данных)', '4 «удали»: the same in the answer', told(del));
    is(rowOf(await table(), 'oil').state, 'none', '4 ... and the row is empty again');
    // several papers of one photo: one line
    const m = await send([oilOf('2026-12-01', 40000), paper({ date: '2026-12-01', odometer_km: 40000, services: ['brake_fluid'], items: [work('Замена тормозной жидкости')] })]);
    ok(/^Обновил: масло, тормозная жидкость\. /.test(recOf(m).table) && !('table' in recOf(m, 2)) && told(m).split(recOf(m).table).length === 2, '4 two papers of one photo: one line for both, with the first', [recOf(m).table, told(m)]);
    // a long paper and its line stay within a message of Telegram
    const big = await send(oilOf('2026-12-12', 40800, { items: [work('Замена масла и фильтра')].concat(Array.from({ length: 60 }, () => work('я'.repeat(120), 1000))) }));
    ok(told(big).length <= 4000 && told(big).indexOf(recOf(big).table) > 0 && /«удали»/.test(told(big)), '4 a long paper: at most 4000 characters, with the line', told(big).length);
    // a table that cannot be counted holds no paper up
    if (!ROOT_USER) {
        await again();
        await app('papers');
        fs.writeFileSync(file('papers', 'marks.json'), '{}');
        fs.chmodSync(file('papers', 'marks.json'), 0);
        await again();
        const x = await send(oilOf('2026-12-14', 40950)), y = await app('paper/set', { id: x + '-1', rev: (await paperOf(x + '-1')).rev, set: { total: 121 } }), t2 = await app('health'), car = await RC.get(srv, '/ui/api/car'), old = await RC.get(srv, '/car');
        fs.chmodSync(file('papers', 'marks.json'), 0o600);
        is([/Заказ-наряд/.test(told(x) || ''), 'table' in recOf(x), y.status, y.json.health, t2.status >= 500, car.status, old.status, /Обслуживание/.test(old.text)], [true, false, 200, null, true, 200, 200, true], '4 marks that cannot be read: the paper is filed and answered without a line, «Состояние» opens, only the table is an error');
    }
}

/* ======================= 5. the oil, BMW, the odometer ======================= */

async function checkSame() {
    await begin();
    await two();
    await phone();
    const service = async () => (await RC.get(srv, '/ui/api/car')).json.service, st = async () => (await app('state')).json;
    await mark({ do: 'done', row: 'oil', date: '2026-12-05', km: 40200 });
    const o = (await service()).oil;
    is([o.dateText, o.odo, o.ago, o.next, (await service()).last], ['05.12.2026', '40 200 км', '800 км и 11 дней назад', null, []], '5 an oil change that only a mark knows: «Обслуживание» has it; our default interval is no term there');
    ok(JSON.stringify(await st()).indexOf('800 км') > 0, '5 ... the app\'s first screen too', await st());
    await send(oilOf('2026-12-10', 40500, { next_service: { km: 41800, date: '2027-12-10' } }));
    const s = (await service()).oil, r = rowOf(await table(), 'oil');
    is([s.next, s.left, s.leftDays, r.next.leftKm, r.next.leftDays, r.state, r.next.by], ['41 800 км или 10.12.2027', '800 км', 359, 800, 359, 'soon', 'paper'], '5 a paper after it: both take its term');
    await mark({ do: 'hide', row: 'oil', on: true });
    is([(await service()) && (await service()).oil, (await table()).hidden.map((x) => x.id)], [null, ['oil']], '5 the row put away: not in «Обслуживание» either');
    await mark({ do: 'hide', row: 'oil', on: false });

    // BMW
    bmwSays({ odo_km: 41050, cbs: [{ id: 7, code: 'brake_fluid', ym: 202701, km: null, status: 'OK' }, { id: 9, code: null, ym: 202612, km: 1, status: 'OVERDUE' }, { id: 1, code: 'pads_rear', ym: null, km: 900, status: 'PENDING', title: 'TitleCanary' }] });
    const t = await table(), fl = rowOf(t, 'brake_fluid'), rear = rowOf(t, 'pads_rear');
    is([t.odo, fl.next.by, fl.next.date, fl.state, rear.next.by, rear.next.leftKm, rear.state, JSON.stringify(t).indexOf('TitleCanary')], [{ km: 41050, date: '2026-12-16', src: 'bmw' }, 'bmw', '2027-01-31', 'ok', 'bmw', 900, 'soon', -1], '5 BMW\'s services one by one: each the term of its row; its odometer is newer than the trips\'');
    put({ v: 1, at: NOW, polled: NOW, f: 'x' }, 'cardata', 'out', 'state.json');
    is([(await table()).odo.src, rowOf(await table(), 'pads_rear').state], ['trips', 'none'], '5 ... a broken file of the helper: the table without BMW');
    // of the car that drove last alone
    bmwSays({ odo_km: 41050 });
    await drive(T0 - 3 * DAY, [500, 520], { car: CARB });
    await sweep();
    is([(await table(CARB)).odo, (await table()).odo.src], [{ km: 520, date: '2026-12-13', src: 'trips' }, 'bmw'], '5 ... BMW\'s word goes to the car that drove last, not to another');

    // a mileage unlike the car, confirmed
    await begin();
    await two();
    await phone();
    const n = await send(oilOf('2026-12-01', 34000)), id = n + '-1', q = async () => { const l = rowOf(await table(), 'oil').last; return [l.km, l.kmEst]; }, q0 = await q();
    await app('paper/ok', { ids: [id] });
    is([q0, await q()], [[40009, true], [34000, false]], '5 a mileage that is unlike the car counts by the trips, until he says that it is right');
}

/* ======================= 6. the pages ======================= */

async function checkPages() {
    await begin();
    const none = await RC.get(srv, '/car/health');
    is([none.status, /Пока пусто/.test(none.text), /<a href="\/car\/health">Техсостояние<\/a>/.test((await RC.get(srv, '/car')).text)], [200, true, true], '6 no car yet: the old page and the way to it are there');
    await two();
    await phone();
    await send(oilOf('2026-12-10', 40500, { seller: '<b>Evil</b> & Co', next_service: { km: 41100, date: '' } }));
    await send(paper({ kind: 'service', date: '2026-12-09', odometer_km: 40480, services: ['brake_pads'], items: [work('Замена колодок <script>x</script>')] }));
    const j = await RC.get(srv, '/ui/api/health'), a = await app('health');
    is([j.status, JSON.stringify(Object.assign({}, j.json, { cars: undefined, counting: undefined })) === JSON.stringify(a.json), j.json.cars, j.json.counting], [200, true, [CAR], 0], '6 /ui/api/health: the app\'s answer, the cars, and how many trips are still being counted');
    is([(await RC.get(srv, '/ui/api/health', { auth: null })).status, (await RC.request(srv, { path: '/ui/api/health' })).status], [(await RC.get(srv, '/ui/api/car', { auth: null })).status, 401], '6 ... behind the login');
    const p = (await RC.get(srv, '/car/health')).text;
    ok(p.indexOf('<h1>Техсостояние</h1>') > 0 && /<td>Масло и фильтр/.test(p) && p.indexOf('&lt;b&gt;Evil&lt;/b&gt; &amp; Co') > 0 && p.indexOf('<b>Evil') < 0 && p.indexOf('<script>x') < 0, '6 the old page: the rows, the history; markup of a paper is text', p.slice(p.indexOf('<main>'), p.indexOf('<main>') + 900));
    ok(/Нет данных: /.test(p) && /Ответить можно в приложении/.test(p) && />скоро</.test(p), '6 ... what is not known in one line, the question, the word of the state', p.slice(-1500));
    await send(paper({ kind: 'service', date: '2020-01-01', odometer_km: 1000, services: ['coolant'], items: [work('Замена антифриза')] }));
    const u = (await RC.get(srv, '/car/health')).text;
    ok(/<td>Антифриз<\/td><td>01\.01\.2020[^]*?<\/td><td>по обычному сроку срок вышел[^]*?<\/td><td>пора<\/td>/.test(u), '6 ... our default: «обычно», and not in the colour of a warning', u.slice(u.indexOf('Антифриз') - 30, u.indexOf('Антифриз') + 500));
    const car = (await RC.get(srv, '/car')).text, a2 = await app('health');
    ok(car.indexOf('<a href="/car/health?car=' + CAR + '">Техсостояние</a>: ' + a2.json.head) > 0 && a2.json.head.length > 5, '6 «Состояние» leads there with the head line', a.json.head);
    is([(await RC.get(srv, '/car/health/x')).status, (await RC.formPost(srv, '/car/health', {})).status >= 400], [404, true], '6 nothing under it, and nothing to send to it');
    ok(!/<script|onclick|style=/.test(p.slice(p.indexOf('<main>'), p.indexOf('</main>'))), '6 ... no script in it');
    // the new page's source: the words that the answers do not bring
    const src = fs.readFileSync(path.join(ROOT, 'server', 'web', 'src', 'pages', 'car-health.tsx'), 'utf8');
    ok(/Нет данных/.test(src) && /r\.next\?\.by !== 'usual'/.test(src) && /'обычно '/.test(src) && !/просрочен/i.test(src), '6 the new page: what is not known is folded; our default is told apart and never «просрочено»');
}

/* ======================= 7. reminders ======================= */

const inBox = () => queue(/^health-/);
async function checkRemind() {
    // due by its paper from the start
    const due = () => oilOf('2026-12-01', 40000, { next_service: { km: 40800, date: '' } });
    await begin();
    await two();
    await phone();
    await sweep();
    is([inBox(), exists(file('papers', 'marks.json'))], [[], false], '7 nothing is due: no message, no file');
    await send(due());
    await sweep();
    const box = inBox(), m = readJ(file('tg', 'queue', box[0]));
    is([box, m.id, m.kind, m.silent, m.created], [['health-' + CAR + '-0.json'], 'health-' + CAR + '-0', 'health', false, NOW], '7 a work that is due: one message in the queue');
    ok(/^🔧 Техсостояние\n.*[Мм]асло/.test(m.text) && m.text.endsWith('\nhttps://' + DOMAIN + '/car/health'), '7 ... its words, the page behind the link', m.text);
    is([marksOf().told.length, marksOf().n], [1, 0], '7 ... remembered beside the marks');
    for (let i = 0; i < 3; i++) await sweep(3 * HOUR);
    await again();
    await sweep(20 * HOUR);
    is([inBox().length, marksOf().told.length], [1, 1], '7 ... once: not in the next sweeps, nor after a restart');
    is([(await table()).counts.due, readJ(file('papers', 'marks.json')).cars[CAR].list.length], [1, 0], '7 ... the badge stays');
    // the bridge has sent it, the file is gone, and we crashed before the marks were saved
    fs.rmSync(file('tg', 'queue', box[0]));
    put({ v: 1, sent: [{ id: m.id, at: NOW, ok: true, code: 200 }] }, 'tg', 'out', 'sent.json');
    fs.rmSync(file('papers', 'marks.json'));
    await again();
    await sweep(20 * MIN);
    is([inBox(), marksOf().told.length], [[], 1], '7 a crash after the message was filed: found among those that went, not sent again');
    // done, and due again: a new message
    await mark({ do: 'done', row: 'oil', date: '2026-12-15', km: 40990 });
    await mark({ do: 'interval', row: 'oil', km: 500, months: null });
    NOW = T0 + 2 * DAY;
    await drive(NOW - HOUR, [41000, 41600]);
    await sweep();
    is([inBox().length, inBox()[0] !== m.id + '.json', marksOf().told.length], [1, true, 2], '7 done, and due once more: another message with another name');

    // the bridge gave the message up: its server stood for over a day
    await begin();
    await two();
    await send(due());
    await sweep();
    const first = inBox()[0], idOf = (f) => f.replace(/\.json$/, ''), gone = (l) => put({ v: 1, sent: l.map(([f, code]) => ({ id: idOf(f), at: NOW, ok: false, code })) }, 'tg', 'out', 'sent.json');
    fs.rmSync(file('tg', 'queue', first));
    for (const code of ['bad', 400, 403]) { gone([[first, code]]); await sweep(HOUR); }
    is([inBox(), marksOf().told.length], [[], 1], '7 Telegram refused it: not tried for ever');
    gone([[first, 'expired']]);
    await sweep(HOUR);
    const second = inBox();
    is([second.length, second[0] !== first, readJ(file('tg', 'queue', second[0])).text === m.text, marksOf().told.map((t) => t.lost === true)], [1, true, true, [true, false]], '7 dropped as too old: it goes once more, under another name');
    await sweep(HOUR);
    await again();
    await sweep(HOUR);
    is([inBox(), marksOf().told.length], [second, 2], '7 ... once, also after a restart');
    fs.rmSync(file('tg', 'queue', second[0]));
    put({ v: 1, sent: [{ id: idOf(first), at: NOW, ok: false, code: 'expired' }, { id: idOf(second[0]), at: NOW, ok: true, code: 200 }] }, 'tg', 'out', 'sent.json');
    await sweep(HOUR);
    is([inBox(), marksOf().told.length], [[], 2], '7 ... and that one arrived: quiet');

    // when and to whom
    await begin();
    await two();
    await send(due());
    NOW = Date.UTC(2026, 11, 16, 22, 0);
    await sweep();
    const night = inBox().length;
    NOW = Date.UTC(2026, 11, 17, 11, 0);
    fs.rmSync(file('tg', 'out', 'chat.json'));
    await sweep();
    const noChat = [inBox().length, exists(file('papers', 'marks.json'))];
    bridge({ on: false });
    chat();
    NOW += MIN; await srv.hook.sweep();
    const off = [inBox().length, exists(file('papers', 'marks.json'))];
    await sweep();
    is([night, noChat, off, inBox().length], [0, [0, false], [0, false], 1], '7 not at night; without a chat or with the bridge off nothing is noted either, and it goes once there is somebody to tell');
    await begin({ RECV_HEALTH_REMIND: 'off' });
    await two();
    await send(due());
    await sweep();
    is([inBox(), exists(file('papers', 'marks.json')), (await (async () => { await phone(); return table(); })()).counts.due], [[], false, 1], '7 RECV_HEALTH_REMIND=off: no message, the table is the same');
    const e = await R.start({ env: RC.envFor(tmpDir(), { RECV_HEALTH_REMIND: 'maybe' }), sink: () => {}, over: {} }).then(async (s) => { await s.close(); return null; }, (x) => x);
    ok(e && /RECV_HEALTH_REMIND/.test(e.message), '7 ... another word: the receiver does not start and says why', e && e.message);

    // a second car: only when he has marked something of it, and named in the message
    await begin();
    await two();
    await phone();
    await drive(T0 - 2 * DAY, [500, 520], { car: CARB });
    await sweep();
    await mark({ do: 'done', row: 'oil', date: '2026-12-14', km: 100, next: { km: 400, date: null } }, CARB);
    await sweep();
    const b = inBox(), mb = readJ(file('tg', 'queue', b[0])) || {};
    ok(b.length === 1 && b[0] === 'health-' + CARB + '-0.json' && mb.text.indexOf('🔧 ' + CARB + ' · Техсостояние\n') === 0 && mb.text.endsWith('/car/health?car=' + CARB), '7 another car that he has marked something of: its message names it', [b, mb.text]);
    // the queue cannot be written: nothing is remembered as told
    if (!ROOT_USER) {
        await begin();
        await two();
        await send(due());
        fs.chmodSync(file('tg', 'queue'), 0o500);
        await sweep();
        const none = exists(file('papers', 'marks.json'));
        fs.chmodSync(file('tg', 'queue'), 0o700);
        await sweep();
        is([none, inBox().length], [false, 1], '7 a queue that takes nothing: not noted as told, it goes later');
    }
}

/* ======================= 8. papers of a receiver without the table ======================= */

async function checkOld() {
    await begin();
    await two();
    const n = await send(oilOf('2026-12-01', 40000)), k = await send(paper({ kind: 'insurance', title: 'Полис', date: '2026-01-10' }));
    await srv.close();
    // as 0.42.0 leaves them: no last day, no line, neither in our list nor in the bridge's
    const strip = (list) => list.map((x) => { const y = JSON.parse(JSON.stringify(x)); delete y.table; [y.paper, y.read].concat(y.result || []).filter(Boolean).forEach((p) => { delete p.until; }); return y; });
    const ix = index();
    ix.papers = strip(ix.papers);
    put(ix, 'papers', 'index.json');
    jobs = strip(jobs);
    put({ v: 1, spent: { 202612: 1.2 }, papers: jobs }, 'tg', 'out', 'papers.json');
    fs.rmSync(file('tg', 'in'), { recursive: true, force: true });
    const files = () => ['papers/index.json', 'tg/out/papers.json'].map((f) => { const s = fs.statSync(file(f)); return [s.ino, s.mtimeMs, fs.readFileSync(file(f), 'utf8')]; }), was = files(), box = queue(/./);
    await start();
    await sweep(); await srv.hook.priceLook(); await sweep(HOUR);
    await phone();
    const t = await table();
    is([JSON.stringify(files()) === JSON.stringify(was), queue(/^paper-/), rowOf(t, 'oil').last.date, rowOf(t, 'insurance').last.date], [true, box.filter((f) => /^paper-/.test(f)), '2026-12-01', '2026-01-10'], '8 papers read before the table was there: in it at once, not one byte of them changes, no answer goes out again');
    is([exists(file('tg', 'in', 'uploads')), ((readJ(file('tg', 'in', 'papers.json')) || {}).seen || 0) >= k], [false, true], '8 ... nothing is handed to the bridge to be read, and the jobs count as seen');
    const p = await paperOf(k + '-1'), s = await app('paper/set', { id: p.id, rev: p.rev, set: { until: '2027-01-09' } });
    is([p.edit.until, p.until, s.status, s.json.paper.edit.until, s.json.paper.until, recOf(k).read && 'until' in recOf(k).read, recOf(n).paper.until, rowOf(await table(), 'insurance').next.date], [null, null, 200, '2027-01-09', '09.01.2027', recOf(k).read && 'until' in recOf(k).read, undefined, '2027-01-09'], '8 ... the last day of one of them can be typed');
}

/** A server that is put back to 0.42.0 reads the same files: works it has no word for would break its answer to the phone app. */
async function checkBack() {
    await begin();
    await two();
    await phone();
    const n = await send(paper({ date: '2026-12-01', odometer_km: 40000, services: ['transfer_oil', 'oil', 'axle_oil'], items: [work('Замена масла в моторе, раздатке и редукторе')] })), v = await send(paper({ kind: 'road', title: 'Виньетка', date: '2026-12-10', services: ['vignette'], valid_until: '2026-12-31' })), o = await send(oilOf('2026-11-01', 39000));
    await app('paper/set', { id: v + '-1', rev: (await paperOf(v + '-1')).rev, set: { services: ['vignette', 'wash'] } });
    const p = await send(paper({ kind: 'insurance', title: 'Полис', date: '2026-01-10', total: 120, currency: 'EUR', valid_until: '2027-01-09' })), q = await send(paper({ title: 'Мойка и виньетка', date: '2026-12-11', services: ['wash', 'vignette'] }));
    await app('paper/set', { id: p + '-1', rev: (await paperOf(p + '-1')).rev, set: { services: ['insurance', 'registration'], until: '2027-10-10' } });
    await app('paper/set', { id: q + '-1', rev: (await paperOf(q + '-1')).rev, set: { services: ['wash'] } });
    const all = async () => (await app('papers')).json.papers.map((x) => x.edit.services), was = await all(), r = recOf(n), w = recOf(v);
    is([r.paper.services, r.paper.works, w.paper.services, w.paper.works, w.mine.services, 'works' in recOf(o).paper], [['oil'], ['transfer_oil', 'oil', 'axle_oil'], ['wash'], ['vignette', 'wash'], ['wash'], false], '8 on the disk `services` has the works that 0.42.0 knows, the whole list stands beside it');
    await again();
    is([await all(), JSON.stringify(await app('papers')).indexOf('works'), rowOf(await table(), 'transfer_oil').state !== 'none', rowOf(await table(), 'vignette').next.date], [was, -1, true, '2026-12-31'], '8 ... and is read again as it was');
    await srv.close();
    // 0.42.0 makes a corrected record of the reading and of those of his values that it knows: { ...read, ...mine } without `until`, `works` as they were read
    const ix = index(), by042 = (id, set) => {
        const y = ix.papers.find((z) => z.id === id), read = y.read || y.paper, mine = Object.assign({}, y.mine, set), known = Object.assign({}, mine);
        ['until', 'works'].forEach((k) => { delete known[k]; });
        return Object.assign(y, { read, mine, paper: Object.assign({}, read, known) });
    };
    by042(n + '-1', { services: ['oil', 'tyres'] });
    by042(v + '-1', { services: [] });
    by042(p + '-1', { total: 130 });
    by042(q + '-1', { total: 20 });
    by042(o + '-1', { services: ['oil', 'wash'] });
    put(ix, 'papers', 'index.json');
    await start();
    const sv = async (...ids) => { const a = []; for (const id of ids) a.push((await paperOf(id + '-1')).edit.services); return a; };
    is(await sv(n, v, o), [['transfer_oil', 'oil', 'axle_oil', 'tyres'], ['vignette'], ['oil', 'wash']], '8 ... works that he ticked or took off under 0.42.0 are so, those that it could not show him stay');
    const pol = await paperOf(p + '-1');
    is([pol.edit.services, pol.edit.until, pol.total, rowOf(await table(), 'insurance').next.date, (await paperOf(q + '-1')).edit.services], [['insurance', 'registration'], '2027-10-10', '130 €', '2027-10-10', ['wash']], '8 ... another value corrected there: the last day and the works that he typed before stay, one that he took off before stays off');
    await srv.close();
    const iy = index(), bad = iy.papers.find((y) => y.id === v + '-1');
    bad.mine.works = [7, 'toString', null];
    put(iy, 'papers', 'index.json');
    await start();
    is(await sv(v), [[]], '8 ... what is no list of ours is nothing');
}

/* ======================= 9. the log, and the time ======================= */

async function checkSpeed() {
    await begin();
    await two();
    await phone();
    const T = srv.hook.table, one = await T.count(CAR);
    is([one === await T.count(CAR), one === (await T.count(CARB))], [true, false], '9 counted once: the same table until something changes');
    NOW += DAY;
    const next = await T.count(CAR);
    await drive(NOW - HOUR, [41000, 41050]);
    await sweep();
    const trips = await T.count(CAR);
    bmwSays({ odo_km: 41060 });
    const bmw = await T.count(CAR);
    is([next.answer.today, trips.answer.odo.km, bmw.answer.odo.km], ['2026-12-17', 41050, 41060], '9 ... a new day, a trip, BMW\'s word: counted anew');
    // many papers: a line needs the table twice
    const list = Array.from({ length: 300 }, (x, i) => ({ id: (1.6e12 + i) + '-1', car: CAR, paper: oilOf(new Date(Date.UTC(2010, 0, 1) + i * 20 * DAY).toISOString().slice(0, 10), null) })), t0 = Date.now(), l = await T.line(list, list.slice(1)), ms = Date.now() - t0;
    ok(ms < 4000, '9 before and after a change with 300 papers: well under a second on a quiet machine', ms + ' ms');
    if (VERBOSE) console.log('     300 papers, before and after: ' + ms + ' ms, ' + JSON.stringify(l));
}

/* ======================= 10. what is said, the faults, the table ======================= */

const PADS = '41:480A11';
/** The helper with BMW connected and this fault memory. */
function memory(list, t) {
    const at = t === undefined ? NOW - HOUR : t;
    put({ v: 1, at: NOW, state: 'on', why: null, code: null, lost_n: 0, applied: { connect_n: 0, disconnect_n: 0, refresh_n: 0 }, api: { ok: at, try: at, next: NOW + HOUR, every_s: 2160, rest: null, used: 9, hand: 3 }, stream: { state: 'off' } }, 'cardata', 'out', 'status.json');
    bmwSays({ odo_km: 41050, dtc_n: list.length }, at);
    put({ v: 1, at, n: list.length, whole: true, car: 'ab'.repeat(8), list: list.map((k) => [Number(k.split(':')[0]), k.split(':')[1]]) }, 'cardata', 'out', 'faults.json');
}

async function checkTogether() {
    await begin();
    await two();
    await phone();
    const listOf = async () => (await app('faults')).json, pads = async () => { const t = await table(), r = rowOf(t, 'pads_front'), f = await listOf(), x = f.items.find((i) => i.id === PADS); return [r.state, x.care, (await app('state')).json.bmw.faults_care, t.head]; };
    memory(['24:CF3999'], T0 - 2 * HOUR);
    await sweep();
    NOW += HOUR;
    // (the helper writes its values and the list one after the other: a table counted in between is counted again)
    bmwSays({ odo_km: 41050, dtc_n: 2 }, NOW - 10 * MIN);
    await table();
    memory(['24:CF3999', PADS], NOW - 10 * MIN);
    const p0 = await pads();
    is(p0.slice(0, 3), ['soon', 'soon', 'soon'], '10 the car asks for new pads: «скоро» in the table, «не откладывать» in the list and on the first screen');
    ok(/передние колодки/.test(p0[3]) && !/Ничего не просрочено/.test(p0[3]), '10 ... and the head of the table names them', p0[3]);
    ok(/В памяти машины запись: датчик износа/.test(rowOf(await table(), 'pads_front').notes[0]) && /В памяти машины запись/.test((await RC.get(srv, '/car/health')).text), '10 ... with the reason, on the old page too', rowOf(await table(), 'pads_front').notes);

    // he says that he changed them: the bridge has read it
    bridge({ papers: { on: true, why: null, month_usd: 1, limit_usd: 10, month_n: 3, say: true } });
    const id = hex(), r = await app('say', { id, text: 'поменял передние колодки, 9000', at: NOW, tz: 'Europe/Belgrade' });
    NOW += 2000;
    const n = await send(paper({ title: 'Передние колодки', date: '2026-12-16', total: 90, services: ['brake_pads'], items: [work('Замена передних колодок')] }), { up: id, say: true, pages: [], u: [], line: 'Записал: передние колодки, 90 €', notes: [], heard: null, day: '2026-12-16' });
    const rec = (await app('papers')).json.papers.find((x) => x.said === id);
    is([r.status, rec && rec.id, rec && rec.line, rec && /^Обновил: передние колодки/.test(rec.table)], [201, n + '-1', 'Записал: передние колодки, 90 €', true], '10 something said: its record has the line for him and what it changed in the table');
    is([rowOf(await table(), 'pads_front').last.date, rowOf(await table(), 'pads_front').history[0].papers], ['2026-12-16', [n + '-1']], '10 ... and the table has the work');
    const p1 = await pads(), x1 = (await listOf()).items.find((i) => i.id === PADS);
    is([p1[0] !== 'soon', p1[1], p1[2]], [true, 'show', 'show'], '10 done after the entry came: neither place asks for the pads any more');
    ok(/^По вашим записям это уже сделано 16\.12\.2026 /.test(x1.text) && (await RC.get(srv, '/car')).text.indexOf('это уже сделано 16.12.2026') > 0 && JSON.stringify((await RC.get(srv, '/ui/api/car')).json.bmw.faults) === JSON.stringify(await listOf()), '10 ... the list says why, in the app and on both pages', x1);
    ok(rowOf(await table(), 'pads_front').facts.some((f) => f.label === 'Память машины'), '10 ... the table that the entry is there', rowOf(await table(), 'pads_front').facts);
    // one work, one age: the oil's on «Состояние» is the table's, at any hour of the day
    const oilN = await send(oilOf('2026-12-14', 40900));
    for (const h of [0, 7, 14, 21]) {
        const at = NOW;
        NOW = at + h * HOUR;
        const s = (await RC.get(srv, '/ui/api/car')).json.service, r = rowOf(await table(), 'oil'), f = rowOf(await table(), 'pads_front'), l = s.last.find((x) => x.label === 'тормозные колодки');
        ok(s.oil.ago === r.last.agoText && l.ago === f.last.agoText && (await app('state')).json.oil.ago === s.oil.ago, '10 ... how long ago a work was is the same on both pages and in the app, ' + h + ' h later', [s.oil.ago, r.last.agoText, l.ago, f.last.agoText]);
        NOW = at;
    }
    const H = lib('health.js'), X = lib('report_text.js'), ages = [];
    for (let d = 0; d < 2000; d++) if (H.agoRu({ days: d, km: null }, false) !== X.agoRu(d * DAY, null)) ages.push(d);
    is(ages, [], '10 ... of any age: both count the months and the years alike');
    await app('paper/delete', { id: oilN + '-1' });
    // taken back, corrected: both follow
    const wrong = await app('paper/set', { id: rec.id, rev: rec.rev, set: { date: '2026-12-01' } }), p2 = await pads();
    is([wrong.status, p2.slice(0, 3)], [200, ['soon', 'soon', 'soon']], '10 the record is of a day before the entry after all: both ask again');
    await app('paper/set', { id: rec.id, rev: wrong.json.paper.rev, set: { date: '2026-12-16' } });
    is([(await pads())[1], (await app('paper/delete', { id: rec.id })).status, (await pads()).slice(0, 3)], ['show', 200, ['soon', 'soon', 'soon']], '10 ... deleted: as before it');
    // his own mark does the same; an entry that is gone asks for nothing
    await mark({ do: 'done', row: 'pads_front', date: '2026-12-16' });
    is((await pads()).slice(1, 3), ['show', 'show'], '10 ... marked as done in the table: the same');
    await srv.hook.sweep();
    NOW += HOUR;
    memory(['24:CF3999'], NOW - MIN);
    const t = await table();
    is([rowOf(t, 'pads_front').facts.length, (await app('state')).json.bmw.faults_care], [0, null], '10 erased at the workshop: not a word of it in either');
    // the car that BMW does not tell about has no such notes
    await drive(NOW - 20 * MIN, [500, 520], { car: CARB });
    memory([PADS], NOW - 30 * 1000);
    await sweep(0);
    is([rowOf(await table(), 'pads_front').facts.length, rowOf(await table(CARB), 'pads_front').state], [0, 'soon'], '10 of two cars, the one that drove last alone');
    // faults that are not to be put off and have no row
    memory(['18:140001'], NOW - 20 * 1000);
    ok(!/Ничего не просрочено/.test((await table(CARB)).head) && (await app('state?car=' + CARB)).json.bmw.faults_care === 'soon', '10 misfires: the table does not say that all is well beside them', (await table(CARB)).head);

    // one count of changes a minute for all of them, and a phone of its own
    await again({}, { appChanges: 4 });
    const q = await send(oilOf('2026-12-10', 40500)), rev = (await paperOf(q + '-1')).rev, rows = (await table(CAR)).rev;
    const said = [await app('me', { adapt: false }), await app('health/mark?car=' + CAR, { id: hex(), rev: rows, do: 'mute', row: 'oil', on: true }), await app('paper/set', { id: q + '-1', rev, set: { seller: 'Drugi' } }), await app('me', { adapt: true })].map((x) => x.status);
    is([said, [await app('health/mark?car=' + CAR, { id: hex(), rev: rows + 1, do: 'mute', row: 'oil', on: false }), await app('me', { adapt: false }), await app('paper/delete', { id: q + '-1' })].map((x) => [x.status, x.json.reason || x.json.error])], [[200, 201, 200, 200], [[429, 'busy'], [429, 'too_many_changes'], [429, 'too_many_changes']]], '10 «me», the table and the papers share one count a minute');
    // and one queue: all at once, each on top of the other
    await again();
    const v0 = (await table(CAR)).rev, all = await Promise.all([app('health/mark?car=' + CAR, { id: hex(), rev: 1000, do: 'mute', row: 'oil', on: false }), app('me', { tone: 'calm' }), app('paper/set', { id: q + '-1', rev: (await paperOf(q + '-1')).rev, set: { total: 7 } }), app('health/mark?car=' + CAR, { id: hex(), rev: 1000, do: 'mute', row: 'pads_rear', on: true }), app('me', { adapt: true })]);
    is([all.map((x) => x.status < 300), (await table(CAR)).rev - v0, (await app('me')).json.tone, (await app('me')).json.adapt, (await paperOf(q + '-1')).edit.total], [[true, true, true, true, true], 2, 'calm', true, 7], '10 five changes at once: none is lost');
}

/* ======================= 11. the car's card ======================= */

const MADE = { make: 'BMW', model: 'M240i xDrive', series: 'G42', engine: 'B58', year: 2022, power: 'petrol', turbo: true, gear: null, awd: true, kw: null };
const basic = (card, more) => put(Object.assign({ v: 1, at: NOW - HOUR, next: NOW + 100 * DAY, car: 'ab'.repeat(8), card: Object.assign({}, MADE, card) }, more), 'cardata', 'out', 'basic.json');
const setCard = async (set, car, more) => app('car/card' + (car ? '?car=' + car : ''), Object.assign({ id: hex(), rev: (await table(car)).card.rev, set }, more));
const cardsOf = () => readJ(file('papers', 'cards.json'));
/** A POST of the site's page, as its script sends it. */
const site = (p, body, o) => RC.request(srv, Object.assign({ method: 'POST', path: p, body: typeof body === 'string' ? body : JSON.stringify(body) }, o, { headers: Object.assign({ authorization: RC.SESSION, 'content-type': 'application/json', origin: 'https://' + DOMAIN }, (o || {}).headers) }));
/** What 0.44.0 leaves of marks.json when it saves a mark: those of over four rows are not of its kind. */
const by044 = () => { const f = readJ(file('papers', 'marks.json')); Object.keys(f.cars).forEach((c) => { f.cars[c].list = f.cars[c].list.filter((m) => m.rows === null || m.rows.length <= 4); f.cars[c].told.forEach((t) => { delete t.every; }); }); put(f, 'papers', 'marks.json'); };

async function checkCard() {
    await begin();
    await phone();
    is([(await table()).card, (await app('car/card', { id: hex(), rev: 0, set: { gear: 'auto' } })).status], [null, 404], '11 no car yet: no card, and none to change');
    await two();
    const t0 = await table();
    is([t0.card.title, t0.card.by, t0.card.rev, t0.card.askField, exists(file('papers', 'cards.json')), t0.rows.every((x) => x.interval === null || x.interval.by !== 'car')], [null, null, 0, 'power', false, true], '11 a car nothing is known of: an empty card, not one interval of its own, no file');
    basic({});
    const t1 = await table();
    is([t1.card.title, t1.card.byText, t1.card.askField, rowOf(t1, 'oil').interval.by, rowOf(t1, 'oil').interval.km, !!rowOf(t1, 'transfer_oil'), !!rowOf(t1, 'coupling_oil')], ['BMW M240i xDrive', 'по данным BMW', 'gear', 'car', 5000, true, false], '11 BMW\'s card: the table counts by it at once');
    ok(/посчитали для вашей машины|по расчёту для вашей машины/.test((await RC.get(srv, '/car/health')).text), '11 ... on the old page too');

    // his word
    const id = hex(), b1 = { id, rev: 0, set: { gear: 'auto', kw: 285 } }, a = await app('car/card', b1);
    is([a.status, a.json.ok, a.json.rev, a.json.said, a.json.health.card.values.gear, a.json.health.card.own.kw, rowOf(a.json.health, 'gearbox_oil').interval.km], [201, true, 1, 'Записал: автомат, 387 л. с. Сроки пересчитал', 'auto', 285, 40000], '11 his word: 201 with the table as it is now');
    is([cardsOf().cars[CAR].set, JSON.stringify(cardsOf()).indexOf('M240i')], [{ gear: 'auto', kw: 285 }, -1], '11 ... on the disk only what he said, nothing of BMW\'s');
    const b = await app('car/card', b1);
    is([b.status, b.json.known, b.json.rev, b.json.said], [200, true, 1, null], '11 ... the same once more: 200, nothing twice');
    is([JSON.stringify((await table()).card) === JSON.stringify(a.json.health.card), JSON.stringify((await table()).rows) === JSON.stringify(a.json.health.rows)], [true, true], '11 ... and GET says the same as the answer did');
    const c = await app('car/card', { id: hex(), rev: 0, set: { gear: 'dct' } });
    is([c.status, c.json.error, c.json.retry, c.json.health.card.values.gear, (await setCard({ gear: 'dct' })).status, (await setCard({ gear: null })).json.health.card.values.gear], [409, 'changed', 'never', 'auto', 201, null], '11 changed since: 409 with the table; null takes his word back');
    const no = async (o, h) => { const x = await app('car/card', o, h); return [x.status, x.json.error, x.json.retry]; }, was = fs.readFileSync(file('papers', 'cards.json'), 'utf8'), rev = (await table()).card.rev;
    is([await no('{'), await no('null'), await no([]), await no({ id: hex(), rev, set: {} }), await no({ id: hex(), rev, set: { vin: 'x' } }), await no({ id: hex(), rev, set: { year: 1900 } })], new Array(5).fill([400, 'bad_card', 'never']).concat([[422, 'bad_value', 'never']]), '11 what is no card: 400, a value that cannot be: 422');
    is([await no({ id: hex(), rev, set: { make: 'x'.repeat(5000) } }), await no('id=1', { 'content-type': 'application/x-www-form-urlencoded' }), (await app('car/card?car=nobody', { id: hex(), rev, set: { gear: 'auto' } })).status, (await app('car/card', { id: hex() }, { authorization: 'Bearer x' })).status, (await app('car/card')).status], [[413, 'too_large', 'never'], [415, 'bad_content_type', 'never'], 404, 401, 405], '11 ... too long, no JSON, another car, no key, another method');
    is(fs.readFileSync(file('papers', 'cards.json'), 'utf8') === was, true, '11 ... none of them changed the file');
    is([(await setCard(undefined, null, { skip: 'gear' })).json.health.card.ask, (await setCard({ gear: 'auto' })).status], [null, 201], '11 «не знаю»: the question goes, he may still say it');
    await again();
    is([(await table()).card.values.gear, (await table()).card.values.kw, (await table()).card.rev], ['auto', 285, rev + 2], '11 all there after a restart');

    // eight rows at once, undone at once, and what 0.44.0 leaves of them
    const four = ['oil', 'air_filter', 'cabin_filter', 'gearbox_oil', 'transfer_oil', 'axle_oil', 'spark_plugs', 'brake_fluid'], kms = async () => { const t = await table(); return four.map((x) => rowOf(t, x).interval.by === 'owner' ? rowOf(t, x).interval.km : 0); };
    const m = await mark({ do: 'interval', rows: four, km: 40000 });
    is([m.status, await kms()], [201, new Array(8).fill(40000)], '11 an interval of eight rows in one mark');
    await srv.close();
    by044();
    const cards = fs.readFileSync(file('papers', 'cards.json'), 'utf8');
    await start();
    is([await kms(), (await table()).card.values.gear, fs.readFileSync(file('papers', 'cards.json'), 'utf8') === cards], [new Array(8).fill(40000), 'auto', true], '11 back to 0.44.0 and forward again: all eight and the card are still there');
    is([(await mark({ do: 'undo', of: m.json.mark })).status, await kms()], [201, new Array(8).fill(0)], '11 ... and one «undo» takes all eight back');

    // by voice
    const T = srv.hook.table, vid = hex(), said = { id: vid, list: [{ rows: ['oil', 'air_filter', 'cabin_filter'], km: 4000, months: null }, { rows: ['gearbox_oil', 'transfer_oil', 'axle_oil'], km: 40000, months: null }] }, v = await T.intervals(CAR, said), w = await T.intervals(CAR, said);
    is([v.ok, v.known, v.said, w.known, w.said, (await kms()).slice(0, 6), 'next' in v], [true, false, 'Записал: масло, воздушный фильтр, фильтр салона каждые 4 000 км; масло в коробке, раздатке, редукторе каждые 40 000 км', true, null, [4000, 4000, 4000, 40000, 40000, 40000], false], '11 intervals said by voice are his marks, once');
    await again();
    is([(await srv.hook.table.intervals(CAR, said)).known, (await kms())[0], (await srv.hook.table.intervals(CAR, { id: hex(), list: [{ rows: null, km: null, months: null }] })).ok, (await kms())[0]], [true, 4000, true, 0], '11 ... also after a restart; «верни как было»');

    // the file: broken, of another version, not readable
    await srv.close();
    for (const [name, text] of [['not JSON', '{"v":1,'], ['of another version', '{"v":2,"cars":{}}'], ['a list', '[]']]) {
        fs.rmSync(file('papers', 'cards.json.bad'), { force: true });
        fs.writeFileSync(file('papers', 'cards.json'), text);
        await start();
        is([(await table()).card.own.gear, (await table()).card.title, fs.readFileSync(file('papers', 'cards.json.bad'), 'utf8')], [null, 'BMW M240i xDrive', text], '11 cards.json ' + name + ': begun anew, the old one kept as cards.json.bad');
        await srv.close();
    }
    if (!ROOT_USER) {
        fs.writeFileSync(file('papers', 'cards.json'), cards);
        fs.chmodSync(file('papers', 'cards.json'), 0);
        await start();
        const x = [(await app('health')).status >= 500, (await app('car/card', { id: hex(), rev: 0, set: { gear: 'cvt' } })).status >= 500, (await RC.get(srv, '/ui/api/car')).status];
        fs.chmodSync(file('papers', 'cards.json'), 0o600);
        is([x, (await table()).card.own.gear], [[true, true, 200], 'auto'], '11 one that cannot be opened: an error to try again, nothing is written over it, «Состояние» opens');
        await srv.close();
    }
    await start();

    // BMW's file
    const title = async (car) => (await table(car)).card.title;
    fs.writeFileSync(file('cardata', 'out', 'basic.json'), '{"v":1');
    const odd = [await title()];
    basic({}, { card: null });
    odd.push(await title());
    basic({ make: '<b>', model: 'WBA00000000000017', year: 3000, power: 'steam' });
    odd.push(await title());
    is([odd, (await app('health')).status], [[null, null, null], 200], '11 BMW\'s file broken, empty, with nonsense: no card from it, the table as before');
    basic({});
    bmwSays({ odo_km: 41050 });
    is(await title(), 'BMW M240i xDrive', '11 its odometer is this car\'s');
    is(link(), { v: 1, mark: 'ab'.repeat(8), car: CAR }, '11 ... and that it is is kept');
    basic({}, { car: 'cd'.repeat(8) });
    bmwSays({ odo_km: 9000 });
    is(await title(), null, '11 the odometer of another car, which BMW tells of now: its card is not used');
    basic({});
    bmwSays({ odo_km: 41050 });
    await drive(NOW - 20 * MIN, [500, 520], { car: CARB });
    await sweep(0);
    is([await title(CARB), await title(CAR)], [null, 'BMW M240i xDrive'], '11 another car drives last: BMW\'s card stays with its own');
    is([(await setCard({ make: 'Lada', model: 'Нива 4x4', power: 'petrol' }, CARB)).json.health.card.title, (await table(CAR)).card.own.make, Object.keys(cardsOf().cars).sort()], ['Lada Нива 4x4', null, [CAR, CARB]], '11 ... each car its own card');
}
const link = () => readJ(file('reports', 'bmw_car.json'));

/** BMW's card stays with its car: the odometer far behind, another car that drives, a start anew; and who it goes to when nothing is kept. */
async function checkWhose() {
    const see = async (car) => { const t = await table(car), o = rowOf(t, 'oil'); return [t.card.title, o.state, o.interval.by, !!rowOf(t, 'transfer_oil')]; }, MINE = ['BMW M240i xDrive', 'due', 'car', true], ODO = (km, at) => { NOW -= at || 0; bmwSays({ odo_km: km }); NOW += at || 0; };
    const fresh = async () => { await begin(); await phone(); await two(); await send(oilOf('2026-06-01', 34500)); await sweep(); };
    await fresh();
    basic({});
    ODO(41000);
    is(await see(), MINE, '11 BMW and the trips agree: the oil is due by the car\'s interval');
    ODO(41000, HOUR);
    NOW += 9 * DAY;
    await drive(NOW - HOUR, [42400, 42500]);
    await sweep(0);
    is(await see(), MINE, '11 BMW is silent for nine days and 1 500 km: still this car, still due');
    await drive(NOW - 20 * MIN, [500, 520], { car: CARB });
    await sweep(0);
    is([await see(CAR), (await table(CARB)).card.title, (await table(CARB)).odo.km], [MINE, null, 520], '11 ... another car drives last: the first keeps card, state and rows, and the other gets nothing of BMW\'s');
    await again();
    is(await see(CAR), MINE, '11 ... also after a restart');
    fs.rmSync(file('reports', 'bmw_car.json'));
    await again();
    is([await see(CAR), link() && link().car], [MINE, CAR], '11 ... and without the kept word: BMW\'s odometer is compared at BMW\'s own time');
    fs.writeFileSync(file('reports', 'bmw_car.json'), '{"v":1,');
    await again();
    is(await see(CAR), MINE, '11 ... nor does a broken one matter');

    await fresh();
    basic({});
    ODO(40600, 5 * DAY);
    is(await see(), MINE, '11 the first word of BMW is five days old and 400 km behind: one car, it is that one');
    await fresh();
    basic({});
    await drive(NOW - 20 * MIN, [500, 520], { car: CARB });
    await sweep(0);
    is([(await table(CAR)).card.title, (await table(CARB)).card.title, link()], [null, null, null], '11 two cars and no odometer of BMW: nobody\'s, and nothing is kept');
    ODO(40995);
    is([(await table(CAR)).card.title, (await table(CARB)).card.title], ['BMW M240i xDrive', null], '11 ... with it: the car that it fits, though the other drove last');
    // the same car paired anew: another id, the odometer goes on there
    NOW += 5 * DAY;
    await drive(NOW - HOUR, [44500, 44600], { car: CARB });
    ODO(44610);
    await sweep(0);
    is([(await table(CARB)).card.title, (await table(CAR)).card.title, link().car], ['BMW M240i xDrive', null, CARB], '11 ... paired anew: it goes over to the id whose trips BMW\'s odometer fits');
}

/** «Каждые 10 тысяч», then «каждые 5 тысяч», and the bridge is ready with the second one first. */
async function checkLater() {
    const Spoken = lib('report_terms.js'), T = lib('terms.js'), take = (s, id, at, km, rows) => s.take(id, at, { car: CAR, list: [{ rows: rows || ['oil'], km, months: null }] }), km = async (id) => rowOf(await table(), id || 'oil').interval.km;
    await begin();
    await two();
    const s = Spoken.make({ log: { info: () => {}, warn: () => {} }, rs: srv.hook.rs, names: async () => [], newestCar: async () => CAR, intervals: (car, x) => srv.hook.table.intervals(car, x) }), a = 'a'.repeat(32), b = 'b'.repeat(32);
    await phone();
    NOW += HOUR;
    is([await take(s, b, NOW - 30000, 5000), await km()], [true, 5000], '11 the later word comes first');
    is([await take(s, a, NOW - 60000, 10000, ['oil', 'air_filter']), await km(), await km('air_filter')], [true, 5000, 10000], '11 ... the earlier one does not write over it, and counts for what the later did not name');
    is([await take(s, b, NOW - 30000, 5000), await take(s, a, NOW - 60000, 10000), await km()], [true, true, 5000], '11 ... each once more: nothing changes');
    await again();
    is([readJ(file('papers', 'marks.json')).cars[CAR].list.map((m) => typeof m.said), T.isSaid(T.idOf(b))], [['number', 'number'], true], '11 ... when it was said is kept');
}

/** One car is one question to Claude, however its papers come in. */
async function checkOnce() {
    const ask = async () => { await sweep(); return readJ(file('tg', 'in', 'cars.json')).ask; }, out = (cars) => put({ v: 1, cars }, 'tg', 'out', 'cars.json'), belt = async () => { const r = rowOf(await table(), 'belt'); return r && r.interval.km; };
    await begin({ RECV_CLAUDE_CARS: 'on' });
    await phone();
    await two();
    await setCard({ make: 'Skoda', model: 'Octavia', year: 2015 });
    const q = await ask();
    await send(paper({ kind: 'fuel', date: '2026-12-10', fuel: { litres: 30, per_litre: 1.5, type: 'Бензин 95' }, total: 45 }));
    const q2 = await ask();
    await setCard({ gear: 'auto' });
    const q3 = await ask();
    is([q.length, q2.length, q3.length, q2[0].key === q[0].key, q3[0].key === q[0].key, q3[0].card.gear], [1, 1, 1, true, true, 'auto'], '11 a petrol receipt and the gearbox come later: the same question, with what is known by then');
    out({ [q[0].key]: { at: NOW, of: { power: q3[0].card.power, gear: 'auto', awd: null }, rows: { belt: { km: 80000, months: 60 } } } });
    await setCard({ awd: false });
    is([await ask(), await belt()], [[], 80000], '11 ... and once it is answered, another value of the car asks nothing more');
    await setCard({ gear: 'manual' });
    const q4 = await ask();
    is([q4.length, q4[0].key === q[0].key, await belt()], [1, false, 80000], '11 ... a gearbox that is another than the one asked with: asked anew, the former answer serves till then');
    out({ [q[0].key]: { at: NOW, of: { gear: 'auto' }, rows: { belt: { km: 80000, months: 60 } } }, [q4[0].key]: { at: NOW, of: { gear: 'manual' }, rows: { belt: { km: 70000, months: 60 } } } });
    is([await ask(), await belt()], [[], 70000], '11 ... then the new one');
}

async function checkSite() {
    await begin();
    await two();
    const csrf = (await RC.sessionOf(srv)).csrf, m = () => ({ id: hex(), rev: 1000, do: 'mute', row: 'oil', on: true }), c = (set) => ({ id: hex(), rev: 1000, set });
    const a = await site('/ui/api/health/mark', { id: hex(), rev: 0, do: 'interval', rows: ['oil', 'air_filter', 'cabin_filter', 'spark_plugs', 'belt'], km: 40000 }), b = await site('/ui/api/car/card', c({ gear: 'auto' }));
    is([a.status, a.json.ok, a.json.health.cars, rowOf(a.json.health, 'belt').interval.km, b.status, b.json.health.cars, b.json.health.card.values.gear], [201, true, [CAR], 40000, 201, [CAR], 'auto'], '11 the site\'s page changes both: the app\'s answers, with the cars as its GET');
    is(JSON.stringify(b.json.health) === JSON.stringify((await RC.get(srv, '/ui/api/health')).json), true, '11 ... `health` is what GET /ui/api/health says');
    ok(csrf && csrf.length > 20, '11 (the session has a token)');
    const st = async (p, body, o) => { const x = await site(p, body, o); return [x.status, x.json && x.json.error]; };
    for (const [p, body] of [['/ui/api/health/mark', m], ['/ui/api/car/card', () => c({ gear: 'cvt' })]]) {
        is([await st(p, body(), { headers: { 'x-csrf-token': null } }), await st(p, body(), { headers: { 'x-csrf-token': 'x'.repeat(43) } }), await st(p, body(), { headers: { origin: 'https://evil.example' } }), await st(p, body(), { headers: { 'content-type': 'text/plain' } }), await st(p, 'x'.repeat(20000)), (await st(p, '{'))[0]],
            [[403, 'csrf'], [403, 'csrf'], [403, 'csrf'], [415, 'bad_content_type'], [413, 'too_large'], 400], '11 ' + p + ': without the token, with a wrong one, from another page, no JSON, too long, broken');
        const out = await RC.send(srv, { method: 'POST', path: p, body: JSON.stringify(body()), headers: { 'content-type': 'application/json', origin: 'https://' + DOMAIN } });
        is([out.status, (await RC.get(srv, p)).status], [401, (await RC.get(srv, '/ui/api/nothing')).status], '11 ' + p + ': without a login 401; GET is not there');
    }
    is([(await RC.get(srv, '/ui/api/health')).json.card.values.gear, rowOf((await RC.get(srv, '/ui/api/health')).json, 'oil').mute], ['auto', false], '11 ... none of them changed anything');
    is([await st('/ui/api/car/card?car=nobody', c({ gear: 'cvt' })), await st('/ui/api/car/card', c({ year: 1 })), await st('/ui/api/health/mark', { id: hex(), rev: 0, do: 'interval', rows: ['oil', 'oil'], km: 5000 })], [[404, 'no_reports'], [422, 'bad_value'], [404, 'no_row']], '11 ... its refusals are the app\'s');
}

async function checkClaude() {
    const inF = () => readJ(file('tg', 'in', 'cars.json')), out = (cars) => put({ v: 1, next: 5, cars }, 'tg', 'out', 'cars.json'), belt = async () => { const r = rowOf(await table(), 'belt'); return r && r.interval && [r.interval.by, r.interval.km, r.interval.months]; };
    await begin();
    await two();
    await phone();
    basic({});
    await sweep();
    is([exists(file('tg', 'in', 'cars.json')), await belt()], [false, null], '11 Claude\'s intervals are off by default: nothing is asked');
    await again({ RECV_CLAUDE_CARS: 'True' });
    await sweep();
    ok(inF().ask.length === 1, '11 «true» is «on» here too, as in the bridge');
    await again({ RECV_CLAUDE_CARS: 'on' });
    await sweep();
    const q = inF();
    is([q.v, q.ask.length, /^[0-9a-f]{16}$/.test(q.ask[0].key), q.ask[0].card], [1, 1, true, MADE], '11 RECV_CLAUDE_CARS=on: the card is asked about, by its key; no car, mileage or number plate in it');
    const at = fs.statSync(file('tg', 'in', 'cars.json')).mtimeMs, ino = fs.statSync(file('tg', 'in', 'cars.json')).ino;
    await sweep(); await sweep(HOUR);
    is([fs.statSync(file('tg', 'in', 'cars.json')).mtimeMs === at, fs.statSync(file('tg', 'in', 'cars.json')).ino === ino], [true, true], '11 ... written once');
    out({ [q.ask[0].key]: { at: NOW, rows: { belt: { km: 80000, months: 60, none: false, why: 'engine' }, oil: { km: 15000, months: 24, none: false }, fuel_filter: { none: true }, transfer_oil: { none: true }, wings: { km: 5 }, coolant: { km: 1, months: 999 } } } });
    const t = await table();
    is([await belt(), rowOf(t, 'oil').interval.km, rowOf(t, 'fuel_filter'), !!rowOf(t, 'transfer_oil'), rowOf(t, 'coolant').interval.by], [['car', 80000, 60], 5000, null, true, 'usual'], '11 its answer: a row and a term of its own, never a looser one, a part that the car has not, but none that our rules know it has; what is out of bounds is nothing');
    await sweep();
    is(inF().ask, [], '11 ... and it is asked no more');
    await setCard({ engine: 'B47' });
    await sweep();
    is([inF().ask.length, await belt()], [1, null], '11 another card: asked anew, the old answer is not its');
    await setCard({ model: 'машина Ивана', engine: null });
    await sweep();
    is(inF().ask, [], '11 ... words that are no car\'s name go nowhere');
    await setCard({ model: null });
    await sweep();
    is([inF().ask, (await belt())[0]], [[], 'car'], '11 ... back to the first card: its answer is still there');
    for (const bad of ['{"v":1,', '[]', '{"v":1,"cars":[]}', '{"v":1,"cars":{"' + q.ask[0].key + '":7}}']) {
        fs.writeFileSync(file('tg', 'out', 'cars.json.new'), bad);
        fs.renameSync(file('tg', 'out', 'cars.json.new'), file('tg', 'out', 'cars.json'));
        is([(await app('health')).status, await belt()], [200, null], '11 ... an odd file of the bridge: the table without it');
    }
    out({ [q.ask[0].key]: { at: NOW, rows: { belt: { km: 80000, months: 60 } } } });
    await again();
    await sweep();
    is([await belt(), inF().ask], [null, []], '11 switched off again: its words are not used, and nothing is asked');
    const e = await R.start({ env: RC.envFor(tmpDir(), { RECV_CLAUDE_CARS: 'maybe' }), sink: () => {}, over: {} }).then(async (s) => { await s.close(); return null; }, (x) => x);
    ok(e && /RECV_CLAUDE_CARS/.test(e.message), '11 ... another word: the receiver does not start and says why', e && e.message);
}

/** A car with thirty papers whose card comes with the update: at most one message, then quiet. */
async function checkFirstDay() {
    await begin();
    await two();
    await phone();
    await send(oilOf('2026-03-01', 34500));
    for (let i = 0; i < 29; i++) await send(paper({ title: 'Работа', date: '2026-0' + (3 + i % 6) + '-1' + (i % 9), odometer_km: 35000 + (i % 6) * 500, services: [['brake_fluid', 'air_filter', 'cabin_filter', 'diagnostics'][i % 4]], items: [work(['Замена тормозной жидкости', 'Замена воздушного фильтра', 'Замена фильтра салона', 'Диагностика'][i % 4])] }));
    await sweep();
    is([inBox(), rowOf(await table(), 'oil').state], [[], 'ok'], '11 thirty papers and no card: nothing is told');
    basic({});
    for (let i = 0; i < 8; i++) await sweep(20 * MIN);
    const box = inBox(), text = (readJ(file('tg', 'queue', box[0])) || {}).text || '';
    ok(box.length === 1 && /Масло: пора по нашему расчёту для вашей машины/.test(text) && !/Масло в коробке/.test(text), '11 ... BMW names the car: one message, without what is only counted from new', [box, text]);
    for (let i = 0; i < 12; i++) await sweep(6 * HOUR);
    await again();
    await sweep(20 * HOUR);
    is(inBox().length, 1, '11 ... and no other in the days after it');
    await srv.close();
    by044();
    await start();
    for (let i = 0; i < 6; i++) await sweep(6 * HOUR);
    is(inBox().length, 1, '11 ... nor after 0.44.0 stood in between');
}

function checkLogs() {
    const all = LOGS.join('\n'), LEAK = /M240i|Lada|Нива|Ивана|G42|B58|SellerCanary|TitleCanary|Evil|Drugi|Полис|Заказ|Масло|масло|brake_fluid|brake_pads|pads_rear|wipers|battery|71[.,]23|2026-12-0|0{20}/;
    ok(/"ev":"app_health"/.test(all) && /"ev":"health_remind"/.test(all) && !LEAK.test(all), '9 the log has what was done and how it went: no row, word, date, shop or sum, no id of a mark', (new RegExp('.{0,120}(' + LEAK.source + ').{0,40}').exec(all) || [''])[0]);
    const f = (ev) => Array.from(new Set([].concat(...LOGS.map((l) => JSON.parse(l)).filter((l) => l.ev === ev).map((l) => Object.keys(l))))).sort().join();
    is([f('app_health'), f('health_remind'), f('ui_health')], ['ev,ip,kind,lvl,reason,result,t', 'ev,lvl,n,result,t,why', 'ev,kind,lvl,reason,result,t'], '9 ... these members and no other');
    ok(!/refused log fields/.test(all), '9 ... every field is one the log takes');
    is(NET_BAD, [], '9 nothing but 127.0.0.1');
}

async function main() {
    const t0 = Date.now(), want = (n) => !ONLY || ONLY.has(n);
    setTimeout(() => { console.log('FAIL health_web_check did not finish in 200 s'); process.exit(1); }, 200000).unref();
    try {
        const parts = [checkParts, checkStore, checkApi, checkLine, checkSame, checkPages, checkRemind, async () => { await checkOld(); await checkBack(); }, checkSpeed, checkTogether, async () => { await checkCard(); await checkWhose(); await checkLater(); await checkSite(); await checkClaude(); await checkOnce(); await checkFirstDay(); }];
        for (let i = 0; i < parts.length; i++) if (want(i + 1)) await parts[i]();
        if (!ONLY) checkLogs();
        if (srv) await srv.close();
    } finally { rmAll(); }
    console.log((failed ? 'FAIL' : 'ok') + ' health_web_check: ' + passed + ' passed, ' + failed + ' failed (' + ((Date.now() - t0) / 1000).toFixed(1) + ' s)');
    process.exit(failed ? 1 : 0);
}

main();
