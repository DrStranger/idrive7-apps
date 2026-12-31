#!/usr/bin/env node
'use strict';
/**
 * link_check.js - the grant between Cat Clusters and the coming app Cat Link, and what goes with it (0.46.0): shared/link_desk.js, shm_box.js, values_out.js,
 * cams_remote.js, cams_shadow.js, the real recorder.js, cams.js, cams_show.js and faults_job.js under them, and a stand-in for Cat Link (link_stub.js).
 * One process, one made-up clock; two processes and random lives: link_life_check.js. Everything in it is made up.
 *
 *   node tools/link_check.js            ROOT=<tree>: the shared/ of another tree (one without link_desk.js fails at once)
 * Node 20 and Node 8.16.2.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const Module = require('module');
const cp = require('child_process');

const ROOT = process.env.ROOT || path.join(__dirname, '..'), SHARED = path.join(ROOT, 'shared'), KIT = path.join(ROOT, 'kit', 'runtime');
process.env.LINK_SHARED = SHARED;
const resolve = Module._resolveFilename;
Module._resolveFilename = function (r, parent, a, b) { const m = /^\.\/kit\/(.+)$/.exec(r); return resolve.call(this, m && parent && parent.filename && parent.filename.indexOf(SHARED) === 0 ? path.join(KIT, m[1]) : r, parent, a, b); };
if (!fs.existsSync(path.join(SHARED, 'link_desk.js'))) { console.log('FAIL no shared/link_desk.js in ' + ROOT + '\n0 ok, 1 failed'); process.exit(1); }
const S = (n) => require(path.join(SHARED, n + '.js'));
const { BoxOut, BoxIn } = S('shm_box'), Desk = S('link_desk'), Values = S('values_out'), Remote = S('cams_remote'), Shadow = S('cams_shadow'), CamsShow = S('cams_show'), F = S('rec_format');
const Stub = require('./link_stub');

let good = 0, bad = 0;
const J = JSON.stringify;
function ok(c, t, more) { if (c) good++; else bad++; console.log((c ? 'ok   ' : 'FAIL ') + t + (c || more === undefined ? '' : ': ' + more)); }
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'linkcheck-'));
let seq = 0;
const folder = () => { const d = path.join(TMP, 'd' + (++seq)); fs.mkdirSync(d); return d; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const read = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch (e) { return null; } };

/** One car: its clock, its /dev/shm, the owner's settings, the desk with its parts. */
function world(o) {
    o = o || {};
    const w = { c: { mono: 5e6, up: 5e6, wall: Date.UTC(2026, 11, 30, 12), boot: 'boot-1' }, shm: folder(), data: folder(), linkData: folder(), lines: [], sets: [], moment: null, trip: false, running: false, speed: 50, fes: Infinity, job: null, jobs: 0, scans: 0, mapsDone: 0 };
    w.v = Object.assign({ recOn: true, camsOn: true, camsWhere: 'both', camsTol: 5, units: 'metric' }, o.values);
    w.rows = { recOn: { key: 'recOn' }, camsOn: { key: 'camsOn' } };
    const fns = [];
    w.settings = { get: (k) => w.v[k], set: (k, x) => { w.sets.push([k, x]); w.v[k] = x; fns.forEach((f) => f(k, x)); }, onChange: (f) => { fns.push(f); return () => {}; }, item: (k) => w.rows[k] };
    w.log = { info: (t) => w.lines.push(t), warn: (t) => w.lines.push('W ' + t), error: (t) => w.lines.push('E ' + t) };
    w.clocks = { mono: () => w.c.mono, uptime: () => w.c.up, boot: () => w.c.boot };
    w.go = (ms) => { w.c.mono += ms; w.c.up += ms; w.c.wall += ms; };
    w.sleep = (ms) => { w.c.up += ms; w.c.wall += ms; };
    w.own = { st: { cam: null, sec: null }, roles() {}, status: () => w.own.st, view: () => ({ pos: { state: 'ok' }, data: { src: 'server' }, counts: null }) };
    w.recorder = { get carId() { return 'car-made-up'; }, roles() { w.asked = (w.asked || 0) + 1; } };
    w.mk = () => {
        w.d = new Desk(Object.assign({ dataDir: w.data, version: '0.46.0', log: w.log, settings: w.settings, base: w.shm, now: () => w.c.wall, timers: false }, w.clocks)).open();
        w.show = new CamsShow({ cams: w.own, settings: w.settings, given: () => w.d.given('cams'), log: w.log, extras: null, hooks: { stage: () => 'D', demo: () => false }, mono: () => w.c.mono, setInterval: () => 1, clearInterval() {} });
        return w;
    };
    w.start = () => {
        w.d.start(Object.assign({ recorder: w.recorder, cams: w.own, show: w.show, up: { view: () => ({ host: 'rec.example.test', paired: true }) }, store: { stats: () => ({ unsentSegs: 3 }), car: 'car-made-up' },
            helper: { scan: () => { w.scans++; return Promise.resolve('ok'); }, mapLog: () => Promise.resolve({ gz: zlib.gzipSync('map'), done: () => { w.mapsDone++; } }) },
            faults: () => { w.jobs++; return (w.job = { busy: false, on: false, start() { this.on = true; }, stop() { this.on = false; }, leave() { this.left = true; } }); },
            logPath: path.join(w.data, 'cat_clusters.log'), trip: () => w.trip, moment: () => w.moment, quiet: () => !!w.quiet, running: () => w.running, fesAge: () => w.fes, speed: () => w.speed }, o.parts));
        return w;
    };
    w.link = () => { w.l = new Stub(Object.assign({ dataDir: w.linkData, base: w.shm }, w.clocks)); w.l.asks = { rec: true, cams: true, faults: true }; w.l.step(); return w.l; };
    /** n seconds: Cat Link, then the desk. */
    w.run = (n) => { for (let i = 0; i < n; i++) { w.go(1000); if (w.l) w.l.step(); w.d.tick(); } return w; };
    w.state = () => { const t = read(path.join(w.shm, 'cat-clusters', 'state.json')); return t && JSON.parse(t); };
    w.has = () => J((w.state() || {}).has);
    return w;
}

