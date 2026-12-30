'use strict';
/**
 * user_dash_check.js - the own dashboards in the car (0.40.0): shared/user_dash.js, shared/dash_job.js, what shared/hud.js does with
 * them, and (Node 20 or later) one document's whole way from a real receiver to the played renderer.
 *
 *   node tools/user_dash_check.js [--verbose]
 *
 * The real cluster engine on a virtual clock with a stand-in cluster-render (tools/dash_engine.js), a real folder on the disk, made-up
 * documents. One line per check ("ok", "FAIL", "skip"), exit 1 on any failure. Numbers in the lines are the rows:
 *
 *   1  nobody without own dashboards sees or pays anything
 *   2  what a file goes through when it comes: new, refused with a code, no room, twelve at most; 1,000 random files
 *   3  the first show: only parked, .loading on the card before the first byte to the renderer, the demo drive with a warning in the
 *      plate, «Вернуть», 60 s, the lever leaving P in the middle of it
 *   4  what fails a trial, one at a time, and what is there afterwards
 *   5  the app dying at each step of it, a clean end, an older app meeting a saved id
 *   6  a good one: while driving, by drive mode, a loss of the renderer, a speed that stops coming, thrown while drawing
 *   7  a newer version of the one shown, one deleted on the site
 *   8  the power cut at every single write of every step
 *   9  the job: when it asks, what each answer means, wrong bytes, its place among the link's other jobs
 *  10  limits: the memory of twelve, the length of a question
 *  11  the whole way with a real receiver on 127.0.0.1
 *  13  a BMW message in a trial: its demo drive goes on after it and ends with the trial (0.45.2)
 *  12  the little pictures in the documents (shared/page_dash.js unpacks them itself): each kind of PNG, and the hostile ones
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const DE = require('./dash_engine')();
const { clock, engine, SHARED } = DE;
const UserDash = require(path.join(SHARED, 'user_dash.js'));
const DashJob = require(path.join(SHARED, 'dash_job.js'));
const D = require(path.join(SHARED, 'dash'));

const VERBOSE = process.argv.indexOf('--verbose') >= 0, J = JSON.stringify;
let failed = 0, passed = 0, skipped = 0;
function ok(cond, what, why) {
    if (cond) { passed++; console.log('ok   ' + what + (VERBOSE && why ? ': ' + why : '')); } else { failed++; console.log('FAIL ' + what + (why ? ': ' + String(why).slice(0, 600) : '')); }
    return !!cond;
}
const skip = (what, why) => { skipped++; console.log('skip ' + what + ': ' + why); };
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const same = (a, b) => J(a) === J(b);

/* ---------------- documents, files, folders ---------------- */
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'user_dash_check-'));
const rmTree = (p) => { let st; try { st = fs.lstatSync(p); } catch (e) { return; } if (st.isDirectory()) { fs.readdirSync(p).forEach((f) => rmTree(path.join(p, f))); fs.rmdirSync(p); } else fs.unlinkSync(p); };
process.on('exit', () => { try { rmTree(TMP); } catch (e) { /* gone */ } });
let folders = 0;
const folder = () => { const d = path.join(TMP, 'd' + (++folders)); fs.mkdirSync(d); return d; };
const copyDir = (from) => { const to = folder(); const go = (a, b) => fs.readdirSync(a).forEach((f) => { const x = path.join(a, f), y = path.join(b, f); if (fs.statSync(x).isDirectory()) { fs.mkdirSync(y); go(x, y); } else fs.writeFileSync(y, fs.readFileSync(x)); }); go(from, to); return to; };
const files = (dir) => { try { return fs.readdirSync(path.join(dir, 'dash')).sort(); } catch (e) { return null; } };
/** A good document; over: keys over it. */
function doc(id, rev, over) {
    const d = D.blank(id);
    d.rev = rev; d.name = 'Проба ' + id.slice(2, 4) + rev;
    d.elements.push({ id: 'rev', type: 'bar', src: 'rpm', x: 480, y: 440, w: 960, h: 12, min: 0, max: 7000 });
    d.elements.push({ id: 'gear', type: 'text', x: 1400, y: 200, w: 168, h: 86, text: '{gear}', font: { face: 'calmgear', px: 110 }, align: 'center' });
    return Object.assign(d, over);
}
/** The document as the server would hand it out: { x (its line in the list), body }. */
function file(d) { const body = Buffer.from(typeof d === 'string' ? d : J(d)); return { x: { id: d.id || 'u_aaaaaa', rev: d.rev || 1, sha: sha(body), bytes: body.length, name: d.name || '?', need: [] }, body }; }

/* ---------------- a car ---------------- */
const V2 = 'de.bmw.infotainment.vehicle.Vehicle2', VC = 'de.bmw.infrastructure.VehicleCondition';
let sent = null;                     // (client, bytes) of the engine now, when a check looks at them
/** An app's run: the store on `dir` (its data folder) and the cluster's engine over it. */
async function car(o) {
    o = o || {};
    const dir = o.dir || folder(), logs = [], log = {};
    ['info', 'warn', 'error', 'debug'].forEach((l) => { log[l] = (t) => logs.push(l + ' ' + t); });
    const ud = new UserDash({ dataDir: dir, version: o.version || '0.40.0', log, fs: o.fs });
    ud.open();
    const E = await engine({ values: Object.assign({ c_hudLayout: 'gt3' }, o.values), dash: ud, sent: (c, m) => { if (sent) sent(c, m); } });
    ud.attach(E.h);
    const C = { ud, E, h: E.h, dir, logs, store: E.store };
    C.h.demo.real.live.stage = o.lever || 'P';
    C.speed = (kmh) => E.signals.feed(V2, 'statusCarSpeed2', { speedVehicleCentreOfGravity: kmh === null ? 65535 : Math.round(kmh / 0.015625) });
    /** The car at that speed for ms, a sample every 50 ms (what the F40 sends). */
    C.go = async (kmh, ms) => { for (let t = 0; t < ms; t += 50) { C.speed(kmh); await clock.tick(50); } await ud.io; };
    C.wait = async (ms) => { await clock.tick(ms); await ud.io; await clock.tick(0); };
    /** That much later at once: every timer fires once (a day at 20 Hz is not worth waiting for). */
    C.later = async (ms) => { clock.at(Date.now() + ms); await C.wait(1100); };
    C.vehicle = async (n, ms) => { E.signals.feed(VC, 'VehicleCondition', { statusConditionVehicle: n }); await C.wait(ms || 100); };
    C.up = () => C.h.activeName;
    C.take = async (d) => { const f = file(d), r = await ud.take(f.x, f.body); await ud.io; return r; };
    /** The renderer goes away under every connection (cluster_render_client.js, the socket's close); late: the connections hear of it one
     *  after another, the first one last, as the sockets' closes come in a car. */
    C.lose = async (late) => {
        const cs = C.h.clients.slice(), shut = (c) => { c.sock = null; c.ready = false; c.quarantined = false; c.connected = false; };
        if (late) { for (const c of cs.slice().reverse()) { shut(c); c.emit('disconnected'); await clock.tick(5); } } else { cs.forEach(shut); cs.forEach((c) => c.emit('disconnected')); }
        C.kept = cs.reduce((a, c) => a + Array.from(c.layers.values()).filter((l) => l.op !== 'asset' && !/asset/.test(String(l.kind || (l.msg && l.msg.op)))).length, 0);
        await clock.tick(1000);
        cs.forEach((c) => c._open());
        await C.wait(300);
    };
    C.stop = (code) => { ud.stop(code || 0); E.stop(); };
    C.item = (id) => ud.view().items.find((i) => i.id === id) || null;
    if (o.speed !== null) C.speed(0);
    await clock.tick(50);
    return C;
}
/** The same card, another run of the app; how the last one ended: 0 clean, 1 an uncaught error, undefined: killed. */
async function again(C, end, o) { if (end === undefined) { C.E.stop(); clearInterval(C.ud.timer); clearTimeout(C.ud.markT); C.ud.timer = null; } else C.stop(end); return car(Object.assign({ dir: C.dir, values: C.store.values }, o)); }
/** The trial's 60 s are nearly over: the rest of them, and what follows. (The whole minute is waited for in rows 3, 4 and 7.) */
const pass = async (C) => { if (C.ud.trial) C.ud.trial.up = UserDash.TRIAL_MS - 100; await C.wait(600); };
const good = async (C, d, key) => { const r = await C.take(d); C.ud.choose(key || 'hudLayout', d.id); await C.wait(300); await pass(C); return r; };

/** An fs whose power goes at the n-th change of the disk (0: never); a write under way leaves half of it. calls: the changes so far. */
function cutFs(n) {
    const f = Object.create(fs), st = { calls: 0, dead: false };
    const gone = () => Object.assign(new Error('the power is gone'), { code: 'EIO' });
    const hit = () => { if (st.dead) return true; if (++st.calls === n) { st.dead = true; return true; } return false; };
    ['mkdir', 'open', 'write', 'fsync', 'rename', 'unlink', 'close'].forEach((k) => {
        const sync = fs[k + 'Sync'];
        const run = (a) => {
            const reads = k === 'open' && /^r$|^undefined$/.test(String(a[1])), was = st.dead;
            if (reads ? st.dead : hit()) {
                if (k === 'close') { try { sync(a[0]); } catch (e) { /* gone */ } }
                if (k === 'write' && !was) { try { fs.writeSync(a[0], a[1], a[2] || 0, Math.floor((a[3] || a[1].length) / 2)); } catch (e) { /* gone */ } }
                throw gone();
            }
            return sync.apply(fs, a);
        };
        f[k + 'Sync'] = (...a) => run(a);
        f[k] = (...a) => { const cb = a.pop(); let r, e = null; try { r = run(a); } catch (x) { e = x; } setImmediate(() => cb(e, r)); };
    });
    f.st = st;
    return f;
}

/* ---------------------------------------------------------------- the checks ---------------------------------------------------------------- */
const T = {};

T[1] = async () => {
    const C = await car();
    await C.wait(5000);
    ok(files(C.dir) === null && C.ud.timer === null && C.up() === 'gt3', '1 without a dashboard: no folder on the card, no timer, the theme as ever');
    ok(same(C.ud.view(), { items: [], news: null, full: false, checked: null, last: null, trial: null }) && same(C.ud.report(), { h: '', e: null }), '1 without a dashboard: nothing for the page, "none" for the site', J(C.ud.view()));
    C.store.set('c_hudLayout', 'u_nobody'); await C.wait(200);
    ok(C.up() === 'track' && C.h.setting('hudLayout') === 'track' && !C.E.errors().length, '1 an id nobody has is the setting\'s default theme', C.up());
    C.stop();
};

