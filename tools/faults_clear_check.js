'use strict';
/**
 * faults_clear_check.js - the clear of apps/cat_faults on a fake car (tools/lib/fake_car.js): what may leave the app,
 * the table of refusals (each condition alone, and each one changing after every single request), the confirmation's
 * token, and every way a unit can answer. The bytes that left are compared whole in every scenario.
 *
 *   node tools/faults_clear_check.js [--verbose]
 *
 * One line per check, exit 1 on any failure. The clock is virtual: nothing here waits for real time.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { clock, FakeCar, fakeLog, SPEED, RPM, STATE, POWER, TASU } = require('./lib/fake_car');

const T = clock();
const ROOT = path.resolve(__dirname, '..'), APP = path.join(ROOT, 'apps', 'cat_faults');
const VERBOSE = process.argv.indexOf('--verbose') >= 0;
const { Uds, ALL } = require(path.join(APP, 'uds.js'));
const { CarState } = require(path.join(APP, 'car_state.js'));
const { Link, allowed: readAllowed } = require(path.join(APP, 'link.js'));
const { Clear, allowed: clearAllowed, REASONS } = require(path.join(APP, 'clear.js'));
const { History } = require(path.join(APP, 'history.js'));
const { outcome } = require(path.join(APP, 'outcome.js'));

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'faults_clear_check-'));
process.on('exit', () => { fs.readdirSync(TMP).forEach((d) => { const p = path.join(TMP, d); try { fs.chmodSync(p, 0o700); } catch (e) { /* gone */ } fs.readdirSync(p).forEach((f) => fs.unlinkSync(path.join(p, f))); fs.rmdirSync(p); }); fs.rmdirSync(TMP); });

