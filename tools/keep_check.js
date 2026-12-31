'use strict';
/**
 * keep_check.js - checks everything out, in and away (server/KEEP.md, server/lib/keep_*.js): the real receiver on 127.0.0.1, trips made by the
 * real shared/rec_format.js, two folders. Offline; every number, name, key and text is made up.
 *
 *   node tools/keep_check.js [--verbose]        about 40 s
 *   node tools/keep_check.js --big [MB]         instead: an archive of about 1 GB out of one process and into another, both held near the container's
 *                                               limit; their highest resident memory. About a minute, 2.5 GB in the temp folder
 *
 * One line per failed check (every one with --verbose), exit 1 on any failure.
 *   1. The list of places: every file that a used receiver has is in it, on the right side; one that nobody knows is named.
 *   2. Out: byte for byte, read by a reader of its own and by the system's tar; nothing private, by name, by hash and by a word in it; the keys only when ticked.
 *      «Моя машина» (mine.json), the app of each key and what was told of a copy (0.49.0) go along: 2, 3; and away with the car: 5.
 *   3. In: the second server says what the first said; what is there is refused; the old keys work only when ticked; no message goes out twice.
 *   4. Archives made to harm, and broken ones: refused, nothing left, nothing changed.
 *   5. Away: a trip, a car, everything: what is left on the disk; the private things as they were; a start, a new pairing.
 *   6. Who may: no login, a car's key, a phone's key, another page, no token, a wrong password, no word.
 *   7. Cut off: a crash in the middle of an import or a deletion, an archive the modules cannot start on.
 *      An archive on which the server dies: the next start takes it back. A file that cannot be removed stops no start.
 *   8. The pings: what they had and `features`.
 *   9. The bridge forgets too.
 *  10. A trip that is called like one of the car's own files (prices, wheels, health, records): refused at the upload, by an answer with which the car keeps it, and in an
 *      archive; one that lies here from before touches none of those files, nor does its deletion.
 *      *.bad is in no archive. A file that the archive must have and that cannot be read: no archive, and its name. The password before each archive, for one download.
 *      A camera mark that he accepted outlives its trip. README's commands: nobody else reads the copy and .env.
 */
const fs = require('fs');
const os = require('os');
const http = require('http');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const { spawn, spawnSync } = require('child_process');
const ROOT = path.resolve(__dirname, '..');
const F = require(path.join(ROOT, 'shared', 'rec_format.js'));
const R = require(path.join(ROOT, 'server', 'receiver.js'));
const RC = require(path.join(__dirname, 'receiver_check.js'));
const Paper = require(path.join(ROOT, 'server', 'lib', 'paper.js'));
const Uploader = require(path.join(ROOT, 'shared', 'rec_upload.js')), RecStore = require(path.join(ROOT, 'shared', 'rec_store.js'));
const lib = (f) => require(path.join(ROOT, 'server', 'lib', f + '.js'));
const VERBOSE = process.argv.indexOf('--verbose') >= 0;

let failed = 0, passed = 0;
function ok(cond, name, detail) {
    if (cond) { passed++; if (VERBOSE) console.log('ok   ' + name); } else { failed++; console.log('FAIL ' + name + (detail !== undefined ? ' -- ' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 900) : '')); }
}
function is(got, want, name) { ok(JSON.stringify(got) === JSON.stringify(want), name, 'got ' + JSON.stringify(got) + ' want ' + JSON.stringify(want)); }

/** Two answers: the places where they differ. */
function same(got, want, name) {
    const out = [], go = (a, b, at) => {
        if (a && b && typeof a === 'object' && typeof b === 'object') new Set(Object.keys(a).concat(Object.keys(b))).forEach((k) => go(a[k], b[k], at + '.' + k));
        else if (a !== b) out.push(at + ': ' + JSON.stringify(a) + ' want ' + JSON.stringify(b));
    };
    go(got, want, '');
    ok(!out.length, name, out.slice(0, 8));
}

const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR, T0 = Date.UTC(2026, 11, 16, 17, 30);
const CARS = ['car-keep01', 'car-keep02'], TMP = [], LOGS = [], hooks = new Map();
let NOW = T0;
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const tmpDir = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'keep-check-')); TMP.push(d); return d; };
const readJ = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return null; } };
const put = (dir, rel, v) => { const f = path.join(dir, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, Buffer.isBuffer(v) || typeof v === 'string' ? v : JSON.stringify(v)); };
/** Every file of a folder: Map(rel -> sha256). */
function files(dir, under) {
    const out = new Map(), go = (d, rel) => fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1)).forEach((x) => {
        if (x.isDirectory()) go(path.join(d, x.name), rel + x.name + '/'); else if (x.isFile()) out.set(rel + x.name, sha(fs.readFileSync(path.join(d, x.name))));
    });
    if (fs.existsSync(path.join(dir, under || ''))) go(path.join(dir, under || ''), under ? under + '/' : '');
    return out;
}
async function start(dir, over, env) {
    const srv = await R.start({
        env: RC.envFor(dir, Object.assign({ RECV_TZ: 'Europe/Belgrade', RECV_TG_SUMMARY: 'off', RECV_TRUST_PROXY: '1', RECV_DOMAIN: 'rec.example.test' }, env)), sink: (l) => LOGS.push(l),
        over: Object.assign({ now: () => NOW, scrypt: RC.SCRYPT_FAST, reportFirstMs: 100 * HOUR, reportPriceMs: 100 * HOUR, minFree: 1048576, pauseMs: 300, reportHook: (h) => hooks.set(dir, h) }, over)
    });
    srv.dir = dir;
    return srv;
}
const sweeps = async (srv, n) => { for (let i = 0; i < (n || 3); i++) { NOW += MIN; await hooks.get(srv.dir).sweep(); } };

/* ---------------- what a used server has ---------------- */

/** A trip of 5 minutes ending at `end`. */
async function drive(srv, car, key, name, end, odo, level, segs) {
    const mono0 = 7200000, off = end - (mono0 + 300000), n = 750, parts = segs || 1;
    for (let s = 0; s < parts; s++) {
        const rows = [], held = {}, from = Math.round(n / parts * s), to = Math.round(n / parts * (s + 1));
        const vals = { speed_kmh: (t) => (t < 5 ? t * 10 : 50), range_km: () => 420, fuel_l: () => level, odo_km: (t) => Math.round(odo[0] + (odo[1] - odo[0]) * Math.min(1, t / 290)) };
        for (let i = from; i < to; i++) {
            const flags = new Array(F.KEYS.length).fill(false), m = mono0 + i * 400;
            Object.keys(vals).forEach((k) => { const c = F.cell(k, vals[k](i * 0.4)); if (held[k] !== c) { held[k] = c; flags[F.INDEX[k]] = true; } });
            rows.push([m + off, m, F.freshHex(flags, F.KEYS.length)].concat(F.KEYS.map((k) => held[k] || '')).join(','));
        }
        const meta = {
            v: 1, car, trip: name, seq: s, n: s + 1, final: s === parts - 1, why: s === parts - 1 ? 'end' : 'time', app: '0.45.2', node: 'v8.16.2', boot: '3f1c2b9a-0000-4000-8000-0000000000b1', clock: 'ok', off_ms: off, tz_min: 60,
            mono0: mono0 + from * 400, mono1: mono0 + (to - 1) * 400, rows: to - from, cols: F.KEYS.length + 3, upd: {}, lost: 0
        };
        const gz = zlib.gzipSync(Buffer.from(F.segmentText(meta, F.KEYS, rows))), r = await RC.upload(srv, key, { gz, sha: sha(gz), meta });
        if (r.status !== 201) throw new Error('upload ' + r.status + ' ' + r.text);
    }
}
const bearer = (k, more) => Object.assign({ authorization: 'Bearer ' + k }, more);
/** The phone's own way in. */
async function pairPhone(srv) {
    await RC.formPost(srv, '/phones/open', {});
    const code = (await RC.get(srv, '/ui/api/phones')).json.code, k = crypto.randomBytes(32).toString('base64url');
    const r = await RC.send(srv, { method: 'POST', path: '/api/app/v1/pair', body: JSON.stringify({ code, key_sha256: sha(k), name: 'Made-up phone', app: '0.9.0' }), headers: { 'content-type': 'application/json' } });
    if (r.status !== 201) throw new Error('phone ' + r.status + ' ' + r.text);
    return k;
}
const JPG = (s) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('JFIF made up ' + s)]);
const paperRec = (n, car, o) => ({
    id: n + '-1', n, k: 1, last: n, car, at: T0 - 2 * DAY, note: null, files: [n + '-1.jpg'], re: null, refuel: null,
    paper: Paper.clean({ papers: [Object.assign({ kind: 'service', title: 'Made-up works', pages: [1], currency: 'EUR', date: '2026-12-10', total: 105.5, seller: 'Made-up garage' }, o)] }, T0 + 400 * DAY).papers[0]
});
/** A second key of a car: its other app's, Cat Link (Receiver 0.49.0). */
const LINK_UA = 'cat-link/0.1.0 (cat-clusters/0.46.0)';
async function pairLink(srv, car) {
    const k = RC.newKey();
    await RC.formPost(srv, '/cars/open');
    const r = await RC.send(srv, { method: 'POST', path: '/api/v1/pair', body: JSON.stringify({ car, key_sha256: sha(k), app: '0.1.0' }), headers: { 'content-type': 'application/json', 'user-agent': LINK_UA } });
    const p = (await RC.get(srv, '/ui/api/cars')).json.pending.find((x) => x.code === r.json.code);
    await RC.formPost(srv, '/cars/approve', { id: p.id });
    return k;
}
/** The secret things: each with a word that nothing else has. */
const PRIVATE = {
    'cams/in/paid/scdb/SCDB_Speed.csv': 'CANARY-BASE-ONE 1.0,2.0', 'cams/in/.scdb-new/part.csv': 'CANARY-BASE-TWO', 'cams/out/packs/x.json.gz': 'CANARY-PACK', 'cams/out/src/scdb/RS.json.gz': 'CANARY-SRC', 'cams/out/status.json': '{"v":1,"x":"CANARY-CSTATUS"}',
    'dtc/in/dtc_db.pack': 'CANARY-BMW-PACK', 'dtc/in/diagnostic-full.ru.json': '{"x":"CANARY-BMW-TEXT"}', 'dtc/ru.idx': 'CANARY-BMW-INDEX',
    'tg/say_mate.json': '{"x":"CANARY-MATE"}', 'tg/out/state.json': '{"offset":5,"applied":{"bind_n":1,"unbind_n":0,"test_n":0},"x":"CANARY-STATE"}', 'tg/out/chat.json': '{"chat_id":555000987,"bound_at":1,"bind_n":1}',
    'cardata/out/state.json': '{"v":1,"x":"CANARY-BMW-STATE"}', 'cardata/out/status.json': '{"v":1,"state":"on","x":"CANARY-BMW-STATUS"}', 'cardata/in/control.json': '{"v":1,"at":1,"connect_n":1,"disconnect_n":0,"refresh_n":0}'
};
const KEPT = Object.keys(PRIVATE).filter((f) => f !== 'tg/out/state.json');
const TOLD = { basis: { n: 1, calc: 1 }, queued: { at: T0 - 200 * DAY, id: 'trip-made-up' } };
const N1 = T0 - 3 * DAY, N2 = N1 + 5000, MANUAL = { v: 1, items: [{ id: 'a1b2c3d4e5f6', type: 'fixed', lat: 1.5, lon: 2.5, maxspeed: 80, bearing: null, bidir: false, cc: 'RS', unofficial: false, note: 'made up', at: 5 }] };

