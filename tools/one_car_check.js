'use strict';
/**
 * one_car_check.js - checks that one car (or one stranger while pairing is open) cannot stop the server for the others (Receiver 0.50.0): the real
 * receiver on 127.0.0.1 over temp folders. Offline; every car, trip and address here is made up.
 *
 *   node tools/one_car_check.js [--verbose]      about 70 s
 *
 * One line per failed check (every one with --verbose), exit 1 on any failure.
 *   1. One segment unpacked at a time (lib/turn.js): two bodies of 16 MiB unpacked at once do not end a receiver with the image's heap; who
 *      waits, who is told to come back, and that a car's retry then stores the same file. A minute of very many cells is refused before it is parsed
 *      (lib/trips.js parseWhole), and those that an older receiver took do not end the server either: they stay, and a download gives them whole.
 *   2. The space: a segment's summary has a size, one car cannot use up the others' part, one alone has all of it.
 *   3. RECV_ON_FULL=prune, which deleted trips by itself until 0.49: no trip goes, whatever fills the space.
 *   4. A clock that ran years ahead is no clock: such a trip is not the newest, its report does not hold the car's state.
 *   5. The places of the pairing list are shared by networks.
 */
const childProcess = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const v8 = require('v8');
const vm = require('vm');
const zlib = require('zlib');
const ROOT = path.resolve(__dirname, '..');
const at = (...p) => path.join(ROOT, ...p);
const RC = require(at('tools', 'receiver_check.js'));
const R = require(at('server', 'receiver.js'));
const T = require(at('server', 'lib', 'trips.js'));
const F = require(at('shared', 'rec_format.js'));
const Svg = require(at('server', 'lib', 'svg.js'));
const Keys = require(at('server', 'lib', 'keys.js'));
const Up = require(at('shared', 'rec_upload.js'));
const VERBOSE = process.argv.indexOf('--verbose') >= 0;

let failed = 0, passed = 0;
function ok(cond, name, detail) {
    if (cond) { passed++; if (VERBOSE) console.log('ok   ' + name); } else { failed++; console.log('FAIL ' + name + (detail !== undefined ? ' -- ' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 700) : '')); }
}
const is = (got, want, name) => ok(JSON.stringify(got) === JSON.stringify(want), name, 'got ' + JSON.stringify(got) + ' want ' + JSON.stringify(want));

const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR, MiB = 1048576, T0 = Date.UTC(2026, 11, 16, 10, 0), TMP = [], LOGS = [];
let NOW = T0, hook = null;
const tmpDir = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'one-car-')); TMP.push(d); return d; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readJ = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return null; } };
const A = 'car-one001', B = 'car-two002', KEY = { [A]: 'a'.repeat(40), [B]: 'b'.repeat(40) };
const TOKENS = { RECV_TOKENS: A + ':' + KEY[A] + ',' + B + ':' + KEY[B] };

async function start(dir, over, env) {
    const srv = await R.start({
        env: RC.envFor(dir, Object.assign({ RECV_MIN_FREE: '0', RECV_TILES: 'off' }, TOKENS, env)), sink: (l) => LOGS.push(l),
        over: Object.assign({ now: () => NOW, scrypt: RC.SCRYPT_FAST, reportFirstMs: 100 * HOUR, reportHook: (h) => { hook = h; } }, over)
    });
    srv.sweep = async (n) => { const h = hook; for (let i = 0; i < (n || 2); i++) await h.sweep(); };
    return srv;
}
/** A segment of plain rows: o { cols, rows: [[mono, cells ...]], off, clock, final, boot }. */
function seg(car, trip, seq, o) {
    const cols = o.cols || ['speed_kmh'], rows = o.rows || Array.from({ length: 20 }, (_, i) => [1000 + seq * 60000 + i * 100, '50.0']);
    const meta = { v: 1, car, trip, seq, n: seq + 1, final: o.final !== false, why: 'end', app: '0.45.0', node: 'v8.16.2', boot: o.boot || trip.replace(/[^0-9a-f]/g, ''), clock: o.clock || 'ok', off_ms: o.off === undefined ? NOW - HOUR : o.off, tz_min: 60, runs: [] };
    const gz = zlib.gzipSync('#catrec ' + JSON.stringify(meta) + '\nutc_ms,mono_ms,fresh,' + cols.join(',') + '\n' + rows.map((r) => ',' + r[0] + ',' + (o.fresh === undefined ? 1 : o.fresh) + ',' + r.slice(1).join(',')).join('\n') + '\n', { level: 9 });
    return { gz, sha: RC.shaHex(gz), meta };
}
const send = (srv, car, trip, seq, o) => RC.upload(srv, KEY[car], seg(car, trip, seq, o || {}));
const tripsOf = (dir, car) => { try { return fs.readdirSync(path.join(dir, 'cars', car, 'trips')).sort(); } catch (e) { return []; } };
/** What the car's uploader does with an answer. */
const carDoes = (r) => Up.classify(r.status, r.json, null);

/* ---------------- 1. one at a time ---------------- */