/* ---------------- 1. the files ---------------- */
function boxes() {
    const c = { mono: 1e6, up: 2e6, boot: 'b' }, clocks = { mono: () => c.mono, uptime: () => c.up, boot: () => c.boot }, base = folder(), dir = path.join(base, 'cat-link');
    const out = new BoxOut(Object.assign({ app: 'cat_link', dir, name: 'state' }, clocks)), mk = () => new BoxIn(Object.assign({ app: 'cat_link', dir, name: 'state', ttl: 5000 }, clocks)), f = path.join(dir, 'state.json');
    const st = () => mk().read().state;
    ok(st() === 'none', '1 no folder: none');
    const mask = process.umask(0o077);
    ok(out.put({ x: 1 }), '1 written');
    process.umask(mask);
    ok((fs.statSync(f).mode & 0o777) === 0o644 && (fs.statSync(dir).mode & 0o777) === 0o755 && fs.readdirSync(dir).join() === 'state.json', '1 0644 in a folder of 0755 whatever the umask is, no tmp left', fs.readdirSync(dir).join());
    const r = mk(), a = r.read();
    ok(a.state === 'ok' && a.obj.x === 1 && a.age === 0 && r.read().same, '1 read back; an unchanged file is not read again');
    c.mono += 5000; c.up += 5000; ok(st() === 'ok', '1 as old as its ttl: ok'); c.mono += 1; c.up += 1; ok(st() === 'stale', '1 older: stale');
    out.put({ x: 1 }); c.up += 8 * 3600000;
    ok(c.mono === 1005001 && st() === 'stale' && mk().read().age === 8 * 3600000, '1 a night of the head unit asleep: old by /proc/uptime though the steady clock stood still');
    out.put({}); c.mono -= 2000; ok(st() === 'stale' || c.up > 0, '1 the older of the two ages'); c.mono += 2000;
    const w = (t) => { try { fs.unlinkSync(f); } catch (e) { /* none */ } fs.writeFileSync(f, t); return st(); }, head = { v: 1, app: 'cat_link', boot: 'b', t_mono: c.mono, t_up: c.up };
    const V = (x) => J(Object.assign({}, head, x));
    const rows = [['', 'broken'], ['{"v":1,"app":"cat_l', 'broken'], ['null', 'broken'], ['[1]', 'broken'], ['7', 'broken'], [V({ v: 2 }), 'version'], [V({ app: 'cat_faults' }), 'other'], [V({ boot: 'a' }), 'other'], [V({ boot: null }), 'other'],
        [V({ t_mono: 'x' }), 'broken'], [V({ t_mono: null }), 'broken'], [V({ t_up: 'x' }), 'broken'], [V({ t_mono: c.mono + 9e6, t_up: c.up + 9e6 }), 'stale'], ['x'.repeat(17000), 'big'], [V({}), 'ok'], [V({ t_up: null }), 'ok']];
    const wrong = rows.map((x) => [w(x[0]), x[1], x[0].slice(0, 60)]).filter((x) => x[0] !== x[1]);
    ok(!wrong.length, '1 ' + rows.length + ' files, torn, foreign, of another start, from the future, too big: each its word', J(wrong));
    fs.unlinkSync(f); fs.symlinkSync(path.join(base, 'x'), f); ok(st() === 'foreign', '1 a link: foreign'); fs.unlinkSync(f);
    fs.mkdirSync(f); ok(st() === 'foreign', '1 a folder: foreign'); fs.rmdirSync(f);
    if (cp.spawnSync('mkfifo', [f]).status === 0) { const t = Date.now(); ok(st() === 'foreign' && Date.now() - t < 1000, '1 a pipe: foreign, and nobody waits at it'); fs.unlinkSync(f); }
    w(V({})); fs.chmodSync(dir, 0o777); ok(st() === 'foreign', '1 a folder that anybody may write to: foreign');
    ok(out.put({}) && st() === 'ok', '1 its owner sets that right at the next write');
    fs.unlinkSync(f); fs.rmdirSync(dir); fs.writeFileSync(dir, 'x'); ok(!out.put({}) && st() !== 'ok', '1 a file where the folder should be: not written, no throw'); fs.unlinkSync(dir);
    fs.symlinkSync(base, dir); ok(!out.put({}), '1 a link where the folder should be: not written through'); fs.unlinkSync(dir);
}

/* ---------------- 2. without Cat Link ---------------- */
function alone() {
    const w = world().mk().start(), v0 = J(w.v);
    w.run(50); w.trip = true; w.run(50); w.d.drive('start'); w.d.drive('end:off'); w.trip = false; w.run(5);
    ok(!fs.readdirSync(w.shm).length && !fs.readdirSync(w.data).length, '2 no Cat Link: not a file in /dev/shm nor in data/', fs.readdirSync(w.shm).concat(fs.readdirSync(w.data)).join());
    ok(!w.sets.length && J(w.v) === v0 && !w.asked && w.show.cams === w.own && !w.rows.recOn.hidden, '2 ... no setting written, nobody told anything');
    ok(w.jobs === 1 && w.job.on && w.d.view() === null && !w.d.any(), '2 ... the fault list is carried here, and the pages have nothing to say');
    ok(w.d.give() === 'gone' && !w.d.any() && w.d.view() === null && !fs.readdirSync(w.data).length, '2 ... a press without Cat Link gives nothing');
    const rec = { want: (id) => (id === 'oil' ? 700 : 0), put(...a) { this.got = a; }, poll(p) { this.p = p; } }, h = w.d.hooks(rec);
    h.put('oil', 5, 9); h.poll('P');
    ok(h.want('oil') === 700 && h.want('boost') === 0 && J(rec.got) === '["oil",5,9]' && rec.p === 'P' && !w.d.values.dirty, '2 the hooks for the engine unit are the recorder\'s and nothing else');
    ok(!w.lines.length, '2 ... and not a line in the log', w.lines.join());
    // Faults alone
    fs.mkdirSync(path.join(w.shm, 'cat-faults')); w.quiet = true; w.run(1);
    ok(w.state() && w.state().diag === 'quiet' && w.has() === '{"rec":"mine","cams":"mine","faults":"mine"}' && w.d.view() === null, '2 with Faults here state.json says how it stands with the diagnostic link', J(w.state()));
    // left over, hostile: a file that says it holds everything
    const x = world().mk(), box = new BoxOut(Object.assign({ app: 'cat_link', dir: path.join(x.shm, 'cat-link'), name: 'state' }, x.clocks));
    x.start();
    const all = { rec: true, cams: true, faults: true };
    box.put({ ready: true, paired: true, asks: all, holds: all, scan: 5, log: 5, maps: 5, noshadow: true });
    x.run(30); box.put({ ready: true, paired: true, asks: all, holds: all, scan: 6, log: 5 }); x.run(3);
    ok(!x.d.any() && x.has() === '{"rec":"mine","cams":"mine","faults":"mine"}' && !x.sets.length && x.job.on && x.scans === 0 && fs.readdirSync(path.join(x.shm, 'cat-clusters')).join() === 'state.json' && !fs.readdirSync(x.data).length,
        '2 a hostile file that asks for and holds everything: nothing goes over, no scan, no log, without the owner\'s press');
    const y = world(); const b2 = new BoxOut(Object.assign({ app: 'cat_link', dir: path.join(y.shm, 'cat-link'), name: 'state' }, y.clocks)); b2.put({ ready: true, asks: all, holds: all });
    y.mk().start(); ok(!y.d.any() && y.has() === '{"rec":"mine","cams":"mine","faults":"mine"}', '2 ... nor when it lies there before the app starts');
}

