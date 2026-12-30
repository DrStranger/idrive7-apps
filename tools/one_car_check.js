'use strict';
/**
 * one_car_check.js - checks that one car (or one stranger while pairing is open) cannot stop the server for the others (Receiver 0.50.0): the real
 * receiver on 127.0.0.1 over temp folders. Offline; every car, trip and address here is made up.
 *
 *   node tools/one_car_check.js [--verbose]      about 20 s
 *
 * One line per failed check (every one with --verbose), exit 1 on any failure.
 *   1. One segment unpacked at a time (lib/turn.js): two bodies of 16 MiB unpacked at once do not end a receiver with the container's memory; who
 *      waits, who is told to come back, and that a car's retry then stores the same file.
 */
const childProcess = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const ROOT = path.resolve(__dirname, '..');
const at = (...p) => path.join(ROOT, ...p);
const RC = require(at('tools', 'receiver_check.js'));
const R = require(at('server', 'receiver.js'));
const T = require(at('server', 'lib', 'trips.js'));
const F = require(at('shared', 'rec_format.js'));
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
    const gz = zlib.gzipSync('#catrec ' + JSON.stringify(meta) + '\nutc_ms,mono_ms,fresh,' + cols.join(',') + '\n' + rows.map((r) => ',' + r[0] + ',1,' + r.slice(1).join(',')).join('\n') + '\n', { level: 9 });
    return { gz, sha: RC.shaHex(gz), meta };
}
const send = (srv, car, trip, seq, o) => RC.upload(srv, KEY[car], seg(car, trip, seq, o || {}));
const tripsOf = (dir, car) => { try { return fs.readdirSync(path.join(dir, 'cars', car, 'trips')).sort(); } catch (e) { return []; } };
/** What the car's uploader does with an answer. */
const carDoes = (r) => Up.classify(r.status, r.json, null);

/* ---------------- 1. one at a time ---------------- */

async function checkTurn() {
    // the memory: a child with the heap the container's 256 MB give (about 259 MB in the image)
    const cols = Array.from({ length: 125 }, (_, i) => 'c' + i.toString(36)), line = (i) => [i * 100].concat(cols.map((_, k) => (i * 7 + k) % 90 + 100));
    const big = (car, trip, n) => seg(car, trip, 0, { cols, rows: Array.from({ length: n }, (_, i) => line(i)) });
    const dir = tmpDir();
    const code = 'require(' + JSON.stringify(at('server', 'receiver.js')) + ').start({env:process.env,over:{reportFirstMs:1e9}}).then(s=>console.log("PORT "+s.port))';
    const child = childProcess.spawn(process.execPath, ['--max-old-space-size=256', '-e', code], { env: Object.assign({ PATH: process.env.PATH }, RC.envFor(dir, Object.assign({ RECV_MIN_FREE: '0', RECV_TILES: 'off' }, TOKENS))), stdio: ['ignore', 'pipe', 'ignore'] });
    let out = '', gone = null;
    child.stdout.on('data', (d) => { out += d; });
    child.on('exit', (c, s) => { gone = s || String(c); });
    for (let i = 0; i < 600 && !/PORT \d+/.test(out) && !gone; i++) await sleep(100);
    const srv = { port: Number((/PORT (\d+)/.exec(out) || [])[1]) }, up = (s) => RC.upload(srv, KEY[s.meta.car], s).then((r) => r.status, (e) => e.code || 'error');
    const two = await Promise.all([big(A, 'big-aaaa1', 32600), big(A, 'big-aaaa2', 32600)].map(up));
    ok(two.join() === '201,201' && gone === null, '1 two bodies of 16 MiB unpacked at once: both stored, the receiver lives', two.join() + ' gone ' + gone);
    child.kill('SIGKILL');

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
    await s.close();
}

async function main() {
    const t0 = Date.now();
    const watchdog = setTimeout(() => { console.log('FAIL one_car_check did not finish in 300 s'); process.exit(1); }, 300000);
    watchdog.unref();
    try {
        for (const f of [checkTurn]) {
            try { await f(); } catch (e) { ok(false, f.name + ' threw', e && e.stack || String(e)); }
        }
    } finally {
        TMP.forEach((d) => { try { fs.rmSync(d, { recursive: true, force: true }); } catch (e) { /* left */ } });
    }
    console.log((failed ? 'FAIL' : 'ok') + ' one_car_check: ' + passed + ' passed, ' + failed + ' failed (' + ((Date.now() - t0) / 1000).toFixed(1) + ' s)');
    process.exit(failed ? 1 : 0);
}
main();
