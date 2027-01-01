'use strict';
/**
 * keep_check.js - checks everything out, in and away (server/KEEP.md, server/lib/keep_*.js): the real receiver on 127.0.0.1, trips made by the
 * real shared/rec_format.js, two folders. Offline; every number, name, key and text is made up.
 *
 *   node tools/keep_check.js [--verbose] [--only checkOut,checkFit]        about 3 minutes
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
 *  16. The disk: a file, a link, a pipe, a folder without rights in place of anything: every start comes up, every job ends.
 *  17. The clock: an archive is taken ten years behind and ten years ahead, and a clock that jumps puts no file into unread/.
 *  18. Columns: a trip counts 512 names, by upload and by archive.   19. Lists that their writers cut: longer ones are not let in.
 *  20. The recount after an import: its pace, and what the pages say meanwhile.   21. What is damaged is named, in words and not by path.
 *  23. What 0.50.0 writes: every kind of broken copy, papers that could not be read, new fields: known, judged, taken along, deleted; its limits on what came in an archive.
 *  24. Nothing of his goes by itself: one of everything under a clock ten years on, back and ten years behind; the lists that are full move their oldest rows into the files of
 *      their years; each copy of a broken file stays until he deletes it, by a button of its own.
 *  22. 20 000 made-up files that the judge lets in: no page and no route of the phone answers 500.
 *   8. The pings: what they had and `features`.
 *   9. The bridge forgets too.
 *  10. A trip that is called like one of the car's own files (prices, wheels, health, records): refused at the upload, by an answer with which the car keeps it, and in an
 *      archive; one that lies here from before touches none of those files, nor does its deletion.
 *      *.bad is in no archive. A file that the archive must have and that cannot be read: no archive, and its name. The password before each archive, for one download.
 *      A camera mark that he accepted outlives its trip. README's commands: nobody else reads the copy and .env.
 *  11. Every archive that this server gives is taken back by this version, whatever lies broken or too big on its disk: the file is named on the page and in the list, travels
 *      in unread/ byte for byte and is opened by nobody. A refusal names the file and what to do.
 *  12. The numbers under which papers and prices are passed over: an archive's word goes only as far as its records; after «Удалить всё» both work.
 *  13. The biggest archive that is let in: the process lives through every page, in a heap of 256 MB. What the weight says of a JSON against what it takes.
 *  14. A car's deletion that is killed leaves no photo without its paper; what came between the last look and the stop is not written over; the cars that «Данные» counts can be
 *      deleted one by one; the other app's recording of a trip is named; the bridge forgets one car's intervals.
 *  15. A file that no writer of this server could have written is not let in, by name, and goes out in unread/, named before the download. The bytes of a trip are counted, the
 *      times of a key and of a report are none ahead of the clock.
 *  16. A folder for a file, a file for a folder, a link, no right: every start comes up, every deletion ends and none goes through a link; an archive that cannot be whole is
 *      refused before its first byte.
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
const Core = require(path.join(ROOT, 'shared', 'dash'));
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
/** All the bytes of a folder's files. */
const sizeOf = (d) => fs.readdirSync(d).reduce((n, f) => n + fs.statSync(path.join(d, f)).size, 0);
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

const dash = (id, rev) => Object.assign(Core.blank(id), { name: 'Made up', id, rev });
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
    put(dir, 'reports/' + CARS[0] + '/wheels.json', { v: 1, marks: [{ at: T0 - 200 * DAY, set: 1 }] });
    put(dir, 'reports/' + CARS[0] + '/prices.json', { v: 1, prices: [{ id: 'price-1', odo: 1100, lo: 1090, t: T0 - 2 * DAY, litres: 21, more: false, value: 1.5, per: 'l', cur: 'EUR', at: T0 - DAY, n: 7 }] });
    put(dir, 'reports/prices_seen.json', { v: 1, n: 7 });
    put(dir, 'reports/bmw_faults.json', { v: 1, car: '0123456789abcdef', at: T0 - DAY, n: 1, whole: true, base: T0 - 9 * DAY, seen: { '41:480A11': { first: T0 - 5 * DAY, last: T0 - DAY, gone: null } } });
    put(dir, 'reports/bmw_car.json', { v: 1, mark: '0123456789abcdef', car: CARS[0] });
    put(dir, 'papers/index.json', { v: 1, seen: N2, done: [], gone: [N1 - 9000], papers: [paperRec(N1, CARS[0]), paperRec(N2, CARS[1], { title: 'Other works', total: 41300, currency: 'RSD' })] });
    put(dir, 'papers/files/' + N1 + '-1.jpg', JPG('one'));
    put(dir, 'papers/files/' + N2 + '-1.jpg', JPG('two'));
    put(dir, 'papers/unread/' + (N2 + 1) + '-1.jpg', JPG('unread'));                                   // (one that could not be read)
    put(dir, 'papers/unread/' + (N2 + 1) + '.json', JSON.stringify({ v: 1, n: N2 + 1, up: 'e'.repeat(32), at: N2, why: 'nothing', note: null, of: null }));
    put(dir, 'papers/cards.json', { v: 1, cars: { [CARS[0]]: { n: 1, set: { title: { v: 'Made-up car', at: T0 } }, revs: {}, skip: [], seen: [] } } });
    put(dir, 'papers/me.json', { v: 1, tone: 'dry', adapt: true, asked: 'done', loose: 0, lines: [], grown: null, ids: [], salt: '0123456789abcdef', seen: [] });
    const mark = (id, car, o) => Object.assign({ id, car, t: T0 - DAY, lat: 1.25, lon: 2.25, hdg: null, kmh: 50, kind: 'not_here', recv: T0 - DAY, state: 'accepted' }, o);
    put(dir, 'cams/in/marks.json', { v: 1, marks: [mark('m-1', CARS[0], { trip: k.trips[2], hide: 'scdb:CANARY-RECORD', k: 1234567891 }), mark('m-2', CARS[1], { hide: 'osm:777', k: 1234567892 }), mark('m-3', CARS[1], { state: 'pending', k: 1234567893 })] });
    put(dir, 'cams/in/manual.json', MANUAL);
    put(dir, 'cams/in/settings.json', { v: 1, countries: { RS: { mode: 'all' } }, sources: {}, accept: [], refresh_n: 2, at: 4 });
    put(dir, 'dash/' + CARS[0] + '/u_abc123.json', { v: 1, n: 5, at: T0 - DAY, doc: dash('u_abc123', 1) });
    put(dir, 'dash/' + CARS[0] + '/old/u_abc123.1.json', dash('u_abc123', 1));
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
    is([st.unknown, st.n.trips, st.n.papers, st.n.pages, st.empty, st.cars.map((c) => [c.car, c.trips, c.keys]), st.phones, st.connected], [['notes.txt', 'papers/link'], 5, 2, 3, false, [[CARS[0], 4, 2], [CARS[1], 1, 1]], 1, { telegram: true, bmw: true }], '1 the page: what is there, and the names nobody knows');

    const r = await download(A), list = untar(r.buf), by = new Map(list.map((x) => [x.rel, x])), m = JSON.parse(list[list.length - 1].body);
    WHOLE = r.buf;
    is([r.status, r.headers['content-type'], /^attachment; filename="catkeep-2026-12-1\d\.tar"$/.test(r.headers['content-disposition']), list[list.length - 1].rel, m.format, m.v, m.n, m.unknown], [200, 'application/x-tar', true, 'MANIFEST.json', 'catkeep-export', 1, { trips: 5, papers: 2, pages: 3, logs: 2 }, 2], '2 the archive and its list');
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
    const heavy = '[' + '[],'.repeat(1.2e6) + '[]]', part = '[' + '[],'.repeat(4.5e5) + '[]]', seg0 = 'cars/a/trips/20261216-1000-heavy1/seg/000000';
    const cases = [
        ['a path that climbs out', bad('../keep-check-outside-' + process.pid), 'name'], ['... in the middle', bad('papers/files/../../../x'), 'name'], ['an absolute path', bad(out), 'name'], ['a backslash', bad('papers\\x'), 'name'],
        ['the password\'s file', bad('auth/owner.json'), 'name'], ['the keys\' file under its own name on the disk', bad('phones.json'), 'name'], ['a bought base', bad('cams/in/paid/scdb/a.csv'), 'name'], ['a file for the bridge', bad('tg/queue/trip-a.json'), 'name'], ['a trip called like the car\'s prices', bad('cars/a/trips/prices/trip.json'), 'name'], ['... its wheels', bad('cars/a/trips/wheels/seg/000000.csv.gz'), 'name'], ['... its history', bad('cars/a/trips/health/trip.json'), 'name'], ['... its records, in capitals', bad('cars/a/trips/RECORDS/trip.json'), 'name'], ['a report that would lie on the prices', bad('reports/a/Prices.json'), 'name'], ['a broken file that was put aside', bad('papers/index.json.bad'), 'name'], ['the import\'s own folder', bad('keep/job.json'), 'name'],
        ['a link', tarOf([a, { rel: 'papers/index.json', type: '2', link: '/etc/passwd' }]), 'kind'], ['a hard link', tarOf([a, { rel: 'papers/index.json', type: '1', link: 'papers/me.json' }]), 'kind'], ['a folder', tarOf([{ rel: 'papers/', type: '5' }, a]), 'kind'], ['a pipe', tarOf([{ rel: 'papers/index.json', type: '6' }]), 'kind'], ['an extended header', tarOf([{ rel: 'papers/index.json', type: 'x', body: '30 path=../../x\n' }]), 'kind'],
        ['a name twice', tarOf([a, a]), 'twice'], ['... in capitals', tarOf([{ rel: 'cars/a/trips/20261216-ABCD/seg/000000.json', body: '1' }, { rel: 'cars/a/trips/20261216-abcd/seg/000000.json', body: '1' }]), 'twice'],
        ['a size over any file\'s', Buffer.concat([head('papers/me.json', 3e9), Buffer.alloc(4096)]), 'big'], ['a size over what it brings', Buffer.concat([head('papers/files/5-1.jpg', 60e6), Buffer.alloc(4096)]), 'cut'], ['a size over what this kind can be', Buffer.concat([head('papers/me.json', 60e6), Buffer.alloc(4096)]), 'big'],
        ['cut in the middle', WHOLE.subarray(0, Math.floor(WHOLE.length / 2)), 'cut'], ['cut before its end', WHOLE.subarray(0, WHOLE.length - 1024), 'cut'], ['nothing', Buffer.alloc(0), 'cut'], ['no archive', Buffer.alloc(3000, 'x'), 'format'], ['gzipped', zlib.gzipSync(WHOLE), 'format'],
        ['one byte changed', (() => { const b = Buffer.from(WHOLE), i = b.indexOf(good[1].body); b[i + 20] ^= 1; return b; })(), 'sum'], ['a file that the list does not have', tarOf([a, tr], { manifest: (m) => Object.assign(m, { files: m.files.slice(0, 1) }) }), 'list'], ['a file in the list only', tarOf([a], { manifest: (m) => Object.assign(m, { files: m.files.concat({ path: 'papers/index.json', size: 1, sha256: sha('x') }) }) }), 'list'],
        ['one twice in the list', tarOf([a, tr], { manifest: (m) => Object.assign(m, { files: [m.files[0], m.files[0]] }) }), 'list'], ['no list', tarOf([a], { manifest: () => null }), 'format'], ['a list in one piece', tarOf([a], { text: (v) => JSON.stringify(v) }), 'format'], ['a list that breaks off', tarOf([a], { text: (v) => JSON.stringify(v).replace('"files":[', '"files":[\n').replace(/\]\}$/, '') }), 'format'],
        ['another format', tarOf([a], { manifest: (m) => Object.assign(m, { format: 'other' }) }), 'format'], ['a newer version', tarOf([a], { manifest: (m) => Object.assign(m, { v: 2 }) }), 'newer'],
        ['a file after the list', tarOf([a], { after: [tr] }), 'format'], ['something after the end', tarOf([a], { end: Buffer.concat([Buffer.alloc(1024), Buffer.from('more')]) }), 'format'],
        ['a trip of another name', trip((t) => Object.assign(t, { trip: '20261216-1000-another' })), 'content'], ['a minute that is a path', trip((t) => { t.segs[0].seq = '../../../../auth/x'; return t; }), 'content'], ['a trip without its parts', trip((t) => { delete t.gps_m; return t; }), 'content'],
        ['a file of RaceBox that is none', tarOf([{ rel: 'racebox/a/rb20261215T090000-0a0b0c/info.json', body: '{"v":1,"id":"rb20261215T090000-0a0b0c","t0":{}}' }]), 'content'],
        ['a minute whose summary would fill the memory (5 MB of brackets), in a trip without a trip.json', tarOf([{ rel: seg0 + '.csv.gz', body: 'x' }, { rel: seg0 + '.json', body: heavy }]), 'big'], ['such a trip.json', tarOf([{ rel: 'cars/a/trips/20261216-1000-heavy1/trip.json', body: heavy }]), 'big'],
        ['such lists, each of them small enough', tarOf([['papers/index.json', '"papers":[]'], ['papers/cards.json', '"cars":{}'], ['papers/marks.json', '"cars":{}'], ['cams/in/manual.json', '"items":[]']].map(([rel, x]) => ({ rel, body: '{"v":1,' + x + ',"pad":' + part + '}' }))), 'big']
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
    // the copies of broken files (report_io.js putAside) go with what they are a copy of
    const old = ['cams/in/marks.json.bad', 'faults/' + CARS[0] + '.json.bad2', 'papers/index.json.bad', 'papers/index.json.bad12', 'reports/' + CARS[0] + '/index.json.bad', 'reports/bmw_faults.json.bad2', 'tg/out/sent.json.bad2'];
    const more = ['cams/in/manual.json.bad', 'cams/in/settings.json.bad3', 'faults/' + CARS[1] + '.json.bad', 'papers/me.json.bad2', 'tg/out/papers.json.bad'];
    const odd = 'cams/in/marks.json.bad-mine', stay = () => old.concat(more, odd).filter((f) => fs.existsSync(path.join(dir, f)));
    old.concat(more, odd).forEach((f) => put(dir, f, '{'));
    await J.put(dir, { kind: 'wipe', what: 'car', car: CARS[0] });
    await J.begin({ root: dir, log: { info() {}, warn() {}, error() {} } });
    is(stay(), ['cams/in/marks.json.bad', 'papers/index.json.bad', 'papers/index.json.bad12'].concat(more, odd), '7 a car goes: the copies of broken files in its own folders go too, .bad2 and all; one of a common list stays, for it holds others too');
    await J.put(dir, { kind: 'wipe', what: 'all' });
    await J.begin({ root: dir, log: { info() {}, warn() {}, error() {} } });
    is(stay(), [odd], '7 everything goes: no copy of a broken file is left');
    fs.unlinkSync(path.join(dir, odd));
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

/** A text names this file in words, and no place on the disk; the log has the place. */
const saysFile = (t, f) => typeof t === 'string' && t.replace(/поездка \d\d\.\d\d\.\d{4}, \d\d:\d\d/g, 'поездка').includes(lib('keep_words').titleOf(f).replace(/поездка [\w-]+/g, 'поездка')) && !/data\/|\.json|chown|sudo/.test(t) && LOGS.some((l) => l.includes('"name":"' + f.slice(0, 100)));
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
        is([r.status, r.json.error, saysFile(r.json.text, f) && /\(он повреждён\)/.test(r.json.text), r.json.path, await direct(keys)], [500, 'unreadable', true, undefined, [f, 'broken', false]], '10 ' + f + ' is cut: no archive, the answer names it');
        if (keys) is((await ask(S, { keys: false })).status, 200, '10 ... without the tick it is not needed');
        fs.writeFileSync(file, good || '{"v":1,"trips":[]}');
        if (root) continue;
        fs.chmodSync(file, 0);
        const q = await ask(S, { keys });
        is([q.status, q.json.error, saysFile(q.json.text, f) && /\(нет прав\)/.test(q.json.text) && /«Нет доступа к файлам»/.test(q.json.text), await direct(keys)], [500, 'unreadable', true, [f, 'EACCES', false]], '10 ' + f + ' without the right to read: the same');
        fs.chmodSync(file, 0o600);
        if (!good) fs.unlinkSync(file);
    }
    // it breaks between the password and the end of the download
    const ix = path.join(dir, rep, 'index.json'), good = fs.readFileSync(ix);
    way = await wayTo(S);
    fs.writeFileSync(ix, good.subarray(0, good.length - 3));
    const cut = await RC.get(S, way).then((r) => 'whole ' + r.status, () => 'cut off'), said = (await RC.get(S, '/ui/api/keep')).json;
    is([cut, said.busy, !!said.broke && saysFile(said.broke.text, rep + 'index.json') && /\(он повреждён\)/.test(said.broke.text)], ['cut off', null, true], '10 it breaks while the archive is on its way: cut off, and the page says which file and why');
    fs.writeFileSync(ix, good);
    is([(await download(S)).status, (await RC.get(S, '/ui/api/keep')).json.broke], [200, null], '10 ... mended, the next one is whole and the word is gone');
    if (!root) {
        const seg = Array.from(files(dir, 'cars').keys()).find((f) => /\.csv\.gz$/.test(f));
        fs.chmodSync(path.join(dir, seg), 0);
        const q = await ask(S);
        is([q.status, q.json.error, q.json.path, saysFile(q.json.text, seg) && /\(нет прав\)/.test(q.json.text)], [500, 'unreadable', undefined, true], '10 a minute of a trip that cannot be read: refused before the first byte, with its name');
        fs.chmodSync(path.join(dir, seg), 0o600);
    }
    await S.close();
}

/* ---------------- 11: every archive of ours comes in again ---------------- */

const GONE = '20260101-1000-gone01', PAD = (mb, c) => (c || 'x').repeat(Math.round(mb * 1048576));
const cutOff = (rel) => (d) => { const f = path.join(d, rel); fs.writeFileSync(f, fs.readFileSync(f).subarray(0, 20)); };
const change = (rel, fn) => (d) => { const v = readJ(path.join(d, rel)); put(d, rel, fn(v) || v); };
/** The same JSON, so much longer; wide: with one letter that is not Latin. */
const pad = (rel, mb, wide) => change(rel, (v) => Object.assign({ pad: PAD(mb) + (wide ? '\u0436' : '') }, v));

/** From here on nothing waits for the disk's own flush (on a Mac each takes some 10 ms, and there are tens of thousands): all of it was done with it in the sections before. */
async function swift() {
    const x = await fs.promises.open(__filename);
    Object.getPrototypeOf(x).sync = async () => {};
    await x.close();
}

