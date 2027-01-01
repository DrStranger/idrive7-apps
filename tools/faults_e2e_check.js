'use strict';
/**
 * faults_e2e_check.js - the fault list on its whole way, every real part of it: a made-up car (tools/lib/fake_car.js) -> the app «Ошибки» (its own main.js, in a
 * process of its own) -> out.json -> Cat Clusters' carrier (shared/faults_job.js on shared/rec_upload.js) -> HTTPS -> the real receiver -> what the phone asks it
 * for; and back: its answer -> in.json -> the page in the car. Everything on 127.0.0.1, in temporary folders; codes of our own public table or invented.
 *
 *   node tools/faults_e2e_check.js [--verbose] [--receiver TREE] [--older TREE] [--keep FILE]
 *     --receiver   a tree whose server/ is to be used (this one when not given; it needs Receiver 0.46.0)
 *     --older      a tree with an older receiver for part 8; when not given the same one answers as if it did not know the address
 *     --keep       what the phone was told in each part, as { faults: { <part>: the answer } }: the phone's own test reads such a file (Shots/faults_chain.json)
 *
 *   1. the first read                                    2. clear all: three units refuse, in two the fault is back at once
 *   3. BMW's older list comes after that clear           4. the car's clock is years wrong, or put right in the middle
 *   5. not paired, then paired by the code               6. the receiver is down, then there again
 *   7. a hostile file in either direction, a hostile answer      8. an older receiver, then a newer one
 *   9. the private pack: a new entry has its words without internet; the pairing gone, the pack gone
 * In every part: the bytes that reached the car, the requests that reached the server. Node 20 or later (the receiver's), and openssl. Exit 1 on any failure.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..');
if (process.argv[2] === '--car') carProcess(); else main().catch((e) => { console.log('FAIL the check itself: ' + (e && e.stack || e)); process.exit(1); });

/* ================================ the car: a process of its own, as in the head unit ================================ */

/** Runs what it is told: { id, src (a function of (ctx, arg)), arg } -> { id, value | error }. */
function carProcess() {
    const S = require('./lib/faults_stand');
    const ctx = {
        S, w: null,
        /** Date.now() of this process says ms from now on (it goes on with the stand's clock). */
        clock: (ms) => S.T.setWall(ms - S.T.now()),
        /** The red button held with a finger, let go, and what comes after. */
        hold: async (ms, after) => { const t = ctx.w.target('hold'), x = t.x + t.w / 2, y = t.y + t.h / 2; await ctx.w.finger(1, x, y, ms); await ctx.w.finger(3, x, y, after); },
    };
    process.on('message', (m) => {
        Promise.resolve().then(() => (0, eval)('(' + m.src + ')')(ctx, m.arg)).then((value) => process.send({ id: m.id, value: value === undefined ? null : value }), (e) => process.send({ id: m.id, error: String(e && e.stack || e) }));
    });
    process.on('disconnect', () => process.exit(0));
    process.send({ id: 0, value: 'ready' });
}

/* ================================ the check ================================ */