T[2] = async () => {
    const C = await car();
    ok(await C.take(doc('u_aaaaaa', 1)) === null && same(files(C.dir), ['state.json', 'u_aaaaaa.new.json']) && C.up() === 'gt3' && !C.ud.has('u_aaaaaa'), '2 a good file is stored as new and never drawn by itself', J(files(C.dir)));
    await C.wait(5000);
    ok(C.up() === 'gt3' && C.ud.view().news === 'Проба aa1' && C.item('u_aaaaaa').state === 'new', '2 five seconds on it still waits; the page has a line of it', J(C.ud.view()));
    C.ud.seen();
    ok(C.ud.view().news === null, '2 the line goes once he looked at the list');
    if (process.platform !== 'win32') ok((fs.statSync(path.join(C.dir, 'dash', 'u_aaaaaa.new.json')).mode & 0o777) === 0o600 && (fs.statSync(path.join(C.dir, 'dash')).mode & 0o777) === 0o700, '2 the files are the app\'s alone (0600 in 0700)');
    // what is refused: the code, nothing stored, and the same bytes never again
    const heavy = doc('u_bbbbbb', 1); for (let i = 0; i < 70; i++) heavy.elements.push({ id: 's' + i, type: 'shape', x: 100, y: 100, w: 20, h: 20, fill: '#101010' });
    const slow = doc('u_dddddd', 1); slow.elements.forEach((e) => { if (e.id === 'speed') { e.when = [{ mode: ['sport'] }]; } });
    const rows = [
        ['broken JSON', 'json', { x: Object.assign(file(doc('u_bbbbbb', 1)).x), body: Buffer.from('{"format":"catdash",') }],
        ['no speed that is always there', 'check', file(slow)],
        ['a newer format', 'v', file(doc('u_bbbbbb', 1, { v: 2 }))],
        ['a feature this app does not have', 'need', file(doc('u_bbbbbb', 1, { need: ['hologram'] }))],
        ['too many parts', 'elements', file(heavy)],
        ['another dashboard\'s number inside', 'check', { x: file(doc('u_bbbbbb', 2)).x, body: file(doc('u_bbbbbb', 3)).body }],
        ['an empty file', 'json', { x: file(doc('u_bbbbbb', 1)).x, body: Buffer.alloc(0) }],
        ['ten thousand lists in one another', 'json', { x: file(doc('u_bbbbbb', 1)).x, body: Buffer.from('['.repeat(10000) + ']'.repeat(10000)) }],
        ['a "__proto__"', 'json', { x: file(doc('u_bbbbbb', 1)).x, body: Buffer.from(J(doc('u_bbbbbb', 1)).replace('"rev"', '"__proto__":{"has":1},"rev"')) }],
    ];
    for (const [what, code, f] of rows) {
        const B = await car(), x = Object.assign({}, f.x, { sha: sha(f.body), bytes: f.body.length });
        const r = await B.ud.take(x, f.body); await B.ud.io;
        const it = B.ud.view().items[0], rep = B.ud.report();
        ok(r === code && it && it.state === 'refused' && it.code === code && !files(B.dir).some((n) => /\.(new|good)\./.test(n)) && B.ud.offer([x]).length === 0 && /^[a-z]{6}r\d+$/.test(rep.h) && rep.e === x.id.slice(2) + '.' + code,
            '2 ' + what + ': refused as "' + code + '", not stored, not fetched again, told to the site', J([r, it, rep]));
        B.stop();
    }
    // the refusals of the checker are this version's: a newer app looks again
    { const B = await car(); await B.take(doc('u_bbbbbb', 1, { v: 2 })); const x = file(doc('u_bbbbbb', 1, { v: 2 })).x;
        const N = await again(B, 0), M = await again(N, 0, { version: '0.41.0' });
        ok(N.ud !== M.ud && M.ud.offer([x]).length === 1 && N.logs.some((l) => /0 good, 0 new, 1 refused/.test(l)), '2 a "newer version needed" is looked at again by the next version of the app', J([N.logs, M.logs])); M.stop(); }
    // twelve
    { const B = await car(), all = []; for (let i = 0; i < 14; i++) all.push(file(doc('u_n' + String(1000 + i) + 'x', 1)));
        const want = B.ud.offer(all.map((f) => f.x)); for (const x of want) await B.ud.take(x, all.find((f) => f.x === x).body); await B.ud.io;
        ok(want.length === 12 && B.ud.items.size === 12 && B.ud.offer(all.map((f) => f.x)).length === 0, '2 twelve at most, whatever the list says', want.length + ' ' + B.ud.items.size); B.stop(); }
    // no room
    { const full = Object.create(fs), no = () => Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' }); let on = false;
        ['write', 'writeSync'].forEach((k) => { full[k] = (...a) => { if (!on) return fs[k](...a); if (k === 'write') { const cb = a.pop(); setImmediate(() => cb(no())); return undefined; } throw no(); }; });
        const B = await car({ fs: full }); await good(B, doc('u_aaaaaa', 1)); on = true;
        const f = file(doc('u_aaaaaa', 2)), r = await B.ud.take(f.x, f.body); await B.ud.io;
        ok(r === 'full' && B.ud.view().full && B.up() === 'u_aaaaaa' && B.ud.has('u_aaaaaa') && B.ud.report().e === 'aaaaaa.full' && B.ud.report().h === 'aaaaaar2', '2 no room: the old one stays and is drawn, «нет места» on the page and on the site', J([r, B.ud.report(), B.up()]));
        const g = file(doc('u_bbbbbb', 1)); ok(await B.ud.take(g.x, g.body) === 'full' && !B.ud.items.has('u_bbbbbb'), '2 no room for a first one: it is not in the list');
        on = false;
        ok(await B.ud.take(f.x, f.body) === null && B.ud.view().full && B.ud.report().e === 'bbbbbb.full', '2 room for one of the two: the word stays for the other', J(B.ud.report()));
        ok(await B.ud.take(g.x, g.body) === null && !B.ud.view().full && B.ud.report().e === null, '2 room again: stored, the word is gone', J(B.ud.report()));
        on = true; const c = file(doc('u_cccccc', 1)); await B.ud.take(c.x, c.body); const w = B.ud.view().full; B.ud.offer([f.x, g.x]);
        ok(w && !B.ud.view().full && B.ud.report().e === null, '2 the one without room deleted on the site: the word goes too', J(B.ud.report())); B.stop(); }
    C.stop();
};