async function checkFit() {
    let S = await start(tmpDir());
    const k = await fill(S), base = S.dir, M = lib('keep_map'), C0 = CARS[0], trip = 'cars/' + C0 + '/trips/' + k.trips[1], rep = 'reports/' + C0 + '/', rb = 'racebox/' + CARS[1] + '/rb20261215T090000-0a0b0c/', TJ = trip + '/trip.json', INFO = rb + 'info.json', NO_MINUTE = 'a summary without its minute';
    const all = (...f) => (d) => f.forEach((x) => x(d)), photos = ['papers/files/' + N1 + '-1.jpg', 'papers/files/' + N2 + '-1.jpg'];
    // [what, the damage on the disk, what goes to unread/, while the server runs (else before it starts)]
    const cases = [
        ['nothing', () => {}, []],
        ['a trip.json cut while the server runs', cutOff(TJ), [TJ], true], ['... before it starts, which mends it', cutOff(TJ), []], ['an empty trip.json', (d) => put(d, TJ, ''), [TJ], true], ['a trip.json of another trip', change(TJ, (v) => { v.trip = 'another'; }), [TJ], true],
        ['a trip.json with a word for a number', change(TJ, (v) => { v.max.speed_kmh = 'fast'; }), [TJ], true], ['no trip.json', (d) => fs.unlinkSync(path.join(d, TJ)), [], true], ['a trip.json of 9 MB', pad(TJ, 9), [TJ], true], ['a trip.json that is brackets', (d) => put(d, TJ, '[' + '[],'.repeat(1.2e6) + '[]]'), [TJ], true],
        ['a RaceBox file with parts of a millisecond', change(INFO, (v) => { v.t0 += 0.457; v.t1 += 0.457; }), []], ['its info.json cut', cutOff(INFO), [INFO]], ['... without its end', change(INFO, (v) => { delete v.t1; }), [INFO]], ['... at no time', change(INFO, (v) => { v.t0 = 1e300; }), [INFO]], ['no info.json', (d) => fs.unlinkSync(path.join(d, INFO)), []],
        ['a minute\'s summary of 3 MB', pad(trip + '/seg/000001.json', 3), [trip + '/seg/000001.json'], true], ['... that is brackets', (d) => put(d, trip + '/seg/000001.json', '[' + '[],'.repeat(6e5) + '[]]'), [trip + '/seg/000001.json'], true], ['... cut', cutOff(trip + '/seg/000001.json'), [trip + '/seg/000001.json'], true], [NO_MINUTE, (d) => fs.unlinkSync(path.join(d, trip, 'seg/000001.csv.gz')), [], true],
        ['mine.json cut', cutOff('mine.json'), []], ['the cards cut', cutOff('papers/cards.json'), ['papers/cards.json'], true], ['the prices cut', cutOff(rep + 'prices.json'), [rep + 'prices.json'], true], ['the wheels cut', cutOff(rep + 'wheels.json'), [rep + 'wheels.json'], true], ['the faults cut', cutOff('faults/' + C0 + '.json'), ['faults/' + C0 + '.json']], ['the cameras\' settings cut', cutOff('cams/in/settings.json'), ['cams/in/settings.json']],
        ['his cameras cut', cutOff('cams/in/manual.json'), ['cams/in/manual.json']], ['BMW\'s faults cut', cutOff('reports/bmw_faults.json'), ['reports/bmw_faults.json']], ['how he is talked to, cut', cutOff('papers/me.json'), ['papers/me.json'], true], ['his marks cut', all((d) => put(d, 'papers/marks.json', { v: 1, cars: { [C0]: { n: 1, list: [] } } }), cutOff('papers/marks.json')), ['papers/marks.json'], true], ['how far the prices were taken, cut', cutOff('reports/prices_seen.json'), []],
        ['a dashboard cut', cutOff('dash/' + C0 + '/u_abc123.json'), []], ['a broken dashboard put aside, 1 MB', (d) => put(d, 'dash/' + C0 + '/u_abc124.json.broken', PAD(1)), []], ['the report of a trip that is gone, cut', cutOff(rep + GONE + '.json'), [rep + GONE + '.json']], ['... of 5 MB', pad(rep + GONE + '.json', 5), [rep + GONE + '.json']],
        ['a trip\'s folder with nothing in it', (d) => fs.mkdirSync(path.join(d, 'cars', C0, 'trips/20261201-1000-empty1'), { recursive: true }), []],
        ['the cards of 9 MB', pad('papers/cards.json', 9), ['papers/cards.json']], ['the faults of a car, 1 MB', pad('faults/' + C0 + '.json', 1), ['faults/' + C0 + '.json']], ['a dashboard of 300 KB', pad('dash/' + C0 + '/u_abc123.json', 0.3), ['dash/' + C0 + '/u_abc123.json'], true],
        ['camera marks that fill the memory', change('cams/in/marks.json', (v) => { v.marks = v.marks.concat(new Array(1.2e6).fill({})); }), ['cams/in/marks.json']], ['a log of 65 MB', (d) => { const f = path.join(d, 'cars', C0, 'logs', fs.readdirSync(path.join(d, 'cars', C0, 'logs'))[0]); fs.truncateSync(f, 65 * 1048576); }, null],
        ['the papers\' list of 29 MB', pad('papers/index.json', 29), ['papers/index.json']], ['... of 33 MB', pad('papers/index.json', 33), ['papers/index.json']],
        ['many lists, each small enough, together too much', all(pad('papers/cards.json', 5, true), pad('cams/in/manual.json', 3, true), pad(rep + 'wheels.json', 3.9, true), pad(rep + 'prices.json', 3, true)), [rep + 'wheels.json']],
        ['a broken trip.json where one lies in unread/ already', all((d) => put(d, 'unread/' + TJ, 'the one before'), cutOff(TJ)), [TJ], true]
    ];
    const one = async ([name, harm, want, later]) => {
        const dir = tmpDir(), seen = [], own = [dir], fresh = () => { own.push(tmpDir()); return own[own.length - 1]; };
        fs.cpSync(base, dir, { recursive: true });
        if (!later) harm(dir);
        const A1 = await start(dir);
        if (later) harm(dir);
        let st = null;
        for (let i = 0; i < 100; i++) { st = (await RC.get(A1, '/ui/api/keep')).json; if (!st.unread || !st.unread.checking) break; await new Promise((r) => setTimeout(r, 50)); }
        const q = await ask(A1), said = (x) => (x && x.unread ? x.unread.list.map((y) => y.path) : null);
        if (q.status !== 200) { ok(false, '11 ' + name + ': there is an archive', [q.status, q.text.slice(0, 200)]); await A1.close(); return; }
        const x = await RC.get(A1, q.json.path), list = untar(x.buf), m = JSON.parse(list[list.length - 1].body), aside = list.filter((f) => /^unread\//.test(f.rel) && !/^the one before$/.test(f.body.toString('latin1')));
        const paths = want || said(st), B1 = await start(fresh()), into = await bring(B1, x.buf), was = files(dir), now = files(B1.dir);
        is([said(st), said(q.json), st.unread && st.unread.text], [paths, paths, null], '11 ' + name + ': the page names what no server would read, before the download');
        ok(!st.unread || st.unread.list.every((y) => /[а-я]/.test(y.text)), '11 ' + name + ': and says why');
        ok(m.files.filter((f) => f.why && f.why !== 'list').length === paths.length && m.unread === m.files.filter((f) => f.why).length, '11 ' + name + ': so does the list in the archive', m.files.filter((f) => f.why));
        is([into.status, into.json && into.json.unread], [200, aside.length + (/lies in unread/.test(name) ? 1 : 0)], '11 ' + name + ': the archive is taken by a new server' + (into.status === 200 ? '' : ' (' + (into.json || {}).text + ')'));
        if (into.status !== 200) { await A1.close(); await B1.close(); return; }
        // nothing is lost: each of his files is where it was, or in unread/, with the same bytes (the marks are rewritten for the archive; a start makes a summary, a trip.json and that number when they are not there; it goes only as far as the prices that can be read)
        const there = new Set(now.values()), his = Array.from(was).filter(([f]) => { const s = M.sideOf(f); return s && s.side === 'in' && f !== 'cams/in/marks.json' && f !== 'papers/uploads.json' && !/^dash\/[^/]+\/index/.test(f); });
        is(his.filter(([, h]) => !there.has(h)).map(([f]) => f).filter((f) => !/\.(bad|broken-\d+)$/.test(f) && !(f === 'reports/prices_seen.json' && /prices/.test(name)) && !(f === TJ && name === NO_MINUTE)), [], '11 ' + name + ': every file of his is on it, byte for byte');
        is(paths.filter((f) => !Array.from(now.keys()).some((y) => y === 'unread/' + f || y === 'unread/2/' + f)), [], '11 ' + name + ': those that it cannot read in unread/');
        is((await RC.get(B1, '/ui/api/trips')).json.total, (await RC.get(A1, '/ui/api/trips')).json.total, '11 ' + name + ': all trips are there');
        if (/papers' list/.test(name)) is([photos.filter((f) => now.has('unread/' + f)).length, m.missing], [2, 0], '11 ' + name + ': and the photos beside their list, where no sweep takes them for strays');
        // (that trip.json tells of a minute that is not there: the new server counts it again)
        if (name === NO_MINUTE) { const v = readJ(path.join(B1.dir, TJ)), b = sizeOf(path.join(B1.dir, trip, 'seg')); is([v.segs.map((x) => x.seq), v.bytes], [[0, 2], b], '11 ' + name + ': its trip.json has the minutes that there are, and their size'); }
        if (paths.length) {
            const sb = (await RC.get(B1, '/ui/api/keep')).json, again = await download(B1), D1 = await start(fresh()), third = await bring(D1, again.buf);
            is([sb.empty, sb.kept.length > 0, third.status, Array.from(files(D1.dir, 'unread')).join('|') === Array.from(files(B1.dir, 'unread')).join('|')], [false, true, 200, true], '11 ' + name + ': that server names them, and gives them on to the next');
            await D1.close();
        }
        // and the first one itself, once it is empty
        seen.push((await remove(A1, { what: 'all' })).status, fs.existsSync(path.join(dir, 'unread')), (await bring(A1, x.buf)).status);
        is(seen, [200, false, 200], '11 ' + name + ': so does the server that made it, after «Удалить всё»');
        await A1.close();
        await B1.close();
        own.forEach((d) => fs.rmSync(d, { recursive: true, force: true }));
    };
    // (an import stops the server's parts for a second and more: five at a time)
    await Promise.all([0, 1, 2, 3, 4].map(async () => { while (cases.length) await one(cases.shift()); }));

    // unread/ goes with the trip and with the car whose name it is under; what other files there are of stays
    const dir = tmpDir();
    fs.cpSync(base, dir, { recursive: true });
    for (const f of [TJ, 'cars/' + CARS[1] + '/logs/x', rep + 'index.json', 'papers/index.json', 'faults/' + C0 + '.json', INFO]) { put(dir, 'unread/' + f, 'x'); put(dir, 'unread/2/' + f, 'y'); }
    S = await start(dir);
    const left = () => Array.from(files(dir, 'unread').keys());
    await remove(S, { what: 'trip', car: C0, trip: k.trips[1] });
    ok(!left().some((f) => f.includes(k.trips[1])) && left().length === 10, '11 a trip takes along what lies under its name in unread/', left());
    await remove(S, { what: 'car', car: C0 });
    is([left().filter((f) => f.includes(C0)), left().filter((f) => /papers\/index/.test(f)).length, left().filter((f) => f.includes(CARS[1])).length], [[], 2, 4], '11 ... a car too; whose a list is that nobody can read is not known: it stays');
    await S.close();

    // over so many files: said before the download
    const Out = lib('keep_out');
    ok(Out.FILES_MAX === 200000 && /too_many/.test(fs.readFileSync(path.join(ROOT, 'server/lib/keep_web.js'), 'utf8')), '11 an archive holds 200 000 files');
    const W1 = await start(base), was = Out.look, most = (await Out.look({ root: base, cfg: { tz: 'UTC', currency: 'RSD' }, version: 'x' })).files;
    const at = async (n) => { Out.look = (o) => was(Object.assign({ most: n }, o)); try { return await ask(W1); } finally { Out.look = was; } };
    const [fits, over] = [await at(most), await at(most - 1)];
    is([fits.status, over.status, over.json.error, /200 000/.test(over.json.text)], [200, 409, 'too_many', true], '11 more files than one archive holds: said with the password, not after an hour');
    await W1.close();

    // what a refusal says
    const B = await start(tmpDir()), good = untar(WHOLE).filter((x) => x.rel !== 'MANIFEST.json').map((x) => ({ rel: x.rel, body: x.body })), swap = (rel, body) => tarOf(good.map((x) => (x.rel === rel ? { rel, body } : x))), a = { rel: 'papers/me.json', body: '{"v":1}' };
    const tj = good.find((x) => /trip\.json$/.test(x.rel)).rel, sj = tj.replace('trip.json', 'seg/000000.json');
    for (const [name, buf, file, word] of [
        ['a trip that is none', swap(tj, '{}'), tj, /прочитать/], ['a file of its kind that is too big', swap(sj, '{"pad":"' + PAD(3) + '"}'), sj, /не больше 2 МБ/], ['one that fills the memory', swap(tj, '[' + '[],'.repeat(1.2e6) + '[]]'), tj, /памят/], ['a name nobody knows', tarOf([a, { rel: 'notes/x.txt', body: 'x' }]), 'notes/x.txt', /не знает/],
        ['a link', tarOf([a, { rel: 'papers/index.json', type: '2', link: 'x' }]), 'papers/index.json', /быть не должно/], ['twice', tarOf([a, a]), a.rel, /дважды/], ['cut', WHOLE.subarray(0, 1000), null, /ещё раз/], ['a file the list does not have', tarOf([a, good[0]], { manifest: (m) => Object.assign(m, { files: m.files.slice(0, 1) }) }), good[0].rel, /его список не совпадает/],
        ['another sum', tarOf([a], { manifest: (m) => { m.files[0].sha256 = sha('x'); return m; } }), a.rel, /повреждён/]]) {
        const r = await bring(B, buf);
        ok(r.status === 422 && word.test(r.json.text) && (file === null ? !!r.json.file : r.json.file === file && r.json.text.includes(lib('keep_words').titleOf(file)) && !/\/.*\.json/.test(r.json.text)), '11 a refusal names the file and what is wrong: ' + name, r.text.slice(0, 400));
    }
    const nasty = await bring(B, tarOf([{ rel: 'x/\u202e<b>\n' + 'y'.repeat(60), body: 'x' }]));
    ok(nasty.status === 422 && !/[\u202e\n]/.test(nasty.json.text), '11 ... and nothing in a name that is no letter', nasty.text);
    ok(!LOGS.some((l) => /notes\/x|202e/.test(l)), '11 no name out of an archive in the log');
    await B.close();
}

/* ---------------- 12: the numbers ---------------- */

async function checkNumbers() {
    const huge = Number.MAX_SAFE_INTEGER, rec = (n) => Object.assign(paperRec(N1, CARS[0]), { n, last: n, id: n + '-1', files: [] }), price = (n) => ({ v: 1, prices: [{ id: 'price-1', odo: 1100, lo: 1090, t: T0 - 2 * DAY, litres: 21, more: false, value: 1.5, per: 'l', cur: 'EUR', at: T0 - DAY, n }] });
    const cases = [['nothing', null], ['1', { seen: 1, n: 1 }], ['the highest number there is', { seen: huge, n: huge }], ['a day ahead of the clock', { seen: T0 + 30 * DAY, n: T0 + 30 * DAY }], ['a month ahead of the clock, and a paper and a price that say so too', { seen: T0 + 30 * DAY, n: T0 + 30 * DAY, papers: [rec(T0 + 30 * DAY)], price: price(T0 + 30 * DAY), done: [T0 + 30 * DAY], gone: [T0 + 30 * DAY] }], ['the highest there is, and a paper that says so too', { seen: huge, n: huge, papers: [rec(huge)], no: true }], ['the highest there is, and a deleted paper that says so too', { seen: huge, n: huge, gone: [huge], no: true }]];
    for (const [name, c] of cases) {
        const dir = tmpDir(), P = await start(dir);
        if (c) {
            const list = [{ rel: 'papers/index.json', body: JSON.stringify({ v: 1, seen: c.seen, done: c.done || [], gone: c.gone || [], papers: c.papers || [] }) }, { rel: 'reports/prices_seen.json', body: JSON.stringify({ v: 1, n: c.n }) }].concat(c.price ? [{ rel: 'reports/' + CARS[0] + '/prices.json', body: JSON.stringify(c.price) }] : []);
            const r = await bring(P, tarOf(list));
            is([r.status, r.json.why, r.json.file], c.no ? [422, 'content', 'papers/index.json'] : [200, undefined, undefined], '12 an archive that says it is as far as ' + name + (c.no ? ': no server gives such a number, it is not let in' : ''));
        }
        /** The bridge reads one more paper and one more price: does the server take them over? */
        const takes = async () => {
            NOW += 1000;
            const n = NOW, was = (readJ(path.join(dir, 'tg/out/papers.json')) || { papers: [] }).papers, had = ((readJ(path.join(dir, 'papers/index.json')) || {}).papers || []).length;
            put(dir, 'tg/out/papers/' + n + '-1.jpg', JPG('z'));
            put(dir, 'tg/out/papers.json', { v: 1, spent: {}, papers: was.concat([{ n, u: [n % 100000], mg: null, at: n, note: null, re: null, of: null, pages: [{ f: 'x', kind: 'photo', mid: 7, name: n + '-1.jpg', size: 20 }], state: 'read', tries: 1, bills: 1, next: 0, why: null, told: null, result: [{ kind: 'service', title: 'Made up', pages: [1], currency: 'EUR', date: '2026-12-10', total: 10, seller: 'X' }], model: 'm', usd: 0.01, done: n }]) });
            put(dir, 'tg/out/prices.json', { v: 1, prices: [{ n, at: n, values: [1.5], per: 'l', cur: 'EUR', re: null }] });
            await sweeps(P, 2);
            return [readJ(path.join(dir, 'papers/index.json')).papers.length - had, (readJ(path.join(dir, 'reports/prices_seen.json')) || {}).n === n];
        };
        is(await takes(), [1, true], '12 ' + name + ': a paper and a price that come afterwards are taken');
        const top = NOW, d = await remove(P, { what: 'all' }), seen = readJ(path.join(dir, 'papers/index.json')).seen, n = readJ(path.join(dir, 'reports/prices_seen.json')).n;
        ok(d.status === 200 && seen <= NOW && n <= NOW && seen >= top - 3 * MIN && n >= top - 3 * MIN, '12 ... after «Удалить всё» the numbers go on from where they were, and none is ahead of the clock', [seen, n, NOW]);
        is(await takes(), [1, true], '12 ... and both are taken then too');
        await P.close();
    }
    // a server that has such a number already
    const dir = tmpDir();
    let Q = await start(dir);
    await Q.close();
    put(dir, 'papers/index.json', { v: 1, seen: huge, done: [], gone: [], papers: [] });
    put(dir, 'reports/prices_seen.json', { v: 1, n: huge });
    Q = await start(dir);
    await remove(Q, { what: 'all' });
    ok(readJ(path.join(dir, 'papers/index.json')).seen <= NOW && readJ(path.join(dir, 'reports/prices_seen.json')).n <= NOW, '12 «Удалить всё» brings one that is ahead of the clock back to it');
    await Q.close();
    const Cs = require(path.join(ROOT, 'server/cams/settings.js'));
    is([Cs.cleanSettings({ refresh_n: huge }).refresh_n, Cs.cleanSettings({ refresh_n: 7 }).refresh_n], [0, 7], '12 «Обновить сейчас» of the cameras is counted from 0 again after such a number');
}

/* ---------------- 13: the memory ---------------- */

async function checkHeavy() {
    // the container's memory: Node's heap ends well below it (compose.yaml mem_limit), and the full list of papers is made one at a time
    const df = fs.readFileSync(path.join(ROOT, 'server', 'Dockerfile'), 'utf8'), heap = /CMD \["node", "--max-old-space-size=(\d+)"/.exec(df);
    const has = /mem_limit: (\d+)m/.exec(fs.readFileSync(path.join(ROOT, 'server', 'compose.yaml'), 'utf8').split(/^ {2}receiver:/m)[1]);
    ok(heap && has && +heap[1] <= +has[1] * 0.65 && /MALLOC_ARENA_MAX=2/.test(df), '13 the receiver\'s heap ends well below the memory of its container', [heap && heap[1], has && has[1]]);
    const turns = new (require(path.join(ROOT, 'server', 'lib', 'turns.js')).Turns)(1, 200), res = () => new (require('events').EventEmitter)(), r1 = res(), got = [];
    await turns.take(r1);
    const t2 = turns.take(res()).then(() => got.push(2)), t3 = turns.take(res()).then(() => got.push(3));
    await new Promise((r) => { setTimeout(r, 50); });
    const none = got.length, awake = setTimeout(() => {}, 10000);          // (the turn's own timer keeps no process alive)
    r1.emit('finish');
    await t2;
    const one = got.length;
    await t3;
    clearTimeout(awake);
    ok(none === 0 && one === 1 && got.join() === '2,3', '13 a heavy answer waits for the one before it, and somebody who never reads his gives the turn back', [none, one, got]);
    const Fit = lib('keep_fit'), probe = path.join(tmpDir(), 'probe.js');
    fs.writeFileSync(probe, "const F=require(" + JSON.stringify(path.join(ROOT, 'server/lib/keep_fit.js')) + "),n=1e6,rep=(f,n)=>Array.from({length:n},(_,i)=>f(i)).join(',');const S={lists:()=>'['+'[],'.repeat(n)+'[]]',objects:()=>'['+'{},'.repeat(n)+'{}]',numbers:()=>'['+'1,'.repeat(3*n)+'1]',names:()=>'{'+rep(i=>'\"k'+i+'\":1',n/2)+'}',text:()=>'{\"a\":\"'+'x'.repeat(2e7)+'\"}',wide:()=>'{\"a\":\"'+'x'.repeat(2e7)+'\\u0436\"}',escaped:()=>'{\"a\":\"'+'x'.repeat(2e7)+'\\\\u0436\"}',words:()=>'['+rep(i=>'\"'+i.toString(36)+'\"',n)+']',unlike:()=>'['+rep(i=>'{\"a'+i.toString(36)+'\":0}',n/4)+']',mixed:()=>'['+rep(i=>'{'+Array.from({length:18},(_,k)=>k).filter(k=>i>>k&1).map(k=>'\"n'+k+'\":1.5').join(',')+'}',131072)+']',trips:()=>'{'+rep(i=>'\"2025-'+i+'\":{\"basis\":{\"segs\":5,\"last\":4,\"final\":true},\"at\":1796803'+i+'00,\"sort\":17968'+i+'900000,\"complete\":\"final\",\"dist_km\":4.1,\"drive_ms\":297600,\"g\":null,\"runs\":[],\"n\":0}',20000)+'}'};const b=Buffer.from(S[process.argv[2]]());const used=()=>{gc();gc();const u=process.memoryUsage();return u.heapUsed+u.external};const m=used();globalThis.kept=(()=>{const t=b.toString('utf8');return [t,JSON.parse(t)]})();const got=used()-m;console.log(JSON.stringify([F.weightOf(b),got]))");
    for (const s of ['lists', 'objects', 'numbers', 'names', 'text', 'wide', 'escaped', 'words', 'unlike', 'mixed', 'trips']) {
        const [w, got] = JSON.parse(spawnSync(process.execPath, ['--expose-gc', probe, s], { encoding: 'utf8' }).stdout);
        ok(w >= 0.99 * got && w < 3 * got, '13 what a JSON of ' + s + ' weighs is what it takes or more, and not many times that', [w, got]);
    }
    // some thousands of trips and hundreds of papers are far from any limit
    {
        const Tr = lib('trips'), t = JSON.parse(untar(WHOLE).find((x) => /trip\.json$/.test(x.rel)).body), ix = JSON.parse(untar(WHOLE).find((x) => /reports\/[^/]+\/index\.json$/.test(x.rel)).body), e = Object.values(ix.trips)[0], trips = {};
        for (let i = 0; i < 5000; i++) trips['20250101-1000-' + (100000 + i)] = Object.assign({}, e, { sort: T0 - i, start: T0 - i, runs: [] });
        const w = [Fit.weightOf(Buffer.from(JSON.stringify(Object.assign({}, ix, { trips })))), 5000 * Tr.heldBy(Tr.listView(t), Tr.bootSpans(t.segs)), Fit.weightOf(Buffer.from(JSON.stringify({ v: 1, papers: Array.from({ length: 800 }, (_, i) => paperRec(N1 + i, CARS[0])) })))].map((x) => x / 1048576);
        ok(w[0] < Fit.HEAVY / 1048576 / 2 && w[0] + w[1] + w[2] < Fit.HELD / 1048576 * 0.75, '13 5000 trips and 800 papers are far from any limit', w);
        if (VERBOSE) console.log('     MiB: the reports of 5000 trips, the trips themselves, 800 papers: ' + w.map((x) => x.toFixed(1)).join(', '));
    }
    const good = untar(WHOLE).filter((x) => x.rel !== 'MANIFEST.json').map((x) => ({ rel: x.rel, body: x.body })), t = 'cars/' + CARS[0] + '/trips/' + K.trips[1], rep = 'reports/' + CARS[0] + '/';
    const wide = (rel, mb) => { const f = good.find((x) => x.rel === rel); return { rel, body: '{"pad":"' + PAD(mb) + '\u0436",' + JSON.stringify(JSON.parse(f.body)).slice(1) }; };
    const make = (list) => { const by = new Map(list.map((x) => [x.rel, x])); return tarOf(good.map((x) => by.get(x.rel) || x)); };
    const seg = (n) => t + '/seg/00000' + n + '.json';
    for (const [name, mb] of [['a minute\'s summary', 60], ['a minute\'s summary', 3]]) {
        const B = await start(tmpDir()), r = await bring(B, make([wide(seg(0), mb)]));
        is([r.status, r.json.why], [422, 'big'], '13 ' + name + ' padded to ' + mb + ' MB is not let in');
        await B.close();
    }
    // as much of everything as is let in at all
    const list = [wide(t + '/trip.json', 3.9)].concat([0, 1, 2].map((n) => wide(seg(n), 1.9)), [wide(rep + GONE + '.json', 0.45), wide(rep + 'index.json', 3), wide('papers/cards.json', 3), wide('faults/' + CARS[0] + '.json', 0.4), wide('papers/index.json', 5)]), tar = make(list), dir = tmpDir();
    let c = await child(dir), s = await RC.login({ port: c.port });
    const answer = await new Promise((resolve) => { const q = http.request({ host: '127.0.0.1', port: c.port, method: 'POST', path: '/data/import', headers: { cookie: s.cookie, 'x-csrf-token': s.csrf, 'content-type': 'application/x-tar', 'content-length': tar.length, 'sec-fetch-site': 'same-origin' } }, (r) => { let x = ''; r.on('data', (d) => { x += d; }); r.on('end', () => resolve([r.statusCode, x.slice(0, 300)])); }); q.on('error', (e) => resolve([e.code])); q.end(tar); });
    is(answer[0], 200, '13 an archive with the biggest files that are let in' + (answer[0] === 200 ? '' : ': ' + answer[1]));
    const q = '?car=' + CARS[0], ways = ['trips', 'trip' + q + '&trip=' + K.trips[1], 'trip' + q + '&trip=' + K.trips[1] + '&more=1', 'thumbs' + q + '&trips=' + K.trips.join(','), 'car' + q, 'health' + q, 'papers', 'records', 'racebox', 'cars', 'cams', 'dash', 'tg', 'keep'].map((p) => '/ui/api/' + p).concat('/t/' + CARS[0] + '/' + K.trips[1] + '?old=1', '/papers?old=1', '/car?old=1');
    for (const run of [1, 2]) {
        const bad = [];
        for (let i = 0; i < 2; i++) for (const p of ways) { const r = await RC.send({ port: c.port }, { path: p, headers: { cookie: s.cookie } }).then((x) => x.status, (e) => e.code); if (r !== 200) bad.push([p, r]); }
        const rss = c.dead() ? null : await c.stop();
        ok(!bad.length && rss !== null, '13 the process lives through every page after it' + (run === 2 ? ', after a restart too' : '') + ' (heap ' + HEAP + ' MB; ' + rss + ' MB resident at the most)', bad);
        if (VERBOSE) console.log('     resident at the most: ' + rss + ' MB');
        if (run === 2 || rss === null) break;
        c = await child(dir);
        s = await RC.login({ port: c.port });
    }
}

/* ---------------- 15, 16: nothing that no writer writes, nothing believed that can be counted, nothing on the disk that stops a start ---------------- */

const DEEP = (v) => JSON.stringify(v).replace(/^\{/, '{"x":' + '['.repeat(20000) + ']'.repeat(20000) + ',');
const TOP = Number.MAX_SAFE_INTEGER;

/** A file that this server's own writers could not have written is not let in, and an archive of ours carries it in unread/ and says so before the download. */
async function checkWriters() {
    let S = await start(tmpDir());
    const k = await fill(S), base = S.dir, C = CARS[0], T = 'cars/' + C + '/trips/' + k.trips[1], rep = 'reports/' + C + '/', rb = 'racebox/' + CARS[1] + '/rb20261215T090000-0a0b0c/';
    put(base, 'papers/marks.json', { v: 1, cars: { [C]: { n: 3, list: [], seen: [], gone: [], told: [] } } });
    const list = (await start(base).then(async (x) => { const y = untar((await download(x, '?keys=1')).buf); await x.close(); return y; })).filter((x) => x.rel !== 'MANIFEST.json').map((x) => ({ rel: x.rel, body: x.body }));
    const get = (rel) => JSON.parse(list.find((x) => x.rel === rel).body);
    const set = (rel, fn) => { const v = get(rel), w = fn(v); return typeof w === 'string' ? w : JSON.stringify(w && typeof w === 'object' ? w : v); };
    const names = (n, v) => { const o = {}; for (let i = 0; i < n; i++) o['a' + i] = v; return o; };
    const P = 'papers/index.json', one = (o) => (v) => { Object.assign(v.papers[0], o); }, read = (o) => (v) => { Object.assign(v.papers[0].paper, o); };
    const odd = [
        ['a minute with 4000 columns', T + '/seg/000000.json', (v) => { v.series.c = names(4000, { v: [1] }); }],
        ['a minute whose name of the app is 100 000 letters', T + '/seg/000001.json', (v) => { v.meta.app = PAD(0.1); }],
        ['a minute with a clock that no uploader sends', T + '/seg/000002.json', (v) => { v.meta.off_ms = TOP; }],
        ['a trip.json whose app is 100 000 letters', T + '/trip.json', (v) => { v.app = PAD(0.1); }], ['... with 20 000 names in max', T + '/trip.json', (v) => { Object.assign(v.max, names(20000, 1)); }],
        ['... in min', T + '/trip.json', (v) => { Object.assign(v.min, names(20000, 1)); }], ['... with a minute at no time', T + '/trip.json', (v) => { v.segs[0].off_ms = TOP; }], ['... at a day long before cars', T + '/trip.json', (v) => { v.segs[0].off_ms = -1e16; }],
        ['papers of another version', P, (v) => { v.v = 2; }], ['... of none', P, (v) => { delete v.v; }], ['a paper on the day "x"', P, read({ date: 'x' })], ['... that came before all time', P, one({ at: -1e18 })], ['... whose title is a number', P, read({ title: 5 })],
        ['... whose n is not that of its id', P, one({ n: N1 + 1 })], ['... whose rev is the highest number there is', P, one({ rev: TOP })], ['... half a rev', P, one({ rev: 0.5 })], ['200 000 papers that are bare ones', P, (v) => { v.papers = new Array(200000).fill(1); }], ['papers in 20 000 lists', P, DEEP],
        ['the cards\' count at its end', 'papers/cards.json', (v) => { v.cars[C].n = 1e9; }], ['the marks\' count at its end', 'papers/marks.json', (v) => { v.cars[C].n = 1e9; }], ['the presses of «Обновить сейчас» at their end', 'cams/in/settings.json', (v) => { v.refresh_n = 1e9; }],
        ['a dashboard\'s count at its end', 'dash/' + C + '/u_abc123.json', (v) => { v.n = 1e15; }], ['warnings of RaceBox that are half a one', rb + 'info.json', (v) => { v.warnings = 0.5; }],
        ['a report\'s index in 20 000 lists', rep + 'index.json', DEEP], ['wheels that say no day', rep + 'wheels.json', (v) => { delete v.marks[0].at; }], ['faults of a day after the year 2100', 'faults/' + C + '.json', (v) => { v.last.got = 5e12; }]
    ];
    // in: not let in, with its name; nothing changed
    const B = await start(tmpDir());
    for (const [name, rel, fn] of odd) {
        const body = set(rel, fn), r = await bring(B, tarOf(list.map((x) => (x.rel === rel ? { rel, body } : x))));
        is([r.status, r.json && r.json.why === 'content' || (r.json && /сложно/.test(r.json.text)), r.json && r.json.file, (await RC.get(B, '/ui/api/keep')).json.empty], [422, true, rel, true], '15 ' + name + ': not let in, by name');
        if (r.status === 200) await remove(B, { what: 'all' });
    }
    // out: beside the others, said before the download, and a new server takes the archive. (a file once in each round)
    for (let left = odd.filter((x) => x[1] !== rep + 'index.json'), round = 1; left.length; round++) {
        const now = [], dir = tmpDir();
        left = left.filter((x) => (now.some((y) => y[1] === x[1] || (/^papers\/index/.test(y[1]) && /^papers\/index/.test(x[1]))) ? true : !now.push(x)));
        fs.cpSync(base, dir, { recursive: true });
        const A = await start(dir), N = await start(tmpDir());
        for (const [, rel, fn] of now) { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), set(rel, fn)); }
        const q = await ask(A), titles = (l) => Array.from(new Set(l.map((x) => lib('keep_words').titleOf(x)))).sort(), said = q.json && q.json.unread ? [titles(q.json.unread.list.map((x) => x.path)), new Set(q.json.unread.list.map((x) => x.name)).size] : null, want = now.map((x) => x[1]).sort();
        is([q.status, said], [200, [titles(want), titles(want).length]], '15 out, round ' + round + ': each of ' + want.length + ' files that nobody wrote is named before the download, a trip once');
        const x = q.status === 200 ? await RC.get(A, q.json.path) : null, r = x ? await bring(N, x.buf) : {};
        is([r.status, want.filter((f) => !fs.existsSync(path.join(N.dir, 'unread', f)))], [200, []], '15 ... and the archive is taken, with them in unread/');
        for (const w of ['trips', 'papers', 'records', 'racebox', 'cars', 'dash', 'keep', 'health?car=' + C]) { const y = await RC.get(N, '/ui/api/' + w).then((z) => z.status, (e) => e.code); if (y !== 200) ok(false, '15 ... the page ' + w + ' works there', y); }
        await A.close();
        await N.close();
    }
    // and what its writers do write is let in, the odd forms of it too: a paper that he corrected as it is kept for the server before, a dashboard with any number in it
    {
        const dir = tmpDir(), d = dash('u_abc777', 1), p = Object.assign(paperRec(N1, C), { rev: T0, mineAt: { services: T0, until: T0 }, asRead: [] });
        fs.cpSync(base, dir, { recursive: true });
        p.read = p.paper;
        p.paper = Object.assign({}, p.paper, { services: ['wash', 'vignette'], until: '2027-10-10' });
        p.mine = { services: ['wash', 'vignette'], until: '2027-10-10', total: null };
        put(dir, P, { v: 1, seen: N2, done: [], gone: [], papers: [Paper.stored(p), paperRec(N2, CARS[1])] });
        d.x = [1e300, -1e300];
        put(dir, 'dash/' + C + '/u_abc777.json', { v: 1, n: 1, at: T0, doc: d });
        const A = await start(dir), N = await start(tmpDir()), q = await ask(A), r = await bring(N, (await RC.get(A, q.json.path)).buf);
        is([q.json.unread && q.json.unread.n, r.status, readJ(path.join(N.dir, P)).papers[0].mine.works, (await RC.get(N, '/ui/api/papers')).status], [0, 200, ['wash', 'vignette'], 200], '15 a paper with what he corrected and a dashboard with huge numbers are ours');
        await A.close();
        await N.close();
    }
    // what is looked into for the archive goes nowhere else: refused, by name
    S = await start(base);
    for (const f of ['cams/in/marks.json', rep + 'index.json']) {
        const was = fs.readFileSync(path.join(base, f));
        fs.writeFileSync(path.join(base, f), DEEP(JSON.parse(was)));
        const m = await ask(S);
        is([m.status, m.json && m.json.error, !!m.json && saysFile(m.json.text, f)], [500, 'unreadable', true], '15 ' + f + ' in 20 000 lists: no archive, and why');
        fs.writeFileSync(path.join(base, f), was);
    }
    await S.close();

    // the bytes of a trip are counted, whatever is said
    for (const bytes of [TOP, 1e15, 0]) {
        const dir = tmpDir(), D = await start(dir), rel = 'cars/' + C + '/trips/' + k.trips[1] + '/trip.json', r = await bring(D, tarOf(list.map((x) => (x.rel === rel ? { rel, body: set(rel, (v) => { v.bytes = bytes; v.segs[0].bytes = bytes; }) } : x))), '?keys=1');
        const real = () => sizeOf(path.join(dir, T, 'seg')), t = () => { const v = readJ(path.join(dir, rel)) || { segs: [] }; return [v.bytes, v.segs.reduce((a, x) => a + x.bytes, 0)]; };
        is([r.status, t()], [200, [real(), real()]], '15 a trip that says it has ' + bytes + ' bytes: they are counted from its files');
        is(await drive(D, C, k.car[0], '20261216-1100-more1', T0 - 5 * HOUR, [2000, 2040], 30).then(() => 'taken', (e) => e.message), 'taken', '15 ... and the car can go on sending');
        await D.close();
        const v = readJ(path.join(dir, rel));
        v.bytes = bytes; v.segs[0].bytes = bytes;
        put(dir, rel, v);
        const E = await start(dir);
        is([t(), await drive(E, C, k.car[0], '20261216-1200-more2', T0 - 4 * HOUR, [2040, 2080], 30).then(() => 'taken', (e) => e.message)], [[real(), real()], 'taken'], '15 ... at a start too');
        await E.close();
    }
    // when a key was used last is not ahead of the clock
    {
        const D = await start(tmpDir()), r = await bring(D, tarOf(list.map((x) => (x.rel === 'keys.json' ? { rel: x.rel, body: set(x.rel, (v) => { Object.keys(v.cars).forEach((c) => v.cars[c].keys.forEach((y) => { y.used = TOP; y.added = 9e15; })); v.phones.forEach((y) => { y.used = TOP; }); }) } : x))), '?keys=1');
        const ways = ['/ui/api/dash?car=' + C, '/ui/api/cars', '/ui/api/phones', '/cars?old=1'], st = [];
        for (const w of ways) st.push(await RC.get(D, w).then((x) => x.status, (e) => e.code));
        is([r.status, st], [200, [200, 200, 200, 200]], '15 keys used in a time that is none: they are let in without it, and every page works');
        await D.close();
        const E = await start(D.dir);
        is(await RC.get(E, '/cars?old=1').then((x) => x.status), 200, '15 ... after a start too');
        await E.close();
    }
    // a trip whose report is of a day that has not been is not the last one for good
    {
        const D = await start(tmpDir()), rel = rep + 'index.json', r = await bring(D, tarOf(list.map((x) => (x.rel === rel ? { rel, body: set(rel, (v) => { Object.keys(v.trips).forEach((t) => { v.trips[t].sort = T0 + 400 * DAY; }); }) } : x))), '?keys=1');
        await drive(D, C, k.car[0], '20261216-1300-after1', T0 - 3 * HOUR, [2080, 2120], 30);
        await sweeps(D, 5);
        is([r.status, (readJ(path.join(D.dir, rep + 'state.json')) || {}).trip], [200, '20261216-1300-after1'], '15 reports of days that have not been: the trip that comes next is the car\'s last one');
        await D.close();
    }
    await B.close();
}

/** Nothing that lies on the disk stops a start, or leaves a job that cannot end; an export that cannot be whole is refused before its first byte. */
async function checkDisk() {
    const root = process.getuid && process.getuid() === 0;
    let S = await start(tmpDir());
    const k = await fill(S), base = S.dir, C = CARS[0], T = 'cars/' + C + '/trips/' + k.trips[1], rep = 'reports/' + C + '/', J = lib('keep_job');
    put(base, 'papers/marks.json', { v: 1, cars: { [C]: { n: 3, list: [] } } });
    S = await start(base);
    await S.close();
    put(base, 'tg/in/control.json', { v: 1, bind_n: 1 });
    const wrongs = {
        'a folder': (f) => { fs.rmSync(f, { recursive: true, force: true }); fs.mkdirSync(path.join(f, 'x'), { recursive: true }); fs.writeFileSync(path.join(f, 'x/y'), 'z'); },
        'a file': (f) => { fs.rmSync(f, { recursive: true, force: true }); fs.writeFileSync(f, 'x'); },
        'a link to nothing': (f) => { fs.rmSync(f, { recursive: true, force: true }); fs.symlinkSync('/nowhere/at-all', f); },
        'a link to itself': (f) => { fs.rmSync(f, { recursive: true, force: true }); fs.symlinkSync(path.basename(f), f); },
        'a pipe': (f) => { fs.rmSync(f, { recursive: true, force: true }); spawnSync('mkfifo', [f]); },
        'no right to it': (f) => fs.chmodSync(f, 0)
    };
    const FILES = ['papers/index.json', 'papers/cards.json', 'papers/marks.json', 'papers/me.json', 'reports/prices_seen.json', 'reports/bmw_faults.json', 'reports/bmw_car.json', rep + 'index.json', rep + 'prices.json', rep + 'wheels.json', 'faults/' + C + '.json', 'cams/in/marks.json', 'cams/in/settings.json', 'tg/in/control.json', T + '/trip.json', T + '/seg/000001.json', T + '/seg/000001.csv.gz', 'mine.json'];
    const FOLDERS = ['papers', 'papers/files', 'reports', 'reports/' + C, 'faults', 'racebox', 'dash', 'dash/' + C, 'cars/' + C + '/trips', 'cars/' + C + '/logs', T, T + '/seg', 'unread', 'keep', 'keep/tmp', 'tmp', 'tg/in', 'tg/queue'];
    const cases = [];
    for (const f of FILES) for (const w of Object.keys(wrongs)) if (w !== 'a file' && !(root && /right/.test(w))) cases.push([f, w]);
    for (const f of FOLDERS) for (const w of ['a file', 'a link to nothing']) cases.push([f, w]);
    // the map is only a cache, and a pipe that nobody writes into keeps nobody waiting
    for (const f of ['tiles', 'tiles/tmp']) for (const w of ['a file', 'a link to nothing', 'a link to itself', 'a pipe', 'no right to it']) if (!(root && /right/.test(w))) cases.push([f, w]);
    for (const f of ['keys.json', 'phones.json', 'mine.json', 'auth/owner.json', 'auth/sessions.json', 'cars/' + C + '/trips/' + k.trips[1] + '/trip.json']) cases.push([f, 'a pipe']);
    const jobs = [null, { kind: 'wipe', what: 'all' }, { kind: 'wipe', what: 'car', car: C }, { kind: 'wipe', what: 'trip', car: C, trip: k.trips[1] }], bad = [];
    let n = 0;
    const loosen = (d) => { try { const s = fs.lstatSync(d); if (s.isSymbolicLink()) return; fs.chmodSync(d, 0o700); if (s.isDirectory()) fs.readdirSync(d).forEach((x) => loosen(path.join(d, x))); } catch (e) { /* gone */ } };
    const one = async ([f, w]) => {
        for (const job of jobs) {
            const dir = tmpDir(), at = path.join(dir, f), what = f + ' is ' + w + ', ' + (job ? 'a deletion of ' + (job.what === 'all' ? 'everything' : 'the ' + job.what) : 'no job');
            fs.cpSync(base, dir, { recursive: true });
            // (the job was written, and then the disk went odd: keep/ itself has none then)
            if (job && !/^keep/.test(f)) await J.put(dir, job);
            fs.mkdirSync(path.dirname(at), { recursive: true });
            wrongs[w](at);
            n++;
            for (const turn of ['the start', 'the next start']) {
                let late = null;
                const x = await Promise.race([start(dir).catch((e) => e), new Promise((res) => { late = setTimeout(() => res(new Error('it waits for ever')), 60000); })]);
                clearTimeout(late);
                if (x instanceof Error) { bad.push(what + ': ' + turn + ' fails, ' + (x.code || x.message)); break; }
                if (fs.existsSync(path.join(dir, 'keep/job.json'))) bad.push(what + ': ' + turn + ' leaves the job');
                // (a login that cannot be read lets nobody in until it is set again: the server is up, the car's side works)
                if (f === 'auth/owner.json') {
                    const h = await RC.request(x, { path: '/healthz' }).then((y) => y.status, (e) => e.code), l = await RC.request(x, { path: '/ui/api/trips' }).then((y) => y.status, (e) => e.code);
                    if (h !== 200 || l !== 401) bad.push(what + ': healthz says ' + h + ', a page without a login ' + l);
                    await x.close();
                    continue;
                }
                const p = await RC.get(x, '/ui/api/trips').then((y) => y.status, (e) => e.code), q = await RC.get(x, '/ui/api/keep').then((y) => y.status, (e) => e.code);
                if (p !== 200 || q !== 200) bad.push(what + ': the pages say ' + p + ', ' + q);
                if (turn === 'the start' && !job) { const r = await remove(x, { what: 'all' }); if (r.status !== 200) bad.push(what + ': «Удалить всё» says ' + r.status + ' ' + r.text.slice(0, 80)); }
                await x.close();
            }
            loosen(dir);
            fs.rmSync(dir, { recursive: true, force: true });
        }
    };
    await Promise.all([0, 1, 2, 3].map(async () => { while (cases.length) await one(cases.shift()); }));
    is(bad, [], '16 ' + n + ' odd folders: a file, a folder, a link, no right where something else is expected, with a deletion waiting and without: every start comes up, every job ends');

    // a folder that is emptied at every start is a link: nothing behind it goes; the one with the trips is his doing, and is named when it cannot be deleted
    for (const f of ['tmp', 'tiles/tmp', 'tiles', 'keep/tmp']) {
        const dir = tmpDir(), far = tmpDir();
        fs.cpSync(base, dir, { recursive: true });
        fs.writeFileSync(path.join(far, 'his.txt'), 'x');
        fs.rmSync(path.join(dir, f), { recursive: true, force: true });
        fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
        fs.symlinkSync(far, path.join(dir, f));
        const x = await start(dir), r = await remove(x, { what: 'all' });
        await x.close();
        is([r.status, fs.existsSync(path.join(far, 'his.txt'))], [200, true], '16 ' + f + ' is a link to a folder of his: no start and no deletion empties that');
    }
    {
        const dir = tmpDir(), P = 'cars/' + C + '/trips';
        fs.cpSync(base, dir, { recursive: true });
        fs.renameSync(path.join(dir, P), path.join(dir, 'moved'));
        fs.symlinkSync(path.join(dir, 'moved'), path.join(dir, P));
        const x = await start(dir), r = await remove(x, { what: 'all' }), st = (await RC.get(x, '/ui/api/keep')).json;
        is([r.status, r.json.left.includes(P), !!st.last && st.last.n > 0, st.names && st.names.left.includes('поездки машины ' + C)], [200, true, true, true], '16 «Удалить всё» while the trips\' folder is a link to another one: it is named, not «Удалено»');
        await x.close();
    }

    // a trip's folder that is a link: what lies behind it is not ours to delete
    {
        const dir = tmpDir(), far = tmpDir(), P = path.join(dir, 'cars', C, 'trips');
        fs.cpSync(base, dir, { recursive: true });
        fs.renameSync(P, path.join(far, 'trips'));
        fs.symlinkSync(path.join(far, 'trips'), P);
        const x = await start(dir), was = JSON.stringify(Array.from(files(far)));
        const r = await remove(x, { what: 'trip', car: C, trip: k.trips[1] });
        is([JSON.stringify(Array.from(files(far))) === was, r.status === 200 ? r.json.left : ['cars/' + C + '/trips']], [true, ['cars/' + C + '/trips']], '16 a trip is not deleted through a link, and the link is named');
        await x.close();
        const y = await start(dir);
        ok(JSON.stringify(Array.from(files(far))) === was, '16 ... not by the next start either');
        await y.close();
    }

    // an export that cannot be whole: refused with the password, before the first byte
    const log = (d) => { const l = path.join('cars', C, 'logs'); return l + '/' + fs.readdirSync(path.join(d, l))[0]; }, photo = 'papers/files/' + N1 + '-1.jpg', gz = T + '/seg/000001.csv.gz';
    for (const [name, rel, harm, word] of [
        ['a minute that is a folder', () => gz, wrongs['a folder'], /повреждён|ошибка|файл/], ['a minute without the right to read', () => gz, wrongs['no right to it'], /нет прав/], ['a photo without the right to read', () => photo, wrongs['no right to it'], /нет прав/],
        ['a photo that is a folder', () => photo, wrongs['a folder'], /[а-я]/], ['a log of 9 GB', log, (f) => fs.truncateSync(f, 9 * 1024 ** 3), /больше 8 ГБ.*«Повреждённый файл»/]
    ]) {
        if (root && /right/.test(name)) continue;
        const dir = tmpDir();
        fs.cpSync(base, dir, { recursive: true });
        const x = await start(dir), f = rel(dir);
        harm(path.join(dir, f));
        const q = await ask(x);
        is([q.status, q.json && q.json.path, !!(q.json && q.json.text) && saysFile(q.json.text, f) && word.test(q.json.text)], [500, undefined, true], '16 ' + name + ': no archive is begun, the answer names it and says what to do' + (q.json && q.json.text ? '' : ' (' + q.text.slice(0, 100) + ')'));
        await x.close();
        loosen(dir);
    }
}

/* ---------------- 17 to 22 ---------------- */

const bare = (buf) => untar(buf).filter((x) => x.rel !== 'MANIFEST.json').map((x) => ({ rel: x.rel, body: x.body }));
const settled = async (srv) => { for (let i = 0; ; i++) { const st = (await RC.get(srv, '/ui/api/keep')).json; if (!st.unread.checking || i > 200) return st; await new Promise((r) => setTimeout(r, 50)); } };

/** What time it is now is no matter to the judge: neither the importing server's clock nor a jump of its own. */
async function checkClock() {
    const YEARS = 3652 * DAY;
    let S = await start(tmpDir());
    await fill(S);
    S = await start(S.dir);
    const tar = (await download(S, '?keys=1')).buf, names = untar(tar).map((x) => x.rel);
    for (const [name, now] of [['ten years behind', T0 - YEARS], ['a day behind', T0 - DAY], ['ten years ahead', T0 + YEARS]]) {
        // (a car's logs are kept for thirty days by the clock that there is: ten years ahead they go, KEEP.md)
        const B = await start(tmpDir(), { now: () => now }), r = await bring(B, tar, '?keys=1'), st = r.status === 200 ? await settled(B) : null;
        is([r.status, r.json.unread, st && st.unread.n, st && st.n.trips], [200, 0, 0, 5], '17 an archive of this version is taken by a server whose clock is ' + name + (r.status === 200 ? '' : ': ' + r.json.text));
        if (r.status === 200) {
            const again = await download(B, '?keys=1'), C1 = await start(tmpDir()), t = await bring(C1, again.buf, '?keys=1');
            is([again.status, untar(again.buf).filter((x) => /^unread\//.test(x.rel)).map((x) => x.rel), names.filter((x) => !/\/logs\//.test(x) && !untar(again.buf).some((y) => y.rel === x)), t.status, t.json.unread], [200, [], [], 200, 0], '17 ... which gives it on whole, to a server whose clock is right');
            await C1.close();
        }
        await B.close();
    }
    // its own clock jumps while it runs, and it starts at that time; meanwhile the car sends its faults
    let now = NOW;
    const dir = S.dir;
    await S.close();
    for (const [name, to] of [['behind', T0 - YEARS], ['ahead', T0 + YEARS]]) {
        const at = tmpDir();
        fs.cpSync(dir, at, { recursive: true });
        now = NOW;
        const E = await start(at, { now: () => now }), key = await RC.pairCar(E, 'car-clock1');
        now = to;
        const f = { v: 1, at: T0 - HOUR, scope: 'stored', units: [[18, 'AB12C1', 'ok']], list: [[18, '1B0A2F', 9]], cleared: null };
        const q = await RC.send(E, { method: 'POST', path: '/api/v1/faults', body: JSON.stringify(f), headers: bearer(key, { 'x-car-id': 'car-clock1', 'content-type': 'application/json' }) });
        const one = await settled(E);
        now = NOW;
        const two = await RC.get(E, '/ui/api/keep').then(() => new Promise((r) => setTimeout(r, 200))).then(() => settled(E)), a = await ask(E);
        is([q.status < 300, one.unread.list.map((x) => x.path), two.unread.list.map((x) => x.path), a.json && a.json.unread.n], [true, [], [], 0], '17 a clock that jumps ten years ' + name + ' and comes back: no file of its own goes to unread/');
        await E.close();
        now = to;
        const G = await start(at, { now: () => now }), st = await settled(G);
        is([st.unread.n, st.n.trips, fs.readdirSync(at).filter((x) => /broken/.test(x)), Object.keys((readJ(path.join(at, 'faults', CARS[0] + '.json')) || { seen: {} }).seen).length > 0], [0, 5, [], true], '17 ... nor at a start at that time');
        await G.close();
    }
    ok(!/\bnow\b/.test(fs.readFileSync(path.join(ROOT, 'server/lib/keep_fit.js'), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '')), '17 the judge knows no «now»');
}

/** A trip counts so many names of columns, however many its minutes have between them: each page adds them all up. */
async function checkColumns() {
    const S = await start(tmpDir()), C = 'car-cols01', key = await RC.pairCar(S, C), name = '20261212-1000-cols01', N = 12, T = lib('trips'), most = T.NAMES_MAX, gzs = [];
    const mins = [];
    for (let q = 0; q < N; q++) {
        const cols = Array.from({ length: 125 }, (_, i) => 'z' + (q * 128 + i)), m0 = 9e6 + q * MIN, off = T0 - 3 * DAY - 9e6;
        const meta = { v: 1, car: C, trip: name, seq: q, n: q + 1, final: q === N - 1, why: 'time', app: '0.45.2', node: 'v8.16.2', boot: 'aa', clock: 'ok', off_ms: off, tz_min: 60, mono0: m0, mono1: m0 + 59000, rows: 60, cols: 128, upd: {}, lost: 0 };
        let text = '#catrec ' + JSON.stringify(meta) + '\nutc_ms,mono_ms,fresh,' + cols.join() + '\n';
        for (let i = 0; i < 60; i++) text += (off + m0 + i * 1000) + ',' + (m0 + i * 1000) + ',,' + cols.map((_, j) => (i + j) % 10 + '.5').join() + '\n';
        const gz = zlib.gzipSync(text), r = await RC.upload(S, key, { gz, sha: sha(gz), meta });
        mins.push(r.status);
        gzs.push([gz, q]);
    }
    is(mins, new Array(N).fill(201), '18 ' + N + ' minutes with 125 columns of their own each: every one is taken, nothing is lost');
    const at = path.join(S.dir, 'cars', C, 'trips', name), names = () => { const all = new Set(); fs.readdirSync(path.join(at, 'seg')).filter((f) => /\.json$/.test(f)).forEach((f) => { const v = readJ(path.join(at, 'seg', f)); Object.keys((v.series || {}).c || {}).concat(Object.keys(v.stats || {})).forEach((k) => all.add(k)); }); return all.size; };
    const page = async (srv) => { const r = await RC.get(srv, '/ui/api/trip?car=' + C + '&trip=' + name + '&more=1'); return [r.status, r.json ? Object.keys(r.json.data || {}).length : -1]; };
    const p = await page(S), have = names();
    ok(p[0] === 200 && p[1] > 100 && p[1] <= most && have <= most + 8, '18 ... the trip counts ' + most + ' of the names at the most, and so does its page', [p, have]);
    ok(gzs.every(([gz, q]) => fs.readFileSync(path.join(at, 'seg', String(q).padStart(6, '0') + '.csv.gz')).equals(gz)), '18 ... and the recordings lie there as they came, with every column');
    // a summary that is made again from its recording goes by the same rule; so does the page over one from before
    const old = tmpDir(), tar = await download(S);
    await S.close();
    fs.cpSync(S.dir, old, { recursive: true });
    fs.readdirSync(path.join(old, 'cars', C, 'trips', name, 'seg')).filter((f) => /\.json$/.test(f)).forEach((f) => fs.unlinkSync(path.join(old, 'cars', C, 'trips', name, 'seg', f)));
    fs.unlinkSync(path.join(old, 'cars', C, 'trips', name, 'trip.json'));
    const O = await start(old), q = await page(O);
    ok(q[0] === 200 && q[1] > 100 && q[1] <= most, '18 ... after the summaries were made again too', q);
    await O.close();
    const B = await start(tmpDir()), r = await bring(B, tar.buf);
    is([tar.status, r.status, r.json.unread], [200, 200, 0], '18 that trip goes out and comes in');
    await remove(B, { what: 'all' });
    // the same by an archive that somebody made: over the limit all together, each minute within its own
    let k = 0;
    const wide = bare(tar.buf).map((x) => { if (!/\/seg\/\d+\.json$/.test(x.rel)) return x; const v = JSON.parse(x.body), s = Object.values(v.series.c)[0]; v.series.c = {}; for (let i = 0; i < 125; i++) v.series.c['y' + (k++)] = s || { v: [1] }; return { rel: x.rel, body: JSON.stringify(v) }; });
    const w = await bring(B, tarOf(wide));
    ok(w.status === 422 && w.json.why === 'content', '18 an archive whose minutes have ' + k + ' names between them, 125 each: not let in', [w.status, w.text.slice(0, 200)]);
    await B.close();
}

/** A list that its writer cuts to so many is never longer in an archive of ours: one that is comes from elsewhere, and a page would read all of it each time. */
async function checkBounds() {
    let S = await start(tmpDir());
    await fill(S);
    S = await start(S.dir);
    const list = bare((await download(S)).buf), C = CARS[0], rep = 'reports/' + C + '/', B = await start(tmpDir());
    await S.close();
    const at = (rel) => { const x = list.find((y) => y.rel === rel); return x ? JSON.parse(x.body) : null; }, fill1 = (n, f) => Array.from({ length: n }, (_, i) => f(i));
    const e = Object.values(at(rep + 'index.json').trips)[0], day = (i) => T0 - 300 * DAY + i * MIN, row = (i) => ({ trip: '20250101-1000-r' + String(i).padStart(6, '0'), sort: day(i), start: day(i), end: day(i) + 1 });
    const swap = (rel, v) => list.filter((x) => x.rel !== rel).concat([{ rel, body: JSON.stringify(v) }]), run = { kind: '0-100', t_s: 5, at: T0, quality: 'ok' };
    const entry = (o) => (n) => swap(rep + 'index.json', { v: 1, trips: { [GONE]: Object.assign({}, e, o(n)) } }), gone = at(rep + GONE + '.json');
    const many = (rel, body) => (n) => list.concat(fill1(n, (i) => ({ rel: rel(i), body: JSON.stringify(body(i)) })));
    const rb = (i) => 'rb20250101T' + String(i).padStart(6, '0') + '-0a0b0c', u = (i) => 'u_' + i.toString(36).padStart(6, '0');
    for (const [name, most, make, why] of [
        ['health.json: rows', 1000, (n) => swap(rep + 'health.json', { v: 1, trips: fill1(n, row) })], ['tyres.json: trips', 20, (n) => swap(rep + 'tyres.json', { v: 1, trips: fill1(n, row) })],
        ['index.json: runs of a trip', 10 * lib('report_calc').KINDS.length + 5, entry((n) => ({ runs: fill1(n, () => run) }))], ['index.json: notes of refuels', 100, entry((n) => ({ tg_fuel: fill1(n, () => ({ at: 1 })) }))],
        ['a report: runs', 300, (n) => swap(rep + GONE + '.json', Object.assign({}, gone, { runs: fill1(n, () => run) }))], ['a report: modes', 32, (n) => swap(rep + GONE + '.json', Object.assign({}, gone, { modes: fill1(n, () => ({ mode: 1, ms: 1 })) }))],
        ['a report: warnings', 100, (n) => swap(rep + GONE + '.json', Object.assign({}, gone, { warnings: fill1(n, () => ({ code: 'x' })) }))],
        ['prices.json', 500, (n) => swap(rep + 'prices.json', { v: 1, prices: fill1(n, (i) => ({ id: 'price-' + i, odo: 1100 + i, lo: 1090 + i, t: day(i), litres: 21, more: false, value: 1.5, per: 'l', cur: 'EUR', at: day(i), n: i + 1 })) })],
        ['wheels.json: changes', 200, (n) => swap(rep + 'wheels.json', { v: 1, marks: fill1(n, (i) => ({ at: day(i), set: i + 1 })) })],
        ['uploads.json', 2000, (n) => swap('papers/uploads.json', { v: 1, ups: fill1(n, (i) => ({ id: i.toString(16).padStart(32, '0'), at: day(i) })) })],
        ['RaceBox files of a car', 300, many((i) => 'racebox/car-many01/' + rb(i) + '/info.json', (i) => ({ v: 1, id: rb(i), name: 'made-up.csv', kind: 'csv', bytes: 10, t0: day(i), t1: day(i) + MIN, n: 0 })), 'big'],
        ['dashboards of a car', 30, many((i) => 'dash/car-many01/' + u(i) + '.json', (i) => ({ v: 1, n: 1, at: T0, doc: dash(u(i), 1) })), 'big'],
        ['a year of the history: rows', 5000, (n) => list.concat([{ rel: rep + 'health.2025.json', body: JSON.stringify({ v: 1, rows: fill1(n, row) }) }])],
        ['old versions of a dashboard', 999, many((i) => 'dash/' + C + '/old/u_abc123.' + (i + 2) + '.json', (i) => dash('u_abc123', i + 2)), 'big']
    ]) {
        const a = await bring(B, tarOf(make(/old versions/.test(name) ? most - 1 : most)));
        ok(a.status === 200, '19 ' + name + ': ' + most + ' of them, as many as its writer keeps, are let in', a.text.slice(0, 300));
        if (a.status === 200) await remove(B, { what: 'all' });
        const b = await bring(B, tarOf(make(most + 1)));
        is([b.status, b.json.why], [422, why || 'content'], '19 ' + name + ': one more is not');
        if (b.status === 200) await remove(B, { what: 'all' });
    }
    await B.close();
}

/** After an import the reports are counted one after the other, not three a minute; till then the pages say that the numbers are not whole. */
async function checkRecount() {
    let S = await start(tmpDir());
    const C = CARS[0], key = await RC.pairCar(S, C), N = 60;
    await drive(S, C, key, '20261212-1000-seed01', T0 - 4 * DAY, [1000, 1040], 40);
    await sweeps(S, 2);
    const dir = S.dir, from = path.join(dir, 'cars', C, 'trips'), seed = fs.readFileSync(path.join(from, '20261212-1000-seed01/trip.json'), 'utf8'), one = fs.readFileSync(path.join(from, '20261212-1000-seed01/seg/000000.json'), 'utf8'), gz = zlib.gunzipSync(fs.readFileSync(path.join(from, '20261212-1000-seed01/seg/000000.csv.gz'))).toString();
    await S.close();
    const off = JSON.parse(one).meta.off_ms;
    for (let i = 0; i < N; i++) {
        const name = '2026' + (i < 30 ? '10' : '11') + String(i % 30 + 1).padStart(2, '0') + '-1000-copy' + String(i).padStart(2, '0'), d = path.join(from, name, 'seg'), sh1 = (N - i + 5) * DAY, swap = (t) => t.split('20261212-1000-seed01').join(name).split(String(off)).join(String(off - sh1));
        fs.mkdirSync(d, { recursive: true });
        const g = zlib.gzipSync(swap(gz).replace(/^(\d{13}),/gm, (x, t) => (Number(t) - sh1) + ',')), sum = JSON.parse(swap(one)), tj = JSON.parse(swap(seed));
        fs.writeFileSync(path.join(d, '000000.csv.gz'), g);
        fs.writeFileSync(path.join(d, '000000.json'), JSON.stringify(sum));
        tj.segs.forEach((x) => { if (x.utc0) x.utc0 -= sh1; });
        fs.writeFileSync(path.join(from, name, 'trip.json'), JSON.stringify(tj));
    }
    S = await start(dir);
    const all = (await RC.get(S, '/ui/api/trips')).json.total;
    const a = await download(S);
    await S.close();
    // (the way of a real server: its timer, not this check's; the time it may work in one go is short, so that the next sweep must follow at once)
    const B = await start(tmpDir(), { now: Date.now, reportFirstMs: 1500, reportWorkMs: 300, reportSweepMs: 60000 }), r = await bring(B, a.buf), t0 = Date.now();
    const say = async (p) => (await RC.get(B, p)).json, first = [await say('/ui/api/keep'), await say('/ui/api/records'), await say('/ui/api/trip?car=' + C + '&trip=20261212-1000-seed01'), await say('/ui/api/health?car=' + C)];
    is([all, r.status, r.json.n && r.json.n.trips], [N + 1, 200, N + 1], '20 an archive of ' + (N + 1) + ' trips comes in');
    ok(first[0].counting === N + 1 && first[1].counting === N + 1 && first[2].report && first[2].report.counting === N + 1 && first[3].counting === N + 1, '20 «Данные», «Рекорды», the trip and «Техсостояние» say how many are left', first.map((x) => (x.report ? x.report.counting : x.counting)));
    const olds = [];
    for (const p of ['/records?old=1', '/car/health?old=1&car=' + C, '/t/' + C + '/20261212-1000-seed01?old=1']) olds.push(/осталось \d+/.test((await RC.get(B, p)).text));
    is(olds, [true, true, true], '20 ... the old pages too');
    let slow = 0, left = N + 1;
    while (left && Date.now() - t0 < 60000) { const t1 = Date.now(); await RC.get(B, '/ui/api/trips'); left = (await say('/ui/api/records')).counting; slow = Math.max(slow, Date.now() - t1); await new Promise((x) => setTimeout(x, 100)); }
    const took = (Date.now() - t0) / 1000;
    ok(left === 0 && took < 45, '20 ... and all of them are counted within the minute (three a minute would take twenty)', [left, took]);
    ok(slow < 2000, '20 ... while a page is there at once', slow);
    const end = [await say('/ui/api/keep'), await say('/ui/api/records')];
    is([end[0].counting, end[1].counting, Object.keys(readJ(path.join(B.dir, 'reports', C, 'health.json')).trips).length], [0, 0, N + 1], '20 then nothing is said any more, and the history has every trip');
    await B.close();
    const web = (f) => fs.readFileSync(path.join(ROOT, 'server/web/src', f), 'utf8');
    ok(['pages/data.tsx', 'pages/records.tsx', 'pages/trip.tsx', 'pages/car-health.tsx'].every((f) => /<Counting n=/.test(web(f))) && !/за несколько минут/.test(web('pages/data.tsx')), '20 the new pages show it, and promise no «несколько минут»');
}

/** What the owner reads of a damaged file: what it holds and what to do, no path and no word of ours. */
async function checkSaid() {
    let S = await start(tmpDir());
    const k = await fill(S), C = CARS[0], T = 'cars/' + C + '/trips/' + k.trips[1], RBOX = 'racebox/' + CARS[1] + '/rb20261215T090000-0a0b0c/', dir = S.dir;
    fs.writeFileSync(path.join(dir, RBOX, 'src.gz'), zlib.gzipSync(crypto.randomBytes(4000).toString('hex')));
    S = await start(dir);
    is([(await settled(S)).unread.cut], [{ n: 0, names: [] }], '21 whole recordings: nothing is said of them');
    const half = (rel) => { const f = path.join(dir, rel), b = fs.readFileSync(f); fs.writeFileSync(f, b.subarray(0, Math.floor(b.length / 2))); };
    half(T + '/seg/000001.csv.gz');
    half(RBOX + 'src.gz');
    fs.writeFileSync(path.join(dir, T, 'trip.json'), '{');
    fs.writeFileSync(path.join(dir, RBOX, 'info.json'), '{');
    const st = await settled(S), q = await ask(S), words = (x) => !/\/|\.json|\.gz|unread|сервер таких/.test(x), all = st.unread.list.map((x) => x.name + ': ' + x.text);
    ok(st.unread.cut && st.unread.cut.n === 2 && st.unread.cut.names.some((x) => /^поездка 13\.12\.2026/.test(x)) && st.unread.cut.names.some((x) => /RaceBox/.test(x)), '21 a recording and a RaceBox file that end in the middle are named before the download', st.unread.cut);
    is(q.json.unread.cut, st.unread.cut, '21 ... with the password too');
    ok(all.length === 2 && all.every(words) && all.some((x) => /поездк/.test(x) && /цела/.test(x)) && all.some((x) => /RaceBox/.test(x) && /загрузите/.test(x)), '21 a damaged list of a trip and of a RaceBox file: what they are and what to do, no path', all);
    const x = await RC.get(S, q.json.path), B = await start(tmpDir()), r = await bring(B, x.buf), b = (await RC.get(B, '/ui/api/keep')).json;
    is([r.status, r.json.n.trips, b.n.trips], [200, 5, 5], '21 «Готово» says as many trips as there are, those too whose list was damaged');
    ok(b.names.kept.length > 0 && b.names.kept.every(words), '21 what lies aside there is called by what it holds', b.names.kept);
    await S.close();
    await B.close();
    const page = fs.readFileSync(path.join(ROOT, 'server/web/src/pages/data.tsx'), 'utf8');
    ok(!/папку unread|data\/unread|font-mono/.test(page) && /!news && <p[^>]*>В архиве все ваши поездки/.test(page), '21 the page names no folder of the server, and speaks of the password only where its field is');
}

/**
 * Made-up files, all of which the judge lets in: real ones with a few values changed for odd ones, of every kind of JSON that a page or the phone's routes read.
 * They come by archives of many cars; then every page and route, again after a start: none answers 500. FUZZ=n: how many, SEED=n: which.
 */
async function checkShapes() {
    const Fit = lib('keep_fit'), want = Number(process.env.FUZZ) || 20000, seed = Number(process.env.SEED) || 5, C = CARS[0], J = JSON.stringify;
    let s = seed;
    const rnd = () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }, pick = (l) => l[Math.floor(rnd() * l.length)];
    let S = await start(tmpDir());
    const k = await fill(S), dir = S.dir, phone = k.phone, rb = 'rb20261215T090000-0a0b0c';
    // a used server's own files, with everything in them that a page shows
    S = await start(dir);
    await sweeps(S, 3);
    const post = (p, b) => RC.send(S, { method: 'POST', path: '/api/app/v1/' + p, body: J(b), headers: bearer(phone, { 'content-type': 'application/json' }) }), hex = () => crypto.randomBytes(16).toString('hex'), get = async (p) => (await RC.send(S, { path: '/api/app/v1/' + p, headers: bearer(phone) })).json;
    await post('health/mark?car=' + C, { id: hex(), rev: (await get('health?car=' + C)).rev, do: 'done', row: 'wipers', date: '2026-12-12' });
    await S.close();
    const gps = { sum: null }, run = { kind: '0-100', t_s: 5.1, at: T0, gear_start: 1, gear_end: 4, ambient_c: 10, oil_c: 90, drive_mode: 'sport', program: 1, max_g_long: 0.5, quality: 'ok', source: 'car' };
    const tank = { km: 400, litres: 30, l100: 7.5, from: 1000, first: false, gap: false, more: false }, fuel = { litres: 21, more: false, at: T0 - 2 * DAY, odo: 1100, lo: 1090, tank }, warn = { code: 'tyre_drop', value: 0.2, wheel: 'fl' };
    const edit = (rel, fn) => put(dir, rel, (() => { const v = readJ(path.join(dir, rel)); fn(v); return v; })());
    const rich = 'cars/' + C + '/trips/' + k.trips[1];
    for (const n of [0, 1, 2]) edit(rich + '/seg/00000' + n + '.json', (v) => { v.gps = Object.assign({}, v.gps, { pos: [[1.2, 2.2, 10, 50, 1], [1.21, 2.21, 20, 60, null]], gnss: [[1.2, 2.2, 10]] }); v.gg = { 12: 3 }; });
    edit(rich + '/trip.json', (v) => { v.gps_pos = 6; });
    edit('reports/' + C + '/index.json', (v) => { const e = v.trips[GONE]; Object.assign(e, { runs: [run], health: J([[warn], [fuel]]), tg_fuel: [{ at: T0, odo: 1100, lo: 1090, t: T0, id: 'fuel-1' }] }); });
    edit('reports/' + C + '/' + GONE + '.json', (v) => { Object.assign(v, { runs: [run], best: { '0-100': run }, records: ['0-100'], refuels: [fuel], warnings: [warn], modes: [{ mode: 'sport', ms: 5000 }] }); });
    edit('reports/' + C + '/records.json', (v) => { v.top = { '0-100': [Object.assign({ trip: GONE, sort: T0 }, run)] }; v.last = v.top['0-100']; });
    put(dir, 'reports/' + C + '/tyres.json', { v: 1, trips: [{ trip: GONE, sort: T0 - 300 * DAY, med: { fl: 2.4, fr: 2.4, rl: 2.5, rr: 2.5 }, delta: { fl: 0, fr: 0, rl: 0, rr: 0 } }] });
    edit('papers/index.json', (v) => { v.papers.push(Object.assign(paperRec(N2 + 7, C, { kind: 'fuel', title: 'Made-up fuel', litres: 21 }), { refuel: { odo: 1100, lo: 1090, t: T0 - 2 * DAY } })); });
    put(dir, 'racebox/' + C + '/' + rb + '/info.json', readJ(path.join(dir, 'racebox', CARS[1], rb, 'info.json')));
    put(dir, 'racebox/' + C + '/' + rb + '/summary.json', { v: 1, stats: {}, track: [[1.2, 2.2, 10, 50, 1]] });
    fs.writeFileSync(path.join(dir, 'racebox', C, rb, 'src.gz'), zlib.gzipSync('made up'));
    const read = (rel) => fs.readFileSync(path.join(dir, rel), 'utf8');
    const per = ['trip.json', 'seg/000000.json', 'seg/000001.json', 'seg/000002.json'].map((f) => [rich + '/' + f, 3]).concat(['index', 'records', 'health', 'tyres', 'wheels', 'prices', 'state', GONE].map((f) => ['reports/' + C + '/' + f + '.json', 1]),
        [['faults/' + C + '.json', 1], ['racebox/' + C + '/' + rb + '/info.json', 1], ['racebox/' + C + '/' + rb + '/summary.json', 1], ['dash/' + C + '/u_abc123.json', 1]]).filter(([f]) => fs.existsSync(path.join(dir, f))), stay = { [rich + '/x']: ['000000', '000001', '000002'].map((n) => [rich + '/seg/' + n + '.csv.gz', fs.readFileSync(path.join(dir, rich, 'seg', n + '.csv.gz'))]) };
    const whole = ['papers/index.json', 'papers/marks.json', 'papers/cards.json', 'papers/me.json', 'papers/uploads.json', 'reports/bmw_faults.json', 'reports/prices_seen.json', 'cams/in/settings.json', 'cams/in/manual.json', 'cams/in/marks.json', 'mine.json'].filter((f) => fs.existsSync(path.join(dir, f)));
    const ODD = [0, -1, 0.5, 1, 7, 1e12, 8.6e15, -8.6e15, 4e12, '', 'x', '0', '__proto__', null, null, [], {}, [null], [{}], [1], [[]], { a: null }, true, false, T0 * 2, 'ж'.repeat(40)];
    /** Some places in it changed. */
    const twist = (text) => {
        const v = JSON.parse(text), at = [];
        const go = (o) => { for (const x of Object.keys(o)) { at.push([o, x]); if (o[x] && typeof o[x] === 'object') go(o[x]); } };
        go(v);
        for (let i = 1 + Math.floor(rnd() * 3); i > 0; i--) {
            const [o, x] = pick(at), how = rnd();
            if (Array.isArray(o)) { if (how < 0.2) o.length = Math.min(o.length, Number(x)); else if (how < 0.4) o.push(o[x]); else o[x] = pick(ODD); } else if (how < 0.35) delete o[x]; else if (Array.isArray(o[x]) && how < 0.55) o[x] = []; else o[x] = typeof o[x] === 'number' && how < 0.7 ? pick([o[x] + 1, -o[x], o[x] / 3, 0, null]) : pick(ODD);
        }
        return J(v);
    };
    /** One that the judge lets in, or the file as it was (rare). */
    const sound = (rel, text) => { for (let i = 0; i < 60; i++) { let t = null; try { t = twist(text); } catch (e) { continue; } if (t !== text && Fit.sound(rel, JSON.parse(t))) return [t, 1]; } return [text, 0]; };
    let n = 0, cars = 0, walks = 0, tars = 0, refused = 0;
    const bad = new Map(), CARN = 60, kinds = {};
    const seen = async (srv, list, note) => {
        const say = async (p, r) => { walks++; const st = await r.then((x) => x.status, (e) => e.code || e.message); if (typeof st !== 'number' || st >= 500) { const l = LOGS[LOGS.length - 1]; bad.set((note + p).replace(/f\d+x/g, '#').replace(/trips=.*/, ''), p + ' ' + st + ' ' + String(typeof l === 'string' ? l : J(l)).slice(-160)); } };
        const web = (p) => say(p, RC.request(srv, { path: p, headers: { authorization: RC.SESSION } })), app = (p) => say('app ' + p, RC.send(srv, { path: '/api/app/v1/' + p, headers: bearer(phone) }));
        for (const p of ['trips', 'papers', 'records', 'racebox', 'cars', 'cams', 'dash', 'tg', 'keep', 'phones', 'app']) await web('/ui/api/' + p);
        for (const p of ['/', '/papers', '/records', '/racebox', '/cars', '/cams', '/tg', '/dash']) await web(p + '?old=1');
        for (const p of ['trips', 'records', 'papers', 'me', 'state']) await app(p);
        for (const c of list) {
            const q = '?car=' + c, t = '&trip=' + k.trips[1];
            for (const p of ['trip' + q + t, 'trip' + q + t + '&more=1', 'thumbs' + q + '&trips=' + k.trips[1], 'car' + q, 'health' + q, 'dash' + q, 'dash/u_abc123' + q, 'racebox/file' + q + '&id=' + rb]) await web('/ui/api/' + p);
            for (const p of ['/t/' + c + '/' + k.trips[1] + '?old=1', '/car' + q + '&old=1', '/car/health' + q + '&old=1', '/racebox/' + c + '/' + rb + '?old=1', '/dash' + q + '&old=1',
                // (every download as well)
                '/t/' + c + '/' + k.trips[1] + '.csv', '/t/' + c + '/' + k.trips[1] + '.csv?excel=1', '/t/' + c + '/' + k.trips[1] + '.gpx', '/racebox/' + c + '/' + rb + '.csv', '/racebox/' + c + '/' + rb + '.vbo', '/racebox/' + c + '/' + rb + '.csv?f=openlap', '/racebox/' + c + '/' + rb + '.csv?src=1']) await web(p);
            for (const p of ['state' + q, 'trip' + q + t, 'car' + q, 'faults' + q, 'health' + q, 'thumbs' + q + '&trips=' + k.trips[1]]) await app(p);
        }
    };
    const keys = read('phones.json'), kcars = read('keys.json');
    const count = (rel, x) => { n += x; const kd = rel.split('/').slice(0, 1) + ' ' + rel.split('/').pop().replace(/\d{6}/, '#'); kinds[kd] = (kinds[kd] || 0) + x; };
    while (n < want) {
        const list = [], ids = Array.from({ length: CARN }, () => 'f' + (cars++) + 'x');
        for (const c of ids) {
            const own1 = (rel) => rel.replace(C, c);
            stay[rich + '/x'].forEach(([rel, b]) => list.push({ rel: own1(rel), body: b }));
            for (const [rel] of per) { const to = own1(rel), [t, y] = sound(to, read(rel).split(C).join(c)); count(rel, y); list.push({ rel: to, body: t }); }
        }
        for (const rel of whole) {
            // (what lies in one list for all: each paper, mark and camera is one of its own)
            let [t, y] = sound(rel, read(rel).split(C).join(ids[0]).split(CARS[1]).join(ids[1]));
            if (rel === 'papers/index.json') {
                const v = JSON.parse(read(rel)), l = [];
                for (let i = 0; i < 40; i++) { const p = J({ v: 1, seen: v.seen, done: [], gone: [], papers: [Object.assign({}, v.papers[i % v.papers.length], { car: pick(ids), n: N1 + i * 10, id: (N1 + i * 10) + '-1', last: N1 + i * 10, files: [(N1 + i * 10) + '-1.jpg'] })] }), z = sound(rel, p); y += z[1]; l.push(...JSON.parse(z[0]).papers); }
                t = J({ v: 1, seen: v.seen, done: [], gone: [], papers: l });
                if (!Fit.sound(rel, JSON.parse(t))) { const m = new Set(); t = J({ v: 1, seen: v.seen, done: [], gone: [], papers: l.filter((p) => !m.has(p.id) && m.add(p.id)) }); }
            } else if (/^papers\/(marks|cards)/.test(rel)) {
                const v = JSON.parse(read(rel)), base = Object.values(v.cars)[0], cs = {};
                ids.forEach((c) => { const z = sound(rel, J({ v: 1, cars: { [c]: base } })); y += z[1]; Object.assign(cs, JSON.parse(z[0]).cars); });
                t = J({ v: 1, cars: cs });
            }
            count(rel, y);
            list.push({ rel, body: t });
        }
        const pk = JSON.parse(kcars);
        list.push({ rel: 'keys.json', body: J({ v: 1, cars: pk.cars, phones: JSON.parse(keys).phones }) });
        const at = tmpDir();
        let B = await start(at);
        const r = await bring(B, tarOf(list), '?keys=1');
        tars++;
        if (r.status !== 200) { refused++; bad.set('refused ' + r.json.why + ' ' + String(r.json.file).replace(/f\d+x/, '#'), r.text.slice(0, 200)); await B.close(); if (refused > 5) break; continue; }
        await seen(B, ids, '');
        await sweeps(B, 1).catch((e) => bad.set('the sweep', String(e && e.stack).slice(0, 200)));
        await B.close();
        B = await start(at).catch((e) => { bad.set('the start', String(e && e.stack).slice(0, 200)); return null; });
        if (B) { await seen(B, ids, 'after a start '); await B.close(); }
        fs.rmSync(at, { recursive: true, force: true });
        if (VERBOSE) console.log('     ' + n + ' files, ' + walks + ' answers, ' + bad.size + ' bad');
    }
    // a RaceBox session without its recording is let in: there is no such file then, before and after a start, whatever it is asked for as
    const lone = tmpDir(), given = stay[rich + '/x'].filter(([rel]) => !/\/src\.gz$/.test(rel));
    let L = await start(lone);
    const lr = await bring(L, tarOf(given.map(([rel, b]) => ({ rel, body: b })).concat(per.map(([rel]) => ({ rel, body: read(rel) }))))), asks = async () => { const out = []; for (const e of ['.csv', '.vbo', '.csv?f=openlap', '.csv?src=1']) out.push((await RC.get(L, '/racebox/' + C + '/' + rb + e)).status); return out; }, before = await asks();
    await L.close();
    L = await start(lone);
    is([lr.status, before, await asks()], [200, [404, 404, 404, 404], [404, 404, 404, 404]], '22 a RaceBox session without its recording: let in, and each of its downloads answers «not found»');
    await L.close();
    ok(!bad.size && n >= want, '22 ' + n + ' odd files that are let in, by ' + tars + ' archives, ' + walks + ' answers of the pages and of the phone\'s routes, before and after a start: none is 500 (SEED=' + seed + ')', Array.from(bad).slice(0, 12));
    if (VERBOSE || bad.size) console.log('     ' + J(kinds) + '\n' + Array.from(bad).map((x) => '     ' + x.join(' <- ')).join('\n'));
}

/* ---------------- 14: one at a time ---------------- */

async function checkSingly() {
    let S = await start(tmpDir());
    const k = await fill(S), base = S.dir, C0 = CARS[0], J = lib('keep_job');
    // killed at each change under papers/ and tg/out/papers/
    await J.put(base, { kind: 'wipe', what: 'car', car: C0 });
    const bad = [];
    let died = 0;
    for (let i = 1; i < 12; i++) {
        const dir = tmpDir();
        fs.cpSync(base, dir, { recursive: true });
        const r = spawnSync(process.execPath, [__filename, '--kill', dir, String(i)], { encoding: 'utf8' });
        if (r.signal !== 'SIGKILL') break;
        died++;
        S = await start(dir);
        const ix = readJ(path.join(dir, 'papers/index.json')), names = new Set([].concat(...ix.papers.map((p) => p.files))), stray = Array.from(files(dir, 'papers/files').keys()).filter((f) => !names.has(path.basename(f)));
        if (stray.length || ix.papers.some((p) => p.car === C0)) bad.push([i, stray]);
        await S.close();
    }
    ok(died >= 3 && !bad.length, '14 a car\'s deletion killed at each of ' + died + ' changes of the papers: after the start no photo lies there without its paper', bad);
    fs.unlinkSync(path.join(base, 'keep/job.json'));

    // an archive of 200 000 files that is refused: they go one after the other (fs.rm would take them all at once, and the memory with them)
    const tree = tmpDir(), was = fs.promises.unlink, Fl = lib('files');
    let now1 = 0, most = 0, rm = 0;
    for (let i = 0; i < 300; i++) put(tree, 'a/' + i % 7 + '/' + i % 3 + '/' + i, 'x');
    put(tree, 'b/x', 'stays');
    fs.symlinkSync(path.join(tree, 'b'), path.join(tree, 'a/1/link'));
    fs.promises.unlink = async (...a) => { most = Math.max(most, ++now1); rm++; try { return await was(...a); } finally { now1--; } };
    await Fl.removeTree(path.join(tree, 'a')).then(() => Fl.removeTree(path.join(tree, 'none'))).finally(() => { fs.promises.unlink = was; });
    is([fs.readdirSync(tree), fs.existsSync(path.join(tree, 'b/x')), rm, most], [['b'], true, 301, 1], '14 a big folder is removed one file at a time, and what a link in it points to stays');
    ok(['keep_in', 'keep_job'].every((f) => !/fsp\.rm\(/.test(fs.readFileSync(path.join(ROOT, 'server/lib', f + '.js'), 'utf8'))), '14 ... and an archive and the leavings of a job go that way');

    // something comes between the last look and the stop
    const dir = tmpDir(), put0 = J.put, B = await start(dir);
    let key = null;
    J.put = async (root, job) => { await put0(root, job); if (job.kind === 'import') { J.put = put0; key = await RC.pairCar(B, 'car-late01'); } };
    const r = await bring(B, WHOLE).finally(() => { J.put = put0; });
    is([r.status, r.json.error, /машина/.test(r.json.text), key && (await RC.send(B, { path: '/api/v1/ping', headers: bearer(key, { 'x-car-id': 'car-late01' }) })).status, files(dir, 'cars').size, fs.existsSync(path.join(dir, 'keep/in')), fs.existsSync(path.join(dir, 'keep/job.json'))], [409, 'not_empty', true, 200, 0, false, false], '14 a car approved while the archive was being put in place keeps its key; the archive is not in, and he is told what there is');
    await B.close();

    // cars that have only a history, only dashboards, only a RaceBox file, only something in unread/
    S = await start(base);
    put(base, 'dash/car-dash01/u_abc123.json', { made: 'up' });
    put(base, 'reports/car-gone01/index.json', { v: 1, trips: { [GONE]: { sort: 1, start: 1, end: 2, dist_km: 1, basis: { n: 1, calc: 1 } } } });
    put(base, 'racebox/car-race01/rb20261215T090000-0a0b0d/src.gz', 'x');
    put(base, 'faults/car-flt01.json', { v: 1 });
    put(base, 'unread/faults/car-odd01.json', 'x');
    const cars = async () => { const a = (await RC.get(S, '/ui/api/cars')).json, b = (await RC.get(S, '/ui/api/keep')).json; return [a.cars.map((c) => c.car).concat(a.rest || []).sort(), b.cars.map((c) => c.car).sort()]; };
    const [on, counted] = await cars();
    is([on, counted.length], [counted, 7], '14 every car that «Данные» counts is on «Машины»');
    for (const c of ['car-dash01', 'car-gone01', 'car-race01', 'car-flt01', 'car-odd01']) await remove(S, { what: 'car', car: c });
    is(await cars(), [CARS, CARS], '14 ... and can be deleted there by itself');

    // the same drive by the other app
    const t0 = k.trips[0], twin = '20261212-1001-other1', from = path.join(base, 'cars', C0, 'trips');
    await S.close();
    fs.cpSync(path.join(from, t0), path.join(from, twin), { recursive: true });
    change('cars/' + C0 + '/trips/' + twin + '/trip.json', (v) => Object.assign(v, { trip: twin, by: 'cat-link' }))(base);
    S = await start(base);
    const page = async (t) => { const v = (await RC.get(S, '/ui/api/trip?car=' + C0 + '&trip=' + t)).json; return [v.copy, v.copies]; }, a = await page(t0), b = await page(twin), one = a[0] ? twin : t0, two = a[0] ? t0 : twin;
    is([a, b].sort((x) => (x[0] ? 1 : -1)), [[null, [two]], [one, []]], '14 the page of a trip knows the other app\'s recording of it');
    await remove(S, { what: 'trip', car: C0, trip: one });
    is(await page(two), [null, []], '14 ... which counts once that trip is deleted');

    // two shapes that a list may have and no page could show
    await S.close();
    change('papers/index.json', (v) => { v.papers[0].refuel = 'x'; v.papers[1].paper.items = null; })(base);
    change('reports/' + C0 + '/health.json', (v) => { v.trips[0].start = 1e300; })(base);
    S = await start(base);
    is([(await RC.get(S, '/ui/api/papers')).status, (await RC.get(S, '/ui/api/health?car=' + C0)).status, (await RC.get(S, '/ui/api/car?car=' + C0)).status], [200, 200, 200], '14 a paper without its rows, a refuel that is none, a trip at no time: the pages open');

    // the bridge's intervals: under which key is that car asked about?
    await S.close();
    const card = (o) => Object.assign({ n: 1, revs: {}, skip: [], seen: [] }, { set: Object.assign({ make: 'BMW', year: 2020 }, o) });
    put(base, 'papers/cards.json', { v: 1, cars: { [C0]: card({ model: 'Made Up One' }), [CARS[1]]: card({ model: 'Made Up Two' }) } });
    S = await start(base, null, { RECV_CLAUDE_CARS: 'on' });
    fs.mkdirSync(path.join(base, 'tg/in'), { recursive: true });
    await sweeps(S, 2);
    const asks = (readJ(path.join(base, 'tg/in/cars.json')) || { ask: [] }).ask, mine = asks.find((x) => x.card.model === 'Made Up One'), other = asks.find((x) => x.card.model === 'Made Up Two');
    await remove(S, { what: 'car', car: C0 });
    const f = readJ(path.join(base, 'tg/in/control.json')).forget;
    ok(!!mine && !!other && f.cars.includes(mine.key) && !f.cars.includes(other.key) && !JSON.stringify(f).includes(C0), '14 the bridge is told to forget what Claude said of that car, and of no other', [asks, f]);
    await S.close();
}

/** begin() of a job in a process that dies right after its n-th change under papers/ and tg/out/papers/. */
async function kill(dir, n) {
    let i = 0;
    for (const f of ['rename', 'unlink']) { const was = fs.promises[f]; fs.promises[f] = async (...a) => { await was(...a); if (/\/papers\//.test(String(a[f === 'rename' ? 1 : 0]).slice(dir.length)) && ++i === n) process.kill(process.pid, 'SIGKILL'); }; }
    await lib('keep_job').begin({ root: dir, log: { info() {}, warn() {}, error() {} }, now: () => NOW });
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
    ok(/телефон/.test(lo) && /ключи машин/i.test(lo) && /Telegram/.test(lo) && /отключить телефоны/.test(lo) && /--cars/.test(lo), '10 README: what --logout-all closes, and what only with --cars', lo);
}

/* ---------------- 23. what 0.50.0 writes ---------------- */

/** One of each file that 0.50.0 writes or writes in a new shape: [its path, the side it is on, what is in it]. */
const BADS = [
    ...['index', 'marks', 'cards', 'uploads', 'me'].map((f) => ['papers/' + f + '.json.bad', 'aside']), ['papers/index.json.bad12', 'aside'], ['reports/' + CARS[0] + '/wheels.json.bad3', 'aside'], ['reports/' + CARS[0] + '/prices.json.bad2', 'aside'],
    ['reports/' + CARS[0] + '/index.json.bad', 'aside'], ['reports/' + CARS[0] + '/tyres.json.bad2', 'aside'], ['reports/' + CARS[0] + '/health.json.bad4', 'again'], ['reports/bmw_faults.json.bad', 'aside'], ['faults/' + CARS[0] + '.json.bad99', 'aside'],
    ['cams/in/settings.json.bad', 'aside'], ['cams/in/manual.json.bad2', 'aside'], ['cams/in/marks.json.bad', 'aside'], ['papers/up_by.json.bad', 'pass'],
    ['tg/out/papers.json.bad', 'aside'], ['tg/out/prices.json.bad2', 'aside'], ['tg/out/sent.json.bad', 'private'], ['tg/out/chat.json.bad2', 'private'], ['tg/out/state.json.bad', 'private']
];
const NEWS = {
    'password_set.json': ['private', { v: 1, at: 5 }], 'papers/up_by.json': ['pass', { v: 1, by: { ['c'.repeat(32)]: '0f1e2d3c4b5a6978' } }],
    'cams/out/was/osm/RS.json.gz': ['private', 'CANARY-WAS']
};
/** ... and two that no start leaves there. */
const PASSING = { 'auth/closing.json': 'private', 'racebox/tmp/rb20261215T090000-0a0b0c.0a0b0c0d/src.gz': 'again' };

async function checkNew() {
    const S0 = await start(tmpDir()), dir = S0.dir, M = lib('keep_map'), Words = lib('keep_words'), Fit = lib('keep_fit'), Store = lib('report_store'), J = lib('keep_job'), quiet = { info() {}, warn() {}, error() {} };
    const k = await fill(S0), U = N2 + 1000, up = 'a'.repeat(32);
    let S = await start(dir);
    // a segment over CELLS_MAX (its series has a `step`), one whose header leaves two counts out, a trip of the year 2999
    const lines = (n, w, t0) => Array.from({ length: n }, (_, i) => [(t0 || 0) + i * 1000, (t0 || 0) + i * 1000, '1', String(50 + i % 150)].concat(Array.from({ length: w }, (x, j) => String(j + i % 7))).join(','));
    const send = async (trip, n, w, off) => {
        const cols = ['speed_kmh'].concat(Array.from({ length: w }, (_, i) => 'x' + i)), meta = { v: 1, car: CARS[1], trip, seq: 0, n: 1, final: true, why: 'end', app: '0.45.0', node: 'v8.16.2', boot: 'b-' + trip, clock: 'ok', off_ms: off, tz_min: 60, lost: 0, upd: {} };
        const gz = zlib.gzipSync(Buffer.from(F.segmentText(meta, cols, lines(n, w)))), r = await RC.upload(S, k.car[1], { gz, sha: sha(gz), meta });
        return r.status;
    };
    is([await send('20261216-1300-wide01', 4000, 60, NOW - 2 * HOUR), await send('20261216-1400-y2999a', 60, 0, Date.UTC(2999, 0, 1))], [201, 201], '23 a very wide hour and a trip of the year 2999 are stored');
    const sum = readJ(path.join(dir, 'cars', CARS[1], 'trips/20261216-1300-wide01/seg/000000.json'));
    ok(sum.series.step > 1 && sum.received === NOW && sum.meta.rows === null, '23 ... its series has a step; a header without its counts is stored as it came, and its summary is not made a second time', [sum.series.step, sum.received - NOW, sum.meta.rows]);
    await sweeps(S, 4);
    await S.close();

    // what the parts write now, by their own hands where that is one call
    const rs = new Store.RepStore(dir, () => NOW, quiet), hand = path.join(dir, 'tg/in/up');
    put(dir, 'tg/in/up/' + up + '-1.jpg', JPG('not readable'));
    put(dir, 'tg/in/up/' + up + '-2.jpg', JPG('page two'));
    is([await rs.upAside(U, { up, at: U, why: 'nothing', note: 'made-up words', of: null }), fs.readdirSync(path.join(dir, 'papers/unread')).filter((f) => parseInt(f, 10) === U).sort()], [2, [U + '-1.jpg', U + '-2.jpg', U + '.json']], '23 a paper that could not be read is put aside with its pages');
    const no = await rs.upAside(U + 1, { up, at: U, why: 'nothing', note: 'x'.repeat(5000), of: null }).then(() => 'written', (e) => e.code);
    is([no, fs.readdirSync(path.join(dir, 'papers/unread')).filter((f) => parseInt(f, 10) === U + 1)], ['shape', []], '23 its writer looks at what it writes: one that the judge would refuse is not written, and the hand-over stays');
    fs.rmSync(hand, { recursive: true, force: true });
    const ix = readJ(path.join(dir, 'papers/index.json'));
    ix.papers[0] = Object.assign({}, ix.papers[0], { was: [N1 - 5000], fwd: true });
    put(dir, 'papers/index.json', ix);
    put(dir, 'papers/uploads.json', { v: 1, ups: [{ id: 'b'.repeat(32), at: NOW }, { id: 'c'.repeat(32), at: NOW, say: true, bad: true }, { id: 'd'.repeat(32), at: NOW, say: true, set: true }] });
    const marks = readJ(path.join(dir, 'cams/in/marks.json')), where = { lat: 1.25, lon: 2.25, type: 'fixed', brg: 90 };
    marks.marks[1].hide_at = where;                                                   // (of an open base; the first one's is a bought one)
    marks.marks[0].hide_at = Object.assign({}, where, { lat: 7.654321 });
    marks.marks.push(Object.assign({}, marks.marks[1], { id: 'm-1', state: 'returned', hide: undefined, hide_at: undefined, k: undefined }));       // (an id is unique for its car only)
    put(dir, 'cams/in/marks.json', marks);
    Object.keys(NEWS).forEach((f) => put(dir, f, NEWS[f][1]));
    BADS.forEach(([f]) => put(dir, f, '{"v":1,"x":"CANARY-BROKEN'));

    is(Object.keys(NEWS).filter((f) => { const s = M.sideOf(f); return !s || s.side !== NEWS[f][0]; }).concat(BADS.filter(([f, side]) => { const s = M.sideOf(f); return !s || s.side !== side; }).map((x) => x[0]), Object.keys(PASSING).filter((f) => (M.sideOf(f) || {}).side !== PASSING[f])), [], '23 each new file has its side');
    is(['papers/index.json.bad-mine', 'papers/unread/x.sh', 'papers/unread/5-1.svg', 'papers/up_by.txt', 'password_set.json.bak'].map((f) => M.sideOf(f)), [null, null, null, null, null], '23 ... and nothing else has one by it');
    const chat = { v: 1, n: 5, up: null, at: NOW, why: 'nothing', note: 'слова', of: null }, US = require(path.join(ROOT, 'server/lib/report_store.js')).unreadSound;
    is([(M.sideOf('papers/unread/5-1.png') || {}).side, (M.sideOf('tg/in/prices.json') || {}).side, US(chat, 5), US(Object.assign({}, chat, { up: 'x' }), 5), US(chat, 6)], ['in', 'pass', true, false, false], '23 ... a photo from the chat that could not be read has: any kind of picture, and no id of an upload');
    S = await start(dir);
    const st = await settled(S), all = Array.from(files(dir).keys());
    is(all.filter((f) => M.sideOf(f) === null).concat(st.unknown), [], '23 nothing of it is unknown to the page');
    is([st.aside.slice().sort(), st.unread.n, st.unread.text], [BADS.filter((x) => x[1] === 'aside').map((x) => x[0]).sort(), 0, null], '23 the page names the broken copies, and has no file that a new server would not read');
    ok(st.names.aside.every((x) => !/[\/_]|\.json|\.bad|файл «/.test(x)), '23 ... in words, not by path', st.names.aside);
    is([Words.titleOf('papers/unread/' + U + '.json'), Words.titleOf('papers/up_by.json.bad2'), /«|\.json/.test(Words.titleOf('password_set.json'))], ['документ, который не удалось прочитать', 'список отправленных с телефона документов', false], '23 ... so are the other new ones');

    const r = await download(S), list = untar(r.buf), by = new Map(list.map((x) => [x.rel, x])), m = JSON.parse(by.get('MANIFEST.json').body);
    is([r.status, m.unread, m.unknown, m.missing, m.n.papers, m.n.pages, list.filter((x) => /\.bad|^unread\//.test(x.rel)).length, r.buf.includes('CANARY')], [200, 0, 0, 0, 2, 5, 0, false], '23 the archive: whole, no broken copy, nothing private');
    is([r.buf.includes('0f1e2d3c4b5a6978'), r.buf.includes('7.654321'), JSON.parse(by.get('cams/in/marks.json').body).marks.map((x) => x.hide_at || null)], [false, false, [null, where, null, null]], '23 ... not which phone sent what, and of a camera of a bought base not where it stands');
    const N = await start(tmpDir()), got = await bring(N, r.buf);
    is([got.status, got.json && got.json.unread, got.json && got.json.n.trips, fs.existsSync(path.join(N.dir, 'unread'))], [200, 0, 7, false], '23 an empty server takes it, and nothing lands in unread/', got.text);
    const now1 = files(N.dir), was1 = files(dir), kept = Array.from(was1.keys()).filter((f) => { const s = M.sideOf(f); return s.side === 'in' && !/^cams\/in\/marks|\/trip\.json$|^papers\/index/.test(f); });
    is(kept.filter((f) => now1.get(f) !== was1.get(f)), [], '23 ... every file as it was (' + kept.length + ')');
    const say = async (srv) => (await RC.get(srv, '/ui/api/papers')).json, a1 = await say(S), a2 = await say(N);
    is([a1.unread.length, a2.unread, a2.papers.length], [2, a1.unread, a1.papers.length], '23 «Не прочитано» says the same on the new server');
    is([readJ(path.join(N.dir, 'papers/index.json')).papers.map((x) => [x.was, x.fwd]), (await RC.get(N, '/ui/api/trip?car=' + CARS[1] + '&trip=20261216-1300-wide01&more=1')).status], [[[[N1 - 5000], true], [undefined, undefined]], 200], '23 ... and the earlier answers of a photo and the forwarded words came along');
    is((await RC.get(N, '/ui/papers/' + U + '-2.jpg')).status, 200, '23 ... with their photos');
    await N.close();
    await S.close();

    // the judge
    const good = { v: 1, n: 5, up, at: 5, why: null, note: null, of: null }, judged = (o, rel) => Fit.sound(rel || 'papers/unread/5.json', Object.assign({}, good, o));
    is([judged({}), judged({ why: 'nothing', note: 'слова', of: 3 }), judged({ n: 6 }), judged({ up: '../x' }), judged({ at: 'now' }), judged({ why: 'Bad words' }), judged({ note: 'x'.repeat(4001) }), judged({ of: -1 }), judged({ v: 2 }), Fit.sound('papers/unread/5.json', [])],
        [true, true, false, false, false, false, false, false, false, false], '23 the judge of a paper that could not be read');
    const seg = (o) => Fit.sound('cars/a/trips/20261216-1300-wide01/seg/000000.json', Object.assign({}, sum, o)), series = (step) => seg({ series: Object.assign({}, sum.series, { step }) });
    is([seg({}), series(0), series(1.5), series(1e9), seg({ meta: Object.assign({}, sum.meta, { rows: 'x' }) })], [true, false, false, false, false], '23 ... of a step in a series; a count that was left out is no fault, a wrong one is');
    const mk = (o) => Fit.sound('cams/in/marks.json', { v: 1, marks: [Object.assign({}, marks.marks[1], { hide_at: Object.assign({}, where, o) })] });
    is([mk({}), mk({ brg: null }), mk({ lat: 'x' }), mk({ brg: 400 }), mk({ type: 'x' })], [true, true, false, false, false], '23 ... of the place of a hidden camera');
    const papersOk = (o) => Fit.sound('papers/index.json', Object.assign({}, ix, { papers: [Object.assign({}, ix.papers[0], o)] }));
    is([papersOk({}), papersOk({ was: Array(51).fill(5) }), papersOk({ was: ['x'] }), papersOk({ fwd: 1 })], [true, false, false, false], '23 ... of the earlier answers of a paper');
    const scale = new Fit.Scale(), full = Array.from({ length: Store.UNREAD_MAX + 1 }, (_, i) => scale.on('papers/unread/' + (i + 1) + '.json', 100).why);
    is([full.filter(Boolean).length, full[Store.UNREAD_MAX] && full[Store.UNREAD_MAX].rule, new Fit.Scale().on('papers/unread/1.json', 65 * 1024).why.rule], [1, 'many', 'size'], '23 no more of them than their writer keeps, none longer');
    const dF = tmpDir(), rF = new Store.RepStore(dF, () => NOW, quiet);
    fs.mkdirSync(rF.tmp, { recursive: true });
    for (let i = 1; i <= Store.UNREAD_MAX; i++) put(dF, 'papers/unread/' + i + '-1.jpg', JPG('x'));
    put(dF, 'tg/in/up/' + up + '-1.jpg', JPG('one more'));
    const over = await rF.upAside(Store.UNREAD_MAX + 1, { up, at: 5, why: 'nothing', note: null, of: null }).then(() => 'written', (e) => e.code);
    is([over, fs.existsSync(path.join(dF, 'tg/in/up', up + '-1.jpg')), await rF.upAside(7, { up, at: 5, why: 'nothing', note: null, of: null }), (await rF.unread()).length], ['unread_full', true, 1, Store.UNREAD_MAX], '23 ... and one more stays where it was handed over: it is not lost');

    // away with a trip, a car, everything
    const wipe = async (job) => { await J.put(dir, Object.assign({ kind: 'wipe' }, job)); await J.begin({ root: dir, log: quiet, now: () => NOW }); return BADS.map((x) => x[0]).concat(Object.keys(NEWS), 'papers/unread/' + U + '.json', 'papers/unread/' + U + '-1.jpg').filter((f) => !fs.existsSync(path.join(dir, f))).sort(); };
    const T1 = ['tg/out/sent.json.bad'];
    is(await wipe({ what: 'trip', car: CARS[0], trip: k.trips[0] }), T1.slice().sort(), '23 a trip goes: every copy of a list of his stays, for it holds others too');
    const page = (f) => fs.readFileSync(path.join(ROOT, 'server/web/src/pages', f), 'utf8');
    ok(/отложенная копия/.test(page('trip.tsx')) && /не удалось прочитать/.test(page('cars.tsx')) && /отложенные повреждённые копии общих списков/.test(page('cars.tsx')), '23 ... and the question before it says so; before a car\'s it says what of the photos stays');
    const C1 = T1.concat(BADS.map((x) => x[0]).filter((f) => f.indexOf(CARS[0]) >= 0 || /bmw_faults/.test(f)));
    is(await wipe({ what: 'car', car: CARS[0] }), Array.from(new Set(C1)).sort(), '23 a car goes: with the copies in its own folders; those of common lists stay');
    const left = await wipe({ what: 'all' }), stay = BADS.map((x) => x[0]).concat(Object.keys(NEWS)).filter((f) => left.indexOf(f) < 0).sort();
    is(stay, ['cams/out/was/osm/RS.json.gz', 'password_set.json'], '23 everything goes: of the new files only the login\'s own and the camera base stay');
    is([fs.existsSync(path.join(dir, 'papers/unread')), files(dir, 'racebox').size, fs.existsSync(path.join(dir, 'tg/out/chat.json')), (await M.own(dir)).list], [false, 0, true, []], '23 ... the photos that could not be read too; the chat itself stays bound');

    // the car's part of the space goes by the files, whatever trip.json says
    const dS = tmpDir(), B1 = await start(dS);
    for (const c of CARS) { const key = await RC.pairCar(B1, c); for (let i = 0; i < (c === CARS[0] ? 5 : 1); i++) await drive(B1, c, key, '2026121' + i + '-1000-part0' + i, T0 - (6 - i) * DAY, [1000 + i * 50, 1040 + i * 50], 40); }
    const real = B1.store.usedBy().get(CARS[0]).all, used = B1.store.used;
    await B1.close();
    for (let i = 0; i < 5; i++) { const f = 'cars/' + CARS[0] + '/trips/2026121' + i + '-1000-part0' + i + '/trip.json', t = readJ(path.join(dS, f)); t.bytes = 1; t.segs.forEach((x) => { x.bytes = 1; }); put(dS, f, t); }
    const B2 = await start(dS, { maxBytes: Math.ceil(used / 0.95) }), mine = B2.store.usedBy().get(CARS[0]).all;
    is([Math.abs(mine - real) < 200, B2.store.capWhy(CARS[0], CARS), B2.store.capWhy(CARS[1], CARS)], [true, 'share', null], '23 a trip.json that says one byte takes nobody else\'s part of the space', [mine, real]);
    await B2.close();

    // the log: whatever strangers ask, a bounded number of lines and of memory
    const out = [], lg = lib('log').make((x) => out.push(x)), h0 = process.memoryUsage().heapUsed;
    for (let i = 0; i < 200000; i++) lg.warn('auth_failed', { ip: '2001:db8:' + (i % 65536).toString(16) + ':' + (i >> 16) + '::/64', kind: 'k' + i });
    ok(out.length <= lib('log').PACE.most && process.memoryUsage().heapUsed - h0 < 32 * 1048576, '23 200 000 refusals of as many addresses: 30 lines, nothing piles up', [out.length, process.memoryUsage().heapUsed - h0]);
}

/* ---------------- --big: the memory ---------------- */

/* ---------------- 24. nothing of his goes by itself ---------------- */

/** Everything of his in a server's folder, each thing by a name of its own, wherever it lies now: a list or the file of its year. */
function holdings(dir) {
    const out = new Set(), at = (rel) => readJ(path.join(dir, rel)), add = (...x) => out.add(x.join(' ')), list = (v, k) => (v && Array.isArray(v[k]) ? v[k] : []);
    const cars = new Set();
    for (const rel of files(dir).keys()) {
        // (the car's logs are technical: they have a room, no term)
        if (/^(cars\/.*\/seg\/|papers\/(files|unread)\/|racebox\/.*(src\.gz|info\.json)|dash\/.*\/(old\/)?u_|tg\/in\/up\/|tg\/out\/papers\/|unread\/)/.test(rel) || /\.json\.(bad|broken)/.test(rel)) add('file', rel);
        const m = /^(?:reports|cars|faults)\/([a-z0-9-]+)[/.]/.exec(rel);
        if (m && m[1] !== 'tmp') cars.add(m[1]);
        let y = /^reports\/([^/]+)\/health(\.\d{4}(-\d+)?)?\.json$/.exec(rel);
        if (y) list(at(rel), y[2] ? 'rows' : 'trips').forEach((x) => add('row', y[1], x.trip));
        if ((y = /^reports\/([^/]+)\/prices(\.\d{4}(-\d+)?)?\.json$/.exec(rel))) list(at(rel), y[2] ? 'rows' : 'prices').forEach((x) => add('price', y[1], x.n, x.t));
        if ((y = /^(faults\/[^/.]+|reports\/bmw_faults)(\.\d{4}(-\d+)?)?\.json$/.exec(rel))) { const v = at(rel); (y[2] ? list(v, 'rows') : Object.keys((v && v.seen) || {}).map((k) => Object.assign({ k }, v.seen[k]))).forEach((x) => add('fault', y[1], x.k)); }
        if ((y = /^reports\/([^/]+)\/index\.json$/.exec(rel))) Object.keys(at(rel).trips).forEach((t) => add('trip', y[1], t));
        if ((y = /^reports\/([^/]+)\/wheels\.json$/.exec(rel))) list(at(rel), 'marks').forEach((x) => add('wheels', y[1], x.at));
    }
    list(at('papers/index.json'), 'papers').forEach((x) => add('paper', x.id, x.paper.title));
    for (const f of ['marks', 'cards']) { const v = at('papers/' + f + '.json'); Object.keys((v && v.cars) || {}).forEach((c) => { list(v.cars[c], 'list').forEach((m) => add('mark', c, m.id)); Object.keys(v.cars[c].set || {}).forEach((x) => add('card', c, x)); }); }
    list(at('papers/me.json'), 'lines').forEach((x) => add('line', x.id));
    list(at('cams/in/marks.json'), 'marks').forEach((x) => add('camera mark', x.car, x.id));
    list(at('cams/in/manual.json'), 'items').forEach((x) => add('camera', x.id));
    list(at('mine.json'), 'cars').forEach((x) => add('mine', x));
    const keys = at('keys.json');
    Object.keys((keys && keys.cars) || {}).forEach((c) => keys.cars[c].keys.forEach((k) => add('key', c, k.sha || k.fp)));
    list(at('phones.json'), 'phones').forEach((x) => add('phone', x.id));
    return out;
}
const lack = (was, now) => Array.from(was).filter((x) => !now.has(x));
const faultsOf = (t, list, clock) => ({ v: 1, at: t, scope: 'stored', units: [[18, 'AB12C1', 'ok'], [24, null, 'ok']], list, cleared: null, clock });
async function readFaults(srv, car, key, list) {
    const f = faultsOf(NOW - MIN, list);
    delete f.clock;
    return (await RC.send(srv, { method: 'POST', path: '/api/v1/faults', body: JSON.stringify(f), headers: bearer(key, { 'x-car-id': car, 'x-car-now': String(NOW), 'content-type': 'application/json' }) })).status;
}
const copyGo = (srv, body, h) => RC.request(srv, { method: 'POST', path: '/ui/api/keep/copy', ip: '198.51.100.' + (++asked % 250), body: JSON.stringify(body), headers: own(srv, Object.assign({ 'content-type': 'application/json' }, h)) });

/** One of everything, ten years on and back: what is his is all there. */
async function checkYears() {
    const dir = tmpDir(), up = 'c'.repeat(32), up2 = 'd'.repeat(32), C = CARS[0], F0 = [[18, '1B0A20', 9], [18, '1B0A77', 9]];
    NOW = T0;
    let S = await start(dir);
    const k = await fill(S);
    // what a used server has beside it: things of long ago, and what waits for a bridge that is not there
    BADS.filter((x) => x[1] === 'aside').forEach(([f]) => put(dir, f, '{"v":1,"papers":[{"id":"made up"'));
    put(dir, 'tg/out/papers.json.bad', '{"v":1,"papers":[{"n":5');
    put(dir, 'tg/out/papers/5-1.jpg', JPG('a photo of a broken list'));
    const cm = readJ(path.join(dir, 'cams/in/marks.json'));
    cm.marks.forEach((m) => { m.id = 'made-up-' + m.id; });
    cm.marks.push(Object.assign({}, cm.marks[0], { id: 'made-up-refused', trip: undefined, hide: undefined, k: undefined, state: 'rejected', recv: T0 - 300 * DAY, decided: T0 - 299 * DAY }));
    put(dir, 'cams/in/marks.json', cm);
    const gone = { first: T0 - 90 * DAY, last: T0 - 60 * DAY, gone: T0 - 29 * DAY, now: false }, cf = readJ(path.join(dir, 'faults/' + C + '.json')), bf = readJ(path.join(dir, 'reports/bmw_faults.json'));
    cf.seen['18:1B0A99'] = gone;
    put(dir, 'faults/' + C + '.json', cf);
    bf.seen['41:480A99'] = { first: gone.first, last: gone.last, gone: gone.gone };
    put(dir, 'reports/bmw_faults.json', bf);
    put(dir, 'papers/marks.json', { v: 1, cars: { [C]: { v: 1, n: 1, list: [{ id: 'a'.repeat(32), n: 1, at: T0 - 900 * DAY, do: 'done', rows: ['oil'], date: '2024-06-01', km: 1000, paper: null, set: null, next: null }], seen: [], gone: [], told: [] } } });
    put(dir, 'papers/me.json', { v: 1, tone: 'calm', adapt: true, asked: 'done', loose: 0, lines: [{ id: '0123456789ab', at: T0 - 500 * DAY, kind: 'currency', currency: 'EUR' }], grown: null, ids: [], salt: '0123456789abcdef', seen: [] });
    put(dir, 'tg/in/up/' + up + '.json', { v: 1, id: up, at: T0 - 20 * DAY, note: null, pages: [], say: { text: 'made-up words', at: T0 - 20 * DAY, tz: 'UTC', me: null, recent: [] } });
    put(dir, 'tg/in/up/' + up2 + '-1.jpg', JPG('waits'));
    put(dir, 'tg/in/up/' + up2 + '.json', { v: 1, id: up2, at: T0 - 20 * DAY, note: null, pages: [{ ext: 'jpg', size: 20 }] });
    put(dir, 'unread/papers/me.json', '{"v":1,');
    const was = holdings(dir), logs = () => fs.readdirSync(path.join(dir, 'cars', C, 'logs')).sort(), log0 = logs(), missing = {};
    const look = async (name, srv) => {
        for (const p of ['trips', 'car?car=' + C, 'health?car=' + C, 'papers', 'records', 'cams', 'keep', 'racebox', 'dash']) { const r = await RC.get(srv, '/ui/api/' + p); if (r.status !== 200) ok(false, '24 ' + name + ': ' + p, r.status); }
        const l = lack(was, holdings(dir)), g = log0.filter((x) => logs().indexOf(x) < 0);
        if (l.length || g.length) missing[name] = l.concat(g);
    };
    for (const [name, years] of [['ten years on', 10], ['back again', 0], ['ten years behind', -10], ['and right', 0]]) {
        NOW = T0 + years * 3652 * DAY;
        S = await start(dir);
        await sweeps(S, 2);
        // what a car brings under that clock
        await readFaults(S, C, k.car[0], F0.slice(1));
        await RC.send(S, { method: 'POST', path: '/api/v1/cams/marks', body: JSON.stringify({ marks: [{ id: 'mark-new' + (years + 10) + name.length, t: Math.max(NOW - MIN, Date.UTC(2020, 1, 1)), lat: 1.5, lon: 2.5, kmh: 40, kind: 'camera' }] }), headers: bearer(k.car[0], { 'content-type': 'application/json' }) });
        const gz = zlib.gzipSync('log ' + name);
        await RC.send(S, { method: 'POST', path: '/api/v1/logs', body: gz, headers: bearer(k.car[0], { 'content-type': 'application/gzip', 'x-car-id': C, 'x-sha256': sha(gz), 'x-log-name': 'app.log' }) });
        NOW += 2 * DAY;
        await sweeps(S, 2);
        await look(name, S);
        await S.close();
        S = await start(dir);
        await look(name + ', a restart', S);
        await S.close();
    }
    is(missing, {}, '24 one of everything (' + was.size + ' things of his and the logs), the clock ten years on, back, ten years behind and right again, a restart each: not one is gone');
    NOW = T0;
}

/** The lists that are full: the oldest rows go into the files of their years, and those are known everywhere. */
async function checkFull() {
    const dir = tmpDir(), C = CARS[0], H = lib('car_health'), Price = lib('fuel_price'), M = lib('keep_map');
    NOW = T0;
    let S = await start(dir);
    const key = await RC.pairCar(S, C);
    await drive(S, C, key, '20261214-1000-full01', T0 - 2 * DAY, [1000, 1040], 40);
    await sweeps(S, 3);
    await S.close();
    const hf = path.join('reports', C, 'health.json'), h = readJ(path.join(dir, hf)), one = h.trips[0];
    const old = Array.from({ length: H.TH.keep - 1 }, (_, i) => Object.assign({}, one, { trip: 'old-' + String(i).padStart(5, '0'), sort: T0 - (2000 - i) * DAY, start: T0 - (2000 - i) * DAY, end: T0 - (2000 - i) * DAY + HOUR }));
    put(dir, hf, { v: 1, trips: old.concat(h.trips) });
    const p = (i) => ({ id: 'price-' + i, odo: 1000 + i, lo: 990 + i, t: T0 - (3000 - i) * DAY, litres: 21, more: false, value: 1.5, per: 'l', cur: 'EUR', at: T0 - (3000 - i) * DAY, n: i + 1 });
    const rows = () => Array.from(holdings(dir)).filter((x) => /^row /.test(x)).length, prices = () => Array.from(holdings(dir)).filter((x) => /^price /.test(x)).length;
    S = await start(dir);
    await drive(S, C, key, '20261215-1000-full02', T0 - DAY, [1050, 1090], 34);
    await sweeps(S, 3);
    await S.close();
    is([rows(), readJ(path.join(dir, hf)).trips.length <= H.TH.keep, readJ(path.join(dir, hf)).trips.slice(-1)[0].trip], [H.TH.keep + 1, true, '20261215-1000-full02'], '24 the 1001st trip of the history: the oldest rows move, none is dropped');
    const rs = new (lib('report_store').RepStore)(dir, () => NOW, null);
    await rs.ensure();
    await rs.savePrices(C, Array.from({ length: Price.KEEP + 3 }, (_, i) => p(i)));
    is([prices(), readJ(path.join(dir, 'reports', C, 'prices.json')).prices.length], [Price.KEEP + 3, Price.KEEP], '24 the 501st price of a car: the same');
    const cf = 'faults/' + C + '.json';
    S = await start(dir);
    is(await readFaults(S, C, key, [[18, '1B0A20', 9], [18, '1B0A21', 9]]), 200, '24 (the car reads its faults)');
    NOW += HOUR;
    await readFaults(S, C, key, [[18, '1B0A21', 9]]);
    NOW += 40 * DAY;
    await readFaults(S, C, key, [[18, '1B0A21', 9]]);
    is([Object.keys(readJ(path.join(dir, cf)).seen), Array.from(holdings(dir)).filter((x) => /^fault /.test(x)).length], [['18:1B0A21'], 2], '24 a fault that is gone for more than a month: out of the list, into the file of its year');
    // the page, the archive, the judge
    const st = (await RC.get(S, '/ui/api/keep')).json, car = (await RC.get(S, '/ui/api/car?car=' + C)).json, olds = Array.from(files(dir).keys()).filter((f) => /\.\d{4}(-\d+)?\.json$/.test(f)).sort();
    ok(olds.length === 3 && olds.every((f) => M.taken(f)) && Array.isArray(st.older) && st.older.some((x) => /^история поездок для шин и топлива .*, \d{4} год$/.test(x)) && st.older.some((x) => /^цены топлива/.test(x)) && st.older.some((x) => /^ошибки машины/.test(x)), '24 the files of the years are his by the map, and «Данные» names them in words', [olds, st.older]);
    ok((car.older || []).length === 2 && car.older.every((x) => /в архиве по годам/.test(x)) && /в архиве по годам/.test((await RC.get(S, '/car?old=1&car=' + C)).text), '24 «Состояние» says on both looks that older ones are in the archive', car.older);
    const tar = await download(S), was = files(dir), N = await start(tmpDir()), got = await bring(N, tar.buf);
    is([tar.status, got.status, got.json && got.json.unread, olds.filter((f) => files(N.dir).get(f) !== was.get(f))], [200, 200, 0, []], '24 they are in the archive, and a new server takes each byte for byte');
    // an old trip counted again takes its place there, it does not come twice; a trip and a car that he deletes take their rows along
    await N.close();
    const rs2 = new (lib('report_store').RepStore)(N.dir, () => NOW, null), n0 = (await rs2.health(C)).rows.length;
    await rs2.ensure();
    const row = Object.assign({}, one, { trip: 'old-00001', sort: T0 - 1999 * DAY, start: T0 - 1999 * DAY, n: 7 });
    await rs2.growHealth(C, H.put((await rs2.health(C)).rows, row), 'old-00001');
    const all = [].concat(...fs.readdirSync(path.join(N.dir, 'reports', C)).filter((f) => /^health\.\d/.test(f)).map((f) => readJ(path.join(N.dir, 'reports', C, f)).rows));
    is([all.filter((x) => x.trip === 'old-00001').map((x) => x.n), (await rs2.health(C)).rows.length], [[7], n0], '24 ... an old trip counted again takes the place of its row in the archive');
    await remove(S, { what: 'car', car: C });
    is(Array.from(files(dir).keys()).filter((f) => f.indexOf(C) >= 0 || /\.\d{4}\.json$/.test(f)), [], '24 a car goes: its years too');
    await S.close();
    NOW = T0;
}

/** The copies of broken files: named with their day for as long as they lie there, each with a button of its own, and with nothing else. */
async function checkCopies() {
    const dir = tmpDir(), C = CARS[0];
    NOW = T0;
    let S = await start(dir);
    await fill(S);
    const every = BADS.map((x) => x[0]).filter((f) => !/^tg\/out\/(chat|state|sent)/.test(f)).concat('keys.json.broken-1700000000000', 'dash/' + C + '/u_abc123.json.broken2');
    every.forEach((f) => put(dir, f, '{"v":1,"papers":[{"id":"' + N1 + '-1","n":' + N1 + ',"x":[{"a":1'));
    S = await start(dir);
    const st = (await RC.get(S, '/ui/api/keep')).json;
    is((st.copies || []).map((x) => x.path).sort(), every.slice().sort(), '24 «Данные» lists each copy that the server put aside');
    ok((st.copies || []).every((x) => /^\d\d\.\d\d\.\d{4}, \d\d:\d\d$/.test(x.day) && !/[\/_]|\.json|\.bad/.test(x.name)), '24 ... in words and with its day', (st.copies || []).slice(0, 3));
    is([(await copyGo(S, { path: 'papers/index.json' })).status, (await copyGo(S, { path: '../x.json.bad' })).status, (await copyGo(S, { path: 'tg/out/chat.json.bad' })).status, (await copyGo(S, { path: 'papers/me.json.bad' }, { 'x-csrf-token': 'x' })).status, (await copyGo(S, {})).status], [400, 400, 400, 403, 400], '24 the button deletes nothing but such a copy, and only from the page');
    const there = () => every.filter((f) => fs.existsSync(path.join(dir, f)));
    is([(await copyGo(S, { path: every[0] })).status, there().length, (await copyGo(S, { path: every[0] })).status], [200, every.length - 1, 404], '24 one press, one copy');
    // a paper that he deletes cannot be told from the others in a list that breaks off: the list stays
    await RC.formPost(S, '/papers/delete', { id: N1 + '-1' });
    await remove(S, { what: 'trip', car: C, trip: '20261212-1000-keep00' });
    is(there().length, every.length - 1, '24 a paper and a trip go: every copy stays, for each holds others too');
    await remove(S, { what: 'car', car: CARS[1] });
    is(there().filter((f) => !/car-keep02/.test(f)).length, every.slice(1).filter((f) => !/car-keep02/.test(f)).length, '24 the other car goes: the copies of the common lists stay');
    NOW += 3000 * DAY;
    await sweeps(S, 3);
    await S.close();
    S = await start(dir);
    is(there().filter((f) => !/car-keep02/.test(f)).length, every.slice(1).filter((f) => !/car-keep02/.test(f)).length, '24 eight years later: each is there');
    const warned = async () => /повреждён/.test((await RC.get(S, '/ui/api/papers')).json.message || ''), w1 = await warned();
    is([w1, (await copyGo(S, { path: 'papers/index.json.bad12' })).status, await warned()], [true, 200, false], '24 ... and «Документы» warns for as long as a copy of its list lies there, after a restart too');
    await S.close();
    NOW = T0;
}

/** A server of its own process, its heap the image's (server/Dockerfile): its port, then its highest resident memory when it is asked to stop. */
const HEAP = Number((/CMD \["node", "--max-old-space-size=(\d+)"/.exec(fs.readFileSync(path.join(ROOT, 'server', 'Dockerfile'), 'utf8')) || [0, 0])[1]);
async function child(dir, arg) {
    const p = spawn(process.execPath, ['--max-old-space-size=' + HEAP, __filename, arg || '--serve', dir], { stdio: ['pipe', 'pipe', 'inherit'] });
    let text = '', port = null;
    const lines = [];
    await new Promise((resolve, reject) => { p.stdout.on('data', (x) => { text += x; const l = text.split('\n'); text = l.pop(); lines.push(...l); if (port === null && lines[0]) { port = Number(lines[0]); resolve(); } }); p.on('exit', (c) => reject(new Error('exit ' + c))); });
    return { port, pid: p.pid, dead: () => p.exitCode !== null || p.signalCode !== null, stop: () => new Promise((resolve) => { p.on('exit', () => resolve(Number(lines[lines.length - 1]))); p.stdin.write('stop\n'); }) };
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
    console.log('archive ' + Math.round(size / 1048576) + ' MB, ' + x.size + ' files; out: ' + rssOut + ' MB resident at the most, ' + (t1 - t0) / 1000 + ' s; in: ' + rssIn + ' MB, ' + (t3 - t2) / 1000 + ' s; heap limit ' + HEAP + ' MB, node ' + process.version);
    ok(ans[0] === 200, 'big: it came in', ans);
    ok(x.size === y.size && Array.from(x).every(([f, h]) => y.get(f) === h), 'big: every file with the same sha256', [x.size, y.size]);
    ok(rssOut < 256 && rssIn < 256, 'big: both under the container\'s 256 MB', [rssOut, rssIn]);
}

async function main() {
    if (process.argv.indexOf('--kill') > 0) return kill(process.argv[process.argv.indexOf('--kill') + 1], Number(process.argv[process.argv.indexOf('--kill') + 2]));
    for (const x of ['--serve', '--die']) if (process.argv.indexOf(x) > 0) return serve(process.argv[process.argv.indexOf(x) + 1], x === '--die');
    const t0 = Date.now(), b = process.argv.indexOf('--big');
    process.exitCode = 1;           // (a check that waits for nothing ends Node without a word: that is not a pass)
    const parts = b > 0 ? [() => big(Number(process.argv[b + 1]) || 1000)] : [checkOut, checkIn, checkWhole, checkHarm, checkWho, checkAway, checkStuck, checkCut, checkDeath, checkPing, checkBridge, checkNames, checkTake, checkReadme, swift, checkFit, checkNumbers, checkHeavy, checkSingly, checkWriters, checkDisk, checkClock, checkColumns, checkBounds, checkRecount, checkSaid, checkShapes, checkNew, checkYears, checkFull, checkCopies];
    const only = process.argv.indexOf('--only') > 0 ? process.argv[process.argv.indexOf('--only') + 1].split(',') : null;          // (names of these functions; most need checkOut before them)
    for (const f of only ? parts.filter((x) => only.indexOf(x.name) >= 0 || x === swift) : parts) {
        try { await f(); } catch (e) { ok(false, (f.name || 'big') + ' could not go on', e && e.stack || e); }
    }
    TMP.forEach((d) => fs.rmSync(d, { recursive: true, force: true }));
    console.log((failed ? 'FAIL' : 'ok') + ' keep_check: ' + passed + ' passed, ' + failed + ' failed (' + ((Date.now() - t0) / 1000).toFixed(1) + ' s)');
    process.exit(failed ? 1 : 0);
}
main();