/* ---------------- 3. the grant ---------------- */
function grants() {
    const w = world().mk().start(); w.link(); w.run(2);
    ok(w.d.view() && w.d.view().here && !w.d.view().ok && w.has() === '{"rec":"mine","cams":"mine","faults":"mine"}', '3 Cat Link asks: nothing goes over before the press');
    ['notP', 'moving', 'demo', 'trial'].forEach((m) => { w.moment = m; const r = w.d.give(); if (r !== m || w.d.any()) ok(false, '3 the press while ' + m, r); }); w.moment = null;
    ok(!w.d.any() && !w.sets.length, '3 the press while it moves, out of P, in a demo or a trial: refused');
    w.trip = true;
    ok(w.d.give() === null && !w.d.any() && w.d.view().why === 'trip', '3 the press with a trip open: kept, nothing goes over yet');
    const hand = JSON.parse(read(path.join(w.shm, 'cat-clusters', 'handover.json')));
    ok(hand.host === 'rec.example.test' && hand.car === 'car-made-up' && hand.settings.recOn === true && hand.settings.units === 'metric' && !/key|code|camsTol/.test(J(hand)), '3 handover.json: the server, whose car, the settings; no key', J(hand));
    w.run(20); ok(!w.d.any(), '3 ... not in 20 s of that trip');
    w.trip = false;
    ['notP', 'moving', 'demo', 'trial'].forEach((m) => { w.moment = m; w.run(3); }); ok(!w.d.any(), '3 ... nor after it out of P, in a demo, in a trial'); w.moment = null;
    const seen = []; const set = w.settings.set; w.settings.set = (k, x) => { seen.push([k, x, !!read(path.join(w.data, 'given.json')), w.has()]); set(k, x); };
    w.run(1);
    ok(J(w.d.g.rec) !== 'null' && w.v.recOn === false && w.has() === '{"rec":"given","cams":"mine","faults":"given"}', '3 parked, between trips: the trips and the fault list go, the cameras stay', w.has());
    ok(seen.length === 1 && seen[0][0] === 'recOn' && seen[0][2] && /"rec":"mine"/.test(seen[0][3]), '3 in this order: the flash, ours stops, and only then the word', J(seen));
    ok(w.rows.recOn.hidden === true && !w.rows.camsOn.hidden && !w.job.on && w.job.left && w.jobs === 1, '3 the row of the switch is hidden, the fault list\'s job stopped, its folder left');
    w.settings.set = set;
    w.run(1); ok(w.l.holds.rec && w.l.holds.faults && !w.l.holds.cams && w.d.live(), '3 Cat Link takes them up');
    w.l.driving = true; w.moment = 'notP'; ok(w.l.step().rec, '3 ... and records');
    ok(read(path.join(w.shm, 'cat-clusters', 'handover.json')) !== null, '3 the handover lies there until it is taken');
    w.l.more.took = { hand: hand.n }; w.run(1); ok(read(path.join(w.shm, 'cat-clusters', 'handover.json')) === null, '3 ... and goes then');
    // never by a timeout
    w.l.driving = false; w.moment = null; w.l = null; w.run(3600);
    ok(w.d.g.rec && w.has() === '{"rec":"given","cams":"mine","faults":"given"}' && w.v.recOn === false && w.d.view().silent, '3 Cat Link silent for an hour: nothing comes back by itself, the page says that it is silent');
    // a second door
    w.settings.set('recOn', true); ok(w.d.given('rec'), '3 the switch pressed in BMW\'s list: it is given all the same'); w.run(1); ok(w.v.recOn === false, '3 ... and a second later the flash says off again: an older version would go by it');
    w.mk().start(); ok(w.d.given('rec') && w.v.recOn === false && w.jobs === 1, '3 after a restart as before, the switch false again, no second job for the fault list');
    // back
    w.moment = 'notP'; ok(w.d.back() === 'notP' && w.d.given('rec'), '3 back: not while the lever is out of P');
    ['demo', 'trial'].forEach((m) => { w.moment = m; const r = w.d.back(), v = w.d.view(); ok(r === m && w.d.given('rec') && w.v.recOn === false && v.show === m, '3 back: not in a ' + m + ', and the page is told why', String(r)); }); w.moment = null; ok(w.d.view().show === null, '3 ... over: nothing in the way');
    ok(w.d.back() === null && !w.d.any() && w.v.recOn === true && w.has() === '{"rec":"mine","cams":"mine","faults":"mine"}' && w.job.on && !w.rows.recOn.hidden, '3 back, Cat Link silent: ours at once', w.has());
    ok(J(w.d.g.left) === '["rec","faults"]', '3 ... and it is kept that it never let go', J(w.d.g));
    // ... and it wakes up: its flash says that it holds the trips, our word says that it does not
    w.link(); w.l.driving = true; ok(!w.l.step().rec && !w.l.granted.rec, '3 ... a Cat Link that wakes up after that writes no row'); w.d.tick(); ok(w.d.g.left.length === 2, '3 ... its first word may be older than its look at ours: still kept'); w.run(4); ok(!w.d.g.left.length, '3 ... and once it says so, having heard us, it is forgotten');
    // back with Cat Link alive
    w.l.driving = false; w.d.give(); w.run(2); w.l.driving = true; w.l.step(); ok(w.l.trip && w.d.g.rec, '3 given again; it has a trip open');
    ok(w.d.back() === null && w.has() === '{"rec":"back","cams":"mine","faults":"back"}' && w.d.given('rec') && w.v.recOn === false, '3 back while it holds: first our word, ours still rests');
    const before = w.v.recOn; w.l.step(); ok(before === false && !w.l.trip && !w.l.holds.rec, '3 ... it ends its trip and lets go'); w.d.tick(); ok(w.v.recOn === true && !w.d.any() && !w.d.g.left.length, '3 ... then ours begins');
    // a demo begins between the press and Cat Link's letting go
    const dm = world().mk().start(); dm.link(); dm.d.give(); dm.run(2); dm.d.back(); dm.moment = 'demo'; dm.run(15); ok(!dm.l.holds.rec && dm.d.given('rec') && dm.v.recOn === false && dm.state().has.rec === 'back', '3 a demo begins while it lets go: nothing comes back in it'); dm.moment = null; dm.run(1); ok(!dm.d.any() && dm.v.recOn === true, '3 ... and all of it right after');
    const un = world().mk().start(); un.link(); un.trip = true; un.d.give(); un.trip = false; un.moment = 'demo'; ok(un.d.back() === null && un.d.g.ok === null, '3 nothing given yet: the press before can be taken back in a demo too');
    // Cat Link takes a role up at the very moment of the taking back, then the head unit restarts: his press counts, the switches are on again
    const sw = world().mk().start(); sw.link(); sw.d.give(); sw.run(2); sw.l.holds = {}; sw.l.granted = {}; const hold = Object.assign({}, sw.d.word.holds), lk = sw.d._look.bind(sw.d); let looks = 0;
    sw.d._look = () => { lk(); if (sw.d.word) sw.d.word.holds = looks++ ? Object.assign({}, hold) : { rec: false, cams: false, faults: false }; return sw.d.word; };
    ok(sw.d.back() === null && sw.has() === '{"rec":"back","cams":"mine","faults":"back"}' && sw.v.recOn === false, '3 taken up as he takes it back: it lets go first', sw.has());
    sw.c.boot = 'boot-2'; sw.l = null; sw.mk().start(); ok(sw.v.recOn === true && !sw.d.any(), '3 ... a restart meanwhile: ours records', J(sw.d.g));
    // this process frozen in the middle of a step: the time to let go runs from our word, and a moment that has passed gives nothing
    const fz = world().mk().start(), freeze = (n, then) => { const p = fz.d.out.put.bind(fz.d.out); fz.d.out.put = (x) => { if (--n === 0) { fz.go(22000); then(); } return p(x); }; }; fz.link(); fz.trip = true; fz.d.give(); fz.trip = false; freeze(1, () => { fz.moment = 'moving'; }); fz.d.tick(); ok(!fz.d.any() && fz.has().indexOf('given') < 0, '3 frozen on the way to a grant, then on the road: nothing is given', fz.has());
    fz.moment = null; fz.run(2); ok(fz.d.g.rec && fz.d.word.holds.rec, '3 ... parked again: given'); freeze(1, () => fz.l.out.put({ ready: true, paired: true, asks: fz.l.asks, holds: fz.l.holds, trip: true })); fz.d.back(); fz.d.tick(); ok(fz.d.given('rec') && fz.has().indexOf('"rec":"back"') > 0, '3 frozen in the taking back: Cat Link still gets its time to hear it', fz.has());
    // his own «off» after that is his: a Cat Link that still holds at the next start does not turn the recording on
    const ow = world().mk().start(); ow.d.g.left = ['rec']; ow.d._save(); ow.link(); ow.l.granted = { rec: true }; ow.settings.set('recOn', false); ow.l.from = -1e9; ow.l._roles(null); ow.l.out.put({ ready: true, paired: true, asks: {}, holds: { rec: true }, trip: true }); ow.mk().start(); const had = ow.d.given('rec'); ow.run(12); ok(had && !ow.d.any() && ow.v.recOn === false, '3 switched off by him, Cat Link still holding at the start: off it stays', J([had, ow.v.recOn]));
    // the app dies while Cat Link lets go: the press is not lost
    const m = world().mk().start(); m.link(); m.d.give(); m.run(2); m.d.back(); ok(m.d.given('rec') && m.d.g.going.length === 2, '3 a death while Cat Link lets go: the press lies on the flash');
    m.l = null; m.go(6000); m.mk().start(); ok(!m.d.any() && m.v.recOn && !m.d.g.going.length && !m.d.g.home.length, '3 ... the next start finishes it', J(m.d.g));
    // it does not let go
    w.l.driving = false; w.run(1); w.d.give(); w.run(2); const box = w.l.out, lie = { ready: true, asks: {}, holds: { rec: true, cams: true, faults: true } }; w.l = null; w.d.back();
    let s = 0; while (w.d.any() && s < 60) { w.go(1000); box.put(lie); w.d.tick(); s++; } ok(s === Desk.LET_GO_MS / 1000 && w.v.recOn, '3 it says that it holds on: ours begins after ' + s + ' s all the same');
    // restart after such a taking back
    w.go(1000); box.put(lie); w.mk().start(); ok(w.d.given('rec') && w.has() === '{"rec":"back","cams":"mine","faults":"back"}', '3 ... the app starts anew while it still says so: it gets its 10 s'); s = 0; while (w.d.any() && s < 60) { w.go(1000); box.put(lie); w.d.tick(); s++; }
    ok(s === 10 && !w.d.any(), '3 ... and no more', String(s));
    // the flash
    // the power goes in the middle of the taking back: the flash says ours, the switch still says off
    const p = world().mk().start(); p.link(); p.d.give(); p.run(2); p.l = null; p.run(6); const keep = p.settings.set; p.settings.set = () => { throw new Error('dead'); }; p.d._save = (function (f) { return function () { if (!this.g.home.length) return true; return f.call(this); }; })(p.d._save); p.d.back(); p.settings.set = keep;
    ok(p.v.recOn === false && !JSON.parse(read(path.join(p.data, 'given.json'))).rec, '3 the power goes in the middle of a taking back'); p.mk().start(); ok(p.v.recOn === true && !p.d.any() && !p.d.g.home.length, '3 ... the next start finishes it: ours records');
    const q = world().mk().start(); q.link(); q.run(1); fs.chmodSync(q.data, 0o555);
    if (process.getuid() !== 0) { ok(q.d.give() === 'flash' && !q.d.any() && q.v.recOn, '3 the flash does not take the press: nothing goes over'); }
    fs.chmodSync(q.data, 0o755); q.d.give(); q.run(1); ok(q.d.g.rec && q.d.g.ok, '3 ... it does: given');
    fs.writeFileSync(path.join(q.data, 'given.json'), '{"v":1,"re'); q.mk().start();
    ok(!q.d.any() && q.v.recOn === false && q.d.view().here && q.lines.some((l) => /not whole/.test(l)), '3 given.json torn: nothing counts as given, and the switch stays off, not two recorders');
    [['[]'], ['{"v":2,"rec":{"at":1}}'], ['{"v":1,"rec":true,"ok":7,"left":["x"],"shadow":-3}']].forEach((t) => { fs.writeFileSync(path.join(q.data, 'given.json'), t[0]); q.mk(); if (q.d.any() || q.d.g.ok || q.d.g.left.length || q.d.g.shadow) ok(false, '3 given.json ' + t[0]); });
    const z = world().mk().start(); z.link(); z.l.asks = { rec: false, cams: false, faults: false }; z.l.step(); z.d.give(); z.run(5); ok(!z.d.any(), '3 what Cat Link does not ask for stays');
    z.l.asks.rec = z.l.asks.faults = true; z.l.more.paired = false; z.run(2); ok(z.d.g.rec && !z.d.g.faults, '3 the fault list only to a Cat Link that its server knows'); z.l.more.paired = true; z.job.busy = true; z.run(2); ok(!z.d.g.faults, '3 ... and not in the middle of a request'); z.job.busy = false; z.run(2); ok(!!z.d.g.faults, '3 ... then it goes');
    ok(Object.keys(z.state()).join() === 'v,app,boot,t_mono,t_up,ver,has,trip,demo,ok,shadow,diag,waiting,hand,scan,log,maps' && z.state().waiting === 3, '3 state.json: its members', Object.keys(z.state()).join());
}