/** 1,000 random files: on the card under every name, and from the server. */
T[2.5] = async () => {
    let seed = 7;
    const rnd = (n) => { seed = (seed * 48271) % 2147483647; return seed % n; };
    const base = [J(doc('u_aaaaaa', 1)), fs.readFileSync(path.join(__dirname, 'fixtures', 'dash', 'example.json'), 'utf8')];
    const odd = ['1e999', '-0', 'null', 'true', '""', '[]', '{}', '99999999999999999999', '"' + 'я'.repeat(300) + '"', '[[[[[[[[[[[[[[]]]]]]]]]]]]]]', '{"__proto__":1}', '"@accent"', '"#12345"', '-1', '1.5'];
    const make = (id) => {
        const k = rnd(7);
        if (k === 0) { const b = Buffer.alloc(rnd(3000)); for (let i = 0; i < b.length; i++) b[i] = rnd(256); return b; }
        let s = base[rnd(2)].replace(/"id":\s*"(u_aaaaaa|b_example)"/, '"id":"' + id + '"');
        if (k === 6) return Buffer.from(s);
        if (k === 1) return Buffer.from(s.slice(0, rnd(s.length)));
        if (k === 2) { const b = Buffer.from(s); for (let i = 0; i < 1 + rnd(8); i++) b[rnd(b.length)] = rnd(256); return b; }
        const vals = s.match(/:(?:"[^"]*"|-?[\d.]+|true|false)/g), at = vals[rnd(vals.length)];
        s = s.replace(at, ':' + odd[rnd(odd.length)]);
        if (k === 4) { const v2 = vals[rnd(vals.length)]; s = s.replace(v2, ':' + odd[rnd(odd.length)]); }
        if (k === 5) s = s.replace('{', '{"' + ['x', 'constructor', 'elements', 'need', 'v'][rnd(5)] + '":' + odd[rnd(odd.length)] + ',');
        return Buffer.from(s);
    };
    const t0 = clock.realNow(), bad = [];
    let drawn = 0, slowest = 0, taken = 0;
    const log = { info() {}, warn() {}, error(t) { bad.push(t); } };
    for (let i = 0; i < 50; i++) {
        // ten files of each round lie on the card (one of them as the state, one as the mark), ten come from the server
        const dir = folder(), d = path.join(dir, 'dash'); fs.mkdirSync(d);
        for (let k = 0; k < 8; k++) fs.writeFileSync(path.join(d, 'u_r' + String(10000 + k) + (k % 2 ? '.good' : '.new') + '.json'), make('u_r' + String(10000 + (rnd(5) ? k : 11 - k))));
        fs.writeFileSync(path.join(d, 'state.json'), i % 3 ? make('u_r10000') : J({ v: 1, checked: -5, items: { u_r10001: { sums: 7, bads: [null, { sha: 5 }], skip: {}, seen: [] }, __proto__: 1, u_r10003: 5 } }));
        fs.writeFileSync(path.join(d, '.loading'), make('u_r10001'));
        const t1 = clock.realNow(), ud = new UserDash({ dataDir: dir, version: '0.40.0', log });
        try {
            ud.open();
            for (let k = 0; k < 10; k++) { const id = 'u_r' + String(10000 + rnd(12)), b = make(id), x = { id, rev: rnd(4) ? 1 : 1 + rnd(9), sha: sha(b), bytes: b.length, name: 'x' }; if ((await ud.take(x, b)) === null) taken++; }
            await ud.io;
            ud.view(); ud.report();
            ud.items.forEach((it) => { if (ud.has(it.id)) { const L = ud.load(it.id).layout; if (!L.widgets.some((w) => /\{\{speed\}\}/.test(String(w.text)))) bad.push('no speed'); drawn++; } ud.picture(it.id); });
        } catch (e) { bad.push(String(e && e.stack || e)); }
        ud.stop(0); clearInterval(ud.timer);
        slowest = Math.max(slowest, clock.realNow() - t1);
    }
    ok(!bad.length && slowest < 3000 && drawn >= 10 && taken >= 20, '2 1,000 random files on the card and from the server: no throw, no hang, a speed on every one that may be drawn', J(bad.slice(0, 2)) + ' ' + drawn + ' drawn, ' + taken + ' taken, slowest round ' + slowest + ' ms, all ' + (clock.realNow() - t0) + ' ms');
};

T[3] = async () => {
    const C = await car(), loading = path.join(C.dir, 'dash', '.loading');
    await C.take(doc('u_aaaaaa', 1));
    // only parked
    C.speed(40); await C.wait(100);
    ok(same(C.ud.choose('hudLayout', 'u_aaaaaa'), { why: 'moving' }) && C.up() === 'gt3' && !fs.existsSync(loading), '3 chosen for the first time while moving: nothing changes');
    C.speed(0); C.h.demo.real.live.stage = 'D'; await C.wait(100);
    ok(same(C.ud.choose('hudLayout', 'u_aaaaaa'), { why: 'notP' }) && C.up() === 'gt3', '3 at a red light with the lever in D: nothing either');
    C.h.demo.real.live.stage = 'P';
    // the mark is on the card before a byte goes to the renderer
    let first = null, bytes = 0;
    sent = () => { bytes++; if (first === null) { let m = null; try { m = JSON.parse(fs.readFileSync(loading, 'utf8')); } catch (e) { m = 'none'; } first = m; } };
    const r = C.ud.choose('hudLayout', 'u_aaaaaa'); await C.wait(300); sent = null;
    ok(same(r, { ok: true, trial: true }) && C.up() === 'u_aaaaaa' && first && first.id === 'u_aaaaaa' && first.sha === file(doc('u_aaaaaa', 1)).x.sha && bytes > 0, '3 parked: a trial; its sum was on the card before the first byte to the renderer', J([r, first, C.up(), C.logs]));
    ok(C.store.values.c_hudLayout === 'gt3' && C.ud.view().trial && C.ud.view().trial.left > 59000 && !C.ud.has('u_aaaaaa'), '3 the choice is not touched while it is on trial', J(C.ud.view()));
    ok(C.h.demoPlaying() && C.ud.view().trial.demo, '3 the demo drive plays on it, on the real cluster');
    const seen = {};
    for (let i = 0; i < 30; i++) { await C.wait(1000); const n = C.h._boxNote(); if (n) { seen[n.red ? 'red' : 'amber'] = 1; if (!C.h._demoTagOn()) seen.untagged = 1; } if (!fs.existsSync(loading)) seen.unmarked = 1; }
    ok(same(Object.keys(seen).sort(), ['amber', 'red']), '3 an amber and a red warning in its plate, both under the DEMO tag; the mark stays on the card all the while', J(seen));
    // 60 s
    let builds = 0; const b0 = C.h._build; C.h._build = function (n) { builds++; return b0.call(this, n); };
    await C.wait(31000);
    ok(!C.ud.view().trial && C.ud.has('u_aaaaaa') && C.store.values.c_hudLayout === 'u_aaaaaa' && C.up() === 'u_aaaaaa' && !fs.existsSync(loading) && same(files(C.dir), ['state.json', 'u_aaaaaa.good.json']), '3 60 s without a fault: good, and the choice', J([files(C.dir), C.store.values.c_hudLayout, C.up()]));
    ok(builds === 0 && !C.h.demoPlaying() && !C.h.alerts.demo.playing(), '3 and it was not built again for that: the speed never left the cluster', builds);
    C.h._build = b0;
    C.stop();

    // «Вернуть»; and nothing makes it good sooner than its 60 s
    { const B = await car(); await B.take(doc('u_aaaaaa', 1)); B.ud.choose('hudLayout', 'u_aaaaaa'); await B.wait(5000);
        ok(typeof B.ud.keep === 'undefined', '3 no way to keep it before its 60 s are over'); B.ud.back(); await B.wait(300);
        ok(B.up() === 'gt3' && B.item('u_aaaaaa').state === 'new' && B.store.values.c_hudLayout === 'gt3' && !B.ud.view().trial && !B.h.demoPlaying() && !fs.existsSync(path.join(B.dir, 'dash', '.loading')), '3 «Вернуть»: new, gt3 on the cluster', J([B.up(), B.ud.view()]));
        const r2 = B.ud.choose('hudLayout', 'u_aaaaaa'); await B.wait(200); ok(r2.trial === true && B.up() === 'u_aaaaaa', '3 turned down, and chosen again: another trial'); B.stop(); }
    // the switch was off
    { const B = await car({ values: { c_on: false } }); await B.take(doc('u_aaaaaa', 1)); B.ud.choose('hudLayout', 'u_aaaaaa'); await B.wait(500);
        const a = [B.up(), B.store.values.c_on]; await pass(B);
        ok(same(a, ['u_aaaaaa', false]) && B.store.values.c_on === true && B.up() === 'u_aaaaaa', '3 with the cluster\'s switch off: shown on trial, the switch goes on when it is passed', J(a)); B.stop(); }
    // a drive begins in the middle
    { const B = await car(); await B.take(doc('u_aaaaaa', 1)); B.ud.choose('hudLayout', 'u_aaaaaa'); await B.wait(300); await B.wait(7700);
        const demo = B.h.demoPlaying(); let n = 0; const b1 = B.h._build; B.h._build = function (x) { n++; return b1.call(this, x); };
        B.h.demo.real.live.stage = 'D'; await B.go(0, 300); const at = B.up(); await B.go(60, 70000);
        ok(demo && !B.h.demoPlaying() && !B.h.alerts.demo.playing() && at === 'gt3' && B.up() === 'gt3' && !B.ud.view().trial && B.h.car.data().speed === 60, '3 the lever leaves P: the demo and the trial end at once, the theme from before is there', J([at, B.up(), B.h.car.data().speed, n]));
        ok(!B.ud.has('u_aaaaaa') && B.item('u_aaaaaa').state === 'new' && B.store.values.c_hudLayout === 'gt3', '3 and it is not passed on the road: its trial is still to come', J(B.ud.view()));
        B.h.demo.real.live.stage = 'P'; await B.go(0, 5000); const by = B.ud.view().trial, r3 = B.ud.choose('hudLayout', 'u_aaaaaa'); await B.wait(300); const left = B.ud.view().trial; ok(!by && r3.trial === true && left && left.left > 59000, '3 parked again: nothing by itself, his press begins the whole minute anew', J([by, r3, left])); B.stop(); }
    // picked for another drive mode
    { const B = await car({ values: { c_byMode: true, c_inComfort: 'gt3', c_inSport: 'track' } }); B.h.driveMode = 'comfort'; B.h._rebuild(); await B.take(doc('u_aaaaaa', 1));
        B.ud.choose('inSport', 'u_aaaaaa'); await B.wait(3000); const on = B.up(); await B.wait(62000);
        ok(on === 'u_aaaaaa' && B.up() === 'gt3' && B.store.values.c_inSport === 'u_aaaaaa' && B.store.values.c_inComfort === 'gt3', '3 picked for SPORT while in COMFORT: on trial at once, passed, and COMFORT\'s own is back', J([on, B.up()])); B.stop(); }
};

T[4] = async () => {
    /** A trial of u_aaaaaa over GT3; then break it; what is there afterwards. */
    const run = async (what, code, brk, before) => {
        const C = await car(); await C.take(doc('u_aaaaaa', 1));
        if (before) before(C);
        const r = C.ud.choose('hudLayout', 'u_aaaaaa'); await C.wait(300);
        if (brk) { await brk(C); await C.wait(400); }
        const it = C.item('u_aaaaaa'), x = file(doc('u_aaaaaa', 1)).x;
        ok(C.up() === 'gt3' && C.h.widgets.size > 0 && it.state === 'refused' && it.code === code && !C.ud.view().trial && !C.h.demoPlaying() && C.store.values.c_hudLayout === 'gt3' && !fs.existsSync(path.join(C.dir, 'dash', '.loading')) && C.ud.report().e === 'aaaaaa.' + code && C.ud.offer([x]).length === 0,
            '4 ' + what + ': refused as "' + code + '", GT3 is back, told to the site, never fetched again', J([r, C.up(), it, C.ud.report(), C.logs]));
        ok(same(C.ud.choose('hudLayout', 'u_aaaaaa'), { why: 'refused', code }) && C.up() === 'gt3', '4 ' + what + ': chosen again it says why and draws nothing');
        return C;
    };
    const bomb = (when) => (C) => { const u = C.h._update; C.h._update = function (x, t, force) { if (this.ownUp && x.w.id === 'e_rev' && when(force)) throw new Error('bomb'); return u.call(this, x, t, force); }; C.unbomb = () => { C.h._update = u; }; };
    let C = await run('a throw as its layers are made', 'throw', null, (c) => { const u = c.h._create; c.h._create = function (w, s) { if (w.id === 'e_rev') throw new Error('bomb'); return u.call(this, w, s); }; });
    C.stop();
    C = await run('a throw in its first tick', 'throw', null, bomb((f) => !f));
    // «Попробовать ещё»
    C.speed(30); await C.wait(100);
    ok(same(C.ud.again('u_aaaaaa', 'hudLayout'), { why: 'moving' }), '4 «Попробовать ещё» only parked too');
    C.speed(0); C.unbomb(); await C.wait(100);
    ok(C.ud.canRetry('u_aaaaaa') && C.ud.again('u_aaaaaa', 'hudLayout').trial === true, '4 «Попробовать ещё»: a trial of the same bytes');
    await C.wait(61000);
    ok(C.ud.has('u_aaaaaa') && C.up() === 'u_aaaaaa' && same(C.ud.report(), { h: 'aaaaaas1', e: null }), '4 passed this time: good, and nothing against it any more', J(C.ud.report()));
    C.stop();
    let late = false;
    C = await run('a throw in the tenth second', 'throw', async (c) => { await c.wait(10000); late = true; await c.wait(200); }, bomb(() => late)); C.stop();
    C = await run('cluster-render refuses one of its layers', 'draw', async (c) => { const x = c.h.widgets.get('e_gear'); x.c.emit('refused', 'layer', x.ref, 'no memory'); }); C.stop();
    C = await run('one of its layers goes into error', 'draw', async (c) => { await c.wait(3000); const x = c.h.widgets.get('e_rev'); x.c.emit('layer', x.ref, 'error', 'shader'); }); C.stop();
    C = await run('the renderer goes away once', 'link', async (c) => { await c.wait(4000); await c.lose(); c.left = c.kept; });
    ok(C.left === 0, '4 none of its layers is kept for the renderer that comes back', C.left);
    C.stop();
    C = await run('cluster-render shuts the app out', 'link', async (c) => { await c.wait(4000); c.h.client.quarantined = true; c.h.client.emit('quarantine', 'two losses'); await c.wait(100); c.h.client.quarantined = false; }); C.stop();
    // what is no verdict: it stays new
    for (const [what, act, up] of [
        ['another theme picked', async (c) => { c.store.set('c_hudLayout', 'track'); }, 'track'],
        ['the switch turned off', async (c) => { c.store.set('c_on', false); }, 'off'],
        ['the car switching off', async (c) => { await c.vehicle(10); await c.vehicle(12); }, 'off'],
        ['another app taking the cluster', async (c) => { c.h.client.emit('target', 'panel', 'parked', 'redline', ''); }, 'gt3'],
    ]) {
        const B = await car(); await B.take(doc('u_aaaaaa', 1)); B.ud.choose('hudLayout', 'u_aaaaaa'); await B.wait(3000); await act(B); await B.wait(700);
        ok(B.up() === up && B.item('u_aaaaaa').state === 'new' && !B.ud.view().trial && !B.h.demoPlaying() && !fs.existsSync(path.join(B.dir, 'dash', '.loading')) && !B.E.errors().length, '4 ' + what + ': no verdict, it stays new', J([B.up(), B.item('u_aaaaaa'), B.logs]));
        B.stop();
    }
    // a loss as the car switches off is none of its doing
    { const B = await car(); await B.vehicle(10); await good(B, doc('u_aaaaaa', 1)); await B.wait(11000); await B.vehicle(12); await B.lose(); await B.vehicle(10); await B.wait(500);
        ok(B.ud.has('u_aaaaaa') && B.up() === 'u_aaaaaa', '4 the renderer going away as the car switches off is no loss', J([B.up(), B.logs]));
        await B.lose(); await B.wait(500);
        ok(B.ud.has('u_aaaaaa') && B.up() === 'u_aaaaaa', '4 nor within ten seconds of its coming on', B.up()); B.stop(); }
    // nor is it one in a trial, but the trial is over: what may have done it does not get the rest of its 60 s to pass
    { const B = await car(); await B.take(doc('u_aaaaaa', 1)); await B.vehicle(8); await B.vehicle(10, 300); const r = B.ud.choose('hudLayout', 'u_aaaaaa'); await B.wait(3000); await B.lose(); await B.wait(300); const kept = B.kept;
        ok(r.trial && B.up() === 'gt3' && B.item('u_aaaaaa').state === 'new' && !B.ud.view().trial && kept === 0 && !fs.existsSync(path.join(B.dir, 'dash', '.loading')), '4 the renderer going away in a trial, ten seconds after the car came on: no verdict, the theme before is back, none of its layers is kept', J([r, B.up(), kept, B.item('u_aaaaaa'), B.logs]));
        await B.wait(12000); const r2 = B.ud.choose('hudLayout', 'u_aaaaaa'); await B.wait(300); ok(r2.trial === true && B.up() === 'u_aaaaaa', '4 ... and pressed again it has another trial', J(r2)); B.stop(); }
    { const B = await car(); await good(B, doc('u_aaaaaa', 1)); await B.take(doc('u_aaaaaa', 2)); await B.vehicle(8); await B.vehicle(10); await B.wait(1200); const t = B.ud.view().trial; await B.lose(true); await B.wait(300);
        const v1 = B.up() === 'u_aaaaaa' && B.ud.same('u_aaaaaa'); await B.wait(30000);
        ok(t && t.auto && v1 && !B.ud.view().trial && B.item('u_aaaaaa').newer === 'new', '4 the same under a newer version that is tried by itself: the good one is back, and not by itself again in this run (two losses in ten minutes shut the app out)', J([t, v1, B.ud.view()])); B.stop(); }
    // the 60 s count only while it can be seen
    { const B = await car(); await B.take(doc('u_aaaaaa', 1)); B.ud.choose('hudLayout', 'u_aaaaaa'); await B.wait(300); const x = B.h.widgets.get('e_speed');
        x.c.emit('layer', x.ref, 'stalled', 'no pixels'); await B.wait(40000); const a = B.ud.view().trial; x.c.emit('layer', x.ref, 'shown', ''); await B.wait(30000); const b = B.ud.view().trial; await B.wait(31000);
        ok(a && a.left > 50000 && b && b.left > 20000 && B.ud.has('u_aaaaaa'), '4 a layer without its pixels: the seconds stand after five of them, and go on once it is there', J([a, b])); B.stop(); }
    for (const [what, act] of [['its speed never gets its pixels', (c) => { const x = c.h.widgets.get('e_speed'); x.c.emit('layer', x.ref, 'stalled', 'no pixels'); }], ['the cluster shows nothing of ours', (c) => { c.h.client.emit('target', 'panel', 'hidden', '', ''); }]]) {
        const B = await car(); await B.take(doc('u_aaaaaa', 1)); B.ud.choose('hudLayout', 'u_aaaaaa'); await B.wait(300); act(B); await B.wait(40000); const a = B.ud.view().trial; await B.wait(40000);
        ok(a && a.left > 50000 && !B.ud.view().trial && B.item('u_aaaaaa').state === 'new' && B.up() === 'gt3', '4 ' + what + ': never passed; a minute later the trial is over', J([a, B.ud.view(), B.up()])); B.stop();
        const D2 = await car(); await D2.take(doc('u_aaaaaa', 1)); D2.ud.choose('hudLayout', 'u_aaaaaa'); await D2.wait(300); act(D2); await D2.wait(8000); D2.h.demo.real.live.stage = 'D'; await D2.go(30, 600);
        ok(!D2.ud.view().trial && D2.up() === 'gt3' && D2.item('u_aaaaaa').state === 'new', '4 ' + what + ' and the car drives off: over at once, the theme before', J([D2.ud.view().trial, D2.up()])); D2.stop();
    }
    // no room for the mark
    { const full = Object.create(fs); let on = false; full.openSync = (...a) => { if (on && /\.loading/.test(a[0])) throw Object.assign(new Error('ENOSPC'), { code: 'ENOSPC' }); return fs.openSync(...a); };
        const B = await car({ fs: full }); await B.take(doc('u_aaaaaa', 1)); on = true; const r = B.ud.choose('hudLayout', 'u_aaaaaa'); await B.wait(200);
        ok(same(r, { why: 'full' }) && B.up() === 'gt3' && B.ud.view().full && B.item('u_aaaaaa').state === 'new', '4 no room for the mark: no trial', J([r, B.up()])); B.stop(); }
};

T[5] = async () => {
    const x = file(doc('u_aaaaaa', 1)).x;
    // killed: before the choice, at once after it, at the 30th second, after it was passed (within and past ten seconds of a new run's first draw)
    for (const [what, ms, st, code] of [['before it is chosen', -1, 'new', null], ['right after the first draw', 100, 'refused', 'died'], ['at the 30th second of the trial', 30000, 'refused', 'died'], ['after it was passed', 61000, 'good', null]]) {
        const C = await car(); await C.take(doc('u_aaaaaa', 1)); if (ms >= 0) { C.ud.choose('hudLayout', 'u_aaaaaa'); await C.wait(100); await C.wait(ms - 100); }
        const N = await again(C), it = N.item('u_aaaaaa'); await N.wait(1500);
        const up = st === 'good' ? 'u_aaaaaa' : 'gt3';
        ok(it && it.state === st && it.code === code && N.up() === up && N.ud.offer([x]).length === 0 && (code ? N.ud.view().last.code === 'died' && N.ud.report().e === 'aaaaaa.died' : true), '5 the app killed ' + what + ': ' + st + (code ? ' ("' + code + '")' : '') + ', ' + up + ' at the next start', J([it, N.up(), N.logs]));
        if (code) { const M = await again(N); await M.wait(1500); ok(M.item('u_aaaaaa').state === 'refused' && M.up() === 'gt3', '5 ... and so at the start after that'); M.stop(); } else N.stop();
    }
    // a good one: the first ten seconds of each run are watched the same way
    { const C = await car(); await good(C, doc('u_aaaaaa', 1)); const N = await again(C, 0); await N.wait(500);
        ok(N.up() === 'u_aaaaaa' && fs.existsSync(path.join(C.dir, 'dash', '.loading')), '5 a good one has the mark on the card at its first draw of a run');
        const M = await again(N); await M.wait(1500);
        ok(M.item('u_aaaaaa').state === 'refused' && M.up() === 'track' && M.store.values.c_hudLayout === 'u_aaaaaa', '5 the app dying within ten seconds of it: refused, the default theme, the choice is kept', J([M.item('u_aaaaaa'), M.up()]));
        ok(M.ud.again('u_aaaaaa', 'hudLayout').trial === true, '5 and «Попробовать ещё» gives it a trial'); await M.wait(61000);
        const O = await again(M, 0); await O.wait(10500); ok(O.up() === 'u_aaaaaa' && !fs.existsSync(path.join(C.dir, 'dash', '.loading')), '5 ten seconds on, the mark is gone');
        const P = await again(O); await P.wait(500); ok(P.up() === 'u_aaaaaa', '5 the app killed after that: still good', P.up()); P.stop(); }
    // how a run ends
    for (const [code, st] of [[0, 'new'], [1, 'refused']]) {
        const C = await car(); await C.take(doc('u_aaaaaa', 1)); C.ud.choose('hudLayout', 'u_aaaaaa'); await C.wait(5000);
        const N = await again(C, code); await N.wait(300);
        ok(N.item('u_aaaaaa').state === st, '5 exit(' + code + ') in the middle of a trial: ' + st, J(N.item('u_aaaaaa'))); N.stop();
    }
    // killed while a file is being looked at (one that would take all the memory): refused unread at the next start, whether it was stored or not
    { const C = await car(); let card = null; C.ud.core = Object.assign({}, D, { check(d) { card = copyDir(C.dir); return D.check(d); } }); await C.take(doc('u_aaaaaa', 1)); C.stop();
        const gone = files(C.dir), N = await car({ dir: card }); let looks = 0; N.ud.core = Object.assign({}, D, { check(d) { looks++; return D.check(d); } }); await N.wait(5000);
        ok(card && files(card).indexOf('.checking') < 0 && gone.indexOf('.checking') < 0 && N.item('u_aaaaaa') && N.item('u_aaaaaa').code === 'died' && N.ud.offer([x]).length === 0 && looks === 0 && N.ud.report().e === 'aaaaaa.died' && N.ud.offer([file(doc('u_aaaaaa', 2)).x]).length === 1,
            '5 the app killed while a new file is checked: that sum is refused at the next start, not fetched again; the same drawing sent once more is', J([files(card), gone, N.ud.view(), looks])); N.stop(); }
    { const C = await car(); await good(C, doc('u_aaaaaa', 1)); await C.take(doc('u_aaaaaa', 2)); C.stop();
        // the next version of the app looks again; it dies of the good one, then of the newer one
        const watch = (c, o) => { c.ud.core = Object.assign({}, D, { check(d) { o.n++; o.card = copyDir(c.dir); return D.check(d); } }); };
        const a = { n: 0 }; let ud = new UserDash({ dataDir: C.dir, version: '0.41.0' }); ud.open(); watch({ ud, dir: C.dir }, a); ud.has('u_aaaaaa'); ud.stop(0); clearInterval(ud.timer);
        const N = await car({ dir: a.card, version: '0.41.0', values: C.store.values }), b = { n: 0 }; watch(N, b); const mark = files(a.card); await N.wait(8000);
        ok(a.n === 1 && b.n === 1 && mark.indexOf('.checking') < 0 && !N.ud.has('u_aaaaaa') && (N.ud.view().trial || {}).auto && N.ud.trial.file.rev === 2, '5 killed while the next version of the app looks at the good one: refused unread; the newer file is looked at in its turn, and tried', J([a.n, b.n, N.up(), N.ud.view()]));
        N.stop(); const M = await car({ dir: b.card, version: '0.41.0', values: C.store.values }), c = { n: 0 }; watch(M, c); await M.wait(8000); const n = c.n;
        ok(n === 0 && M.up() === 'track' && M.item('u_aaaaaa').state === 'refused' && M.ud.canRetry('u_aaaaaa'), '5 and of that one too: no file is read again by itself', J([n, M.ud.view()]));
        const r = M.ud.again('u_aaaaaa', 'hudLayout'); await M.wait(300); ok(r.trial === true && c.n === 1, '5 «Попробовать ещё» looks once more, and it is no worse than that: a trial', J([r, c.n])); M.stop();
        const O = await car({ dir: M.dir, version: '0.41.0', values: C.store.values }); O.stop();
        const q = { n: 0 }, P = new UserDash({ dataDir: M.dir, version: '0.41.0' }); P.open(); const w = []; P.fs = Object.assign(Object.create(fs), { openSync: (f, ...z) => { w.push(path.basename(String(f)).replace(/^(\.\w+).*/, '$1')); return fs.openSync(f, ...z); } }); watch({ ud: P, dir: M.dir }, q); P.items.forEach((it) => { P._proof(it.fresh); });
        ok(q.n === 1 && w.indexOf('.checking') < 0, '5 a file this version has looked at to the end costs the card no write at the next start', J([q.n, w])); P.stop(0); clearInterval(P.timer); }
    // an older app: 0.39.0's setting(), its own lines
    { const C = await car(); await good(C, doc('u_aaaaaa', 1)); const s = C.h.ctx.settings.item('hudLayout'), v = C.store.values.c_hudLayout;
        const old = s.type === 'choice' && (s.options || []).some((o) => o[0] === v) ? v : s.default;
        const O = await engine({ values: C.store.values }); await clock.tick(300);
        ok(v === 'u_aaaaaa' && old === 'track' && O.h.activeName === 'track' && !O.errors().length, '5 an app that knows nothing of them (0.39.0) meets the saved id: the default theme', J([v, old, O.h.activeName])); O.stop(); C.stop(); }
};

T[6] = async () => {
    // while driving, by drive mode
    { const C = await car({ values: { c_byMode: true, c_inComfort: 'gt3', c_inSport: 'track' } }); C.h.driveMode = 'comfort'; C.h._rebuild(); await good(C, doc('u_aaaaaa', 1), 'inComfort'); await good(C, doc('u_bbbbbb', 1), 'inSport');
        await C.go(60, 1000); C.h._driveMode('sport', null, 'SPORT', null); await C.go(60, 300); const s = C.up(); C.h._driveMode('comfort', null, 'COMFORT', null); await C.go(60, 300);
        ok(s === 'u_bbbbbb' && C.up() === 'u_aaaaaa', '6 two good ones by drive mode, changed on the road', J([s, C.up(), C.store.values.c_inSport]));
        const r = C.ud.choose('inComfort', 'u_bbbbbb'); await C.go(60, 300); ok(same(r, { ok: true, trial: false }) && C.up() === 'u_bbbbbb', '6 a good one may be chosen while driving');
        ok(same(C.ud.report().h.split('.').sort(), ['aaaaaao1', 'bbbbbbs1']), '6 the site hears which are in the car and which is chosen', C.ud.report().h); C.stop(); }
    // one loss under a good one
    { const C = await car(); await good(C, doc('u_aaaaaa', 1)); await C.wait(11000); await C.lose(); await C.wait(300);
        const it = C.item('u_aaaaaa');
        ok(C.up() === 'track' && it.state === 'refused' && it.code === 'link' && C.kept === 0 && C.store.values.c_hudLayout === 'u_aaaaaa' && C.ud.view().last.code === 'link', '6 one loss of the renderer under a good one: refused, a built-in theme', J([C.up(), it, C.kept]));
        const N = await again(C, 0); await N.wait(300); ok(N.up() === 'track' && N.item('u_aaaaaa').state === 'refused', '6 ... also after a restart'); N.stop(); }
    { const C = await car(); await good(C, doc('u_aaaaaa', 1)); C.store.set('c_hudLayout', 'gt3'); await C.wait(300); await C.lose(); ok(C.ud.has('u_aaaaaa') && C.up() === 'gt3', '6 a loss under a theme says nothing against a dashboard'); C.stop(); }
    // a throw on the road
    { const C = await car(); await good(C, doc('u_aaaaaa', 1)); await C.go(80, 1000); let on = false; const u = C.h._update; C.h._update = function (x, t, f) { if (on && this.ownUp && x.w.id === 'e_gear') throw new Error('bomb'); return u.call(this, x, t, f); };
        on = true; await C.go(80, 400); const n = C.E.errors().length;
        ok(C.h.widgets.size > 0 && C.up() === 'track' && C.h.ownWanted() === 'u_aaaaaa' && C.item('u_aaaaaa').code === 'throw' && C.ud.view().last.code === 'throw' && n < 4, '6 a throw while driving: a built-in theme in the same moment, a line or two in the log, refused; his choice is kept', J([C.up(), n, C.h.ownWanted()])); C.stop(); }
    // the speed stops coming
    { const C = await car(); await good(C, doc('u_aaaaaa', 1)); await C.go(70, 3000); await C.wait(2500); const a = C.up(); await C.wait(1200); const b = C.up();
        ok(a === 'u_aaaaaa' && b === 'off' && C.h.ownBlind, '6 the speed stops coming on the road: BMW\'s own cluster after 3 s', J([a, b]));
        await C.go(70, 9000); const c = C.up(); await C.go(70, 1600); ok(c === 'off' && C.up() === 'u_aaaaaa', '6 back after ten seconds of it, not before', J([c, C.up()]));
        for (let i = 0; i < 70; i++) { C.speed(null); await clock.tick(50); } ok(C.up() === 'off', '6 "no value" instead of a speed is no speed either', C.up());
        C.store.set('c_hudLayout', 'gt3'); await C.wait(200); ok(C.up() === 'gt3', '6 a theme picked meanwhile shows at once'); await C.go(70, 1000); await C.wait(6000); ok(C.up() === 'gt3', '6 a theme of ours is as it always was without a speed'); C.stop(); }
    { const C = await car(); await good(C, doc('u_aaaaaa', 1)); await C.go(30, 1000); await C.go(0, 500); await C.wait(60000); ok(C.up() === 'u_aaaaaa' && !C.h.ownBlind, '6 standing without a new sample for a minute: nothing happens', C.up()); C.stop(); }
    // the samples stop at a standstill, and he drives off
    for (const [what, fn, up] of [
        ['with 2,400 revolutions in D of a car that says no gear', (c) => { c.h.demo.real.live.stage = 'D'; c.E.signals.feed('de.bmw.infotainment.vehicle.CDS', 'statusEngineSpeed2', { actualValueRPMEngineCrankshaft: 9600 }); }, 'off'],
        ['with 1,200 in the third gear', (c) => { c.h.demo.real.live.stage = 'D'; c.h.demo.real.live.gear = 3; c.E.signals.feed('de.bmw.infotainment.vehicle.CDS', 'statusEngineSpeed2', { actualValueRPMEngineCrankshaft: 4800 }); }, 'off'],
        ['with 1,800 in the second gear', (c) => { c.h.demo.real.live.stage = 'D'; c.h.demo.real.live.gear = 2; c.E.signals.feed('de.bmw.infotainment.vehicle.CDS', 'statusEngineSpeed2', { actualValueRPMEngineCrankshaft: 7200 }); }, 'off'],
        ['no: launch control, 3,500 in the first gear on the brake', (c) => { c.h.demo.real.live.stage = 'D'; c.h.demo.real.live.gear = 1; c.E.signals.feed('de.bmw.infotainment.vehicle.CDS', 'statusEngineSpeed2', { actualValueRPMEngineCrankshaft: 14000 }); }, 'u_aaaaaa'],
        ['no: held on a slope in R at 1,600', (c) => { c.h.demo.real.live.stage = 'R'; c.h.demo.real.live.gear = -1; c.E.signals.feed('de.bmw.infotainment.vehicle.CDS', 'statusEngineSpeed2', { actualValueRPMEngineCrankshaft: 6400 }); }, 'u_aaaaaa'],
        ['no: idling in D at a red light', (c) => { c.h.demo.real.live.stage = 'D'; c.h.demo.real.live.gear = 1; c.E.signals.feed('de.bmw.infotainment.vehicle.CDS', 'statusEngineSpeed2', { actualValueRPMEngineCrankshaft: 3000 }); }, 'u_aaaaaa'],
        ['no: 3,000 revolutions in P', (c) => { c.E.signals.feed('de.bmw.infotainment.vehicle.CDS', 'statusEngineSpeed2', { actualValueRPMEngineCrankshaft: 12000 }); }, 'u_aaaaaa'],
    ]) {
        const C = await car(); await good(C, doc('u_aaaaaa', 1)); await C.go(30, 500); await C.go(0, 500);
        const on = async (ms) => { for (let t = 0; t < ms; t += 250) { fn(C); await clock.tick(250); } };
        await on(8000); const a = C.up(); await on(15000); const b = C.up(); let c = up;
        if (up === 'off') { for (let i = 0; i < 230; i++) { if (i % 5 === 0) fn(C); C.speed(60); await clock.tick(50); } c = C.up() === 'u_aaaaaa' ? 'off' : 'never back: ' + C.up(); }
        ok(a === up && b === up && c === up, '6 the last speed was a standstill and no more come, ' + what + ': ' + (up === 'off' ? 'BMW\'s own cluster, until ten seconds of new samples' : 'nothing happens'), J([a, b, c, C.h.demo.real.live])); C.stop();
    }
    // blind, and then parked without another sample: the lever in P says that it stands. A last speed that was none of a standstill is still no speed
    for (const [last, up] of [[0, 'u_aaaaaa'], [50, 'off']]) {
        const C = await car(), live = C.h.demo.real.live; await good(C, doc('u_aaaaaa', 1)); await C.go(50, 1000); await C.go(last, 500); live.stage = 'D';
        for (let t = 0; t < 6000; t += 250) { live.gear = 3; C.E.signals.feed('de.bmw.infotainment.vehicle.CDS', 'statusEngineSpeed2', { actualValueRPMEngineCrankshaft: 6000 }); await clock.tick(250); }
        const a = C.up(); live.gear = 0; await C.wait(12000); const b = C.up(); live.stage = 'P'; await C.wait(9000); const c = C.up(); await C.wait(2000);
        ok(a === 'off' && b === 'off' && c === 'off' && C.up() === up, '6 blind on the road, the last sample said ' + last + ', then P: ' + (last ? 'BMW\'s own cluster still' : 'back after ten seconds of it'), J([a, b, c, C.up()])); C.stop();
    }
    // the app starts on the move, and the speed is the last to come
    for (const [ms, up] of [[200, 'u_aaaaaa'], [2500, 'u_aaaaaa'], [9000, 'off']]) {
        const C = await car(); await good(C, doc('u_aaaaaa', 1)); C.stop();
        const N = await car({ dir: C.dir, values: C.store.values, speed: null, lever: 'D' }), seen = new Set([N.up()]);
        for (let t = 0; t < ms; t += 50) { N.h.demo.real.live.gear = 4; N.E.signals.feed('de.bmw.infotainment.vehicle.CDS', 'statusEngineSpeed2', { actualValueRPMEngineCrankshaft: 8000 }); await clock.tick(50); seen.add(N.up()); }
        for (let t = 0; t < 2000; t += 50) { N.speed(60); await clock.tick(50); seen.add(N.up()); }
        ok(seen.has('off') === (up === 'off') && N.up() === up, '6 the app starts at 60 km/h and the speed comes after ' + ms + ' ms: ' + (up === 'off' ? 'BMW\'s own cluster by then' : 'the dashboard all along'), J([Array.from(seen), N.up()])); N.stop();
    }
    // a newer app checks more than the one that took the file
    { const C = await car(); await good(C, doc('u_aaaaaa', 1)); const chk = D.check; C.stop(); D.check = (d) => ({ ok: false, errors: [{ code: 'area' }], warnings: [], cost: null });
        try { const N = await car({ dir: C.dir, values: C.store.values }); await N.wait(1500); ok(N.up() === 'track' && N.item('u_aaaaaa').state === 'refused' && N.item('u_aaaaaa').code === 'area' && N.ud.canRetry('u_aaaaaa') === false, '6 a good file the next version of the app finds too heavy: not drawn, no «Попробовать ещё»', J([N.up(), N.ud.view()])); N.stop(); } finally { D.check = chk; } }
    // what it passed its trial with: up to 0.45.0 nobody wrote that down; the map's frame alone is drawn otherwise since
    const sums = (dir, fn) => { const f = path.join(dir, 'dash', 'state.json'), o = JSON.parse(fs.readFileSync(f, 'utf8')); Object.keys(o.items).forEach((k) => { o.items[k].sums = o.items[k].sums.map(fn); }); fs.writeFileSync(f, J(o)); return o; };
    { const C = await car(); await good(C, doc('u_aaaaaa', 1)); C.stop(); const f = path.join(C.dir, 'dash', 'state.json'), was = JSON.parse(fs.readFileSync(f, 'utf8')).items.u_aaaaaa.sums[0]; sums(C.dir, (x) => x.slice(0, 4));
        const N = await car({ dir: C.dir, values: C.store.values, lever: 'D' }); await N.wait(1500); const now = JSON.parse(fs.readFileSync(f, 'utf8')).items.u_aaaaaa.sums[0];
        ok(was.length === 5 && /^[0-9a-f]{12}$/.test(was[4]) && N.up() === 'u_aaaaaa' && same(now, was), '6 one that passed under an older app and is drawn as then: on the road at once, and from now on it is written down', J([was, now, N.up()])); N.stop();
        sums(C.dir, (x) => x.slice(0, 4).concat('0123456789ab')); const M = await car({ dir: C.dir, values: C.store.values, lever: 'D' }); await M.wait(1500); const road = [M.up(), M.item('u_aaaaaa').state]; M.h.demo.real.live.stage = 'P'; await M.wait(2500); const t = M.ud.view().trial; await M.wait(61000);
        ok(same(road, ['track', 'new']) && t && t.auto && t.redrawn && M.up() === 'u_aaaaaa' && M.item('u_aaaaaa').state === 'good' && JSON.parse(fs.readFileSync(f, 'utf8')).items.u_aaaaaa.sums[0][4] === was[4], '6 one that is drawn otherwise by this app: not on the road, its trial by itself in P, then good again', J([road, t, M.up(), M.ud.view()])); M.stop();
        const K = await car({ dir: C.dir, values: C.store.values, lever: 'D' }); await K.wait(1500); ok(K.up() === 'u_aaaaaa', '6 ... and at the next start it is there', K.up()); K.stop();
        // turned down: from then on it waits for his press, and the page says so (page_dash.js fault)
        sums(C.dir, (x) => x.slice(0, 4).concat('0123456789ab')); const W = await car({ dir: C.dir, values: C.store.values }); await W.wait(2500); const w = [W.ud.view().trial && W.ud.view().trial.auto, W.item('u_aaaaaa').waits]; W.ud.back(); await W.wait(5000);
        ok(same(w, [true, false]) && !W.ud.view().trial && W.item('u_aaaaaa').waits === true && W.up() === 'track', '6 ... turned down: no trial by itself any more', J([w, W.ud.view(), W.up()])); W.stop(); }
    { const C = await car(); await good(C, doc('u_aaaaaa', 1)); C.h.demo.real.live.stage = 'D'; await C.take(doc('u_aaaaaa', 2)); C.stop(); sums(C.dir, (x) => x.slice(0, 4).concat('0123456789ab')); const M = await car({ dir: C.dir, values: C.store.values }); await M.wait(2500); const t = M.ud.view().trial, sha2 = M.ud.trial && M.ud.trial.file.rev; ok(t && sha2 === 2, '6 ... a newer version of it waits as well: that one is tried', J([t, sha2])); M.stop(); }
    // damaged on the card
    for (const [what, hurt, st] of [
        ['a flipped byte in the good file', (d) => { const p = path.join(d, 'u_aaaaaa.good.json'), b = fs.readFileSync(p); b[b.length >> 1] ^= 1; fs.writeFileSync(p, b); }, null],
        ['state.json gone', (d) => fs.unlinkSync(path.join(d, 'state.json')), 'good'],
        ['state.json torn', (d) => fs.writeFileSync(path.join(d, 'state.json'), '{"v":1,"items":{"u_aa'), 'good'],
    ]) {
        const C = await car(); await good(C, doc('u_aaaaaa', 1)); C.stop(); hurt(path.join(C.dir, 'dash'));
        const N = await car({ dir: C.dir, values: C.store.values }); await N.wait(300); const it = N.item('u_aaaaaa'), want = N.ud.offer([file(doc('u_aaaaaa', 1)).x]).length;
        ok(st ? it && it.state === st && N.up() === 'u_aaaaaa' && want === 0 : !it && N.up() === 'track' && want === 1, '6 ' + what + ': ' + (st ? 'drawn, checked again' : 'dropped, the default theme, and fetched again'), J([it, N.up(), want, N.logs])); N.stop();
        // ... and what is written from then on knows the file: the start after it is no other
        if (st) { const f = path.join(C.dir, 'dash', 'state.json'); N.ud._save(); await N.ud.io; const M = await car({ dir: C.dir, values: C.store.values }); await M.wait(300); ok(JSON.parse(fs.readFileSync(f, 'utf8')).items.u_aaaaaa.sums.length === 1 && M.up() === 'u_aaaaaa' && M.item('u_aaaaaa').state === 'good', '6 ' + what + ', written anew: the start after it has the dashboard as well', J([M.ud.view(), M.up(), M.logs])); M.stop(); }
    }
};

T[7] = async () => {
    // a newer version of the one shown
    { const C = await car(); await good(C, doc('u_aaaaaa', 1)); C.h.demo.real.live.stage = 'D'; await C.go(60, 500); await C.take(doc('u_aaaaaa', 2)); await C.go(60, 3000);
        ok(C.up() === 'u_aaaaaa' && !C.ud.view().trial && C.ud.same('u_aaaaaa') && C.item('u_aaaaaa').newer === 'new', '7 a newer version of the one shown: the old one until a stop', J(C.ud.view()));
        await C.go(0, 3000); ok(!C.ud.view().trial, '7 a red light is no stop: the lever is in D');
        C.h.demo.real.live.stage = 'P'; await C.go(0, 1500); const t = C.ud.view().trial;
        ok(t && t.auto && !C.h.demoPlaying() && C.up() === 'u_aaaaaa' && C.h.askedName === 'u_aaaaaa', '7 parked: its trial by itself, on the car\'s own data, without the demo drive', J([t, C.up()]));
        await C.go(0, 61000); ok(C.ud.items.get('u_aaaaaa').good.rev === 2 && !C.ud.items.get('u_aaaaaa').fresh && same(files(C.dir), ['state.json', 'u_aaaaaa.good.json']) && C.up() === 'u_aaaaaa', '7 60 s: the newer one is the good one', J(files(C.dir))); C.stop(); }
    { const C = await car(); await good(C, doc('u_aaaaaa', 1)); await C.take(doc('u_aaaaaa', 2)); let on = false; const u = C.h._update; C.h._update = function (x, t, f) { if (on && this.ownUp && C.ud.trial) throw new Error('bomb'); return u.call(this, x, t, f); };
        await C.wait(1500); on = !!C.ud.view().trial; const was = on; await C.wait(500);
        ok(was && C.up() === 'u_aaaaaa' && C.h.widgets.size > 0 && C.ud.same('u_aaaaaa') && C.ud.items.get('u_aaaaaa').good.rev === 1 && C.item('u_aaaaaa').newer === 'refused' && C.ud.report().h === 'aaaaaar2', '7 the newer one throws: the good version before it is back', J([C.up(), C.ud.view(), C.ud.report()]));
        await C.wait(5000); ok(!C.ud.view().trial, '7 and it is not tried again by itself'); C.stop(); }
    { const C = await car(); await good(C, doc('u_aaaaaa', 1)); await C.take(doc('u_aaaaaa', 2)); await C.wait(1500); C.ud.back(); await C.wait(5000);
        ok(C.up() === 'u_aaaaaa' && !C.ud.view().trial && C.ud.same('u_aaaaaa'), '7 «Вернуть» on the newer one: the version before, not asked again by itself', J(C.ud.view()));
        const r = C.ud.choose('hudLayout', 'u_aaaaaa'); await C.wait(300); ok(r.trial === true && C.ud.view().trial, '7 pressed once more on the page: its trial'); C.stop(); }
    // ten refusals later it is still refused
    { const C = await car(); await good(C, doc('u_aaaaaa', 1)); await C.wait(11000); await C.take(doc('u_aaaaaa', 2)); await C.wait(1500); await C.lose(); await C.wait(300); const a = C.item('u_aaaaaa').newer; C.h.demo.real.live.stage = 'D'; await C.go(50, 500);
        for (let i = 3; i < 13; i++) await C.take(doc('u_aaaaaa', i, { v: 2 }));
        await C.go(0, 500); C.h.demo.real.live.stage = 'P'; await C.wait(5000);
        ok(a === 'refused' && !C.ud.view().trial && C.ud.items.get('u_aaaaaa').bads.length <= 4 && C.ud.same('u_aaaaaa'), '7 ten more refused after a newer version was: that one is not tried again by itself at the next stop', J(C.ud.view()));
        const N = await again(C, 0); await N.wait(5000); ok(!N.ud.view().trial && N.up() === 'u_aaaaaa', '7 ... nor after a restart', J(N.ud.view())); N.stop(); }
    // one loss closes every connection, one after another: only the one that was up is refused for it
    { const C = await car(); await good(C, doc('u_aaaaaa', 1)); await C.wait(11000); await C.take(doc('u_aaaaaa', 2)); await C.wait(1500); const t = C.ud.view().trial, n = C.h.clients.length;
        await C.lose(true); await C.wait(300);
        ok(!!t && t.auto && n > 1 && C.up() === 'u_aaaaaa' && C.ud.same('u_aaaaaa') && C.ud.has('u_aaaaaa') && C.item('u_aaaaaa').newer === 'refused' && C.ud.report().h === 'aaaaaar2', '7 the renderer lost under the newer one: the version before shows, not refused for the same loss', J([n, C.up(), C.item('u_aaaaaa'), C.ud.report()]));
        await C.wait(1000); await C.lose(true); await C.wait(300);
        ok(C.up() === 'track' && !C.ud.has('u_aaaaaa') && C.ud.report().h === 'aaaaaar2', '7 the next loss is its own: refused; the site still hears of the newest version', J([C.up(), C.ud.report()])); C.stop(); }
    { const C = await car(); await good(C, doc('u_aaaaaa', 1)); await C.wait(11000); await C.take(doc('u_bbbbbb', 1)); C.ud.choose('hudLayout', 'u_bbbbbb'); await C.wait(2000); await C.lose(true); await C.wait(300);
        ok(C.up() === 'u_aaaaaa' && C.ud.has('u_aaaaaa') && C.item('u_bbbbbb').state === 'refused', '7 lost in the trial of another one: what was shown before is back, not refused', J([C.up(), C.ud.report()])); C.stop(); }
    // three more sent while a trial runs
    { const C = await car(); await C.take(doc('u_aaaaaa', 1)); C.ud.choose('hudLayout', 'u_aaaaaa'); await C.wait(2000); await C.take(doc('u_aaaaaa', 2)); await C.wait(1000); await pass(C); const it = C.ud.items.get('u_aaaaaa');
        ok(it.good && it.good.rev === 1 && it.fresh && it.fresh.rev === 2 && same(files(C.dir).filter((f) => f !== '.loading'), ['state.json', 'u_aaaaaa.good.json', 'u_aaaaaa.new.json']) && sha(fs.readFileSync(path.join(C.dir, 'dash', 'u_aaaaaa.good.json'))) === file(doc('u_aaaaaa', 1)).x.sha, '7 a newer one came during the trial: what is good is what he saw, the newer one waits', J([files(C.dir), it.good && it.good.rev])); C.stop(); }
    // deleted on the site
    { const C = await car({ values: { c_byMode: true, c_inSport: 'gt3', c_inEco: 'gt3' } }); C.h.driveMode = 'comfort'; C.h._rebuild(); await good(C, doc('u_aaaaaa', 1), 'inComfort'); C.store.set('c_inSport', 'u_aaaaaa'); C.store.set('c_inHybrid', 'u_aaaaaa'); C.h.demo.real.live.stage = 'D'; await C.go(60, 500);
        C.ud.offer([]); await C.go(60, 5000); const road = C.up();
        await C.go(0, 2500); const v = C.store.values;
        ok(road === 'u_aaaaaa' && C.up() === 'track' && v.c_inComfort === 'track' && v.c_inSport === 'track' && v.c_inHybrid === 'same' && v.c_inEco === 'gt3' && C.ud.view().items.length === 0 && same(files(C.dir), ['state.json']) && C.ud.timer === null, '7 deleted on the site: it stays on the road, leaves at the stop, every cell that had it gets its default', J([road, C.up(), files(C.dir), v.c_inSport, v.c_inHybrid])); C.stop(); }
};

/** Every step with the power cut at each of its writes; then a new run of the app from what is on the card. */
T[8] = async () => {
    const v1 = doc('u_aaaaaa', 1), v2 = doc('u_aaaaaa', 2), s1 = file(v1).x.sha, s2 = file(v2).x.sha;
    const steps = {
        'a first file comes': { before: async () => {}, step: async (C) => { await C.take(v1); }, may: ['none', 'new1', 'bad1'] },        // bad1: cut in the moment it is checked, as if the app had died of it
        'its trial begins and is passed': { before: async (C) => { await C.take(v1); }, step: async (C) => { C.ud.choose('hudLayout', 'u_aaaaaa'); await C.wait(500); await pass(C); }, may: ['new1', 'bad1', 'good1'] },
        'its trial fails': { before: async (C) => { await C.take(v1); }, step: async (C) => { C.ud.choose('hudLayout', 'u_aaaaaa'); await C.wait(300); await C.lose(); await C.wait(300); }, may: ['new1', 'bad1'], after: 'bad1' },
        'a newer version comes': { before: async (C) => { await good(C, v1); }, step: async (C) => { await C.take(v2); }, may: ['good1', 'good1 new2', 'good1 bad2'] },
        'the newer one is passed': { before: async (C) => { await good(C, v1); await C.take(v2); }, step: async (C) => { C.ud.choose('hudLayout', 'u_aaaaaa'); await C.wait(500); await pass(C); }, may: ['good1 new2', 'good1 bad2', 'good2'] },
        'it is deleted on the site': { before: async (C) => { await good(C, v1); }, step: async (C) => { C.ud.offer([]); await C.wait(2500); }, may: ['good1', 'none'] },
    };
    for (const name of Object.keys(steps)) {
        const S = steps[name], bad = [], met = {};
        let n = 1, cuts = 0;
        for (; n < 80; n++) {
            const f = cutFs(0), C = await car({ fs: f });
            await S.before(C); f.st.calls = 0;
            // from here on the n-th change of the disk is the last
            const g = cutFs(n); C.ud.fs = g;
            await S.step(C); await C.ud.io;
            const cut = g.st.dead, vals = C.store.values;
            C.E.stop(); clearInterval(C.ud.timer); clearTimeout(C.ud.markT); C.ud.timer = null;
            if (!cut) { if (!cuts) bad.push('no write at all'); C.ud.stop(0); break; }
            cuts++;
            const N = await car({ dir: C.dir, values: vals }), it = N.ud.items.get('u_aaaaaa');
            const w = (x, k) => (x ? k + (x.sha === s1 ? 1 : x.sha === s2 ? 2 : '?') : null);
            const what = it ? [N.ud.has('u_aaaaaa') ? w(it.good, 'good') : null, it.fresh && !N.ud._refused(it, it.fresh) ? w(it.fresh, 'new') : null].concat(it.bads.map((b) => w(b, 'bad'))).filter(Boolean).join(' ') || 'none' : 'none';
            met[what] = (met[what] || 0) + 1;
            if (S.may.indexOf(what) < 0) bad.push('write ' + n + ': ' + what);
            // an own dashboard is up only when a trial was passed with those very bytes
            await N.wait(300);
            if (/^u_/.test(N.up()) && !/good/.test(what)) bad.push('write ' + n + ': drawn as ' + what);
            if ((files(N.dir) || []).some((x) => /\.tmp$/.test(x))) bad.push('write ' + n + ': a .tmp stays');
            if (N.E.errors().length) bad.push('write ' + n + ': ' + N.E.errors()[0].slice(0, 120));
            // and the card can be written again: the next list brings everything in order
            const want = N.ud.offer([file(v2).x]); for (const x of want) await N.ud.take(x, file(v2).body); await N.ud.io;
            const end = N.ud.items.get('u_aaaaaa'); if (!end || ![end.good, end.fresh].concat(end.bads).some((x) => x && x.sha === s2)) bad.push('write ' + n + ': the newest never came');
            N.stop();
        }
        ok(!bad.length && cuts >= 3, '8 the power cut at each of the ' + cuts + ' writes as ' + name + ': the card is whole, nothing unproven is drawn', J(bad.slice(0, 5)) + ' ' + J(met));
    }
};

/* ---------------- the job ---------------- */
/** A server of answers for the job: its files, what it was asked. */
function serverOf(list) {
    const S = { files: list, asked: [], next: null, spoil: null };
    S.get = (p, o) => {
        S.asked.push(p);
        const no = (status, error, more) => Object.assign({ status, json: error ? { ok: false, error } : null, body: null, etag: null, sha: null, len: null, retryAfter: null, err: null }, more);
        if (S.next) { const f = S.next; return Promise.resolve(f(no)); }
        if (/^\/api\/v1\/dash\/index\?f=1&h=/.test(p)) return Promise.resolve(no(200, null, { json: { ok: true, format: 1, items: S.files.map((f) => f.x) } }));
        const f = S.files.find((x) => p === '/api/v1/dash?id=' + x.x.id);
        if (!f || !o || o.max !== 65536) return Promise.resolve(no(404, 'none_yet'));
        const body = S.spoil ? S.spoil(f.body) : f.body;
        return Promise.resolve(no(200, null, { body, sha: f.x.sha, len: String(f.body.length) }));
    };
    return S;
}
async function jobOf(o) {
    const C = o.C || await car(), up = { jobs: [], pokes: 0, paired: true, addJob(j) { this.jobs.push(j); return () => { this.jobs = []; }; }, nudge() { this.pokes++; }, view() { return { host: this.paired ? 'cars.example' : null, paired: this.paired }; } };
    const S = serverOf(o.files || []), job = new DashJob({ dash: C.ud, up, log: { info: (t) => C.logs.push('info ' + t), warn: (t) => C.logs.push('warn ' + t), error: (t) => C.logs.push('error ' + t) } });
    job.start();
    const K = { C, up, S, job, j: up.jobs[0] };
    /** The link's loop for a while: one get a turn, as rec_upload.js gives it. */
    K.turns = async (max) => { let n = 0; while (n < (max || 40)) { const d = K.j.dueIn(); if (d === null || d > 0) break; let used = false; await K.j.run((p, q) => { if (used) return Promise.resolve({ status: 0, err: { code: 'EBUSY' } }); used = true; return S.get(p, q); }); n++; } await C.ud.io; return n; };
    return K;
}
T[9] = async () => {
    let K = await jobOf({ files: [file(doc('u_aaaaaa', 1)), file(doc('u_bbbbbb', 1))] });
    ok(K.j.name === 'dash' && K.j.low === true && K.j.dueIn() === 0, '9 at the app\'s start it asks');
    const n = await K.turns();
    ok(n === 4 && same(K.S.asked, ['/api/v1/dash/index?f=1&h=', '/api/v1/dash?id=u_aaaaaa', '/api/v1/dash?id=u_bbbbbb', '/api/v1/dash/index?f=1&h=aaaaaao1.bbbbbbo1']) && K.C.ud.items.size === 2, '9 the list, one file a turn, and a last word of what the car has now', J(K.S.asked));
    const due = K.j.dueIn(); ok(due > 599000 && due <= 600000, '9 then every ten minutes', due);
    await K.C.later(600000); K.S.asked.length = 0; await K.turns(); ok(K.S.asked.length === 1, '9 nothing new: one question', J(K.S.asked));
    for (const [what, kick, wait, asks] of [['the page opens', 'page', 61000, 1], ['the page opens twice in a minute', 'page', 1000, 0], ['a drive begins', 'drive', 1000, 1], ['«Проверить сейчас»', 'now', 1000, 1]]) {
        await K.C.later(wait); K.S.asked.length = 0; K.job.kick(kick); await K.turns(); ok(K.S.asked.length === asks, '9 ' + what + ': ' + (asks ? 'asked at once' : 'not asked again'), J(K.S.asked));
    }
    K.up.paired = false; ok(K.j.dueIn() === null, '9 without a paired server: nothing to do'); K.up.paired = true;
    // the server's other answers; nothing of them takes anything away
    const saw = K.C.ud.checked;
    for (const [what, f, why, ms, turns] of [
        ['404 none_yet', (no) => no(404, 'none_yet', { retryAfter: 1000 }), 'later', 3600000, 1],
        ['404 of an older server', (no) => no(404, 'not_found'), 'old', 86400000, 1],
        ['422 of a newer format', (no) => no(422, 'format_unsupported'), 'old', 86400000, 1],
        ['400', (no) => no(400, 'bad_request'), 'bad', 3600000, 1],
        ['a list that is not one', (no) => no(200, null, { json: { ok: true, format: 1, items: [{ id: '../../x', rev: 1, sha: 'x', bytes: 5, name: 'x' }] } }), 'bad', 3600000, 1],
        ['an HTML page with 200', (no) => no(200), 'bad', 3600000, 1],
        ['401', (no) => no(401, 'unknown_car'), 'refused', null, 6],
        ['no internet', () => ({ status: 0, json: null, body: null, err: { code: 'ETIMEDOUT' } }), 'net', null, 6],
        ['500', (no) => no(500), 'net', null, 6],
    ]) {
        K.job.kick('now'); K.S.next = f; const m = await K.turns(); const d = K.j.dueIn(); K.S.next = null;
        ok(m === turns && K.job.view().why === why && d > 0 && Math.abs(d - (ms || 3600000)) < 2000 && K.C.ud.items.size === 2 && !K.C.ud.items.get('u_aaaaaa').gone && K.C.ud.checked === saw, '9 ' + what + ': everything stays, asked again ' + (ms ? 'in ' + ms / 3600000 + ' h' : 'as the link allows, after six an hour\'s rest'), J([m, K.job.view(), d]));
    }
    K.job.kick('drive'); ok(K.j.dueIn() > 0, '9 a drive\'s start does not break that rest');
    K.job.kick('now'); await K.turns(); ok(K.job.view().why === null && K.C.ud.checked >= saw, '9 «Проверить сейчас» does');
    K.C.stop();
    // wrong bytes
    for (const [what, spoil] of [['cut short', (b) => b.slice(0, b.length - 7)], ['one byte wrong', (b) => { const c = Buffer.from(b); c[40] ^= 1; return c; }], ['ten megabytes', () => Buffer.alloc(10485760)]]) {
        K = await jobOf({ files: [file(doc('u_aaaaaa', 1))] }); K.S.spoil = spoil; await K.turns();
        const gets = K.S.asked.filter((p) => /\?id=/.test(p)).length, none = files(K.C.dir);
        ok(gets === 3 && !K.C.ud.items.size && !(none || []).some((x) => /u_/.test(x)), '9 a file ' + what + ': thrown away, asked for three times', J([gets, none]));
        await K.C.later(3600000); await K.turns(); const h1 = K.S.asked.filter((p) => /\?id=/.test(p)).length; K.S.spoil = null; await K.C.later(86400000); await K.turns();
        ok(h1 === 3 && K.C.ud.items.size === 1, '9 a file ' + what + ': then once a day', J([h1, K.C.ud.items.size])); K.C.stop();
    }
    // a refusal is told once, with the reason
    { K = await jobOf({ files: [file(doc('u_aaaaaa', 1, { need: ['hologram'] }))] }); await K.turns(); const q = K.S.asked.filter((p) => /index/.test(p)); await K.C.later(600000); await K.turns(); const q2 = K.S.asked.filter((p) => /index/.test(p));
        ok(q.length === 2 && q[1] === '/api/v1/dash/index?f=1&h=aaaaaar1&e=aaaaaa.need' && q2[2] === '/api/v1/dash/index?f=1&h=aaaaaar1' && K.S.asked.filter((p) => /\?id=/.test(p)).length === 1, '9 a refused file: fetched once, the reason told once', J(K.S.asked)); K.C.stop(); }
    // the log
    ok(!K.C.logs.concat(K.S.asked).some((l) => /Проба|aaaaaa.*Проба/.test(l)), '9 no name of a dashboard in the log');
    await T.link();
};

/** Its place on the real link (rec_upload.js): the cameras first, whoever was added first; one turn in five while trips wait. */
T.link = async () => {
    const Up = require(path.join(SHARED, 'rec_upload.js'));
    const run = async (jobs, waiting, steps) => {
        const u = Object.create((Up.Uploader || Up).prototype), order = [];
        Object.assign(u, { _jobs: [], _jobTurn: false, _lowSteps: 0, _gen: 1, _running: true, _cfg: { paired: true, host: 'x' }, now: () => Date.now(), mono: () => 1, _ip: () => Promise.resolve('127.0.0.1'), _readLease: () => Promise.resolve({ state: 'online' }),
            _blockNow: () => null, _active: () => true, _list: () => ({ length: waiting }), _jobStep: (j) => { order.push(j.name); if (j.once) j.n--; return Promise.resolve(0); }, _sendStep: () => { order.push('trip'); return Promise.resolve(0); }, _oops: (a, e) => { throw e; } });
        jobs.forEach((j) => { j.n = j.once || 1; u._jobs.push(Object.assign(j, { dueIn: () => (j.n > 0 ? 0 : 1000) })); });
        for (let i = 0; i < steps; i++) await u._cycle();
        return order.join(' ');
    };
    const cams = (n) => ({ name: 'cams', once: n }), dash = (n) => ({ name: 'dash', low: true, once: n });
    ok(await run([dash(2), cams(2)], 0, 4) === 'cams cams dash dash', '9 the cameras\' pack goes before it, though added after it');
    const a = await run([cams(3)], 9, 6), b = await run([cams(3), dash(1)], 9, 6);
    ok(a === b && a === 'trip cams trip cams trip cams', '9 with trips waiting the cameras take the turns they always took', J([a, b]));
    ok(await run([dash(9)], 9, 11) === 'trip trip trip trip dash trip trip trip trip dash trip', '9 with trips waiting it takes one turn in five', await run([dash(9)], 9, 11));
};

T[10] = async () => {
    const all = []; for (let i = 0; i < 12; i++) { const d = doc('u_m' + String(10000 + i), 999); d.thumb = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAARgAAABp' + 'A'.repeat(46000); all.push(file(d)); }
    const K = await jobOf({ files: all });
    if (global.gc) global.gc();
    const m0 = process.memoryUsage(); await K.turns(60); K.C.ud.items.forEach((it) => K.C.ud._proof(it.fresh)); if (global.gc) global.gc();
    const m1 = process.memoryUsage(), held = Array.from(K.C.ud.items.values()).reduce((a, it) => a + it.fresh.body.length, 0);
    ok(K.C.ud.items.size === 12 && held < 12 * 65536 && all[0].body.length > 46000, '10 twelve of the largest: ' + Math.round(held / 1024) + ' KB kept', Math.round((m1.rss - m0.rss) / 1048576) + ' MB rss');
    const q = K.S.asked.map((p) => p.length), longest = Math.max.apply(null, q);
    const bad = Array.from(K.C.ud.items.values())[0]; K.C.ud._bad(bad, bad.fresh, 'throw'); const r = K.C.ud.report(), full = ('/api/v1/dash/index?f=1&h=' + r.h + '&e=' + r.e.split('.')[0] + '.' + 'x'.repeat(10)).length;
    ok(longest <= 178 && full <= 200 && r.h.split('.').length === 12, '10 its longest question fits the link\'s 200 characters', longest + ' ' + full);
    K.C.stop();
};

/* ---------------- the whole way ---------------- */
T[11] = async () => {
    const major = Number(process.versions.node.split('.')[0]);
    if (major < 20) return skip('11 the whole way with a real receiver', 'Node 20 or later (this is ' + process.version + ')');
    if (!fs.existsSync(path.join(__dirname, '..', 'server', 'lib', 'dash_web.js'))) return skip('11 the whole way with a real receiver', 'the receiver of this tree is older than 0.44.0');
    const cp = require('child_process');
    // the virtual clock of this process is no clock for a server: the receiver runs in its own, the requests go by a third
    const r = cp.spawnSync(process.execPath, [path.join(__dirname, 'user_dash_e2e.js')], { encoding: 'utf8', timeout: 90000 });
    let got = null;
    try { got = JSON.parse(r.stdout.trim().split('\n').pop()); } catch (e) { got = null; }
    if (!ok(r.status === 0 && got && got.ok, '11 a real receiver: saved, sent and fetched by the real link with its job', (r.stdout + r.stderr).slice(-600))) return undefined;
    ok(got.index === 200 && got.file === 200 && got.sha === sha(Buffer.from(got.body, 'base64')) && got.sent === got.sha, '11 the bytes the car got are the bytes that were sent', J([got.index, got.file, got.sent, got.sha]));
    ok(got.states.join(' ') === 'sent car refused', '11 the site says so: sent, in the car, refused with the reason', J([got.states, got.why]));
    const C = await car(), body = Buffer.from(got.body, 'base64');
    let texts = 0;
    ok(await C.ud.take(got.item, body) === null, '11 the car takes them');
    sent = () => { texts++; }; const t = C.ud.choose('hudLayout', got.item.id); await C.wait(1000); sent = null;
    ok(t.trial === true && C.up() === got.item.id && texts > 10 && C.h.widgets.has('e_speed') && !C.E.errors().length, '11 and the played renderer shows them', J([C.up(), texts]));
    await C.wait(61000); ok(C.ud.has(got.item.id) && C.store.values.c_hudLayout === got.item.id, '11 60 s on they are his theme');
    C.stop();
    return undefined;
};

/* ---------------- the little pictures ---------------- */
T[12] = async () => {
    const zlib = require('zlib'), PD = require(path.join(SHARED, 'page_dash.js'));
    const dumb = ['layers', 'area', 'shader', 'moving', 'pixels', 'fonts', 'flow', 'big', 'elements', 'texts', 'bytes'].filter((k) => !/^(too heavy: |слишком тяж)/.test(PD.whyText(k)));
    ok(!dumb.length, '12 a refusal by any limit of the format says «слишком тяжёлая» and of what', dumb.join());
    const part = (t, d) => { const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length, 0); b.write(t, 4, 'latin1'); d.copy(b, 8); return b; };
    const SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]);
    const ihdr = (w, h, o) => { const b = Buffer.alloc(13); b.writeUInt32BE(w, 0); b.writeUInt32BE(h, 4); b[8] = o.depth || 8; b[9] = o.type; b[12] = o.lace || 0; return part('IHDR', b); };
    // our own packer: rows filtered with filter f (row number % 5 when f is 'all'), straight from PNG's description
    const CH = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
    const pack = (px, w, h, type, f) => {
        const ch = CH[type], row = w * ch, out = Buffer.alloc((row + 1) * h), at = (y, i) => (y < 0 || i < 0 ? 0 : px[y * row + i]);
        for (let y = 0; y < h; y++) {
            const k = f === 'all' ? y % 5 : f; out[y * (row + 1)] = k;
            for (let i = 0; i < row; i++) {
                const a = at(y, i - ch), b = at(y - 1, i), c = i < ch ? 0 : at(y - 1, i - ch), p = a + b - c;
                const near = [[Math.abs(p - a), a], [Math.abs(p - b), b], [Math.abs(p - c), c]].reduce((m, x) => (x[0] < m[0] ? x : m))[1];
                out[y * (row + 1) + 1 + i] = (px[y * row + i] - [0, a, b, (a + b) >> 1, near][k]) & 255;
            }
        }
        return out;
    };
    const png = (w, h, o, raw, extra) => Buffer.concat([SIG, ihdr(w, h, o)].concat(extra || [], part('IDAT', zlib.deflateSync(raw)), part('IEND', Buffer.alloc(0))));
    const read = (b) => new Promise((r) => { let n = 0; try { PD.decode(b, (v) => { if (++n === 1) r(v); else ok(false, '12 one answer a picture'); }); } catch (e) { ok(false, '12 a picture never throws', e && e.message); r(null); } });
    const w = 23, h = 11, bad = [];
    for (const type of [0, 2, 3, 4, 6]) {
        const ch = CH[type], px = crypto.randomBytes(w * h * ch), pal = crypto.randomBytes(256 * 3), alpha = crypto.randomBytes(100);
        const want = Buffer.alloc(w * h * 4);
        for (let i = 0; i < w * h; i++) {
            const p = px.slice(i * ch, i * ch + ch), c = type === 3 ? [pal[p[0] * 3], pal[p[0] * 3 + 1], pal[p[0] * 3 + 2], p[0] < 100 ? alpha[p[0]] : 255] : type === 0 ? [p[0], p[0], p[0], 255] : type === 4 ? [p[0], p[0], p[0], p[1]] : type === 2 ? [p[0], p[1], p[2], 255] : [p[0], p[1], p[2], p[3]];
            c.forEach((v, k) => { want[i * 4 + k] = v; });
        }
        for (const f of [0, 1, 2, 3, 4, 'all']) {
            const got = await read(png(w, h, { type }, pack(px, w, h, type, f), type === 3 ? [part('PLTE', pal), part('tRNS', alpha)] : []));
            if (!got || got.w !== w || got.h !== h || !got.px.equals(want)) bad.push('type ' + type + ' filter ' + f);
        }
    }
    ok(!bad.length, '12 every 8-bit kind of PNG with every filter: the pixels that were packed', bad.join(', '));
    const fine = png(w, h, { type: 2 }, Buffer.alloc((w * 3 + 1) * h)), hostile = {
        'nothing': Buffer.alloc(0), 'only its signature': SIG, 'not a PNG': crypto.randomBytes(500), 'cut in the middle': fine.slice(0, fine.length - 25), 'no picture in it': Buffer.concat([SIG, ihdr(w, h, { type: 2 }), part('IEND', Buffer.alloc(0)), Buffer.alloc(9)]),
        'interlaced': png(w, h, { type: 2, lace: 1 }, Buffer.alloc((w * 3 + 1) * h)), '16 bits': png(w, h, { type: 2, depth: 16 }, Buffer.alloc((w * 6 + 1) * h)), 'an unknown kind': png(w, h, { type: 7 }, Buffer.alloc((w * 3 + 1) * h)),
        'a palette missing': png(w, h, { type: 3 }, Buffer.alloc((w + 1) * h)), '0 wide': png(0, h, { type: 2 }, Buffer.alloc(h)), '4 billion wide': png(0xffffffff, 0xffffffff, { type: 6 }, Buffer.alloc(100)), 'larger than a picture may be': png(4000, 4000, { type: 0 }, Buffer.alloc(100)),
        '50 MB in 50 KB': png(w, h, { type: 2 }, Buffer.alloc(50e6)), 'too few rows': png(w, h, { type: 2 }, Buffer.alloc(w * 3 + 1)), 'not packed': Buffer.concat([SIG, ihdr(w, h, { type: 2 }), part('IDAT', crypto.randomBytes(300)), part('IEND', Buffer.alloc(0))]),
        'a length past its end': (() => { const b = Buffer.from(fine); b.writeUInt32BE(0x7fffffff, 33); return b; })(),
    };
    const taken = [], t0 = clock.realNow();
    for (const k of Object.keys(hostile)) if (await read(hostile[k])) taken.push(k);
    for (let i = 0; i < 300; i++) { const b = Buffer.from(fine); for (let j = 0; j < 1 + i % 5; j++) b[crypto.randomBytes(2).readUInt16BE(0) % b.length] = crypto.randomBytes(1)[0]; const v = await read(b); if (v && v.px.length !== v.w * v.h * 4) taken.push('spoilt ' + i); }
    ok(!taken.length && clock.realNow() - t0 < 5000, '12 none of ' + Object.keys(hostile).length + ' hostile ones is drawn, 300 spoilt ones end too: no throw, no wait', taken.join(', ') + ' ' + (clock.realNow() - t0) + ' ms');
    // scaling: an even colour stays, half of it transparent goes half dark over black
    const even = (a) => { const px = Buffer.alloc(40 * 20 * 4); for (let i = 0; i < 800; i++) { px[i * 4] = 200; px[i * 4 + 1] = 100; px[i * 4 + 2] = 40; px[i * 4 + 3] = a; } return { w: 40, h: 20, px }; };
    const all = (b, c) => { for (let i = 0; i < b.length; i += 4) for (let k = 0; k < 4; k++) if (Math.abs(b[i + k] - c[k]) > 1) return false; return true; };
    ok(all(PD.scaled(even(255), 224, 84), [200, 100, 40, 255]) && all(PD.scaled(even(255), 13, 7), [200, 100, 40, 255]) && all(PD.scaled(even(128), 13, 7), [100, 50, 20, 255]), '12 scaled up and down over black');
};