let passed = 0, failed = 0;
function ok(cond, what, why) {
    if (cond) { passed++; if (VERBOSE) console.log('ok   ' + what); } else { failed++; console.log('FAIL ' + what + (why === undefined ? '' : ': ' + (typeof why === 'string' ? why : JSON.stringify(why)))); }
    return !!cond;
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const eq = (a, b, what) => ok(same(a, b), what, 'got ' + JSON.stringify(a) + ', want ' + JSON.stringify(b));
/** A part of the run in one line. */
function part(name, before) { console.log((failed === before[1] ? 'ok   ' : 'FAIL ') + name + ' (' + (passed - before[0]) + ' checks)'); }
const mark = () => [passed, failed];

/* made-up units and codes of our own public table (server/lib/fault_table.js); nothing of a real car */
const DME = 0x12, DSC = 0x29, BDC = 0x40, FZD = 0x56, HU = 0x63;
const fourUnits = () => [
    { a: DME, type: '0A0B12', dtcs: { 140110: 0x08, 118001: 0x08 } },
    { a: DSC, type: '0A0B29', dtcs: { '480A12': 0x09 } },
    { a: BDC, type: '0A0B40', dtcs: { '80402F': 0x08 } },
    { a: HU, type: '0A0B63', dtcs: {} },
];
const READ_ALL = ['DF 19 02 0C', '12 22 F1 50', '29 22 F1 50', '40 22 F1 50'];
const CLEAR_ALL = 'DF 14 FF FF FF';

let dirs = 0;
/** The app's modules on a fake car, read once and saved: a clear is allowed. o: the car's, and { read: false, save: false } */
async function world(o) {
    o = o || {};
    const w = { front: true, visit: 1, log: fakeLog(), dir: path.join(TMP, 'd' + (++dirs)) };
    fs.mkdirSync(w.dir);
    w.car = new FakeCar(Object.assign({ units: fourUnits() }, o));
    w.screen = { front: () => w.front, visit: () => w.visit };
    w.uds = await new Uds(w.car.signals, w.log).init();
    w.state = await new CarState(w.car.signals, w.log).start();
    w.history = new History(w.dir, w.log);
    w.link = new Link({ uds: w.uds, car: w.state, screen: w.screen, log: w.log });
    w.clear = new Clear({ uds: w.uds, car: w.state, link: w.link, history: w.history, screen: w.screen, log: w.log });
    await T.flush();
    if (o.late !== undefined) { w.car.state = null; w.car.onSend = () => { w.car.onSend = null; w.car.state = o.late; }; }
    if (o.read !== false) {
        const r = await T.until(w.link.read({ scope: 'stored', known: {} }));
        if (!r.ok) throw new Error('the fake car was not read: ' + r.why + '\n' + w.log.lines.join('\n'));
        w.read = r.read;
        if (o.save !== false) w.history.saveBefore(w.read);
        w.car.sent.length = 0;
    }
    return w;
}
/** ms pass while the page draws every 50 ms. */
async function held(c, ms) { for (let t = 0; t < ms; t += 50) { await T.tick(50); c.step(); } }
/** A token for target, held for the two seconds and let go. */
async function token(w, target) {
    const c = w.clear.confirmation(target);
    c.down();
    await held(c, 2000);
    c.up();
    return c.take();
}
/** Confirm and clear: { r: run()'s result, sent: the bytes that left }. */
async function go(w, target, o) {
    const t = await token(w, target);
    const at = w.car.sent.length;
    const r = await T.until(w.clear.run(t, target, o && o.on));
    await T.tick(1000);
    return { r, sent: w.car.sent.slice(at) };
}
const writes = (sent) => sent.filter((s) => !/^.. (19|22) /.test(s));

/* ---------------- 1. the two lists ---------------- */
async function lists() {
    const at = mark();
    const F = 0xFF, shapes = [[], [0], [1], [2], [3], [F], [0x02, 0x0C], [0x02, F], [0x02, 0x08], [0x01, F], [0x0A], [0xF1, 0x50], [0xF1, 0x90], [F, F, F], [F, F], [F, F, F, F], [0, 0, 0], [0x12, 0x03, 0x08], [F, F, F, 1],
        [0x06, 0x14, 0x01, 0x10, F], [0x04, 0x14, 0x01, 0x10, F], [0x04, 0x14, 0x01, 0x10, 1], [0x04, 0x14, 0x01, 0x10, 2], [0x06, 0x14, 0x01, 0x10, 1], [0x03], [0x83], [0x81], [0x40, 3]];
    const targets = [ALL, 0x00, 0x01, 0x12, 0x29, 0x63, 0xDE, 0xE0, 0xEF, 0xF1, 0xF2, 0xFF, 0x100, -1, 1.5, NaN, null, undefined, '18'];
    const isUnit = (t) => typeof t === 'number' && Math.floor(t) === t && t >= 0 && t < 0xDF;
    const reads = (t, s, d) => { const k = JSON.stringify(d); return t === ALL ? s === 0x19 && (k === '[2,12]' || k === '[2,255]') : isUnit(t) && ((s === 0x22 && k === '[241,80]') || (s === 0x19 && d.length === 5 && ((d[0] === 6 && d[4] === F) || (d[0] === 4 && (d[4] === F || d[4] === 1))))); };
    const clears = (t, s, d, ses) => { const k = JSON.stringify(d); return s === 0x14 ? k === '[255,255,255]' && (t === ALL || isUnit(t)) : s === 0x10 ? isUnit(t) && (k === '[3]' || (k === '[1]' && ses.has(t))) : false; };
    const passes = (fn) => { try { return fn() === true; } catch (e) { return false; } };
    let wrong = [], n = 0;
    const sessions = new Set([0x12]);
    for (let sid = 0; sid < 256; sid++) {
        targets.forEach((t) => shapes.forEach((d) => {
            n += 2;
            if (passes(() => readAllowed(t, sid, d)) !== reads(t, sid, d)) wrong.push('read ' + t + ' ' + sid + ' ' + d);
            if (passes(() => clearAllowed(t, sid, d, sessions)) !== clears(t, sid, d, sessions)) wrong.push('clear ' + t + ' ' + sid + ' ' + d);
        }));
    }
    ok(!wrong.length, 'all 256 services, ' + n + ' requests: only the reads of the reader and the three of the clear pass', wrong.slice(0, 5).join('; '));
    ok(!passes(() => clearAllowed(0x12, 0x10, [1], undefined)), 'the normal session only to a unit that was asked into the other one');
    // the same through the transport's port: what is not on the list never reaches it
    const w = await world({ read: false });
    const port = w.uds.port((t, s, d) => clearAllowed(t, s, d, new Set())), rport = w.uds.port(readAllowed);
    let threw = 0, asked = 0;
    for (let sid = 0; sid < 256; sid++) {
        for (const p of [port, rport]) {
            for (const d of [[0xFF, 0xFF], [0x01], [0x02, 0x08], [0xF1, 0x90]]) {
                asked += 2;
                await T.until(p.one(0x12, sid, d, { timeoutMs: 100 })).then(() => 0, () => { threw++; });
                await T.until(p.all(sid, d, { idleMs: 100 })).then(() => 0, () => { threw++; });
            }
        }
    }
    ok(threw === asked && !w.car.log.length, 'through the port: ' + asked + ' requests that are on no list all throw, not one reaches the transport', threw + ' of ' + asked + ', left ' + w.car.log.slice(0, 3).join('; '));
    ok((() => { try { w.uds.port(); return false; } catch (e) { return true; } })() && !['one', 'all', 'send', '_attempt'].some((k) => k !== '_attempt' && typeof w.uds[k] === 'function'), 'the transport sends for nobody without a list');
    part('1. the two lists of what may leave the app', at);
}

/* ---------------- 2. the table of refusals: every condition alone ---------------- */
/** [reason, what is wrong, how it gets so (w: the world, everything else fine)] */
const TABLE = [
    ['page', 'the page is not in front', (w) => { w.front = false; }],
    ['no_read', 'the page was closed and opened again since the read', (w) => { w.visit++; }],
    ['no_read', 'nothing has been read', null, { read: false }],
    ['no_read', 'the ignition was off while it was read, and is on now', (w) => { w.car.state = 7; }, { state: 5 }],
    ['no_read', 'the engine ran while it was read, and is off now', (w) => { w.car.state = 7; w.car.rpm = 0; }, { state: 10, rpm: 700 }],
    ['no_read', 'the state came only during the read', null, { late: 7 }],
    ['no_read', 'the ignition was off for a moment since the read', (w) => { w.car.state = 5; w.car.state = 7; }],
    ['no_read', 'the engine turned for a moment since the read', (w) => { w.car.rpm = 300; w.car.rpm = 0; }],
    ['no_read', 'the state was unknown for a moment since the read', (w) => { w.car.state = null; w.car.state = 7; }],
    ['state', 'the state service went away and came back, and has not said anything new', (w) => { w.car.service(STATE, false); w.car.service(STATE, true); }],
    ['state', 'a value from before is served while the state service is away, and it comes back silent', (w) => { w.car.service(STATE, false); w.car.watches.filter((q) => q.iface === STATE).forEach((q) => Object.keys(q.handlers).forEach((f) => q.handlers[f]({ statusConditionVehicle: 7 }))); if (w.state.state() !== null) throw new Error('a state while its service is away'); w.car.service(STATE, true); }],
    ['read_old', 'the read is 5 minutes old', () => T.tick(5 * 60000 + 1)],
    ['not_saved', 'the list is not saved', null, { save: false }],
    ['nothing', 'the unit has no entries', null, { target: HU }],
    ['nothing', 'the unit did not answer the read', null, { target: FZD }],
    ['nothing', 'the target is every unit\'s own address', null, { target: ALL }],
    ['nothing', 'the target is no address', null, { target: '18' }],
    ['speed', 'the speed is not filled in', (w) => { w.car.speed = null; }],
    ['speed', 'the last speed is over 3 s old', async (w) => { w.car.quiet(); await T.tick(3100); }],
    ['speed', 'the speed service is gone', (w) => { w.car.service(SPEED, false); }],
    ['moving', 'the car rolls at 0.1 km/h', (w) => { w.car.speed = 0.1; }],
    ['moving', 'the car drives', (w) => { w.car.speed = 57; }],
    ['state', 'the car\'s state is not filled in', (w) => { w.car.state = null; }],
    ['state', 'the car\'s state is a number nobody knows', (w) => { w.car.state = 9; }],
    ['state', 'the two copies of the state do not agree', (w) => { w.car.copy('VehicleCondition', 10); }],
    ['state', 'the state service is gone', (w) => { w.car.service(STATE, false); }],
    ['off', 'the ignition is off, somebody in the car', (w) => { w.car.state = 5; }],
    ['off', 'the car is parked', (w) => { w.car.state = 2; }],
    ['starting', 'the engine starts', (w) => { w.car.state = 8; }],
    ['ready', 'ready to drive, the engine paused by Start-Stop (0 rpm)', (w) => { w.car.state = 10; }],
    ['leaving', 'the car switches off', (w) => { w.car.state = 12; }],
    ['rpm', 'the engine speed is not filled in', (w) => { w.car.rpm = null; }],
    ['rpm', 'the engine speed service is gone', (w) => { w.car.service(RPM, false); }],
    ['running', 'the engine runs', (w) => { w.car.rpm = 720; }],
    ['running', 'the engine turns at a quarter of a turn a minute', (w) => { w.car.rpm = 0.25; }],
    ['asleep', 'the head unit has been off for a minute', async (w) => { w.car.power = 'SLEEPDELAY_MODE_USER_OFF'; await T.tick(60000); }],
];

async function alone() {
    const at = mark(), seen = new Set();
    for (const row of TABLE) {
        const o = row[3] || {}, w = await world(o), target = o.target === undefined ? 'all' : o.target;
        if (row[2]) await row[2](w);
        await T.until(w.state.refresh());
        const why = w.clear.why(target), x = await go(w, target);
        seen.add(row[0]);
        ok(why === row[0] && x.r.stop === row[0] && !x.sent.length && !x.r.sent && !x.r.done.length, row[0] + ': ' + row[1] + ': refused, nothing sent', { why, stop: x.r.stop, sent: x.sent });
    }
    // the same for one unit, and with everything right it goes
    for (const target of ['all', DME]) {
        const w = await world();
        eq(w.clear.why(target), null, 'everything as it must be: ' + target + ' may be cleared');
        const x = await go(w, target);
        ok(!x.r.stop && x.sent.length === 1, 'and it goes (' + target + ')', x);
    }
    const w = await world({ units: [{ a: HU, dtcs: {} }] });
    await T.until(w.state.refresh());
    eq(w.clear.why('all'), 'nothing', 'a car without entries: nothing to clear');
    ok(REASONS.every((r) => seen.has(r) || ['stopped', 'token'].indexOf(r) >= 0), 'every reason of the gate is in this table (stopped and token: below)', REASONS.filter((r) => !seen.has(r)).join(' '));
    // on the disk means: fsync, before saveBefore says yes and before the first request leaves
    const f = await world({ save: false }), sync = fs.fsyncSync, steps = [];
    fs.fsyncSync = function (fd) { steps.push(fs.fstatSync(fd).isDirectory() ? 'folder' : 'file'); return sync.apply(fs, arguments); };
    const yes = f.history.saveBefore(f.read);
    const first = steps.slice();
    steps.length = 0;
    f.car.onSend = (text) => steps.push(text);
    await go(f, 'all');
    fs.fsyncSync = sync;
    ok(yes && first.indexOf('file') >= 0, 'the list before the clear is synced to the disk before it counts as saved', first);
    ok(steps.indexOf('file') >= 0 && steps.indexOf('file') < steps.indexOf(CLEAR_ALL), 'and so is the line that a clear has begun, before its first request', steps);
    const line = async (w, why) => { const h = new History(w.dir, w.log).items[0]; return [h.k, h.open === true, why]; };
    const cutw = await world({ units: hardUnits() });
    cutw.car.onSend = (text, k) => { if (k === 3) cutw.left = new History(cutw.dir, cutw.log).items.slice(0, 2); };
    await go(cutw, 'all');
    ok(cutw.left[0].k === 'clear' && cutw.left[0].open === true && cutw.left[0].t === 'all' && cutw.left[1].k === 'before', 'the power gone in the middle: the disk says that a clear had begun, and the list before it', cutw.left);
    const nb = await world();
    nb.history.begin = () => false;
    const nx = await go(nb, 'all');
    ok(nx.r.stop === 'not_saved' && !nx.sent.length, 'that line cannot be written: not cleared', nx);
    const moved = await world(), held2 = await token(moved, 'all');
    let asks = 0;
    const ask2 = moved.state.refresh.bind(moved.state);
    moved.state.refresh = (ms) => { if (++asks === 2) moved.car.speed = 5; return ask2(ms); };
    const no = await T.until(moved.clear.run(held2, 'all'));
    ok(no.stop === 'moving' && !no.sent && same(await line(moved, ''), ['before', false, '']), 'nothing was sent after all: no line of a clear is left', [no, moved.history.items[0]]);
    // the file is synced, the folder is not: a new name that a power cut may take back is not "saved"
    for (const q of [['EIO', false], ['ENOSPC', false], ['EINVAL', true], ['ENOTSUP', true]]) {
        const w = await world({ save: false }), was = fs.fsyncSync;
        fs.fsyncSync = function (fd) { if (fs.fstatSync(fd).isDirectory()) { const e = new Error(q[0]); e.code = q[0]; throw e; } return was.apply(fs, arguments); };
        const got = w.history.saveBefore(w.read), x = await go(w, 'all');
        fs.fsyncSync = was;
        ok(got === q[1] && (x.r.stop === (q[1] ? null : 'not_saved')) && x.sent.length === (q[1] ? 1 : 0), 'the folder cannot be synced (' + q[0] + '): ' + (q[1] ? 'a file system without that, it counts as saved' : 'the disk fails: not cleared'), [got, x]);
    }
    // the disk full: the list before the clear cannot be written
    const d = await world({ save: false });
    fs.chmodSync(d.dir, 0o500);
    const saved = d.history.saveBefore(d.read), z = await go(d, 'all');
    fs.chmodSync(d.dir, 0o700);
    ok(process.getuid() === 0 || (!saved && z.r.stop === 'not_saved' && !z.sent.length), 'the list before the clear could not be written: not cleared', { saved, z });
    // a clock set by GPS in between changes nothing of the ages
    const c = await world();
    T.setWall(-86400000);
    const y = await go(c, 'all');
    T.setWall(0);
    ok(!y.r.stop, 'the head unit\'s time jumping a day back does not matter to the ages');
    part('2. the table of refusals: each condition alone (' + TABLE.length + ' rows)', at);
}

/* ---------------- 3. each condition changing after every request ---------------- */
/** Ways for a condition to change while the clear runs. */
const CHANGES = [
    ['page', (w) => { w.front = false; }], ['no_read', (w) => { w.visit++; }], ['stopped', (w) => { w.clear.stop(); }],
    ['speed', (w) => { w.car.speed = null; }], ['moving', (w) => { w.car.speed = 3; }],
    ['state', (w) => { w.car.state = null; }], ['off', (w) => { w.car.state = 5; }], ['starting', (w) => { w.car.state = 8; }], ['ready', (w) => { w.car.state = 10; }], ['leaving', (w) => { w.car.state = 12; }],
    ['rpm', (w) => { w.car.rpm = null; }], ['running', (w) => { w.car.rpm = 850; }],
];
/** Every unit on its own way, so that the whole of clear.js is walked: 11 requests that write. */
const hardUnits = () => [
    { a: DME, dtcs: { 140110: 0x08 }, clearAll: 0x22, clear: 0x22 },                       // the session route
    { a: DSC, dtcs: { '480A12': 0x09 }, clearAll: 'silent', clear: 'busy1' },              // busy once
    { a: BDC, dtcs: { '80402F': 0x08 }, clearAll: 0x22, clear: 0x7F },                     // the session route
];
const HARD = [CLEAR_ALL, '12 14 FF FF FF', '12 10 03', '12 14 FF FF FF', '12 10 01', '29 14 FF FF FF', '29 14 FF FF FF', '40 14 FF FF FF', '40 10 03', '40 14 FF FF FF', '40 10 01'];

async function changing() {
    const at = mark();
    const whole = await go(await world({ units: hardUnits() }), 'all');
    eq(whole.sent, HARD, 'nothing changes: these ' + HARD.length + ' requests and no others');
    ok(!whole.r.stop && same(whole.r.done, [DME, DSC, BDC]), 'and all three units confirmed', whole.r);
    let runs = 0;
    for (const change of CHANGES) {
        for (let n = 1; n < HARD.length; n++) {
            const w = await world({ units: hardUnits() });
            w.car.onSend = (text, k) => { if (k === n) change[1](w); };
            const x = await go(w, 'all');
            runs++;
            // what may still leave after request n: 10 01 to the unit that is in the extended session, nothing else
            const open = HARD.slice(0, n).filter((s) => / 10 03$/.test(s)).map((s) => s.slice(0, 2)).filter((u) => HARD.slice(0, n).indexOf(u + ' 10 01') < 0);
            const want = HARD.slice(0, n).concat(open.map((u) => u + ' 10 01'));
            const last = n >= HARD.length - 1;                  // the last clear has gone: only 10 01 is left anyway
            ok(same(x.sent, last ? HARD : want) && (last ? true : x.r.stop === change[0]), change[0] + ' after request ' + n + ' (' + HARD[n - 1] + '): stopped' + (open.length ? ', only 10 01 to ' + open.join() : ', nothing more'), { stop: x.r.stop, sent: x.sent.slice(n - 1), want: want.slice(n - 1) });
        }
    }
    // the car stops answering about its speed: what was read counts for 3 s more, no longer
    for (let n = 1; n < HARD.length - 1; n++) {
        const w = await world({ units: hardUnits().map((u) => Object.assign(u, { delay: 900 })) });
        let from = 0;
        w.car.onSend = (text, k) => { if (k === n) { w.car.quiet(); from = Date.now(); } };
        const x = await go(w, 'all'), later = w.car.log.filter((l) => from && l[0] - from > 3000 && !/ 10 01$/.test(l[1])).map((l) => l[1]);
        runs++;
        ok(!later.length && x.sent.filter((s) => / 10 03$/.test(s)).every((s) => x.sent.indexOf(s.replace('03', '01')) >= 0) && (x.r.stop === 'speed' || same(x.sent, HARD)), 'no speed any more after request ' + n + ': nothing later than 3 s but 10 01', { stop: x.r.stop, later });
    }
    // the read gets old in the middle: 5 minutes from the read, not from the confirmation
    const w = await world({ units: hardUnits() });
    await T.tick(5 * 60000 - 9000);
    const x = await go(w, 'all');
    ok(x.r.stop === 'read_old' && same(x.sent, HARD.slice(0, x.sent.length)) && x.sent.length >= 1 && x.sent.length < HARD.length, 'the read passes its 5 minutes while the clear runs: stopped', x);
    // locked and left for a minute while it waits for a unit
    const s = await world({ units: [{ a: DME, dtcs: { 140110: 8 }, clearAll: 0x33, clear: 'ok' }] });
    s.car.power = 'SLEEPDELAY_MODE_USER_OFF';
    await T.tick(54000);
    const y = await go(s, 'all');
    ok(y.r.stop === 'asleep' && same(y.sent, [CLEAR_ALL]), 'the head unit off for a minute in the middle: stopped', y);
    // the same while a unit is in the extended session: nothing more is cleared or read, but that unit is told to come back
    const si = await world({ units: [{ a: DME, dtcs: { 140110: 8 }, clear: 0x22, inSession: 'silent' }, { a: DSC, dtcs: {} }] });
    si.car.power = 'SLEEPDELAY_MODE_USER_OFF';
    await T.tick(54000);
    const sx = await go(si, DME);
    ok(si.uds.asleep() && same(sx.sent, ['12 14 FF FF FF', '12 10 03', '12 14 FF FF FF', '12 10 01']) && !si.car.inSession.size && !sx.r.stuck.length, 'the car goes to sleep while a unit is in the extended session: 10 01 goes all the same', sx);
    si.car.sent.length = 0;
    const port = si.uds.port(() => true), no = [];
    for (const q of [[DME, 0x10, [3]], [DME, 0x14, [255, 255, 255]], [DME, 0x22, [0xF1, 0x50]], [DME, 0x10, [1, 0]], [DME, 0x11, [1]]]) no.push(await T.until(port.one(q[0], q[1], q[2], { timeoutMs: 100 })).then(() => 'went', () => 'no'));
    ok(no.every((q) => q === 'no') && !si.car.log.filter((l) => l[0] > Date.now() - 1000).length, 'and nothing else does, whoever asks', no);
    // the app stands still between the gate and the transport: a line of the log that takes its time, and one that takes long
    for (const stall of [1000, 3500, 30000]) for (const line of [1, 5]) {
        const w2 = await world({ units: hardUnits() }), info = w2.log.info;
        let lines = 0, off = 0;
        w2.log.info = function (s) { info.apply(null, arguments); if (/^UDS -> .. ?: ?(14|10 03)/.test(s) && ++lines === line) { off = Date.now(); w2.car._speed = 20; w2.car._rpm = 800; w2.car._copies = { VehicleCondition: 10, vehicleConditionNoCrc: 10 }; T.stall(stall); } };
        const at = [];
        w2.car.onSend = (s) => { if (off && !/ 10 01$/.test(s)) at.push(s); };
        const r2 = await go(w2, 'all');
        ok(off && !at.length && ['speed', 'moving'].indexOf(r2.r.stop) >= 0, 'the car drives off while the log stands still for ' + stall / 1000 + ' s in front of request ' + line + ': it does not leave', [at, r2.r.stop]);
    }
    // ... and between the gate's first look and the last one
    const gap = await world(), look = gap.clear._why.bind(gap.clear);
    let looks = 0;
    gap.clear._why = (target, run) => { const why = look(target, run); if (run && ++looks === 2) T.stall(3500); return why; };
    const gx = await go(gap, 'all');
    ok(looks === 3 && gx.r.stop === 'speed' && !gx.sent.length && !gx.r.sent, 'right before the bytes go the ages are looked at once more', [looks, gx]);
    // what was done stays done and is said
    const d = await world({ units: hardUnits() });
    d.car.onSend = (text, k) => { if (k === 6) d.car.speed = 2; };
    const z = await go(d, 'all');
    ok(z.r.stop === 'moving' && same(z.r.done, [DME]) && z.r.units[DME].how === 'ok' && z.r.units[BDC].how !== 'ok', 'stopped in the middle: the units that confirmed are told from those that did not', z.r);
    part('3. each condition changing after each request (' + runs + ' runs)', at);
}

/* ---------------- 4. the confirmation and its token ---------------- */
async function tokens() {
    const at = mark();
    let w = await world();
    const refused = async (t, target, what) => { const n = w.car.sent.length, r = await T.until(w.clear.run(t, target)); ok(r.stop === 'token' && w.car.sent.length === n, what, r); };
    for (const t of [undefined, null, {}, 'token', 1, Object.freeze({})]) await refused(t, 'all', 'no token (' + (t && typeof t === 'object' ? 'an object of somebody\'s own' : String(t)) + '): refused');
    await refused(await token(w, DME), 'all', 'a token for one unit does not clear every unit');
    await refused(await token(w, 'all'), DME, 'a token for every unit does not clear one');
    await refused(await token(w, DSC), DME, 'a token for one unit does not clear another');
    let t = await token(w, 'all');
    await T.tick(10100);
    await refused(t, 'all', 'a token older than 10 s');
    t = await token(w, 'all');
    ok(!(await T.until(w.clear.run(t, 'all'))).stop, 'a good token clears');
    const again = await T.until(w.clear.run(t, 'all'));
    eq(again.stop, 'token', 'the same token a second time');
    // the read is used up by the clear
    eq(w.clear.why('all'), 'no_read', 'after a clear nothing can be cleared before a new read');
    // two at once
    w = await world({ units: hardUnits() });
    const a = await token(w, 'all'), b = await token(w, DME);
    const p = w.clear.run(a, 'all'), q = await T.until(w.clear.run(b, DME));
    const first = await T.until(p);
    ok(q.stop === 'token' && !first.stop && same(w.car.sent, HARD), 'a second clear while one runs is refused, the first goes on', { q, sent: w.car.sent });
    // a token spent on a refusal is spent
    w = await world();
    t = await token(w, 'all');
    w.car.speed = 5;
    await T.until(w.state.refresh());
    const r1 = await T.until(w.clear.run(t, 'all'));
    w.car.speed = 0;
    await T.until(w.state.refresh());
    const r2 = await T.until(w.clear.run(t, 'all'));
    ok(r1.stop === 'moving' && r2.stop === 'token' && !w.car.sent.length, 'a token that met a refusal does not work later', [r1.stop, r2.stop]);
    // the transport busy for so long that the token gets old before the first request is taken
    w = await world();
    w.car.busyFor = 99;
    const busy = await go(w, 'all');
    ok(busy.r.stop === 'token' || busy.r.stop === 'link', 'the transport busy all the time: given up within the token\'s 10 s', busy.r);
    ok(!busy.sent.length && w.car.log.filter((x) => x[1] === CLEAR_ALL).length <= 5, 'at most 5 attempts', w.car.log.length);

    // the hold
    w = await world();
    let c = w.clear.confirmation('all');
    c.down(); await held(c, 1900);
    ok(c.take() === null && c.level() > 0.9 && c.level() < 1, 'held for 1.9 s: nothing');
    c.up(); await held(c, 500); c.down(); await held(c, 1900);
    ok(c.take() === null, 'let go and pressed again: the two seconds start anew');
    c.up();
    ok(c.take() === null && c.level() === 0, 'let go: nothing, the bar is empty');
    c.down(); c.up(); c.down(); c.up();
    ok(c.take() === null, 'two short taps with a finger are no confirmation');
    c.down(); await held(c, 2000);
    ok(c.take() === null && c.level() === 1, 'held for 2 s and not let go: nothing yet, the button is full');
    c.up();
    ok(c.take() !== null && c.take() === null, 'then let go: one token, once');
    // a short tap whose "up" is lost looks like a finger that stays: it fills the button and no more
    c = w.clear.confirmation('all');
    c.down(); await held(c, 11000);
    ok(c.level() === 1 && c.active() && c.take() === null, 'full for 9 s: still nothing');
    await held(c, 2000);
    ok(c.level() === 0 && !c.active(), 'nobody lets go of it for 10 s: empty again');
    c.up();
    ok(c.take() === null, 'and an "up" that comes then is nothing');
    c.down(); await held(c, 2000); c.cancel(); c.up();
    ok(c.take() === null, 'full, then something came over the page: nothing');
    c.down(); await held(c, 2100); await T.tick(400); c.up();
    ok(c.take() === null, 'full, and the app stood still before the "up": nothing');
    c.down(); await held(c, 1950); await T.tick(60); c.up();
    ok(c.take() !== null, 'the last part of the two seconds may lie between a frame and the "up"');
    // the app stood still: what it did not see does not count
    c = w.clear.confirmation('all');
    c.down(); await held(c, 100); await T.tick(2100); c.up();
    ok(c.take() === null, 'a short tap whose "up" waits behind a stall of 2 s: nothing');
    c.down(); await held(c, 100); await T.tick(2100); c.step();
    ok(c.take() === null && c.level() === 0, 'the same with a frame drawn before the "up" is heard: the time starts anew');
    await held(c, 1900);
    ok(c.take() === null, 'and what was held before the stall does not count');
    c.up(); c.down();
    for (let i = 0; i < 8; i++) { await T.tick(250); c.step(); }
    ok(c.take() === null && c.level() > 0.5 && c.level() < 0.7, 'a frame every 250 ms counts as 150 each', c.level());
    c.up();
    c = w.clear.confirmation('all');
    c.press();
    ok(c.take() === null && c.armed(), 'the controller: one press only arms it');
    await held(c, 100); c.press();
    ok(c.take() === null, 'a bounce 0.1 s later is not the second press');
    await held(c, 400); c.press();
    ok(c.take() !== null, 'a second press confirms');
    c = w.clear.confirmation('all');
    c.press(); await T.tick(2000); c.press();
    ok(c.take() === null, 'a bounce that waited behind a stall of 2 s is not the second press either');
    c = w.clear.confirmation('all');
    c.press(); await held(c, 10100);
    ok(!c.armed(), 'after 10 s the first press is forgotten');
    c.press();
    ok(c.take() === null && c.armed(), 'and the next one is a first press again');
    c = w.clear.confirmation('all');
    c.press(); await held(c, 500); c.down(); await held(c, 100); c.up(); await held(c, 500); c.press();
    ok(c.take() === null, 'a finger in between: the controller starts anew');
    await T.tick(60000);
    ok(!w.car.sent.length && !w.clear.running(), 'a confirmation alone sends nothing, however long it is there');
    part('4. the confirmation and its token', at);
}

/* ---------------- 5. how units answer ---------------- */
async function answers() {
    const at = mark();
    const one = async (name, unit, target, want, how, more) => {
        const w = await world({ units: [Object.assign({ a: DME, dtcs: { 140110: 0x08 } }, unit)] });
        if (more) more(w);
        const x = await go(w, target);
        eq(x.sent, want, name + ': the bytes');
        const u = x.r.units[DME];
        ok(!x.r.stop && u.how === how[0] && u.nrc === how[1] && same(x.r.done, how[0] === 'ok' ? [DME] : []), name + ': ' + how[0] + (how[1] === null ? '' : ' ' + how[1].toString(16)), x.r);
        ok(!w.car.inSession.size, name + ': no unit left in the extended session');
        return x;
    };
    const C = '12 14 FF FF FF', E = '12 10 03', N = '12 10 01';
    // one unit
    await one('one unit takes it', {}, DME, [C], ['ok', null]);
    await one('one unit: "wait" twice, then yes', { clear: 'pending' }, DME, [C], ['ok', null]);
    await one('one unit: "wait" and then nothing', { clear: 'wait' }, DME, [C], ['silent', null]);
    await one('one unit keeps quiet', { clear: 'silent' }, DME, [C], ['silent', null]);
    for (const nrc of [0x22, 0x7E, 0x7F]) {
        await one('refused with ' + nrc.toString(16) + ', the extended session helps', { clear: nrc }, DME, [C, E, C, N], ['ok', null]);
        await one('refused with ' + nrc.toString(16) + ' in both sessions', { clear: nrc, inSession: nrc }, DME, [C, E, C, N], ['refused', nrc]);
        await one('refused with ' + nrc.toString(16) + ', not let into the session: sent back all the same', { clear: nrc, session: 0x12 }, DME, [C, E, N], ['refused', nrc]);
        await one('refused with ' + nrc.toString(16) + ', no answer to the session: sent back all the same', { clear: nrc, session: 'silent' }, DME, [C, E, N], ['refused', nrc]);
    }
    await one('in the session it keeps quiet', { clear: 0x22, inSession: 'silent' }, DME, [C, E, C, N], ['silent', null]);
    for (const nrc of [0x10, 0x11, 0x13, 0x31, 0x33, 0x72]) await one('refused with ' + nrc.toString(16) + ': no session for that', { clear: nrc }, DME, [C], ['refused', nrc]);
    await one('busy once (21), then yes', { clear: 'busy1' }, DME, [C, C], ['ok', null]);
    await one('busy (21) all the time: three times and enough', { clear: 'busy' }, DME, [C, C, C], ['refused', 0x21]);
    // back to the normal session: asked again until it says so
    const back = await one('10 01 is not heard the first time', { clear: 0x22, leave: 'late1' }, DME, [C, E, C, N, N], ['ok', null]);
    eq(back.r.stuck, [], 'and the second time it is: nothing to say');
    for (const leave of ['silent', 0x21, 0x22]) {
        const w = await world({ units: [{ a: DME, dtcs: { 140110: 0x08 }, clear: 0x22, leave }] }), x = await go(w, DME);
        ok(same(x.sent, [C, E, C, N, N, N]) && same(x.r.stuck, [DME]) && x.r.units[DME].how === 'ok' && w.log.lines.some((l) => /^warn .*normal session/.test(l)), '10 01 ' + (leave === 'silent' ? 'never answered' : 'refused with ' + leave.toString(16)) + ': three times, then it is said', x);
    }
    // another tester is refused its 10 03 (or 10 01) in the moment that ours is on its way: that "no" is not ours
    for (const nrc of [0x12, 0x22, 0x7E]) {
        const w = await world({ units: [{ a: DME, dtcs: { 140110: 0x08 }, clear: 0x22, delay: 60 }] });
        w.car.onSend = (s) => { if (s === E) w.car.frame(DME, [0x7F, 0x10, nrc], 5); };
        const x = await go(w, DME);
        ok(same(x.sent, [C, E, N]) && !w.car.inSession.size && !x.r.stuck.length, '7F 10 ' + nrc.toString(16) + ' of another tester\'s request: the unit is not left in the extended session', [x, Array.from(w.car.inSession)]);
    }
    const end = await world({ units: [{ a: DME, dtcs: { 140110: 0x08 }, clear: 0x22, inSession: 'silent' }] });
    end.car.onSend = (text, k) => { if (k === 3) { setTimeout(() => end.clear.leave(), 10); setTimeout(() => { end.at = end.car.sent.slice(); }, 110); } };
    await go(end, DME);
    eq(end.at, [C, E, C, N], 'the app is told to end while a unit is in the extended session: 10 01 leaves within 0.1 s, not behind the wait for an answer');
    // a refusal of the transport that carries the unit's own address and its yes
    const turned = await world({ units: [{ a: DSC, dtcs: { '480A12': 8 }, clear: 'ok', delay: 900 }] });
    turned.car.onSend = () => turned.car.frames.forEach((fn) => fn({ udsResponse: Buffer.from([0, 0, 0x7F, 0, 0x21, 0, DSC, 0, 0, 0x54]), errorCode: 'NO_ERROR' }));
    const answered = T.until(turned.state.refresh()).then(() => go(turned, DSC, { on: (p) => { if (p.step === 'heard') turned.heard = Date.now(); } }));
    ok(!(await answered).r.stop && turned.heard - turned.car.log[turned.car.log.length - 1][0] >= 900, 'a frame that the transport turned away is no yes, also with the unit\'s own address and 54 in it', [turned.heard, turned.car.log]);
    // an answer that was on its way before the request left
    const early = await world({ units: [{ a: DME, dtcs: { 140110: 8 }, clear: 'ok' }] });
    const asked = early.state.refresh.bind(early.state);
    let turn = 0;
    early.state.refresh = (ms) => { turn++; early.car.frame(DME, [0x7F, 0x14, 0x22]); return asked(ms); };
    const e1 = await go(early, DME);
    ok(turn >= 2 && !e1.r.stop && same(e1.r.done, [DME]) && e1.r.units[DME].how === 'ok' && e1.r.sent === 1, 'a late refusal of somebody else\'s 14, heard while the gate still looks, is no answer to ours: no session is asked for', e1);
    // a "wait" of somebody else's 14 while the transport is still busy does not start the 10 s of ours
    const ew = await world({ units: [{ a: DME, dtcs: { 140110: 8 }, clear: 0x33, delay: 3000 }] });
    ew.car.busyFor = 4;
    const et = await token(ew, DME);
    ew.car.frame(DME, [0x7F, 0x14, 0x78], 100);
    const e2 = await T.until(ew.clear.run(et, DME));
    ok(same(e2.units[DME], { how: 'refused', nrc: 0x33 }), 'a "wait" heard before our request left is not ours: its own answer is waited for', e2);
    // the same for a question to every unit: what was heard before it left is no answer
    const ea = await world({ read: false }), ref = ea.state.refresh.bind(ea.state);
    ea.car.units.get(DME).read = 'silent';
    ea.state.refresh = (ms) => { ea.car.frame(DME, [0x59, 0x02, 0xFF]); ea.car.frame(HU, [0x7F, 0x19, 0x78]); return ref(ms); };
    const er = await T.until(ea.link.read({ scope: 'stored' }));
    eq(er.read.units.map((u) => [u.a, u.how]), [[1, 'silent'], [DME, 'silent'], [DSC, 'ok'], [48, 'silent'], [BDC, 'ok'], [HU, 'ok']], 'an answer to another tester from before our question to all: that unit has not answered us');
    const eb = await world({ units: [{ a: DME, dtcs: { 140110: 8 }, clearAll: 'silent', clear: 'silent' }] }), refb = eb.state.refresh.bind(eb.state);
    eb.state.refresh = (ms) => { if (!eb.car.sent.length) eb.car.frame(DME, [0x54]); return refb(ms); };
    ok(!(await go(eb, 'all')).r.done.length, 'and a 54 from before the clear is no yes');
    // every unit
    await one('every unit: confirmed at once, nobody is asked alone', {}, 'all', [CLEAR_ALL], ['ok', null]);
    await one('every unit: quiet, then alone', { clearAll: 'silent' }, 'all', [CLEAR_ALL, C], ['ok', null]);
    await one('every unit: refused, then alone', { clearAll: 0x22 }, 'all', [CLEAR_ALL, C], ['ok', null]);
    await one('every unit: "wait", then yes', { clearAll: 'pending' }, 'all', [CLEAR_ALL], ['ok', null]);
    await one('every unit: quiet, quiet', { clearAll: 'silent', clear: 'silent' }, 'all', [CLEAR_ALL, C], ['silent', null]);
    // the confirmation came after its wait was over, while the unit was already asked alone
    const late = await one('every unit: the yes comes late', { clearAll: 'late', clear: 'silent' }, 'all', [CLEAR_ALL, C], ['ok', null]);
    ok(late.r.done[0] === DME, 'a late yes is a yes');

    // another app's frames in between: its own reads of the same units, answers to nothing we asked
    const noisy = await world({ units: hardUnits() });
    const noise = setInterval(() => {
        [[DME, [0x62, 0xF4, 0x0C, 0x0B, 0xB8]], [DSC, [0x7F, 0x22, 0x31]], [BDC, [0x59, 0x02, 0xFF]], [DME, [0x7F, 0x19, 0x22]], [DSC, [0x50, 0x01]], [HU, [0x71, 0x01, 0x02, 0x03]], [BDC, [0x7F, 0x10, 0x12]]].forEach((f) => noisy.car.frame(f[0], f[1]));
        noisy.car.frames.forEach((fn) => { fn({ udsResponse: Buffer.from([0, 0, 0x7F, 0, 0x21, 0, DME, 0, 0, 0x54]), errorCode: 'NO_ERROR' }); fn({ errorCode: 'SOME_ERROR', udsResponse: Buffer.from([0, 0, 0, 0, 0, 0, DSC, 0, 0, 0x54]) }); fn({ udsResponse: Buffer.from([1, 2]) }); fn(null); });
    }, 170);
    const x = await go(noisy, DSC);
    clearInterval(noise);
    ok(!x.r.stop && same(x.r.done, [DSC]) && same(x.sent, ['29 14 FF FF FF', '29 14 FF FF FF']), 'the frames of other apps are no confirmation and no refusal of ours', x);

    // a yes of a unit that was not asked is nothing
    const other = await world();
    other.car.onSend = () => other.car.frame(DSC, [0x54], 10);
    const y = await go(other, DME);
    ok(same(y.r.done, [DME]), 'cleared one unit: another unit\'s 54 does not count', y.r);

    // the transport busy, then free; and refusing altogether
    const b = await world();
    b.car.busyFor = 2;
    const z = await go(b, 'all');
    ok(!z.r.stop && same(z.sent, [CLEAR_ALL]) && b.car.log.filter((l) => l[1] === CLEAR_ALL).length === 3, 'the transport busy twice: the same request again, the gate asked each time', z);
    const bg = await world();
    bg.car.busyFor = 4;
    setTimeout(() => { bg.car.speed = 4; }, 2000 + 1500);
    const g = await go(bg, 'all');
    ok(g.r.stop === 'moving' && !g.sent.length, 'the car moves off while the transport is busy: the retry is not sent', g);
    const rf = await world();
    rf.car.refuse = 'APP_REQUEST_REJECTED';
    const h = await go(rf, 'all');
    ok(h.r.stop === 'link' && !h.sent.length && h.r.units[DME].how === 'not_tried', 'the transport refuses: stopped, nothing said to be done', h);
    // no word at all: it may have gone out
    const mu = await world();
    mu.car.units.forEach((u) => { u.delay = 9000; });
    mu.car.mute = (text) => / 14 /.test(text);
    const mr = await go(mu, 'all');
    ok(mr.r.stop === 'unsure' && same(mr.sent, [CLEAR_ALL]) && same(mr.r.done, [DME, DSC, BDC, HU]), 'the transport gives no word, the units took it: their late yes is heard, nothing more is sent', mr);
    const mv = await world({ units: fourUnits().map((u) => Object.assign(u, { clearAll: 'silent' })) });
    mv.car.mute = (text) => / 14 /.test(text);
    const mq = await go(mv, 'all');
    ok(mq.r.stop === 'unsure' && [DME, DSC, BDC].every((a) => mq.r.units[a].how === 'silent'), 'no word and no yes: asked and silent, not "never asked"', mq.r);
    const mw = await world({ units: fourUnits() });
    mw.car.mute = (text) => text === '12 14 FF FF FF';
    mw.car.units.forEach((u) => { u.clearAll = 'silent'; u.clear = 'silent'; });
    const mz = await go(mw, 'all');
    ok(mz.r.stop === 'unsure' && mz.r.units[DME].how === 'silent' && same(mz.sent, [CLEAR_ALL, '12 14 FF FF FF']), 'no word about one unit: nobody after it is asked', mz);
    const st = await world({ units: fourUnits().map((u) => Object.assign(u, { clearAll: 'silent' })) });
    st.car.onSend = (text) => { if (text === CLEAR_ALL) st.clear.stop(); };
    const q = await go(st, 'all');
    ok(q.r.stop === 'stopped' && same(q.sent, [CLEAR_ALL]) && q.r.units[DME].how === 'silent', 'stopped after the request to all: who did not confirm was asked and did not answer', q);
    const nl = await world({ noLink: true, read: false });
    ok((await T.until(nl.link.read({}))).why === 'link', 'a head unit without the transport: no read, no throw');

    // progress is told
    const told = [];
    await go(await world({ units: hardUnits() }), 'all', { on: (p) => told.push(p.step + (p.a === null ? '' : ':' + p.a)) });
    ok(told[0] === 'all' && told.indexOf('unit:18') > 0 && told.indexOf('unit:64') > told.indexOf('unit:18') && told.indexOf('heard:18') > 0, 'the page hears each step', told);
    part('5. how units answer a clear', at);
}

/* ---------------- 6. what came of it ---------------- */
async function results() {
    const at = mark();
    const w = await world({ units: [
        { a: DME, dtcs: { 140110: 0x08, 118001: 0x08 }, back: { 118001: 0x0F } },          // one comes back at once
        { a: DSC, dtcs: { '480A12': 0x09 }, clearAll: 0x33, clear: 0x33 },                 // refuses
        { a: BDC, dtcs: { '80402F': 0x08 } },
        { a: FZD, dtcs: { '801A55': 0x08 }, clearAll: 'silent', clear: 'silent' },         // does not answer
        { a: HU, dtcs: {} },
    ] });
    const x = await go(w, 'all');
    eq(x.sent, [CLEAR_ALL, '29 14 FF FF FF', '56 14 FF FF FF'], 'a mixed car: every unit, then the two that did not confirm');
    const after = await T.until(w.link.read({ scope: 'stored', known: w.history.known() }));
    const o = outcome(w.read, x.r, after.read);
    ok(same(o.gone.map((e) => e.code), ['140110', '80402F']) && same(o.back.map((e) => [e.code, e.st]), [['118001', 0x0F]]), 'gone: confirmed and not in the new read; back: confirmed and there again', o);
    ok(same(o.kept, [{ a: DSC, why: 'refused', nrc: 0x33, n: 1 }, { a: FZD, why: 'silent', nrc: null, n: 1 }]) && !o.unsure.length, 'not cleared: which unit and why', o);
    eq(o.unread, [], 'everybody who confirmed had been read');
    // no new read, or a unit that confirmed and then kept quiet: never "gone"
    const none = outcome(w.read, x.r, null);
    ok(!none.gone.length && !none.back.length && !none.checked && same(none.unsure.map((k) => [k.a, k.why]), [[DME, 'unseen'], [BDC, 'unseen'], [FZD, 'silent']]) && same(none.kept.map((k) => k.a), [DSC]), 'no read afterwards: nothing is called cleared, and only the one that refused is said to be left', none);
    w.car.units.get(DME).read = 'silent';
    w.car.units.get(BDC).read = 'refused';
    const half = await T.until(w.link.read({ scope: 'stored', known: { 18: null, 64: null } }));
    const h = outcome(w.read, x.r, half.read);
    ok(!h.gone.length && same(h.kept.map((k) => k.why), ['refused', 'silent']) && same(h.unsure.map((k) => k.why), ['unseen', 'unseen']), 'a unit that confirmed but did not answer the new read is neither cleared nor left: nobody knows', h);
    // quiet to the clear, and yet empty afterwards
    w.car.units.get(FZD).dtcs = {};
    const odd = outcome(w.read, x.r, (await T.until(w.link.read({ scope: 'stored', known: {} }))).read);
    ok(odd.unsure.some((k) => k.a === FZD && k.why === 'gone_anyway') && !odd.gone.some((e) => e.a === FZD), 'did not confirm, but the entries are gone: said so, not called cleared', odd);
    // stopped before it came to a unit
    const s = outcome(w.read, { done: [DME], units: { 18: { how: 'ok', nrc: null }, 41: { how: 'not_tried', nrc: null } } }, after.read);
    ok(s.kept.length === 1 && s.kept[0].why === 'not_tried', 'a unit it did not come to is "not tried"', s);
    // units that the read before the clear has not heard: silent, late, "wait" and nothing, cut off, refused
    for (const how of ['silent', 'late', 'wait', 'refused', 'cut']) {
        const cut = (r, reply) => { if (r[0] === 0x19) { reply([0x59, 0x02, 0xFF, 0x14, 0x01, 0x10, 0x08, 0x11, 0x80]); return true; } return false; };
        const u = await world({ units: fourUnits().map((q) => (q.a === DME ? Object.assign(q, how === 'cut' ? { on: cut } : { read: how }) : q)) });
        const mine = u.read.units.find((q) => q.a === DME);
        ok(mine && mine.how === (how === 'refused' || how === 'cut' ? 'refused' : 'silent') && !u.read.list.some((q) => q.a === DME), 'the engine unit, ' + how + ' at the first read of a car: on the list, and not as read', u.read.units);
        const y = await go(u, 'all');
        eq(outcome(u.read, y.r, (await T.until(u.link.read({ scope: 'stored', known: {} }))).read).unread, [DME], 'and that it confirmed the clear is told apart (' + how + ')');
    }
    // our own read is refused (busy with another tester) while the answer to that one's narrower question is heard
    for (const order of [[30, 60], [60, 30]]) {
        const u = await world({ units: fourUnits().map((q) => (q.a === DME ? Object.assign(q, { on: (r, reply) => { if (r[0] !== 0x19 || r[1] !== 2) return false; reply([0x59, 2, 0xFF], order[0]); reply([0x7F, 0x19, 0x21], order[1]); return true; } }) : q)) });
        const mine = u.read.units.find((q) => q.a === DME);
        ok(mine.how === 'refused' && !u.read.list.some((q) => q.a === DME), 'a refusal beside a list, ' + (order[0] < order[1] ? 'after' : 'before') + ' it: that unit is not read', u.read.units);
    }
    // a unit that answers after the read has given up is known from then on
    const lt = await world({ read: false, units: fourUnits().concat({ a: FZD, dtcs: { '801A55': 8 }, read: 'late' }) });
    const l1 = await T.until(lt.link.read({}));
    await T.tick(9000);
    const l2 = await T.until(lt.link.read({}));
    ok(l1.ok && l2.ok && l2.read.units.some((q) => q.a === FZD && q.how === 'silent'), 'a unit heard too late, not one of the four that every car has: the next read says that it is missing', l2.read.units);
    const known = await world({ read: false, units: fourUnits().concat({ a: FZD, dtcs: {}, read: 'wait' }) });
    ok((await T.until(known.link.read({}))).read.units.some((q) => q.a === FZD && q.how === 'silent'), 'a unit never heard before that says "wait" and then nothing is silent, not missing');
    part('6. what is called cleared', at);
}

/* ---------------- 7. who can reach the clear ---------------- */
function graph() {
    const at = mark();
    const src = {};
    fs.readdirSync(APP).filter((f) => /\.js$/.test(f)).forEach((f) => { src[f] = fs.readFileSync(path.join(APP, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, ''); });
    const uses = (f) => { const out = [], re = /require\(\s*'([^']+)'\s*\)/g; let m; while ((m = re.exec(src[f]))) out.push(m[1]); return out; };
    const who = (name) => Object.keys(src).filter((f) => uses(f).indexOf('./' + name) >= 0).sort();
    Object.keys(src).forEach((f) => ok(!/require\(\s*[^'\s]/.test(src[f]), f + ' loads modules by name only'));
    ok(same(who('clear'), src['main.js'] ? ['main.js'] : []), 'only main.js loads clear.js', who('clear'));
    ok(same(Object.keys(src).filter((f) => /\.port\(/.test(src[f])).sort(), ['clear.js', 'link.js']), 'only link.js and clear.js take a port of the transport', Object.keys(src).filter((f) => /\.port\(/.test(src[f])));
    ok(who('uds').every((f) => ['clear.js', 'link.js', 'main.js'].indexOf(f) >= 0), 'only they and main.js load the transport', who('uds'));
    ok(!Object.keys(src).some((f) => /sendTasuRequest/.test(src[f]) && f !== 'uds.js'), 'only uds.js names the transport\'s method');
    ok(!Object.keys(src).some((f) => /readonly-diag|kit\/diag|kit\/parked|child_process|require\('(net|http|https|dgram|tls|http2)'\)/.test(src[f])), 'no other way out: no kit transport, no network, no other program');
    ok(!/setInterval|setTimeout\(\(\) => \{? ?this\.run/.test(src['clear.js']), 'the clear has no timer that starts it');
    const app = JSON.parse(fs.readFileSync(path.join(APP, 'app.json'), 'utf8'));
    ok(!app.autostart && !app.internet, 'app.json: the app is not started by itself and has no internet');
    const methods = Object.keys(app.signals).filter((i) => app.signals[i]._methods), written = Object.keys(app.signals).filter((i) => Object.keys(app.signals[i]).some((k) => k[0] !== '_' && /w/.test(app.signals[i][k])));
    ok(same(methods, [TASU]) && !written.length, 'app.json: one interface with a method (the transport), no field that can be written', [methods, written]);
    part('7. who can reach the clear', at);
}

(async () => {
    const only = process.argv.slice(2).filter((a) => /^\d$/.test(a)).map(Number);
    const parts = [lists, alone, changing, tokens, answers, results, graph];
    for (let i = 0; i < parts.length; i++) if (!only.length || only.indexOf(i + 1) >= 0) { try { await parts[i](); } catch (e) { failed++; console.log('FAIL part ' + (i + 1) + ' broke off: ' + (e && e.stack || e)); } }
    console.log(passed + ' ok, ' + failed + ' failed');
    process.exit(failed ? 1 : 0);
})();