/* ---------------- 4. the cameras ---------------- */
const CAM = (m, lim) => ({ cam: { kind: 'fixed', phase: 'ahead', m, warn: 400, lim: lim || 50, len: null, unofficial: false, drS: 0, cc: 'RS', n: 1 }, sec: null });
const NO = { cam: null, sec: null };
function shadow() {
    const s = new Shadow(0); let t = 0;
    const both = (a, b, n) => { for (let i = 0; i < n; i++) { s.feed(a, b, t); t += 250; } };
    const warn = (late) => { both(CAM(300), NO, late / 250); both(CAM(200), CAM(200), 20); both(NO, NO, 40); };
    for (let i = 0; i < 19; i++) warn(i % 3 * 250);
    ok(s.n === 19 && !s.passed(), '4 19 warnings the same, each at most 0.5 s later: 19', String(s.n)); warn(0); ok(s.passed(), '4 the twentieth: passed');
    warn(750); ok(s.n === 0, '4 one 0.75 s late: from 0 again'); warn(0); both(CAM(300), NO, 40); both(NO, NO, 40); ok(s.n === 0, '4 one that only we name: from 0 again');
    warn(0); both(NO, CAM(300, 80), 20); both(NO, NO, 40); ok(s.n === 1, '4 one that only Cat Link names: said, not counted'); both(CAM(300, 50), CAM(300, 80), 20); both(NO, NO, 40); ok(s.n === 0, '4 another limit is not the same');
    const line = s.drive(); ok(/^cams beside Cat Link: 23 the same, 2 only here, 2 only there, latest by 0\.8 s; 0 of 20 in a row$/.test(line) && s.drive() === '', '4 a drive\'s line', line);
}
function cameras() {
    const w = world().mk().start(); w.link(); w.d.give(); w.run(3);
    ok(w.d.g.rec && !w.d.g.cams && w.show.cams === w.own && w.d.shadow, '4 the trips are given; the cameras are ours and are compared');
    const drive = () => { w.moment = 'notP'; w.trip = true; for (let i = 0; i < 5; i++) { w.own.st = CAM(300); w.l.cams = Object.assign({ why: null, n: null }, CAM(300)); for (let k = 0; k < 8; k++) { if (k % 4 === 0) { w.l.step(); w.d.tick(); } w.d.compare(); w.go(250); } w.own.st = NO; w.l.cams = Object.assign({ why: null, n: null }, NO); for (let k = 0; k < 28; k++) { if (k % 4 === 0) { w.l.step(); w.d.tick(); } w.d.compare(); w.go(250); } } w.d.drive('end:off'); w.trip = false; w.moment = null; };
    drive(); drive(); drive(); w.run(2); ok(w.d.g.shadow === 15 && !w.d.g.cams, '4 three drives of five: 15 of 20', String(w.d.g.shadow)); ok(J(w.state().shadow) === '{"n":15,"need":20}' && w.state().ok === true, '4 ... and state.json says so, for Cat Link\'s page', J(w.state().shadow));
    w.mk().start(); w.run(2); ok(w.d.view().shadow === 15, '4 ... kept over a restart'); drive(); ok(!w.d.g.cams && w.d.g.shadow === 20, '4 20: not on the road'); w.run(1);
    ok(w.d.g.cams && w.show.cams === w.d.remote && w.v.camsOn === false && w.v.camsDraw === true && w.show.cfg().on === true && w.rows.camsOn.hidden, '4 ... at the next parking: the source is switched, camsOn false, camsDraw as camsOn was');
    // what the driver sees is the same from either
    w.run(1); const now = () => { w.show.m = null; w.show.cur = null; w.show.captures = 0; w.go(300); return J(w.show.note(w.c.mono)); };
    w.speed = 63; let same = 0; const list = [CAM(300), CAM(120, 90), { cam: { kind: 'zone', phase: 'in', m: 400, warn: 0, lim: 50, len: 900, unofficial: true, drS: 0, cc: 'FR', n: 2 }, sec: null }, { cam: { kind: 'mobile', phase: 'in', m: null, warn: 0, lim: null, len: 500, unofficial: false, drS: 0, cc: 'RS', n: 3 }, sec: null },
        { cam: null, sec: { phase: 'in', left: 900, len: 2000, avg: 88.4, ticket: false, sinceS: 40, lim: 80, unofficial: false, drS: 0, cc: 'RS', n: 4 } }, { cam: { kind: 'red', phase: 'ahead', m: 210, warn: 300, lim: 50, len: null, unofficial: false, drS: 4, cc: 'RS', n: 5 }, sec: null }, NO];
    list.forEach((x) => { w.show.cams = { status: () => Object.assign({ v: 1, seq: 1, on: true, speed: 63 }, x), view: w.own.view }; const a = now(); w.show.cams = w.d.remote; w.l.cams = Object.assign({ why: null, n: null }, x); w.go(300); w.l.step(); w.c.mono -= 300; w.c.up -= 300; const b = now(); if (a === b) same++; else console.log('     ' + a + '\n     ' + b); });
    ok(same === list.length, '4 ' + list.length + ' warnings and none: the same note on the cluster from Cat Link\'s file as from our own service', String(same));
    // the metres go on, the ttl
    w.l.cams = Object.assign({ why: null, n: null }, CAM(300)); w.speed = 90; w.l.step(); w.go(1000); ok(Math.round(w.d.remote.status().cam.m) === 275, '4 a second old at 90 km/h: 25 m less', String(w.d.remote.status().cam.m)); w.go(501); ok(w.d.remote.status().cam === null && w.d.remote.view().pos.state === 'absent', '4 older than 1.5 s: no camera, and the view says so');
    w.show.trip = { fast: 61000, faultShown: false }; ok(/КАМЕРЫ НЕ РАБОТАЮТ|CAMERAS NOT WORKING/.test(now()) && /Cat Link/.test(now()), '4 a dead Cat Link on a drive: the card after a minute, and it names Cat Link'); w.show.trip = null; w.show.fault = null;
    // Cat Link says why it has none
    const PC = S('page_cams'), says = ['off', 'law', null].map((y) => { w.l.cams = Object.assign({ why: y, n: null }, NO); w.go(1000); w.l.step(); w.d.tick(); return PC.cardLine({ cams: w.show, link: w.d, kget: (k) => w.v[k], E: {}, ctx: { log: w.log } }); });
    ok(w.d.remote.view().why === null && /Cat Link/.test(says[0].text) && /закон|law/.test(says[1].text) && says[0].tone !== 'green' && says[1].tone !== 'green' && says[2].tone === 'green', '4 its cameras switched off, or forbidden by law: the card says that, not «on»', J(says));
    if (w.d.g.cams) { w.settings.set('camsOn', true); w.run(1); ok(w.v.camsOn === false && w.v.camsDraw === true, '4 the switch pressed in BMW\'s list: off again, the drawing as he left it'); }
    // hostile cams.json
    let threw = 0, drawn = 0; const evil = [1, 'x', [], {}, { kind: 'fixed' }, { kind: 'fixed', phase: 'ahead', m: -5 }, { kind: 'fixed', phase: 'ahead', m: 1e99 }, { kind: 'fixed', phase: 'ahead', m: '5' }, { kind: 'x', phase: 'ahead', m: 5 }, { kind: 'fixed', phase: 'in', m: 5 }, { kind: '__proto__', phase: 'ahead', m: 5 }];
    evil.forEach((x) => { w.l.cams = { cam: x, sec: x, why: x, n: x }; w.l.step(); try { if (w.d.remote.status().cam || w.d.remote.status().sec) drawn++; w.d.remote.view(); now(); } catch (e) { threw++; } });
    ok(!threw && !drawn, '4 ' + evil.length + ' hostile cameras: none drawn, no throw', threw + ' ' + drawn);
    // «Предупреждать о камерах» after the grant, back
    w.settings.set('camsDraw', false); ok(!w.show.cfg().on, '4 the switch on our page is camsDraw\'s now'); w.l.cams = Object.assign({ why: null, n: null }, NO); w.d.back(); w.run(2);
    ok(!w.d.any() && w.show.cams === w.own && w.v.camsOn === false && w.v.camsDraw === undefined && !/camsDraw/.test(J(w.v)), '4 back: our own service, the switch as he left it, no camsDraw in settings.json');
    const n = world().mk().start(); n.link(); n.l.more.noshadow = true; n.l.step(); n.d.give(); n.run(2); ok(n.d.g.cams && n.d.g.ok === 'all', '4 a Cat Link without the memory to compare: the press gives the cameras too');
    const o = world({ values: { camsOn: false } }).mk().start(); o.link(); o.l.more.noshadow = true; o.l.step(); o.d.give(); o.run(5); ok(!o.d.g.cams && o.has() === '{"rec":"given","cams":"off","faults":"given"}', '4 switched off here: they do not go');
    const e = world().mk().start(); e.link(); e.l.more.noshadow = true; e.l.cams.why = 'base'; e.l.step(); e.d.give(); e.run(5); ok(!e.d.g.cams, '4 a Cat Link without a base does not get them');
}