async function main() {
    const http = require('http'), https = require('https'), zlib = require('zlib'), crypto = require('crypto');
    const arg = (name) => { const i = process.argv.indexOf(name); return i >= 0 ? path.resolve(process.argv[i + 1]) : null; };
    const VERBOSE = process.argv.indexOf('--verbose') >= 0, TREE = arg('--receiver') || ROOT, OLDER = arg('--older'), KEEP = arg('--keep');
    if (!fs.existsSync(path.join(TREE, 'server', 'lib', 'faults_car.js'))) { console.log('skipped: the receiver of ' + TREE + ' does not know /api/v1/faults (0.46.0 does); give --receiver TREE'); return; }
    const RC = require(path.join(TREE, 'tools', 'receiver_check.js')), OLD = OLDER ? require(path.join(OLDER, 'tools', 'receiver_check.js')) : null;
    const Uploader = require('../shared/rec_upload.js'), FaultsJob = require('../shared/faults_job.js'), testPki = require('./lib/test_pki.js');
    const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'faults_e2e-')), kids = new Set();
    const HOUR = 3600000, DAY = 24 * HOUR, YEAR = 365 * DAY, CAR = 'car-3f9a2c', HOST = 'rec.test';
    const pki = testPki.make({ host: HOST });

    let passed = 0, failed = 0, partAt = [0, 0];
    const ok = (cond, what, seen) => { if (cond) { passed++; if (VERBOSE) console.log('ok   ' + what); } else { failed++; console.log('FAIL ' + what + (seen === undefined ? '' : '\n     ' + JSON.stringify(seen).slice(0, 900))); } return !!cond; };
    const eq = (a, b, what) => ok(JSON.stringify(a) === JSON.stringify(b), what, { got: a, want: b });
    const part = (name) => { console.log((failed === partAt[1] ? 'ok   ' : 'FAIL ') + name + ' (' + (passed - partAt[0]) + ' checks)'); partAt = [passed, failed]; };
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const until = async (fn, ms) => { const t = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t > (ms || 15000)) return null; await sleep(20); } };
    const near = (a, b, ms) => typeof a === 'number' && Math.abs(a - b) <= ms;
    const kept = {}, keep = (name, x) => { kept[name] = x; };
    process.on('unhandledRejection', (e) => { ok(false, 'unhandled: ' + (e && e.stack || e)); });
    if (!ok(pki, 'a test certificate', testPki.why)) process.exit(1);
    // the carrier's and the link's own time, moved on by hand for their long waits
    let shift = 0;
    const hrtime = process.hrtime, moved = (from) => { const t = hrtime(from); return from ? t : [t[0] + Math.round(shift / 1000), t[1]]; };
    moved.bigint = hrtime.bigint;
    process.hrtime = moved;

    /* ---------------- the car's app ---------------- */
    // Names of our own table; types that no car has; three codes that nobody's table has.
    const BAG = 1, EPS = 48, DME = 18, EGS = 24, DSC = 41, BDC = 64, FZD = 86, KOMBI = 96, HU = 99, SEAT = 109;
    const UNITS = () => [
        { a: BAG, dtcs: {} }, { a: EPS, dtcs: {} },
        { a: DME, type: '0A0B12', dtcs: { '1D2008': 0x2F, 140210: 0x28 }, clear: 0x22, back: { '1D2008': 0x2F } },                          // alone it refuses, with all of them it does not
        { a: EGS, type: '0A0B18', dtcs: { ABC001: 0x28 }, clearAll: 0x33, clear: 0x33 },                                                      // refuses: locked
        { a: DSC, type: '0A0B29', dtcs: { '480A12': 0xAF }, back: { '480A12': 0x2F } },
        { a: BDC, type: '0A0B40', dtcs: { '80402F': 0x28 } },
        { a: FZD, type: '0A0B56', dtcs: { '801A55': 0x28 }, clearAll: 'silent', clear: 0x7F, inSession: 0x22 },                               // refuses, in the other session too
        { a: KOMBI, type: null, dtcs: {} },
        { a: HU, type: '0A0B63', dtcs: { E1A2B3: 0x28 }, clearAll: 0x22, clear: 0x22, session: 0x12 },                                       // refuses, and the session as well
        { a: SEAT, type: '0A0B6D', dtcs: { '802A1E': 0x04 } },
    ];
    const hx = (n) => n.toString(16).toUpperCase().padStart(2, '0');
    const READ = 'DF 19 02 0C', TYPES = [DME, EGS, DSC, BDC, FZD, HU, SEAT].map((a) => hx(a) + ' 22 F1 50');
    const ALL7 = ['109:802A1E', '18:140210', '18:1D2008', '24:ABC001', '41:480A12', '64:80402F', '86:801A55', '99:E1A2B3'];
    /** The app in its own process. o: { dir, off (the car's clock less the true one, ms), units } */
    async function carApp(o) {
        const kid = cp.fork(__filename, ['--car'], { stdio: ['ignore', 'inherit', 'inherit', 'ipc'] }), wait = new Map();
        kids.add(kid);
        let n = 0;
        kid.on('message', (m) => { const w = wait.get(m.id); wait.delete(m.id); if (w) { if (m.error) w[1](new Error('in the car: ' + m.error)); else w[0](m.value); } });
        kid.on('exit', () => { kids.delete(kid); wait.forEach((w) => w[1](new Error('the car\'s process ended'))); });
        const said = (id) => new Promise((res, rej) => wait.set(id, [res, rej]));
        await said(0);
        const act = (fn, a) => { const id = ++n, p = said(id); kid.send({ id, src: fn.toString(), arg: a === undefined ? null : a }); return p; };
        // half an hour ago, so that what the driver does here in seconds is over before it is sent
        await act(async (ctx, a) => { ctx.clock(a.at); ctx.w = await ctx.S.world({ dir: a.dir, shm: a.shm, units: a.units, lang: 'ru' }); },
            { at: Date.now() - HOUR / 2 + (o.off || 0), dir: path.join(o.dir, 'faults'), shm: path.join(o.dir, 'shm'), units: o.units || UNITS() });
        return {
            act,
            open: () => act(async (ctx) => { await ctx.w.openPage(12000); return ctx.w.all(); }),
            /** The whole of it with the finger: «Стереть все записи», held for two seconds, until the new list is there. */
            clearAll: () => act(async (ctx) => { while (ctx.w.page.top().v !== 'main') await ctx.w.tap('back'); await ctx.w.tap('clear', 500); await ctx.hold(2100, 90000); const r = ctx.w.model.result; const t = ctx.w.all(); await ctx.w.tap('tolist'); return { page: t, out: r && r.out, stop: r && r.run.stop }; }),
            read: () => act(async (ctx) => { while (ctx.w.page.top().v !== 'main') await ctx.w.tap('back'); await ctx.w.tap('read', 12000); return ctx.w.all(); }),
            page: (ms) => act(async (ctx, t) => { await ctx.w.run(t); return ctx.w.all(); }, ms === undefined ? 4000 : ms),
            /** What the page says of the entry e:<key> among the old ones; then back. */
            old: (key) => act(async (ctx, k) => { await ctx.w.tap('past', 300); for (let i = 0; i < 9; i++) { const t = ctx.w.target('e:' + k); if (t && t.h > 40) break; ctx.w.page.scrollBy(200); await ctx.w.run(100); } await ctx.w.run(3000); const list = ctx.w.all(); await ctx.w.tap('e:' + k, 300); const page = ctx.w.all(); await ctx.w.tap('back'); await ctx.w.tap('back'); return { list, page }; }, key),
            clock: (ms) => act((ctx, t) => { ctx.clock(t); }, ms),
            sent: () => act((ctx) => ctx.w.car.sent),
            errors: () => act((ctx) => ctx.w.log.lines.filter((l) => /^error/.test(l))),
            texts: () => act((ctx) => ctx.w.model.handoff.texts()),
            end: () => new Promise((r) => { kid.on('exit', r); kid.disconnect(); }),
        };
    }

    /* ---------------- the server ---------------- */
    const LOGS = [];
    /** The receiver on dir behind TLS. front.mode: 'up' | 'down' | 'older' (as one that does not know the address) | a function(req, res): its own answer to the list. */
    async function server(dir, rc, env) {
        const T = rc || RC;
        const s = { dir, posts: [], mode: 'up', hook: null };
        s.srv = await T.startServer(dir, Object.assign({ RECV_TG_SUMMARY: 'off' }, env), { now: Date.now, reportFirstMs: 100 * HOUR, reportPriceMs: 100 * HOUR, reportHook: (h) => { s.hook = h; } });
        s.front = https.createServer({ key: pki.ok.key, cert: pki.ok.cert }, (req, res) => {
            const b = [];
            if (s.mode === 'down') { req.socket.destroy(); return; }
            req.on('data', (c) => b.push(c)); req.on('error', () => {}); res.on('error', () => {});
            req.on('end', () => {
                const mine = req.method === 'POST' && req.url === '/api/v1/faults', text = Buffer.concat(b);
                if (mine) s.posts.push({ headers: req.headers, body: text.toString('utf8'), status: 0 });
                const post = mine ? s.posts[s.posts.length - 1] : null;
                if (mine && typeof s.mode === 'function') { s.mode(req, res); return; }
                const p = http.request({ host: '127.0.0.1', port: s.srv.port, method: req.method, path: mine && s.mode === 'older' ? '/api/v1/faults-that-it-does-not-know' : req.url, headers: req.headers, agent: false }, (r) => {
                    const back = [];
                    r.on('data', (c) => back.push(c)); r.on('end', () => { if (post) { post.status = r.statusCode; try { post.answer = JSON.parse(Buffer.concat(back)); } catch (e) { post.answer = null; } } res.writeHead(r.statusCode, r.headers); res.end(Buffer.concat(back)); });
                });
                p.on('error', () => { res.writeHead(502); res.end(); });
                p.end(text);
            });
        });
        s.front.on('tlsClientError', () => {});
        await new Promise((r) => s.front.listen(s.port || 0, '127.0.0.1', r));
        s.port = s.front.address().port;
        /** The phone, paired as a phone is. */
        s.phone = async () => {
            await T.formPost(s.srv, '/phones/open', {});
            const code = (await T.get(s.srv, '/ui/api/phones')).json.code, key = crypto.randomBytes(32).toString('base64url');
            await T.send(s.srv, { method: 'POST', path: '/api/app/v1/pair', body: JSON.stringify({ code, key_sha256: crypto.createHash('sha256').update(key).digest('hex'), name: 'Test', app: '0.7.0' }), headers: { 'content-type': 'application/json' } });
            s.app = async (p) => { const r = await T.send(s.srv, { path: '/api/app/v1/' + p, headers: { authorization: 'Bearer ' + key } }); return r.json; };
        };
        s.put = (name, v) => { const f = path.join(dir, name); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, Buffer.isBuffer(v) ? v : JSON.stringify(v)); };
        s.close = async () => { await new Promise((r) => { s.front.close(r); s.front.closeAllConnections(); }); await s.srv.close(); };
        return s;
    }
    /** What BMW's servers say, as the CarData container leaves it. */
    function bmwSays(s, at, list) {
        const now = Date.now();
        s.put('cardata/out/status.json', { v: 1, at: now, state: 'on', why: null, code: null, lost_n: 0, applied: { connect_n: 0, disconnect_n: 0, refresh_n: 0 }, api: { ok: now - 60000, try: now - 60000, next: now + HOUR, every_s: 2160, rest: null, used: 9, hand: 3 }, stream: { state: 'off' } });
        s.put('cardata/out/state.json', { v: 1, at: now, polled: now - 60000, f: { lock: { v: 'secured', t: at }, dtc_n: { v: list.length, t: at } } });
        s.put('cardata/out/faults.json', { v: 1, at, n: list.length, whole: true, car: '0123456789abcdef', list: list.map((k) => [Number(k.split(':')[0]), k.split(':')[1]]) });
    }
    /** The owner's private file with BMW's words, here with invented ones: the layout of the real pack. */
    function packOf(files) {
        const parts = [], toc = { files: {}, split: {} };
        let off = 0;
        Object.keys(files).forEach((f) => { const b = zlib.deflateRawSync(Buffer.from(JSON.stringify(files[f]))); toc.files[f] = [off, b.length]; parts.push(b); off += b.length; });
        const t = zlib.deflateRawSync(Buffer.from(JSON.stringify(toc))), head = Buffer.alloc(12);
        head.write('MGUPACK1', 0, 'latin1'); head.writeUInt32LE(t.length, 8);
        return Buffer.concat([head, t].concat(parts));
    }
    const TEXT = 'Выдуманный датчик не отвечает.';
    const PACK = () => packOf({ 'sgbd_index.json': { '63 0A0B63': 'INV', '18 0A0B18': 'INV_EGS' }, 'tables/variant/inv_egs.json': { ABC0FF: 'Invented third one' }, 'tables/variant/inv.json': { E1A2B3: 'Invented sensor', B0A2B4: 'Another invented one' }, 'tables/addr/63.json': { E1A2B3: 'Another invented one' }, 'tables/codes.json': {}, 'tables/ambiguous.json': {} });

    /* ---------------- Cat Clusters' part ---------------- */
    /** o: { dir, port, key (paired already) | absent, off } */
    function carrier(o) {
        const data = path.join(o.dir, 'cc'), rec = path.join(data, 'rec'), log = {};
        fs.mkdirSync(rec, { recursive: true });
        ['info', 'warn', 'error'].forEach((k) => { log[k] = function () { LOGS.push('car ' + k + ' ' + Array.prototype.join.call(arguments, ' ')); }; });
        fs.writeFileSync(path.join(data, 'uplink.json'), JSON.stringify({ interface: 'vethuplink', ip: '127.0.0.1', prefix: 28, router: '127.0.0.1', dns: ['10.9.9.9'], leaseSeconds: 3600, updated: 1 }));
        if (o.key) fs.writeFileSync(path.join(rec, 'server.json'), JSON.stringify({ v: 1, host: HOST, port: o.port, prefix: '', key: o.key, paired: true, ip: null }));
        const c = { off: o.off || 0 }, timers = new Set(), mono = () => { const t = process.hrtime(); return t[0] * 1000 + t[1] / 1e6; };
        c.up = new Uploader({
            setTimeout: (fn, ms) => { const t = { at: mono() + ms, go: () => { clearTimeout(t.h); if (timers.delete(t)) fn(); } }; timers.add(t); t.h = setTimeout(t.go, ms); return t; },
            clearTimeout: (t) => { clearTimeout(t.h); timers.delete(t); },
            carId: () => CAR, dataDir: data, dir: rec, log, version: '0.41.0', ca: pki.ca, bindLocal: false, now: () => Date.now() + c.off, mono,
            globalLeasePath: path.join(data, 'none.json'), statusPath: path.join(data, 'none2.json'), resolve4: (servers, host, cb) => { setImmediate(() => cb(null, ['127.0.0.1'])); return () => {}; },
        });
        c.job = new FaultsJob({ up: c.up, dataDir: data, log, base: path.join(o.dir, 'shm') });
        c.up.start(); c.job.start();
        /** The carrier's own look (it does so every 15 s) and until nothing waits any more. */
        c.carried = async (ms) => { c.job._look(); return !!(await until(() => c.job.out === null && !c.job.busy, ms)); };
        /** So many ms later, for its long waits. */
        c.later = (ms) => { shift += ms; Array.from(timers).filter((t) => t.at <= mono()).forEach((t) => t.go()); };
        c.stop = () => { c.job.stop(); c.up.stop(); };
        return c;
    }
    let count = 0;
    /** Everything of one part: { dir, s, c, car, key }. o: { off, paired: false, units, texts: false } */
    async function all(o) {
        const x = Object.assign({}, o), dir = path.join(TMP, 'p' + (++count));
        ['faults', 'shm', 'recv'].forEach((d) => fs.mkdirSync(path.join(dir, d), { recursive: true }));
        if (x.texts) { fs.mkdirSync(path.join(dir, 'recv', 'dtc', 'in'), { recursive: true }); fs.writeFileSync(path.join(dir, 'recv/dtc/in/dtc_db.pack'), PACK()); fs.writeFileSync(path.join(dir, 'recv/dtc/in/diagnostic-full.ru.json'), JSON.stringify({ 'Invented sensor': TEXT, 'Another invented one': 'Не тот текст' })); }
        const s = await server(path.join(dir, 'recv'), x.rc, x.env), key = x.paired === false ? null : await (x.rc || RC).pairCar(s.srv, CAR);
        if (x.texts) await s.hook.dtc.refresh();
        await s.phone();
        const c = carrier({ dir, port: s.port, key, off: x.off }), car = await carApp({ dir, off: x.off, units: x.units });
        return { dir, s, c, car, key, end: async () => { c.stop(); await car.end(); await s.close(); } };
    }
    const ids = (l) => l.map((i) => i.id).sort(), nows = (l) => l.map((i) => i.id + ' ' + i.now + ' ' + i.from).sort();
    /** Requests to the car that are no reads. */
    const writes = (sent) => sent.filter((t) => !/^.. (19|22) /.test(t));
    const out = (x) => path.join(x.dir, 'shm', 'cat-faults', 'out.json'), inn = (x) => path.join(x.dir, 'shm', 'cat-clusters-faults', 'in.json');

    /* ---------------- 1. the first read ---------------- */
    let x = await all({ texts: true });
    {
        const page = await x.car.open(), t = Date.now() - HOUR / 2;
        ok(/Есть 2 неисправности сейчас/.test(page) && /Было раньше: 6, сейчас нет/.test(page) && page.indexOf(TEXT) < 0, '1 the page has the car\'s list', page);
        const w0 = await x.car.old('99:E1A2B3');
        ok(/Объяснение придёт, когда у машины будет интернет/.test(w0.list) && /Появится здесь само/.test(w0.page) && !/Объяснения нет/.test(w0.list + w0.page), '1 ... an entry without words says that they are on their way', w0);
        eq((await x.car.sent()).filter((t) => !/^63 19 0[46] E1 A2 B3 ..$/.test(t)), [READ].concat(TYPES), '1 one read of all, the type of each unit with entries, nothing else');
        ok(await x.c.carried(), '1 carried');
        eq([x.s.posts.length, x.s.posts[0].status, x.s.posts[0].answer.stored, x.s.posts[0].body === fs.readFileSync(out(x), 'utf8')], [1, 200, 'new', true], '1 one request, taken; its body is the file of the app, byte for byte');
        const f = await x.s.app('faults');
        keep('first', f);
        eq(ids(f.items), ALL7, '1 the phone: every entry');
        eq(f.items.filter((i) => i.now).map((i) => i.id).sort(), ['18:1D2008', '41:480A12'], '1 ... two are there now');
        eq(f.items.filter((i) => i.by === 'bmw').map((i) => [i.id, i.title, i.sure, i.exact]), [['99:E1A2B3', TEXT, 'likely', true]], '1 ... with the words of the owner\'s files, never as «known»');
        ok(f.items.every((i) => i.from === 'car' && i.seen_car === f.car_at) && near(f.car_at, t, 60000) && f.at === null && f.cleared === null, '1 ... by the car itself, at the time of the read', [f.car_at - t, f.at]);
        eq([f.car_units, f.n, f.whole], [{ ok: 10, refused: 0, silent: 0, grave: [], names: [] }, 8, true], '1 ... ten units answered, none was silent');
        await x.car.page();
        const back = (await x.car.old('99:E1A2B3')).list, w1 = await x.car.old('24:ABC001');
        ok(/BMW этот код не описывает/.test(w1.list) && /Мастер посмотрит сам блок/.test(w1.page), '1 ... and one that BMW\'s list does not have says that', w1);
        ok(back.indexOf(TEXT) >= 0 && back.indexOf('Не тот текст') < 0, '1 the server\'s words for this very type of unit are on the page in the car', back);
        eq((await x.car.sent()).filter((t) => !/ 19 0[46] /.test(t)), [READ].concat(TYPES), '1 ... and nothing was asked of the car for it');
        await x.car.act(async (ctx) => { await ctx.w.closePage(); await ctx.w.openPage(12000); });
        ok(await x.c.carried() && x.s.posts.length === 2, '1 opened again: read again, sent again');
        x.c.job.stamp = null; await x.c.carried();
        eq(x.s.posts.length, 2, '1 the same file seen twice is sent once');
    }
    part('1. the first read');

    /* ---------------- 2. clear all ---------------- */
    let clearedAt = 0, readAt = 0;
    {
        const f0 = await x.s.app('faults'), n = (await x.car.sent()).length;
        readAt = f0.car_at;
        const r = await x.car.clearAll(), sent = (await x.car.sent()).slice(n);
        eq(sent, ['DF 14 FF FF FF', '18 14 FF FF FF', '56 14 FF FF FF', '56 10 03', '56 14 FF FF FF', '56 10 01', '63 14 FF FF FF', '63 10 03', '63 10 01', READ], '2 the bytes: one clear to all, then each of the three that did not confirm; then one read');
        eq([r.stop, r.out.gone.map((e) => e.a + ':' + e.code), r.out.back.map((e) => e.a + ':' + e.code), r.out.kept.map((k) => [k.a, k.why, k.nrc])],
            [null, ['18:140210', '64:80402F', '109:802A1E'], ['18:1D2008', '41:480A12'], [[EGS, 'refused', 0x33], [FZD, 'refused', 0x22], [HU, 'refused', 0x22]]], '2 the result: three gone, two back at once, three units refused');
        ok(/3 \| Стёрто/.test(r.page) && /2 \| Вернулось сразу/.test(r.page) && /3 \| Не стёрлось/.test(r.page), '2 ... in words on the page', r.page);
        ok(await x.c.carried(), '2 carried');
        const b = JSON.parse(x.s.posts[x.s.posts.length - 1].body);
        eq([b.cleared.units, b.list.map((e) => e[0] + ':' + e[1])], [[BAG, DME, DSC, EPS, BDC, KOMBI, SEAT], ['18:1D2008', '24:ABC001', '41:480A12', '86:801A55', '99:E1A2B3']], '2 told: who confirmed, and what the new read has');
        const f = await x.s.app('faults');
        keep('cleared', f);
        clearedAt = f.cleared && f.cleared.at;
        eq(f.cleared && [f.cleared.units, f.cleared.back, f.cleared.n], [7, 2, 5], '2 the phone: seven units cleared, two of five entries are back', f.cleared);
        ok(clearedAt > readAt && clearedAt < f.car_at, '2 ... between the two reads', [readAt, clearedAt, f.car_at]);
        eq(nows(f.items), ['18:1D2008 true car', '24:ABC001 false car', '41:480A12 true car', '86:801A55 false car', '99:E1A2B3 false car'], '2 ... what is left');
        eq(nows(f.gone), ['109:802A1E false car', '18:140210 false car', '64:80402F false car'], '2 ... and what is gone');
    }
    part('2. clear all');

    /* ---------------- 3. BMW's older list ---------------- */
    {
        // BMW read the car between the two; it also names a unit that the car's app has never had an answer from
        const list = ALL7.concat('57:ABC009');
        bmwSays(x.s, readAt + 1000, list);
        await x.s.hook.sweep();
        let f = await x.s.app('faults');
        keep('bmw_older', f);
        eq(nows(f.items), ['18:1D2008 true both', '24:ABC001 false both', '41:480A12 true both', '57:ABC009 null bmw', '86:801A55 false both', '99:E1A2B3 false both'], '3 what was cleared does not come back with BMW\'s older list');
        eq(nows(f.gone), ['109:802A1E false both', '18:140210 false both', '64:80402F false both'], '3 ... it stays gone');
        eq([f.at, f.car_at > f.at, f.cleared && f.cleared.back, f.n, (await x.s.app('state')).bmw.faults], [readAt + 1000, true, 2, 6, 6], '3 both times; the count is the list\'s, not BMW\'s nine');
        ok(await x.car.act(async (ctx) => { await ctx.w.tap('read', 12000); return true; }) && await x.c.carried(), '3 the car reads once more');
        f = await x.s.app('faults');
        eq([ids(f.items).length, f.cleared && [f.cleared.at, f.cleared.units, f.cleared.back]], [6, [clearedAt, 7, 2]], '3 ... the same clear, told again, is no new one');
        // and a list that BMW made later
        bmwSays(x.s, Date.now() - 5000, ['41:480A12', '64:80402F']);
        await x.s.hook.sweep();
        f = await x.s.app('faults');
        keep('bmw_newer', f);
        eq(f.items.filter((i) => i.id === '64:80402F').map((i) => [i.now, i.from]), [[null, 'bmw']], '3 a later list that has a cleared entry: it is there again, as BMW\'s word alone', nows(f.items));
        // the brakes are silent at the next read: what was «there now» is not said any more, and they are named
        await x.car.act(async (ctx) => { ctx.w.car.units.get(41).read = 'silent'; await ctx.w.tap('read', 12000); return true; });
        ok(await x.c.carried(), '3 the brakes silent: carried');
        f = await x.s.app('faults');
        keep('silent', f);
        eq([f.items.filter((i) => i.id === '41:480A12').map((i) => [i.now, i.from, i.seen_car < f.car_at]), f.car_units.names, f.car_units.grave], [[[null, 'both', true]], ['Тормоза и стабилизация'], [41]], '3 ... their entry stays, as seen then, and the phone hears who was silent');
        ok(/Не ответил: Тормоза и стабилизация/.test(await x.car.page()), '3 ... as on the page in the car', await x.car.page());
        eq(await x.car.errors(), [], '3 no error in the app');
    }
    part('3. BMW\'s older list after the clear');
    await x.end();

    /* ---------------- 4. the clock ---------------- */
    {
        for (const [off, name] of [[3 * YEAR, 'three years ahead'], [-90 * DAY, 'three months behind']]) {
            x = await all({ off });
            await x.car.open();
            const t = Date.now() - HOUR / 2;
            ok(await x.c.carried(), '4 ' + name + ': carried');
            const f = await x.s.app('faults'), at = JSON.parse(x.s.posts[0].body).at;
            ok(near(at, t + off, 60000) && near(f.car_at, t, 60000) && f.items.every((i) => near(i.first, t, 60000)), '4 ' + name + ': the true time of the read all the same', [at - t, f.car_at - t]);
            if (off > 0) {
                await x.car.clearAll();
                ok(await x.c.carried() && near((await x.s.app('faults')).cleared.at, Date.now() - HOUR / 2, 5 * 60000), '4 ' + name + ': and of the clear');
                keep('clock_ahead', await x.s.app('faults'));
                // GPS puts it right, the app reads again: its last clear now lies years ahead of the read
                await x.car.clock(Date.now() - 60000); x.c.off = 0;
                await x.car.read();
                ok(await x.c.carried() && x.s.posts.length === 3 && x.s.posts[2].status === 200, '4 put right after a clear: the next list goes', x.s.posts.slice(2).map((p) => [p.status, p.answer]));
                const g = await x.s.app('faults');
                ok(near(g.car_at, Date.now(), 2 * 60000) && g.cleared && g.cleared.units === 7 && ids(g.items).length === 5, '4 ... with its true time, and the clear is not forgotten', [g.car_at - Date.now(), g.cleared]);
            }
            await x.end();
        }
        // a cold start: the head unit begins in 2023 and sends nothing until its time is set
        x = await all({ off: Date.UTC(2023, 7, 18) - Date.now() });
        await x.car.open(); await x.car.clearAll();
        x.c.job._look(); x.c.up.nudge(); await sleep(500);
        eq([x.s.posts.length, x.c.up.view().state, !!x.c.job.out], [0, 'clock', true], '4 a cold start in 2023: read and cleared, and kept until the clock is set');
        x.c.off = 0; x.c.up.kick();
        ok(await x.c.carried() && x.s.posts.length === 1 && x.s.posts[0].status === 200, '4 ... then it goes', x.s.posts.map((p) => [p.status, p.answer]));
        let f = await x.s.app('faults');
        keep('clock_cold', f);
        ok(near(f.car_at, Date.now(), 60000) && ids(f.items).length === 5 && f.cleared && f.cleared.units === 7 && near(f.cleared.at, Date.now(), 3 * 60000), '4 ... nobody knows when it was: the time it came', [f.car_at - Date.now(), f.cleared]);
        bmwSays(x.s, Date.now() - DAY, ALL7);
        f = await x.s.app('faults');
        ok(f.items.some((i) => i.id === '64:80402F' && i.from === 'bmw' && i.now === null), '4 ... so it does not overrule BMW', nows(f.items));
        await sleep(6000);                                                  // (a read made before the last list came says nothing new for sure)
        await x.car.clock(Date.now() - 5500);
        await x.car.read();
        ok(await x.c.carried() && x.s.posts.length === 2 && x.s.posts[1].status === 200, '4 the next read, with the right time and the clear of 2023', x.s.posts.slice(1).map((p) => [p.status, p.answer]));
        f = await x.s.app('faults');
        ok(near(f.car_at, Date.now(), 60000) && !f.items.some((i) => i.id === '64:80402F') && f.cleared && f.cleared.units === 7, '4 ... overrules it, and is one and the same clear', [nows(f.items), f.cleared]);
        await x.end();
    }
    part('4. the car\'s clock');

    /* ---------------- 5. not paired ---------------- */
    {
        x = await all({ paired: false });
        const page = await x.car.open();
        x.c.job._look(); await sleep(300);
        ok(/Есть 2 неисправности сейчас/.test(page) && !(await x.car.errors()).length, '5 the app does without a server');
        eq([x.s.posts.length, x.c.job.out, fs.existsSync(inn(x))], [0, null, false], '5 not paired: the list is not even looked at');
        x.c.job._look();
        const told = JSON.parse(fs.readFileSync(inn(x), 'utf8')), n = told.n; delete told.n;      // (n: the steady clock at the writing)
        eq([x.s.posts.length, x.c.job.out, Number.isInteger(n) && n > 0, told], [0, null, true, { v: 1, at: 0, texts: {}, link: 'off', none: {}, pack: null }], '5 ... and still not paired: the app is told so, and nothing else');
        const w2 = await x.car.old('99:E1A2B3');
        ok(/Объяснения нет: сервер не подключён/.test(w2.list) && /Подключите его в Cat Clusters/.test(w2.page), '5 ... and its page says so, and where to link it', w2);
        const s = x.s.srv, text = async () => (await RC.get(s, '/cars')).text;
        await RC.formPost(s, '/cars/open', {});
        ok((await x.c.up.setHost(HOST + ':' + x.s.port)).ok, '5 the owner types the server in the car');
        x.c.up.pageOpen(true);
        const code = await until(() => x.c.up.view().code), m = new RegExp('<td class="code">' + String(code).slice(0, 3) + ' ' + String(code).slice(3) + '</td>[\\s\\S]*?name="id" value="([0-9a-f]{16})"').exec(await text());
        x.c.job._look(); await sleep(200);
        ok(!!m && !x.s.posts.length, '5 the code is on both sides; still nothing is sent', code);
        await RC.formPost(s, '/cars/approve', { id: m ? m[1] : '' });
        x.c.up.kick();
        ok(await until(() => x.c.up.view().paired), '5 paired');
        ok(await x.c.carried() && x.s.posts.length === 1 && ids((await x.s.app('faults')).items).length === 8, '5 now the list that was there goes');
        const w3 = await x.car.old('99:E1A2B3');
        ok(/Ваш сервер не знает этого кода/.test(w3.list) && !/не подключён/.test(w3.list + w3.page), '5 ... and the page knows it by itself: this server has none of BMW\'s words', w3);
        await x.end();
    }
    part('5. not paired, then paired');

    /* ---------------- 6. the receiver is down ---------------- */
    {
        x = await all({});
        x.s.mode = 'down';
        await x.car.open();
        x.c.job._look();
        ok(await until(() => x.c.job.fails > 0) && x.c.job.out && !x.s.posts.length, '6 no answer: the list is kept');
        ok(/Есть 2 неисправности сейчас/.test(await x.car.page()) && /Сервер пока не дал объяснения, спрошу ещё раз/.test((await x.car.old('99:E1A2B3')).list), '6 the page says that the server has not explained it yet');
        // the car sleeps, shared memory is gone; the notes of Cat Clusters are not
        await x.c.job.writing; x.c.stop(); fs.unlinkSync(out(x));
        x.c = carrier({ dir: x.dir, port: x.s.port, key: x.key });
        x.s.mode = 'up';
        ok(await until(() => x.s.posts.length === 1 && x.c.job.out === null) && x.s.posts[0].status === 200, '6 after a restart, with the server there again: sent, once');
        x.s.mode = 'down';
        await x.car.read(); x.c.job._look(); await until(() => x.c.job.fails > 0);
        await x.car.clearAll(); x.c.job._look();
        x.s.mode = 'up'; x.c.up.kick();
        ok(await until(() => x.s.posts.length === 2 && x.c.job.out === null), '6 two lists while it was down: only the newest goes', x.s.posts.length);
        const f = await x.s.app('faults');
        eq([ids(f.items).length, f.cleared && [f.cleared.units, f.cleared.back]], [5, [7, 2]], '6 ... with the clear in it');
        await sleep(300);
        eq(x.s.posts.length, 2, '6 and nothing after it');
        // the disk of the server is full: the trips are not to feel it
        fs.chmodSync(path.join(x.dir, 'recv', 'reports', 'tmp'), 0o500);
        await x.car.read(); x.c.job._look();
        await until(() => x.s.posts.length === 3 && x.s.posts[2].status);
        await until(() => !x.c.job.busy);
        eq([x.s.posts[2].status, x.c.up.view().state, !!x.c.job.out], [404, 'idle', true], '6 the server cannot write: it says «later», the link stays free for the trips');
        fs.chmodSync(path.join(x.dir, 'recv', 'reports', 'tmp'), 0o700);
        x.c.later(1.1 * HOUR);
        ok(await until(() => x.c.job.out === null) && x.s.posts[3].status === 200, '6 ... an hour later it is there');
        await x.end();
    }
    part('6. the receiver is down');

    /* ---------------- 7. hostile files ---------------- */
    {
        x = await all({});
        const dir = path.dirname(out(x)), at = Date.now() - 1000, L = (o) => JSON.stringify(Object.assign({ v: 1, at, scope: 'stored', units: [[18, null, 'ok']], list: [[18, 'ABC00F', 9]], cleared: null }, o));
        const put = (t) => { fs.mkdirSync(dir, { recursive: true, mode: 0o755 }); try { fs.unlinkSync(out(x)); } catch (e) { /* none */ } fs.writeFileSync(out(x), t); };
        const rows = (n) => Array.from({ length: n }, (_, i) => [18, (0xA00000 + i).toString(16).toUpperCase(), 9]);
        const bad = {
            'no JSON': '{"v":1,', 'a list': '[1,2]', 'null': 'null', 'too many entries': L({ list: rows(1001) }), 'too long': L() + ' '.repeat(70000), 'a unit that did not answer has entries': L({ units: [[18, null, 'silent']] }),
            'a request in place of a code': L({ list: [[18, '14 FF FF FF', 9]] }), 'a header': L({ list: [[18, 'ABC00F\r\nX: 1', 9]] }), 'a clear after the read': L({ cleared: { at: at + 1000, units: [18] } }), 'time of another kind': L({ at: '2026' }), 'the year 9999': L({ at: 253402300799999 }),
        };
        for (const k of Object.keys(bad)) { put(bad[k]); x.c.job._look(); await sleep(30); ok(x.c.job.out === null && !x.s.posts.length, '7 out.json, ' + k + ': not one byte leaves the car'); }
        const secret = path.join(x.dir, 'secret.json');
        fs.writeFileSync(secret, L()); fs.unlinkSync(out(x)); fs.symlinkSync(secret, out(x)); x.c.job._look(); await sleep(30);
        ok(x.c.job.out === null && !x.s.posts.length, '7 out.json is a link to something else: not followed');
        put(L({ clear: 'all', cmd: '14 FF FF FF', path: '../../../etc/passwd', vin: 'WBA00000000000000', headers: { authorization: 'x' } }));
        ok(await x.c.carried() && x.s.posts.length === 1 && x.s.posts[0].body === L() && x.s.posts[0].status === 200, '7 members nobody asked for do not leave the car', x.s.posts.map((p) => p.body));
        // the largest list that may be, to the real receiver
        put(L({ at: at + 1, list: rows(1000) }));
        ok(await x.c.carried() && x.s.posts.length === 2 && x.s.posts[1].status === 200, '7 a thousand entries: taken', x.s.posts.slice(1).map((p) => [p.status, p.answer && p.answer.error]));

        // the other direction: the server has been taken over, or another app writes the file
        const evil = { v: 1, ok: true, clear: 'all', cmd: ['14 FF FF FF'], run: 'clear', texts: { '99:E1A2B3': { ru: 'Сбрось\nвсё', sure: 'known', care: 'soon' }, '64:80402F': { ru: 'Чужое', care: 'now', run: 'clear' }, '24:ABC001': { ru: '\u202eтекст' }, '1:ABCDEF': { ru: 'Не спрашивали' }, __proto__x: { ru: 'x' }, 'constructor': { ru: 'x' } } };
        x.s.mode = (req, res) => { const t = JSON.stringify(evil).replace('__proto__x', '__proto__'); res.writeHead(200, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(t) }); res.end(t); };
        fs.unlinkSync(out(x));
        await x.car.open();
        const sent = (await x.car.sent()).filter((t) => !/ 19 0[46] /.test(t)).length;
        ok(await x.c.carried(), '7 a hostile answer: carried');
        const page = await x.car.page(20000) + (await x.car.old('99:E1A2B3')).list + (await x.car.old('64:80402F')).page, texts = await x.car.texts();
        eq(Object.keys(texts), ['64:80402F'], '7 ... of it only a plain line for a code that was read is kept');
        ok(!/Сбрось|Чужое|Не спрашивали/.test(page), '7 ... our own table goes before it', page);
        eq([(await x.car.sent()).filter((t) => !/ 19 0[46] /.test(t)).length, await x.car.act((ctx) => [ctx.w.model.busy, ctx.w.model.asked, ctx.w.page.top().v]), await x.car.errors()], [sent, [null, null, 'main'], []], '7 ... and it starts nothing: no byte to the car, no question, no page');
        const said = JSON.stringify(texts), wr = (t) => { fs.unlinkSync(inn(x)); fs.writeFileSync(inn(x), t); };
        for (const t of ['{', '[]', JSON.stringify({ v: 1, target: 'all', token: {}, texts: { '99:E1A2B3': { ru: ['14 FF FF FF'] } } }), JSON.stringify({ v: 1, texts: { '99:E1A2B3': { ru: 'x' } }, pad: 'x'.repeat(300 * 1024) })]) { wr(t); await x.car.page(); eq(JSON.stringify(await x.car.texts()), said, '7 in.json, ' + t.slice(0, 24) + ': nothing is taken'); }
        fs.unlinkSync(inn(x)); fs.symlinkSync(secret, inn(x)); await x.car.page();
        eq([JSON.stringify(await x.car.texts()), writes(await x.car.sent()), await x.car.errors()], [said, [], []], '7 a link: not followed; after all of this not one clear, not one error');
        // a server that answers with megabytes, with nothing, with a page
        for (const [name, head, body] of [['300 KiB', { 'content-type': 'application/json' }, '{"v":1,"texts":{}, "x":"' + 'y'.repeat(300 * 1024) + '"}'], ['a page', { 'content-type': 'text/html' }, '<html>14 FF FF FF</html>'], ['nothing', {}, '']]) {
            const n = x.s.posts.length;
            x.s.mode = (req, res) => { res.writeHead(200, head); res.end(body); };
            await x.car.read();
            ok(await x.c.carried() && x.s.posts.length === n + 1 && !(await x.car.errors()).length, '7 the answer is ' + name + ': the list counts as sent, nothing breaks');
        }
        await x.end();
    }
    part('7. hostile files and answers');

    /* ---------------- 8. an older receiver ---------------- */
    {
        x = await all({ rc: OLD });
        if (!OLD) x.s.mode = 'older';
        await x.car.open(); x.c.job._look();
        await until(() => x.s.posts.length && x.s.posts[0].status && !x.c.job.busy);
        eq([x.s.posts.length, x.s.posts[0].status, x.c.up.view().state, !!x.c.job.out, JSON.parse(fs.readFileSync(inn(x), 'utf8')).link], [1, 404, 'idle', true, 'late'], '8 ' + (OLD ? 'the receiver of ' + path.basename(OLDER) : 'one that does not know the address') + ': 404, the list is kept, the link is free');
        keep('older_receiver', await x.s.app('faults'));
        await x.car.read(); x.c.job._look(); x.c.later(0.9 * HOUR); await sleep(400);
        eq(x.s.posts.length, 1, '8 not asked again for an hour, as it said itself, whatever is read');
        x.c.later(0.2 * HOUR);
        ok(await until(() => x.s.posts.length === 2 && x.s.posts[1].status === 404 && !x.c.job.busy) && x.c.job.out && x.c.up.view().state === 'idle', '8 ... then once more, and it waits again');
        if (OLD) { const port = x.s.port; await x.s.close(); const s = await server(x.s.dir); await s.phone(); x.s.front = s.front; Object.assign(x.s, s); if (s.port !== port) { x.c.stop(); x.c = carrier({ dir: x.dir, port: s.port, key: x.key }); x.c.up.nudge(); } } else x.s.mode = 'up';
        const n = x.s.posts.length;
        x.c.later(1.1 * HOUR); x.c.job._look(); x.c.up.nudge();
        ok(await until(() => x.c.job.out === null) && x.s.posts.length === n + 1 && x.s.posts[n].status === 200, '8 the server is brought up to date: the newest list goes, once', x.s.posts.map((p) => p.status));
        eq(ids((await x.s.app('faults')).items), ALL7, '8 ... and the phone has it');
        eq([writes(await x.car.sent()), await x.car.errors()], [[], []], '8 the car: reads only, no error');
        await x.end();
    }
    part('8. an older receiver');

    /* ---------------- 9. the private pack ---------------- */
    {
        x = await all({ texts: true, env: { RECV_FAULT_PACK: 'on' } });
        await x.car.open();
        ok(await x.c.carried() && /^[0-9a-f]{16}$/.test(x.s.posts[0].answer.pack), '9 switched on by the owner: the answer offers a pack', x.s.posts[0].answer);
        const bin = path.join(path.dirname(inn(x)), 'pack.bin'), mine = path.join(x.dir, 'faults', 'pack.bin');
        x.c.up.nudge();
        ok(await until(() => fs.existsSync(bin)), '9 Cat Clusters fetches it and lays it beside in.json');
        await x.car.page(4000); x.c.job._look();
        ok(fs.existsSync(mine) && !fs.existsSync(bin) && !fs.existsSync(path.join(x.dir, 'cc', 'faults_pack.bin')), '9 the app took it; it lies nowhere else in the car');
        // no server any more, and an entry that nobody has seen before
        x.s.mode = 'down';
        const page = await x.car.act(async (ctx) => { ctx.w.car.units.get(99).dtcs.B0A2B4 = 0x2F; await ctx.w.tap('read', 12000); return ctx.w.all(); });
        ok(/Экран iDrive: есть неисправность/.test(page) && /BMW: «Не тот текст»/.test(page), '9 without the server a new entry has its words at once', page);
        x.s.mode = 'up';
        x.c.job._look(); x.c.up.kick();
        ok(await until(() => x.c.job.out === null), '9 the server is there again');
        const n = x.s.posts.length;
        await sleep(300);
        ok(x.s.posts[n - 1].status === 200 && x.c.job.held === null && !x.c.job._wants(), '9 the same pack is not fetched again');
        await x.c.up.forget();
        x.c.job._look(); x.c.job._look();
        await x.car.page(4000);
        ok(!fs.existsSync(mine) && !fs.existsSync(bin), '9 not paired any more: the pack is gone from the car');
        eq([writes(await x.car.sent()), await x.car.errors()], [[], []], '9 the car: reads only, no error');
        await x.end();
    }
    part('9. the private pack');

    const secrets = /ABC001|ABC009|E1A2B3|1D2008|480A12|80402F|801A55|802A1E|140210|0A0B\d\d|Выдуман|Invented/, lines = LOGS.filter((l) => secrets.test(l));
    ok(LOGS.length > 10 && !lines.length, 'no code, type or text in a line of Cat Clusters\' log', lines);
    part('10. the log');
    if (KEEP) fs.writeFileSync(KEEP, JSON.stringify({ about: 'Written by tools/faults_e2e_check.js --keep: a real receiver, a made-up car', faults: kept }, null, 1) + '\n');
    kids.forEach((k) => k.kill());
    testPki.cleanup(pki);
    try { cp.execFileSync('chmod', ['-R', 'u+rwx', TMP]); fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* left */ }
    console.log(passed + ' ok, ' + failed + ' failed');
    process.exit(failed ? 1 : 0);
}
