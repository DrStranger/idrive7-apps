'use strict';
/**
 * diag_quiet_check.js - checks the 0.46.0 rule by which Cat Clusters keeps off the car's diagnostic link while the app Faults works
 * (shared/diag_quiet.js, shared/hud.js _startDme, the hold of kit/runtime/readonly-diag.js), and the options that came with it:
 *
 *   node tools/diag_quiet_check.js [--verbose]        ROOT=<another tree>: that tree's shared/ and kit/ (an older one fails)
 *
 *   1. The rule alone (DiagQuiet on its own clocks and folder): held only with the car standing and the engine off, both known; the two
 *      files and the frames, their ages, a file of yesterday, a clock that jumped, the head unit's sleep, links, folders and rubbish.
 *   2. The link: hold() is asked before every attempt, the retries after "busy" included; a request held back was never sent and is not
 *      the unit's silence; a hold that throws holds nothing; without one nothing is different.
 *   3. The whole: the real cluster engine and the real modules of Faults on one fake car whose transport takes one request at a time. The
 *      page opens, a full read, the clear, the read after it: not one request of Cat Clusters in between, none of Faults' turned away;
 *      the readouts come back; with the engine running they never stop; hud.js without the module asks as before.
 *   4. The recorder's put(id, v, t), the log's path and the name in the User-Agent.
 *   5. The modules that moved are one and the same for their old and their new users, and pull in no recorder, no Waze.
 *   6. A service of the car that went away while the car was parked: the zeros it left behind hold nothing, once it is back it is asked anew
 *      (the real signals.js on a stand-in for BMW's native module, signal_hub.js, car.js and the rule).
 * The clock is virtual. Everything here is made up. Plain Node 8 (the car's 8.16.2) or later.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const Module = require('module');
const { clock, FakeCar, fakeLog, SPEED, RPM } = require('./lib/fake_car');

const T = clock();
const HERE = path.resolve(__dirname, '..'), ROOT = process.env.ROOT ? path.resolve(process.env.ROOT) : HERE;
const SHARED = path.join(ROOT, 'shared'), APP = path.join(ROOT, 'apps', 'cat_clusters'), KIT = path.join(ROOT, 'kit', 'runtime'), FAULTS = path.join(HERE, 'apps', 'cat_faults');
const VERBOSE = process.argv.indexOf('--verbose') >= 0;

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'diag_quiet_check-'));
function rmTree(p) {
    let st;
    try { st = fs.lstatSync(p); } catch (e) { return; }
    if (st.isDirectory()) { fs.readdirSync(p).forEach((f) => rmTree(path.join(p, f))); fs.rmdirSync(p); } else fs.unlinkSync(p);
}
process.on('exit', () => { try { rmTree(TMP); } catch (e) { /* gone */ } });
let dirs = 0;
const folder = (name) => { const d = path.join(TMP, (name || 'd') + (++dirs)); fs.mkdirSync(d); return d; };
['claims', 'screen', 'share', 'shm'].forEach((d) => fs.mkdirSync(path.join(TMP, d)));
const SHM = path.join(TMP, 'shm');
Object.assign(process.env, {
    HUD_CLUSTER_SOCKET: path.join(TMP, 'render.sock'), MGU_RENDERD_SOCKET: path.join(TMP, 'no-renderd.sock'),
    WAZE_STATUS: path.join(TMP, 'waze.json'), WAZE_CTL: path.join(TMP, 'waze.sock'), MIRROR_STATUS: path.join(TMP, 'mirror.json'),
    MIRROR_CTL: path.join(TMP, 'mirror.sock'), MGU_HUD_CLAIMS: path.join(TMP, 'claims'), SCREEN_DIR: path.join(TMP, 'screen'),
    REDLINE_SHARE_DIR: path.join(TMP, 'share'), CAT_FAULTS_SHM: SHM,
});
const realResolve = Module._resolveFilename;
let without = null;                                      // a module that is "not in the package"
Module._resolveFilename = function (req, parent, isMain, opts) {
    const dir = parent && parent.filename ? path.dirname(parent.filename) : '', m = /^\.\/kit\/(.+)$/.exec(req), s = /^\.\/([a-z_]+)$/.exec(req);
    if (dir === SHARED && req === without) { const e = new Error('not in the package: ' + req); e.code = 'MODULE_NOT_FOUND'; throw e; }
    if (m && dir === SHARED) return realResolve.call(this, path.join(KIT, m[1]), parent, isMain, opts);
    if (s && dir === FAULTS && !fs.existsSync(path.join(FAULTS, s[1] + '.js'))) return realResolve.call(this, path.join(HERE, 'shared', s[1]), parent, isMain, opts);
    return realResolve.call(this, req, parent, isMain, opts);
};
const pack = require(path.join(KIT, 'pack.js')), packOpen = pack.open;
pack.open = (dir) => packOpen(path.dirname(dir) === SHARED ? path.join(APP, path.basename(dir)) : dir);