/* ---------------- 5. values and runs ---------------- */
async function values() {
    const w = world().mk().start(), f = path.join(w.shm, 'cat-clusters', 'values.json'), v = w.d.values, ids = Object.keys(Values.PACE);
    for (let i = 0; i < 10; i++) v.addRun({ k: '0-100', t: 6, m0: 1000 * i, m1: 1000 * i + 6000, n: 20, hz: 5, gap: 200, q: 'ok', mode: F.RUN.MODES[0], g0: 1, g1: undefined, amb: 9, prog: 'x' });
    w.running = true; ok(ids.length > 8 && ids.every((x) => v.want(x) === 0), '5 not given: not one of ' + ids.length + ' values is asked for'); v.put('oil', 1); ok(!fs.existsSync(f), '5 ... nor written');
    w.link(); w.d.give(); w.run(3);
    const paces = {}; F.COLUMNS.forEach((c) => { if (c.uds) paces[c.uds] = c.uds === 'boost' ? 400 : c.pace; });
    ok(ids.every((x) => v.want(x) === paces[x]) && Object.keys(paces).length === ids.length, '5 given, the engine runs: the recorder\'s ids at the recorder\'s paces');
    w.fes = 100; ok(v.want('boost') === 0 && v.want(ids.filter((x) => x !== 'boost')[0]) > 0, '5 boost only while the display\'s own signal is not there'); w.fes = Infinity; w.running = false; ok(ids.every((x) => v.want(x) === 0), '5 the engine off: nothing');
    w.running = true; const a = ids.filter((x) => x !== 'boost')[0], b = ids.filter((x) => x !== 'boost')[1];
    v.put(a, 91.23456); w.run(1); const t1 = w.c.mono; v.put(b, 40); w.sleep(3600000); w.run(1);
    const j = JSON.parse(read(f)); ok(j.vals[a][0] === 91.235 && j.vals[b][1] === t1 && w.c.up - j.vals[b][2] === 3601000 && w.c.mono - j.vals[b][1] === 1000, '5 each value with its own two stamps: an hour asleep shows in them', J(j.vals));
    ok(j.runs.length === 8 && j.runs[7].m0 === 9000 && j.runs[7].g1 === null && Object.keys(j.runs[0]).join() === 'k,t,m0,m1,n,hz,gap,q,mode,g0,g1' && j.boot === 'boot-1', '5 the last 8 runs, as a trip\'s meta has them, those from before the grant too', J(j.runs[0]));
    let writes = 0; const put = v.out.put.bind(v.out); v.out.put = (x) => { writes++; return put(x); }; for (let i = 0; i < 100; i++) { v.put(a, i); w.go(50); } ok(writes <= 6, '5 at most once a second', String(writes)); v.out.put = put;
    [NaN, Infinity, '5', null, undefined].forEach((x) => v.put(b, x)); v.put('nobody', 5); v.addRun(null); v.addRun({ k: 'x' }); ok(v.vals[b][0] === 40 && !v.vals.nobody && v.runs.length === 8, '5 what is no number, no id, no run: left out');
    // the poller is woken as at a trip's start of our own recorder
    const e = world().mk().start(); let woken = 0; const rp = {}; e.d.hooks({ want: () => 0, put() {}, poll(p) { rp.p = p; } }).poll({ wake() { woken++; } }); e.running = true; e.run(3); ok(woken === 0 && rp.p, '5 nothing given: the poller is the recorder\'s to wake');
    e.running = false; e.link(); e.d.give(); e.run(3); const w0 = woken; e.l.trip = false; e.l.driving = true; e.run(3); const w1 = woken; e.running = true; e.run(30); const w2 = woken; e.l.driving = false; e.running = false; e.run(3); e.l.driving = true; e.run(3); ok(w0 === 0 && w1 === 1 && w2 === 1 && woken === 2, '5 given: woken once as each trip of Cat Link begins', J([w0, w1, w2, woken]));
    const { DidPoller } = require(path.join(KIT, 'dids.js')), g = world().mk().start(); let pt = 1e6, asked = 0, got = 0, asleep = true; const rd = { raws: {}, key: (q) => q.ecu + q.did, read: (q) => { asked++; rd.raws[rd.key(q)] = { silent: asleep }; return Promise.resolve(asleep ? null : 42); } }, p = new DidPoller(rd, { info() {}, warn() {} }, {}), hk = g.d.hooks({ want: () => 0, put() {}, poll() {} }); hk.poll(p);
    p.add({ key: a, list: [{ ecu: 0x12, did: '4000' }], everyMs: 5000, want: () => false, also: () => hk.want(a), put: () => { got++; } }); Object.assign(p.unit(0x12), { miss: 9, slowTries: 6, gone: true }); asleep = false; g.link(); g.d.give(); g.run(2); g.l.driving = true; g.running = true; for (let i = 0; i < 60; i++) { pt += 1000; g.run(1); if (p.due(pt)) await p.step(pt); } ok(got > 3, '5 a unit given up while it slept answers again on the next trip that Cat Link records', got + ' of ' + asked);
    w.l = null; w.run(6); ok(ids.every((x) => v.want(x) === 0), '5 Cat Link silent: nothing is asked for it'); w.d.back(); ok(!fs.existsSync(f) && !Object.keys(v.vals).length, '5 back: the file goes');
}