/** Two cars with trips, logs, papers, faults, prices, dashboards; a phone; the private things. -> what the checks need to know */
async function fill(srv) {
    const dir = srv.dir, k = { car: [], phone: null, trips: [] };
    for (const c of CARS) k.car.push(await RC.pairCar(srv, c));
    for (let i = 0; i < 4; i++) { const t = '2026121' + (2 + i) + '-1000-keep0' + i; await drive(srv, CARS[0], k.car[0], t, T0 - (4 - i) * DAY, [1000 + i * 50, 1040 + i * 50], [40, 34, 55, 50][i], i === 1 ? 3 : 1); k.trips.push(t); }
    k.link = await pairLink(srv, CARS[0]);
    await RC.formPost(srv, '/cars/mine', { car: CARS[0], on: '1' });
    await drive(srv, CARS[1], k.car[1], '20261215-0900-other1', T0 - DAY, [90000, 90030], 30);
    for (const i of [0, 1]) {
        const gz = zlib.gzipSync('log of car ' + i), r = await RC.send(srv, { method: 'POST', path: '/api/v1/logs', body: gz, headers: bearer(k.car[i], { 'content-type': 'application/gzip', 'x-car-id': CARS[i], 'x-sha256': sha(gz), 'x-log-name': 'app.log' }) });
        if (r.status !== 201) throw new Error('log ' + r.status);
        const f = { v: 1, at: NOW - HOUR, scope: 'stored', units: [[18, 'AB12C1', 'ok'], [24, null, 'ok']], list: [[18, '1B0A2' + i, 9]], cleared: null };
        const q = await RC.send(srv, { method: 'POST', path: '/api/v1/faults', body: JSON.stringify(f), headers: bearer(k.car[i], { 'x-car-id': CARS[i], 'content-type': 'application/json' }) });
        if (q.status >= 300) throw new Error('faults ' + q.status + ' ' + q.text);
    }
    k.phone = await pairPhone(srv);
    // a report of a trip that the server no longer has, and what was told of one that it has
    await sweeps(srv, 4);
    await srv.close();
    const ix = readJ(path.join(dir, 'reports', CARS[0], 'index.json'));
    ix.trips[k.trips[3]].queued = { at: T0, id: 'trip-' + CARS[0] + '-' + k.trips[3] };
    ix.trips[k.trips[3]].basis.calc = 0;            // (the records and the state are written again, with the trip that is gone)
    fs.unlinkSync(path.join(dir, 'reports', CARS[0], 'records.json'));
    ix.trips['20260101-1000-gone01'] = Object.assign({}, ix.trips[k.trips[0]], { sort: T0 - 300 * DAY, start: T0 - 300 * DAY, end: T0 - 300 * DAY + HOUR, dist_km: 777.5 });
    ix.copies = { '20260102-1000-copy01': TOLD };         // what was told of a trip that is a copy of another one
    put(dir, 'reports/' + CARS[0] + '/index.json', ix);
    put(dir, 'reports/' + CARS[0] + '/20260101-1000-gone01.json', Object.assign(readJ(path.join(dir, 'reports', CARS[0], k.trips[0] + '.json')), { trip: '20260101-1000-gone01' }));
    const h = readJ(path.join(dir, 'reports', CARS[0], 'health.json'));
    h.trips.unshift(Object.assign({}, h.trips[0], { trip: '20260101-1000-gone01', sort: T0 - 300 * DAY, start: T0 - 300 * DAY, end: T0 - 300 * DAY + HOUR }));
    put(dir, 'reports/' + CARS[0] + '/health.json', h);
    put(dir, 'reports/' + CARS[0] + '/wheels.json', { v: 1, marks: [{ at: T0 - 200 * DAY, id: 'w1' }] });
    put(dir, 'reports/' + CARS[0] + '/prices.json', { v: 1, prices: [{ id: 'price-1', odo: 1100, lo: 1090, t: T0 - 2 * DAY, litres: 21, more: false, value: 1.5, per: 'l', cur: 'EUR', at: T0 - DAY, n: 7 }] });
    put(dir, 'reports/prices_seen.json', { v: 1, n: 7 });
    put(dir, 'reports/bmw_faults.json', { v: 1, car: '0123456789abcdef', at: T0 - DAY, n: 1, whole: true, base: T0 - 9 * DAY, seen: { '41:480A11': { first: T0 - 5 * DAY, last: T0 - DAY, gone: null } } });
    put(dir, 'reports/bmw_car.json', { v: 1, mark: '0123456789abcdef', car: CARS[0] });
    put(dir, 'papers/index.json', { v: 1, seen: N2, done: [], gone: [N1 - 9000], papers: [paperRec(N1, CARS[0]), paperRec(N2, CARS[1], { title: 'Other works', total: 41300, currency: 'RSD' })] });
    put(dir, 'papers/files/' + N1 + '-1.jpg', JPG('one'));
    put(dir, 'papers/files/' + N2 + '-1.jpg', JPG('two'));
    put(dir, 'papers/cards.json', { v: 1, cars: { [CARS[0]]: { n: 1, set: { title: { v: 'Made-up car', at: T0 } }, revs: {}, skip: [], seen: [] } } });
    put(dir, 'papers/me.json', { v: 1, tone: 'dry', adapt: true, asked: 'done', loose: 0, lines: [], grown: null, ids: [], salt: '0123456789abcdef', seen: [] });
    const mark = (id, car, o) => Object.assign({ id, car, t: T0 - DAY, lat: 1.25, lon: 2.25, hdg: null, kmh: 50, kind: 'not_here', recv: T0 - DAY, state: 'accepted' }, o);
    put(dir, 'cams/in/marks.json', { v: 1, marks: [mark('m-1', CARS[0], { trip: k.trips[2], hide: 'scdb:CANARY-RECORD', k: 1234567891 }), mark('m-2', CARS[1], { hide: 'osm:777', k: 1234567892 }), mark('m-3', CARS[1], { state: 'pending', k: 1234567893 })] });
    put(dir, 'cams/in/manual.json', MANUAL);
    put(dir, 'cams/in/settings.json', { v: 1, countries: { RS: { mode: 'all' } }, sources: {}, accept: [], refresh_n: 2, at: 4 });
    put(dir, 'dash/' + CARS[0] + '/u_abc123.json', { made: 'up' });
    put(dir, 'dash/' + CARS[0] + '/old/u_abc123.1.json', { made: 'up, before' });
    put(dir, 'racebox/' + CARS[1] + '/rb20261215T090000-0a0b0c/info.json', { v: 1, id: 'rb20261215T090000-0a0b0c', name: 'made-up.csv', kind: 'csv', bytes: 10, t0: T0 - DAY, t1: T0 - DAY + MIN, n: 0 });
    put(dir, 'racebox/' + CARS[1] + '/rb20261215T090000-0a0b0c/src.gz', zlib.gzipSync('made up'));
    put(dir, 'racebox/' + CARS[1] + '/rb20261215T090000-0a0b0c/summary.json', { v: 1, stats: {} });
    put(dir, 'tiles/5/17/11.png', 'CANARY-TILE');
    put(dir, 'tg/out/papers.json', { v: 1, spent: { 202612: 1.25 }, papers: [{ n: N2, u: [1], pages: [], state: 'read' }] });
    put(dir, 'tg/out/papers/' + N2 + '-1.jpg', JPG('two'));
    put(dir, 'tg/out/prices.json', { v: 1, prices: [{ n: 9 }] });
    put(dir, 'tg/out/sent.json', { v: 1, sent: [{ id: 'trip-' + CARS[0] + '-' + k.trips[3], at: T0, ok: true }, { id: 'trip-' + CARS[1] + '-20261215-0900-other1', at: T0, ok: true }] });
    put(dir, 'tg/queue/trip-' + CARS[0] + '-' + k.trips[2] + '.json', { id: 'x', text: 'CANARY-MESSAGE', created: T0 });
    put(dir, 'tg/out/faults.json', { v: 1, dict: { '18:1B0A20': { at: T0, ru: null } } });
    Object.keys(PRIVATE).forEach((f) => put(dir, f, PRIVATE[f]));
    return k;
}

/* ---------------- an archive, read and made by the check itself ---------------- */

function untar(buf) {
    const out = [], text = (b) => b.toString('utf8').replace(/\0.*$/s, '');
    for (let at = 0; at + 512 <= buf.length;) {
        const h = buf.subarray(at, at + 512);
        if (h.every((x) => x === 0)) return out;
        const size = parseInt(text(h.subarray(124, 136)), 8), pre = text(h.subarray(345, 500));
        out.push({ rel: (pre ? pre + '/' : '') + text(h.subarray(0, 100)), type: String.fromCharCode(h[156]), body: buf.subarray(at + 512, at + 512 + size) });
        at += 512 + Math.ceil(size / 512) * 512;
    }
    throw new Error('no end');
}
function head(rel, size, type, link) {
    const b = Buffer.alloc(512);
    b.write(rel.slice(0, 100), 0); b.write('0000600\0', 100); b.write('0000000\0', 108); b.write('0000000\0', 116);
    b.write(size.toString(8).padStart(11, '0') + '\0', 124); b.write('00000000000\0', 136); b.write(type || '0', 156); b.write(link || '', 157); b.write('ustar\0' + '00', 257);
    b.write('        ', 148);
    b.write(b.reduce((a, x) => a + x, 0).toString(8).padStart(6, '0') + '\0 ', 148);
    return b;
}
/** list: [{ rel, body, type, link, size }]; o: { manifest: (files) => value | null, end: Buffer } */
function tarOf(list, o) {
    const x = o || {}, parts = [], add = (f) => { const b = Buffer.from(f.body || ''); parts.push(head(f.rel, f.size === undefined ? b.length : f.size, f.type, f.link), b, Buffer.alloc((512 - (b.length % 512)) % 512)); };
    list.forEach(add);
    const m = { format: 'catkeep-export', v: 1, files: list.map((f) => ({ path: f.rel, size: Buffer.byteLength(f.body || ''), sha256: sha(Buffer.from(f.body || '')) })) }, v = x.manifest ? x.manifest(m) : m;
    if (v) { const h = Object.assign({}, v); delete h.files; add({ rel: 'MANIFEST.json', body: x.text ? x.text(v) : JSON.stringify(h).slice(0, -1) + ',"files":[\n' + v.files.map((f) => JSON.stringify(f)).join(',\n') + '\n]}' }); }
    (x.after || []).forEach(add);
    parts.push(x.end || Buffer.alloc(1024));
    return Buffer.concat(parts);
}

const own = (srv, more) => Object.assign({ authorization: RC.SESSION, origin: 'http://127.0.0.1:' + srv.port, 'sec-fetch-site': 'same-origin' }, more);
let asked = 0;
/** The password for an archive. (Each from another address: how often one may try is checked in 6.) */
const ask = (srv, b, h) => RC.request(srv, { method: 'POST', path: '/ui/api/keep/export', ip: '198.51.100.' + (++asked % 250), body: JSON.stringify(Object.assign({ pass: RC.PASS }, b)), headers: own(srv, Object.assign({ 'content-type': 'application/json' }, h)) });
const wayTo = async (srv, keys) => { const a = await ask(srv, { keys: !!keys }); return a.status === 200 ? a.json.path : '/data/export?none=' + a.status; };
const download = async (srv, q) => RC.get(srv, await wayTo(srv, q === '?keys=1'));
const bring = (srv, buf, q, h) => RC.request(srv, { method: 'POST', path: '/data/import' + (q || ''), body: buf, headers: own(srv, Object.assign({ 'content-type': 'application/x-tar' }, h)) });
const remove = (srv, b, h, o) => RC.request(srv, Object.assign({ method: 'POST', path: '/ui/api/keep/delete', body: JSON.stringify(Object.assign({ pass: RC.PASS, word: 'удалить' }, b)), headers: own(srv, Object.assign({ 'content-type': 'application/json' }, h)) }, o));

let A = null, K = null, WHOLE = null, KEYED = null, BEFORE = null;