let passed = 0, failed = 0;
function ok(cond, what, why) {
    if (cond) { passed++; console.log('ok   ' + what + (VERBOSE && why !== undefined ? ': ' + why : '')); } else { failed++; console.log('FAIL ' + what + (why === undefined ? '' : ': ' + why)); }
    return !!cond;
}
/** A part that dies is one failure, and the next one runs. */
async function part(name, fn) { try { await fn(); } catch (e) { ok(false, name, String(e && e.stack || e).split('\n').slice(0, 3).join(' ')); } }
const mod = (n) => require(path.join(SHARED, n + '.js'));

/* ---------------- 1. the rule alone ---------------- */
async function rule() {
    const DiagQuiet = mod('diag_quiet');
    const MIN = 60000, W0 = Date.UTC(2027, 2, 1, 9, 0, 0);
    /** A rule with its own clocks: c.go(ms) all three, c.sleep(ms) all but the steady one, c.wall only jumps. */
    const world = (o) => {
        const base = folder('shm'), dir = path.join(base, 'cat-faults'), log = fakeLog(), c = { mono: 1e6, up: 2e6, wall: W0, live: { speed: 0, rpm: 0 }, base, dir, log };
        fs.mkdirSync(dir);
        c.go = (ms) => { c.mono += ms; c.up += ms; c.wall += ms; };
        c.sleep = (ms) => { c.up += ms; c.wall += ms; };
        c.put = (f, at) => { const p = path.join(dir, f); fs.writeFileSync(p + '.t', '{}'); fs.utimesSync(p + '.t', (at === undefined ? c.wall : at) / 1000, (at === undefined ? c.wall : at) / 1000); fs.renameSync(p + '.t', p); };
        c.q = new DiagQuiet(Object.assign({ car: () => ({ live: c.live }), log, base, mono: () => c.mono, uptime: () => c.up, now: () => c.wall }, o));
        return c;
    };
    {
        const c = world();
        ok(c.q.held() === false && !c.log.lines.length, 'no file, no frame: not held, no line');
        c.put('pack.json');
        ok(c.q.held() === true && c.q.on === true, 'the page of Faults opened (pack.json): held');
        c.go(5.9 * MIN); ok(c.q.held() === true, 'still at 5.9 min');
        c.go(0.2 * MIN); ok(c.q.held() === false && c.q.on === false, 'over at 6.1 min, nobody has to end it');
        c.put('out.json'); ok(c.q.held(), 'a full read (out.json): held again');
        c.go(4 * MIN); c.put('out.json'); c.go(4 * MIN); ok(c.q.held(), 'a new read counts from its own time');
        c.go(3 * MIN); ok(!c.q.held(), 'and ends');
        ok(c.log.lines.length === 4 && c.log.lines.every((l) => /^info diag link: /.test(l)), 'one line at each begin and end, not one per question', c.log.lines.join(' | '));
    }
    {
        const c = world(), at = (speed, rpm) => { c.live = { speed, rpm }; return c.q.held(); };
        c.put('out.json');
        const no = [[0, 800], [0, null], [null, 0], [null, null], [5, 0], [0.5, 0], [60, 2000], [undefined, undefined], ['0', 0], [NaN, 0]].filter((v) => at(v[0], v[1]));
        ok(!no.length && at(0, 0), 'held only at speed 0 and rpm 0 exactly; moving, running or unknown: never', JSON.stringify(no));
        c.live = { speed: 0, rpm: 0, stage: 'P' }; const inP = c.q.held(), halt = ['D', 'R', 'N'].filter((x) => { c.live.stage = x; return c.q.held(); });
        ok(inP && !halt.length, 'speed 0 and rpm 0 with the lever in D, R or N is a Start-Stop halt on the road: not held; in P: held', JSON.stringify([inP, halt]));
        const stat = fs.lstatSync; let looks = 0;
        fs.lstatSync = function () { looks++; return stat.apply(fs, arguments); };
        try { at(60, 2000); at(0, 800); } finally { fs.lstatSync = stat; }
        ok(looks === 0, 'driving or with the engine on the files are not even looked at');
        ok(world({ car: () => null }).q.held() === false && world({ car: () => { throw new Error('x'); } }).q.held() === false, 'no car, or one that throws: not held');
    }
    {
        const c = world();
        c.put('out.json', W0 - 20 * MIN); ok(!c.q.held(), 'a file of 20 min ago, seen first now: not held');
        c.put('out.json', W0 - 3 * MIN); ok(c.q.held(), 'one of 3 min ago: held');
        c.go(3.1 * MIN); ok(!c.q.held(), '... for the 3 min that are left');
        c.put('pack.json', c.wall + 400 * 86400000); ok(!c.q.held(), 'one from next year (the clock was set back since) says nothing of now: not held');
        c.go(6.1 * MIN); ok(!c.q.held(), '... nor 6 min later');
        c.put('pack.json', c.wall); ok(c.q.held(), '... and written anew: held');
        c.go(6.1 * MIN); ok(!c.q.held(), '... for its 6 min');
        c.go(1000 * MIN); ok(!c.q.held(), '... for good');
    }
    {
        const c = world();
        c.put('out.json'); c.q.held(); c.wall += 300 * 86400000; ok(c.q.held(), 'GPS sets the clock: the rule goes on'); c.wall -= 600 * 86400000; ok(c.q.held(), '... back as well');
        c.sleep(8 * 60 * MIN); ok(!c.q.held(), 'after a night (the steady clock stood still) the file of the evening is old');
        c.q.heard([0x59, 2]); ok(c.q.held(), 'a frame now: held'); c.sleep(60 * MIN); ok(!c.q.held(), '... and not after a sleep');
        const n = world({ uptime: () => null }); n.put('out.json'); ok(n.q.held() && (n.go(6.1 * MIN), !n.q.held()), 'without /proc/uptime the steady clock alone');
    }
    {
        const c = world(), hits = (f) => { c.q.heard(f); const r = c.q.held(); c.go(41000); return r && !c.q.held(); };
        ok([[0x59, 2, 0xFF], [0x54], [0x50, 3], [0x7F, 0x19, 0x78], [0x7F, 0x14, 0x22], [0x7F, 0x10, 0x12]].every(hits), 'an answer to 19, 14 or 10, or its refusal: held for 40 s');
        ok(![[0x62, 0x40, 0x3D, 1], [0x41, 0x2F, 9], [0x7F, 0x22, 0x31], [0x7F, 0x01, 0x11], [0x6E], [0x7F], [], null, undefined, 7].some(hits), 'an answer to a reading like our own: not');
        c.q.heard([0x59]); c.live = { speed: 0, rpm: 700 }; ok(!c.q.held(), 'a frame with the engine running: not held');
    }
    {
        const c = world();
        fs.mkdirSync(path.join(c.dir, 'pack.json')); ok(!c.q.held(), 'a folder in the file\'s place: not held');
        const t = path.join(c.base, 'other'); fs.writeFileSync(t, 'x'); fs.symlinkSync(t, path.join(c.dir, 'out.json')); ok(!c.q.held(), 'a symbolic link: not followed, not held');
        fs.unlinkSync(path.join(c.dir, 'out.json'));
        const open = fs.openSync, read = fs.readFileSync; let opened = 0;
        fs.openSync = function (p) { if (String(p).indexOf(c.dir) === 0) opened++; return open.apply(fs, arguments); };
        fs.readFileSync = function (p) { if (String(p).indexOf(c.dir) === 0) opened++; return read.apply(fs, arguments); };
        c.put('out.json', W0); fs.writeFileSync(path.join(c.dir, 'out.json'), '{"torn'); fs.utimesSync(path.join(c.dir, 'out.json'), W0 / 1000, W0 / 1000); opened = 0;
        let held; try { held = c.q.held(); } finally { fs.openSync = open; fs.readFileSync = read; }
        ok(held && !opened, 'a torn one counts by its time; what is inside is never opened');
        const g = world({ base: path.join(TMP, 'nowhere') }); ok(!g.q.held(), 'no folder at all: not held');
        ok(!world({ mono: () => { throw new Error('x'); } }).q.held(), 'a clock that throws: not held, nothing thrown');
        const l = world({ log: { info() { throw new Error('full'); } } }); l.put('out.json'); ok(l.q.held(), 'a log that throws: no matter');
    }
}