/* ---------------- 6. what Cat Link asks for ---------------- */
async function serves() {
    const w = world().mk().start(); w.link(); w.l.asks.cams = false; w.d.give(); w.run(2);
    w.l.more.scan = 1; w.run(1); await wait(5); w.run(1); ok(w.scans === 1 && J(w.state().scan) === '{"n":1,"code":"ok"}', '6 a scan of the Wi-Fi through our helper, and its word', J(w.state().scan));
    w.run(5); w.l.more.scan = 2; w.run(1); await wait(5); w.run(1); ok(w.scans === 1 && w.state().scan.code === 'soon', '6 another one within 30 s: soon'); w.run(30); w.l.more.scan = 3; w.run(1); await wait(5); ok(w.scans === 2, '6 later: again');
    fs.writeFileSync(path.join(w.data, 'cat_clusters.log'), 'old line\n'.repeat(90000) + 'the last\n'); w.l.more.log = 7; w.trip = true; w.run(2); await wait(30); ok(!w.state().log, '6 our log: not while a trip runs'); w.trip = false; w.run(1); await wait(200); w.run(1);
    const gz = path.join(w.shm, 'cat-clusters', 'log.gz'), t = fs.existsSync(gz) ? zlib.gunzipSync(fs.readFileSync(gz)).toString() : ''; ok(w.state().log.n === 7 && w.state().log.bytes === fs.statSync(gz).size && /^old line\n/.test(t) && /the last\n$/.test(t) && t.length <= 786432 && t.length > 700000, '6 parked: its end, whole lines', t.length + '');
    w.l.more.took = { log: 7 }; w.run(1); ok(!fs.existsSync(gz) && w.state().log.bytes === 0, '6 taken: gone'); w.run(5); await wait(20); ok(!fs.existsSync(gz), '6 ... and not brought twice');
    const lf = path.join(w.data, 'cat_clusters.log'), bring = async (n) => { w.l.more.log = n; w.run(1); await wait(120); w.run(1); return fs.existsSync(gz) ? zlib.gunzipSync(fs.readFileSync(gz)).toString() : null; };
    ok(!fs.existsSync(lf) && !fs.existsSync(lf + '.1') && !fs.existsSync(lf + '.send'), '6 ... and what it took is not kept here either');
    fs.writeFileSync(lf + '.1', 'rotated\n'); fs.writeFileSync(lf, 'now\n'); const l1 = await bring(8); fs.writeFileSync(lf, 'later\n'); const l2 = await bring(9);
    ok(l1 === 'rotated\nnow\n' && l2 === l1 && read(lf) === 'later\n', '6 the kit\'s rotated part goes too; not taken: the next wish gets it again, nothing lost', J([l1, l2])); w.l.more.took = { log: 9 }; w.run(1); const l3 = await bring(10); ok(l3 === 'later\n', '6 taken: the next has only what is new', J(l3));
    w.mk().start(); w.l.more.took = { log: 10 }; fs.writeFileSync(lf, 'after\n'); w.run(2); await wait(60); w.run(1); ok(read(lf) === 'after\n', '6 begun anew beside a wish that was served before: nothing is brought, nothing deleted'); w.l.more.took = {};
    ok(!w.d.mapsTheirs(), '6 the map log is our uploader\'s'); w.l.more.maps = 1; w.run(1); await wait(20); w.run(1); ok(w.d.mapsTheirs() && fs.existsSync(path.join(w.shm, 'cat-clusters', 'maps.gz')) && w.mapsDone === 0, '6 ... until Cat Link asks for it'); w.l.more.took = { maps: 1 }; w.run(2); ok(w.mapsDone === 1, '6 the helper hears that it is kept only then');
    w.l.more.took = { log: 10 }; ['', '.1', '.send'].forEach((x) => { try { fs.unlinkSync(lf + x); } catch (e) { /* none */ } }); w.l.more.log = 11; w.run(1); await wait(20); w.run(1); ok(w.state().log.n === 11 && w.state().log.bytes === 0, '6 no log: 0 bytes, no throw');
    // another app has put something that can't be taken away at the temporary name: nothing is lost, nothing is said to be there, and it goes on when it can
    const cc = path.join(w.shm, 'cat-clusters'), block = (n) => { const d = path.join(cc, '.' + n + '.' + process.pid + '.tmp'); fs.mkdirSync(d); fs.writeFileSync(path.join(d, 'x'), 'x'); return () => { fs.unlinkSync(path.join(d, 'x')); fs.rmdirSync(d); }; };
    fs.writeFileSync(lf, 'kept\n'); w.l.more.took = {}; w.l.more.log = 12; w.trip = true; w.run(1); w.trip = false;
    const free = block('state'), n0 = w.lines.length; w.run(1); await wait(120); w.run(4); const none = !fs.existsSync(gz); free(); w.run(1);
    ok(none && fs.existsSync(gz) && w.state().log && w.state().log.n === 12 && w.state().log.bytes === fs.statSync(gz).size && zlib.gunzipSync(fs.readFileSync(gz)).toString() === 'kept\n', '6 the log can\'t be put there: again each second, and there once it can', J([none, w.state().log]));
    ok(w.lines.slice(n0).filter((l) => /state not written: ENOTEMPTY/.test(l)).length === 1 && w.lines.slice(n0).some((l) => /state written again, \d+ left out/.test(l)), '6 ... said once, with how many were left out', J(w.lines.slice(n0)));
    const y = world().mk().start(); y.link(); y.run(1); fs.mkdirSync(path.join(y.shm, 'cat-clusters', '.handover.' + process.pid + '.tmp')); const hf = path.join(y.shm, 'cat-clusters', '.handover.' + process.pid + '.tmp', 'x'); fs.writeFileSync(hf, 'x');
    y.d.give(); y.run(3); const before = read(path.join(y.shm, 'cat-clusters', 'handover.json')); fs.unlinkSync(hf); fs.rmdirSync(path.dirname(hf)); y.run(1); const after = read(path.join(y.shm, 'cat-clusters', 'handover.json'));
    ok(before === null && after && JSON.parse(after).host === 'rec.example.test', '6 the handover can\'t be put there: again each second, and there once it can', J([before, after]));
}