T[13] = async () => {
    const cc = (C, n) => C.h.alerts.cc({ numberCheckControlMessage1: n, numberCheckControlMessage2: 0, numberCheckControlMessage3: 0 });
    const begin = async () => { const C = await car(); await C.take(doc('u_aaaaaa', 1)); C.ud.choose('hudLayout', 'u_aaaaaa'); await C.wait(10000); return C; };
    const follow = async (C) => { const r = { s: 0, v: null, on: false, turns: 0 }; let was = C.h.demoPlaying(); while (C.ud.trial && r.s < 100) { r.on = C.h.demoPlaying(); r.v = Math.round(C.h.car.data().speed || 0); if (r.on !== was) r.turns++; was = r.on; await C.wait(250); r.s += 0.25; } return r; };
    { const C = await begin(), a = C.h.demoPlaying(); cc(C, 14); await C.wait(1000); const b = C.h.demoPlaying(), v = C.ud.view().trial; await C.wait(4000); cc(C, 0); await C.wait(1000);
        const c = C.h.demoPlaying(), left = [Math.round(C.h.demo.left() / 1000), Math.round(C.ud.view().trial.left / 1000)], plate = C.h.alerts.demo.playing(), r = await follow(C);
        ok(a && !b && !v.demo && !v.over && c && plate && Math.abs(left[0] - left[1]) <= 1, '13 a BMW message for 5 s at second 10 of an own dashboard\'s trial: the drive and its plate go on where the trial is', J([a, b, v, c, plate, left]));
        ok(r.on && r.v === 0 && r.turns === 0 && C.ud.has('u_aaaaaa') && C.ud.view().last.drive === true && !C.E.errors().length, '13 ... and end with it at a standstill; it is passed', J([r, C.ud.view().last])); C.stop(); }
    { const C = await begin(); C.h.stopDemo(); await C.wait(500); const v = C.ud.view().trial; cc(C, 14); await C.wait(5000); cc(C, 0); const r = await follow(C);
        ok(v.over === true && !v.demo && !r.on && r.turns === 0 && C.ud.has('u_aaaaaa'), '13 Stop pressed: it stays stopped, after a message too, and the page is told', J([v, r])); C.stop(); }
    { const C = await begin(); cc(C, 14); await C.wait(1000); C.h.stopDemo(); await C.wait(1000); cc(C, 0); const r = await follow(C);
        ok(!r.on && r.turns === 0 && C.ud.has('u_aaaaaa'), '13 Stop pressed while a message has the drive stopped: it does not go on', J(r)); C.stop(); }
    { const C = await begin(); cc(C, 14); let ran = 0; for (let i = 0; i < 136; i++) { await C.wait(250); if (C.h.demoPlaying()) ran += 250; } cc(C, 0); await C.wait(1000); const b = C.h.demoPlaying();
        ok(ran === 0 && b, '13 a message the car lists for 34 s, longer than our box has it: no drive beside BMW\'s plate, then it goes on', J([ran, b])); C.stop(); }
    { const C = await car(); await C.take(doc('u_aaaaaa', 1)); cc(C, 21); await C.wait(32000); C.ud.choose('hudLayout', 'u_aaaaaa'); await C.wait(5000); const a = C.h.demoPlaying(); C.h.client.emit('target', 'panel', 'waiting', 'none', 'slot locked'); await C.wait(500); cc(C, 0); await C.wait(500); cc(C, 21); await C.wait(14000);
        C.h.client.emit('target', 'panel', 'shown', 'us', ''); let ran = 0; for (let i = 0; i < 80; i++) { await C.wait(250); if (C.h.demoPlaying()) ran += 250; } const box = C.h.alerts.realNow(), on = !!C.ud.trial; cc(C, 0); await C.wait(1000); const b = C.h.demoPlaying();
        ok(a && box === null && on && ran === 0 && b, '13 a message that stood there before the pick goes and comes back while the slot is locked: no drive beside it, then it goes on', J([a, box, on, ran, b])); C.stop(); }
    { const C = await begin(); await C.wait(250); await C.wait(250); const a = C.ud.view().trial.dark; C.h.client.emit('target', 'panel', 'waiting', 'none', 'slot locked'); await C.wait(3000); const v = C.ud.view().trial; await C.wait(3000); const x = C.ud.view().trial; C.h.client.emit('target', 'panel', 'shown', 'us', ''); await C.wait(500); const e = C.ud.view().trial;
        ok(a === false && v && v.dark === true && x.left === v.left && e.dark === false && e.left < x.left, '13 the cluster\'s slot locked: the page is told that nothing shows, the seconds stand', J([a, v, x, e])); C.stop(); }
};

(async () => {
    const only = (process.argv.find((a) => /^--only=/.test(a)) || '').slice(7).split(',').filter(Boolean);
    for (const k of ['1', '2', '2.5', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', '13']) {
        if (only.length && only.indexOf(k) < 0) continue;
        const t = clock.realNow();
        try { await T[k](); } catch (e) { ok(false, k + ' the checks themselves', e && e.stack || e); }
        if (VERBOSE) console.log('     ' + k + ': ' + (clock.realNow() - t) + ' ms');
    }
    ok(!clock.thrown.length, 'no throw reached a timer', clock.thrown[0]);
    console.log((failed ? 'FAILED ' + failed + ', ' : '') + 'passed ' + passed + (skipped ? ', skipped ' + skipped : ''));
    process.exit(failed ? 1 : 0);
})();