/** A receiver in a process of its own with the image's heap (server/Dockerfile): whatever is let in has to fit into that one. heap: another one. -> { port, end(), stop() } */
const HEAP = (/"--max-old-space-size=\d+", "--max-semi-space-size=\d+"/.exec(fs.readFileSync(at('server', 'Dockerfile'), 'utf8')) || [''])[0].split(/[", ]+/).filter(Boolean);
async function own(dir, over, heap) {
    const code = 'require(' + JSON.stringify(at('server', 'receiver.js')) + ').start({env:process.env,over:' + JSON.stringify(over) + '}).then(s=>console.log("PORT "+s.port))';
    const child = childProcess.spawn(process.execPath, (heap || HEAP).concat('-e', code), { env: Object.assign({ PATH: process.env.PATH }, RC.envFor(dir, Object.assign({ RECV_MIN_FREE: '0', RECV_TILES: 'off' }, TOKENS))), stdio: ['ignore', 'pipe', 'ignore'] });
    let out = '', gone = null;
    child.stdout.on('data', (d) => { out += d; });
    child.on('exit', (c, s) => { gone = s || String(c); });
    for (let i = 0; i < 1200 && !/PORT \d+/.test(out) && !gone; i++) await sleep(100);
    return { port: Number((/PORT (\d+)/.exec(out) || [])[1]) || 1, end: () => gone, stop: () => child.kill('SIGKILL') };
}
const answer = (p) => p.then((r) => r, (e) => ({ status: e.code || 'error', json: null, text: '' }));

async function checkTurn() {
    const cols = Array.from({ length: 125 }, (_, i) => 'c' + i.toString(36)), line = (i) => [i * 100].concat(cols.map((_, k) => (i * 7 + k) % 90 + 100));
    const big = (car, trip, n) => seg(car, trip, 0, { cols, rows: Array.from({ length: n }, (_, i) => line(i)) });
    // 24 columns of numbers longer than any real one: as much text as a body may unpack to, nearly as many cells as a minute may have, and a summary that is made twice, each
    // time out of the rows. They have to fit in two thirds of the image's heap: the rest is for the lists
    const long = cols.slice(0, 24), full = (trip) => seg(A, trip, 0, { cols: long, rows: Array.from({ length: 36000 }, (_, i) => [i * 100].concat(long.map((_, k) => '12345678901234' + ((i * 7 + k) % 90 + 100)))) });
    const part = HEAP.map((x) => x.replace(/(old-space-size=)(\d+)/, (_, n, mb) => n + Math.min(80, mb))), srv = await own(tmpDir(), { reportFirstMs: 1e9 }, part);
    const two = await Promise.all(['big-aaaa1', 'big-aaaa2'].map((t) => answer(RC.upload(srv, KEY[A], full(t))).then((r) => r.status)));
    ok(HEAP.length === 2 && two.join() === '201,201' && srv.end() === null, '1 two bodies of 16 MiB unpacked at once (' + part.join(' ') + '): both stored, the receiver lives', two.join() + ' gone ' + srv.end());
    srv.stop();

    // who waits and who comes again: the store is held, so the first upload stays in its turn
    const dirQ = tmpDir(), s = await start(dirQ), real = s.store.putSegment;
    let open = null;
    const gate = new Promise((r) => { open = r; });
    s.store.putSegment = async function (x) { await gate; return real.call(this, x); };
    const files = [0, 1, 2].map((i) => seg(A, 'trip-turn1', i, {})), first = [0, 1].map((i) => RC.upload(s, KEY[A], files[i]));
    await sleep(300);
    const third = await Promise.race([RC.upload(s, KEY[A], files[2]), sleep(5000).then(() => ({ status: 'waits' }))]);
    is([third.status, third.json, third.headers && third.headers['retry-after']], [503, { ok: false, error: 'busy', retry: 'backoff' }, '5'], '1 one under way, one waits: a third of the same car is told to come back');
    is(third.json ? carDoes(third) : null, 'backoff', '1 ... which the car\'s uploader takes for «later»: it keeps the file');
    const other = send(s, B, 'trip-turn2', 0);
    await sleep(300);
    open();
    const rs = (await Promise.all(first.concat(other))).map((r) => r.status);
    s.store.putSegment = real;
    is(rs, [201, 201, 201], '1 the ones that waited are stored, the other car\'s too: one car does not take its place');
    is((await RC.upload(s, KEY[A], files[2])).status, 201, '1 ... and the third at its next try');
    is(tripsOf(dirQ, A).concat(tripsOf(dirQ, B)), ['trip-turn1', 'trip-turn2'], '1 ... nothing is lost');

    // a stored segment that is read again takes the same turn
    let inside = 0, most = 0;
    const turns = (() => { try { return require(at('server', 'lib', 'turn.js')).unpacking; } catch (e) { return null; } })();
    if (turns) {
        const t = await s.store.getTrip(A, 'trip-turn1'), run = turns.run;
        turns.run = function (fn) { return run.call(this, async () => { inside++; most = Math.max(most, inside); try { return await fn(); } finally { inside--; } }); };
        const read = [];
        await Promise.all([T.eachSegment(t, (q) => s.store.readSegGz(A, 'trip-turn1', q), 16 * MiB, (p, e) => { read.push(e.seq); }, true), T.eachSegment(t, (q) => s.store.readSegGz(A, 'trip-turn1', q), 16 * MiB, async (p, e) => { read.push(e.seq); }), send(s, B, 'trip-turn2', 1)]);
        turns.run = run;
        is([most, read.sort()], [1, [0, 0, 1, 1, 2, 2]], '1 a report and a download beside an upload: one segment unpacked at any moment');
    } else ok(false, '1 a report and a download beside an upload: one segment unpacked at any moment', 'no lib/turn.js');
    await checkRoom(s);
    await s.close();
    await checkCells();
    await checkSlowReader(big);
}

/** One minute of very many cells: a small file, all within the format's own bounds, whose rows alone would fill the server's heap. */
async function checkCells() {
    const names = (n) => ['speed_kmh'].concat(Array.from({ length: n - 4 }, (_, i) => 'c' + i.toString(36)));
    const minute = (trip, q, rows, width, o) => seg(A, trip, q, Object.assign({ cols: names(width), final: false, rows: Array.from({ length: rows }, (_, i) => [q * 60000 + Math.floor(i * 59900 / rows)].concat(names(width).map((_, k) => (k ? '123' : '0.0')))) }, o));
    // the bound itself: rows x columns; what the format refuses already is said as before, and a car's fullest minute is far below
    const says = (rows, width) => { const p = (T.parseWhole || F.parseSegment)(zlib.gunzipSync(minute('trip-cells0', 0, rows, width).gz), { maxBytes: 16 * MiB }); return p.ok ? p.rows.length * p.cols.length : p.error; };
    is([says(600, 128), says(10000, 100), says(10001, 100), says(36000, 27), says(36000, 28), says(36001, 28), says(9000, 129)], [76800, 1000000, 'too_big', 972000, 'too_big', 'too_many_rows', 'too_many_cols'],
        '1 a minute may have a million cells; more rows or columns than the format has are refused by their own name');
    // three sent by a car, one after the other, as it sends them
    const dir = tmpDir(), srv = await own(dir, { reportFirstMs: 1e9 }), got = [];
    for (let q = 0; q < 3; q++) { const r = await answer(RC.upload(srv, KEY[A], minute('trip-cells1', q, 36000, 110))); got.push([r.status, r.json, r.json ? carDoes(r) : null]); }
    const no = [422, { ok: false, error: 'bad_csv', retry: 'never', detail: 'too_big' }, 'never'];
    is([got, srv.end()], [[no, no, no], null], '1 three minutes of 4 million cells by a car\'s key, under the image\'s heap: refused for good, the receiver lives');
    is([(await answer(RC.upload(srv, KEY[A], seg(A, 'trip-cells2', 0, {})))).status, tripsOf(dir, A)], [201, ['trip-cells2']], '1 ... and its next trip is taken');
    srv.stop();

    // the same file as two gzip files one after the other: its last word is the length of the last one only, so it would have been parsed beside a page
    const two = seg(A, 'trip-cells5', 0, {}), text = zlib.gunzipSync(two.gz), k = text.lastIndexOf(10, text.length - 2) + 1, gz = Buffer.concat([zlib.gzipSync(text.subarray(0, k)), zlib.gzipSync(text.subarray(k))]);
    const sT = await start(tmpDir()), no2 = await RC.upload(sT, KEY[A], { gz, sha: RC.shaHex(gz), meta: two.meta }), seen = [];
    await T.eachSegment({ segs: [{ seq: 0 }, { seq: 1 }] }, async (q) => (q ? two.gz : gz), 16 * MiB, (p) => { seen.push(p.rows.length); });
    is([zlib.gunzipSync(gz).equals(text), no2.status, no2.json.error, carDoes(no2), seen.length], [true, 422, 'not_gzip', 'never', 1], '1 a file whose last word is not its length is refused, and a stored one is left out of the report');
    await sT.close();

    // such minutes on the disk, as the receivers before took them: with their summaries, and without (they are made again at a start)
    const old = tmpDir(), plain = (trip) => seg(A, trip, 2, { off: T0 - HOUR }), bytes = new Map(), segDir = (trip) => path.join(old, 'cars', A, 'trips', trip, 'seg');
    for (const trip of ['trip-cells3', 'trip-cells4']) {
        fs.mkdirSync(segDir(trip), { recursive: true });
        for (const g of [0, 1].map((q) => minute(trip, q, 36000, 110, { off: T0 - HOUR })).concat(plain(trip))) {
            const base = path.join(segDir(trip), '00000' + g.meta.seq), p = F.parseSegment(zlib.gunzipSync(g.gz), { maxBytes: 16 * MiB });
            fs.writeFileSync(base + '.csv.gz', g.gz);
            bytes.set(base + '.csv.gz', g.sha);
            if (trip === 'trip-cells3') fs.writeFileSync(base + '.json', JSON.stringify(T.segSummary(p, { seq: g.meta.seq, variant: null, sha: g.sha, bytes: g.gz.length, received: T0 })));
        }
    }
    const s2 = await own(old, { reportFirstMs: 100, reportSweepMs: 200 }), report = path.join(old, 'reports', A, 'trip-cells3.json');
    for (let i = 0; i < 600 && !s2.end() && !fs.existsSync(report); i++) await sleep(100);
    await sleep(1000);
    is([s2.port > 1, s2.end(), fs.existsSync(report), tripsOf(old, A)], [true, null, true, ['trip-cells3', 'trip-cells4']], '1 such minutes that lie there, with summaries and without: the receiver starts, makes the report, and lives');
    const pages = [], sizes = [];
    for (const p of ['/ui/api/trips', '/ui/api/keep', '/ui/api/trip?car=' + A + '&trip=trip-cells3', '/ui/api/trip?car=' + A + '&trip=trip-cells4', '/t/' + A + '/trip-cells3?old=1']) pages.push((await answer(RC.get(s2, p))).status);
    for (const t of ['trip-cells3', 'trip-cells4']) { const r = await answer(RC.get(s2, '/t/' + A + '/' + t + '.csv')); pages.push(r.status); sizes.push(r.text.split('\n').length - 2); }
    is([pages, sizes[0], s2.end()], [[200, 200, 200, 200, 200, 200, 200], 72020, null], '1 ... every page comes, and the table has all rows of those minutes');
    is(Array.from(bytes).filter(([f, sha]) => { try { return RC.shaHex(fs.readFileSync(f)) !== sha; } catch (e) { return true; } }).length, 0, '1 ... and each minute lies there as it was');
    s2.stop();
}

/** One bound for all that takes much memory: a minute that somebody unpacks, a minute of a download, the heavy answers, «Данные» among them. */
async function checkRoom(s) {
    const Turn = require(at('server', 'lib', 'turn.js')), Seg = require(at('server', 'lib', 'seg_read.js')), hold = () => { let go = null; const p = new Promise((r) => { go = r; }); return { p, go }; };
    const now = async (p) => { let done = false; p.then(() => { done = true; }); await sleep(700); return done ? 'goes on' : 'waits'; };
    const page = (p) => RC.get(s, p).then((r) => r.status), TRIP = '/ui/api/trip?car=' + A + '&trip=trip-turn1', KEEP = '/ui/api/keep';
    // a minute is unpacked and a page is being made: everybody else waits, «Данные» and a download too
    const unpack = hold(), made = hold(), real = s.store.getTrip;
    const busy = Turn.unpacking.run(() => unpack.p);
    let held = 0;
    s.store.getTrip = async function (c, t) { if (!held++) await made.p; return real.call(this, c, t); };
    const one = page(TRIP);
    for (let i = 0; i < 100 && !held; i++) await sleep(20);
    const keep = page(KEEP), load = Turn.downloads.take();
    is([await now(keep), await now(load)], ['waits', 'waits'], '1 while a minute is unpacked and one page made, «Данные» waits, and a download\'s minute');
    unpack.go();
    await busy;
    is([await now(load), await now(keep)], ['goes on', 'waits'], '1 ... then the download\'s minute goes first, and the page after it');
    Turn.downloads.give();
    is([await now(keep), await now(one)], ['goes on', 'waits'], '1 ... without a minute two answers are made at once');
    made.go();
    is([await keep, await one], [200, 200], '1 ... and each is given');
    s.store.getTrip = real;
    // «Данные» counts every file of the server, seconds on a big one: the other pages do not wait for that
    const Files = require(at('server', 'lib', 'keep_map.js')), own = Files.own, files = hold();
    Files.own = async (...a) => { await files.p; return own(...a); };
    const two = [page(KEEP), page(KEEP)];
    await sleep(2000);
    const other = page('/ui/api/trips');
    is(await now(other), 'goes on', '1 «Данные», asked twice, counts the files: another page is made meanwhile');
    files.go();
    is([await two[0], await two[1], await other], [200, 200, 200], '1 ... and «Данные» comes when they are counted');
    Files.own = own;
    // a minute far longer than a car's: nothing beside it, and nobody who came later before it
    const res = new (require('events').EventEmitter)(), last = hold(), order = [];
    await Turn.memory.take(res);
    const alone = Turn.unpacking.run(async () => { order.push(Turn.memory.free); await last.p; }, Turn.big(zlib.gzipSync(Buffer.alloc(5 * MiB)))), after = page(KEEP).then(() => order.push('page'));
    await sleep(100);
    res.emit('finish');
    await sleep(700);
    last.go();
    await Promise.all([alone, after]);
    is([order, Turn.big(zlib.gzipSync(Buffer.alloc(3 * MiB))), Turn.big(Buffer.alloc(5))], [[0, 'page'], false, false], '1 a minute of more than 4 MiB has the room for itself');
    // a RaceBox session over a trip: its work has a place from its start to its end, and the trip's minutes are read beside it
    const cols = ['speed_kmh', 'rpm'].concat(Array.from({ length: 59 }, (_, i) => 'c' + i.toString(36))), t0 = NOW - HOUR + 1000;
    for (let i = 0; i < 6; i++) await send(s, B, 'mix-aaaa1', i, { cols, final: i === 5, rows: Array.from({ length: 2500 }, (_, j) => [1000 + i * 60000 + j * 20].concat(cols.map((_, k) => (k ? (j * 7 + k) % 90 + 100 : '0.0')))) });
    NOW += HOUR;
    const Rb = require(at('server', 'lib', 'racebox.js')), edge = '----rb', session = 'Record,Time,Latitude,Longitude,Altitude,Speed,GForceX,GForceY,GForceZ\n' + Array.from({ length: 7500 }, (_, i) => (i + 1) + ',' + new Date(t0 + i * 40).toISOString() + ',1.5000000,2.0000000,12.0,0.00,0.010,0.020,1.000').join('\n') + '\n';
    const form = (h, v) => '--' + edge + '\r\nContent-Disposition: form-data; ' + h + '\r\n\r\n' + v + '\r\n', owner = await RC.sessionOf(s), his = { cookie: owner.cookie, 'x-csrf-token': owner.csrf, 'sec-fetch-site': 'same-origin' };
    const sent = await RC.request(s, { method: 'POST', path: '/racebox/upload', body: form('name="car"', B) + form('name="file"; filename="a.csv"', session) + '--' + edge + '--\r\n', headers: Object.assign({ 'content-type': 'multipart/form-data; boundary=' + edge }, his) });
    const RB = String(sent.headers.location).split('?')[0], parse = Rb.parse, reads = hold(), whole = hold();
    let reading = 0;
    Rb.parse = async (...a) => { reading++; await reads.p; return parse(...a); };
    s.store.getTrip = async function (c, t) { await whole.p; return real.call(this, c, t); };
    const merged = RC.get(s, RB + '.csv');
    for (let i = 0; i < 100 && !reading; i++) await sleep(20);
    const first = page(TRIP);
    await sleep(300);
    const second = page(KEEP);
    is([reading, await now(second), await now(first)], [1, 'waits', 'waits'], '1 while a RaceBox file is made and one page, the next page waits');
    // ... a minute that wants the whole room stands back until the RaceBox file is done, and keeps nobody else: for the file needs minutes itself
    const fat = hold();
    let fatIn = null;
    const fatDone = Turn.unpacking.run(async () => { fatIn = Turn.memory.free; await fat.p; }, true);
    whole.go();
    is([await first, await second, fatIn], [200, 200, null], '1 ... then it comes, and a minute that wants the whole room waits for the RaceBox file');
    s.store.getTrip = real;
    const plain = Turn.downloads.take(), third = (async () => { await sleep(300); return page(KEEP); })();
    is([await now(plain), await now(third)], ['goes on', 'waits'], '1 ... a plain minute goes on beside it, and the page after that one');
    Turn.downloads.give();
    is([await now(third), reading], ['goes on', 1], '1 ... the page comes');
    reads.go();
    const file1 = await Promise.race([merged, sleep(60000)]), line1 = file1 ? file1.text.split('\n') : [];
    is([file1 && file1.status, line1.length, /,0\.0,1\d\d$/.test(line1[5000])], [200, 7502, true], '1 ... the RaceBox file comes whole, with the car\'s numbers out of its minutes');
    Rb.parse = parse;
    const later = page(KEEP);
    is([await now(later), fatIn], ['waits', 0], '1 ... and now that minute has the room for itself');
    fat.go();
    await fatDone;
    is([await later, Turn.memory.free, Turn.memory.held], [200, 2, false], '1 ... and every place is given back');
    // all of it at once: downloads, RaceBox files, an export, pages with «Данные», the recount, uploads
    const Fm = require(at('server', 'lib', 'format.js')), was = { parse: Fm.parseSegment, whole: Seg.whole, pieces: Seg.pieces }, room = Turn.memory || { busy: false, free: 2 };
    let minutes = 0, most = 0, loose = 0, n = 0, files1 = 0, alone1 = 0;
    Rb.parse = async (...a) => { files1++; if (!room.held) alone1++; return parse(...a); };
    const seen = (fn) => async function (...a) { minutes++; most = Math.max(most, minutes); if (!room.busy) loose++; try { return await fn.apply(this, a); } finally { minutes--; } };
    Fm.parseSegment = function (...a) { if (!room.busy) loose++; n++; return was.parse.apply(this, a); };
    Seg.whole = seen(was.whole);
    Seg.pieces = seen(was.pieces);
    const pages = [KEEP, '/ui/api/trips', '/ui/api/papers', '/ui/api/car?car=' + B, '/ui/api/trip?car=' + B + '&trip=mix-aaaa1', '/ui/api/records'], ends = [];
    const out1 = async () => { const r = await RC.request(s, { method: 'POST', path: '/ui/api/keep/export', body: JSON.stringify({ pass: RC.PASS, keys: false }), headers: Object.assign({ 'content-type': 'application/json' }, his) }); return r.status === 200 ? page(r.json.path) : r.status; };
    const lanes = Array.from({ length: 20 }, async (_, i) => { for (let k = 0; k < 4; k++) ends.push(await (i === 19 ? out1() : page(i < 5 ? '/t/' + B + '/mix-aaaa1.csv' + (i % 2 ? '?excel=1' : '') : i < 10 ? RB + ['.csv', '.vbo', '.csv?f=openlap'][i % 3] : pages[(i + k) % pages.length]))); });
    const all = Promise.all(lanes.concat(s.sweep(3), send(s, A, 'mix-bbbb1', 0).then((r) => ends.push(r.status))));
    const over = await Promise.race([all.then(() => true), sleep(120000).then(() => false)]);
    Fm.parseSegment = was.parse;
    Rb.parse = parse;
    Object.assign(Seg, { whole: was.whole, pieces: was.pieces });
    is([over, ends.length, ends.filter((x) => x !== 200 && x !== 201)], [true, 81, []], '1 twenty at once, downloads, RaceBox files, an export and pages with «Данные», beside a recount and an upload: each gets its answer');
    is([files1, alone1], [20, 0], '1 ... each RaceBox file is made with a place of its own in the room');
    ok(n >= 7 && most === 1 && loose === 0 && room.free === 2 && !room.busy, '1 ... one minute unpacked at any moment, each with its place in the room, and every place is given back', [n, most, loose, room.free, room.busy]);
}

/** Somebody takes a table or a track and stands still: what waits for him is small, and it is whole when he goes on. */
async function checkSlowReader(big) {
    v8.setFlagsFromString('--expose-gc');
    const gc = vm.runInNewContext('gc'), used = async () => { for (let i = 0; i < 5; i++) { gc(); await sleep(50); } const m = process.memoryUsage(); return m.heapUsed + m.external; };
    const one = big(A, 'big-slow1', 32600), tr = { car: A, trip: 'big-slow1', extra_cols: Array.from({ length: 125 }, (_, i) => 'c' + i.toString(36)), segs: [{ seq: 0, boot: 'a', mono0: 0, mono1: 3260000, off: NOW, clock: 'ok' }] };
    const reader = () => {
        const h = {}, r = { destroyed: false, writableEnded: false, stuck: true, n: 0, hash: crypto.createHash('sha256'), on: (e, f) => { h[e] = f; }, removeListener: (e) => { delete h[e]; }, end: () => { r.writableEnded = true; } };
        r.write = (x) => { const b = Buffer.from(x); r.n += b.length; r.hash.update(b); return !r.stuck; };
        r.go = () => { r.stuck = false; if (h.drain) h.drain(); };
        r.waits = () => !!h.drain;
        return r;
    };
    const csv = async (r) => T.writeCsv(r, tr, async () => one.gz, { tz: 'UTC', unzipMax: 16 * MiB });
    const free = reader();
    free.stuck = false;
    await csv(free);
    const before = await used(), slow = reader(), done = csv(slow);
    for (let i = 0; i < 3000 && !slow.waits(); i++) await sleep(20);
    const held = (await used()) - before;
    ok(slow.waits() && slow.n < MiB && held < 16 * MiB, '1 a table of 16 MiB whose reader stands still: under 16 MiB wait for him, not the parsed rows', [slow.waits(), slow.n, held]);
    const turn = require(at('server', 'lib', 'turn.js')).unpacking;
    is(await Promise.race([turn.run(async () => 'mine'), sleep(5000).then(() => 'waits')]), 'mine', '1 ... and the turn is free for an upload');
    slow.go();
    is([await done, slow.writableEnded, slow.n > 16 * MiB, slow.n === free.n, slow.hash.digest('hex') === free.hash.digest('hex')], [true, true, true, true, true], '1 ... he goes on: the same bytes as for one who never stood still');
    const left = reader(), gone = csv(left);
    for (let i = 0; i < 3000 && !left.waits(); i++) await sleep(20);
    left.destroyed = true;
    left.go();
    is([await gone, left.writableEnded], [false, false], '1 ... he leaves: it ends there');
    // twenty of them: no more than a few pieces of the text wait for each, and the parsed rows of one at a time
    const at0 = await used(), many = Array.from({ length: 20 }, reader);
    let peak = 0;
    const watch = setInterval(() => { const m = process.memoryUsage(); peak = Math.max(peak, m.heapUsed + m.external - at0); }, 20), all = many.map(csv);
    for (let i = 0; i < 9000 && !many.every((r) => r.waits()); i++) await sleep(20);
    const still = (await used()) - at0;
    many.forEach((r) => r.go());
    const ends = await Promise.all(all), sums = new Set(many.map((r) => r.hash.digest('hex')));
    clearInterval(watch);
    ok(still < 32 * MiB && peak < 160 * MiB, '1 twenty such readers at once: under 32 MiB wait for them all, and it never takes more than 160 MiB', [still, peak]);
    is([ends.every((x) => x === true), sums.size, many[0].n === free.n], [true, 1, true], '1 ... and each has it whole');
    // what goes out is what the minute says, row after row; a damaged one is left out whole, though it breaks near its end
    const text = zlib.gunzipSync(one.gz), p = F.parseSegment(text, { maxBytes: 64 * MiB }), out = [], sink = reader();
    sink.stuck = false;
    const write = sink.write;
    sink.write = (x) => { out.push(x); return write(x); };
    const two = Object.assign({}, tr, { segs: [Object.assign({}, tr.segs[0]), Object.assign({}, tr.segs[0], { seq: 1 })] }), cutGz = zlib.gzipSync(Buffer.concat([text.subarray(0, text.length - 40), Buffer.from([0xff, 0xfe]), Buffer.from(',x\n')]));
    const fine = await T.writeCsv(sink, two, async (q) => (q ? cutGz : one.gz), { tz: 'UTC', unzipMax: 16 * MiB }), got = out.join('').split('\n');
    const cells = (l) => l.split(',').slice(4).filter((x) => x !== '').join();
    is([fine, p.ok, got.length - 2, p.rows.every((r, i) => cells(got[i + 1]) === r.slice(3).join() && got[i + 1].split(',')[2] === r[1])], [true, true, p.rows.length, true], '1 ... every row of the minute, none of a damaged one after it');
}

/* ---------------- 2. the space ---------------- */

const NUMS = F.KEYS.filter((k) => F.BY_KEY[k].type !== 'text' && ['speed_kmh', 'lat', 'lon', 'gnss_lat', 'gnss_lon', 'alt_m'].indexOf(k) < 0);
/** One row a second for n seconds of w later columns with long numbers, a position in each: small packed, large as a summary. */
function wide(car, trip, n, w) {
    const cols = ['speed_kmh', 'lat', 'lon'].concat(Array.from({ length: w }, (_, i) => 'x' + i));
    const cells = (i) => [i === 1777 ? '199.0' : '50.0', (45 + i * 1e-5).toFixed(6), '1.000000'].concat(cols.slice(3).map(() => (i & 1 ? '999999999999999.9' : '-99999999999999.1')));
    return seg(car, trip, 0, { cols, fresh: '', rows: Array.from({ length: n }, (_, i) => [i * 1000].concat(cells(i))) });
}
const sumFile = (dir, car, trip) => path.join(dir, 'cars', car, 'trips', trip, 'seg', '000000.json');

async function checkSpace() {
    // a car's own minute: 125 columns, a bucket a second, as ever
    const dirM = tmpDir(), m = await start(dirM), cols = ['speed_kmh'].concat(NUMS);
    while (cols.length < 125) cols.push('x' + cols.length);
    const minute = await send(m, A, 'trip-min1', 0, { cols, rows: Array.from({ length: 600 }, (_, i) => [i * 100].concat(cols.map((c, k) => ((i + k) % 90).toFixed((F.BY_KEY[c] || {}).dec || 0)))) });
    const sm = readJ(sumFile(dirM, A, 'trip-min1')) || { series: {} };
    is([minute.status, sm.series.nb, 'step' in sm.series, sm.series.c && sm.series.c.speed_kmh.hi.length], [201, 60, false, 60], '2 a car\'s minute of 125 columns: a bucket a second, as before');
    // an hour in one segment
    const s0 = wide(A, 'trip-hour', 4000, 122), up = await RC.upload(m, KEY[A], s0), size = fs.statSync(sumFile(dirM, A, 'trip-hour')).size;
    ok(up.status === 201 && size < 1.2 * MiB, '2 4000 s of 125 columns: stored, its summary under 1.2 MiB', up.status + ' ' + s0.gz.length + ' -> ' + size);
    const sum = readJ(sumFile(dirM, A, 'trip-hour')), fold = new Svg.Fold(0, 4000000, 1000);
    fold.addSeries(sum.series, ['speed_kmh']);
    const d = fold.get('speed_kmh'), holes = Array.from(d.hi).filter((x) => !(x >= 50)).length, cuts = Array.from(d.brk).filter((x, i) => x && i).length;
    is([sum.stats.speed_kmh.max, Math.max.apply(null, Array.from(d.hi)), holes, cuts], [199, 199, 0, 0], '2 ... the chart is coarser, with its peak and without a hole');
    const g = sum.gps.pos;
    ok(g.length > 500 && g.length <= 2000 && g[0][0] === 0 && g[g.length - 1][0] === 3999000 && sum.gps_n.pos === g.length, '2 ... and so is the track, from its first point to its last', [g.length, g[0], g[g.length - 1]]);
    await m.close();

    // two cars: one sends as long as it is let
    const dir = tmpDir(), cap = 12 * MiB, s = await start(dir, { maxBytes: cap });
    for (let i = 0; i < 5; i++) await send(s, A, 'trip-own' + i, 0);
    const fill = async (srv, car, name) => { let r = null, n = 0; for (; n < 60; n++) { r = await RC.upload(srv, KEY[car], wide(car, name + n, 2000, 60)); if (r.status !== 201) break; } return { r, n }; };
    const f = await fill(s, B, 'trip-fill');
    is([f.r.status, f.r.json, f.r.headers['retry-after'], carDoes(f.r)], [507, { ok: false, error: 'storage_full', retry: 'later' }, '3600', 'full'], '2 a car that fills its part is told what a full server says: it keeps its files');
    ok(f.n > 1 && tripsOf(dir, B).length === f.n, '2 ... and what it sent stays', f.n + ' ' + tripsOf(dir, B).length);
    is([(await send(s, A, 'trip-own9', 0)).status, tripsOf(dir, A).length], [201, 6], '2 ... the other car is let in as before, none of its trips is gone');
    ok(s.store.used >= cap * 0.9 && s.store.used < cap && LOGS.some((l) => /storage_full/.test(l) && /"share"/.test(l)), '2 ... it was let in up to nine tenths; the last tenth is there for the other one, the log says why', s.store.used / cap);
    const seen = async () => [(await RC.get(s, '/ui/api/trips')).json.disk.over, /Новые поездки не принимаются от: car-two002/.test((await RC.get(s, '/?old=1')).text)];
    is(await seen(), [[B], true], '2 ... and the site says whose trips are refused');
    const a = await fill(s, A, 'trip-more');
    ok(a.r.status === 507 && a.n > 0 && s.store.used >= cap && s.store.used < cap * 1.2, '2 ... and it can use it', [a.n, s.store.used / cap]);
    await s.close();

    // the usual two cars: one with a long history, one with a drive or two. Nothing is refused or deleted while there is space
    for (const on of ['refuse', 'prune']) {
        const d2 = tmpDir(), first = await start(d2);
        for (let i = 0; i < 12; i++) await send(first, A, 'trip-hist' + (10 + i), 0);
        await send(first, B, 'trip-few1', 0);
        let now = first.store.used;
        await first.close();
        const got = [];
        for (const share of [0.6, 0.7, 0.8]) {
            const x = await start(d2, { maxBytes: Math.ceil(now / share) }, { RECV_ON_FULL: on });
            got.push([(await send(x, A, 'trip-next' + share * 100, 0)).status, (await RC.get(x, '/ui/api/trips')).json.disk.over === undefined]);
            now = x.store.used;
            await x.close();
        }
        is([got, tripsOf(d2, A).length], [Array(3).fill([201, true]), 15], '2 ' + on + ': a car far over its half, 60 to 85 % of the space used: taken, none of its trips goes');
    }

    // one alone
    const dir1 = tmpDir(), one = await start(dir1, { maxBytes: cap }, { RECV_TOKENS: A + ':' + KEY[A] }), o = await fill(one, A, 'trip-fill');
    ok(o.r.status === 507 && one.store.used >= cap, '2 one car alone has all of it', one.store.used / cap);
    await one.close();
    // a car that has a key and never sent anything holds no place
    const dirN = tmpDir(), idle = await start(dirN, { maxBytes: cap }), n = await fill(idle, A, 'trip-fill');
    ok(n.r.status === 507 && idle.store.used >= cap, '2 ... also beside one that never sent anything', idle.store.used / cap);
    await idle.close();
    // what a car without a key left there is not shared, and none waits for it
    const two = await start(dir1, { maxBytes: 2 * cap }, { RECV_TOKENS: B + ':' + KEY[B] }), b = await fill(two, B, 'trip-fill');
    ok(b.r.status === 507 && two.store.used >= 2 * cap, '2 a car whose key is gone keeps its trips and no place', two.store.used / cap);
    await two.close();
}

/* ---------------- 3. prune ---------------- */

async function checkPrune() {
    const cap = 8 * MiB, dir = tmpDir(), s = await start(dir, { maxBytes: cap }, { RECV_ON_FULL: 'prune' });
    ok(LOGS.some((l) => /"ev":"on_full"/.test(l)), '3 RECV_ON_FULL=prune: the log says that it deletes nothing any more');
    for (let i = 0; i < 20; i++) await send(s, A, 'trip-old' + (10 + i), 0, { off: NOW - (40 - i) * DAY });
    const mine = tripsOf(dir, A), st = [];
    for (let i = 0; i < 25; i++) st.push(await RC.upload(s, KEY[B], wide(B, 'trip-b' + (10 + i), 2000, 60)));
    const taken = st.filter((x) => x.status === 201).length, no0 = st[st.length - 1];
    is([taken > 2 && taken < 25, no0.status, carDoes(no0), tripsOf(dir, A), tripsOf(dir, B).length], [true, 507, 'full', mine, taken], '3 a car fills its part: then it is refused as with «refuse» and keeps its files, and not one trip goes, its own oldest neither');
    await s.close();

    // another program fills the disk
    const dirD = tmpDir(), d = await start(dirD, { minFree: 1000 }, { RECV_ON_FULL: 'prune' });
    d.store.freeBytes = async () => 5000;
    for (let i = 0; i < 6; i++) await send(d, A, 'trip-old' + i, 0);
    d.store.freeBytes = async () => 10;
    const r = await send(d, A, 'trip-new1', 0);
    is([r.status, carDoes(r), tripsOf(dirD, A).length], [507, 'full', 6], '3 the disk is full of something else: 507, no trip goes');
    await d.close();

    // the space is taken by what is not this car's to delete
    const dirO = tmpDir(), o1 = await start(dirO, {}, { RECV_TOKENS: A + ':' + KEY[A] + ',' + B + ':' + KEY[B] });
    for (let i = 0; i < 3; i++) await send(o1, B, 'trip-few' + i, 0);
    const few = o1.store.used;
    for (let i = 0; i < 6; i++) await RC.upload(o1, KEY[A], wide(A, 'trip-big' + i, 1000, 60));
    const all = o1.store.used;
    await o1.close();
    const o2 = await start(dirO, { maxBytes: all - few }, { RECV_ON_FULL: 'prune' }), no = await send(o2, B, 'trip-few9', 0);
    is([no.status, tripsOf(dirO, B).length, tripsOf(dirO, A).length], [507, 3, 6], '3 all of its own would not make room: none goes');
    await o2.close();
}

/* ---------------- 4. a clock that ran ahead ---------------- */

async function checkClock() {
    const dir = tmpDir(), s = await start(dir), cols = ['speed_kmh', 'odo_km', 'fuel_l'];
    const rows = (odo, fuel) => Array.from({ length: 600 }, (_, i) => [i * 100, '50.0', String(odo), String(fuel)]);
    const view = (trip) => s.store.list().find((v) => v.trip === trip) || {}, val = (x) => (x && x.v !== undefined ? x.v : x);
    const state = (car) => { const x = readJ(path.join(dir, 'reports', car, 'state.json')) || {}; return [x.trip, val(x.odo_km), val(x.fuel_l)]; };
    await send(s, A, 'trip-day1', 0, { cols, rows: rows(5000, 30), off: NOW - 2 * HOUR });
    await s.sweep();
    NOW += HOUR;
    const w = await send(s, A, 'trip-2999', 0, { cols, rows: rows(5010, 29), off: Date.UTC(2999, 0, 1) }), v = view('trip-2999');
    await s.sweep();
    is([w.status, v.timeKnown, v.start, v.end, v.clock, v.sortKey], [201, false, null, null, 'unset', NOW], '4 a trip of the year 2999: stored, its time unknown, its place by when it came');
    NOW += DAY;
    await send(s, A, 'trip-day2', 0, { cols, rows: rows(5400, 11), off: NOW - HOUR });
    await s.sweep();
    is([s.store.list().map((x) => x.trip), state(A)], [['trip-day2', 'trip-2999', 'trip-day1'], ['trip-day2', 5400, 11]], '4 ... the next trip is the newest, the car\'s state is its');
    // a car's clock may be some hours off; it was put right in the middle of a trip
    await send(s, B, 'trip-near', 0, { off: NOW + DAY - MIN });
    ok(view('trip-near').timeKnown === true && view('trip-near').start === NOW + DAY - MIN + 1000, '4 less than a day ahead is still the car\'s word', view('trip-near'));
    await send(s, B, 'trip-mend', 0, { off: Date.UTC(2099, 0, 1), final: false });
    await send(s, B, 'trip-mend', 1, { off: NOW - HOUR });
    const x = view('trip-mend');
    is([x.start, x.clock], [NOW - HOUR + 1000, 'partial'], '4 a clock put right in the trip: its start by the right one');
    await s.close();
    const ix = () => (readJ(path.join(dir, 'reports', A, 'index.json')) || { trips: {} }).trips;
    ok(ix()['trip-2999'] && ix()['trip-2999'].sort < NOW + DAY, '4 the reports go by the same time', ix()['trip-2999']);

    // what an older receiver left: the report of such a trip stands at its year (here: a server that was in that year too, its receipt put right after)
    const now = NOW;
    NOW = Date.UTC(2999, 0, 2);
    const s2 = await start(dir);
    await send(s2, A, 'trip-3000', 0, { cols, rows: rows(5420, 9), off: NOW - HOUR });
    await s2.sweep();
    await s2.close();
    const was = [state(A)[0], ix()['trip-3000'].sort > now + DAY], tf = path.join(dir, 'cars', A, 'trips', 'trip-3000', 'trip.json'), t = readJ(tf);
    NOW = now + HOUR;
    t.received_first = t.received_last = NOW;
    t.segs[0].received = NOW;
    fs.writeFileSync(tf, JSON.stringify(t));
    const s3 = await start(dir);
    await s3.sweep();
    const healed = ix()['trip-3000'].sort;
    NOW += DAY;
    await send(s3, A, 'trip-day3', 0, { cols, rows: rows(5500, 40), off: NOW - HOUR });
    await s3.sweep();
    is([was, healed, state(A)], [['trip-3000', true], NOW - DAY, ['trip-day3', 5500, 40]], '4 a report of before that stands at its year is made again, the next trip is the newest');
    await s3.close();
}

/* ---------------- 5. the pairing list ---------------- */

async function checkPairing() {
    const s = await start(tmpDir(), {}, { RECV_TRUST_PROXY: '1', RECV_TOKENS: '' });
    const pair = (car, k, ip) => RC.request(s, { method: 'POST', path: '/api/v1/pair', ip, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ car, key_sha256: RC.shaHex(k), app: '0.45.0' }) });
    const many = async (from, n) => { const st = []; for (let i = 0; i < n; i++) st.push((await pair('car-f' + (from + i), 'f' + from + '-' + i, '2001:db8:77:' + (from + i).toString(16) + '::1')).status); return st; };
    const there = (car) => s.keys.pendingList().some((p) => p.car === car);
    s.keys.openWindow();
    const first = await many(1, 35);
    is([first.filter((x) => x === 201).length, first.slice(30)], [30, [429, 429, 429, 429, 429]], '5 a stranger with a /48 takes the 30 places, and no more');
    const own = await pair('car-own1', 'own', '198.51.100.7');
    ok(own.status === 201 && /^\d{6}$/.test((own.json || {}).code) && s.keys.pendingList().length === 30, '5 ... a car from another network still gets its code', own.status + ' ' + own.text);
    const again = await many(100, 20);
    ok(again.every((x) => x === 429) && there('car-own1'), '5 ... and keeps it, however often he asks', again.join());
    is([(await pair('car-own2', 'own2', '203.0.113.9')).status, (await pair('car-own1', 'own', '198.51.100.7')).json.code === (own.json || {}).code], [201, true], '5 ... so does a second one, and the first is told the same code');
    is([there('car-f1'), there('car-f30')], [true, false], '5 ... the newest of the crowded network went, not the first');
    is(['1.2.3.4', '::ffff:1.2.3.4', '2001:db8:77:5::9', '::1'].map(Keys.netOf || (() => null)), ['1.2.3.0/24', '1.2.3.0/24', '2001:db8:77::/48', '0:0:0::/48'], '5 the networks: an IPv4 /24, an IPv6 /48');
    await s.close();
}

async function main() {
    const t0 = Date.now();
    const watchdog = setTimeout(() => { console.log('FAIL one_car_check did not finish in 600 s'); process.exit(1); }, 600000);
    watchdog.unref();
    try {
        for (const f of [checkTurn, checkSpace, checkPrune, checkClock, checkPairing]) {
            try { await f(); } catch (e) { ok(false, f.name + ' threw', e && e.stack || String(e)); }
        }
    } finally {
        TMP.forEach((d) => { try { fs.rmSync(d, { recursive: true, force: true }); } catch (e) { /* left */ } });
    }
    console.log((failed ? 'FAIL' : 'ok') + ' one_car_check: ' + passed + ' passed, ' + failed + ' failed (' + ((Date.now() - t0) / 1000).toFixed(1) + ' s)');
    process.exit(failed ? 1 : 0);
}
main();