/* ---------------- 7. the real parts stand still ---------------- */
async function parts() {
    const Rec = S('recorder'), Store = S('rec_store'), Cams = S('cams'), Job = S('faults_job'), log = { info() {}, warn() {}, error() {}, debug() {} };
    let given = false; const vals = { recOn: true, camsOn: true }, settings = { get: (k) => vals[k], onChange: () => () => {} }, hub = { watch: () => Promise.resolve({ shutdown() {} }), onField() {} };
    const mk = (g) => { const dataDir = folder(); return new Rec({ hub, settings, given: g, log, dataDir, spec: { version: '0.46.0', config: { recorder: {} } }, store: new Store({ dataDir, version: '1', log, machineIdPaths: [] }), uplink: { setTrip() {}, onChange: () => () => {}, view: () => ({}), start() {}, stop() {}, nudge() {} } }); };
    const r = mk(() => given); r.start(); ok(r.view().on === true && !!r.timer, '7 recorder.js: on'); given = true; r.roles(); ok(r.view().on === false && !r.timer && vals.recOn === true, '7 ... given: it rests though the switch says on'); r._recOnChanged(); ok(!r.timer, '7 ... and a press on the switch does not wake it'); given = false; r.roles(); ok(!!r.timer, '7 ... taken back: on'); r.stop();
    const r2 = mk(() => { throw new Error('x'); }); r2.start(); ok(!!r2.timer, '7 ... a broken question is no grant'); r2.stop();
    const pos = { w: [], want(x) { this.w.push(x); }, onFix: () => () => {}, view: () => ({ state: 'ok' }), stop() {} }, up = { view: () => ({ host: 'h', paired: true, state: 'idle' }), onChange: () => () => {}, addJob: () => () => {}, nudge() {} };
    const c = new Cams({ hub, settings, given: () => given, dataDir: folder(), appDir: '/none', version: '0.46.0', log, position: pos, uplink: up, countries: S('cams_countries') }); c.start();
    ok(c.on && pos.w.join() === 'true', '7 cams.js: on, the position wanted', pos.w.join()); given = true; c.roles(); ok(!c.on && pos.w.join() === 'true,false' && c.status().on === false, '7 ... given: rests, no position wanted'); given = false; c.roles(); ok(c.on && pos.w.join() === 'true,false,true', '7 ... taken back: on'); c.stop();
    // the fault list's job as Cat Link runs it, and as ours leaves
    const shm = folder(), inn = path.join(shm, 'cat-clusters-faults'), u = { v: {}, view() { return this.v; }, addJob: () => () => {}, nudge() {} }; fs.mkdirSync(path.join(shm, 'cat-faults'), 0o755);
    const old = new Job({ up: u, dataDir: folder(), log, base: shm }); old._look(); old._look(); ok(J(JSON.parse(read(path.join(inn, 'in.json'))).pack) === 'null', '7 faults_job.js as ever: two looks without a server and Faults hears pack: null'); old.start(); old.stop(); old.leave(); ok(!fs.existsSync(inn), '7 leave(): our folder is gone'); old._hand(); ok(!fs.existsSync(inn), '7 ... and an answer on its way does not bring it back');
    const j = new Job({ up: u, dataDir: folder(), log, base: shm, mute: true }); for (let i = 0; i < 5; i++) j._look(); ok(!fs.existsSync(inn), '7 mute, not paired: Faults hears nothing'); u.v = { host: 'h', paired: true }; j._hand(); ok(!('pack' in JSON.parse(read(path.join(inn, 'in.json')))), '7 ... paired: no word about the pack before the server\'s'); j._offered(null); j._hand(); ok(JSON.parse(read(path.join(inn, 'in.json'))).pack === null, '7 ... then its word');
}

(async () => {
    const all = [boxes, alone, grants, shadow, cameras, values, serves, parts];
    for (const f of all) { try { await f(); } catch (e) { ok(false, f.name + ' threw', e && e.stack); } }
    cp.spawnSync('chmod', ['-R', 'u+w', TMP]); cp.spawnSync('rm', ['-rf', TMP]);
    console.log(good + ' ok, ' + bad + ' failed');
    process.exit(bad ? 1 : 0);
})();
