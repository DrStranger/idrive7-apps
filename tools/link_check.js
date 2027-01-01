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
        w.d.start(Object.assign({ recorder: w.recorder, cams: w.own, show: w.show, up: { view: () => ({ host: 'rec.example.test', paired: true }) }, store: { stats: () => ({ unsentSegs: 41, unsentTrips: 3, erasedTrips: 2, erasedSegs: 7 }), car: 'car-made-up' },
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
    y.mk().start(); const w0 = y.d.given('rec'); let sec = 0; while (y.d.any() && sec < 60) { y.go(1000); b2.put({ ready: true, asks: all, holds: all }); y.d.tick(); sec++; }
    ok(w0 && sec === Desk.LET_GO_MS / 1000 && y.has() === '{"rec":"mine","cams":"mine","faults":"mine"}' && !y.sets.length, '2 ... when it lies there before the app starts, and says on and on that it holds all: ours has waited ' + sec + ' s, no more');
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
    ok(hand.n === w.d.g.hand && hand.port === null && hand.prefix === '' && read(path.join(w.shm, 'cat-clusters', 'handover.json')) !== null, '3 ... and the number of this press; it lies there until it is taken', J(hand));
    w.run(20); ok(!w.d.any(), '3 ... not in 20 s of that trip'); ok(w.l.granted.hand === hand.n && read(path.join(w.shm, 'cat-clusters', 'handover.json')) === null, '3 ... Cat Link took it up: the file is gone');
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
    // never by a timeout
    w.l.driving = false; w.moment = null; w.l = null; w.run(3600);
    ok(w.d.g.rec && w.has() === '{"rec":"given","cams":"mine","faults":"given"}' && w.v.recOn === false && w.d.view().silent, '3 Cat Link silent for an hour: nothing comes back by itself, the page says that it is silent');
    // a second door
    w.settings.set('recOn', true); ok(w.d.given('rec'), '3 the switch pressed in BMW\'s list: it is given all the same'); w.run(1); ok(w.v.recOn === false, '3 ... and a second later the flash says off again: an older version would go by it');
    w.mk().start(); ok(w.d.given('rec') && w.v.recOn === false && w.jobs === 1, '3 after a restart as before, the switch false again, no second job for the fault list'); w.run(3); ok(w.has() === '{"rec":"given","cams":"mine","faults":"given"}', '3 ... and the cameras, which were not given, 2 s after our word, for a Cat Link that is silent', w.has());
    // back
    w.moment = 'notP'; ok(w.d.back() === 'notP' && w.d.given('rec'), '3 back: not while the lever is out of P');
    ['demo', 'trial'].forEach((m) => { w.moment = m; const r = w.d.back(), v = w.d.view(); ok(r === m && w.d.given('rec') && w.v.recOn === false && v.show === m, '3 back: not in a ' + m + ', and the page is told why', String(r)); }); w.moment = null; ok(w.d.view().show === null, '3 ... over: nothing in the way');
    ok(w.d.back() === null && w.d.given('rec') && w.v.recOn === false && J(w.d.g.home) === '["rec","faults"]' && w.has() === '{"rec":"back","cams":"mine","faults":"back"}', '3 back, Cat Link silent: first our word, and on the flash what is still to be done', J([w.d.g, w.has()]));
    w.run(2); ok(!w.d.any() && w.v.recOn === true && w.has() === '{"rec":"mine","cams":"mine","faults":"mine"}' && w.job.on && !w.rows.recOn.hidden, '3 ... then ours, 2 s after our word', w.has());
    // ... and it wakes up: its flash says that it holds the trips, our word says that it does not
    w.link(); w.l.driving = true; ok(!w.l.step().rec && !w.l.granted.rec, '3 ... a Cat Link that wakes up after that writes no row'); w.run(4); ok(!w.d.any() && !w.d.g.home.length, '3 ... and nothing of ours stops');
    // back with Cat Link alive
    w.l.driving = false; w.d.give(); w.run(2); w.l.driving = true; w.l.step(); ok(w.l.trip && w.d.g.rec, '3 given again; it has a trip open');
    ok(w.d.back() === null && w.has() === '{"rec":"back","cams":"mine","faults":"back"}' && w.d.given('rec') && w.v.recOn === false, '3 back while it holds: first our word, ours still rests');
    const before = w.v.recOn; w.go(1000); w.l.step(); ok(before === false && !w.l.trip && !w.l.holds.rec, '3 ... it ends its trip and lets go'); w.d.tick(); ok(w.v.recOn === true && !w.d.any(), '3 ... then ours begins');
    // a demo begins between the press and Cat Link's letting go
    const dm = world().mk().start(); dm.link(); dm.d.give(); dm.run(2); dm.d.back(); dm.moment = 'demo'; dm.run(15); ok(!dm.l.holds.rec && dm.d.given('rec') && dm.v.recOn === false && dm.state().has.rec === 'back', '3 a demo begins while it lets go: nothing comes back in it'); dm.moment = null; dm.run(1); ok(!dm.d.any() && dm.v.recOn === true, '3 ... and all of it right after');
    const un = world().mk().start(); un.link(); un.trip = true; un.d.give(); un.trip = false; un.moment = 'demo'; ok(un.d.back() === null && un.d.g.ok === null, '3 nothing given yet: the press before can be taken back in a demo too');
    // Cat Link takes a role up at the very moment of the taking back: a word of it that is older than ours proves nothing; then the head unit restarts: his press counts
    const sw = world().mk().start(); sw.link(); sw.d.give(); sw.run(2); sw.l.holds = {}; sw.l.out.put({ ready: true, paired: true, asks: {}, holds: {}, trip: false });
    ok(sw.d.back() === null && sw.has() === '{"rec":"back","cams":"mine","faults":"back"}' && sw.v.recOn === false, '3 a word of Cat Link from before ours says that it holds nothing: ours waits for one from after', sw.has());
    sw.c.boot = 'boot-2'; sw.l = null; fs.readdirSync(sw.shm).forEach((n) => cp.spawnSync('rm', ['-rf', path.join(sw.shm, n)])); sw.mk().start(); ok(sw.v.recOn === true && !sw.d.any(), '3 ... a restart of the head unit meanwhile: ours records', J(sw.d.g));
    // this process frozen in the middle of a step: the time to let go runs from our word, and a moment that has passed gives nothing
    const fz = world().mk().start(), freeze = (n, then) => { const p = fz.d.out.put.bind(fz.d.out); fz.d.out.put = (x) => { if (--n === 0) { fz.go(22000); then(); } return p(x); }; }; fz.link(); fz.trip = true; fz.d.give(); fz.trip = false; freeze(1, () => { fz.moment = 'moving'; }); fz.d.tick(); ok(!fz.d.any() && fz.has().indexOf('given') < 0, '3 frozen on the way to a grant, then on the road: nothing is given', fz.has());
    fz.moment = null; fz.run(2); ok(fz.d.g.rec && fz.d.word.holds.rec, '3 ... parked again: given'); freeze(1, () => fz.l.out.put({ ready: true, paired: true, asks: fz.l.asks, holds: fz.l.holds, trip: true })); fz.d.back(); fz.d.tick(); ok(fz.d.given('rec') && fz.has().indexOf('"rec":"back"') > 0, '3 frozen in the taking back: Cat Link still gets its time to hear it', fz.has());
    // his own «off» after that is his: a Cat Link that still holds at the next start does not turn the recording on
    const ow = world().mk().start(); ow.link(); ow.l.granted = { rec: true }; ow.settings.set('recOn', false); ow.l.from = -1e9; ow.l._roles(null); ow.l.out.put({ ready: true, paired: true, asks: {}, holds: { rec: true }, trip: true }); ow.mk().start(); const had = ow.d.given('rec'); ow.run(12); ok(!had && !ow.d.any() && ow.v.recOn === false, '3 switched off by him, Cat Link still holding at the start: off it stays', J([had, ow.v.recOn]));
    // the app dies while Cat Link lets go: the press is not lost
    const m = world().mk().start(); m.link(); m.d.give(); m.run(2); m.d.back(); ok(m.d.given('rec') && m.d.g.home.length === 2, '3 a death while Cat Link lets go: the press lies on the flash');
    m.l = null; m.go(6000); m.mk().start(); m.run(3); ok(!m.d.any() && m.v.recOn && !m.d.g.home.length, '3 ... the next start finishes it', J(m.d.g));
    // it does not let go
    w.l.driving = false; w.run(1); w.d.give(); w.run(2); const box = w.l.out, lie = { ready: true, asks: {}, holds: { rec: true, cams: true, faults: true } }; w.l = null; w.d.back();
    let s = 0; while (w.d.any() && s < 60) { w.go(1000); box.put(lie); w.d.tick(); s++; } ok(s === Desk.LET_GO_MS / 1000 && w.v.recOn, '3 it says that it holds on: ours begins after ' + s + ' s all the same');
    // restart after such a taking back
    w.go(1000); box.put(lie); w.mk().start(); ok(w.d.given('rec') && w.has() === '{"rec":"back","cams":"back","faults":"back"}', '3 ... the app starts anew while it still says so: it gets its 10 s', w.has()); s = 0; while (w.d.any() && s < 60) { w.go(1000); box.put(lie); w.d.tick(); s++; }
    ok(s === 10 && !w.d.any() && w.v.recOn, '3 ... and no more', String(s));
    // the flash
    // the power goes in the middle of the taking back: the flash says ours, the switch still says off
    const p = world().mk().start(); p.link(); p.d.give(); p.run(2); p.l = null; p.run(6); const keep = p.settings.set; p.settings.set = () => { throw new Error('dead'); }; p.d.back(); p.settings.set = keep;
    ok(p.v.recOn === false && !JSON.parse(read(path.join(p.data, 'given.json'))).rec, '3 the power goes in the middle of a taking back'); p.mk().start(); p.run(3); ok(p.v.recOn === true && !p.d.any() && !p.d.g.home.length, '3 ... the next start finishes it: ours records');
    const q = world().mk().start(); q.link(); q.run(1); fs.chmodSync(q.data, 0o555);
    if (process.getuid() !== 0) { ok(q.d.give() === 'flash' && !q.d.any() && q.v.recOn, '3 the flash does not take the press: nothing goes over'); }
    fs.chmodSync(q.data, 0o755); q.d.give(); q.run(1); ok(q.d.g.rec && q.d.g.ok, '3 ... it does: given');
    fs.writeFileSync(path.join(q.data, 'given.json'), '{"v":1,"re'); q.mk().start();
    ok(q.d.g.lost && !q.d.g.cams && q.v.recOn === false && q.d.view().here && q.lines.some((l) => /not whole/.test(l)), '3 given.json torn: nobody knows, and the switch stays off, not two recorders');
    [['[]'], ['{"v":2,"rec":{"at":1}}'], ['{"v":1,"rec":true,"ok":7,"left":["x"],"shadow":-3}']].forEach((t) => { fs.writeFileSync(path.join(q.data, 'given.json'), t[0]); cp.spawnSync('rm', ['-rf', path.join(q.shm, 'cat-clusters')]); q.mk(); if (q.d.g.rec || q.d.g.cams || q.d.g.faults || q.d.g.ok || q.d.g.home.length || q.d.g.shadow) ok(false, '3 given.json ' + t[0]); });
    const z = world().mk().start(); z.link(); z.l.asks = { rec: false, cams: false, faults: false }; z.l.step(); z.d.give(); z.run(5); ok(!z.d.any(), '3 what Cat Link does not ask for stays');
    z.l.asks.rec = z.l.asks.faults = true; z.l.more.paired = false; z.run(2); ok(z.d.g.rec && !z.d.g.faults, '3 the fault list only to a Cat Link that its server knows'); z.l.more.paired = true; z.job.busy = true; z.run(2); ok(!z.d.g.faults, '3 ... and not in the middle of a request'); z.job.busy = false; z.run(2); ok(!!z.d.g.faults, '3 ... then it goes');
    ok(Object.keys(z.state()).join() === 'v,app,boot,t_mono,t_up,ver,has,trip,demo,why,ok,shadow,set,diag,waiting,erased,hand,scan,log,maps' && z.state().waiting === 3, '3 state.json: its members', Object.keys(z.state()).join());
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
    drive(); drive(); drive(); w.run(2); ok(w.d.g.shadow === 15 && !w.d.g.cams, '4 three drives of five: 15 of 20', String(w.d.g.shadow)); ok(J(w.state().shadow) === '{"n":15,"need":20,"reset":false}' && w.state().ok === true, '4 ... and state.json says so, for Cat Link\'s page', J(w.state().shadow));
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
    w.l = null; w.run(6); ok(ids.every((x) => v.want(x) === 0), '5 Cat Link silent: nothing is asked for it'); w.d.back(); w.run(3); ok(!fs.existsSync(f) && !Object.keys(v.vals).length, '5 back: the file goes');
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

/* ---------------- 8. what Cat Link's builders found: no room, old takings, damaged files, what the words carry ---------------- */
/** A file system without room under one folder: nothing new can be written there, what lies there stays. */
const noRoom = new Set();
{
    const real = { openSync: fs.openSync, writeFileSync: fs.writeFileSync, mkdirSync: fs.mkdirSync, open: fs.open };
    const full = (f, flags) => typeof f === 'string' && !/^r$/.test(String(flags)) && typeof flags !== 'undefined' && !(typeof flags === 'number' && (flags & 3) === 0) && Array.from(noRoom).some((d) => f.indexOf(d) === 0);
    const err = (f) => Object.assign(new Error('ENOSPC: no space left on device, open ' + f), { code: 'ENOSPC' });
    fs.openSync = function (f, flags) { if (full(f, flags)) throw err(f); return real.openSync.apply(fs, arguments); };
    fs.writeFileSync = function (f) { if (full(f, 'w')) throw err(f); return real.writeFileSync.apply(fs, arguments); };
    fs.open = function (f, flags) { const cb = arguments[arguments.length - 1]; if (full(f, flags)) { process.nextTick(cb, err(f)); return undefined; } return real.open.apply(fs, arguments); };
}
const shmOf = (w) => path.join(w.shm, 'cat-clusters');
/** Both record: never. Cat Link steps, then the desk, n seconds; how often both wrote or nobody did. */
function together(w, n) { const c = { both: 0, none: 0, link: 0, ours: 0 }; for (let i = 0; i < n; i++) { w.go(1000); const a = w.l ? w.l.step().rec : false; w.d.tick(); const b = w.v.recOn === true && !w.d.given('rec'); if (a && b) c.both++; if (!a && !b) c.none++; if (a) c.link++; if (b) c.ours++; } return c; }
const given = () => { const w = world().mk().start(); w.link(); w.d.give(); w.run(3); if (!w.d.g.rec || !w.l.holds.rec) ok(false, '8 (the scene: given and taken up)', w.has()); return w; };

const scenes = {
    'the memory is full at the taking back'() {
        const w = given(); w.l.driving = true; w.l.step(); noRoom.add(shmOf(w));
        const r = w.d.back(), c = together(w, 30);
        ok(r === 'shm' && c.both === 0 && c.none === 0 && c.link === 30 && w.v.recOn === false, '8.1 /dev/shm full at the taking back: refused, Cat Link goes on alone', J([r, c]));
        ok(w.d.view().mute === true, '8.1 ... the page knows that our word cannot be written');
        noRoom.clear(); const c2 = together(w, 30); ok(c2.link === 30 && !c2.both && w.d.g.rec && !w.d.g.home.length, '8.1 ... there is room again: nothing has moved without a press', J(c2));
        ok(w.d.back() === null && (w.run(2), w.v.recOn === true && !w.d.any()), '8.1 ... and a press then takes it back');
    },
    'the memory full while Cat Link lets go'() {
        const w = given(); w.l.driving = true; w.l.step(); w.d.back(); noRoom.add(shmOf(w)); const c = together(w, 30); noRoom.clear(); const c2 = together(w, 3);
        ok(!c.both && !c2.both && w.v.recOn === true, '8.1 full right after our word «back»: never both, and ours records', J([c, c2]));
    },
    'the flash is full at the taking back'() {
        const w = given(); w.l.driving = true; w.l.step(); noRoom.add(w.data);
        const r = w.d.back(), c = together(w, 30);
        ok(r === 'flash' && !c.both && !c.none && c.link === 30 && w.d.g.rec, '8.1 the flash full at the taking back: refused, Cat Link goes on alone', J([r, c]));
        w.mk().start(); const c2 = together(w, 20); noRoom.clear(); w.mk().start(); const c3 = together(w, 20);
        ok(!c2.both && !c3.both && c2.link === 20 && c3.link === 20 && w.d.g.rec, '8.1 ... after a restart, full or not: as before', J([c2, c3]));
        const x = given(); x.l.driving = true; x.l.step(); x.d.back(); noRoom.add(x.data); const d = together(x, 20); x.mk().start(); const d2 = together(x, 20); noRoom.clear(); x.mk().start(); const d3 = together(x, 20);
        ok(!d.both && !d2.both && !d3.both && d3.ours === 20 && !x.d.any() && d.ours > 5 && d2.ours > 5, '8.1 full right after the press was kept: it stays taken back over every restart, no role goes back to Cat Link without a press', J([d, d2, d3]));
    },
    'no room at the handing over'() {
        ['shm', 'flash'].forEach((k) => {
            const w = world().mk().start(); w.link(); w.run(1); noRoom.add(k === 'shm' ? shmOf(w) : w.data); w.l.driving = true;
            const r = w.d.give(), c = together(w, 20); noRoom.clear(); const c2 = together(w, 20);
            ok(r === k && c.ours === 20 && !c.both && c2.ours === 20 && !c2.both && !w.d.any(), '8.1 ' + k + ' full at the handing over: refused, ours records, and nothing moves later without a press', J([r, c, c2]));
        });
        const w = world().mk().start(); w.link(); w.trip = true; w.d.give(); w.run(3); w.trip = false; noRoom.add(shmOf(w)); w.l.driving = true; const c = together(w, 20); noRoom.clear(); const c2 = together(w, 90);
        ok(c.ours === 20 && !c.both && !c2.both && c2.none <= 1 && w.d.g.rec, '8.1 full when the moment comes after the press: ours goes on, and it goes over once there is room', J([c, c2]));
    },
    'an old taking and a new press'() {
        const w = given(); w.d.back(); w.run(4); w.l.take = false; const old = w.l.granted.hand;
        w.d.give(); w.run(20); const n = w.d.g.hand; ok(!w.d.any() && n !== old && w.v.recOn === true && w.d.view().taken === false, '8.2 he took the first offer, not the second: nothing goes over', J([old, n, w.has()]));
        w.mk().start(); w.run(20); ok(!w.d.any() && w.d.g.hand === n, '8.2 ... nor after a restart of this app');
        w.run(130); ok(!w.d.any() && w.d.view().late === true && !fs.existsSync(path.join(shmOf(w), 'handover.json')), '8.2 ... the two minutes over: the file is gone, and the page knows it');
        w.l.take = true; w.d.give(); w.run(3); ok(w.d.g.rec && w.l.granted.hand === w.d.g.hand, '8.2 ... pressed again and taken: given');
        const x = given(); x.d.back(); x.run(4); x.l.take = false; x.mk().start(); x.run(1); const was = x.l.granted.hand; x.d.give(); x.run(20); ok(x.d.g.hand !== was && !x.d.any(), '8.2 an old taking, this app begun anew, then a press: another number', J([was, x.d.g.hand]));
    },
    'given.json is damaged'() {
        const f = (w) => path.join(w.data, 'given.json');
        [['torn', '{"v":1,"re'], ['empty', ''], ['not ours', '[]'], ['a role that is none', '{"v":1,"rec":true}']].forEach((t) => {
            const w = given(); w.l.more.noshadow = true; w.d.back(); w.run(3); w.d.give(); w.run(3); const cams = !!w.d.g.cams;
            fs.writeFileSync(f(w), t[1]); w.l.driving = true; w.l.step(); w.mk().start(); const c = together(w, 30);
            ok(cams && !c.both && !c.none && w.d.view().lost === true, '8.3 given.json ' + t[0] + ', all given: Cat Link goes on alone, the page says it', J([c, w.has()]));
            ok(w.show.cams === w.d.remote || (w.d.given('cams') === false && w.v.camsOn !== false), '8.3 ... and the cameras are drawn from one of the two');
            ok(w.d.back() === null && (w.run(12), !w.d.any() && w.v.recOn === true && w.v.camsOn === true && w.show.cams === w.own && !w.d.view().lost), '8.3 ... his press sets it right', J([w.has(), w.v]));
        });
        const w = given(); w.d.back(); w.run(4); fs.writeFileSync(f(w), '{'); w.l.driving = true; w.mk().start(); const c = together(w, 30); ok(c.ours === 30 && !c.both && w.d.view().lost && w.v.camsOn === true && w.show.cams === w.own, '8.3 damaged with everything here: what Cat Clusters does it goes on doing', J(c));
        const e = given(); fs.unlinkSync(f(e)); fs.mkdirSync(f(e)); e.l.driving = true; e.l.step(); e.mk().start(); const c2 = together(e, 20); ok(!c2.both && !c2.none && e.d.view().lost, '8.3 not readable at all: the same', J(c2)); fs.rmdirSync(f(e));
        const n = world().mk().start(); n.run(5); ok(n.d.view() === null && !n.d.g.lost && n.v.recOn, '8.3 no file: nothing was ever given');
    },
    'the word that no count is needed comes late'() {
        const w = world().mk().start(); w.link(); w.d.give(); w.run(3); const before = !!w.d.g.cams; w.l.more.noshadow = true; w.run(3); ok(!before && w.d.g.rec && !!w.d.g.cams, '8.4 noshadow after the press: the cameras go as well', w.has());
        const x = given(); x.d.back(); x.run(3); x.l.more.noshadow = true; x.run(5); ok(!x.d.any(), '8.4 ... without a press they do not');
    },
    'what the word and the handover carry'() {
        const st = (w) => w.state(), w = world({ parts: { up: { view: () => ({ host: 'rec.example.test', url: 'rec.example.test:8443/trips', paired: true }) } } }).mk().start(); w.link(); w.trip = true; w.run(1);
        ok(st(w).why === 'trip' && st(w).set === null && J(st(w).shadow) === '{"n":0,"need":20,"reset":false}', '8.6 state.json: why nothing may move, the count', J(st(w)));
        const whys = ['notP', 'moving', 'demo', 'trial', null].map((m) => { w.trip = false; w.moment = m; w.run(1); return st(w).why; }); ok(J(whys) === '["notP","moving","demo","trial",null]', '8.6 ... each of its words', J(whys));
        ok(st(w).waiting === 3 && J(st(w).erased) === '{"trips":2,"segs":7}', '8.6 waiting counts trips, not pieces; what had to be erased is said', J([st(w).waiting, st(w).erased]));
        w.l.take = false; w.d.give(); const h = JSON.parse(read(path.join(shmOf(w), 'handover.json'))); ok(h.host === 'rec.example.test' && h.port === 8443 && h.prefix === '/trips' && h.n === st(w).hand, '8.6 the handover: host, port, path prefix, the number of the press', J(h));
        w.d.back(); ok(!fs.existsSync(path.join(shmOf(w), 'handover.json')), '8.6 taken back before it was taken: the handover goes at once');
        w.l.take = true; w.d.give(); w.run(3); ok(J(st(w).set) === J({ camsAvg: w.v.camsAvg }) || (st(w).set && !('recOn' in st(w).set)), '8.6 the camera settings lie in the word from the press on', J(st(w).set));
        w.settings.set('camsWarn', '20s'); w.settings.set('camsRed', false); w.run(1); ok(st(w).set.camsWarn === '20s' && st(w).set.camsRed === false, '8.6 ... changed here while both compare: Cat Link reads it', J(st(w).set));
        w.d.give(); const h2 = JSON.parse(read(path.join(shmOf(w), 'handover.json'))); ok(!('recOn' in h2.settings) && h2.settings.camsOn === true, '8.6 a second handover while the trips are given: the silenced switch is not in it', J(h2.settings));
        w.l.more.noshadow = true; w.l.more.trouble = 'flash'; w.l.more.waiting = 5; w.l.more.dead = true; w.run(3); const v = w.d.view(); ok(v.trouble === 'flash' && v.waiting === 5 && v.dead === true, '8.6 Cat Link\'s own word: what is wrong, trips it has to send, no cameras', J([v.trouble, v.waiting, v.dead]));
        w.l.more.trouble = '<b>'; w.l.more.waiting = -1; w.l.more.dead = 'x'; w.run(1); const u = w.d.view(); ok(u.trouble === null && u.waiting === 0 && u.dead === false, '8.6 ... and what is none of its words is none', J([u.trouble, u.waiting, u.dead]));
    },
    'switched on here while Cat Link records'() {
        const w = world({ values: { recOn: false } }).mk().start(), r = w.recorder; w.link(); w.l.granted = { rec: true }; w.l.driving = true; w.l.from = -1e9; w.run(3); const alone = w.l.trip;
        w.settings.set('recOn', true); const first = w.v.recOn === true && !w.d.given('rec'); const c = together(w, 15);
        ok(alone && !first && !c.both && c.ours > 10, '8.8 the recording switched on here while Cat Link records alone: it lets go first', J([alone, first, c]));
        const x = world({ values: { recOn: false } }).mk().start(); x.link(); x.run(2); x.settings.set('recOn', true); const wt = x.d.given('rec'), c3 = together(x, 4); ok(wt && x.d.view() && !c3.both && c3.ours >= 3, '8.8 ... it holds nothing: ours once it has said so after our word, 1 s', J([wt, c3]));
        const y = world({ values: { recOn: false } }).mk().start(); y.settings.set('recOn', true); ok(!y.d.given('rec') && !fs.readdirSync(y.shm).length, '8.8 ... no Cat Link: ours at once, not a file');
        void r;
    },
    'one rule for who begins'() {
        // switched on here while /dev/shm takes no word of ours and Cat Link records by itself: ours waits, over a restart too, and says so
        const w = world({ values: { recOn: false } }).mk().start(); w.link(); w.l.granted = { rec: true }; w.l.from = -1e9; w.l.driving = true; w.run(3); noRoom.add(shmOf(w));
        w.settings.set('recOn', true); const a = together(w, 30), v = w.d.view(); w.mk().start(); const b = together(w, 30), kept = JSON.parse(read(path.join(w.data, 'given.json')) || '{}');
        ok(!a.both && !a.ours && a.link === 30 && v.wait.rec === 'shm' && !b.both && !b.ours && b.link === 30 && kept.wait.indexOf('rec') >= 0, '9 no word of ours can be written: nothing of ours begins, not after a restart either, and that is kept', J([a, b, kept.wait]));
        noRoom.clear(); const c = together(w, 15); ok(!c.both && c.ours >= 12 && !JSON.parse(read(path.join(w.data, 'given.json'))).wait.length, '9 ... it can: Cat Link lets go, then ours', J(c));
        // the same after a hang of Cat Link: its word is old, and it goes on by our last one
        const h = world({ values: { recOn: false } }).mk().start(); h.link(); h.l.granted = { rec: true }; h.l.from = -1e9; h.run(3); const l = h.l; h.l = null; h.run(8); noRoom.add(shmOf(h)); h.settings.set('recOn', true); h.run(2); h.l = l; h.l.driving = true; const e = together(h, 20); noRoom.clear();
        ok(!e.both && !e.ours && e.link === 20, '9 Cat Link silent for 8 s, no word of ours: it counts as holding the trips', J(e));
        // taken back, settings.json cannot be written, and the app starts anew
        const s = given(); s.settings.unsaved = true; const disk = { recOn: false, camsOn: s.v.camsOn }; s.d.back(); s.run(3); const on = s.v.recOn === true, home = s.d.g.home.length; s.settings.unsaved = false; Object.assign(s.v, disk); s.mk().start(); s.run(4);
        ok(on && home === 1 && s.v.recOn === true && !s.d.any() && !s.d.g.home.length, '9 the switch was not kept when the app ended: the next start puts it on again', J([on, home, s.v, s.d.g.home]));
        const f = given(); f.settings.unsaved = true; f.d.back(); f.run(3); f.settings.set('recOn', false); f.run(1); ok(f.v.recOn === false && !f.d.g.home.length, '9 ... switched off by him meanwhile: off it stays', J(f.d.g));
        // a process that wakes looks before its first row
        const g = world().mk().start(); g.run(2); const was = g.d.given('rec'); noRoom.add(g.shm); try { fs.mkdirSync(path.join(g.shm, 'cat-link')); } catch (x) { /* there */ } g.go(30000); g.d.glance(); ok(!was && g.d.given('rec') && g.d.view().wait.rec === 'shm', '9 a hang, and Cat Link came meanwhile, and no word of ours can be written: looked at before the next row'); noRoom.clear();
        // the offer goes by our own record
        const o = world().mk().start(); o.link(); o.l.take = false; o.d.give(); o.run(2); o.l = null; o.run(150); ok(o.d.view() && o.d.view().late === true && !o.d.view().here, '9 Cat Link closed right after the press: the two minutes are over all the same');
        const t = world().mk().start(); t.link(); t.trip = true; t.d.give(); t.run(3); t.l = null; t.run(200); ok(t.d.view().taken === true && t.d.view().late === false && !t.d.view().here && t.d.g.took === t.d.g.hand, '9 ... taken, then closed: that is remembered');
    },
    'a warning up at the end of a drive'() {
        const s = new Shadow(0); let t = 0; const both = (a, b, n) => { for (let i = 0; i < n; i++) { s.feed(a, b, t); t += 250; } };
        for (let i = 0; i < 18; i++) { both(CAM(300), CAM(300), 8); if (i % 6 === 5) s.drive(); both(CAM(200), CAM(200), 8); both(NO, NO, 40); }
        ok(s.n === 18, '8.9 18 warnings, three of them still up when a drive ends: 18', String(s.n));
        both(CAM(300), NO, 12); both(NO, NO, 40); ok(s.n === 0 && s.reset === true, '8.9 one that Cat Link missed: from 0, and the word says that it began again'); for (let i = 0; i < 20; i++) { both(CAM(300), CAM(300), 8); both(NO, NO, 40); } ok(s.passed() && s.reset === false, '8.9 ... passed: it says so no more');
    },
    // round 6.2: on 'off' Cat Link changes nothing, and it may not have heard yet that he has taken the recording back
    'taken back, and switched off here before Cat Link has let go'() {
        const P = S('page_link'), pOf = (w) => ({ link: w.d, kget: (k) => w.v[k], clock: null, label() {}, ctx: { log: { warn() {} } } }), lie = /can record the trips|Not recording/;
        const said = (w) => { const p = pOf(w), v = w.d.view(), x = v ? P.lines(p, v) : null, y = P.recLine(p); return { main: P.main(p), srv: x ? x.text + ' | ' + x.note : null, rec: y ? y.text : 'Not recording' }; };
        ['closed', 'hung', 'closed, and this app begins anew', 'hung, and it holds it after a start of its own'].forEach((how) => {
            const w = given(), l = w.l; w.l = null; w.run(8);
            const back = w.d.back(); w.run(12); const ours = w.v.recOn === true && !w.d.any(); w.settings.set('recOn', false); w.run(5);
            if (/anew/.test(how)) { w.mk().start(); w.run(5); }
            const word = w.has(); if (/^closed|start/.test(how)) w.link(); else w.l = l;
            w.l.driving = true; const c = together(w, 60), s = said(w); w.l = null; w.run(3); w.mk().start(); w.link(); w.l.driving = true; const c2 = together(w, 60);
            ok(back === null && ours && JSON.parse(word).rec === 'back' && !c.ours && c.link <= 1 && !c2.link && !c2.ours && !w.l.holds.rec && JSON.parse(w.has()).rec === 'off', '8.14 taken back while Cat Link is ' + how + ', ours begins, switched off here: Cat Link comes back and lets go, and the day after it records nothing either', J([back, ours, word, c, c2, w.has()]));
            ok(s.main === null && /^Cat Link is installed/.test(s.srv) && s.rec === 'Not recording', '8.14 ... and the pages say that nobody records', J(s));
        });
        // its own note of it cannot be written: on 'back' it lets go, and on 'off' its flash would count
        const w = given(); w.l.driving = false; noRoom.add(w.linkData); w.d.back(); w.run(5); w.settings.set('recOn', false); w.l.driving = true; const c = together(w, 60), c1 = together(w, 60);
        ok(c.link <= 2 && !c1.link && !c1.ours && JSON.parse(w.has()).rec === 'back', '8.14 Cat Link has no room to note that it has let go: our word stays «back», and it records nothing', J([c, c1, w.has()]));
        noRoom.clear(); const c3 = together(w, 30); ok(!c3.link && !c3.ours, '8.14 ... nor once there is room', J(c3));
        // put off while it comes back, and our word does not get out
        const x = given(); x.l.driving = true; x.l.step(); x.d.back(); noRoom.add(shmOf(x)); try { fs.unlinkSync(path.join(shmOf(x), 'state.json')); } catch (e) { /* as it lies */ } const l = x.l; x.l = null; x.run(8); x.d.recPut(false); x.run(20); const s = said(x);
        ok(x.d.view() && x.d.view().still === true && s.rec === 'Cat Link may still record the trips' && s.main !== null && !lie.test(J(s)), '8.14 our word cannot be written and he puts it off: every page says that Cat Link may go on', J([s, x.d.view()]));
        noRoom.clear(); x.l = l; const d = together(x, 30), e = said(x); ok(d.link <= 2 && !d.both && !d.ours && !x.l.holds.rec && e.rec === 'Not recording' && e.main === null, '8.14 ... there is room: it lets go, and the word is gone', J([d, e]));
        // given anew: it is Cat Link's again, with no word left of the time before
        const y = given(), yl = y.l; y.l = null; y.run(8); y.d.back(); y.run(12); y.settings.set('recOn', false); y.run(2); const left = J(y.d.g.left); y.l = yl; y.run(4); y.d.give(); y.run(4); y.l.driving = true; const g = together(y, 20);
        ok(/rec/.test(left) && !!y.d.g.rec && y.d.g.left.indexOf('rec') < 0 && g.link === 20 && !g.both, '8.14 handed over again: it is Cat Link\'s', J([left, y.d.g, g]));
        // (the flash took the taking back, and nothing since: that ours has begun is owed, and a refused press does not make that undone)
        ['back', 'give'].forEach((press) => {
            const q = given(); q.d.back(); noRoom.add(q.data); q.run(4); q.settings.set('recOn', false); const no = q.d[press](); noRoom.clear(); q.run(15); q.mk().start(); q.run(5);
            ok(no === 'flash' && q.v.recOn === false && !q.d.g.home.length, '8.14 switched off while the flash is full, and the press «' + press + '» is refused: the day after it is off all the same', J([no, q.v.recOn, q.d.g]));
        });
        const z = given(); noRoom.add(z.data); z.d.back(); noRoom.clear(); ok(!z.d.g.left.length && !!z.d.g.rec, '8.14 a refused taking back leaves no trace', J(z.d.g));
    },
    'Cat Link was here first, alone, and the recording is off here'() {
        const P = S('page_link'), w = world({ values: { recOn: false } }).mk().start(); w.link(); w.l.granted = { rec: true }; w.l.from = -1e9; w.l.driving = true; const c = together(w, 20), p = { link: w.d, kget: (k) => w.v[k], clock: null, label() {}, ctx: { log: { warn() {} } } }, x = P.lines(p, w.d.view()), y = P.recLine(p);
        ok(c.link >= 19 && !c.ours && /^Cat Link records the trips$/.test(x.text) && !/can record/.test(x.note) && x.act === 'give' && y && y.text === 'Cat Link records the trips' && !y.warn && P.main(p) === null, '8.14 by its own word it records: «Сервер» and «Самописец» say so, the main screen has nothing to warn of', J([c, x, y, P.main(p)]));
        const how = (m) => { Object.assign(w.l.more, { trouble: null }, m); w.run(2); const a = P.lines(p, w.d.view()), b = P.recLine(p); return [a.text, a.note, b && b.text, P.main(p)]; }, full = how({ trouble: 'flash' }); w.l.tell = true; w.l.on.rec = false; const put = how({}); w.l.on.rec = true; how({});
        ok(full[0] === 'Cat Link cannot save the trips' && full[1] === 'Look into Cat Link.' && full[2] === full[0] && full[3] === null && /installed/.test(put[0]) && put[2] === null && put[3] === null, '8.14 ... it cannot save them, its own switch is off: that is what the pages say', J([full, put]));
        w.l.granted = {}; w.run(3); const x2 = P.lines(p, w.d.view()); ok(/installed/.test(x2.text) && /can record/.test(x2.note) && P.recLine(p) === null, '8.14 ... and when it does not, that it can', J(x2));
    },
    'the page says why'() {
        const P = S('page_link'), words = { give: ['gone', 'notP', 'moving', 'demo', 'trial', 'shm', 'flash'], back: ['notP', 'moving', 'demo', 'trial', 'shm', 'flash'] }, V = { here: true, given: [], back: false, ok: false, why: null, silent: false, starting: false, seenAt: null, holds: {}, shadow: 0, need: 20, noshadow: false, show: null, waits: false, lost: false, taken: false, late: false, mute: false, full: false, waiting: 0, trouble: null, dead: false };
        const seen = {}; let missing = [];
        ['give', 'back'].forEach((act) => words[act].forEach((why) => {
            const asks = []; let run = null; const p = { ask: (q) => asks.push(q), kick() {}, kget: () => true, ctx: { log: { warn() {} } }, label() {}, tx() {}, note() {}, button: (cv, x, y, w, h, t, f) => { run = f; }, link: { view: () => Object.assign({}, V, act === 'back' ? { ok: true, given: ['rec'] } : {}), given: () => act === 'back', give: () => why, back: () => why } };
            P.block(p, {}, 0, 0, 400, true); run(); asks[0].run(); if (!asks[1] || !asks[1].lines || !asks[1].lines[0]) missing.push(act + ' ' + why); else seen[why] = asks[1].lines[0];
        }));
        ok(!missing.length && new Set(Object.keys(seen).map((k) => seen[k])).size === Object.keys(seen).length, '8.7 every refused press is shown with its own reason', J([missing, seen]));
        const late = P.lines({}, Object.assign({}, V, { ok: true, late: true, waits: true })), wait = P.lines({}, Object.assign({}, V, { ok: true, waits: true })); ok(late.act === 'give' && late.text !== wait.text && /Cat Link/.test(late.note) && /Cat Link/.test(wait.text), '8.7 the offer that ran out is said, with what to do', J([late, wait]));
    },
    'the fault list'() {
        const Job = S('faults_job'), log = { info() {}, warn() {}, error() {}, debug() {} }, up = { v: { host: 'h', paired: true }, view() { return this.v; }, addJob: () => () => {}, nudge() {} }, shm = folder(), data = folder(); fs.mkdirSync(path.join(shm, 'cat-faults'), 0o755);
        const mk = () => new Job({ up, dataDir: data, log, base: shm, mute: true }), inOf = (n) => { const t = read(path.join(shm, n, 'in.json')); return t && JSON.parse(t); };
        const j = mk(); j._offered(true); j._hand(); const a = inOf('cat-clusters-faults'); ok(a && !('pack' in a), '8.5 the server\'s «keep what you have» right after a taking back: not a word about the pack, Faults keeps it', J(a));
        j._offered(null); j._hand(); ok(inOf('cat-clusters-faults').pack === null, '8.5 ... «none» is a word'); j.stop(); if (j.leave) j.leave();
        // Cat Link is dead and its folder lies there: a folder that this process does not own (here: one that it may not write to, and cannot tell apart by the user)
        const dir = path.join(shm, 'cat-clusters-faults'); fs.mkdirSync(dir); fs.writeFileSync(path.join(dir, 'in.json'), '{"v":1,"at":1}'); const uid = process.getuid, lst = fs.lstatSync; process.getuid = () => 4242; let k = null;
        fs.lstatSync = function (p) { const st = lst.apply(fs, arguments); if (String(p).indexOf(dir + '-2') === 0) Object.defineProperty(st, 'uid', { value: 4242 }); return st; };
        try { k = mk(); k._offered(null); k._look(); k._hand(); } finally { process.getuid = uid; fs.lstatSync = lst; }
        ok(inOf('cat-clusters-faults-2') !== null && read(path.join(dir, 'in.json')) === '{"v":1,"at":1}', '8.5 the folder a dead Cat Link has left: our courier works beside it, and leaves it alone', J(fs.readdirSync(shm)));
    },
    async 'law, erased, room'() {
        const C = S('cams_countries'), at = (p) => (C.bannedAt ? C.bannedAt(p[0], p[1]) : undefined);
        const inn = { DE: [[52.52, 13.40], [48.14, 11.58], [50.11, 8.68], [53.55, 9.99], [51.34, 12.37]], CH: [[47.37, 8.54], [46.95, 7.45]], TR: [[41.4, 27.4]] }, out = [[47.80, 13.04], [48.58, 7.75], [47.56, 7.59], [50.78, 6.08], [50.08, 14.44], [48.21, 16.37], [46.2, 6.14], [45.81, 9.08], [46.54, 10.13], [44.8, 20.46], [55.75, 37.62], [49.61, 6.13], [47.14, 9.52], [41.68, 26.56], [0, 0]];
        const wrong = []; Object.keys(inn).forEach((cc) => inn[cc].forEach((p) => { if (at(p) !== cc) wrong.push([cc, p, at(p)]); })); out.forEach((p) => { if (at(p) !== null) wrong.push(['none', p, at(p)]); }); ok(!wrong.length, '8.10 where the law forbids the warnings: inside it is said, in the towns across the border it is not', J(wrong));
        // (a flash of 8 pieces' room: the real errors of a full one)
        const Tight = Object.create(fs), room = () => { let n = 0; ['q', 'tmp'].forEach((d) => { try { n += fs.readdirSync(path.join(dataDir, 'rec', d)).length; } catch (e) { /* none yet */ } }); return n < 9; };
        Tight.write = (fd, b, o, l, at, cb) => (at === null && !room() ? setImmediate(() => cb(Object.assign(new Error('ENOSPC'), { code: 'ENOSPC' }))) : fs.write(fd, b, o, l, at, cb));
        // no room: what goes unsent is counted, by trips and by pieces, over a restart too, and the page and the word say it
        const Store = S('rec_store'), dataDir = folder(), log = { info() {}, warn() {}, error() {}, debug() {} }, mk = () => { const s = new Store({ dataDir, version: '1', log, fs: Tight, machineIdPaths: [] }); s.start(); return s; }, crypto = require('crypto');
        const put = async (s, trip, seq) => { s.add({ meta: { v: 1, trip, seq, final: false, rows: 1 }, body: F.LEAD_COLS.join(',') + '\n' + crypto.randomBytes(6000).toString('hex') + '\n' }); for (let i = 0; i < 200 && s.stats().pending; i++) await wait(5); };
        let s = mk(); await s.ready; for (let i = 0; i < 16; i++) await put(s, 'trip-made-up-' + Math.floor(i / 4), i % 4); const a = s.stats(); s.flushSync();
        s = mk(); await s.ready; const b = s.stats(); for (let i = 4; i < 7; i++) await put(s, 'trip-made-up-3', i); const c = s.stats();
        ok(a.lostSegs > 4 && a.erasedSegs === a.lostSegs && a.erasedTrips === Math.ceil(a.erasedSegs / 4) && a.unsentTrips >= 2, '8.10 no room: trips and pieces that were erased unsent', J([a.lostSegs, a.erasedSegs, a.erasedTrips, a.unsentTrips]));
        ok(b.erasedTrips === a.erasedTrips && b.erasedSegs === a.erasedSegs && c.erasedSegs > b.erasedSegs && c.erasedTrips === Math.ceil(c.erasedSegs / 4), '8.10 ... kept over a restart, a trip in both counts once', J([b, c].map((x) => [x.erasedSegs, x.erasedTrips]))); s.flushSync();
        // the flash full at the start: the GPS is not watched, and is as soon as there is room
        const Lazy = S('lazy_watch'), LOG = { info() {}, warn() {}, error() {}, debug() {} }, data = folder(), jobs = []; let t = 0, begun = 0;
        const later = (fn, ms) => { const j = { fn, at: t + ms, unref() {} }; jobs.push(j); return j; }, go = async (ms) => { const end = t + ms; for (;;) { const j = jobs.filter((x) => x.at <= end).sort((x, y) => x.at - y.at)[0]; if (!j) break; jobs.splice(jobs.indexOf(j), 1); t = Math.max(t, j.at); j.fn(); await wait(0); } t = end; };
        const lz = new Lazy({ hub: { loadConfig: () => ({ fields: ['f'] }), watch: () => { begun++; return Promise.resolve({ shutdown() {} }); }, watches: new Map(), proxies: new Map() }, joins: [], list: [{ name: 'GPS', iface: 'a.b.GPS', inst: '1', handlers: { f() {} } }], breaker: path.join(data, '.w'), version: '1', log: LOG, mono: () => t, setTimeout: later, clearTimeout: (j) => { const i = jobs.indexOf(j); if (i >= 0) jobs.splice(i, 1); } });
        noRoom.add(data); lz.start(); await go(60000); const st = lz.state('GPS'), why = lz.unwritten; noRoom.clear(); await go(20000); await wait(2);
        ok(st === 'error' && why === 'full' && begun === 1 && lz.state('GPS') === 'ok' && lz.unwritten === null, '8.12 the flash full for a minute after the start: the reason is known, and the GPS is watched once there is room', J([st, why, begun, lz.state('GPS')])); lz.stop(0);
        const PC = S('page_cams'), txt = J(PC.posWords({ pos: { state: 'error', why: 'full', hz: {} } }, false)); ok(/room|места/.test(txt), '8.12 ... and «Камеры» says that there is no room', txt);
        // the build asks an app's own check first
        const py = 'import sys, os; sys.path.insert(0, sys.argv[1]); import build\nbuild.ROOT = sys.argv[2]\nbuild.own_check("made_up")\nprint("packed")', root = folder(); fs.mkdirSync(path.join(root, 'tools')); const run = () => cp.spawnSync('python3', ['-c', py, path.join(ROOT, 'kit', 'tools'), root], { encoding: 'utf8' });
        if (cp.spawnSync('python3', ['-V']).status === 0) { const none = run(); fs.writeFileSync(path.join(root, 'tools', 'made_up_names_check.js'), 'process.exit(3)'); const bad_ = run(); fs.writeFileSync(path.join(root, 'tools', 'made_up_names_check.js'), 'process.exit(0)'); const fine = run();
            ok(/packed/.test(none.stdout) && bad_.status !== 0 && !/packed/.test(bad_.stdout) && /names_check/.test(bad_.stderr) && /packed/.test(fine.stdout), '8.11 build.py: an app\'s own check stops its build; an app without one is built as ever', J([none, bad_, fine].map((x) => [x.status, x.stderr.slice(-200)]))); }
    },
};
async function asked() {
    for (const name of Object.keys(scenes)) { try { await scenes[name](); } catch (e) { ok(false, '8 ' + name + ' threw', String(e && e.stack || e).split('\n').slice(0, 4).join(' ')); } noRoom.clear(); }
}

(async () => {
    const all = [boxes, alone, grants, shadow, cameras, values, serves, parts, asked];
    for (const f of all) { try { await f(); } catch (e) { ok(false, f.name + ' threw', e && e.stack); } }
    cp.spawnSync('chmod', ['-R', 'u+w', TMP]); cp.spawnSync('rm', ['-rf', TMP]);
    console.log(good + ' ok, ' + bad + ' failed');
    process.exit(bad ? 1 : 0);
})();