async function checkOut() {
    A = await start(tmpDir());
    K = await fill(A);
    A = await start(A.dir);
    const dir = A.dir;
    BEFORE = files(dir);

    const M = lib('keep_map'), odd = Array.from(BEFORE.keys()).filter((f) => M.sideOf(f) === null);
    is(odd, [], '1 every file of a used server has its side');
    is(['auth/owner.json', 'dtc/ru.idx', 'cams/in/paid/x/y.csv', 'cams/in/.poi/x', 'cams/out/db/RS.json.gz', 'tg/out/chat.json', 'tg/say_mate.json', 'cardata/out/heard.json', 'keys.json', 'phones.json', 'tiles/1/2/3.png', 'tmp/x', 'cars/a/trips/20261216-1000/trip.json', 'papers/files/5-1.jpg',
        'cars/a/trips/20261216-1000/seg/000001.csv.gz', 'reports/a/index.json', 'cars/../auth/owner.json', 'cars/a/trips/20261216-1000/seg/x.sh', 'notes.txt', 'papers/files/../../auth/x', 'papers/index.json', 'mine.json', 'mine.json.broken-1797400000000'].map((f) => { const s = M.sideOf(f); return s && s.side; }),
    ['private', 'private', 'private', 'private', 'private', 'private', 'private', 'private', 'key', 'key', 'again', 'again', 'in', 'in', 'in', 'part', null, null, null, null, 'in', 'in', 'private'], '1 the sides, name by name');
    put(dir, 'notes.txt', 'CANARY-NOTE');
    fs.symlinkSync(path.join(dir, 'auth'), path.join(dir, 'papers', 'link'));
    const st = (await RC.get(A, '/ui/api/keep')).json;
    is([st.unknown, st.n.trips, st.n.papers, st.n.pages, st.empty, st.cars.map((c) => [c.car, c.trips, c.keys]), st.phones, st.connected], [['notes.txt', 'papers/link'], 5, 2, 2, false, [[CARS[0], 4, 2], [CARS[1], 1, 1]], 1, { telegram: true, bmw: true }], '1 the page: what is there, and the names nobody knows');

    const r = await download(A), list = untar(r.buf), by = new Map(list.map((x) => [x.rel, x])), m = JSON.parse(list[list.length - 1].body);
    WHOLE = r.buf;
    is([r.status, r.headers['content-type'], /^attachment; filename="catkeep-2026-12-1\d\.tar"$/.test(r.headers['content-disposition']), list[list.length - 1].rel, m.format, m.v, m.n, m.unknown], [200, 'application/x-tar', true, 'MANIFEST.json', 'catkeep-export', 1, { trips: 5, papers: 2, pages: 2, logs: 2 }, 2], '2 the archive and its list');
    ok(m.files.length === list.length - 1 && m.files.every((f, i) => f.path === list[i].rel && f.size === list[i].body.length && f.sha256 === sha(list[i].body)), '2 the list has the size and the sha256 of every file, in their order');
    ok(list.every((x) => x.type === '0'), '2 plain files only');
    const now = files(dir), asIs = Array.from(now.keys()).filter((f) => { const s = M.sideOf(f); return s && s.side === 'in' && f !== 'cams/in/marks.json'; });
    is(asIs.filter((f) => !by.has(f) || sha(by.get(f).body) !== now.get(f)), [], '2 every trip, log, paper, page, card, price, dashboard: byte for byte as on the disk (' + asIs.length + ' files)');
    ok(asIs.filter((f) => /\/seg\//.test(f)).length === 14, '2 ... 7 minutes, each with its summary', asIs.length);
    const priv = Array.from(now.keys()).filter((f) => { const s = M.sideOf(f); return !s || s.side === 'private' || s.side === 'key' || s.side === 'pass' || s.side === 'again'; }), hashes = new Set(priv.filter((f) => !/^tg\/out\/papers\//.test(f)).map((f) => now.get(f)));
    ok(priv.length > 20 && !priv.some((f) => by.has(f)) && !list.some((x) => hashes.has(sha(x.body))), '2 of ' + priv.length + ' private files none is there, by name and by hash', priv.filter((f) => by.has(f)));
    ok(!r.buf.includes('CANARY'), '2 not one word of theirs, nor the name of a bought record in a mark', r.buf.subarray(Math.max(0, r.buf.indexOf('CANARY') - 80), r.buf.indexOf('CANARY') + 40).toString('latin1'));
    ok(!r.buf.includes(sha(K.car[0])) && !r.buf.includes(sha(K.phone)) && !r.buf.includes('555000987') && !r.buf.includes('scrypt'), '2 no hash of a key, no chat, no password hash');
    is(JSON.parse(by.get('cams/in/marks.json').body).marks.map((x) => [x.id, x.hide, x.k]), [['m-1', undefined, undefined], ['m-2', 'osm:777', 1234567892], ['m-3', undefined, undefined]], '2 a mark stays, without the record of a bought base; one of an open base keeps it');
    ok(!r.buf.includes('1234567891') && !r.buf.includes('1234567893'), '2 ... nor the 31 bits of its name, from which the name can be found; nor those of a mark that does not say whose record it was');
    const ix = JSON.parse(by.get('reports/' + CARS[0] + '/index.json').body).trips;
    is([Object.keys(ix).length, ix[K.trips[0]].basis.calc, ix['20260101-1000-gone01'].dist_km, by.has('reports/' + CARS[0] + '/20260101-1000-gone01.json'), by.has('reports/' + CARS[0] + '/' + K.trips[0] + '.json'), JSON.parse(by.get('reports/' + CARS[0] + '/health.json').body).trips.length], [5, 0, 777.5, true, false, 1],
        '2 reports: only of a trip that is gone; the others are marked to be made again');
    is([JSON.parse(by.get('mine.json').body), JSON.parse(by.get('reports/' + CARS[0] + '/index.json').body).copies], [{ v: 1, cars: [CARS[0]] }, { '20260102-1000-copy01': TOLD }], '2 «моя машина» goes along without the keys; so does what was told of a copy');
    is(JSON.parse(by.get('settings.json').body), { v: 1, server: R.VERSION, tz: 'Europe/Belgrade', currency: 'RSD' }, '2 the settings: no address, no name, no key');
    const tar = path.join(tmpDir(), 'a.tar');
    fs.writeFileSync(tar, r.buf);
    const t = spawnSync('tar', ['-tf', tar], { encoding: 'utf8' });
    is([t.status, t.stdout.trim().split('\n').length], [0, list.length], '2 the system\'s tar reads it');
    KEYED = (await download(A, '?keys=1')).buf;
    const kf = JSON.parse(untar(KEYED).find((x) => x.rel === 'keys.json').body);
    is([Object.keys(kf.cars).sort(), kf.cars[CARS[0]].keys[0].sha === sha(K.car[0]), kf.phones.length, KEYED.includes('555000987'), KEYED.includes('CANARY')], [CARS, true, 1, false, false], '2 with the tick: one more file, the hashes of the keys');
    is(kf.cars[CARS[0]].keys.map((x) => [x.name, x.app, x.cc]), [['cat-clusters', '0.29.0', undefined], ['cat-link', '0.1.0', '0.46.0']], '2 ... each with the app it belongs to and its version');
    fs.unlinkSync(path.join(dir, 'notes.txt'));
    fs.unlinkSync(path.join(dir, 'papers', 'link'));
    const c = await RC.request(A, { path: '/data/export', headers: { authorization: RC.SESSION, 'sec-fetch-site': 'cross-site' } });
    is([c.status, c.headers.location], [303, '/data'], '2 a link on another page starts no download');
    // he goes away in the middle: the next one works
    const s = await RC.login(A), way = await wayTo(A);
    await new Promise((res) => { const q = http.get({ host: '127.0.0.1', port: A.port, path: way, headers: { cookie: s.cookie }, agent: false }, (x) => { x.once('data', () => { q.destroy(); setTimeout(res, 100); }); }); q.on('error', () => {}); });
    is((await download(A)).status, 200, '2 a download that he broke off holds nothing');
}

const noBridge = (f) => Object.assign({}, f, { why: null, items: f.items.map((x) => Object.assign({}, x, { wait: false })) });
/** What the pages say, without the moment they were asked at. */
async function pages(srv) {
    const o = {}, q = '?car=' + CARS[0], cut = (v) => JSON.parse(JSON.stringify(v), (k, x) => (['now', 'csrf', 'used', 'free', 'at_ms', 'disk', 'message', 'bmw', 'sentText', 'received_first', 'received_last', 'state', 'send'].indexOf(k) >= 0 ? undefined : x));
    for (const p of ['trips', 'trip' + q + '&trip=' + K.trips[1] + '&more=1', 'car' + q, 'health' + q, 'papers', 'records', 'racebox', 'thumbs' + q + '&trips=' + K.trips.join(',')]) { const r = await RC.get(srv, '/ui/api/' + p); o[p.split('?')[0]] = r.status === 200 ? cut(r.json) : r.status; }
    if (o.car.faults) o.car.faults = noBridge(o.car.faults);
    const f = await RC.request(srv, { path: '/t/' + CARS[0] + '/' + K.trips[1] + '.csv', headers: { authorization: RC.SESSION } });
    o.csv = [f.status, sha(f.buf)];
    return o;
}
/** (without the word that the bridge is not there: the second server has none) */
async function phoneSays(srv, key) {
    const r = await RC.send(srv, { path: '/api/app/v1/faults?car=' + CARS[0], headers: bearer(key) });
    return r.status === 200 ? noBridge(r.json) : r.status;
}

async function checkIn() {
    const no = await bring(A, WHOLE), was = files(A.dir, 'cars');
    is([no.status, no.json.error, no.json.why.length > 5, /поездки/.test(no.json.text), files(A.dir, 'cars').size === was.size, fs.existsSync(path.join(A.dir, 'keep/in'))], [409, 'not_empty', true, true, true, false], '3 a server that has something of its own refuses, and says what');
    const B = await start(tmpDir());
    is((await RC.get(B, '/ui/api/keep')).json.empty, true, '3 a new server is empty');
    const port = B.port, r = await bring(B, WHOLE);
    is([r.status, r.json.ok, r.json.n, r.json.keys, r.json.settings, B.port === port], [200, true, { trips: 5, papers: 2, pages: 2, logs: 2 }, { cars: 0, phones: 0 }, { tz: 'Europe/Belgrade', currency: 'RSD' }, true], '3 the archive is in, on the same port');
    const M = lib('keep_map'), a = files(A.dir), b = files(B.dir), mine = Array.from(a.keys()).filter((f) => { const s = M.sideOf(f); return s && s.side === 'in' && f !== 'cams/in/marks.json' && !/^dash\/[^/]+\/index/.test(f); });
    is(mine.filter((f) => a.get(f) !== b.get(f)), [], '3 every file of his is there with the same sha256 (' + mine.length + ')');
    is(Array.from(b.keys()).filter((f) => /^keep\//.test(f)), [], '3 nothing is left of the way in');
    ok(!fs.existsSync(path.join(B.dir, 'keys.json')) && (await RC.send(B, { path: '/api/v1/ping', headers: bearer(K.car[0], { 'x-car-id': CARS[0] }) })).status === 401, '3 without the tick the old key opens nothing');
    const flags = async (srv) => (await RC.get(srv, '/ui/api/cars')).json.cars.map((c) => [c.car, c.mine]);
    is([await flags(A), await flags(B), readJ(path.join(B.dir, 'mine.json'))], [[[CARS[0], true], [CARS[1], false]], [[CARS[0], true], [CARS[1], false]], { v: 1, cars: [CARS[0]] }], '3 «моя машина» is on the car that had it, without the keys too');
    await sweeps(A, 4);
    await sweeps(B, 4);
    const pa = await pages(A), pb = await pages(B);
    Object.keys(pa).forEach((p) => same(pb[p], pa[p], '3 the same answer: ' + p));
    is(readJ(path.join(B.dir, 'reports', CARS[0], 'index.json')).copies, { '20260102-1000-copy01': TOLD }, '3 what was told of a copy is still known after the reports were made again');
    is(fs.readdirSync(path.join(B.dir, 'tg/queue')), [], '3 no message about an old trip');
    const e = readJ(path.join(B.dir, 'reports', CARS[0], 'index.json')).trips;
    ok(e[K.trips[3]].queued && e[K.trips[3]].queued.id === 'trip-' + CARS[0] + '-' + K.trips[3] && e[K.trips[0]].basis.calc > 0, '3 the reports are made again, and what was told stays told');
    await B.close();
    const C = await start(tmpDir()), q = await bring(C, KEYED, '?keys=1');
    is([q.status, q.json.keys, (await RC.send(C, { path: '/api/v1/ping', headers: bearer(K.car[0], { 'x-car-id': CARS[0] }) })).status], [200, { cars: 2, phones: 1 }, 200], '3 with the tick the car goes on with its key');
    same(await phoneSays(C, K.phone), await phoneSays(A, K.phone), '3 ... and the phone; the same faults');
    const apps = async (srv) => (await RC.get(srv, '/ui/api/cars')).json.cars.find((c) => c.car === CARS[0]).keys.map((x) => [x.fp, x.name, x.app, x.cc]).sort();
    const inC = await apps(C);
    ok(inC.some((x) => x.join() === [sha(K.link).slice(0, 8), 'Cat Link', '0.1.0', '0.46.0'].join()) && inC.length === 2, '3 ... both keys of the car, each with its app and version', inC);
    is(inC, await apps(A), '3 ... as the first server names them');
    is([await flags(C), (await RC.send(C, { path: '/api/v1/ping', headers: bearer(K.link, { 'x-car-id': CARS[0], 'user-agent': LINK_UA }) })).status], [await flags(A), 200], '3 ... the flag as it was, and Cat Link goes on with its key');
    is((await bring(C, KEYED, '?keys=1')).status, 409, '3 a second time: it is not empty any more');
    await C.close();
    const D = await start(tmpDir()), x = await bring(D, KEYED);
    is([x.status, x.json.keys, fs.existsSync(path.join(D.dir, 'keys.json'))], [200, { cars: 0, phones: 0 }, false], '3 keys in the archive, no tick here: they are not taken');
    await D.close();
}

/** What must not be missing in silence. */
async function checkWhole() {
    let S = await start(tmpDir());
    const k = await fill(S), dir = S.dir, ixFile = path.join(dir, 'papers/index.json');
    S = await start(dir);
    // a paper arrives while the photos are on their way (its photo sorts before those that are gone out already)
    for (let i = 0; i < 40; i++) put(dir, 'papers/files/' + (1700000000000 + i) + '-1.jpg', Buffer.alloc(700000, i));
    const s = await RC.login(S), parts = [], n = 1600000000000;
    let seen = 0, planted = false;
    const way = await wayTo(S);
    const how = await new Promise((done) => http.get({ host: '127.0.0.1', port: S.port, path: way, headers: { cookie: s.cookie }, agent: false }, (r) => {
        r.on('data', (b) => {
            parts.push(b);
            seen += b.length;
            if (planted || seen < 3e6) return;
            planted = true;
            r.pause();
            setTimeout(() => {
                put(dir, 'papers/files/' + n + '-1.jpg', JPG('late'));
                const ix = readJ(ixFile);
                ix.papers.push(paperRec(n, CARS[0], { title: 'Late one' }));
                put(dir, 'papers/index.json', ix);
                r.resume();
            }, 200);
        });
        r.on('end', () => done('end'));
        r.on('error', () => done('error'));
    }));
    const open = (buf) => { const l = untar(buf); return { by: new Map(l.map((x) => [x.rel, x])), m: JSON.parse(l[l.length - 1].body) }; };
    const lacks = (a) => [].concat(...JSON.parse(a.by.get('papers/index.json').body).papers.map((p) => p.files)).filter((f) => !a.by.has('papers/files/' + f)), a = open(Buffer.concat(parts));
    is([how, planted, lacks(a), a.m.missing], ['end', true, [], 0], '2 a paper that comes during the download: no paper of the archive is without its photo');
    const b = open((await download(S)).buf);
    is([lacks(b), b.by.has('papers/files/' + n + '-1.jpg'), b.m.n.papers], [[], true, 3], '2 ... the next archive has it, with its photo');
    fs.unlinkSync(path.join(dir, 'papers/files/' + n + '-1.jpg'));
    const c = open((await download(S)).buf);
    is([lacks(c), c.m.missing], [[n + '-1.jpg'], 1], '2 a photo that is not on the disk any more is counted in the list');

    // handed over and not read yet
    const id = (x) => x.repeat(32), page = async () => (await RC.get(S, '/ui/api/keep')).json.waiting;
    is(await page(), 0, '2 nothing waits to be read');
    put(dir, 'tg/in/up/' + id('a') + '.json', { v: 1, id: id('a'), at: NOW, note: null, pages: [{ ext: 'jpg', size: 9 }] });
    put(dir, 'tg/in/up/' + id('a') + '-1.jpg', JPG('CANARY-WAITS'));
    put(dir, 'tg/in/up/' + id('b') + '-1.jpg', JPG('CANARY-WAITS'));                 // (no «send» yet: no paper)
    const job = (d, o) => Object.assign({ n: N2 + d, u: [1], pages: [], state: 'new' }, o);
    put(dir, 'tg/out/papers.json', { v: 1, spent: {}, papers: [{ n: N2, u: [1], pages: [], state: 'read' }, job(1, { up: id('a') }), job(2), job(3, { state: 'read' }), job(4, { state: 'failed' }), job(5, { state: 'read', del: true })] });
    const d = await download(S);
    is([await page(), open(d.buf).m.waiting, d.buf.includes('CANARY-WAITS')], [3, 3, false], '2 papers not read yet are not in the archive: the page says how many, before the download, and the list too');
    ok(/не попадёт: 3 документа или сообщения/.test((await RC.get(S, '/data?old=1')).text), '2 ... so does the old look');

    // the index of the reports was lost: the history of the trips that are gone is still his
    const rep = path.join(dir, 'reports', CARS[0]), gone = '20260101-1000-gone01';
    fs.unlinkSync(path.join(rep, 'index.json'));
    const e = await download(S), f = open(e.buf), rows = (x) => (x ? x.trips.map((h) => h.trip) : null);
    is([rows(f.by.has('reports/' + CARS[0] + '/health.json') && JSON.parse(f.by.get('reports/' + CARS[0] + '/health.json').body)), f.by.has('reports/' + CARS[0] + '/' + gone + '.json'), f.by.has('reports/' + CARS[0] + '/' + k.trips[0] + '.json')], [[gone], true, false], '2 without the index of the reports: the history of a trip that is gone, and its report, are in the archive');
    await S.close();
    const T = await start(tmpDir());
    is((await bring(T, e.buf)).status, 200, '3 that archive comes in');
    await sweeps(T, 4);
    is(rows(readJ(path.join(T.dir, 'reports', CARS[0], 'health.json'))).sort(), [gone].concat(k.trips).sort(), '3 ... and after the reports are made again the history has the trip that is gone and the others');
    await T.close();
}

async function checkHarm() {
    const B = await start(tmpDir(), { keepIdleMs: 400 }), dir = B.dir, out = path.join(path.dirname(dir), 'keep-check-outside-' + process.pid), was = JSON.stringify(Array.from(files(dir)));
    const good = untar(WHOLE).filter((x) => x.rel !== 'MANIFEST.json').map((x) => ({ rel: x.rel, body: x.body })), a = { rel: 'papers/me.json', body: '{"v":1}' }, tr = good.find((x) => /trip\.json$/.test(x.rel));
    const bad = (rel) => tarOf([a, { rel, body: 'x' }]), trip = (f) => tarOf([{ rel: tr.rel, body: JSON.stringify(f(JSON.parse(tr.body))) }]);
    const heavy = '[' + '[],'.repeat(1.7e6) + '[]]', part = '[' + '[],'.repeat(9e5) + '[]]', seg0 = 'cars/a/trips/20261216-1000-heavy1/seg/000000';
    const cases = [
        ['a path that climbs out', bad('../keep-check-outside-' + process.pid), 'name'], ['... in the middle', bad('papers/files/../../../x'), 'name'], ['an absolute path', bad(out), 'name'], ['a backslash', bad('papers\\x'), 'name'],
        ['the password\'s file', bad('auth/owner.json'), 'name'], ['the keys\' file under its own name on the disk', bad('phones.json'), 'name'], ['a bought base', bad('cams/in/paid/scdb/a.csv'), 'name'], ['a file for the bridge', bad('tg/queue/trip-a.json'), 'name'], ['a trip called like the car\'s prices', bad('cars/a/trips/prices/trip.json'), 'name'], ['... its wheels', bad('cars/a/trips/wheels/seg/000000.csv.gz'), 'name'], ['... its history', bad('cars/a/trips/health/trip.json'), 'name'], ['... its records, in capitals', bad('cars/a/trips/RECORDS/trip.json'), 'name'], ['a report that would lie on the prices', bad('reports/a/Prices.json'), 'name'], ['a broken file that was put aside', bad('papers/index.json.bad'), 'name'], ['the import\'s own folder', bad('keep/job.json'), 'name'],
        ['a link', tarOf([a, { rel: 'papers/index.json', type: '2', link: '/etc/passwd' }]), 'kind'], ['a hard link', tarOf([a, { rel: 'papers/index.json', type: '1', link: 'papers/me.json' }]), 'kind'], ['a folder', tarOf([{ rel: 'papers/', type: '5' }, a]), 'kind'], ['a pipe', tarOf([{ rel: 'papers/index.json', type: '6' }]), 'kind'], ['an extended header', tarOf([{ rel: 'papers/index.json', type: 'x', body: '30 path=../../x\n' }]), 'kind'],
        ['a name twice', tarOf([a, a]), 'twice'], ['... in capitals', tarOf([{ rel: 'cars/a/trips/20261216-ABCD/seg/000000.json', body: '1' }, { rel: 'cars/a/trips/20261216-abcd/seg/000000.json', body: '1' }]), 'twice'],
        ['a size over any file\'s', Buffer.concat([head('papers/me.json', 3e9), Buffer.alloc(4096)]), 'big'], ['a size over what it brings', Buffer.concat([head('papers/me.json', 60e6), Buffer.alloc(4096)]), 'cut'],
        ['cut in the middle', WHOLE.subarray(0, Math.floor(WHOLE.length / 2)), 'cut'], ['cut before its end', WHOLE.subarray(0, WHOLE.length - 1024), 'cut'], ['nothing', Buffer.alloc(0), 'cut'], ['no archive', Buffer.alloc(3000, 'x'), 'format'], ['gzipped', zlib.gzipSync(WHOLE), 'format'],
        ['one byte changed', (() => { const b = Buffer.from(WHOLE), i = b.indexOf(good[1].body); b[i + 20] ^= 1; return b; })(), 'sum'], ['a file that the list does not have', tarOf([a, tr], { manifest: (m) => Object.assign(m, { files: m.files.slice(0, 1) }) }), 'list'], ['a file in the list only', tarOf([a], { manifest: (m) => Object.assign(m, { files: m.files.concat({ path: 'papers/index.json', size: 1, sha256: sha('x') }) }) }), 'list'],
        ['one twice in the list', tarOf([a, tr], { manifest: (m) => Object.assign(m, { files: [m.files[0], m.files[0]] }) }), 'list'], ['no list', tarOf([a], { manifest: () => null }), 'format'], ['a list in one piece', tarOf([a], { text: (v) => JSON.stringify(v) }), 'format'], ['a list that breaks off', tarOf([a], { text: (v) => JSON.stringify(v).replace('"files":[', '"files":[\n').replace(/\]\}$/, '') }), 'format'],
        ['another format', tarOf([a], { manifest: (m) => Object.assign(m, { format: 'other' }) }), 'format'], ['a newer version', tarOf([a], { manifest: (m) => Object.assign(m, { v: 2 }) }), 'newer'],
        ['a file after the list', tarOf([a], { after: [tr] }), 'format'], ['something after the end', tarOf([a], { end: Buffer.concat([Buffer.alloc(1024), Buffer.from('more')]) }), 'format'],
        ['a trip of another name', trip((t) => Object.assign(t, { trip: '20261216-1000-another' })), 'content'], ['a minute that is a path', trip((t) => { t.segs[0].seq = '../../../../auth/x'; return t; }), 'content'], ['a trip without its parts', trip((t) => { delete t.gps_m; return t; }), 'content'],
        ['a file of RaceBox that is none', tarOf([{ rel: 'racebox/a/rb20261215T090000-0a0b0c/info.json', body: '{"v":1,"id":"rb20261215T090000-0a0b0c","t0":{}}' }]), 'content'],
        ['a minute whose summary would fill the memory (5 MB of brackets), in a trip without a trip.json', tarOf([{ rel: seg0 + '.csv.gz', body: 'x' }, { rel: seg0 + '.json', body: heavy }]), 'big'], ['such a trip.json', tarOf([{ rel: 'cars/a/trips/20261216-1000-heavy1/trip.json', body: heavy }]), 'big'],
        ['such lists, each of them small enough', tarOf(['papers/index.json', 'faults/a.json', 'mine.json', 'reports/a/index.json'].map((rel) => ({ rel, body: part }))), 'big']
    ];
    for (const [name, buf, why] of cases) {
        const r = await bring(B, buf);
        ok(r.status === 422 && r.json.error === 'archive' && r.json.why === why && /[а-я]/.test(r.json.text) && !fs.existsSync(path.join(dir, 'keep/in')) && JSON.stringify(Array.from(files(dir)).filter((x) => !/^keep\/|^auth\//.test(x[0]))) === JSON.stringify(JSON.parse(was).filter((x) => !/^keep\/|^auth\//.test(x[0]))), '4 ' + name + ': ' + why, [r.status, r.text.slice(0, 200)]);
    }
    ok(!fs.existsSync(out), '4 nothing outside');
    const slow = await new Promise((resolve) => {
        RC.login(B).then((s) => {
            const q = http.request({ host: '127.0.0.1', port: B.port, method: 'POST', path: '/data/import', headers: { cookie: s.cookie, 'x-csrf-token': s.csrf, 'content-type': 'application/x-tar', 'content-length': '100000', 'sec-fetch-site': 'same-origin' }, agent: false }, (x) => { let t = ''; x.on('data', (d) => { t += d; }); x.on('end', () => resolve([x.statusCode, JSON.parse(t).why])); });
            q.on('error', () => resolve(['error']));
            q.write(WHOLE.subarray(0, 2000));
        });
    });
    is(slow, [422, 'slow'], '4 one that stops sending is given up');
    const room = await bring(B, WHOLE, '', { 'content-length': undefined });
    is(room.status, 200, '4 after all of these the good one comes in');
    await B.close();
    const C = await start(tmpDir(), { minFree: 1e18 }), f = await bring(C, WHOLE);
    is([f.status, f.json.error, fs.existsSync(path.join(C.dir, 'keep/in'))], [507, 'no_room', false], '4 no room on the disk: said, nothing left');
    await C.close();
    LOGS.forEach((l) => { if (/passwd|outside|CANARY/.test(l)) ok(false, '4 a name out of an archive in the log', l); });
}

async function checkWho() {
    const was = files(A.dir, 'cars').size, all = { what: 'all', pass: RC.PASS, word: 'УДАЛИТЬ' }, raw = (h, p, m, b) => RC.send(A, { method: m || 'POST', path: p || '/ui/api/keep/delete', body: b === undefined ? JSON.stringify(all) : b, headers: Object.assign({ 'content-type': 'application/json' }, h) });
    const paths = [['/ui/api/keep/delete', 'POST'], ['/ui/api/keep/export', 'POST'], ['/data/import', 'POST'], ['/ui/api/keep', 'GET'], ['/data/export', 'GET'], ['/data/export?keys=1', 'GET']], st = [];
    for (const k of [null, K.car[0], K.phone]) for (const [p, m] of paths) { const r = await raw(k ? bearer(k, { 'x-car-id': CARS[0], 'sec-fetch-site': 'same-origin' }) : { 'sec-fetch-site': 'same-origin' }, p, m, m === 'GET' ? undefined : JSON.stringify(all)); st.push(r.status === 303 && /^\/login/.test(r.headers.location) ? 'login' : r.status); }
    is(st, [].concat(...[1, 2, 3].map(() => [401, 401, 401, 401, 'login', 'login'])), '6 without the login, with a car\'s key, with a phone\'s: nothing');
    for (const p of ['/api/v1/keep', '/api/v1/export', '/api/app/v1/export', '/api/app/v1/keep/delete']) is((await raw(bearer(K.phone), p)).status, 404, '6 no such route for a key: ' + p);
    is([(await remove(A, { what: 'all' }, { 'sec-fetch-site': 'cross-site' })).status, (await remove(A, { what: 'all' }, { origin: 'https://evil.example', 'sec-fetch-site': null })).status, (await remove(A, { what: 'all' }, { 'x-csrf-token': null })).status, (await remove(A, { what: 'all' }, { 'content-type': 'text/plain' })).status,
        (await bring(A, WHOLE, '', { 'sec-fetch-site': 'cross-site' })).status, (await bring(A, WHOLE, '', { 'x-csrf-token': null })).status, (await bring(A, WHOLE, '', { 'content-type': 'multipart/form-data' })).status], [403, 403, 403, 415, 403, 403, 415], '6 from another page, without the token, as a form');
    is([(await ask(A, {}, { 'sec-fetch-site': 'cross-site' })).status, (await ask(A, {}, { 'x-csrf-token': null })).status, (await ask(A, {}, { 'content-type': 'text/plain' })).status], [403, 403, 415], '6 the archive neither');
    const e = async (b) => { NOW += 10000; const r = await remove(A, b); return [r.status, r.json.error]; };
    is([await e({ what: 'all', word: 'да' }), await e({ what: 'all', word: undefined }), await e({ what: 'all', pass: 'not the password' }), await e({ what: 'all', pass: undefined }), await e({ what: 'some' }), await e({ what: 'car', car: '../auth' }), await e({ what: 'trip', car: CARS[0], trip: '../../x' }), await e({ what: 'trip', car: CARS[0], trip: '20261216-1000-nosuch' }), await e({ what: 'car', car: 'car-nosuch' })],
        [[422, 'bad_word'], [422, 'bad_word'], [422, 'wrong_pass'], [422, 'wrong_pass'], [400, 'bad_request'], [400, 'bad_request'], [400, 'bad_request'], [404, 'no_trip'], [404, 'no_car']], '6 no word, no password, nothing that is there');
    const g = [];
    for (let i = 0; i < 14; i++) { NOW += 5000; g.push((await remove(A, { what: 'all', pass: 'guess number ' + i }, null, { ip: '203.0.113.77' })).status); }
    const right = await remove(A, { what: 'all' }, null, { ip: '203.0.113.77' });
    ok(g.indexOf(429) > 0 && right.status === 429 && /через \d+ минут/.test(right.json.text), '6 guessing the password is blocked as on the login page', [g, right.status]);
    is([files(A.dir, 'cars').size, fs.existsSync(path.join(A.dir, 'keep/job.json'))], [was, false], '6 after all that everything is there');
    ok(!LOGS.some((l) => l.includes('guess number') || l.includes(RC.PASS)), '6 no password in the log');
}

const privateAs = (dir) => KEPT.filter((f) => sha(PRIVATE[f]) !== (files(dir, path.dirname(f)).get(f) || null));

async function checkAway() {
    NOW += HOUR;
    const dir = A.dir, t = K.trips[2], auth = sha(fs.readFileSync(path.join(dir, 'auth/owner.json'))), port = A.port;
    const mk = readJ(path.join(dir, 'cams/in/marks.json')), accepted = mk.marks[0];
    put(dir, 'cams/in/marks.json', { v: 1, marks: mk.marks.concat(['pending', 'rejected'].map((state) => Object.assign({}, accepted, { id: 'm-' + state, state }))) });
    let r = await remove(A, { what: 'trip', car: CARS[0], trip: t });
    is(readJ(path.join(dir, 'cams/in/marks.json')).marks, [Object.assign({}, accepted, { trip: undefined }), mk.marks[1], mk.marks[2]].map((x) => JSON.parse(JSON.stringify(x))), '10 the camera mark of it that he accepted stays, without the trip\'s name; the others of it go');
    is([r.status, r.json.ok, r.json.what, A.port], [200, true, 'trip', port], '5 one trip: done, the server is there again');
    const about = () => Array.from(files(dir)).filter(([f]) => f.indexOf(t) >= 0 || (/\.json$/.test(f) && fs.readFileSync(path.join(dir, f), 'utf8').indexOf(t) >= 0)).map((x) => x[0]);
    is(about(), [], '5 its name is in no file any more');
    is([(await RC.get(A, '/ui/api/trip?car=' + CARS[0] + '&trip=' + t)).status, (await RC.get(A, '/ui/api/trips')).json.total, fs.readdirSync(path.join(dir, 'cars', CARS[0], 'trips')).length], [404, 4, 3], '5 the site has the other four');
    const n0 = fs.readdirSync(path.join(dir, 'tg/queue')).length;
    await sweeps(A, 4);
    const ix = readJ(path.join(dir, 'reports', CARS[0], 'index.json')).trips, rec = (await RC.get(A, '/ui/api/records')).json;
    ok(Object.keys(ix).length === 4 && Object.values(ix).every((e) => e.basis.calc > 0) && fs.existsSync(path.join(dir, 'reports', CARS[0], 'records.json')) && readJ(path.join(dir, 'reports', CARS[0], 'state.json')).trip === K.trips[3] && !!rec, '5 the records and the state are made again without it');
    is([about(), fs.readdirSync(path.join(dir, 'tg/queue')).length], [[], n0], '5 ... it is not in them, and nobody was told anything again');
    is([privateAs(dir), readJ(path.join(dir, 'papers/index.json')).papers.length], [[], 2], '5 the private things and the papers as they were');

    r = await remove(A, { what: 'car', car: CARS[0] });
    const left = files(dir), names = Array.from(left.keys()).filter((f) => f.indexOf(CARS[0]) >= 0), ids = readJ(path.join(dir, 'papers/index.json'));
    is([r.status, names, ids.papers.map((x) => x.car), ids.gone.indexOf(N1) >= 0, left.has('papers/files/' + N1 + '-1.jpg'), left.has('papers/files/' + N2 + '-1.jpg')], [200, [], [CARS[1]], true, false, true], '5 one car: its folders, papers and photos');
    const says = Array.from(left.keys()).filter((f) => /\.json$/.test(f) && !/^tg\/out\/sent|^auth/.test(f) && fs.readFileSync(path.join(dir, f), 'utf8').indexOf(CARS[0]) >= 0 && f !== 'tg/in/control.json');
    is(readJ(path.join(dir, 'mine.json')), { v: 1, cars: [] }, '5 ... its flag went with it');
    is([says, left.has('reports/bmw_faults.json'), left.has('tiles/5/17/11.png')], [[], false, false], '5 ... no list names it; what BMW said of it and the map pictures too');
    is([(await RC.send(A, { path: '/api/v1/ping', headers: bearer(K.car[0], { 'x-car-id': CARS[0] }) })).status, (await RC.send(A, { path: '/api/v1/ping', headers: bearer(K.car[1], { 'x-car-id': CARS[1] }) })).status, (await RC.get(A, '/ui/api/trips')).json.total, privateAs(dir)], [401, 200, 1, []], '5 ... its key is dead, the other car goes on');

    r = await remove(A, { what: 'all' });
    const M = lib('keep_map'), rest = Array.from(files(dir).keys()).filter((f) => !/^auth\//.test(f)), his = rest.filter((f) => { const s = M.sideOf(f); return !s || s.side === 'in' || s.side === 'part' || s.side === 'key'; });
    is([r.status, his, privateAs(dir), sha(fs.readFileSync(path.join(dir, 'auth/owner.json'))) === auth], [200, ['mine.json', 'papers/index.json', 'reports/prices_seen.json'], [], true], '5 everything: two numbers are left of his (and an empty list of cars); the bought, BMW\'s and the login are as they were', rest);
    is([readJ(path.join(dir, 'papers/index.json')), readJ(path.join(dir, 'reports/prices_seen.json')), readJ(path.join(dir, 'tg/out/papers.json'))], [{ v: 1, seen: N2, done: [], gone: [], papers: [] }, { v: 1, n: 9 }, { v: 1, spent: { 202612: 1.25 }, papers: [] }], '5 ... how far the bridge had come, and the month\'s money');
    is([readJ(path.join(dir, 'mine.json')), fs.readdirSync(dir).filter((f) => /^mine\.json\./.test(f))], [{ v: 1, cars: [] }, []], '5 ... no car carries the flag');
    is(rest.filter((f) => !(f in PRIVATE)).sort(), ['mine.json', 'papers/index.json', 'reports/prices_seen.json', 'tg/in/control.json', 'tg/out/papers.json'], '5 the listing of what is left');
    ok(!Array.from(files(dir)).some(([f]) => /\.json$/.test(f) && CARS.concat(K.trips).some((x) => fs.readFileSync(path.join(dir, f), 'utf8').indexOf(x) >= 0)), '5 no car and no trip is named anywhere', Array.from(files(dir).keys()).filter((f) => /\.json$/.test(f) && CARS.concat(K.trips).some((x) => fs.readFileSync(path.join(dir, f), 'utf8').indexOf(x) >= 0)));
    is([(await RC.get(A, '/ui/api/trips')).json.total, (await RC.get(A, '/ui/api/keep')).json.empty, (await RC.send(A, { path: '/api/app/v1/ping', headers: bearer(K.phone) })).status], [0, true, 401], '5 the same login goes on; the page is empty, the phone\'s key is dead');
    await A.close();
    A = await start(dir);
    const k = await RC.pairCar(A, CARS[0]);
    await drive(A, CARS[0], k, '20261216-1200-again1', T0 - HOUR, [2000, 2040], 40);
    is([(await RC.get(A, '/ui/api/trips')).json.total, typeof await pairPhone(A), (await RC.get(A, '/ui/api/cars')).json.cars.map((c) => c.mine)], [1, 'string', [false]], '5 it starts again, a car (without the flag, as any new one) and a phone are paired anew, a trip comes in');
    is((await remove(A, { what: 'all' })).status, 200, '5 a second time');
    is([(await bring(A, WHOLE)).status, readJ(path.join(dir, 'papers/index.json')).seen, readJ(path.join(dir, 'reports/prices_seen.json')).n], [200, N2, 9], '5 and the archive brings it all back; the bridge\'s numbers do not go backwards');
    await A.close();
}

async function checkStuck() {
    // the other car has no trip and no report, but BMW's list is known to be of it; then it is not known, and a key is all it has
    for (const [link, name] of [[true, 'is said to be'], [false, 'may be']]) {
        let B = await start(tmpDir());
        await fill(B);
        const dir = B.dir;
        for (const d of ['cars/', 'reports/', 'racebox/', 'dash/']) fs.rmSync(path.join(dir, d + CARS[1]), { recursive: true, force: true });
        if (link) put(dir, 'reports/bmw_car.json', { v: 1, mark: '0123456789abcdef', car: CARS[1] }); else fs.unlinkSync(path.join(dir, 'reports/bmw_car.json'));
        B = await start(dir);
        const r = await remove(B, { what: 'car', car: CARS[0] });
        is([r.status, r.json && r.json.left, fs.existsSync(path.join(dir, 'reports/bmw_faults.json'))], [200, [], true], '5 one car: since when BMW has a fault stays, when it ' + name + ' the other car\'s');
        const q = await remove(B, { what: 'car', car: CARS[1] });
        is([q.status, fs.existsSync(path.join(dir, 'reports/bmw_faults.json'))], [200, false], '5 ... and goes with that one');
        await B.close();
    }
    // a folder that he has no right to
    if (process.getuid && process.getuid() === 0) return console.log('skip 5 a folder without the right to remove: root has it');
    let B = await start(tmpDir());
    await fill(B);
    const dir = B.dir, left = CARS.map((c) => 'faults/' + c + '.json');
    B = await start(dir);
    // a list that cannot be read: the papers of the car cannot be found in it, which must not pass for done
    fs.chmodSync(path.join(dir, 'papers/index.json'), 0);
    const u = await remove(B, { what: 'car', car: CARS[1] });
    fs.chmodSync(path.join(dir, 'papers/index.json'), 0o600);
    is([u.status, u.json && u.json.left, fs.existsSync(path.join(dir, 'papers/files/' + N2 + '-1.jpg'))], [200, ['papers/index.json'], true], '5 a list that cannot be read is named: what is in it was not removed');
    await B.close();
    await fill(B = await start(tmpDir()));
    fs.cpSync(B.dir, dir, { recursive: true });
    B = await start(dir);
    fs.chmodSync(path.join(dir, 'faults'), 0o500);
    try {
        const r = await remove(B, { what: 'all' }), st = r.status === 200 ? (await RC.get(B, '/ui/api/keep')).json : {};
        is([r.status, r.json && r.json.left, files(dir, 'cars').size, st.last && [st.last.kind, st.last.what, st.last.left, st.last.n]], [200, left, 0, ['wipe', 'all', left, 2]], '5 what cannot be removed is named, all the rest is gone, the server runs');
        await B.close().catch(() => {});
        B = await start(dir);
        // (a trip that comes afterwards: no start may take it away with an old «Удалить»)
        const k = await RC.pairCar(B, CARS[0]);
        await drive(B, CARS[0], k, '20261216-1200-after1', T0 - HOUR, [2000, 2040], 40);
        await B.close();
        B = await start(dir);
        const s2 = (await RC.get(B, '/ui/api/keep')).json;
        is([s2.n.trips, s2.last && s2.last.left], [1, left], '5 ... it starts again and again, keeps what came since, and still says so');
    } finally { fs.chmodSync(path.join(dir, 'faults'), 0o700); }
    const q = await remove(B, { what: 'all' });
    is([q.status, q.json.left, (await RC.get(B, '/ui/api/keep')).json.last, files(dir, 'faults').size], [200, [], null, 0], '5 ... with the right given back he presses again, and all of it goes');
    await B.close();
}

/** An archive that kills the process while it starts on it. */
async function checkDeath() {
    const dir = tmpDir(), run = () => child(dir, '--die').then((c) => c.stop().then(() => 'up'), () => 'died');
    let B = await start(dir);
    await B.close();
    await lib('keep_in').take({ root: dir, chunks: (async function* () { yield WHOLE; })(), bytes: null, room: 1e12, keys: false });
    await lib('keep_job').put(dir, { kind: 'import' });
    is([await run(), await run(), await run()], ['died', 'up', 'up'], '7 an archive that kills the server at its start does so once');
    B = await start(dir);
    const st = (await RC.get(B, '/ui/api/keep')).json;
    is([st.empty, st.last && st.last.undone, fs.existsSync(path.join(dir, 'keep/job.json')), files(dir, 'cars').size], [true, true, false, 0], '7 ... the next start takes all of it back, and the page says so');
    is([(await bring(B, WHOLE)).status, (await RC.get(B, '/ui/api/keep')).json.last], [200, null], '7 ... an archive that is good comes in after that');
    await B.close();
    B = await start(dir);
    is((await RC.get(B, '/ui/api/trips')).json.total, 5, '7 ... and stays');
    await B.close();
}

async function checkCut() {
    const J = lib('keep_job'), dir = tmpDir();
    let B = await start(dir);
    is((await bring(B, WHOLE)).status, 200, '7 a server with an archive in it');
    await B.close();
    // a deletion: the job was written, a part was done
    const some = files(dir, 'cars').size;
    await J.put(dir, { kind: 'wipe', what: 'all' });
    fs.rmSync(path.join(dir, 'cars', CARS[1]), { recursive: true });
    B = await start(dir);
    is([some > 0, files(dir, 'cars').size, (await RC.get(B, '/ui/api/keep')).json.empty, fs.existsSync(path.join(dir, 'keep/job.json'))], [true, 0, true, false], '7 a deletion that was cut off is finished by the next start');
    await B.close();
    // an import: the job was written, half of it is in its place
    const In = lib('keep_in');
    await In.take({ root: dir, chunks: (async function* () { yield WHOLE; })(), bytes: null, room: 1e12, keys: false });
    await J.put(dir, { kind: 'import' });
    fs.mkdirSync(path.join(dir, 'cars'), { recursive: true });
    fs.renameSync(path.join(dir, 'keep/in/cars', CARS[1]), path.join(dir, 'cars', CARS[1]));
    B = await start(dir);
    is([(await RC.get(B, '/ui/api/trips')).json.total, fs.readdirSync(path.join(dir, 'keep'))], [5, []], '7 an import that was cut off is finished by the next start');
    is((await remove(B, { what: 'all' })).status, 200, '7 empty again');
    await B.close();
    // the archive was still arriving
    put(dir, 'keep/in/cars/x/y', 'half');
    B = await start(dir);
    is([(await RC.get(B, '/ui/api/trips')).json.total, fs.readdirSync(path.join(dir, 'keep'))], [0, []], '7 an archive that was still arriving: nothing of it');
    await B.close();
    put(dir, 'keep/job.json', '{"v":1,"kind":"wipe","what":"car","car":"../auth"}');
    B = await start(dir);
    ok(fs.existsSync(path.join(dir, 'auth/owner.json')) && !fs.existsSync(path.join(dir, 'keep/job.json')), '7 a job that is none is thrown away');
    // the modules cannot start on what came
    let n = 0;
    await B.close();
    B = await start(dir, { reportHook: (h) => { hooks.set(dir, h); if (++n === 2) throw new Error('made to fail'); } });
    const before = JSON.stringify(Array.from(files(dir)).filter((x) => !/^(auth|tg)\//.test(x[0])));
    const r = await bring(B, WHOLE);
    is([r.status, r.json && r.json.why, n, (await RC.get(B, '/ui/api/keep')).json.empty, JSON.stringify(Array.from(files(dir)).filter((x) => !/^(auth|tg)\//.test(x[0]))) === before], [422, 'content', 3, true, true], '7 an archive the server cannot start on: taken back whole, the server runs');
    await B.close();
}

async function checkPing() {
    const B = await start(tmpDir()), k = await RC.pairCar(B, CARS[0]), p = await pairPhone(B);
    const r = (await RC.send(B, { path: '/api/v1/ping', headers: bearer(k, { 'x-car-id': CARS[0] }) }));
    is([r.status, Object.keys(r.json).slice(0, 5), r.json.ok, r.json.car, r.json.format, r.json.maxBody, r.json.features], [200, ['ok', 'time', 'car', 'format', 'maxBody'], true, CARS[0], 1, 1048576, ['trips.1', 'logs.1', 'cams.1', 'faults.1', 'dash.1']], '8 the car\'s ping: all it had, and features');
    const a = await RC.send(B, { path: '/api/app/v1/ping', headers: bearer(p) });
    is([a.status, a.json && a.json.ok, a.json && a.json.version, a.json && a.json.features], [200, true, R.VERSION, ['trips.1', 'car.1', 'records.1', 'health.1', 'faults.1', 'papers.1', 'upload.1', 'say.1', 'me.1']], '8 the phone\'s ping');
    is([(await RC.send(B, { path: '/api/app/v1/ping' })).status, (await RC.send(B, { path: '/api/app/v1/ping', headers: bearer(k) })).status, (await RC.send(B, { path: '/api/v1/ping', headers: bearer(p, { 'x-car-id': CARS[0] }) })).status], [401, 401, 401], '8 each with its own key only');
    await B.close();
    const C = await start(tmpDir(), null, { RECV_CAMS: 'off', RECV_DASH: 'off' }), c = await RC.pairCar(C, CARS[0]);
    is((await RC.send(C, { path: '/api/v1/ping', headers: bearer(c, { 'x-car-id': CARS[0] }) })).json.features, ['trips.1', 'logs.1', 'faults.1'], '8 what is switched off is not named');
    await C.close();
}

async function checkBridge() {
    const T = require(path.join(ROOT, 'server', 'tg', 'main.js')), dir = tmpDir(), d = path.join(dir, 'tg'), J = lib('keep_job');
    put(dir, 'tg/out/papers.json', { v: 1, spent: { 202612: 1.25 }, papers: [{ n: 50, u: [1], mg: null, at: NOW, note: null, re: null, of: null, pages: [{ f: null, kind: 'photo', mid: 1, name: '50-1.jpg', size: 5 }], state: 'read', tries: 1, bills: 1, next: 0, why: null, told: null, result: [], model: null, usd: 0, done: NOW }] });
    put(dir, 'tg/out/papers/50-1.jpg', JPG('x'));
    put(dir, 'tg/out/prices.json', { v: 1, prices: [{ n: 9, at: NOW }] });
    put(dir, 'tg/out/chat.json', { chat_id: 555000987, bound_at: 1, bind_n: 1 });
    put(dir, 'tg/out/sent.json', { v: 1, sent: [{ id: 'trip-a-1', at: NOW, ok: true }, { id: 'trip-b-1', at: NOW, ok: true }] });
    put(dir, 'tg/in/control.json', { bind: null, unbind_n: 0, test_n: 0 });
    let wake = [];
    const b = T.start({ env: { TG_DATA: d }, sink: () => {}, over: { now: () => NOW, sleep: () => new Promise((r) => wake.push(r)) } });
    const until = async (f) => { for (let i = 0; i < 100 && !f(); i++) { wake.splice(0).forEach((r) => r()); await new Promise((r) => setTimeout(r, 20)); } return f(); };
    await until(() => (readJ(path.join(d, 'out/status.json')) || {}).why === 'no_token');
    put(dir, 'tg/in/control.json', { bind: null, unbind_n: 0, test_n: 0, forget: { n: 1, all: false, ids: [sha('trip-a-1')] } });
    ok(await until(() => readJ(path.join(d, 'out/sent.json')).sent.length === 1), '9 the bridge forgets one message', readJ(path.join(d, 'out/sent.json')));
    // «Удалить всё» while it runs, with its memory full
    await J.put(dir, { kind: 'wipe', what: 'all' });
    await J.begin({ root: dir, log: { info() {}, warn() {}, error() {} } });
    const gone = await until(() => { const p = readJ(path.join(d, 'out/papers.json')), s = readJ(path.join(d, 'out/sent.json')), q = readJ(path.join(d, 'out/prices.json')), st = readJ(path.join(d, 'out/state.json')); return !!(p && s && q && st && st.applied.forget_n === 2 && !p.papers.length && !s.sent.length && !q.prices.length); });
    is([gone, readJ(path.join(d, 'out/papers.json')) && readJ(path.join(d, 'out/papers.json')).spent, fs.readdirSync(path.join(d, 'out/papers')), readJ(path.join(d, 'out/chat.json')).chat_id], [true, { 202612: 1.25 }, [], 555000987], '9 everything: its lists and pages are gone and stay gone, the month\'s money and the chat stay');
    const end = async (x) => { const closing = x.close(); wake.splice(0).forEach((r) => r()); await closing; };
    await end(b);
    // state.json is lost later on: that old «Удалить всё» is not done again to what came since
    fs.unlinkSync(path.join(d, 'out/state.json'));
    put(dir, 'tg/out/prices.json', { v: 1, prices: [{ n: 12, at: NOW }] });
    const c = T.start({ env: { TG_DATA: d }, sink: () => {}, over: { now: () => NOW, sleep: () => new Promise((r) => wake.push(r)) } });
    let looks = 0;
    await until(() => ++looks > 25);
    is(readJ(path.join(d, 'out/prices.json')).prices.map((x) => x.n), [12], '9 a bridge that lost its state does not forget a second time');
    await end(c);
}

const OWN_NAMES = ['prices', 'wheels', 'health', 'records'];

async function checkNames() {
    let S = await start(tmpDir());
    const k = await fill(S), dir = S.dir, car = CARS[0], rep = path.join(dir, 'reports', car), trips = path.join(dir, 'cars', car, 'trips'), own4 = () => OWN_NAMES.map((n) => { const f = path.join(rep, n + '.json'); return fs.existsSync(f) ? sha(fs.readFileSync(f)) : null; });
    S = await start(dir);
    await sweeps(S, 4);
    const was = own4(), got = [];
    ok(was.every(Boolean), '10 the car has all four files', was);
    let answer = null;
    for (const name of OWN_NAMES.concat('Prices', 'HEALTH')) {
        const meta = { v: 1, car, trip: name, seq: 0, n: 1, final: true, why: 'end', app: '0.45.2', node: 'v8.16.2', boot: 'b-' + name, clock: 'ok', off_ms: T0, tz_min: 60, mono0: 0, mono1: 0, rows: 1, cols: F.KEYS.length + 3, upd: {}, lost: 0 };
        const gz = zlib.gzipSync(F.segmentText(meta, F.KEYS, [[T0, 0, F.freshHex(new Array(F.KEYS.length).fill(false), F.KEYS.length)].concat(F.KEYS.map(() => '')).join(',')]));
        answer = await RC.upload(S, k.car[0], { gz, sha: sha(gz), meta });
        got.push([answer.status, answer.json.error, answer.json.retry, answer.json.detail]);
    }
    is(got, got.map(() => [400, 'bad_header', 'never', 'x-trip-id']), '10 a trip called like one of the car\'s own files is refused, in capitals too, as an id that is none');
    await sweeps(S, 4);
    is([own4(), fs.readdirSync(trips).length], [was, 4], '10 ... those files are as they were, and no such trip is there');

    // the car's own code on that very answer: it keeps the segment, and the next trip is not held up
    const flash = tmpDir(), odd = '00000001_prices_000000.csv.gz', next = '00000002_20261216-1000-next01_000000.csv.gz';
    put(flash, 'rec/q/' + odd, 'made up'); put(flash, 'rec/q/' + next, 'made up too');
    const store = new RecStore({ dataDir: flash, version: '0.45.2', log: { info() {}, warn() {}, error() {} } }), blocks = [];
    store.start();
    await store.ready;
    const up = { _finished() {}, _ok() {}, _setBlock: (why) => blocks.push(why), _backoffBlock: () => blocks.push('backoff'), now: Date.now, mono: Date.now, _mark: (m, name, why) => store[m](name, why) };
    await Uploader.prototype._afterSegment.call(up, store.list().find((e) => e.name === odd), { status: answer.status, json: answer.json, err: null });
    const at = (d) => fs.readdirSync(path.join(flash, 'rec', d)), stats = store.stats();
    is([at('bad'), at('q'), store.list().map((e) => e.name), blocks, stats.badSegs, stats.lostSegs], [[odd], [next], [next], [], 1, 0], '10 the car puts that segment aside and has it still; the next trip goes on');

    // such trips from before
    await S.close();
    const from = k.trips[1];
    OWN_NAMES.forEach((name, i) => {
        fs.cpSync(path.join(trips, from), path.join(trips, name), { recursive: true });
        const t = readJ(path.join(trips, name, 'trip.json'));
        put(dir, 'cars/' + car + '/trips/' + name + '/trip.json', JSON.parse(JSON.stringify(Object.assign(t, { trip: name })).split('0000000000b1').join('0000000000c' + i)));
    });
    S = await start(dir);
    await sweeps(S, 6);
    is([own4(), (await RC.get(S, '/ui/api/trips')).json.total], [was, 9], '10 trips of such names that lie here from before: seen, and no report of them lies on those files');
    is((await RC.get(S, '/ui/api/trip?car=' + car + '&trip=prices')).status, 200, '10 ... their pages open');
    const a = await download(S), l = untar(a.buf).map((x) => x.rel), page = (await RC.get(S, '/ui/api/keep')).json;
    is([l.filter((f) => /\/trips\/(prices|wheels|health|records)\//.test(f)), l.filter((f) => /\/(prices|wheels)\.json$/.test(f)).length, OWN_NAMES.every((n) => page.unknown.indexOf('cars/' + car + '/trips/' + n + '/trip.json') >= 0)], [[], 2, true], '10 ... they are not in the archive (no server would take it), the page names them; the prices and the wheels are');
    const N = await start(tmpDir());
    is((await bring(N, a.buf)).status, 200, '10 ... and that archive comes in');
    await N.close();
    const mine = () => ['prices', 'wheels'].map((n) => sha(fs.readFileSync(path.join(rep, n + '.json'))));
    for (const name of OWN_NAMES) {
        NOW += MIN;
        const r = await remove(S, { what: 'trip', car, trip: name });
        is([r.status, fs.existsSync(path.join(trips, name)), mine(), readJ(path.join(rep, 'health.json')).trips.length], [200, false, [was[0], was[1]], 5], '10 the deletion of the trip ' + name + ': it is gone, the prices, the wheels and the history are as they were');
    }
    await S.close();
    const Rep = lib('report_store').RepStore, rs = new Rep(dir), before = mine();
    await rs.ensure();
    const no = await rs.writeReport(car, 'prices', { v: 1 }).then(() => 'written', (e) => e.code);
    for (const n of ['prices', 'wheels', 'health']) await rs.dropReport(car, n);
    is([no, await rs.readReport(car, 'prices'), mine(), before, fs.existsSync(path.join(rep, 'health.json'))], ['trip_name', null, before, before, true], '10 the report of a trip never is one of those files: not written, not read, not dropped (as of a copy)');
}

async function checkTake() {
    let S = await start(tmpDir());
    await fill(S);
    const dir = S.dir, car = CARS[0], rep = 'reports/' + car + '/';
    S = await start(dir);

    // the password
    const e = async (b) => { const r = await ask(S, b); return [r.status, r.json && r.json.error, r.json && r.json.path]; };
    is([await e({ pass: 'not the password' }), await e({ pass: undefined }), await e({ pass: '' })], [[422, 'wrong_pass', undefined], [422, 'wrong_pass', undefined], [422, 'wrong_pass', undefined]], '10 no archive without the password');
    for (const q of ['', '?keys=1', '?t=', '?t=' + 'A'.repeat(43)]) { const r = await RC.get(S, '/data/export' + q); ok(r.status === 403 && /Нужен пароль/.test(r.text) && !/x-tar/.test(r.headers['content-type']), '10 a session alone takes nothing: /data/export' + q, [r.status, r.headers['content-type']]); }
    let way = await wayTo(S);
    const one = await RC.get(S, way), two = await RC.get(S, way);
    is([one.status, two.status], [200, 403], '10 with the password: one archive, once');
    way = await wayTo(S);
    ok(!untar((await RC.get(S, way + '&keys=1')).buf).some((x) => x.rel === 'keys.json'), '10 the keys only when the tick was there with the password');
    way = await wayTo(S);
    NOW += MIN + 1;
    is((await RC.get(S, way)).status, 403, '10 ... and only for a minute');
    is(((await RC.get(S, '/data?old=1')).text.match(/data\/export/) || []).length, 0, '10 the old look sends him to the page that asks');

    // *.bad
    const bads = ['papers/cards.json.bad', 'papers/index.json.bad', 'papers/marks.json.bad', 'papers/me.json.bad', 'papers/uploads.json.bad', rep + 'health.json.bad', rep + 'prices.json.bad', rep + 'wheels.json.bad'];
    bads.forEach((f) => put(dir, f, '{"v":1,"x":"CANARY-DELETED'));
    const b = await download(S), st = (await RC.get(S, '/ui/api/keep')).json;
    is([b.status, untar(b.buf).filter((x) => /\.bad$/.test(x.rel)).map((x) => x.rel), b.buf.includes('CANARY'), st.aside, st.unknown], [200, [], false, bads.filter((f) => !/health/.test(f)), []], '10 no *.bad is in the archive; the page names those that were his');
    const E = await start(tmpDir());
    put(E.dir, 'papers/index.json.bad', '{');
    is([(await RC.get(E, '/ui/api/keep')).json.empty, (await bring(E, b.buf)).status], [false, 409], '10 a server with nothing but such a file is not empty');
    await E.close();
    bads.forEach((f) => fs.unlinkSync(path.join(dir, f)));

    // what cannot be read
    const Out = lib('keep_out'), direct = async (keys) => { const l = []; try { await Out.write({ root: dir, cfg: { tz: 'UTC', currency: 'RSD' }, version: 'x', keys, now: NOW, out: async (x) => { l.push(Buffer.from(x)); } }); } catch (x) { return [x.file, x.code, Buffer.concat(l).includes('MANIFEST.json')]; } return ['whole']; };
    const root = process.getuid && process.getuid() === 0;
    for (const f of [rep + 'index.json', rep + 'health.json', rep + 'tyres.json', rep + 'state.json', 'cams/in/marks.json', 'papers/index.json', 'keys.json', 'phones.json']) {
        const file = path.join(dir, f), keys = /^(keys|phones)/.test(f), good = fs.existsSync(file) ? fs.readFileSync(file) : null;
        fs.writeFileSync(file, good ? good.subarray(0, good.length - 3) : '{"v":1,"trips":[');
        const r = await ask(S, { keys });
        is([r.status, r.json.error, r.json.text.includes('data/' + f + ' (он повреждён)'), r.json.path, await direct(keys)], [500, 'unreadable', true, undefined, [f, 'broken', false]], '10 ' + f + ' is cut: no archive, the answer names it');
        if (keys) is((await ask(S, { keys: false })).status, 200, '10 ... without the tick it is not needed');
        fs.writeFileSync(file, good || '{"v":1,"trips":[]}');
        if (root) continue;
        fs.chmodSync(file, 0);
        const q = await ask(S, { keys });
        is([q.status, q.json.error, q.json.text.includes('data/' + f + ' (ошибка EACCES)') && /chown/.test(q.json.text), await direct(keys)], [500, 'unreadable', true, [f, 'EACCES', false]], '10 ' + f + ' without the right to read: the same');
        fs.chmodSync(file, 0o600);
        if (!good) fs.unlinkSync(file);
    }
    // it breaks between the password and the end of the download
    const ix = path.join(dir, rep, 'index.json'), good = fs.readFileSync(ix);
    way = await wayTo(S);
    fs.writeFileSync(ix, good.subarray(0, good.length - 3));
    const cut = await RC.get(S, way).then((r) => 'whole ' + r.status, () => 'cut off'), said = (await RC.get(S, '/ui/api/keep')).json;
    is([cut, said.busy, !!said.broke && said.broke.text.includes('data/' + rep + 'index.json (он повреждён)')], ['cut off', null, true], '10 it breaks while the archive is on its way: cut off, and the page says which file and why');
    fs.writeFileSync(ix, good);
    is([(await download(S)).status, (await RC.get(S, '/ui/api/keep')).json.broke], [200, null], '10 ... mended, the next one is whole and the word is gone');
    if (!root) {
        const seg = Array.from(files(dir, 'cars').keys()).find((f) => /\.csv\.gz$/.test(f));
        fs.chmodSync(path.join(dir, seg), 0);
        is([await RC.get(S, await wayTo(S)).then(() => 'whole', () => 'cut off'), ((await RC.get(S, '/ui/api/keep')).json.broke || { text: '' }).text.includes('data/' + seg)], ['cut off', true], '10 a minute of a trip that cannot be read: the same');
        fs.chmodSync(path.join(dir, seg), 0o600);
    }
    await S.close();
}

/** README's own lines, as a shell runs them for a user whose files everybody may read (umask 022); sudo: a stand-in that only runs the rest. */
function checkReadme() {
    const text = fs.readFileSync(path.join(ROOT, 'server', 'README.md'), 'utf8'), blocks = (text.match(/```sh\n[\s\S]*?```/g) || []).map((b) => b.replace(/^```sh\n|```$/g, '')), home = tmpDir(), srv = path.join(home, 'dash/server'), bin = path.join(home, 'bin');
    fs.mkdirSync(bin, { recursive: true });
    fs.writeFileSync(path.join(bin, 'sudo'), '#!/bin/sh\nexec "$@"\n', { mode: 0o755 });
    fs.writeFileSync(path.join(bin, 'nano'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
    put(home, 'dash/server/data/cars/x', 'made up');
    put(home, 'dash/server/.env.example', 'RECV_TG_TOKEN=\n');
    const sh = (b) => spawnSync('sh', ['-c', 'umask 022\n' + b], { cwd: srv, encoding: 'utf8', env: { PATH: bin + ':' + process.env.PATH, HOME: home } }), mode = (f) => (fs.statSync(f).mode & 0o777).toString(8);
    const env = blocks.find((b) => /cp \.env\.example \.env/.test(b)), copy = blocks.find((b) => /tar czf .*catrec-/.test(b)), a = sh(env), b = sh(copy), tgz = fs.readdirSync(home).filter((f) => /^catrec-.*\.tgz$/.test(f));
    is([a.status, mode(path.join(srv, '.env'))], [0, '600'], '10 README: .env is for its owner alone');
    is([b.status, tgz.length, tgz.map((f) => mode(path.join(home, f))), tgz.length ? spawnSync('tar', ['tzf', path.join(home, tgz[0])], { encoding: 'utf8' }).stdout.split('\n').filter((x) => x === '.env' || x === 'data/cars/x') : null], [0, 1, ['600'], ['data/cars/x', '.env']], '10 README: so is the copy of all of it');
    const lo = /`--logout-all`[\s\S]*?\n- `--unlock`/.exec(text)[0];
    ok(/телефон/.test(lo) && /ключ[аи]? машин/i.test(lo) && /Telegram/.test(lo) && /остаются|не закрывает/.test(lo), '10 README: what --logout-all leaves in', lo);
}

/* ---------------- --big: the memory ---------------- */

/** A server of its own process: its port, then its highest resident memory when it is asked to stop. */
async function child(dir, arg) {
    const p = spawn(process.execPath, ['--max-old-space-size=160', __filename, arg || '--serve', dir], { stdio: ['pipe', 'pipe', 'inherit'] });
    let text = '', port = null;
    const lines = [];
    await new Promise((resolve, reject) => { p.stdout.on('data', (x) => { text += x; const l = text.split('\n'); text = l.pop(); lines.push(...l); if (port === null && lines[0]) { port = Number(lines[0]); resolve(); } }); p.on('exit', (c) => reject(new Error('exit ' + c))); });
    return { port, pid: p.pid, stop: () => new Promise((resolve) => { p.on('exit', () => resolve(Number(lines[lines.length - 1]))); p.stdin.write('stop\n'); }) };
}
async function serve(dir, die) {
    const srv = await R.start({ env: RC.envFor(dir, { RECV_TZ: 'UTC' }), sink: () => {}, over: { scrypt: RC.SCRYPT_FAST, reportFirstMs: 100 * HOUR, minFree: 0, maxBytes: 1e13, reportHook: () => { if (die && fs.existsSync(path.join(dir, 'keep/job.json'))) process.kill(process.pid, 'SIGKILL'); } } });
    process.stdout.write(srv.port + '\n');
    process.stdin.on('data', () => srv.close().then(() => { process.stdout.write('\n' + Math.round(process.resourceUsage().maxRSS / 1024) + '\n', () => process.exit(0)); }));
}
async function big(mb) {
    const src = tmpDir(), dst = tmpDir(), tar = path.join(tmpDir(), 'big.tar'), S = await start(src);
    const key = await RC.pairCar(S, CARS[0]);
    await drive(S, CARS[0], key, '20261212-1000-seed01', T0 - DAY, [1000, 1040], 40, 5);
    await S.close();
    // the same trip many times under other names, its minutes made as long as a full one
    const from = path.join(src, 'cars', CARS[0], 'trips'), seed = readJ(path.join(from, '20261212-1000-seed01/trip.json')), n = Math.round(mb / 5), junk = crypto.randomBytes(1048576);
    for (let i = 0; i < n; i++) {
        const name = '20250101-' + String(i).padStart(4, '0') + '-big001', d = path.join(from, name, 'seg');
        fs.mkdirSync(d, { recursive: true });
        for (let s = 0; s < 5; s++) {
            const f = String(s).padStart(6, '0');
            junk.writeUInt32LE(i * 5 + s, 0);
            fs.writeFileSync(path.join(d, f + '.csv.gz'), junk);
            fs.copyFileSync(path.join(from, '20261212-1000-seed01/seg', f + '.json'), path.join(d, f + '.json'));
        }
        fs.writeFileSync(path.join(from, name, 'trip.json'), JSON.stringify(Object.assign({}, seed, { trip: name })));
    }
    // and very many small ones
    const logs = path.join(src, 'cars', CARS[1], 'trips/20250101-0000-many01/seg');
    fs.mkdirSync(logs, { recursive: true });
    for (let i = 0; i < 8000; i++) fs.writeFileSync(path.join(logs, String(i).padStart(6, '0') + '~0a0b0c0d.csv.gz'), 'x' + i);
    const a = await child(src), sa = await RC.login({ port: a.port }), t0 = Date.now();
    const way = (await RC.send({ port: a.port }, { method: 'POST', path: '/ui/api/keep/export', body: JSON.stringify({ pass: RC.PASS }), headers: { cookie: sa.cookie, 'x-csrf-token': sa.csrf, 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' } })).json.path;
    await new Promise((resolve, reject) => http.get({ host: '127.0.0.1', port: a.port, path: way, headers: { cookie: sa.cookie } }, (r) => { const w = fs.createWriteStream(tar); r.pipe(w); w.on('finish', resolve); r.on('error', reject); }).on('error', reject));
    const t1 = Date.now(), rssOut = await a.stop(), size = fs.statSync(tar).size, b = await child(dst), sb = await RC.login({ port: b.port }), t2 = Date.now();
    const ans = await new Promise((resolve, reject) => {
        const q = http.request({ host: '127.0.0.1', port: b.port, method: 'POST', path: '/data/import', headers: { cookie: sb.cookie, 'x-csrf-token': sb.csrf, 'content-type': 'application/x-tar', 'content-length': size, 'sec-fetch-site': 'same-origin' } }, (r) => { let t = ''; r.on('data', (x) => { t += x; }); r.on('end', () => resolve([r.statusCode, t])); });
        q.on('error', reject);
        fs.createReadStream(tar).pipe(q);
    });
    const t3 = Date.now(), rssIn = await b.stop(), x = files(src, 'cars'), y = files(dst, 'cars');
    console.log('archive ' + Math.round(size / 1048576) + ' MB, ' + x.size + ' files; out: ' + rssOut + ' MB resident at the most, ' + (t1 - t0) / 1000 + ' s; in: ' + rssIn + ' MB, ' + (t3 - t2) / 1000 + ' s; heap limit 160 MB, node ' + process.version);
    ok(ans[0] === 200, 'big: it came in', ans);
    ok(x.size === y.size && Array.from(x).every(([f, h]) => y.get(f) === h), 'big: every file with the same sha256', [x.size, y.size]);
    ok(rssOut < 256 && rssIn < 256, 'big: both under the container\'s 256 MB', [rssOut, rssIn]);
}

async function main() {
    for (const x of ['--serve', '--die']) if (process.argv.indexOf(x) > 0) return serve(process.argv[process.argv.indexOf(x) + 1], x === '--die');
    const t0 = Date.now(), b = process.argv.indexOf('--big');
    const parts = b > 0 ? [() => big(Number(process.argv[b + 1]) || 1000)] : [checkOut, checkIn, checkWhole, checkHarm, checkWho, checkAway, checkStuck, checkCut, checkDeath, checkPing, checkBridge, checkNames, checkTake, checkReadme];
    for (const f of parts) {
        try { await f(); } catch (e) { ok(false, (f.name || 'big') + ' could not go on', e && e.stack || e); }
    }
    TMP.forEach((d) => fs.rmSync(d, { recursive: true, force: true }));
    console.log((failed ? 'FAIL' : 'ok') + ' keep_check: ' + passed + ' passed, ' + failed + ' failed (' + ((Date.now() - t0) / 1000).toFixed(1) + ' s)');
    process.exit(failed ? 1 : 0);
}
main();