/* ---------------- 2. the link ---------------- */
async function link() {
    const { ReadOnlyDiag } = require(path.join(KIT, 'readonly-diag.js')), { DidReader } = require(path.join(KIT, 'dids.js'));
    const make = async (hold) => {
        const car = new FakeCar({ units: [{ a: 0x12, type: '0A0B12', on: (r, reply) => { if (r[0] !== 0x22) return false; reply([0x62, r[1], r[2], 0x12, 0x34]); return true; } }] });
        const x = { car, l: new ReadOnlyDiag(car.signals, fakeLog(), hold === undefined ? {} : { hold }) };
        await x.l.init();
        return x;
    };
    {
        let on = true;
        const x = await make(() => on);
        const v = await T.until(x.l.read(0x12, 0x4A36));
        ok(v === undefined && !x.car.log.length && x.l.stats.sent === 0 && x.l.stats.missed === 0, 'held: nothing leaves, the answer is "not sent" (undefined), nobody counted as silent', JSON.stringify(x.l.stats) + ' ' + x.car.log.length);
        const r = new DidReader(x.l), u = await T.until(r.read({ ecu: 0x12, did: 0x4A36, len: 2 }));
        const raw = r.raws[Object.keys(r.raws)[0]] || {};
        ok(u === null && raw.err === true, 'a reader takes it as the link\'s doing, not as the unit\'s silence', JSON.stringify(raw));
        const d = await T.until(x.l.discover());
        ok(d === undefined && !x.car.log.length, 'the question to all units is held too');
        on = false;
        const w = await T.until(x.l.read(0x12, 0x4A36));
        ok(w && w[0] === 0x62 && x.car.log.length === 1, 'let go: asked and answered');
    }
    {
        let on = false;
        const x = await make(() => on);
        x.car.busyFor = 3;
        const p = x.l.read(0x12, 0x4A36), q = x.l.read(0x12, 0x4A37);
        await T.tick(150);
        const before = x.car.log.length;
        on = true;
        const v = await T.until(p), w = await T.until(q);
        ok(before === 2 && x.car.log.length === before && v === undefined && w === undefined, 'held between two tries after "busy": no further try, and what waits behind it stays too', before + ' then ' + x.car.log.length);
    }
    {
        const x = await make(() => { throw new Error('x'); });
        const v = await T.until(x.l.read(0x12, 0x4A36));
        ok(v && v[0] === 0x62, 'a hold that throws holds nothing');
        const run = async (hold) => { const y = await make(hold); y.car.busyFor = 2; const a = await T.until(y.l.read(0x12, 0x4A36)), t = y.car.log[0][0]; return JSON.stringify([Array.from(a), y.car.log.map((e) => [e[0] - t, e[1]]), y.l.stats.sent, y.l.busy]); };
        const a = await run(undefined), b = await run(() => false);
        ok(a === b && /\[0,.*\[100,.*\[300,/.test(a), 'without a hold, and with one that is open: the same requests at the same moments', a);
        const heard = [], z = await make();
        z.l.frames((uds, ecu) => heard.push(ecu + ':' + Array.from(uds).join(',')));
        z.car.frame(0x29, [0x59, 2, 0xFF]); z.car.frame(0x12, [0x62, 1, 2, 3]);
        ok(heard.join(' ') === '41:89,2,255 18:98,1,2,3', 'frames(): every answer on the link, ours or not', heard.join(' '));
    }
}

/* ---------------- 3. the real engine beside the real Faults ---------------- */
const APP_JSON = JSON.parse(fs.readFileSync(path.join(APP, 'app.json'), 'utf8'));
/** A table of main.js by its name, without running main.js. */
function fromMain(name) {
    const src = fs.readFileSync(path.join(APP, 'main.js'), 'utf8'), at = src.indexOf('const ' + name + ' =');
    let j = src.indexOf('=', at) + 1;
    while (/\s/.test(src[j])) j++;
    const open = src[j], close = open === '{' ? '}' : ']';
    let depth = 0, k = j;
    for (; k < src.length; k++) {
        if (src[k] === '/' && src[k + 1] === '/') { k = src.indexOf('\n', k); continue; }
        if (src[k] === open) depth++; else if (src[k] === close && --depth === 0) break;
    }
    return vm.runInNewContext('(' + src.slice(j, k + 1) + ')');
}
/** A unit that also answers every reading of a value (22, and OBD 01) with something. */
const talk = (u) => Object.assign(u, { delay: 40, on: (r, reply) => {
    if (r[0] === 0x22 && !(r[1] === 0xF1 && r[2] === 0x50)) { reply([0x62, r[1], r[2], 0x5A, 0x10]); return true; }
    if (r[0] === 0x01) { reply([0x41, r[1], 0x80]); return true; }
    return false;
} });
/**
 * One transport for both apps, that takes one request at a time: another one inside a request's time is turned away. by: who
 * sent what; turned: whom it turned away.
 */
function transport(car) {
    const t = { by: { cc: [], faults: [] }, turned: { cc: 0, faults: 0 }, until: 0, last: null };
    t.signals = (who) => Object.assign({}, car.signals, { call: (p, method, x, ms) => {
        t.by[who].push(Date.now());
        if (Date.now() < t.until && t.last !== who) { t.turned[who]++; return Promise.resolve({ TasuErrorEnum: 'APP_REQUEST_TEMPORARILY_NOT_ACCEPTED' }); }
        t.until = Date.now() + (x.targetAddress === 0xDF ? 2000 : 60); t.last = who;
        return car.signals.call(p, method, x, ms);
    } });
    return t;
}
let HudApp = null, ENGINES = null, SHARED_KEYS = null;
async function engine(signals, log, put) {
    if (!HudApp) {
        HudApp = mod('hud'); ENGINES = fromMain('ENGINES'); SHARED_KEYS = fromMain('SHARED');
        const crc = mod('cluster_render_client'), CR = crc.ClusterRender || crc;
        CR.prototype._open = function () {
            if (this.closed || this.sock) return;
            this.sock = { write() { return true; }, destroy() {}, end() {}, on() {}, once() {}, removeAllListeners() {}, setNoDelay() {} };
            this.connected = true;
            setImmediate(() => this._event({ ev: 'hello', proto: 1, backend: 'id7', targets: 'map:1088x480,panel:1920x720,hud:480x240', host_layers: 1, text: 1, canvas: 1, values: 1 }));
        };
        CR.prototype._write = function () {};
    }
    const SettingsView = mod('settings_view'), byKey = new Map(), values = {}, l = [], e = ENGINES.cluster;
    APP_JSON.settings.forEach((s) => { if (!byKey.has(s.key)) { byKey.set(s.key, s); values[s.key] = s.default; } });
    Object.assign(values, { c_hudLayout: 'track', c_on: true, demo: 'off' });
    const store = { get: (k) => values[k], set: (k, v) => { values[k] = v; l.forEach((fn) => fn(k, v)); }, onChange: (fn) => l.push(fn), item: (k) => byKey.get(k), display: (k) => String(values[k]) };
    const settings = new SettingsView(store, { prefix: e.prefix, own: e.own, shared: SHARED_KEYS }), all = APP_JSON.config || {}, config = {};
    Object.keys(all).forEach((k) => { if (!ENGINES[k]) config[k] = all[k]; });
    Object.assign(config, all.cluster);
    const h = new HudApp({ log, settings, signals, spec: Object.assign({}, APP_JSON, { id: e.hello, config }), dataDir: folder('data') });
    h.recHooks = { want: () => 1000, put, poll: () => {} };          // the recorder wants everything, always: the worst case for the link
    h.start();
    await T.tick(500);
    return h;
}
async function whole() {
    const { Uds } = require(path.join(FAULTS, 'uds.js')), { CarState } = require(path.join(FAULTS, 'car_state.js')), { Link } = require(path.join(FAULTS, 'link.js'));
    const { Clear } = require(path.join(FAULTS, 'clear.js')), { History } = require(path.join(FAULTS, 'history.js')), { Handoff } = require(path.join(FAULTS, 'handoff.js'));
    const make = async (o) => {
        rmTree(path.join(SHM, 'cat-faults'));
        // made-up units and codes of our own public table (server/lib/fault_table.js); nothing of a real car
        const car = new FakeCar(Object.assign({ units: [talk({ a: 0x12, type: '0A0B12', dtcs: { 140110: 0x08 } }), talk({ a: 0x18, type: '0F23A0', dtcs: {} }), talk({ a: 0x29, type: '0A0B29', dtcs: { '480A12': 0x09 } })] }, o));
        const w = { car, t: transport(car), log: fakeLog(), flog: fakeLog(), puts: [] };
        w.hud = await engine(w.t.signals('cc'), w.log, (id) => w.puts.push([Date.now(), id]));
        car.tell(SPEED); car.tell(RPM);
        const dir = folder('faults'), sig = w.t.signals('faults'), screen = { front: () => true, visit: () => 1 };
        w.uds = await new Uds(sig, w.flog).init();
        w.state = await new CarState(sig, w.flog).start();
        w.history = new History(dir, w.flog);
        w.link = new Link({ uds: w.uds, car: w.state, screen, log: w.flog });
        w.clear = new Clear({ uds: w.uds, car: w.state, link: w.link, history: w.history, screen, log: w.flog });
        w.hand = new Handoff({ dataDir: dir, log: w.flog, base: SHM });
        // what the app writes carries this machine's own time: the virtual clock's instead
        const stamped = (n) => fs.utimesSync(path.join(SHM, 'cat-faults', n), Date.now() / 1000, Date.now() / 1000);
        w.open = () => { w.hand.opened(); stamped('pack.json'); };
        w.read = async () => { const r = await T.until(w.link.read({ scope: 'stored', known: {} })); if (r.ok) { w.hand.publish(r.read, w.history.cleared); stamped('out.json'); } return r; };
        w.wipe = async () => {
            const c = w.clear.confirmation('all');
            c.down();
            for (let t = 0; t < 2000; t += 50) { await T.tick(50); c.step(); }
            c.up();
            return T.until(w.clear.run(c.take(), 'all', {}));
        };
        w.sent = () => w.t.by.cc.length;
        w.since = async (ms) => { const n = w.sent(); await T.tick(ms); return w.sent() - n; };
        w.end = async () => { w.hud.stop(); await T.tick(3000); };
        return w;
    };
    {
        const w = await make({ speed: 0, rpm: 0 });
        const free = await w.since(20000);
        ok(free > 20, 'the engine off, Faults closed: the readouts are asked as ever', free + ' requests in 20 s');
        // the page opens in the middle of a tick that has several units to ask
        const n0 = w.sent();
        while (w.sent() === n0) await T.tick(5);
        w.open();
        const n1 = w.sent();
        await T.tick(3000);
        const n2 = w.sent();
        const r = await w.read();
        w.history.saveBefore(r.read);
        await T.tick(20000);
        const c = await w.wipe();
        await T.tick(1500);
        const r2 = await w.read();
        await T.tick(60000);
        ok(n2 === n1, 'from the moment the page opens nothing more leaves, not even the rest of the step under way', n2 - n1);
        ok(r.ok && r.read.list.length === 2 && c && !c.stop && r2.ok && !r2.read.list.length, 'Faults read 2 entries, cleared them and read none', JSON.stringify([r.why, c && c.stop, r2.why, r2.ok && r2.read.list.length]));
        ok(w.sent() === n1 && w.t.turned.faults === 0, 'in that whole time Cat Clusters sent 0 requests and Faults was turned away 0 times', (w.sent() - n1) + ' requests, turned away ' + w.t.turned.faults);
        await T.tick(6 * 60000);
        const at = w.puts.length, back = await w.since(20000);
        ok(back > 20 && w.puts.length > at, '6 min after the last change the readouts come back by themselves', back + ' requests, ' + (w.puts.length - at) + ' values');
        const said = w.log.lines.filter((l) => /diag link: (quiet|asking again)/.test(l));
        ok(said.length === 2, 'the log says so once each way', said.join(' | '));
        ok(!w.log.lines.some((l) => /^error/.test(l)), 'no error in the log', w.log.lines.filter((l) => /^error/.test(l))[0]);
        ok(!w.log.lines.some((l) => /cancelled/.test(l)) && w.puts.slice(at).some((x) => x[1] === 'fuelPct'), 'the pause is no silence of a unit: the fuel level is asked again at once, not at its slow pace', w.log.lines.filter((l) => /cancelled/.test(l))[0]);
        // Faults read again from a page that has been open for long: no file is new, only its answers are heard
        let first = null, by = 0;
        w.car.frames.push((f) => { if (first === null && f.udsResponse[9] === 0x59) { first = Date.now(); by = w.sent(); } });
        const t0 = Date.now(), again = w.link.read({ scope: 'stored', known: {} });
        await T.until(again);
        await T.tick(20000);
        ok(first !== null && w.sent() === by, 'a read while no file is fresh: silent from its first answer on', (w.sent() - by) + ' requests, the first answer after ' + (first - t0) + ' ms, turned away ' + w.t.turned.faults);
        await T.tick(60000);
        ok(await w.since(5000) > 0, '... and asking again after it');
        await w.end();
    }
    {
        const w = await make({ speed: 0, rpm: 0 });
        w.open(); await T.tick(1000);
        ok(await w.since(5000) === 0, 'parked with the page open: quiet');
        w.car.rpm = 750;
        const run = await w.since(5000);
        w.car.speed = 60; w.car.rpm = 2200;
        const drive = await w.since(5000);
        ok(run > 5 && drive > 5, 'the engine starts: asked again at once, and while driving', run + ', ' + drive);
        // a red light within the 6 min after a read: the engine stops, the lever stays in D
        w.car.speed = 0; w.car.rpm = 0; w.hud.car.live.stage = 'D'; w.car.frame(0x29, [0x59, 2, 0xFF]);
        const halt = await w.since(40000), v0 = w.puts.length; await T.tick(5000);
        ok(halt > 40 && w.puts.length > v0, 'a Start-Stop halt of 40 s in D: the readouts go on', halt + ' requests');
        w.hud.car.live.stage = 'P'; await T.tick(1000);
        ok(await w.since(5000) === 0, '... then P with the engine off: quiet again');
        w.car.speed = null; w.car.rpm = null;
        ok(await w.since(5000) > 5, 'the car says neither speed nor rpm: asked, as before 0.46.0');
        await w.end();
    }
    {
        const run = async (faults) => { const w = await make({ speed: 0, rpm: 800 }); const t0 = Date.now(); if (faults) { w.open(); w.car.frame(0x29, [0x59, 2, 0xFF]); } await T.tick(30000); const r = JSON.stringify(w.car.log.map((x) => [x[0] - t0, x[1]])); await w.end(); return r; };
        const a = await run(false), b = await run(true);
        ok(a === b && a.length > 500, 'the engine running: with fresh files and frames of Faults the same requests at the same moments as without', a.length + ' / ' + b.length + ' bytes');
    }
    {
        without = './diag_quiet';
        const cached = Object.keys(require.cache).filter((k) => /diag_quiet\.js$/.test(k) && k.indexOf(SHARED) === 0).map((k) => [k, require.cache[k]]);
        cached.forEach((c) => { delete require.cache[c[0]]; });
        const w = await make({ speed: 0, rpm: 0 });
        w.open();
        const n = await w.since(5000);
        without = null; cached.forEach((c) => { require.cache[c[0]] = c[1]; });
        ok(n > 5 && w.log.lines.some((l) => /no quiet for Faults/.test(l)), 'without the module the poller works as before and says so', n + ' requests');
        await w.end();
    }
}

/* ---------------- 4. options of the recorder and the uploader ---------------- */
async function options() {
    const Rec = mod('recorder'), RecSignals = mod('rec_signals'), RecStore = mod('rec_store'), Uploader = mod('rec_upload');
    const mk = (extra) => {
        const x = { now: 5e6, got: [], puts: [] }, dataDir = folder('rec');
        const settings = { get: () => true, onChange: () => () => {} };
        const hub = { watch: () => Promise.resolve({ shutdown() {} }), onField() {} };
        const store = new RecStore({ dataDir, version: '1', log: fakeLog(), machineIdPaths: [path.join(TMP, 'none')] });
        x.dataDir = dataDir;
        x.rec = new Rec(Object.assign({ hub, settings, log: fakeLog(), dataDir, spec: { version: '0.45.2', config: { recorder: {} } }, store, mono: () => x.now,
            Uploader: function (o) { x.opts = o; this.setTrip = () => {}; this.onChange = () => () => {}; this.view = () => ({}); this.start = () => {}; this.stop = () => {}; this.nudge = () => {}; } }, extra));
        x.rec.on = true;
        x.rec.sig.put = (id, v, t) => x.puts.push([id, v, t]);
        return x;
    };
    {
        const x = mk(), h = x.rec.hooks(), stale = RecSignals.UDS_STALE.oilPressure;
        h.put('oilPressure', 3.4);
        h.put('oilPressure', 3.5, x.now - 300);
        h.put('oilPressure', 3.6, x.now + 900);
        h.put('oilPressure', 3.7, null); h.put('oilPressure', 3.8, NaN); h.put('oilPressure', 3.9, '7');
        ok(JSON.stringify(x.puts.map((p) => p[2] - x.now)) === '[0,-300,0,0,0,0]', 'put(id, v): now, as before; put(id, v, t): at t, never later than now; a t that is no number: now', JSON.stringify(x.puts));
        x.puts.length = 0;
        h.put('oilPressure', 4, x.now - stale - 1); h.put('oilPressure', 4, x.now - stale); h.put('oilPressure', 4, x.now - stale + 1); h.put('nothing', 4, x.now - 1);
        ok(x.puts.filter((p) => p[0] === 'oilPressure').length === 1, 'a value older than its hold (' + stale + ' ms) is not taken', JSON.stringify(x.puts));
    }
    {
        const x = mk(), y = mk({ logPath: '/x/cat_link.log', agent: 'cat-clusters/0.46.0 (cat-link/0.1.0)' });
        ok(x.opts && x.opts.logPath === undefined && x.opts.agent === undefined && y.opts.logPath === '/x/cat_link.log' && y.opts.agent === 'cat-clusters/0.46.0 (cat-link/0.1.0)', 'the recorder hands logPath and agent on, and nothing when they are not given');
        const up = (o) => new Uploader(Object.assign({ store: x.rec.store, dataDir: x.dataDir, version: '0.45.2', log: fakeLog() }, o)), node = ' node/' + process.version.slice(1);
        ok(up({})._ua() === 'cat-clusters/0.45.2' + node && up({}).logPath === path.join(x.dataDir, 'cat_clusters.log'), 'without them: the name and the log as ever', up({})._ua());
        ok(up({ agent: 'cat-clusters/0.46.0 (cat-link/0.1.0)' })._ua() === 'cat-clusters/0.46.0 (cat-link/0.1.0)' + node, 'with one: that name', up({ agent: 'cat-clusters/0.46.0 (cat-link/0.1.0)' })._ua());
        ok(['', 'a\r\nX: y', 'a\nb', 'кот/1', 'a'.repeat(300), 7, null, {}].every((a) => up({ agent: a })._ua() === 'cat-clusters/0.45.2' + node), 'one that could break the header is not taken');
        const l = Rec.uplink({ dataDir: x.dataDir, spec: { version: '0.45.2' }, log: fakeLog(), Uploader, logPath: '/x/cat_link.log', agent: 'cat-link/0.1.0' });
        ok(l.up && l.up.logPath === '/x/cat_link.log' && l.up._ua() === 'cat-link/0.1.0' + node, 'uplink() with the real uploader: the same');
    }
}

/* ---------------- 5. what moved ---------------- */
async function moved() {
    const requires = (f) => (fs.readFileSync(path.join(SHARED, f), 'utf8').match(/require\('([^']+)'\)/g) || []).map((s) => s.slice(9, -2));
    const only = (f, list) => ok(requires(f).every((r) => list.indexOf(r) >= 0), f + ' needs only ' + (list.join(', ') || 'nothing'), requires(f).join(', '));
    const A = mod('atomic'), RS = mod('rec_store'), W = mod('when'), P = mod('page_recorder');
    ok(typeof A.writeFileAtomic === 'function' && A.writeFileAtomic === RS.writeFileAtomic && A.writeFileAtomicSync === RS.writeFileAtomicSync && A.TMP_SIBLING_RE === RS.TMP_SIBLING_RE, 'the atomic write: the recorder\'s store has the very same functions');
    ok(typeof W.when === 'function' && W.when === P.when, 'when(): the recorder\'s page has the very same function');
    ok(typeof mod('woc_turn').turnOf === 'function', 'the turn parser is there by itself');
    only('atomic.js', ['fs', 'path', 'crypto']); only('when.js', ['./page_text']); only('woc_turn.js', []); only('diag_quiet.js', ['fs', 'path']);
    ok(['cams.js', 'theme_guard.js', 'user_dash.js', 'faults_job.js'].every((f) => requires(f).indexOf('./rec_store') < 0) && !/load\('\.\/rec_store'\)/.test(fs.readFileSync(path.join(SHARED, 'cams.js'), 'utf8')), 'cams, theme_guard, user_dash and faults_job do not pull in the recorder\'s store');
    ok(['page_about.js', 'page_dash.js'].every((f) => requires(f).indexOf('./page_recorder') < 0), 'two pages do not pull in the recorder\'s page for a date');
    ok(['atomic.js', 'when.js', 'woc_turn.js', 'diag_quiet.js'].every((f) => APP_JSON.shared.indexOf(f) >= 0), 'all four are in the package');
    // an own file, all or nothing
    const d = folder('atomic'), f = path.join(d, 'a.json');
    const err = A.writeFileAtomicSync(f, 'one', { mode: 0o600 }), e2 = await A.writeFileAtomic(f, 'two', { mode: 0o600 });
    ok(!err && !e2 && fs.readFileSync(f, 'utf8') === 'two' && fs.readdirSync(d).join() === 'a.json', 'it writes, writes over and leaves nothing beside', String(err || e2 || fs.readdirSync(d)));
    const bad = { __proto__: fs, renameSync() { const e = new Error('full'); e.code = 'ENOSPC'; throw e; } };
    ok(A.writeFileAtomicSync(f, 'three', { mode: 0o600, fs: bad }) && fs.readFileSync(f, 'utf8') === 'two' && fs.readdirSync(d).join() === 'a.json', 'a write that fails leaves the old file whole');
}

/* ---------------- 6. zeros that a service left behind ---------------- */
async function gone() {
    const load = Module._load, readFile = fs.readFileSync, prox = {}, values = { statusCarSpeed2: { speedVehicleCentreOfGravity: 0 }, statusEngineSpeed2: { actualValueRPMEngineCrankshaft: 0 } };
    const native = { buildProxy: (cfg) => { const p = { subs: {}, avail: [], up: false, init: () => Promise.resolve(), shutdown() {}, isAvailable: () => p.up,
        getValue: (f) => (p.up && values[f] && native.getters ? Promise.resolve(values[f]) : Promise.reject(new Error('no'))), subscribe: (o) => { p.subs[o.name] = o.onReceive; return Promise.resolve(); },
        subscribeToAvailability: (fn) => { p.avail.push(fn); fn(p.up); }, go(up) { p.up = up; p.avail.forEach((fn) => fn(up)); } }; prox[cfg.iface] = p; return Promise.resolve(p); }, getters: true };
    Module._load = function (r, parent, m) { return r === 'someip' ? native : load.call(this, r, parent, m); };
    fs.readFileSync = function (f, o) {
        const m = /(someipdefs|someipInterfaces)[\\/](.+)\.json$/.exec(String(f));
        return m ? JSON.stringify({ iface: m[2], fields: { statusCarSpeed2: { getter: true }, statusEngineSpeed2: { getter: true } } }) : readFile.apply(fs, arguments);
    };
    const file = path.join(KIT, 'signals.js'), was = require.cache[file];
    delete require.cache[file];
    try {
        const signals = require(file), Hub = mod('signal_hub'), CarMod = require(path.join(KIT, 'car.js')), Car = CarMod.Car || CarMod, DiagQuiet = mod('diag_quiet'), log = fakeLog();
        const mk = async (sig) => {
            Object.keys(prox).forEach((k) => { delete prox[k]; });
            const ctx = { log, signals: sig, settings: { get: () => undefined, onChange() {} }, spec: { signals: {} } }, car = new Car(ctx, ['rpm', 'speed']), base = folder('gone');
            fs.mkdirSync(path.join(base, 'cat-faults'));
            const c = { car, q: new DiagQuiet({ car: () => car, log, base }), V: null, E: null };
            await T.tick(200);
            c.V = prox['de_bmw_infotainment_vehicle_Vehicle2']; c.E = prox['de_bmw_infotainment_vehicle_CDS'];
            c.held = () => { c.q.heard([0x59, 2, 0xFF]); return c.q.held(); };
            return c;
        };
        for (const w of [['signals.js alone', () => signals], ['through the hub', () => new Hub(signals, log)]]) {
            const c = await mk(w[1]());
            native.getters = true;
            c.V.go(true); c.E.go(true); await T.tick(200);
            ok(c.held(), w[0] + ': both services there, the car parked: held');
            await T.tick(20 * 60000);
            ok(c.held(), w[0] + ': ... also after 20 min in which nothing changed and so nothing was sent');
            c.V.go(false); await T.tick(1000);
            const a = c.held(); c.E.go(false); await T.tick(1000); const b = c.held();
            ok(!a && !b && c.car.live.speed === 0 && c.car.live.rpm === 0, w[0] + ': the speed\'s service went, then the rpm\'s: the zeros are still there and hold nothing', JSON.stringify([a, b]));
            native.getters = false; c.V.go(true); c.E.go(true); await T.tick(5000);
            ok(!c.held(), w[0] + ': both back and nothing said yet: not held');
            c.V.subs.statusCarSpeed2({ speedVehicleCentreOfGravity: 0 }); const half = c.held(); c.E.subs.statusEngineSpeed2({ actualValueRPMEngineCrankshaft: 0 });
            ok(!half && c.held(), w[0] + ': ... held again with a new zero of each', JSON.stringify(half));
            native.getters = true; c.V.go(false); c.E.go(false); await T.tick(100); c.V.go(true); c.E.go(true); await T.tick(200);
            ok(c.held(), w[0] + ': a service that restarts and answers when it is asked: held at once');
        }
    } finally { Module._load = load; fs.readFileSync = readFile; if (was) require.cache[file] = was; else delete require.cache[file]; }
}

(async () => {
    await part('the rule alone', rule);
    await part('the link', link);
    await part('the engine beside Faults', whole);
    await part('the options', options);
    await part('what moved', moved);
    await part('a service that went away', gone);
    console.log(passed + ' ok, ' + failed + ' failed');
    process.exit(failed ? 1 : 0);
})();
