'use strict';
/**
 * cardata_check.js - checks the BMW CarData container (server/CARDATA.md; server/cardata/main.js, bmw.js, keys.js, plan.js): the real
 * container in this process against a fake BMW (tools/lib/fake_bmw.js: the address that gives the tokens and the API, on 127.0.0.1) and a
 * scripted stream session in the place of server/cardata/mqtt.js (that module has its own check, tools/cardata_mqtt_check.js). The receiver's
 * half is tools/cardata_web_check.js. Offline: a network fuse fails the run on any other host, on any DNS lookup and on any raw socket.
 * No real Client ID, token, VIN or reading: every value is made up, and the made-up secrets carry the word «canary».
 *
 *   node tools/cardata_check.js [--verbose] [--only=1,2,7] [--fsync]
 *
 * One line per check ("ok", "FAIL", "info"), exit 1 on any failure, an uncaught exception, an unhandled rejection or the watchdog (600 s;
 * the run takes about 40 s on an idle machine).
 * The clock is virtual (ten days pass in section 6) and every file is really written: some thousands of writes. Their fsync is not waited
 * for in this process, because on a Mac each costs 15 ms and the run would take five minutes; --fsync keeps it (watchdog 1800 s). The order
 * of the writes, which is what the checks are about, is the same either way.
 *   1. The keys (keys.js): every key of BMW's with its shape, the units, the ranges, the times, the two long values, what is not ours;
 *      merge: the newest time wins.
 *   2. The plan (plan.js): room and due over 72 virtual hours in every mix: in any 24 hours never more than 44 polls, 3 or 35 event
 *      polls, 3 presses, 49 requests; the paces, the retries, BMW's rest, a clock set a day back and a day ahead.
 *   3. Off: no Client ID, a malformed one, a keys folder that cannot be used: the status says which, not one request, the stream is
 *      never asked for, the pulse every 5 minutes; a bad stream host and port.
 *   4. «Подключить BMW»: both requests word for word (PKCE), the code shown only once it is saved, every answer of the token address,
 *      BMW's link, a restart in the middle, too many codes, another Client ID.
 *   5. The start-up calls: the car, the container of keys found by its name or made once, the old one removed, no other one touched.
 *   6. The polls and the quota through the real loop: the exact request, the count on the disk before the request, restarts and kills
 *      and clock steps over ten virtual days, a disk that cannot be written, «Обновить».
 *   7. Every answer of the API: 401, 429, CU-429, 403, 404, 400, 500, a page, another shape, too big, held, cut, a redirect; and the
 *      client alone (bmw.js): what a result holds, what never leaves, which hosts it may ask.
 *   8. The refresh: saved before it is used, a kill between the answer and the write, close() during the answer, a disk that cannot be
 *      written, one request for two who ask, what is never a loss and what is.
 *   9. The stream's supervision: never two sessions, every end and its wait, the token's hour, the messages, «proved» and the pace,
 *      the confirming poll.
 *  10. «Отключить BMW»: the session ended, one DELETE, nothing left in any file; a kill in the middle; «Отменить».
 *  11. The files: status.json and state.json by a reader written here from the contract; in/ read-only for a whole run; what
 *      control.json can be; keep.json's mode, unreadable, broken.
 *  12. Secrets and logs: the canaries in no log line and in no file but where they belong; the log's fields; who reads the Client ID
 *      and who names BMW's hosts. It looks at everything the sections before it made, so its floors hold for a whole run only.
 *  13. What car it is (basic.json): asked once after the login, what is kept of the answer and what is not, 180 days, every refusal and odd
 *      answer, no room in the ledger, another car; the polls go on as if it were not there.
 * Forty deliberate breakages of the code, each made in a copy of the tree (the twenty that the specification names and twenty more),
 * were each seen to fail the section that is about them.
 * Node 20 or later (the server runs Node 24).
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const https = require('https');
const dns = require('dns');
const net = require('net');
const tls = require('tls');
const crypto = require('crypto');

/* ---------------- the network fuse: nothing but 127.0.0.1, also for a raw socket ---------------- */

const NET_BAD = [];
const LOCAL = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);
const fused = (name, h) => { NET_BAD.push(name + ' ' + h); return Object.assign(new Error('network fuse'), { code: 'EFUSE' }); };
function fuse(mod, name) {
    const orig = mod[name];
    mod[name] = function (a) {
        const h = String(typeof a === 'string' ? new URL(a).hostname : (a && (a.hostname || a.host)) || 'localhost').replace(/:\d+$/, '');
        if (!LOCAL.has(h)) throw fused(name, h);
        return orig.apply(this, arguments);
    };
}
fuse(http, 'request'); fuse(http, 'get'); fuse(https, 'request'); fuse(https, 'get');
const dnsLookup = dns.lookup;
dns.lookup = function (h) {
    if (LOCAL.has(String(h))) return dnsLookup.apply(this, arguments);
    NET_BAD.push('dns ' + h);
    const cb = arguments[arguments.length - 1];
    if (typeof cb === 'function') process.nextTick(() => cb(Object.assign(new Error('network fuse'), { code: 'EFUSE' })));
    return {};
};
/** Where a socket is asked to go: (options), (port, host), (path), or what net.connect() has made of them. */
function socketHost(args) {
    let a = args[0];
    if (Array.isArray(a)) a = a[0];
    if (a && typeof a === 'object') return a.path ? null : String(a.host || a.hostname || 'localhost');
    if (typeof a === 'string' && !/^\d+$/.test(a)) return null;            // a pipe
    return typeof args[1] === 'string' ? args[1] : 'localhost';
}
function fuseSocket(obj, name, label) {
    const orig = obj[name];
    obj[name] = function () {
        const h = socketHost(arguments);
        if (h !== null && !LOCAL.has(h)) throw fused(label, h);
        return orig.apply(this, arguments);
    };
}
fuseSocket(net, 'connect', 'net.connect'); fuseSocket(net, 'createConnection', 'net.createConnection');
fuseSocket(net.Socket.prototype, 'connect', 'socket.connect'); fuseSocket(tls, 'connect', 'tls.connect');

const ROOT = path.resolve(__dirname, '..');
const SRV = path.join(ROOT, 'server');
const C = require(path.join(SRV, 'cardata', 'main.js'));
const B = require(path.join(SRV, 'cardata', 'bmw.js'));
const K = require(path.join(SRV, 'cardata', 'keys.js'));
const P = require(path.join(SRV, 'cardata', 'plan.js'));
const Log = require(path.join(SRV, 'lib', 'log.js'));
const F = require(path.join(__dirname, 'lib', 'fake_bmw.js'));
const VERBOSE = process.argv.indexOf('--verbose') >= 0;
const FSYNC = process.argv.indexOf('--fsync') >= 0;
const ONLY = (() => { const a = process.argv.find((x) => x.indexOf('--only=') === 0); return a ? new Set(a.slice(7).split(',').map(Number)) : null; })();
const want = (n) => !ONLY || ONLY.has(n);
const IS_ROOT = typeof process.getuid === 'function' && process.getuid() === 0;       // a folder's mode stops root from nothing

let failed = 0, passed = 0;
function ok(cond, name, detail) {
    if (cond) { passed++; if (VERBOSE) console.log('ok   ' + name); }
    else { failed++; console.log('FAIL ' + name + (detail !== undefined ? ' -- ' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 700) : '')); }
    return !!cond;
}
const is = (got, exp, name) => ok(JSON.stringify(got) === JSON.stringify(exp), name, 'got ' + JSON.stringify(got) + ' want ' + JSON.stringify(exp));
const info = (s) => console.log('info ' + s);
process.on('uncaughtException', (e) => { console.log('FAIL uncaught exception: ' + ((e && e.stack) || e)); process.exit(1); });
process.on('unhandledRejection', (e) => { console.log('FAIL unhandled rejection: ' + ((e && e.stack) || e)); process.exit(1); });

const TMP = [];
function tmpDir() { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'cardata-check-')); TMP.push(d); return d; }
function rmAll() {
    TMP.forEach((d) => {
        try {
            (function open(p) { const st = fs.lstatSync(p); if (st.isDirectory()) { fs.chmodSync(p, 0o700); fs.readdirSync(p).forEach((x) => open(path.join(p, x))); } })(d);
        } catch (e) { /* as it is */ }
        try { fs.rmSync(d, { recursive: true, force: true }); } catch (e) { /* left */ }
    });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tick = () => new Promise((r) => setImmediate(r));
const readJ = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return null; } };
const mode = (f) => fs.statSync(f).mode & 0o777;
async function until(cond, ms) {
    const t0 = Date.now();
    while (Date.now() - t0 < (ms || 5000)) { if (await cond()) return true; await sleep(3); }
    return !!(await cond());
}
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const plain = (x) => typeof x === 'object' && x !== null && !Array.isArray(x);
const isInt = (v) => Number.isSafeInteger(v);

/* ---------------- made-up values ---------------- */

const CN = F.CANARY;
const CLIENT = CN.client, GCID = CN.gcid, VIN = CN.vin;
const T0 = Date.UTC(2026, 11, 24, 9, 30, 0);
const T2020 = 1577836800000;
const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const iso = (ms) => new Date(ms).toISOString();
const KEY = {
    lock: 'vehicle.cabin.door.lock.status', door_fd: 'vehicle.cabin.door.row1.driver.isOpen', door_fp: 'vehicle.cabin.door.row1.passenger.isOpen',
    door_rd: 'vehicle.cabin.door.row2.driver.isOpen', door_rp: 'vehicle.cabin.door.row2.passenger.isOpen',
    win_fd: 'vehicle.cabin.window.row1.driver.status', win_fp: 'vehicle.cabin.window.row1.passenger.status',
    win_rd: 'vehicle.cabin.window.row2.driver.status', win_rp: 'vehicle.cabin.window.row2.passenger.status',
    boot: 'vehicle.body.trunk.isOpen', boot2: 'vehicle.body.trunk.door.isOpen', hood: 'vehicle.body.hood.isOpen',
    moving: 'vehicle.isMoving', ignition: 'vehicle.drivetrain.engine.isIgnitionOn', engine: 'vehicle.drivetrain.engine.isActive',
    fuel_l: 'vehicle.drivetrain.fuelSystem.remainingFuel', fuel_pct: 'vehicle.drivetrain.fuelSystem.level', range_km: 'vehicle.drivetrain.lastRemainingRange',
    odo_km: 'vehicle.vehicle.travelledDistance',
    tyre_fl: 'vehicle.chassis.axle.row1.wheel.left.tire.pressure', tyre_fr: 'vehicle.chassis.axle.row1.wheel.right.tire.pressure',
    tyre_rl: 'vehicle.chassis.axle.row2.wheel.left.tire.pressure', tyre_rr: 'vehicle.chassis.axle.row2.wheel.right.tire.pressure',
    tyre_fl_t: 'vehicle.chassis.axle.row1.wheel.left.tire.pressureTarget', tyre_fr_t: 'vehicle.chassis.axle.row1.wheel.right.tire.pressureTarget',
    tyre_rl_t: 'vehicle.chassis.axle.row2.wheel.left.tire.pressureTarget', tyre_rr_t: 'vehicle.chassis.axle.row2.wheel.right.tire.pressureTarget',
    volt: 'vehicle.electricalSystem.battery.voltage', service_km: 'vehicle.status.serviceDistance.next', service_ym: 'vehicle.status.conditionBasedServices',
    dtc_n: 'vehicle.electronicControlUnit.diagnosticTroubleCodes.raw'
};
const SERVICES = JSON.stringify([{ date: '2027-09', description: 'DescriptionCanary oil' }, { date: '2027-04', description: 'DescriptionCanary brake fluid' }]);
/** The same as BMW's catalogue shows it, and what is kept of it. */
const CBS = JSON.stringify([
    { id: 1, title: 'TitleCanary engine oil', description: 'DescriptionCanary', status: 'OK', date: '2027-09', unitOfLengthRemaining: '8200 km' }, { id: 4711, title: 'TitleCanary unheard', status: 'pending', date: '2027-04' },
    { id: 2, title: 'Front brakes', status: 'OVERDUE', unitOfLengthRemaining: -300, text: 'TextCanary' }
]);
const CBS_KEPT = [{ id: 1, code: 'oil', ym: 202709, km: 8200, status: 'OK' }, { id: 4711, code: null, ym: 202704, km: null, status: 'PENDING' }, { id: 2, code: 'pads_front', ym: null, km: -300, status: 'OVERDUE' }];
const DTC = '<dtcData dtcCount="3" version="1"><dtc ecu="EcuCanary" code="0x1234"/></dtcData>';
/** A parked and locked car, as BMW would say it at time t. */
function parked(f, t) {
    f.put(KEY.lock, 'SECURED', null, t);
    ['door_fd', 'door_fp', 'door_rd', 'door_rp', 'win_fd', 'win_fp', 'win_rd', 'win_rp', 'boot', 'hood'].forEach((k) => f.put(KEY[k], 'CLOSED', null, t));
    f.put(KEY.boot2, 'false', null, t);
    f.put(KEY.fuel_l, '33', null, t); f.put(KEY.fuel_pct, '61', '%', t); f.put(KEY.range_km, '410', 'km', t); f.put(KEY.odo_km, '58210', 'km', t);
    ['tyre_fl', 'tyre_fr'].forEach((k) => f.put(KEY[k], '230', 'kPa', t));
    ['tyre_rl', 'tyre_rr'].forEach((k) => f.put(KEY[k], '250', 'kPa', t));
    ['tyre_fl_t', 'tyre_fr_t'].forEach((k) => f.put(KEY[k], '240', 'kPa', t));
    ['tyre_rl_t', 'tyre_rr_t'].forEach((k) => f.put(KEY[k], '260', 'kPa', t));
    f.put(KEY.volt, '12.61', 'V', t); f.put(KEY.service_km, '8200', null, t); f.put(KEY.service_ym, CBS, null, t); f.put(KEY.dtc_n, DTC, null, t);
}

/* ---------------- everything the run made: for section 12 ---------------- */

const LOGS = [];                                  // every log line of every container of the run
const SNAP = { data: [], keys: [] };              // { file, text } of every file under a data folder and a keys folder, as they stood
const SHAPE = { bad: [], status: {}, state: 0 };  // what the reader of section 11 said of every status.json and state.json that was read
const STREAMS = [];                               // every scripted stream of the run
const FAKES = [];                                 // every fake BMW of the run
const SEEN = { reqs: 0, late: [], early: [] };    // the fake BMW's requests; those whose count was not on the disk; a token used before it was saved

/* ---------------- a virtual clock: sleeps resolve as it is moved, and it is moved only when every loop sleeps ---------------- */

function vclock(t0) {
    // base: how many loops sleep when nothing happens; busy: something of the scene's is on its way in real time;
    // loose: a loop is expected to stay blocked (a held answer, a hold), so `base` sleepers are enough to move on
    const c = { t: t0, q: [], seq: 0, base: 0, budget: 15000, skew: 0, busy: 0, loose: false };
    c.now = () => c.t + c.skew;                   // the container's clock; c.real() is the time that really passes (BMW's)
    c.real = () => c.t;
    c.sleep = (ms) => {
        let ent = null;
        const p = new Promise((resolve) => { ent = { at: c.t + Math.max(0, ms), resolve, k: ++c.seq }; c.q.push(ent); });
        p.cancel = () => { const i = c.q.indexOf(ent); if (i >= 0) c.q.splice(i, 1); };
        return p;
    };
    /** Until `n` sleepers wait (every loop is back asleep), `cond` holds, or the budget of real time is over. */
    c.settle = async (n, cond) => {
        const r0 = Date.now();
        await tick();
        while ((c.q.length < n || c.busy > 0) && !(cond && cond()) && Date.now() - r0 < c.budget) await tick();
        return c.q.length >= n;
    };
    /** Moves the clock by ms, sleeper by sleeper; ends early when cond() holds (looked at after each step). */
    c.run = async (ms, cond) => {
        const end = c.t + ms;
        for (;;) {
            await c.settle(c.base, cond);
            if (cond && await cond()) return true;
            const next = c.q.reduce((m, e) => Math.min(m, e.at), Infinity);
            if (next > end) { c.t = end; break; }
            const n = c.loose ? c.base : Math.max(c.q.length, c.base);
            c.t = Math.max(c.t, next);
            c.q.filter((e) => e.at <= c.t).sort((a, b) => a.at - b.at || a.k - b.k).forEach((e) => { c.q.splice(c.q.indexOf(e), 1); e.resolve(); });
            await c.settle(n, cond);
        }
        return cond ? !!(await cond()) : true;
    };
    return c;
}

/* ---------------- a scripted stream: the interface of cardata/mqtt.js session(), played by hand ---------------- */

/**
 * S.session is what the container gets as over.stream. Each call takes the next entry of S.script (default { up: true }: CONNACK 0 and
 * SUBACK at once, then it lives until it is ended): { up, end: { why, phase, connack, upMs, ... } }. A second session while one is open is
 * refused and counted (S.double): that must never happen. `done` resolves a little after the end, as a socket's close does.
 */
function fakeStream(clk) {
    const S = { calls: [], open: 0, maxOpen: 0, double: 0, script: [], live: null, all: [], lagMs: 4 };
    const idle = () => setImmediate(() => { clk.busy--; });                 // the clock stands while a session has something to say
    S.session = (o) => {
        const rec = { at: clk.now(), clientId: o.clientId, username: o.username, password: o.password, topic: o.topic, ready: o.ready, connect: typeof o.connect, names: Object.keys(o).sort().join(), ended: null };
        S.calls.push(rec);
        let resolve = null;
        const done = new Promise((r) => { resolve = r; });
        const end0 = { why: 'closed', phase: 'connect', connack: null, suback: null, errno: null, upMs: 0, msgs: 0, bytes: 0, skipped: 0, dropped: 0, threw: 0 };
        if (S.open > 0) { S.double++; setImmediate(() => resolve(Object.assign(end0, { why: 'bad_arg' }))); return { done, end: () => {} }; }
        S.open++;
        S.maxOpen = Math.max(S.maxOpen, S.open);
        const sess = { rec, o, up: false, upAt: null, over: false, msgs: 0 };
        sess.finish = (end) => {
            if (sess.over) return;
            sess.over = true;
            clk.busy++;
            setTimeout(() => {
                S.open--;
                if (S.live === sess) S.live = null;
                resolve(Object.assign(end0, { phase: sess.up ? 'up' : 'connack', connack: sess.up ? 0 : null, suback: sess.up ? 0 : null, upMs: sess.up ? clk.now() - sess.upAt : 0, msgs: sess.msgs }, end));
                idle();
            }, S.lagMs);
        };
        sess.goUp = () => { if (sess.over || sess.up) return; sess.up = true; sess.upAt = clk.now(); o.onUp(); };
        sess.msg = (topic, body) => { sess.msgs++; o.onMessage(topic, Buffer.isBuffer(body) ? body : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body))); };
        const plan = S.script.length ? S.script.shift() : { up: true };
        S.live = sess;
        S.all.push(sess);
        clk.busy++;
        setImmediate(() => {
            if (!sess.over && plan.up) sess.goUp();
            if (!sess.over && plan.end) sess.finish(plan.end);
            idle();
        });
        return { done, end: (why) => { if (!rec.ended) rec.ended = why; sess.finish({ why }); } };
    };
    STREAMS.push(S);
    return S;
}

/* ---------------- a reader of the two files, written from the contract (not the receiver's code) ---------------- */

const LINK_RE = /^https:\/\/([a-z0-9-]+\.)*bmwgroup\.com(\/[A-Za-z0-9\/_.~%?=&+-]{0,300})?$/;
const WHY = {
    off: ['no_id', 'bad_id', 'keys_dir'], ready: [null, 'expired', 'denied', 'refused', 'net', 'often', 'changed'], wait: [null],
    on: [null, 'setup', 'no_car', 'many', 'denied', 'full', 'limit', 'net', 'quota'], lost: [null]
};
const N_MAX = 2147483647;
const keysOf = (o) => Object.keys(o).sort().join();
/** What is wrong with a status.json, by the contract's table; [] when nothing. */
function statusFaults(s, now) {
    const bad = [], msOrNull = (v, hi) => v === null || (isInt(v) && v >= T2020 && v <= now + hi);
    if (!plain(s)) return ['not an object'];
    if (keysOf(s) !== (s.kept === true && s.state === 'off' && s.why !== 'keys_dir' ? 'api,applied,at,code,kept,lost_n,state,stream,v,why' : 'api,applied,at,code,lost_n,state,stream,v,why')) bad.push('keys ' + keysOf(s));
    if (s.v !== 1) bad.push('v');
    if (!(isInt(s.at) && s.at >= T2020 && s.at <= now + 10 * MIN)) bad.push('at');
    if (!own(WHY, s.state)) return bad.concat(['state ' + s.state]);
    if (WHY[s.state].indexOf(s.why) < 0) bad.push('why ' + s.why + ' in ' + s.state);
    if (s.state === 'wait') {
        const c = s.code;
        if (!plain(c) || keysOf(c) !== 'exp,link,user' || typeof c.user !== 'string' || !/^[A-Za-z0-9-]{4,20}$/.test(c.user) || !isInt(c.exp) ||
            !(c.link === null || (typeof c.link === 'string' && c.link.length <= 400 && LINK_RE.test(c.link)))) bad.push('code');
    } else if (s.code !== null) bad.push('a code outside wait');
    if (!(isInt(s.lost_n) && s.lost_n >= 0 && s.lost_n <= 1000000)) bad.push('lost_n');
    const a = s.applied;
    if (!plain(a) || keysOf(a) !== 'connect_n,disconnect_n,refresh_n' || !['connect_n', 'disconnect_n', 'refresh_n'].every((n) => isInt(a[n]) && a[n] >= 0 && a[n] <= N_MAX)) bad.push('applied');
    const p = s.api;
    if (!plain(p) || keysOf(p) !== 'every_s,hand,next,ok,rest,try,used') bad.push('api keys');
    else {
        if (!msOrNull(p.ok, 10 * MIN) || !msOrNull(p.try, 10 * MIN)) bad.push('api.ok/try');
        if (!msOrNull(p.next, 2 * DAY) || !msOrNull(p.rest, 2 * DAY)) bad.push('api.next/rest');
        if (p.every_s !== 2160 && p.every_s !== 10800) bad.push('api.every_s');
        if (!(isInt(p.used) && p.used >= 0 && p.used <= 64) || !(isInt(p.hand) && p.hand >= 0 && p.hand <= 3)) bad.push('api.used/hand');
    }
    const m = s.stream;
    if (!plain(m) || keysOf(m) !== 'msg,next,odd,proved,since,state') bad.push('stream keys');
    else {
        if (['off', 'unset', 'wait', 'up', 'refused'].indexOf(m.state) < 0) bad.push('stream.state');
        if (typeof m.proved !== 'boolean') bad.push('stream.proved');
        if (!msOrNull(m.since, 10 * MIN) || !msOrNull(m.msg, 10 * MIN) || !msOrNull(m.odd, 10 * MIN) || !msOrNull(m.next, 2 * DAY)) bad.push('stream times');
    }
    return bad;
}
const RANGE = {
    fuel_l: [0, 200, 1], fuel_pct: [0, 100, 0], range_km: [0, 3000, 0], odo_km: [0, 2000000, 0], volt: [5, 20, 2], service_km: [-100000, 100000, 0],
    service_ym: [202001, 209912, 0], dtc_n: [0, 999, 0]
};
['fl', 'fr', 'rl', 'rr'].forEach((w) => { RANGE['tyre_' + w] = [0.5, 5, 2]; RANGE['tyre_' + w + '_t'] = [0.5, 5, 2]; });
const PARTS = ['door_fd', 'door_fp', 'door_rd', 'door_rp', 'win_fd', 'win_fp', 'win_rd', 'win_rp', 'boot', 'hood'];
const FLAGS = ['moving', 'ignition', 'engine'];
const FIELD_NAMES = ['lock'].concat(PARTS, FLAGS, ['fuel_l', 'fuel_pct', 'range_km', 'odo_km', 'tyre_fl', 'tyre_fr', 'tyre_rl', 'tyre_rr', 'tyre_fl_t', 'tyre_fr_t', 'tyre_rl_t', 'tyre_rr_t', 'volt', 'service_km', 'service_ym', 'dtc_n', 'cbs']);
/** The rows of the table of the car's state that BMW counts too: what `code` of a service may be. */
const CBS_ROWS = ['oil', 'pads_front', 'pads_rear', 'brake_fluid', 'inspection', 'vehicle_check'];
function valueFault(name, v) {
    if (name === 'cbs') {
        const num = (x, lo, hi) => x === null || (isInt(x) && x >= lo && x <= hi);
        return !Array.isArray(v) || v.length > 40 || v.some((x) => !plain(x) || keysOf(x) !== 'code,id,km,status,ym' || !num(x.id, 0, 9999) || !num(x.km, -100000, 200000) || !num(x.ym, 202001, 209912) || (x.code !== null && CBS_ROWS.indexOf(x.code) < 0) || [null, 'OK', 'PENDING', 'OVERDUE'].indexOf(x.status) < 0);
    }
    if (name === 'lock') return [null, 'locked', 'unlocked', 'partly'].indexOf(v) < 0;
    if (PARTS.indexOf(name) >= 0) return [null, 'closed', 'open'].indexOf(v) < 0;
    if (FLAGS.indexOf(name) >= 0) return [null, true, false].indexOf(v) < 0;
    const r = RANGE[name], p = Math.pow(10, r[2]);
    if (typeof v !== 'number' || !isFinite(v) || v < r[0] || v > r[1] || Math.round(v * p) / p !== v) return true;
    return name === 'service_ym' && !(v % 100 >= 1 && v % 100 <= 12);
}
/** What is wrong with a state.json; [] when nothing. Values and times only: no other name, no text. */
function stateFaults(s, now) {
    const bad = [];
    if (!plain(s)) return ['not an object'];
    if (keysOf(s) !== 'at,f,polled,v') bad.push('keys ' + keysOf(s));
    if (s.v !== 1 || !(isInt(s.at) && s.at >= T2020 && s.at <= now + 10 * MIN)) bad.push('v/at');
    if (!(s.polled === null || (isInt(s.polled) && s.polled >= T2020 && s.polled <= now + 10 * MIN))) bad.push('polled');
    if (!plain(s.f)) return bad.concat(['f']);
    Object.keys(s.f).forEach((name) => {
        const x = s.f[name];
        if (FIELD_NAMES.indexOf(name) < 0) bad.push('a name that is not a field: ' + name);
        else if (!plain(x) || keysOf(x) !== 't,v' || !(isInt(x.t) && x.t >= T2020 && x.t <= now + 10 * MIN) || valueFault(name, x.v)) bad.push('field ' + name);
    });
    return bad;
}

/* ---------------- one container with its fake BMW, its scripted stream and its clock ---------------- */

async function scene(o) {
    const q = o || {};
    const root = tmpDir(), data = path.join(root, 'data', 'cardata'), keys = path.join(root, 'bmw-keys'), out = path.join(data, 'out'), inDir = path.join(data, 'in');
    fs.mkdirSync(inDir, { recursive: true });
    fs.mkdirSync(keys, { mode: 0o755 });
    const clk = vclock(q.t0 || T0);
    const f = await F.start({ now: clk.real, grace: q.grace, limitAfter: q.limitAfter });      // BMW's clock is the time that really passes
    const S = fakeStream(clk);
    FAKES.push(f);
    const s = { root, data, keys, out, inDir, clk, f, S, c: null, logs: [], hold: {}, reached: {}, release: {}, points: [], ended: false };
    const control = path.join(inDir, 'control.json'), keepFile = path.join(keys, 'keep.json');
    parked(f, clk.now() - 2 * HOUR);
    // every request: its count is on the disk already, and its token is the one on the disk
    f.hook = (e) => {
        SEEN.reqs++;
        e.clock = clk.now();                                               // the container's clock when it came
        e.streams = S.open;                                                // stream sessions open at that moment
        if (e.on !== 'api') return;
        const k = readJ(keepFile) || {}, last = Array.isArray(k.calls) && k.calls.length ? k.calls[k.calls.length - 1] : null;
        e.cls = last ? last[1] : null;                                     // its class in the ledger
        if (!last || last[0] !== e.clock) SEEN.late.push(e.route + ' at ' + (e.at - T0));
        if (e.route === 'poll' && !(k.poll && k.poll.try === e.clock)) SEEN.late.push('poll.try at ' + (e.at - T0));
        const bearer = String(e.headers.authorization || '').replace(/^Bearer /, '');
        if (!s.lenient && !(k.tok && k.tok.access === bearer)) SEEN.early.push(e.route + ' with ' + bearer.slice(0, 16) + ' at ' + (e.at - T0));
    };
    const streamWas = S.session;
    S.session = (opts) => {                       // and the stream's password is the ID token on the disk
        const k = readJ(keepFile) || {};
        if (!s.lenient && !(k.tok && k.tok.id === opts.password)) SEEN.early.push('stream with ' + String(opts.password).slice(0, 17) + ' at ' + (clk.now() - T0));
        return streamWas(opts);
    };
    s.at = async (point) => {
        s.points.push(point);
        if (!s.hold[point]) return;
        s.reached[point] = (s.reached[point] || 0) + 1;
        await new Promise((r) => { s.release[point] = r; });
    };
    s.free = (point) => { s.hold[point] = false; const r = s.release[point]; s.release[point] = null; if (r) r(); };
    s.env = (more) => Object.assign({ CARDATA_DATA: data, CARDATA_KEYS: keys, RECV_BMW_CLIENT_ID: CLIENT }, more || {});
    s.start = async (env, over) => {
        s.work = (over && over.workEveryMs) || 2000;
        s.c = C.start({
            env: s.env(env), sink: (l) => { LOGS.push(l); s.logs.push(JSON.parse(l)); },
            over: Object.assign({ now: clk.now, sleep: clk.sleep, auth: f.auth, api: f.api, stream: S.session, timeoutMs: 4000, closeMs: 6000, at: s.at }, over || {})
        });
        await until(() => s.c.state.ready, 30000);
        clk.loose = false;
        clk.base = s.c.state.state === 'off' ? 1 : 3;
        await clk.settle(clk.base);
        return s.c;
    };
    s.snap = () => {
        const walk = (dir, into) => {
            let list = [];
            try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
            list.forEach((x) => { const p = path.join(dir, x.name); if (x.isDirectory()) walk(p, into); else if (x.isFile()) { try { into.push({ file: path.relative(root, p), text: fs.readFileSync(p, 'latin1') }); } catch (e) { /* unreadable on purpose */ } } });
        };
        walk(data, SNAP.data);
        walk(keys, SNAP.keys);
    };
    s.stop = async () => { clk.base = 0; s.snap(); await s.c.close(); s.snap(); };
    s.kill = async () => {
        clk.base = 0;
        const p = s.c.kill();
        Object.keys(s.release).forEach((k) => s.free(k));
        await p;
        // a write that was on its way when it died: until nothing is left in the two tmp folders
        const half = () => [path.join(data, 'tmp-c'), path.join(keys, 'tmp')].some((d) => { try { return fs.readdirSync(d).some((n) => /\.tmp$/.test(n)); } catch (e) { return false; } });
        await sleep(10);
        await until(() => !half(), 10000);
    };
    s.end = async () => { if (!s.ended) { s.ended = true; await s.stop(); await f.stop(); } };
    /** The receiver's button: the counter one up, the file in one rename. */
    s.press = (kind, by) => {
        const cur = readJ(control) || { v: 1, at: 0, connect_n: 0, disconnect_n: 0, refresh_n: 0 };
        cur[kind + '_n'] += by || 1;
        cur.at = clk.now();
        s.control(cur);
        return cur[kind + '_n'];
    };
    s.control = (obj) => { const tmp = path.join(root, 'control.tmp'); fs.writeFileSync(tmp, typeof obj === 'string' ? obj : JSON.stringify(obj)); fs.renameSync(tmp, control); };
    s.status = () => {
        const v = readJ(path.join(out, 'status.json'));
        if (v) { const bad = statusFaults(v, clk.now()); if (bad.length) SHAPE.bad.push('status: ' + bad.join('; ')); SHAPE.status[v.state] = (SHAPE.status[v.state] || 0) + 1; }
        return v || {};
    };
    s.state = () => {
        const v = readJ(path.join(out, 'state.json'));
        if (v) { const bad = stateFaults(v, clk.now()); if (bad.length) SHAPE.bad.push('state: ' + bad.join('; ')); SHAPE.state++; }
        return v || {};
    };
    s.keep = () => readJ(keepFile) || {};
    s.f1 = (name) => { const x = (s.state().f || {})[name]; return x ? x.v : undefined; };
    s.run = (ms, cond) => clk.run(ms, cond);
    s.lines = (ev, more) => s.logs.filter((l) => l.ev === ev && (!more || Object.keys(more).every((k) => l[k] === more[k])));
    s.loud = () => s.logs.filter((l) => l.lvl !== 'info');
    /** Until the status says so (looked at as the clock moves). */
    s.till = async (cond, ms) => { const r = await clk.run(ms || 5 * MIN, () => { const v = s.status(); return !!v.state && cond(v); }); s.state(); return r; };
    /** «Подключить BMW», the owner's approval, the start-up calls and the first poll. */
    s.connect = async () => {
        s.press('connect');
        if (!(await s.till((v) => v.state === 'wait', MIN))) return false;
        f.approve();
        return s.till((v) => v.state === 'on' && v.api.ok !== null, 3 * MIN);
    };
    s.up = () => s.till((v) => v.stream.state === 'up', 2 * MIN);
    /** From here on `n` of the three loops are expected to be held up (false: all three sleep again). */
    s.heldUp = (n) => { clk.loose = n !== false; clk.base = n === false ? 3 : 3 - n; };
    return s;
}

/* ---------------- 1. the keys ---------------- */

async function checkKeys() {
    const now = T0, t = T0 - HOUR, ts = iso(t);
    const e = (value, unit, stamp) => Object.assign({ value, timestamp: stamp === undefined ? ts : stamp }, unit === undefined ? {} : { unit });
    const safe = (fn) => { try { return fn(); } catch (x) { return 'THREW ' + ((x && x.message) || x); } };
    const take = (key, value, unit, stamp) => safe(() => K.take(key, e(value, unit, stamp), now));
    const v = (key, value, unit, stamp) => { const r = take(key, value, unit, stamp); return r && typeof r === 'object' ? r.v : r === null ? 'none' : r; };
    ok(K.KEYS_V === 1 && K.LIST.length === 31 && new Set(K.LIST).size === 31 && Object.keys(K.FIELDS).length === 31 && K.WATCH.length === 11 && K.WATCH[0] === 'lock',
        '1 the list has 31 names of BMW, the table 31 fields, 11 of them are watched', [K.LIST.length, Object.keys(K.FIELDS).length]);
    ok(!K.LIST.some((k) => /location|latitude|longitude|heading|altitude/i.test(k)), '1 ... and none of the 31 is a place', K.LIST.filter((k) => /location|latitude|longitude|heading|altitude/i.test(k)));
    is(Object.keys(K.FIELDS), FIELD_NAMES, '1 the fields are the 31 of the contract, in its order');
    const fieldOf = (key) => { const r = take(key, key === KEY.service_ym ? SERVICES : key === KEY.dtc_n ? DTC : /wheel/.test(key) ? '2.4' : /battery/.test(key) ? '12' : '1', undefined); return r && r.f; };
    is(K.LIST.map(fieldOf), ['lock', 'door_fd', 'door_fp', 'door_rd', 'door_rp', 'win_fd', 'win_fp', 'win_rd', 'win_rp', 'boot', 'boot', 'hood', 'moving', 'ignition', 'engine', 'fuel_l', 'fuel_pct', 'range_km', 'odo_km',
        'tyre_fl', 'tyre_fr', 'tyre_rl', 'tyre_rr', 'tyre_fl_t', 'tyre_fr_t', 'tyre_rl_t', 'tyre_rr_t', 'volt', 'service_km', 'service_ym', 'dtc_n'], '1 each of BMW\'s names feeds its field (the boot has two)');
    is(K.LIST, Object.keys(KEY).map((k) => KEY[k]), '1 ... and they are the names this check was written with, in the order they are asked');
    is(take(KEY.lock, 'SECURED'), { f: 'lock', v: 'locked', t }, '1 a value is { f, v, t } with BMW\'s own time');
    // the lock
    is(['SECURED', 'LOCKED', 'UNLOCKED', 'SELECTIVELOCKED', 'PARTIALLYLOCKED', 'PARTIALLOCKED', 'Selective_Locked', ' secured ', 'DOUBLE_LOCKED', 'UNKNOWN', '', null, 7, true].map((x) => v(KEY.lock, x)),
        ['locked', 'locked', 'unlocked', 'partly', 'partly', 'partly', 'partly', 'locked', null, null, null, null, null, null], '1 the lock: its words, in any case; a word we do not know, null and \'\' are «unknown» with their time');
    // a door, a window, a lid: both spellings
    const partWords = ['CLOSED', 'false', false, 'FALSE', 'OPEN', 'OPENED', 'true', true, 'INTERMEDIATE', 'TILT', 'TILTED', 'OPEN_TILT', 'AJAR', 'HALF', '', null];
    const partWant = ['closed', 'closed', 'closed', 'closed', 'open', 'open', 'open', 'open', 'open', 'open', 'open', 'open', 'open', null, null, null];
    ok(['door_fd', 'door_fp', 'door_rd', 'door_rp', 'win_fd', 'win_fp', 'win_rd', 'win_rp', 'boot', 'boot2', 'hood'].every((k) => JSON.stringify(partWords.map((x) => v(KEY[k], x))) === JSON.stringify(partWant)),
        '1 a door, a window, the boot (both keys), the bonnet: a word or a boolean, «unknown» for the rest', partWords.map((x) => v(KEY.door_fd, x)));
    is(['true', 'TRUE', true, 'false', false, 'maybe', null].map((x) => [KEY.moving, KEY.ignition, KEY.engine].map((k) => v(k, x)).join()), ['true,true,true', 'true,true,true', 'true,true,true', 'false,false,false', 'false,false,false', ',,', ',,'],
        '1 moving, ignition, engine: true, false, «unknown»');
    // the numbers and their units
    is([v(KEY.fuel_l, '33'), v(KEY.fuel_l, '33.26', 'l'), v(KEY.fuel_l, '33.24', 'L'), v(KEY.fuel_l, 33.5), v(KEY.fuel_pct, '61', '%'), v(KEY.fuel_pct, '61.4'), v(KEY.range_km, '410', 'km'), v(KEY.range_km, '100', 'mi'),
        v(KEY.odo_km, '58210', 'km'), v(KEY.odo_km, '1000', 'mi'), v(KEY.volt, '12.614', 'V'), v(KEY.volt, '12.6'), v(KEY.service_km, '8200'), v(KEY.service_km, '-300', 'km'), v(KEY.service_km, '100', 'mi')],
    [33, 33.3, 33.2, 33.5, 61, 61, 410, 161, 58210, 1609, 12.61, 12.6, 8200, -300, 161], '1 litres, percent, kilometres (miles turned), volts: taken, rounded as the contract says');
    is([v(KEY.tyre_fl, '230', 'kPa'), v(KEY.tyre_fr, '2.3', 'bar'), v(KEY.tyre_rl, '35', 'psi'), v(KEY.tyre_rr, '250'), v(KEY.tyre_fl_t, '2.4'), v(KEY.tyre_fr_t, '240', 'kPa'), v(KEY.tyre_rl_t, '20'), v(KEY.tyre_rr_t, '0.4', 'bar'), v(KEY.tyre_fl, '600', 'kPa'), v(KEY.tyre_fl, '500', 'kPa'), v(KEY.tyre_fl, '50', 'kPa')],
        [2.3, 2.3, 2.41, 2.5, 2.4, 2.4, 'none', 'none', 'none', 5, 0.5], '1 a tyre: kPa, bar, psi; without a unit by its size; what is neither is nothing');
    is([v(KEY.tyre_fl, 230, 'KPA'), v(KEY.tyre_fl, '230', 'kpa'), v(KEY.tyre_fl, '230', ' kPa '), v(KEY.tyre_fl, '2.3', 'BAR'), v(KEY.tyre_fl_t, '240', 'kilopascal'), v(KEY.fuel_pct, '61', 'percent'), v(KEY.fuel_pct, '61', 'PERCENT'),
        v(KEY.range_km, '100', 'miles'), v(KEY.odo_km, '58210', 'kilometers'), v(KEY.fuel_l, '33', 'liters'), v(KEY.volt, '12.6', 'volt')], [2.3, 2.3, 2.3, 2.3, 2.4, 61, 61, 161, 58210, 33, 12.6],
    '1 a unit in other letters or as a word, as the stream has it: taken');
    {
        const told = [], hear1 = (f, why, detail) => told.push([f, why, detail]);
        K.take(KEY.tyre_fl, { value: '2.3', unit: 'Atm', timestamp: iso(t) }, t, hear1); K.take(KEY.tyre_fl, { value: '2.3', unit: 'WBA0 7', timestamp: iso(t) }, t, hear1);
        is(told, [['tyre_fl', 'unit', 'atm'], ['tyre_fl', 'unit', null]], '1 a unit that is not taken is told by its name when it is only letters');
    }
    is([v(KEY.fuel_l, '33', 'gal'), v(KEY.tyre_fl, '2.3', 'atm'), v(KEY.volt, '12600', 'mV'), v(KEY.odo_km, '5', 'constructor'), v(KEY.fuel_pct, '61', 5), v(KEY.range_km, '410', 'KM '.repeat(9))], ['none', 'none', 'none', 'none', 'none', 'none'],
        '1 a unit that is not taken: nothing');
    is([v(KEY.fuel_l, '201'), v(KEY.fuel_l, '-1'), v(KEY.fuel_pct, '101'), v(KEY.range_km, '3001'), v(KEY.odo_km, '2000001'), v(KEY.volt, '4.9'), v(KEY.volt, '20.1'), v(KEY.service_km, '100001'), v(KEY.service_km, '-100001')],
        ['none', 'none', 'none', 'none', 'none', 'none', 'none', 'none', 'none'], '1 out of its range: nothing');
    is([v(KEY.fuel_l, '200'), v(KEY.fuel_l, '0'), v(KEY.fuel_pct, '100'), v(KEY.range_km, '3000'), v(KEY.odo_km, '2000000'), v(KEY.volt, '5'), v(KEY.volt, '20'), v(KEY.service_km, '100000'), v(KEY.service_km, '-100000')],
        [200, 0, 100, 3000, 2000000, 5, 20, 100000, -100000], '1 ... at the ends of its range: taken');
    is([v(KEY.odo_km, '1e3'), v(KEY.odo_km, '0x10'), v(KEY.odo_km, 'NaN'), v(KEY.odo_km, '123456789'), v(KEY.odo_km, NaN), v(KEY.odo_km, Infinity), v(KEY.odo_km, '12 345'), v(KEY.odo_km, '1,5'), v(KEY.odo_km, true), v(KEY.odo_km, {}), v(KEY.odo_km, [5]), v(KEY.odo_km, 1e3)],
        ['none', 'none', 'none', 'none', 'none', 'none', 'none', 'none', 'none', 'none', 'none', 1000], '1 what is not a plain number is nothing: 1e3, 0x10, NaN, nine digits; a number as a number is one');
    // the time
    const at = (stamp) => { const r = take(KEY.lock, 'SECURED', undefined, stamp); return r && typeof r === 'object' ? r.t : 'none'; };
    is([at('2026-12-24T08:30:00Z'), at('2026-12-24T08:30:00.5Z'), at('2026-12-24T08:30:00.123456789Z'), at('2026-12-24T09:30:00+01:00'), at('2026-12-24T09:30:00+0100'), at('2026-12-24T03:00:00-05:30')],
        [T0 - HOUR, T0 - HOUR + 500, T0 - HOUR + 123, T0 - HOUR, T0 - HOUR, T0 - HOUR], '1 BMW\'s time: with Z, a fraction, a zone with and without its colon');
    is([at('2026-12-24T08:30:00'), at(iso(now + DAY)), at(iso(now + 11 * MIN)), at('1999-12-24T08:30:00Z'), at('2026-02-30T08:30:00Z'), at('2026-13-01T08:30:00Z'), at('2026-12-24 08:30:00Z'), at('yesterday'), at(1798100000000), at(null), at('2026-12-24T25:30:00Z'), safe(() => K.take(KEY.lock, { value: 'SECURED' }, now)) === null ? 'none' : 'taken'],
        ['none', 'none', 'none', 'none', 'none', 'none', 'none', 'none', 'none', 'none', 'none', 'none'], '1 a time without a zone, of tomorrow, of 1999, of the 30th of February, not a string, none at all: the value does not exist');
    ok(at(iso(now + 9 * MIN)) === now + 9 * MIN && at(iso(T2020)) === T2020, '1 ... nine minutes ahead of our clock and the first second of 2020 are fine');
    // too long
    is([v(KEY.lock, 'A'.repeat(65)), v(KEY.lock, ' ' + 'SECURED' + ' '.repeat(80)), v(KEY.odo_km, '0'.repeat(65)), v(KEY.door_fd, 'O'.repeat(70000))], ['none', 'locked', 'none', 'none'], '1 a value of 65 characters is nothing (blanks around it do not count)');
    // the services
    const many = (n, last) => JSON.stringify(Array.from({ length: n }, (x, i) => ({ date: i === n - 1 ? last : '2028-0' + (1 + (i % 9)), description: 'DescriptionCanary' })));
    is([v(KEY.service_ym, SERVICES), v(KEY.service_ym, '[{'), v(KEY.service_ym, many(41, '2027-01')), v(KEY.service_ym, many(40, '2027-01')), v(KEY.service_ym, '[{"description":"DescriptionCanary"}]'), v(KEY.service_ym, '[]'),
        v(KEY.service_ym, '[{"__proto__":{"date":"2021-01"}},{"date":"2027-06"}]'), v(KEY.service_ym, '{"date":"2027-06"}'), v(KEY.service_ym, '[{"date":"2027-13"},{"date":"1999-06"},{"date":"2027-6"},{"date":202706},null,"2027-01"]'),
        v(KEY.service_ym, '[{"date":"2019-06"}]'), v(KEY.service_ym, '[' + ' '.repeat(17000) + '{"date":"2027-06"}]'), v(KEY.service_ym, 202706), v(KEY.service_ym, '2027-06')],
    [202704, 'none', 202801, 202701, 'none', 'none', 202706, 'none', 'none', 'none', 'none', 'none', 'none'],
    '1 the services: the earliest month of at most 40 entries; broken, without a date, not a list, with __proto__, over 16 KiB: as the contract says');
    ok(JSON.stringify(take(KEY.service_ym, SERVICES)).indexOf('Canary') < 0, '1 ... and no description is taken');
    // ... and one by one, for the table of the car's state
    const cbs = (value, stamp) => { const r = safe(() => K.services(e(value, undefined, stamp), now)); return r && typeof r === 'object' ? r.v : r === null ? 'none' : r; };
    is([K.services(e(CBS), now), cbs('[]'), cbs(' [ ] ')], [{ f: 'cbs', v: CBS_KEPT, t }, [], []], '1 the services one by one: the number, our row, the month, the kilometres left and the state; an empty list is an answer too');
    is([cbs('[{'), cbs('{"id":1}'), cbs('[{"description":"DescriptionCanary"}]'), cbs('[7,null,"x",[]]'), cbs('[' + ' '.repeat(17000) + ']'), cbs(7), cbs(CBS, iso(now + DAY)), cbs(CBS, '2026-12-24')], new Array(8).fill('none'), '1 ... broken, no list, nothing of ours in it, over 16 KiB, without a time: what we had stays');
    is([cbs(JSON.stringify(Array.from({ length: 41 }, (x, i) => ({ id: i })))).length, cbs('[{"__proto__":{"id":1,"title":"Oil"}},{"id":1,"status":"BROKEN","date":"2027-13","unitOfLengthRemaining":"soon"}]').map((x) => [x.id, x.ym, x.km, x.status])], [40, [[1, null, null, null]]], '1 ... at most 40; a member that is no value is null, an inherited one is not looked at');
    ok(JSON.stringify(K.services(e(CBS), now)).indexOf('Canary') < 0 && !valueFault('cbs', K.services(e(CBS), now).v), '1 ... and no title, no description, no text');
    const two = [{ f: 'service_ym', v: 202704, t }, { f: 'cbs', v: CBS_KEPT, t }], sk = KEY.service_ym;
    is([K.fromApi({ telematicData: { [sk]: e(CBS) } }, now), K.fromStream({ vin: VIN, data: { [sk]: e(CBS) } }, VIN, now), K.fromStream({ name: sk, value: CBS, timestamp: ts }, VIN, now), K.fromStream([{ name: sk, value: CBS, timestamp: ts }], VIN, now)], [two, two, two, two], '1 ... from an answer and from both forms of a message');
    // the fault memory
    const xml = (n) => DTC + '<x>' + 'y'.repeat(n) + '</x>';
    is([v(KEY.dtc_n, DTC), v(KEY.dtc_n, '<dtcData version="1"><dtc/></dtcData>'), v(KEY.dtc_n, '<dtcData dtcCount="1234">'), v(KEY.dtc_n, xml(1024 * 1024)), v(KEY.dtc_n, xml(60000)), v(KEY.dtc_n, '  \n<dtcData dtcCount="0"/>'),
        v(KEY.dtc_n, '<dtcData a="' + 'b'.repeat(500) + '" dtcCount="7">'), v(KEY.dtc_n, '<other dtcCount="7">'), v(KEY.dtc_n, '<dtcData><x dtcCount="7">'), v(KEY.dtc_n, 3), v(KEY.dtc_n, '<dtcData dtcCount="999">')],
    [3, 'none', 'none', 'none', 3, 0, 'none', 'none', 'none', 'none', 999], '1 the fault memory: only its count, from the first 512 characters; no attribute, four digits, 1 MiB: nothing');
    ok(JSON.stringify(take(KEY.dtc_n, DTC)).indexOf('Canary') < 0 && Object.keys(take(KEY.dtc_n, DTC)).join() === 'f,v,t,list,whole', '1 ... and the text is never kept');
    // not ours
    const strangers = [CN.place, 'vehicle.cabin.infotainment.navigation.currentLocation.longitude', '__proto__', 'constructor', 'toString', 'hasOwnProperty', 'valueOf', '', 'lock', 'vehicle.cabin.door.lock.status ', 5, null];
    is(strangers.map((k) => safe(() => K.take(k, e(CN.lat), now))), strangers.map(() => null), '1 a key that is not ours (a place, a name of every object) is nothing, and nothing throws');
    is([null, undefined, 'SECURED', [e('SECURED')], 7].map((x) => safe(() => K.take(KEY.lock, x, now))), [null, null, null, null, null], '1 an entry that is not an object is nothing');
    ok(safe(() => K.take(KEY.lock, Object.create({ value: 'UNLOCKED', timestamp: ts }), now)) === null, '1 ... and what an entry only inherits is not its own');
    // what is said about it
    const said = [];
    const say = (f, why, detail) => said.push([f, why, detail].join(':'));
    K.take(KEY.lock, e('DOUBLE_LOCKED'), now, say); K.take(KEY.door_fd, e('Wba0canary0000017'), now, say); K.take(KEY.fuel_l, e('33', 'gal'), now, say); K.take(KEY.fuel_l, e('999'), now, say);
    K.take(KEY.volt, e('12.6', 'V', 'soon'), now, say); K.take(KEY.lock, e('A'.repeat(65)), now, say); K.take(KEY.odo_km, e('1e3'), now, say); K.take(KEY.hood, e('WBA0CANARY0000017'), now, say);
    is(said, ['lock:word:DOUBLE_LOCKED', 'door_fd:word:', 'fuel_l:unit:gal', 'fuel_l:range:', 'volt:time:', 'lock:long:', 'odo_km:word:', 'hood:word:'], '1 what was not understood is told with its reason; BMW\'s word only when it is one (capitals), never an identifier');
    said.length = 0;
    K.take(KEY.lock, e('SECURED'), now, say); K.take(KEY.lock, e(null), now, say); K.take(KEY.fuel_l, e(null, null, null), now, say); K.take(KEY.fuel_l, {}, now, say); K.take(CN.place, e(CN.lat), now, say);
    is(said, [], '1 ... and nothing is told of a value that was understood, of one BMW does not have, of a key that is not ours');
    // merge
    const A = { f: 'lock', v: 'unlocked', t: t - 1000 }, Z = { f: 'lock', v: 'locked', t };
    const both = (list) => { const f = {}; const took = list.map((x) => K.merge(f, x)); return [f.lock, took]; };
    is(both([A, Z]), [{ v: 'locked', t }, [true, true]], '1 merge: the newer time wins');
    is(both([Z, A]), [{ v: 'locked', t }, [true, false]], '1 ... in either order (whichever way it came)');
    is(both([Z, { f: 'lock', v: 'unlocked', t }]), [{ v: 'locked', t }, [true, false]], '1 ... an equal time changes nothing');
    is(both([A, { f: 'lock', v: null, t }]), [{ v: null, t }, [true, true]], '1 ... an unknown word that is newer replaces a known value');
    const f1 = {};
    K.merge(f1, K.take(KEY.fuel_l, e('33'), now));
    const badNum = K.take(KEY.fuel_l, e('999', undefined, iso(t + 1000)), now);
    ok(badNum === null && f1.fuel_l.v === 33 && f1.fuel_l.t === t, '1 ... a bad number that is newer does not: what we had stays with its own time');
    const f2 = {};
    K.merge(f2, K.take(KEY.boot, e('CLOSED', undefined, iso(t)), now)); K.merge(f2, K.take(KEY.boot2, e('true', undefined, iso(t + 5000)), now)); K.merge(f2, K.take(KEY.boot, e('CLOSED', undefined, iso(t + 1000)), now));
    is(f2.boot, { v: 'open', t: t + 5000 }, '1 ... the boot\'s two keys: the newer one');
    // an answer of the API
    const td = {};
    td[KEY.lock] = e('UNLOCKED'); td[KEY.fuel_l] = e('33'); td[CN.place] = e(CN.lat); td.__proto__ = e('x'); td.constructor = e('y');
    const api = K.fromApi({ telematicData: td, other: CN.lat }, now);
    is(api, [{ f: 'lock', v: 'unlocked', t }, { f: 'fuel_l', v: 33, t }], '1 an API answer: our names only, in the list\'s order');
    ok(JSON.stringify(api).indexOf(CN.lat) < 0, '1 ... a place in it is dropped unseen');
    const inherited = Object.create(td);
    is([K.fromApi({ telematicData: inherited }, now), K.fromApi({ telematicData: [td] }, now), K.fromApi({}, now), K.fromApi(null, now), K.fromApi([{ telematicData: td }], now), K.fromApi(Object.create({ telematicData: td }), now)], [[], [], [], [], [], []],
        '1 ... what is only inherited, a list, nothing at all: nothing is taken');
    // a stream message, both forms
    const dataA = {};
    dataA[KEY.lock] = e('UNLOCKED'); dataA[CN.place] = e(CN.lat);
    const ent = (name, value, more) => Object.assign({ name, value, timestamp: ts }, more || {});
    is(K.fromStream({ vin: VIN, data: dataA }, VIN, now), [{ f: 'lock', v: 'unlocked', t }], '1 a stream message, form (a): { vin, data: { key: { value, timestamp } } }');
    is(K.fromStream({ data: dataA }, VIN, now), [{ f: 'lock', v: 'unlocked', t }], '1 ... without a vin');
    is(K.fromStream(ent(KEY.door_fd, 'OPEN'), VIN, now), [{ f: 'door_fd', v: 'open', t }], '1 form (b): { name, value, timestamp }');
    is(K.fromStream([ent(KEY.door_fd, 'OPEN'), ent(CN.place, CN.lat), ent(KEY.fuel_l, '33', { unit: 'l' })], VIN, now), [{ f: 'door_fd', v: 'open', t }, { f: 'fuel_l', v: 33, t }], '1 ... a list of such');
    is(K.fromStream({ vin: VIN, data: [ent(KEY.hood, 'OPEN')] }, VIN, now), [{ f: 'hood', v: 'open', t }], '1 ... { vin, data: [such] }');
    is([K.fromStream({ vin: 'WBA0CANARY0000025', data: dataA }, VIN, now), K.fromStream([ent(KEY.lock, 'UNLOCKED'), ent(KEY.hood, 'OPEN', { vin: 'WBA0CANARY0000025' })], VIN, now), K.fromStream({ vin: 'WBA0CANARY0000025', name: KEY.lock, value: 'UNLOCKED', timestamp: ts }, VIN, now)],
        [null, null, null], '1 a message that names another car: nothing of it is taken');
    const long = Array.from({ length: 201 }, (x, i) => (i === 200 ? ent(KEY.lock, 'UNLOCKED') : i === 199 ? ent(KEY.hood, 'OPEN') : ent('vehicle.other.key' + i, 'x')));
    is(K.fromStream(long, VIN, now), [{ f: 'hood', v: 'open', t }], '1 a list of 201: the 201st is not looked at');
    is([K.fromStream('text', VIN, now), K.fromStream(7, VIN, now), K.fromStream(null, VIN, now), K.fromStream({}, VIN, now), K.fromStream({ data: 'x' }, VIN, now), K.fromStream([[ent(KEY.lock, 'UNLOCKED')]], VIN, now)], [[], [], [], [], [], []], '1 what is neither form: nothing');
    // what state.json may hold
    const good = { lock: [null, 'locked', 'unlocked', 'partly'], door_fd: [null, 'closed', 'open'], boot: ['open'], moving: [null, true, false], fuel_l: [0, 200, 33.3], fuel_pct: [0, 100], range_km: [3000], odo_km: [2000000], tyre_fl: [0.5, 5, 2.41], tyre_rr_t: [2.4], volt: [5, 20, 12.61],
        service_km: [-100000, 100000], service_ym: [202001, 209912, 202704], dtc_n: [0, 999],
        cbs: [[], CBS_KEPT, [{ id: 0, code: null, ym: null, km: null, status: null }], new Array(40).fill(CBS_KEPT[0])] };
    const S1 = (more) => [Object.assign({}, CBS_KEPT[0], more)];
    const wrong = { lock: ['open', 'LOCKED', true, 1, undefined], door_fd: ['locked', false, 'OPEN'], moving: ['true', 0, 1], fuel_l: [-0.1, 200.1, 33.33, null, '33', NaN], fuel_pct: [61.5, 101], range_km: [3001, 1.5], odo_km: [-1, 2000001], tyre_fl: [0.49, 5.01, 2.415],
        volt: [4.99, 12.615], service_km: [100001, 0.5], service_ym: [202613, 202700, 201912, 209913, 202704.5], dtc_n: [1000, -1, 1.5],
        cbs: [null, {}, 'x', [null], new Array(41).fill(CBS_KEPT[0]), S1({ text: 'x' }), [{ id: 1 }], S1({ id: -1 }), S1({ id: 10000 }), S1({ code: 'toString' }), S1({ code: 'Oil' }), S1({ ym: 202713 }), S1({ ym: 201912 }), S1({ km: 0.5 }), S1({ km: 200001 }), S1({ status: 'ok' })], nope: [1], __proto__: [1], constructor: [null] };
    ok(Object.keys(good).every((n) => good[n].every((x) => K.valid(n, x) === true)) && Object.keys(wrong).every((n) => wrong[n].every((x) => K.valid(n, x) === false)) && K.valid('toString', null) === false,
        '1 valid(): what state.json may hold for a field, at the ends of every range and beyond them', Object.keys(good).filter((n) => !good[n].every((x) => K.valid(n, x))).concat(Object.keys(wrong).filter((n) => !wrong[n].every((x) => !K.valid(n, x)))));
    ok(Object.keys(K.FIELDS).every((n) => !valueFault(n, K.FIELDS[n].kind === 'number' ? K.FIELDS[n].min : K.FIELDS[n].kind === 'list' ? [] : null) && (K.FIELDS[n].kind !== 'number' || (!valueFault(n, K.FIELDS[n].max) && RANGE[n][0] === K.FIELDS[n].min && RANGE[n][1] === K.FIELDS[n].max && RANGE[n][2] === K.FIELDS[n].dec))),
        '1 the table\'s kinds and ranges are the contract\'s');
    // since when the car is not as it should be
    const F0 = (o) => { const f = {}; Object.keys(o).forEach((n) => { f[n] = { v: o[n][0], t: o[n][1] }; }); return f; };
    is([K.badSince(F0({ lock: ['locked', t], door_fd: ['closed', t] })), K.badSince(F0({ lock: ['unlocked', t] })), K.badSince(F0({ lock: ['partly', t] })), K.badSince(F0({ lock: [null, t] })), K.badSince({}),
        K.badSince(F0({ lock: ['unlocked', t], win_fd: ['open', t + 5000] })), K.badSince(F0({ lock: ['locked', t + 9000], boot: ['open', t], hood: ['open', t + 100] })), K.badSince(F0({ lock: ['unlocked', t], odo_km: [58210, t + 60000] })),
        K.badSince(F0({ win_rp: ['open', t], odo_km: [58210, t - 60000] })), K.badSince(F0({ moving: [true, t], odo_km: [58210, t] }))],
    [null, t, t, null, null, t + 5000, t + 100, t + 60000, t, null], '1 since when it is not locked or stands open: the newest of BMW\'s times of what is wrong, and not before the odometer\'s');
    is(['moving', 'ignition', 'engine'].map((n) => [K.badSince(F0({ lock: ['unlocked', t], odo_km: [58210, t + 1000], [n]: [false, t + 60000] })), K.badSince(F0({ lock: ['unlocked', t], [n]: [null, t + 60000] })), K.badSince(F0({ lock: ['unlocked', t], [n]: [true, t - 1] }))]),
        new Array(3).fill([t + 60000, t + 60000, t]), '1 ... nor before the last word on moving, the ignition or the engine: he has just switched it off');
    is([{ data: dataA }, { vin: VIN, data: { [CN.place]: e(CN.lat) } }, ent(CN.place, CN.lat), [ent('vehicle.other', 1)], { data: [ent(KEY.lock, 'X')] }, { data: { nothing: 1 } }, {}, [], [[ent(KEY.lock, 'X')]], { data: 'x' }, { name: 'lock' }, 'text', 7, null].map(K.knownForm),
        [true, true, true, true, true, false, false, false, false, false, false, false, false, false], '1 a message of a form we know, though nothing of it may be ours; and what is none');
}

/* ---------------- 2. the plan ---------------- */

async function checkPlan() {
    const t = T0, calls = (n, cls, at) => Array.from({ length: n }, (x, i) => [(at === undefined ? t - HOUR : at) - i, cls]);
    is([P.room(calls(48, 's'), 's', t, false), P.room(calls(49, 's'), 's', t, false), P.room(calls(49, 's'), 'p', t, false), P.room(calls(49, 's'), 'm', t, true)], [true, false, false, false], '2 room: the 49th of any 24 hours leaves, the 50th never, whatever its class');
    is([P.room(calls(43, 'p'), 'p', t, false), P.room(calls(44, 'p'), 'p', t, false), P.room(calls(44, 'p'), 'e', t, true), P.room(calls(44, 'p'), 'm', t, false), P.room(calls(44, 'p'), 's', t, false), P.room(calls(41, 'p').concat(calls(3, 'e')), 'p', t, false)],
        [true, false, false, true, true, false], '2 ... 44 polls, the regular and the event ones together; a press and a start-up call still pass');
    is([P.room(calls(2, 'e'), 'e', t, false), P.room(calls(3, 'e'), 'e', t, false), P.room(calls(3, 'e'), 'e', t, true), P.room(calls(34, 'e'), 'e', t, true), P.room(calls(35, 'e'), 'e', t, true), P.room(calls(35, 'e'), 'p', t, true)],
        [true, false, true, true, false, true], '2 ... 3 event polls without a proved stream, 35 with one');
    is([P.room(calls(2, 'm'), 'm', t, false), P.room(calls(3, 'm'), 'm', t, false), P.room(calls(3, 'm'), 'p', t, false)], [true, false, true], '2 ... 3 presses of «Обновить»');
    is([P.room(calls(49, 'p', t - DAY), 'p', t, false), P.room(calls(44, 'p', t - DAY + 1000), 'p', t, false), P.room(calls(44, 'p', t + 3 * HOUR), 'p', t, false), P.room(calls(49, 's', t + 3 * DAY), 's', t, false)], [true, false, false, false],
        '2 ... what is 24 hours old has left; an entry ahead of the clock is inside');
    is([P.used(calls(5, 'p'), t), P.used(calls(5, 'p', t - DAY), t), P.used(calls(70, 'p'), t), P.hand([], t), P.hand(calls(2, 'm'), t), P.hand(calls(3, 'm'), t), P.hand(calls(47, 's'), t), P.hand(calls(49, 's'), t)], [5, 0, 64, 3, 1, 0, 2, 0], '2 used and hand: what the page is told');
    const full = calls(44, 'p', t - HOUR);
    ok(P.roomAt(full, 'p', t, false) === t - HOUR - 43 + DAY && P.roomAt([], 'p', t, false) === t && P.room(full, 'p', P.roomAt(full, 'p', t, false), false) && !P.room(full, 'p', P.roomAt(full, 'p', t, false) - 1, false),
        '2 roomAt: the moment the oldest entry leaves', P.roomAt(full, 'p', t, false) - t);
    // due
    const due = (s) => { const d = P.due(Object.assign({ try: t, fails: 0, live: false, msg: null, confirm: null }, s), t + 1); return [d.at - t, d.cls, d.why]; };
    is([due({ try: null }), due({}), due({ live: true }), due({ fails: 1 }), due({ fails: 2 }), due({ fails: 3 }), due({ fails: 4 }), due({ fails: 3, live: true }), due({ fails: 9, live: true })],
        [[1, 'p', 'first'], [36 * MIN, 'p', 'pace'], [3 * HOUR, 'p', 'pace'], [5 * MIN, 'p', 'retry'], [10 * MIN, 'p', 'retry'], [20 * MIN, 'p', 'retry'], [36 * MIN, 'p', 'pace'], [20 * MIN, 'p', 'retry'], [3 * HOUR, 'p', 'pace']],
        '2 due: at once the first time; every 36 minutes, every 3 hours with a proved stream; 5, 10, 20 minutes after a failure, then the pace');
    is([due({ confirm: t + 12 * MIN }), due({ confirm: t + 30000 }), due({ confirm: t - HOUR }), due({ confirm: t + 40 * MIN }), due({ confirm: t + 40 * MIN, live: true }), due({ confirm: t + 5 * MIN, fails: 1 })],
        [[12 * MIN, 'e', 'confirm'], [2 * MIN, 'e', 'confirm'], [2 * MIN, 'e', 'confirm'], [36 * MIN, 'p', 'pace'], [40 * MIN, 'e', 'confirm'], [5 * MIN, 'p', 'retry']],
        '2 ... a state to confirm: at its time, never within 2 minutes of a poll, never later than the regular one');
    is([due({ live: true, msg: t + 5 * MIN }), due({ live: true, msg: t + 50 * MIN }), due({ live: true, msg: t - MIN }), due({ live: false, msg: t + 5 * MIN }), due({ live: true, msg: t + 175 * MIN }), due({ live: true, msg: t + 50 * MIN, confirm: t + 45 * MIN })],
        [[36 * MIN, 'e', 'quiet'], [60 * MIN, 'e', 'quiet'], [3 * HOUR, 'p', 'pace'], [36 * MIN, 'p', 'pace'], [3 * HOUR, 'p', 'pace'], [45 * MIN, 'e', 'confirm']],
        '2 ... a proved stream that spoke after the last poll and fell silent: ten minutes later, not within 36 minutes of that poll');
    // 72 virtual hours through room and due, in every mix: the sliding count over what left
    const rnd = (seed) => { let x = seed >>> 0; return () => { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; return x / 4294967296; }; };
    /** A pass of the work loop every minute, as main.js makes it. step: { at (h), by (h) } moves the clock once. -> the requests that left: { real, clock, cls, live } */
    function simulate(seed, mix, step) {
        const r = rnd(seed), sent = [];
        let ledger = [], skew = 0, tryAt = null, fails = 0, live = !!mix.live, msg = null, confirm = null, confirmLast = null, quietOff = null, manual = false;
        for (let real = T0; real < T0 + 72 * HOUR; real += MIN) {
            if (step && real === T0 + step.at * HOUR) skew += step.by * HOUR;
            const now = real + skew;
            if (tryAt !== null && tryAt > now) tryAt = now;                // main.js mendClock: a «last time» ahead of the clock counts as now
            if (mix.flip && r() < 0.002) live = !live;
            if (live && mix.chat && r() < mix.chat) msg = now;
            if (mix.bad && r() < mix.bad) confirm = Math.max(now + 10 * MIN + 30000, (confirmLast || 0) + 30 * MIN);
            if (mix.hand && r() < mix.hand) manual = true;
            if (mix.setup && r() < mix.setup && P.room(ledger, 's', now, live)) { ledger.push([now, 's']); sent.push({ real, clock: now, cls: 's', live }); }
            const go = (cls) => { ledger.push([now, cls]); ledger = P.prune(ledger, now); sent.push({ real, clock: now, cls, live }); tryAt = now; fails = mix.fail && r() < mix.fail ? fails + 1 : 0; };
            if (manual) { manual = false; if ((tryAt === null || now - tryAt >= 2 * MIN) && P.room(ledger, 'm', now, live)) { go('m'); continue; } }
            const d = P.due({ try: tryAt, fails, live, msg: quietOff === msg ? null : msg, confirm }, now);
            if (now < d.at) continue;
            if (!P.room(ledger, d.cls, now, live)) { if (d.why === 'confirm') confirm = null; if (d.why === 'quiet') quietOff = msg; continue; }
            if (d.why === 'confirm') { confirmLast = now; confirm = null; }
            go(d.cls);
        }
        return sent;
    }
    /** The most of a kind in any 24 hours of the list, by `key` (real or clock). */
    function worst(sent, key, pickCls) {
        const ts = sent.filter((x) => pickCls(x)).map((x) => x[key]).sort((a, b) => a - b);
        let most = 0;
        for (let i = 0, j = 0; i < ts.length; i++) { while (ts[i] - ts[j] >= DAY) j++; most = Math.max(most, i - j + 1); }
        return most;
    }
    const mixes = [
        { name: 'quiet', mix: {} }, { name: 'a proved stream', mix: { live: true } }, { name: 'failures', mix: { fail: 0.5 } }, { name: 'a stream that chats', mix: { live: true, chat: 0.2 } },
        { name: 'bad states', mix: { bad: 0.05 } }, { name: 'bad states and a stream', mix: { live: true, bad: 0.05, chat: 0.1 } }, { name: 'presses', mix: { hand: 0.05 } },
        { name: 'everything', mix: { flip: true, fail: 0.3, chat: 0.3, bad: 0.1, hand: 0.1, setup: 0.02 } }, { name: 'everything, live', mix: { live: true, flip: true, fail: 0.2, chat: 0.5, bad: 0.2, hand: 0.2, setup: 0.05 } }
    ];
    const tally = [];
    let runs = 0, over = [];
    mixes.forEach((m) => {
        for (let seed = 1; seed <= 6; seed++) {
            const sent = simulate(seed * 7919, m.mix, null);
            runs++;
            const w = { polls: worst(sent, 'real', (x) => x.cls === 'p' || x.cls === 'e'), all: worst(sent, 'real', () => true), hand: worst(sent, 'real', (x) => x.cls === 'm'), cold: worst(sent, 'real', (x) => x.cls === 'e' && !x.live), ev: worst(sent, 'real', (x) => x.cls === 'e') };
            if (w.polls > 44 || w.all > 49 || w.hand > 3 || w.ev > 35 || w.cold > 3 || (!m.mix.live && !m.mix.flip && w.ev > 3)) over.push(m.name + ' ' + JSON.stringify(w));
            if (seed === 1) tally.push(m.name + ' ' + w.polls + '/' + w.ev + '/' + w.hand + '/' + w.all);
        }
    });
    ok(!over.length && runs === 54, '2 72 virtual hours through room and due, in every mix (' + runs + ' runs): in any 24 hours at most 44 polls, 35 event polls (3 of them without a proved stream), 3 presses, 49 requests', over.slice(0, 3));
    if (VERBOSE) info('2 the most in 24 hours, polls/events/presses/all: ' + tally.join('; '));
    const plainDay = simulate(1, {}, null), liveDay = simulate(1, { live: true }, null);
    ok(worst(plainDay, 'real', () => true) === 40 && worst(liveDay, 'real', () => true) === 8, '2 ... the regular pace alone: one in 36 minutes (40 in any 24 hours), one in 3 hours with a proved stream (8)', [worst(plainDay, 'real', () => true), worst(liveDay, 'real', () => true)]);
    const polls = (l) => worst(l, 'real', (x) => x.cls === 'p' || x.cls === 'e'), of = (l, c) => worst(l, 'real', (x) => x.cls === c);
    const busy = [simulate(3, { bad: 0.2, fail: 0.5 }, null), simulate(3, { hand: 0.2 }, null), simulate(3, { setup: 0.05, hand: 0.2, fail: 0.5, bad: 0.2 }, null), simulate(7919, { live: true, bad: 0.05, chat: 0.1 }, null), simulate(3, { bad: 0.3 }, null)];
    is([polls(busy[0]), of(busy[1], 'm'), worst(busy[2], 'real', () => true), of(busy[3], 'e'), of(busy[4], 'e')], [44, 3, 49, 35, 3], '2 ... and busy days do reach each bound: 44 polls, 3 presses, 49 in all, 35 event polls with a stream, 3 without (the count is not idle)');
    // the clock
    over = [];
    for (let seed = 1; seed <= 8; seed++) {
        const back = simulate(seed * 104729, { flip: true, fail: 0.3, chat: 0.3, bad: 0.1, hand: 0.1, setup: 0.02 }, { at: 20 + seed * 5, by: -24 });
        const w = { polls: worst(back, 'real', (x) => x.cls === 'p' || x.cls === 'e'), all: worst(back, 'real', () => true), hand: worst(back, 'real', (x) => x.cls === 'm') };
        if (w.polls > 44 || w.all > 49 || w.hand > 3) over.push('back ' + JSON.stringify(w));
    }
    ok(!over.length, '2 a clock set a day back: the bounds hold in every 24 hours that really pass (what was written ahead of the clock stays inside the window)', over.slice(0, 3));
    over = [];
    for (let seed = 1; seed <= 8; seed++) {
        const ahead = simulate(seed * 1299709, { flip: true, fail: 0.3, chat: 0.3, bad: 0.1, hand: 0.1, setup: 0.02 }, { at: 20 + seed * 5, by: 24 });
        const w = { polls: worst(ahead, 'clock', (x) => x.cls === 'p' || x.cls === 'e'), all: worst(ahead, 'clock', () => true), real: worst(ahead, 'real', () => true) };
        if (w.polls > 44 || w.all > 49 || w.real > 98) over.push('ahead ' + JSON.stringify(w));
    }
    ok(!over.length, '2 a clock set a day ahead: the bounds hold by our own clock; by the time that really passes a second day\'s requests may leave, never a third\'s (BMW then refuses: section 7)', over.slice(0, 3));
    // BMW's rest
    const day = Date.UTC(2026, 11, 24);
    let wrong = [];
    for (let h = 0; h < 24; h++) {
        const now = day + h * HOUR + 30 * MIN, turn = day + DAY + 5 * MIN, base = Math.max(now + HOUR, turn);
        const got = [P.restUntil(now, null), P.restUntil(now, 90 * 1000), P.restUntil(now, 30 * HOUR), P.restUntil(now, B.retryAfter({ 'retry-after': '7200' }, now)), P.restUntil(now, B.retryAfter({ 'retry-after': new Date(now + 26 * HOUR).toUTCString() }, now)), P.restUntil(now, B.retryAfter({ 'retry-after': 'in a while' }, now))];
        const exp = [base, base, now + DAY, Math.max(base, now + 2 * HOUR), now + DAY, base].map((x) => Math.min(x, now + DAY));
        if (JSON.stringify(got) !== JSON.stringify(exp)) wrong.push(h);
    }
    ok(!wrong.length, '2 BMW\'s rest at every hour of a day: until the next 00:05 UTC, an hour at least, its Retry-After when that is longer, 24 hours at most', wrong);
    is([P.restUntil(day + 2 * MIN, null) - day, P.restUntil(day + 5 * MIN, null) - day, P.restUntil(day + 23 * HOUR + 50 * MIN, null) - day], [62 * MIN, DAY + 5 * MIN, DAY + 50 * MIN], '2 ... around midnight: an hour at least, and the next 00:05 when this one has just passed');
    is([B.retryAfter({ 'retry-after': '120' }, t), B.retryAfter({ 'retry-after': ' 5 ' }, t), B.retryAfter({ 'retry-after': new Date(t + 90000).toUTCString() }, t), B.retryAfter({ 'retry-after': new Date(t - 90000).toUTCString() }, t), B.retryAfter({ 'retry-after': '1234567' }, t),
        B.retryAfter({ 'retry-after': '-5' }, t), B.retryAfter({ 'retry-after': '1.5' }, t), B.retryAfter({ 'retry-after': 'soon' }, t), B.retryAfter({ 'retry-after': ['1', '2'] }, t), B.retryAfter({}, t), B.retryAfter(null, t)],
    [120000, 5000, 90000, 0, null, null, null, null, null, null, null], '2 Retry-After: whole seconds or an HTTP date; anything else is none');
    // the waits
    is([1, 2, 3, 4, 5, 6, 7, 8, 30].map((n) => P.streamWait('fail', n) / 1000), [10, 20, 40, 80, 160, 320, 600, 600, 600], '2 the stream after a break: 10 s doubling to 600 s');
    is([1, 2, 3, 4, 5, 6, 7, 8, 30].map((n) => P.streamWait('deny', n) / MIN), [1, 10, 30, 60, 120, 240, 360, 360, 360], '2 ... after a refusal: 60 s, 10 min, 30 min, 1 h, 2 h, 4 h, then 6 h');
    is([[1, 2, 3, 4, 5, 6, 7, 20].map((n) => P.setupWait(n) / MIN), [1, 2, 3, 4, 9].map((n) => P.deniedWait(n) / HOUR)], [[1, 2, 4, 8, 16, 30, 30, 30], [1, 2, 4, 6, 6]], '2 a start-up call without a verdict: 1 min doubling to 30; refused data: 1 h, 2 h, 4 h, then 6 h');
    is([P.REFRESH_NET.map((x) => x / 1000), P.REFRESH_BAD.map((x) => x / MIN)], [[5, 30, 120, 300, 900, 1800], [10, 60, 120, 180]], '2 a refresh: 5 s, 30 s, 2, 5, 15, 30 min without an answer; 10 min, 1, 2, 3 h after a refusal that is not final');
    const codes = (n, gap) => Array.from({ length: n }, (x, i) => t - 30000 - i * gap);
    is([P.codeRoom([], t), P.codeRoom(codes(5, 5 * MIN), t), P.codeRoom(codes(6, 5 * MIN), t), P.codeRoom(codes(6, 12 * MIN), t), P.codeRoom([t - 19000], t), P.codeRoom([t - 20000], t), P.codeRoom([t + HOUR], t)], [true, true, false, true, false, true, false],
        '2 a code: six in an hour, never two within 20 s');
    is([P.refreshRoom(codes(47, MIN), t), P.refreshRoom(codes(48, MIN), t), P.refreshRoom(codes(48, MIN).map((x) => x - DAY), t)], [true, false, true], '2 a refresh: 48 in 24 hours');
    const led = [[t - DAY - 1, 'p'], [t - DAY, 'p'], [t - DAY + 1, 'p'], [t, 'e'], [t + 5 * DAY, 's']];
    is([P.prune(led, t), P.prune(calls(70, 'p'), t).length, P.prune([t - DAY, t - 5, t + DAY], t)], [[[t - DAY + 1, 'p'], [t, 'e'], [t + 5 * DAY, 's']], 64, [t - 5, t + DAY]], '2 a ledger keeps the last 24 hours and what lies ahead of the clock, 64 entries at most');
    // the client's verdicts
    const V = (status, json, net, fits) => B.verdict({ status, json: json || null, net: net || null }, fits);
    is([V(200, {}), V(201, {}), V(204), V(200, {}, null, (j) => !!j.x), V(200, null, 'too_big'), V(200, null, 'cut'), V(401), V(429), V(403, { exveErrorId: 'CU-429' }), V(500, { exveErrorId: 'CU-429' }), V(403), V(404), V(400), V(403, { exveErrorId: 'CU-124' }),
        V(0, null, 'ECONNREFUSED'), V(0, null, 'ETIMEDOUT'), V(500), V(503), V(302), V(301), V(100)],
    ['ok', 'ok', 'ok', 'again', 'again', 'again', 'token', 'limit', 'limit', 'limit', 'denied', 'denied', 'denied', 'denied', 'again', 'again', 'again', 'again', 'again', 'again', 'again'], '2 what an answer means: ok, token, limit, denied, again');
    is([B.word({ json: { error: 'invalid_grant' } }), B.word({ json: { error: 'Invalid Grant' } }), B.word({ json: { error: 5 } }), B.word({ json: null }), B.word({ json: Object.create({ error: 'invalid_grant' }) }), B.cu({ json: { exveErrorId: 'CU-124' } }), B.cu({ json: { exveErrorId: 'CU-1245' } }), B.cu({ json: { exveErrorId: CN.secret } })],
        ['invalid_grant', null, null, null, null, 'CU-124', null, null], '2 of an error only a plain word and BMW\'s CU-nnn');
}

/* ---------------- 3. off ---------------- */

async function checkOff() {
    // no Client ID
    let s = await scene();
    s.control({ v: 1, at: T0, connect_n: 4, disconnect_n: 2, refresh_n: 9 });
    await s.start({ RECV_BMW_CLIENT_ID: '' });
    let st = s.status();
    ok(st.state === 'off' && st.why === 'no_id' && st.code === null && st.stream.state === 'off' && st.api.next === null, '3 no Client ID: off, no_id', st);
    is(st.applied, { connect_n: 4, disconnect_n: 2, refresh_n: 9 }, '3 ... the buttons pressed before are history: the page has no press to wait for');
    is(s.state(), { v: 1, at: T0, polled: null, f: {} }, '3 ... state.json is there and empty');
    const ats = new Set([st.at]);
    for (let i = 0; i < 288; i++) { await s.run(5 * MIN); ats.add(s.status().at); }
    ok(ats.size === 289 && s.status().at === T0 + DAY, '3 a day of virtual time: the pulse every 5 minutes (' + ats.size + ' times)', ats.size);
    ok(s.f.reqs.length === 0 && s.S.calls.length === 0, '3 ... not one request, the stream never asked for', [s.f.reqs.length, s.S.calls.length]);
    ok(!fs.existsSync(path.join(s.keys, 'tmp')) && !fs.existsSync(path.join(s.keys, 'keep.json')) && mode(s.keys) === 0o755, '3 ... and the keys folder is not touched: BMW is not wanted');
    is(s.lines('cardata_start').map((l) => [l.result, l.why, l.version]), [['off', 'no_id', '0.50.0']], '3 ... one start line: off, no_id');
    ok(!s.loud().length, '3 ... and no warning: nothing is wrong', s.loud());
    s.press('connect');
    await s.run(5 * MIN);
    ok(s.status().applied.connect_n === 5 && s.f.reqs.length === 0, '3 a press while off is marked with the next pulse and asks nothing');
    let settled = false;
    s.c.running.then(() => { settled = true; });
    await sleep(20);
    ok(!settled, '3 nothing exits: the process stays and pulses');
    await s.end();

    // no Client ID any more, but the login of an earlier connection is still in the keys folder: it is said, and can be forgotten without BMW
    const login = JSON.stringify({ v: 1, tok: { access: 'ACCESS-canary-g1-xxxxxxxx', refresh: 'REFRESH-canary-g1-xxxxxxxx', id: ID(1), gcid: GCID, got: T0, exp: T0 + HOUR, api: true, stream: true }, applied: { connect_n: 1, disconnect_n: 0, refresh_n: 0 } });
    for (const [name, files, id, early] of [['its login', { 'keep.json': login, 'keep.json.bad': login.slice(0, 90) }, '', false], ['its login, the Client ID misspelt', { 'keep.json': login }, 'abc-123', false],
        ['a broken file of it alone', { 'keep.json': login.slice(0, 90) }, '', false], ['a copy that was set aside', { 'keep.json.bad2': login }, '', false], ['its login, the button pressed while it was down', { 'keep.json': login }, '', true]]) {
        s = await scene();
        Object.keys(files).forEach((f) => fs.writeFileSync(path.join(s.keys, f), files[f], { mode: 0o600 }));
        const held = () => fs.readdirSync(s.keys).filter((f) => /^keep/.test(f)).some((f) => /canary/.test(fs.readFileSync(path.join(s.keys, f), 'utf8')));
        s.control({ v: 1, at: T0, connect_n: 1, disconnect_n: 0, refresh_n: 0 });
        if (early) s.press('disconnect');
        await s.start({ RECV_BMW_CLIENT_ID: id });
        const said = s.status().kept, there = held();
        if (!early) s.press('disconnect');
        await s.run(MIN);
        st = s.status();
        is([early || said === true, early || there, st.state, st.kept, st.applied.disconnect_n > 0, held(), s.f.reqs.length, s.S.calls.length, s.lines('cardata_ctl', { kind: 'disconnect', result: 'ok' }).length], [true, true, 'off', undefined, true, false, 0, 0, 1],
            '3 off with ' + name + ' on the disk: said, and «Отключить BMW» takes it off the disk without a request');
        await s.end();
    }

    // a Client ID that cannot be one
    for (const [id, name] of [['test-client\r\ncanary-0001', 'with a line break in it'], ['abc-123', 'of 7 characters'], ['test client canary', 'with blanks'], ['x'.repeat(65), 'of 65 characters'], ['test-client-canary-0001"', 'with a quote']]) {
        s = await scene();
        await s.start({ RECV_BMW_CLIENT_ID: id });
        await s.run(10 * MIN);
        st = s.status();
        ok(st.state === 'off' && st.why === 'bad_id' && s.f.reqs.length === 0 && s.S.calls.length === 0, '3 a Client ID ' + name + ': off, bad_id, it goes nowhere', st);
        await s.end();
    }
    s = await scene();
    await s.start({ RECV_BMW_CLIENT_ID: '  ' + CLIENT + '\r\n' });
    ok(s.status().state === 'ready' && s.status().why === null, '3 ... blanks and a line end around a good one are cut: ready');
    await s.end();

    // the keys folder
    const cases = [
        ['a link', (x) => { const real = path.join(x.root, 'elsewhere'); fs.mkdirSync(real); fs.rmdirSync(x.keys); fs.symlinkSync(real, x.keys); return () => { fs.unlinkSync(x.keys); fs.mkdirSync(x.keys); }; }, 'unsafe_dir'],
        ['missing', (x) => { fs.rmdirSync(x.keys); return () => fs.mkdirSync(x.keys); }, 'ENOENT'],
        ['read-only (0500)', (x) => { fs.chmodSync(x.keys, 0o500); return () => fs.chmodSync(x.keys, 0o700); }, 'EACCES']
    ];
    for (const [name, make, reason] of cases) {
        if (IS_ROOT && /0500/.test(name)) { info('skip 3 the keys folder ' + name + ': this run is root\'s'); continue; }
        s = await scene();
        const mend = make(s);
        await s.start();
        await s.run(12 * MIN);
        st = s.status();
        const dirLines = s.lines('cardata_dir', { name: 'keys' });
        ok(st.state === 'off' && st.why === 'keys_dir' && s.f.reqs.length === 0 && s.S.calls.length === 0, '3 the keys folder ' + name + ': off, keys_dir, no request', st);
        ok(dirLines.length >= 12 && dirLines.length <= 14 && dirLines.every((l) => l.reason === reason && /mkdir -p data\/cams\/in data\/tg data\/cardata\/in bmw-keys && sudo chown -R 1000:1000 data bmw-keys/.test(l.msg)),
            '3 ... said once a minute, with the reason and the owner\'s command', [dirLines.length, dirLines[0]]);
        mend();
        await s.run(2 * MIN, () => s.status().state === 'ready');
        s.clk.base = 3;
        await s.run(10000);
        ok(s.status().state === 'ready' && mode(s.keys) === 0o700 && mode(path.join(s.keys, 'keep.json')) === 0o600, '3 ... and once it can be used, within a minute: ready, the folder 0700, keep.json 0600', s.status());
        await s.end();
    }
    s = await scene();
    const inside = path.join(s.data, 'keys');
    fs.mkdirSync(inside);
    await s.start({ CARDATA_KEYS: inside });
    await s.run(3 * MIN);
    ok(s.status().state === 'off' && s.status().why === 'keys_dir' && s.lines('cardata_dir', { name: 'keys' })[0].reason === 'unsafe_dir' && !fs.existsSync(path.join(inside, 'keep.json')) && s.f.reqs.length === 0,
        '3 the keys folder inside the data folder (the receiver would see it): off, keys_dir, nothing is written there', s.status());
    await s.end();

    // the data folder
    if (!IS_ROOT) {
        s = await scene();
        fs.chmodSync(s.data, 0o500);
        s.c = C.start({ env: s.env(), sink: (l) => { LOGS.push(l); s.logs.push(JSON.parse(l)); }, over: { now: s.clk.now, sleep: s.clk.sleep, auth: s.f.auth, api: s.f.api, stream: s.S.session } });
        s.clk.base = 1;
        await s.run(5 * MIN);
        const d = s.lines('cardata_dir', { name: 'data' });
        ok(!s.c.state.ready && d.length >= 5 && d.length <= 7 && d[0].reason === 'EACCES' && /sudo chown -R 1000:1000 data bmw-keys/.test(d[0].msg) && s.f.reqs.length === 0, '3 the data folder cannot be written: said once a minute with the owner\'s command, nothing else happens', [d.length, d[0]]);
        fs.chmodSync(s.data, 0o700);
        await s.run(2 * MIN, () => s.c.state.ready);
        ok(s.c.state.ready && s.status().state === 'ready', '3 ... and it starts once the folder is the container\'s', s.status());
        s.clk.base = 3;
        await s.end();
    }

    // the stream's settings
    s = await scene();
    await s.start({ RECV_BMW_STREAM_HOST: 'evil.example.com', RECV_BMW_STREAM_PORT: '99999' });
    is([s.c.state.set, s.lines('cardata_setting').map((l) => l.name)], [{ host: 'customer.streaming-cardata.bmwgroup.com', port: 9000 }, ['RECV_BMW_STREAM_HOST', 'RECV_BMW_STREAM_PORT']], '3 a bad stream host and port: the defaults, one warning each');
    await s.end();
    const hosts = [['Other.Streaming-CarData.BMWGroup.com', 'other.streaming-cardata.bmwgroup.com'], ['bmwgroup.com', null], ['bmwgroup.com.evil.example', null], ['evilbmwgroup.com', null], ['a..bmwgroup.com', null], ['-a.bmwgroup.com', null], ['user@x.bmwgroup.com', null], ['x.bmwgroup.com:9000', null], ['x.bmwgroup.com/a', null]];
    const got = [];
    for (const [h] of hosts) {
        s = await scene();
        await s.start({ RECV_BMW_STREAM_HOST: h, RECV_BMW_STREAM_PORT: '8883' });
        got.push([s.c.state.set.host === 'customer.streaming-cardata.bmwgroup.com' ? null : s.c.state.set.host, s.c.state.set.port, s.lines('cardata_setting').length]);
        await s.end();
    }
    is(got, hosts.map((x) => [x[1], 8883, x[1] ? 0 : 1]), '3 the stream\'s host must be a name under bmwgroup.com (the ID token goes there); a good port is taken');
    s = await scene();
    await s.start({ RECV_BMW_STREAM_PORT: '0' });
    const p0 = s.c.state.set.port;
    await s.end();
    s = await scene();
    await s.start({ RECV_BMW_STREAM_PORT: '8883x', RECV_BMW_STREAM_HOST: '' });
    ok(p0 === 9000 && s.c.state.set.port === 9000 && s.lines('cardata_setting').length === 1, '3 ... a port of 0 or with a letter: the default');
    await s.end();
}

/* ---------------- 4. «Подключить BMW» ---------------- */

const UA = 'catrec-cardata/0.50.0';
const oauth = (status, error) => ({ status, json: { error, error_description: CN.secret + ' ' + error } });
const codeAnswer = (more) => ({ status: 200, json: Object.assign({ device_code: 'DEVICE-canary-0009', user_code: 'CNRY-0009', verification_uri: F.LINK, verification_uri_complete: F.LINK + '?user_code=CNRY-0009', expires_in: 300, interval: 5 }, more || {}) });
const tokenAnswer = (more) => ({ status: 200, json: Object.assign({ access_token: 'ACCESS-canary-g9-xxxxxxxx', refresh_token: 'REFRESH-canary-g9-xxxxxxxx', id_token: 'IDTOKEN-canary-g9-xxxxxxxx', gcid: GCID, token_type: 'Bearer', expires_in: 3600, scope: F.SCOPE }, more || {}) });
const gaps = (list) => list.slice(1).map((x, i) => (x.at - list[i].at) / 1000);

async function checkConnect() {
    let s = await scene();
    await s.start();
    ok(s.status().state === 'ready' && s.status().why === null && s.f.reqs.length === 0, '4 a first start: ready, nothing asked', s.status());
    s.hold.code_saved = true;
    s.press('connect');
    await s.run(10000, () => s.reached.code_saved === 1);
    const code = s.f.of('code')[0] || { form: {}, headers: {} }, k0 = s.keep();
    ok(s.reached.code_saved === 1 && k0.pend && k0.pend.device === 'DEVICE-canary-0001' && k0.pend.user === 'CNRY-0001' && /^[A-Za-z0-9_-]{43}$/.test(k0.pend.verifier) && k0.applied.connect_n === 1,
        '4 «Подключить BMW»: BMW\'s code and our verifier are on the disk ...', k0.pend);
    ok(s.status().state === 'ready' && s.status().code === null, '4 ... before the status shows anything of it', s.status());
    is([code.method, code.path, Object.keys(code.form).sort().join(), code.form.client_id, code.form.response_type, code.form.scope, code.form.code_challenge_method, /^[A-Za-z0-9_-]{43}$/.test(code.form.code_challenge)],
        ['POST', '/gcdm/oauth/device/code', 'client_id,code_challenge,code_challenge_method,response_type,scope', CLIENT, 'device_code', 'authenticate_user openid cardata:api:read cardata:streaming:read', 'S256', true],
        '4 the request for a code, word for word');
    is([code.headers['content-type'], code.headers.accept, code.headers['user-agent'], code.headers.authorization, code.headers['x-version']], ['application/x-www-form-urlencoded', 'application/json', UA, undefined, undefined], '4 ... its headers: a form, our agent, nothing else of ours');
    ok(k0.cid === crypto.createHash('sha256').update(CLIENT).digest('hex').slice(0, 16) && JSON.stringify(k0).indexOf(CLIENT) < 0, '4 ... keep.json remembers the Client ID by 16 hex of its sha256, never itself');
    s.free('code_saved');
    await s.till((v) => v.state === 'wait', 10000);
    let st = s.status();
    is([st.state, st.why, st.code, st.applied.connect_n], ['wait', null, { user: 'CNRY-0001', link: F.LINK + '?user_code=CNRY-0001', exp: code.at + 300000 }, 1], '4 then the status: wait, the code, BMW\'s link, when it runs out');
    s.snap();
    // the token address while he has not approved
    s.f.next('token', oauth(400, 'authorization_pending'), oauth(400, 'authorization_pending'), oauth(400, 'slow_down'), { status: 500, json: { error: 'server_error', error_description: CN.secret } }, 'drop', oauth(400, 'authorization_pending'));
    await s.run(3 * MIN, () => s.f.count('token') >= 7);
    const asks = s.f.of('token'), g = gaps(asks);
    is([asks[0].method, asks[0].path, Object.keys(asks[0].form).sort().join(), asks[0].form.grant_type, asks[0].form.client_id, asks[0].form.device_code, asks[0].headers['content-type'], asks[0].headers['user-agent']],
        ['POST', '/gcdm/oauth/token', 'client_id,code_verifier,device_code,grant_type', 'urn:ietf:params:oauth:grant-type:device_code', CLIENT, 'DEVICE-canary-0001', 'application/x-www-form-urlencoded', UA], '4 the request for the tokens, word for word');
    ok(F.s256(asks[0].form.code_verifier) === code.form.code_challenge && asks[0].form.code_verifier === k0.pend.verifier, '4 ... PKCE: the challenge of the first request is the S256 of the verifier sent now');
    ok(asks[0].at - code.at >= 5000 && asks[0].at - code.at < 8000, '4 ... the first one an interval after the code', asks[0].at - code.at);
    ok(g[0] >= 5 && g[0] < 8 && g[1] >= 5 && g[1] < 8, '4 authorization_pending: again after BMW\'s interval', g);
    ok(g[2] >= 10 && g[2] < 13, '4 slow_down: five seconds more', g);
    ok(g[3] >= 15 && g[3] < 18 && g[4] >= 15 && g[4] < 18 && g[5] >= 10 && g[5] < 13, '4 a 500 and a cut line in between: again after 15 s, still waiting; then the interval again', g);
    ok(s.status().state === 'wait' && s.keep().pend.every_s === 10, '4 ... still waiting, the slower interval is kept', s.keep().pend);
    ok(!s.lines('cardata_auth').some((l) => l.why === 'authorization_pending' || l.why === 'slow_down'), '4 ... «pending» is not logged');
    // a restart in the middle goes on with the same code
    await s.stop();
    const before = s.f.count('code');
    await s.start();
    st = s.status();
    ok(st.state === 'wait' && st.code.user === 'CNRY-0001' && st.code.exp === code.at + 300000 && s.f.count('code') === before, '4 a restart in the middle: the same code goes on, none is asked for', st);
    const n0 = s.f.count('token');
    await s.run(30000, () => s.f.count('token') > n0);
    const again = s.f.of('token')[n0];
    ok(again && again.form.device_code === 'DEVICE-canary-0001' && again.form.code_verifier === k0.pend.verifier, '4 ... the token address is asked with the same device code and verifier');
    s.hold.tokens_answered = true;
    s.f.approve();
    await s.run(MIN, () => s.reached.tokens_answered === 1);
    ok(s.reached.tokens_answered === 1 && s.keep().tok === null && s.keep().pend !== null && s.status().state === 'wait', '4 he approves: until the tokens are written the disk still has the code');
    s.free('tokens_answered');
    await s.till((v) => v.state === 'on', 10000);
    const k1 = s.keep(), tokAt = s.f.of('token').slice(-1)[0].at;
    is([k1.tok.access, k1.tok.refresh, k1.tok.id, k1.tok.gcid, k1.tok.got, k1.tok.exp, k1.tok.api, k1.tok.stream, k1.pend, k1.lost],
        ['ACCESS-canary-g1-xxxxxxxx', 'REFRESH-canary-g1-xxxxxxxx', 'IDTOKEN-canary-g1-xxxxxxxx', GCID, tokAt, tokAt + 3600000, true, true, null, false], '4 the tokens in one write: the set, when it came, when it runs out, what it may do; the code is gone');
    ok(s.status().code === null && s.status().state === 'on', '4 ... the status: on, no code any more', s.status());
    // the button while connected
    const codes1 = s.f.count('code');
    await s.till((v) => v.api.ok !== null, 2 * MIN);
    s.press('connect');
    await s.run(10000);
    ok(s.status().applied.connect_n === 2 && s.status().state === 'on' && s.f.count('code') === codes1 && s.lines('cardata_ctl', { kind: 'connect', result: 'skip' }).length === 1, '4 the button while connected: marked, nothing asked');
    // another Client ID at a start
    await s.stop();
    const reqs0 = s.f.reqs.length;
    await s.start({ RECV_BMW_CLIENT_ID: 'other-client-canary-0002' });
    await s.run(10 * MIN);
    const k2 = s.keep();
    ok(s.status().state === 'ready' && s.status().why === 'changed' && k2.tok === null && k2.car === null && k2.box === null && k2.lost === false && k2.lost_n === 0, '4 another Client ID at a start: the old login is dropped, ready, changed', [s.status(), k2.tok]);
    ok(s.f.reqs.length === reqs0 && JSON.stringify(s.state().f) === '{}', '4 ... no request, and nothing of the old car is shown');
    s.press('connect');
    await s.run(10000);
    ok(s.f.of('code').slice(-1)[0].form.client_id === 'other-client-canary-0002' && s.status().state === 'ready' && s.status().why === 'refused', '4 ... the next code is asked for with the new one (BMW refuses: refused)', s.status());
    ok(s.lines('cardata_auth', { kind: 'code', result: 'refused' }).slice(-1)[0].why === 'invalid_client', '4 ... the log has OAuth\'s word and nothing of its text');
    await s.end();

    // how the waiting ends
    const ends = [
        ['expired_token', (x) => x.f.next('token', oauth(400, 'expired_token')), 'expired'],
        ['he declines at BMW', (x) => x.f.decline(), 'denied'],
        ['another refusal (invalid_request)', (x) => x.f.next('token', oauth(400, 'invalid_request')), 'refused'],
        ['a 200 that does not fit', (x) => x.f.next('token', { status: 200, json: { access_token: 'short' } }), 'net']
    ];
    for (const [name, make, why] of ends) {
        s = await scene();
        await s.start();
        s.press('connect');
        await s.till((v) => v.state === 'wait', 10000);
        make(s);
        await s.till((v) => v.state === 'ready', MIN);
        const n = s.f.count('token');
        await s.run(2 * MIN);
        ok(s.status().state === 'ready' && s.status().why === why && s.keep().pend === null && s.keep().tok === null && s.f.count('token') === n, '4 ' + name + ': ready, ' + why + ', the code is forgotten, nothing more is asked', s.status());
        await s.end();
    }
    // a page without a word of OAuth's, or a word for «not now», is no refusal: the code stays good
    s = await scene();
    await s.start();
    s.press('connect');
    await s.till((v) => v.state === 'wait', 10000);
    const n403 = s.f.count('token');
    s.f.next('token', { status: 403, json: { message: CN.secret } }, { status: 404, raw: '<html>' + CN.secret + '</html>' }, oauth(400, 'temporarily_unavailable'));
    await s.run(2 * MIN, () => s.f.count('token') >= n403 + 3);
    await s.run(1000);
    ok(s.status().state === 'wait' && s.keep().pend !== null, '4 a 403 without a word, a page, «temporarily_unavailable»: it goes on waiting for him', s.status());
    s.f.approve();
    await s.till((v) => v.state === 'on', MIN);
    ok(s.status().state === 'on' && s.f.count('code') === 1, '4 ... and his approval of the same code connects', [s.status().state, s.f.count('code')]);
    await s.end();
    s = await scene();
    await s.start();
    s.press('connect');
    await s.till((v) => v.state === 'wait', 10000);
    const exp = s.status().code.exp;
    await s.till((v) => v.state === 'ready', 10 * MIN);
    const lastAsk = s.f.of('token').slice(-1)[0].at;
    ok(s.status().why === 'expired' && s.clk.now() >= exp && s.clk.now() < exp + 4000 && lastAsk < exp && s.f.count('token') >= 45 && s.f.count('token') <= 60 && s.keep().pend === null,
        '4 the time runs out: asked every 5 s until then (' + s.f.count('token') + ' times), then ready, expired', [s.status().why, s.f.count('token'), s.clk.now() - exp]);
    await s.end();

    // BMW's link
    const evil = 'https://customer.bmwgroup.com.evil.example/oneid/link';
    const links = [
        [{}, F.LINK + '?user_code=CNRY-0009'],
        [{ verification_uri_complete: evil, verification_uri: evil }, null],
        [{ verification_uri_complete: F.LINK + '?client=' + CLIENT, verification_uri: undefined }, null],
        [{ verification_uri_complete: F.LINK + '?device_code=DEVICE-canary-0009', verification_uri: undefined }, null],
        [{ verification_uri_complete: F.LINK + '?device_code=DEVICE-canary-0009' }, F.LINK],
        [{ verification_uri_complete: undefined }, F.LINK],
        [{ verification_uri_complete: 'javascript:alert(1)', verification_uri: 'http://customer.bmwgroup.com/oneid/link' }, null],
        [{ verification_uri_complete: 'https://customer.bmwgroup.com:8443/oneid/link', verification_uri: 'https://user@customer.bmwgroup.com/oneid/link' }, null],
        [{ verification_uri_complete: F.LINK + '#x', verification_uri: F.LINK + '?a=<b>' }, null],
        [{ verification_uri_complete: F.LINK + '/' + 'a'.repeat(400), verification_uri: 7 }, null],
        [{ verification_uri_complete: 'https://evil.example/?x=bmwgroup.com', verification_uri: 'https://bmwgroup.com' }, 'https://bmwgroup.com'],
        [{ verification_uri_complete: 'https://login.bmwgroup.com/a/b?c=d&e=f', verification_uri: evil }, 'https://login.bmwgroup.com/a/b?c=d&e=f']
    ];
    const gotLinks = [], noLink = [];
    for (const [more] of links) {
        s = await scene();
        await s.start();
        s.f.next('code', codeAnswer(more));
        s.press('connect');
        await s.till((v) => v.state === 'wait', 10000);
        gotLinks.push(s.status().state === 'wait' ? s.status().code.link : 'no code');
        noLink.push(s.lines('cardata_auth', { kind: 'code', result: 'ok' }).map((l) => l.why).join());
        await s.end();
    }
    is(gotLinks, links.map((x) => x[1]), '4 BMW\'s link: only https under bmwgroup.com, without a port, a user or a fragment, and never one that holds the Client ID or the device code; else the plain one, else none');
    is(noLink, links.map((x) => (x[1] === null ? 'no_link' : '')), '4 ... a code without a link is said in the log (no_link)');
    // an answer that is not taken
    const shapes = [
        ['a user code with a tag in it', codeAnswer({ user_code: '<b>CNRY</b>' }), 'net', 'shape'], ['a code that lives 10 s', codeAnswer({ expires_in: 10 }), 'net', 'shape'], ['an interval of 0', codeAnswer({ interval: 0 }), 'net', 'shape'],
        ['a device code with a blank', codeAnswer({ device_code: 'DEVICE canary 0009' }), 'net', 'shape'], ['no device code', codeAnswer({ device_code: undefined }), 'net', 'shape'], ['a list', { status: 200, json: [codeAnswer().json] }, 'net', 'shape'],
        ['a page', 'html', 'net', 'shape'], ['a 400', oauth(400, 'invalid_client'), 'refused', 'invalid_client'], ['a 403 without a word', { status: 403, json: { error: CN.secret } }, 'refused', null],
        ['a 500', { status: 500, json: { error: 'server_error' } }, 'net', null], ['a 429', { status: 429, json: {}, headers: { 'retry-after': '5' } }, 'net', null], ['a cut line', 'drop', 'net', null], ['a redirect', { redirect: true }, 'net', null]
    ];
    const gotShapes = [];
    for (const [, answer] of shapes) {
        s = await scene();
        await s.start();
        s.f.next('code', answer);
        s.press('connect');
        await s.run(10000, () => s.status().why !== null);
        await s.run(MIN);
        const l = s.lines('cardata_auth', { kind: 'code' }).slice(-1)[0] || {};
        gotShapes.push([s.status().state, s.status().why, l.why === undefined ? null : l.why, s.keep().pend, s.f.count('code'), s.f.reqs.filter((r) => r.on === 'other').length].join());
        await s.end();
    }
    is(gotShapes, shapes.map((x) => ['ready', x[2], x[3], null, 1, 0].join()), '4 a code answer that does not fit, a refusal, no answer, a redirect: ready with its word, nothing kept, not asked again by itself (' + shapes.map((x) => x[0]).join('; ') + ')');
    const tokens = [
        ['a line break in a token', tokenAnswer({ access_token: 'ACCESS-canary-g9\r\nX-Evil: 1' })], ['a blank in the ID token', tokenAnswer({ id_token: 'IDTOKEN canary g9 xxxxxxxx' })], ['a slash in the account id', tokenAnswer({ gcid: 'gcid/canary+#' })],
        ['no refresh token', tokenAnswer({ refresh_token: undefined })], ['no ID token', tokenAnswer({ id_token: null })], ['a token of 15 characters', tokenAnswer({ access_token: 'ACCESS-canary-9' })], ['a page', 'html']
    ];
    const gotTokens = [];
    for (const [, answer] of tokens) {
        s = await scene();
        await s.start();
        s.press('connect');
        await s.till((v) => v.state === 'wait', 10000);
        s.f.next('token', answer);
        await s.till((v) => v.state === 'ready', MIN);
        await s.run(2 * MIN);
        gotTokens.push([s.status().why, s.keep().tok, s.keep().pend, s.f.reqs.filter((r) => r.on === 'api').length, (s.lines('cardata_auth', { kind: 'token' }).slice(-1)[0] || {}).why].join());
        await s.end();
    }
    is(gotTokens, tokens.map(() => ['net', null, null, 0, 'shape'].join()), '4 tokens that do not fit are not taken: ' + tokens.map((x) => x[0]).join('; '));
    for (const [more, life, api, stream, name] of [[{ expires_in: 7200 }, 3600, true, true, 'a life of two hours counts as one'], [{ expires_in: 600, scope: undefined }, 600, true, true, 'no scope at all: both'], [{ scope: 'openid cardata:api:read' }, 3600, true, false, 'a scope without the stream'],
        [{ scope: 'authenticate_user openid', expires_in: 'soon' }, 3600, false, false, 'a scope without CarData; a life that is no number: an hour']]) {
        s = await scene();
        await s.start();
        s.press('connect');
        await s.till((v) => v.state === 'wait', 10000);
        s.f.next('token', tokenAnswer(more));
        await s.till((v) => v.state === 'on', MIN);
        const tk = s.keep().tok || {};
        is([tk.exp - tk.got, tk.api, tk.stream], [life * 1000, api, stream], '4 tokens: ' + name);
        await s.end();
    }

    // too many codes
    s = await scene();
    await s.start();
    s.f.next('code', oauth(400, 'invalid_client'), oauth(400, 'invalid_client'), oauth(400, 'invalid_client'), oauth(400, 'invalid_client'), oauth(400, 'invalid_client'), oauth(400, 'invalid_client'));
    const whys = [];
    for (let i = 0; i < 7; i++) { s.press('connect'); await s.run(30000); whys.push(s.status().why); }
    ok(whys.join() === 'refused,refused,refused,refused,refused,refused,often' && s.f.count('code') === 6 && s.status().applied.connect_n === 7, '4 seven codes in an hour: the seventh is not asked for (often)', [whys, s.f.count('code')]);
    await s.run(HOUR);
    s.press('connect');
    await s.till((v) => v.state === 'wait', 10000);
    s.press('disconnect');
    await s.till((v) => v.state === 'ready', 10000);
    s.press('connect');
    await s.run(6000);
    ok(s.status().state === 'ready' && s.status().why === 'often' && s.f.count('code') === 7, '4 ... an hour later one is given; a second one within 20 s is not', [s.status(), s.f.count('code')]);
    await s.run(20000);
    s.press('connect');
    await s.till((v) => v.state === 'wait', 10000);
    ok(s.status().state === 'wait' && s.f.count('code') === 8, '4 ... and after 20 s it is');
    await s.end();
}

/* ---------------- 5. the start-up calls ---------------- */

/** Of the API; the one question of what car it is has its own section (13). */
const apiOf = (s) => s.f.reqs.filter((r) => r.on === 'api' && r.route !== 'basic').map((r) => r.route);
const box = (id, name, state) => ({ containerId: id, name, purpose: 'made up', state: state || 'ACTIVE', created: iso(T0 - DAY), technicalDescriptors: K.LIST.slice() });
const exve = (status, id) => ({ status, json: { exveErrorId: id, exveErrorRef: 'ref', exveErrorMsg: CN.secret + ' quotes the request', exveNote: CN.secret } });

async function checkSetup() {
    let s = await scene();
    await s.start();
    await s.connect();
    is(apiOf(s), ['mappings', 'containers', 'create', 'poll'], '5 the first connect: the car, the list of containers, ours made, the first poll: three start-up requests');
    const m = s.f.of('mappings')[0], cr = s.f.of('create')[0], ls = s.f.of('containers')[0];
    is([m.method, m.path, m.body, ls.method, ls.path, ls.body, cr.method, cr.path], ['GET', '/customers/vehicles/mappings', '', 'GET', '/customers/containers', '', 'POST', '/customers/containers'], '5 ... their methods and paths');
    is([m.headers.authorization, m.headers['x-version'], m.headers.accept, m.headers['accept-encoding'], m.headers['user-agent'], cr.headers['content-type'], cr.headers.authorization],
        ['Bearer ACCESS-canary-g1-xxxxxxxx', 'v1', 'application/json', 'identity', UA, 'application/json', 'Bearer ACCESS-canary-g1-xxxxxxxx'], '5 ... their headers: the access token, x-version v1, our agent');
    is(cr.json, { name: 'catrec-state-1', purpose: 'the car between trips (own server)', technicalDescriptors: K.LIST }, '5 ... the container of keys asks for exactly our 31 names');
    ok(m.at < ls.at && ls.at < cr.at && cr.at < s.f.of('poll')[0].at, '5 ... one request a pass of the work loop', [m.at, ls.at, cr.at].map((x) => x - T0));
    is([s.keep().car, s.keep().box, s.keep().setup.why], [{ vin: VIN, gcid: GCID }, { id: 'BOX-canary-0001', keys: 1 }, null], '5 ... the VIN and the container\'s id are in keep.json');
    await s.stop();
    await s.start();
    await s.run(30 * MIN);
    is(apiOf(s), ['mappings', 'containers', 'create', 'poll'], '5 a restart: none of them again (and no poll before its time)');
    await s.end();

    // the car
    const cars = [
        ['one object, as BMW\'s description has it', { vin: VIN, mappedSince: iso(T0 - 300 * DAY), mappingType: 'PRIMARY' }, null],
        ['the same car twice', [{ vin: VIN, mappingType: 'PRIMARY' }, { vin: VIN, mappingType: 'PRIMARY' }, { vin: 'WBA0CANARY0000025', mappingType: 'SECONDARY' }], null],
        ['none', [], 'no_car'], ['SECONDARY only', [{ vin: VIN, mappingType: 'SECONDARY' }], 'no_car'], ['a VIN of 16 characters', [{ vin: VIN.slice(1), mappingType: 'PRIMARY' }], 'no_car'],
        ['a VIN with an I in it', [{ vin: 'WBAICANARY0000017', mappingType: 'PRIMARY' }], 'no_car'], ['two PRIMARY', [{ vin: VIN, mappingType: 'PRIMARY' }, { vin: 'WBA0CANARY0000025', mappingType: 'PRIMARY' }], 'many'],
        ['the car as the 21st of a list', Array.from({ length: 20 }, () => ({ vin: 'x', mappingType: 'SECONDARY' })).concat([{ vin: VIN, mappingType: 'PRIMARY' }]), 'no_car']
    ];
    for (const [name, answer, why] of cars) {
        s = await scene();
        s.f.mappings = answer;
        await s.start({}, name === 'none' ? { workEveryMs: 20000 } : {});
        s.press('connect');
        await s.till((v) => v.state === 'wait', MIN);
        s.f.approve();
        if (!why) {
            await s.till((v) => v.state === 'on' && v.api.ok !== null, 3 * MIN);
            ok(s.keep().car && s.keep().car.vin === VIN && s.status().why === null, '5 the car, ' + name + ': taken', s.status());
            await s.end();
            continue;
        }
        await s.till((v) => v.state === 'on' && v.why === why, 5 * MIN);
        const t1 = s.f.of('mappings')[0].at;
        ok(s.status().why === why && s.keep().car === null && s.status().api.next === t1 + 6 * HOUR && apiOf(s).join() === 'mappings', '5 the car, ' + name + ': ' + why + ', no data, asked again in six hours', s.status());
        if (name !== 'none') { await s.end(); continue; }
        await s.run(6 * HOUR + 2 * s.work);
        ok(apiOf(s).join() === 'mappings,mappings' && s.f.of('mappings')[1].at - t1 >= 6 * HOUR && s.f.of('mappings')[1].at - t1 < 6 * HOUR + 2 * s.work, '5 ... and it is', apiOf(s));
        s.press('refresh');
        await s.run(2 * s.work);
        ok(apiOf(s).join() === 'mappings,mappings,mappings', '5 ... «Обновить» asks at once');
        s.f.mappings = null;
        s.press('refresh');
        await s.till((v) => v.why === null && v.api.ok !== null, 5 * MIN);
        ok(s.keep().car && s.keep().car.vin === VIN && s.status().why === null && apiOf(s).slice(3).join() === 'mappings,containers,create,poll', '5 ... once BMW shows the one car, the rest follows', apiOf(s));
        await s.end();
    }

    // our container of keys
    s = await scene();
    s.f.containers.push(box('BOX-canary-0050', 'catrec-state-0'), box('BOX-canary-0051', 'catrec-probe'), box('BOX-canary-0052', 'another app'), box('BOX-canary-0053', 'catrec-state-1', 'DELETED'), box('BOX-canary-0054', 'catrec-state-01'),
        box('BOX-canary-0055', 'catrec-state-1x'), box('BOX-canary-0056', 'xcatrec-state-1'), box('BOX canary', 'catrec-state-1'), box('BOX-canary-0077', 'catrec-state-1'), box('BOX-canary-0078', 'catrec-state-1'));
    await s.start();
    await s.connect();
    await s.run(10000);
    ok(s.keep().box.id === 'BOX-canary-0077' && s.f.count('create') === 0, '5 a container found by its exact name is used and none is made (not one marked DELETED, not one with an id that cannot be one)', [s.keep().box, apiOf(s)]);
    is([s.f.deleted, s.f.containers.map((c) => c.containerId).sort()], [['BOX-canary-0050'], ['BOX canary', 'BOX-canary-0051', 'BOX-canary-0052', 'BOX-canary-0053', 'BOX-canary-0054', 'BOX-canary-0055', 'BOX-canary-0056', 'BOX-canary-0077', 'BOX-canary-0078']],
        '5 ... the one of version 0 is deleted; catrec-probe, a stranger\'s and every other name are untouched');
    is(apiOf(s), ['mappings', 'containers', 'delete', 'poll'], '5 ... in this order: the old one goes before the first poll');
    await s.end();
    s = await scene();
    s.f.containers.push(box('BOX-canary-0060', 'catrec-state-0'), box('BOX-canary-0062', 'catrec-state-2'), box('BOX-canary-0063', 'catrec-state-3'));
    await s.start();
    await s.connect();
    await s.run(10000);
    ok(s.f.deleted.length === 2 && s.f.count('create') === 1 && s.keep().box.id === 'BOX-canary-0001', '5 three of other versions: at most two are deleted a set-up, ours is made', [s.f.deleted, s.keep().box]);
    await s.end();
    s = await scene();
    for (let i = 0; i < 50; i++) s.f.containers.push(box('BOX-canary-1' + String(i).padStart(3, '0'), 'app-' + i, 'DELETED'));
    s.f.containers.push(box('BOX-canary-0099', 'catrec-state-1'));
    await s.start();
    await s.connect();
    ok(s.keep().box.id === 'BOX-canary-0001' && s.f.count('create') === 1, '5 a list of 51: only 50 are looked at');
    await s.end();

    // «none» in BMW's other words, a bare list; what is none of these makes nothing
    const lists = [];
    for (const [body, more] of [[{ status: 200, json: [] }, 0], [{ status: 200, json: {} }, 0], [{ status: 200, json: { containers: null } }, 0], [{ status: 204 }, 0], [{ status: 200, json: [box('BOX-canary-0077', 'catrec-state-1')] }, 1], [{ status: 200, json: { items: [] } }, 0], [{ status: 200, json: { containers: 'x' } }, 0]]) {
        s = await scene();
        if (more) s.f.containers.push(box('BOX-canary-0077', 'catrec-state-1'));
        s.f.next('containers', body);
        await s.start();
        await s.connect();
        lists.push([apiOf(s).join(), (s.keep().box || {}).id || null, s.status().why]);
        await s.end();
    }
    const MADE = ['mappings,containers,create,poll', 'BOX-canary-0001', null], NOT = ['mappings,containers,containers,create,poll', 'BOX-canary-0001', null];
    is(lists, [MADE, MADE, MADE, MADE, ['mappings,containers,poll', 'BOX-canary-0077', null], NOT, NOT], '5 no container said as [], {}, null or a 204: ours is made; a bare list with ours: used; another object: nothing is made of that answer, the list is asked for again');
    // BMW's ten containers are taken
    s = await scene();
    s.f.next('create', exve(400, 'CU-124'));
    await s.start({}, { workEveryMs: 20000 });
    s.press('connect');
    await s.till((v) => v.state === 'wait', MIN);
    s.f.approve();
    await s.till((v) => v.why === 'full', 5 * MIN);
    const tFull = s.f.of('create')[0].at;
    ok(s.status().why === 'full' && s.keep().box === null && s.status().api.next === tFull + 6 * HOUR && s.lines('cardata_api', { kind: 'create' })[0].code === 'CU-124', '5 CU-124: full, again in six hours; the log has BMW\'s id and nothing of its text', s.status());
    await s.run(HOUR);
    ok(apiOf(s).join() === 'mappings,containers,create', '5 ... nothing meanwhile');
    s.press('refresh');
    await s.till((v) => v.why === null && v.api.ok !== null, 5 * MIN);
    is(apiOf(s), ['mappings', 'containers', 'create', 'containers', 'create', 'poll'], '5 ... «Обновить»: the list again first, then ours is made');
    await s.end();

    // a kill between BMW's answer and our write: found again by its name, never made twice
    s = await scene();
    await s.start();
    s.hold.create_answered = true;
    s.press('connect');
    await s.till((v) => v.state === 'wait', MIN);
    s.f.approve();
    await s.run(MIN, () => s.reached.create_answered === 1);
    ok(s.reached.create_answered === 1 && s.f.containers.length === 1 && s.keep().box === null && s.keep().calls.length === 3, '5 a kill between BMW\'s answer and our write: the container is at BMW, not in keep.json; the three counts are', [s.keep().box, s.keep().calls]);
    await s.kill();
    await s.start();
    await s.till((v) => v.api.ok !== null, MIN);
    ok(s.f.count('create') === 1 && s.f.containers.length === 1 && s.keep().box.id === 'BOX-canary-0001' && apiOf(s).join() === 'mappings,containers,create,containers,poll', '5 ... the next start lists and takes it: never made twice', apiOf(s));
    await s.end();

    // a call without a verdict, a refusal
    s = await scene();
    s.f.next('mappings', { status: 500, json: { exveErrorId: 'CU-500', exveErrorMsg: CN.secret } }, 'drop', 'html', { status: 200, json: 'text' }, { redirect: true });
    await s.start();
    s.press('connect');
    await s.till((v) => v.state === 'wait', MIN);
    s.f.approve();
    await s.till((v) => v.state === 'on' && v.why === 'net', MIN);
    ok(s.status().why === 'net' && s.status().api.next === s.f.of('mappings')[0].at + MIN, '5 a start-up call without a verdict: net, again in a minute', s.status());
    await s.till((v) => v.api.ok !== null, HOUR);
    const gm = gaps(s.f.of('mappings')).map((x) => Math.round(x / 60));
    ok(gm.join() === '1,2,4,8,16' && s.keep().setup.fails === 0 && s.f.reqs.filter((r) => r.on === 'other').length === 0, '5 ... then 2, 4, 8, 16 minutes (a 500, a cut line, a page, another shape, a redirect that is not followed); then it goes on', gm);
    await s.end();
    s = await scene();
    s.f.next('mappings', exve(403, 'CU-103'), exve(403, 'CU-103'));
    await s.start({}, { workEveryMs: 20000 });
    s.press('connect');
    await s.till((v) => v.state === 'wait', MIN);
    s.f.approve();
    await s.till((v) => v.state === 'on' && v.why === 'denied', 5 * MIN);
    const d0 = s.f.of('mappings')[0].at;
    ok(s.status().api.next === d0 + HOUR && s.keep().setup.denied === 1, '5 a start-up call refused (403): denied, again in an hour', s.status());
    await s.till((v) => v.api.ok !== null, 4 * HOUR);
    is(gaps(s.f.of('mappings')).map((x) => Math.round(x / 60)), [60, 120], '5 ... then two hours; a good poll ends the count');
    ok(s.keep().setup.denied === 0 && s.status().why === null, '5 ... and the word', s.status());
    await s.end();
}

/* ---------------- 6. the polls and the quota, through the real loop ---------------- */

const pollsOf = (s) => s.f.of('poll');
const classes = (s) => (s.keep().calls || []).map((e) => e[1]).join('');
/** The most requests in any 24 hours that really passed, of those that pick() takes. */
function mostInDay(reqs, pick) {
    const ts = reqs.filter(pick).map((r) => r.at).sort((a, b) => a - b);
    let most = 0;
    for (let i = 0, j = 0; i < ts.length; i++) { while (ts[i] - ts[j] >= DAY) j++; most = Math.max(most, i - j + 1); }
    return most;
}
const seeded = (seed) => { let x = seed >>> 0; return () => { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; return x / 4294967296; }; };

async function checkPolls() {
    let s = await scene();
    await s.start();
    await s.connect();
    const p0 = pollsOf(s)[0], tCar = T0 - 2 * HOUR;
    is([p0.method, p0.path, p0.body, p0.headers.authorization, p0.headers['x-version'], p0.headers.accept, p0.headers['accept-encoding'], p0.headers['user-agent'], p0.headers['content-length'], p0.headers['transfer-encoding'], p0.headers['content-type'], p0.headers.cookie],
        ['GET', '/customers/vehicles/' + VIN + '/telematicData?containerId=BOX-canary-0001', '', 'Bearer ACCESS-canary-g1-xxxxxxxx', 'v1', 'application/json', 'identity', UA, undefined, undefined, undefined, undefined],
        '6 the poll, word for word: the path, the access token, x-version v1, no body');
    const st0 = s.state(), val = (n) => (st0.f[n] ? st0.f[n].v : undefined);
    is([st0.v, st0.polled, Object.keys(st0.f).length, Object.keys(st0.f).every((n) => st0.f[n].t === tCar)], [1, p0.at, 28, true], '6 what it brought is state.json: the time the request left, 28 fields (this car says nothing of moving, ignition, engine), each with BMW\'s time');
    is(['lock', 'door_fd', 'win_rp', 'boot', 'hood', 'fuel_l', 'fuel_pct', 'range_km', 'odo_km', 'tyre_fl', 'tyre_rr', 'tyre_fl_t', 'tyre_rr_t', 'volt', 'service_km', 'service_ym', 'dtc_n', 'moving'].map(val),
        ['locked', 'closed', 'closed', 'closed', 'closed', 33, 61, 410, 58210, 2.3, 2.5, 2.4, 2.6, 12.61, 8200, 202704, 3, undefined], '6 ... the values, in our units');
    is([val('cbs'), s.lines('cardata_seen').filter((l) => l.name === 'cbs').map((l) => [l.name, l.via, l.detail])], [CBS_KEPT, [['cbs', undefined, '4711']]], '6 ... BMW\'s services one by one; a service no row is for: its number in the log, no word of it');
    let st = s.status();
    is([st.state, st.why, st.api.ok, st.api.try, st.api.next, st.api.every_s, st.api.used, st.api.hand, st.api.rest], ['on', null, p0.at, p0.at, p0.at + 36 * MIN, 2160, 4, 3, null], '6 the status: when it was asked and answered, the next one in 36 minutes, four requests so far');
    is([classes(s), s.keep().poll.ok, s.keep().poll.try, s.keep().poll.fails], ['sssp', p0.at, p0.at, 0], '6 the ledger: three start-up calls and a poll');
    await s.run(110 * MIN);
    is(gaps(pollsOf(s)), [2160, 2160, 2160], '6 the pace: one every 36 minutes');
    // a restart, a kill: no poll before its time
    const last = pollsOf(s).slice(-1)[0].at;
    await s.stop();
    await s.start();
    await s.run(20 * MIN);
    ok(pollsOf(s).length === 4 && apiOf(s).length === 7, '6 a restart: no poll before its time, no API request at the start', apiOf(s));
    await s.run(20 * MIN);
    ok(pollsOf(s).length === 5 && pollsOf(s)[4].at === last + 36 * MIN, '6 ... the next one 36 minutes after the last, whatever the restart', pollsOf(s).slice(-1)[0].at - last);
    s.hold.call_counted = true;
    await s.run(40 * MIN, () => s.reached.call_counted >= 1);
    const kc = s.keep(), tCount = s.clk.now();
    ok(s.reached.call_counted === 1 && pollsOf(s).length === 5 && kc.calls.slice(-1)[0][0] === tCount && kc.calls.slice(-1)[0][1] === 'p' && kc.poll.try === tCount && kc.poll.ok < tCount,
        '6 the count and the time of the try are on the disk before the request leaves', [kc.calls.slice(-1)[0], kc.poll]);
    await s.kill();
    s.hold.call_counted = false;
    await s.start();
    await s.run(30 * MIN);
    ok(pollsOf(s).length === 5 && s.keep().calls.length === kc.calls.length, '6 a kill at that moment: the count stays, the request is not made up for at the start');
    await s.run(10 * MIN);
    ok(pollsOf(s).length === 6 && pollsOf(s)[5].at === tCount + 36 * MIN, '6 ... the next poll comes 36 minutes after the try that was counted', pollsOf(s).length);
    // an error does not take the count back
    s.f.next('poll', { status: 500, json: { exveErrorId: 'CU-500', exveErrorMsg: CN.secret } });
    const n1 = s.keep().calls.length;
    await s.run(36 * MIN + 4000);
    ok(pollsOf(s).length === 7 && s.keep().calls.length === n1 + 1 && s.keep().poll.fails === 1, '6 a poll that failed stays counted', [s.keep().calls.length, n1]);
    await s.run(6 * MIN);
    // «Обновить»
    const m0 = pollsOf(s).length;
    await s.run(3 * MIN);
    s.press('refresh');
    await s.run(4000);
    ok(pollsOf(s).length === m0 + 1 && pollsOf(s).slice(-1)[0].cls === 'm' && s.status().api.hand === 2, '6 «Обновить»: a poll at once, of its own class', [pollsOf(s).length - m0, s.status().api]);
    s.press('refresh');
    await s.run(MIN);
    ok(pollsOf(s).length === m0 + 1 && s.status().applied.refresh_n === 2 && s.status().api.hand === 2, '6 ... again within two minutes of a poll: nothing is asked, the press is spent');
    for (let i = 0; i < 8; i++) { await s.run(3 * MIN); s.press('refresh'); }
    await s.run(MIN);
    const hands = pollsOf(s).filter((r) => r.cls === 'm').length;
    ok(hands === 3 && s.status().applied.refresh_n === 10 && s.status().api.hand === 0 && classes(s).replace(/[^m]/g, '') === 'mmm', '6 «Обновить» ten times: three requests', [hands, s.status().api]);
    ok(s.lines('cardata_api', { result: 'skip', why: 'quota' }).length >= 1, '6 ... the rest is said in the log as skipped for the quota');
    // a disk that cannot take the count: no request
    if (!IS_ROOT) {
        await s.run(40 * MIN);
        const n2 = s.f.reqs.length, a2 = apiOf(s).length, warned = s.lines('cardata_file', { name: 'keep' }).length;
        fs.chmodSync(s.keys, 0o500);
        await s.run(HOUR);
        const lines = s.lines('cardata_file', { name: 'keep' }).length - warned;
        ok(s.f.reqs.length === n2, '6 keep.json cannot be written (its folder is read-only): for an hour not one request leaves, to the API or for tokens', s.f.reqs.length - n2);
        ok(lines >= 20 && lines <= 61 && s.lines('cardata_file', { name: 'keep' }).slice(-1)[0].reason === 'EACCES' && s.lines('cardata_api', { result: 'skip', why: 'disk' }).length >= 1, '6 ... said once a minute at most, with the reason', lines);
        fs.chmodSync(s.keys, 0o700);
        await s.run(10000);
        ok(apiOf(s).length === a2 + 1 && pollsOf(s).slice(-1)[0].at === s.keep().poll.try, '6 ... and the poll that was due goes as soon as it can be counted', apiOf(s).length - a2);
    }
    await s.end();

    // our own ledger has no room
    s = await scene();
    await s.start();
    await s.connect();
    await s.stop();
    const kq = s.keep(), base = s.clk.now();
    kq.calls = Array.from({ length: 44 }, (x, i) => [base - 20 * HOUR + i * 20 * MIN, 'p']);
    kq.poll.try = base - HOUR;
    fs.writeFileSync(path.join(s.keys, 'keep.json'), JSON.stringify(kq));
    const q0 = apiOf(s).length;
    await s.start();
    await s.run(HOUR);
    st = s.status();
    ok(apiOf(s).length === q0 && st.why === 'quota' && st.api.used === 44 && st.api.next === kq.calls[0][0] + DAY && st.api.hand === 3, '6 44 polls in the ledger: no regular poll, quota, the status says when the oldest leaves', st.api);
    s.press('refresh');
    await s.run(10000);
    ok(apiOf(s).length === q0 + 1 && pollsOf(s).slice(-1)[0].cls === 'm', '6 ... a press still gets its request (the three are apart from the 44)');
    await s.run(3 * HOUR + 2 * MIN);
    ok(apiOf(s).length === q0 + 2 && pollsOf(s).slice(-1)[0].at >= kq.calls[0][0] + DAY && pollsOf(s).slice(-1)[0].at < kq.calls[0][0] + DAY + 4000 && s.status().why === null, '6 ... and the regular poll goes when the oldest entry is 24 hours old', [apiOf(s).length - q0, s.status().why]);
    await s.stop();
    const k49 = s.keep(), b2 = s.clk.now();
    k49.calls = Array.from({ length: 49 }, (x, i) => [b2 - 10 * HOUR + i * MIN, i < 40 ? 'p' : 's']);
    k49.car = null;
    fs.writeFileSync(path.join(s.keys, 'keep.json'), JSON.stringify(k49));
    const q1 = apiOf(s).length;
    await s.start();
    await s.run(HOUR);
    s.press('refresh');
    await s.run(HOUR);
    ok(apiOf(s).length === q1 && s.status().why === 'quota' && s.status().api.used === 49 && s.status().api.hand === 0 && s.status().api.next === k49.calls[0][0] + DAY, '6 49 requests in the ledger: nothing leaves, not a start-up call, not a press', s.status().api);
    await s.end();

    // ten virtual days of everything, and the time that really passes
    s = await scene();
    s.f.scope = 'authenticate_user openid cardata:api:read';             // no stream here: section 9 has it
    const coarse = { workEveryMs: MIN, pulseMs: HOUR };
    await s.start({}, coarse);
    s.press('connect');
    await s.till((v) => v.state === 'wait', 5 * MIN);
    s.f.approve();
    await s.till((v) => v.state === 'on' && v.api.ok !== null, 20 * MIN);
    const rnd = seeded(20261224), did = { restarts: 0, kills: 0, errors: 0, presses: 0, bad: 0, back: 0 };
    for (let h = 0; h < 240; h++) {
        const x = rnd();
        if (h === 100 || h === 170) { s.clk.skew -= DAY; did.back++; }      // the server's clock is set a day back
        if (x < 0.05) { await s.stop(); await s.start({}, coarse); did.restarts++; }
        else if (x < 0.09) {
            const point = rnd() < 0.5 ? 'call_counted' : 'poll_answered';
            s.hold[point] = true;
            s.reached[point] = 0;
            await s.run(50 * MIN, () => s.reached[point] >= 1);
            await s.kill();
            s.hold[point] = false;
            await s.start({}, coarse);
            did.kills++;
        } else if (x < 0.25) { s.f.next('poll', rnd() < 0.5 ? { status: 503, json: {} } : 'drop'); did.errors++; }
        else if (x < 0.40) { s.press('refresh'); did.presses++; }
        else if (x < 0.50) { s.f.put(KEY.lock, rnd() < 0.5 ? 'UNLOCKED' : 'SECURED', null, s.clk.now() - MIN); did.bad++; }
        await s.run(HOUR);
    }
    const apiReqs = s.f.reqs.filter((r) => r.on === 'api');
    const worstPolls = mostInDay(apiReqs, (r) => r.cls === 'p' || r.cls === 'e'), worstAll = mostInDay(apiReqs, () => true), worstHand = mostInDay(apiReqs, (r) => r.cls === 'm');
    ok(worstPolls <= 44 && worstAll <= 49 && worstHand <= 3, '6 ten virtual days with restarts, kills at the hold points, 5xx and cut lines, presses, a car left unlocked, the clock set a day back twice: by BMW\'s own list no 24 hours with more than 44 scheduled polls, 3 presses or 49 requests',
        { worstPolls, worstAll, worstHand });
    ok(apiReqs.length > 300 && worstPolls >= 40 && did.restarts >= 5 && did.kills >= 5 && did.errors >= 20 && did.presses >= 20 && did.back === 2, '6 ... and the ten days were busy (' + apiReqs.length + ' requests, the fullest day ' + worstPolls + ' polls and ' + worstAll + ' in all; ' + JSON.stringify(did) + ')', did);
    ok(s.status().state === 'on' && s.keep().calls.length <= 64, '6 ... still connected at the end, the ledger within its 64 entries', [s.status().state, s.keep().calls.length]);
    await s.end();

    // the clock set a day ahead: a second day's polls may leave, BMW refuses, and that is a rest, not a storm
    s = await scene({ limitAfter: 42 });
    s.f.scope = 'authenticate_user openid cardata:api:read';
    await s.start({}, coarse);
    s.press('connect');
    await s.till((v) => v.state === 'wait', 5 * MIN);
    s.f.approve();
    await s.till((v) => v.state === 'on' && v.api.ok !== null, 20 * MIN);
    for (let h = 0; h < 20; h++) { if (h % 6 === 1) s.press('refresh'); await s.run(HOUR); }
    const usedBefore = s.status().api.used;
    s.clk.skew += DAY;
    await s.run(2 * MIN);
    ok(usedBefore >= 35 && s.status().api.used <= 1 && s.status().api.hand === 3, '6 the clock set a day ahead: our ledger is a day old at once (' + usedBefore + ' requests gone from it), the three presses are back');
    for (let h = 0; h < 40; h++) { if (h < 3) s.press('refresh'); await s.run(HOUR); }
    const all = s.f.reqs.filter((r) => r.on === 'api'), refused = s.lines('cardata_api', { result: 'limit' }), refusedReqs = all.filter((r) => s.f.limitAfter !== null && r.at > T0 + 20 * HOUR).length;
    ok(refused.length >= 1 && refused[0].code === 'CU-429' && mostInDay(all, () => true) <= 42 + 2 && refusedReqs > 0, '6 ... a second day\'s requests leave, BMW counts by its own day and refuses; we stop at its word: at most 2 refused in 24 hours', [mostInDay(all, () => true), refused.length]);
    ok(refused.every((l) => l.wait_s >= 3600 && l.wait_s <= 86400) && s.status().state === 'on', '6 ... each refusal is a rest of an hour to a day');
    await s.end();
    ok(!SEEN.late.length && SEEN.reqs > 500, '6 every API request of this run so far: its count was on the disk when BMW saw it (' + SEEN.reqs + ' requests)', SEEN.late.slice(0, 5));
}

/* ---------------- 7. every answer of the API ---------------- */

/** Our container after a refusal: which one it was is known, whether it is still good is not. */
const UNSURE = JSON.stringify({ id: 'BOX-canary-0001', keys: 0 });

async function checkAnswers() {
    // the client alone (bmw.js)
    const fb = await F.start({});
    const bmw = B.make({ auth: fb.auth, api: fb.api, allowLocal: true, ua: UA, timeoutMs: 4000 });
    const r401 = await bmw.call('GET', '/customers/vehicles/mappings', 'ACCESS-canary-g0-xxxxxxxx', null);
    const r400 = await bmw.form('/gcdm/oauth/token', { grant_type: 'refresh_token', refresh_token: 'REFRESH-canary-g0-xxxxxxxx', client_id: 'someone-else-0001' });
    is([r401.status, r401.json, r401.net, r401.sent, r400.status, r400.json, Object.keys(r401).sort().join()], [401, { exveErrorId: 'CU-102' }, null, true, 400, { error: 'invalid_client' }, 'json,ms,net,retryAfter,sent,status'],
        '7 the client: a result is { status, json, retryAfter, net, sent, ms }; of an error\'s body only OAuth\'s word and BMW\'s CU-nnn are kept');
    ok(JSON.stringify([r401, r400]).indexOf(CN.secret) < 0 && JSON.stringify([r401, r400]).indexOf('canary') < 0, '7 ... its text is dropped there, and no token or Client ID is in a result');
    const n0 = fb.reqs.length;
    const bad = [await bmw.call('GET', '/customers/vehicles/mappings', 'short', null), await bmw.call('GET', '/customers/vehicles/mappings', 'ACCESS-canary-g0\r\nX-Evil: 1', null), await bmw.call('GET', 'customers', 'ACCESS-canary-g0-xxxxxxxx', null),
        await bmw.call('GET', '/a b', 'ACCESS-canary-g0-xxxxxxxx', null), await bmw.call('PUT', '/customers/containers', 'ACCESS-canary-g0-xxxxxxxx', null), await bmw.form('/gcdm/oauth/token\r\nHost: evil.example', {})];
    ok(bad.every((r) => r.status === 0 && r.net === 'bad_arg' && r.sent === false) && fb.reqs.length === n0, '7 ... a token that cannot be a header, a path with a blank or a line break, another method: nothing leaves', bad.map((r) => r.net));
    const elsewhere = [B.make({ auth: 'https://evil.example', api: fb.api, allowLocal: true }), B.make({ auth: fb.auth, api: 'http://127.0.0.1.evil.example:8080', allowLocal: true }), B.make({ auth: fb.auth, api: fb.api }), B.make({ auth: fb.auth + '/x', api: fb.api, allowLocal: true }),
        B.make({ auth: 'http://localhost:' + fb.auth.split(':')[2], api: fb.api, allowLocal: true }), B.make({ auth: 'http://user@127.0.0.1:' + fb.auth.split(':')[2], api: fb.api, allowLocal: true })];
    const tried = await Promise.all(elsewhere.map((c) => c.form('/gcdm/oauth/token', {})));
    ok(elsewhere.every((c) => c.usable === false) && tried.every((r) => r.status === 0 && r.net === 'bad_base') && fb.reqs.length === n0 && B.make({}).usable === true && B.make({ allowLocal: true }).usable === true,
        '7 ... a base is BMW\'s own or a check\'s http://127.0.0.1:<port>, and nothing else: any other is not used at all');
    fb.next('mappings', 'hold');
    const held = bmw.call('GET', '/customers/vehicles/mappings', 'ACCESS-canary-g0-xxxxxxxx', null), heldForm = (fb.next('token', 'hold'), bmw.form('/gcdm/oauth/token', { client_id: CLIENT }));
    await until(() => fb.held.length === 2, 20000);
    bmw.close();
    const cut = await held, late = await bmw.call('GET', '/customers/vehicles/mappings', 'ACCESS-canary-g0-xxxxxxxx', null);
    fb.release();
    const done = await heldForm;
    is([cut.net, cut.status, late.net, done.status, done.net], ['closed', 0, 'closed', 400, null], '7 ... close(): the API\'s request is dropped and none is started; the form that was on the wire is left to end');
    await fb.stop();

    // no verdict: nothing changes, the next try by the retry ladder
    let s = await scene();
    await s.start();
    await s.connect();
    const big = (n) => { const td = {}; td[KEY.lock] = { value: 'UNLOCKED', timestamp: iso(s.clk.now() - MIN) }; const head = JSON.stringify({ telematicData: td }).slice(0, -1) + ',"pad":"'; return head + 'x'.repeat(n - head.length - 2) + '"}'; };
    const rows = [
        ['a 500', () => ({ status: 500, json: { exveErrorId: 'CU-500', exveErrorMsg: CN.secret } }), 'CU-500'],
        ['a 503 without a body', () => ({ status: 503 }), null],
        ['a page with 200', () => 'html', null],
        ['{} with 200', () => ({ status: 200, json: {} }), null],
        ['telematicData as a list', () => ({ status: 200, json: { telematicData: [] } }), null],
        ['a list with 200', () => ({ status: 200, json: [{ telematicData: {} }] }), null],
        ['1 MiB and one byte', () => ({ status: 200, raw: big(1024 * 1024 + 1) }), 'too_big'],
        ['an answer that is held', () => 'hold', 'ETIMEDOUT'],
        ['a line cut in the body', () => ({ status: 200, raw: big(5000), cut: true }), 'cut'],
        ['a line cut before the answer', () => 'drop', 'ECONNRESET'],
        ['a 302 to another host', () => ({ redirect: true }), null]
    ];
    s.f.put(KEY.lock, 'UNLOCKED', null, s.clk.now() - MIN);               // what a good answer would bring: none of these may
    const same = [], codes = [], waits = [];
    for (const [, make] of rows) {
        const before = JSON.stringify(s.state()), n = pollsOf(s).length, tLast = pollsOf(s).slice(-1)[0].at;
        s.f.next('poll', make());
        await s.run(36 * MIN + 4000, () => pollsOf(s).length > n && s.status().why === 'net');
        await s.run(4000);
        const tFail = pollsOf(s)[n].at, st = s.status();
        same.push(JSON.stringify(s.state()) === before && st.why === 'net' && st.api.ok === tLast && st.api.try === tFail && st.api.next === tFail + 5 * MIN && s.keep().poll.fails === 1);
        codes.push((s.lines('cardata_api', { kind: 'poll', result: 'again' }).slice(-1)[0] || {}).code);
        s.f.data[KEY.lock] = { value: 'SECURED', timestamp: iso(T0 - 2 * HOUR) };      // the retry is answered with what we hold already
        await s.run(5 * MIN + 2000);
        waits.push(pollsOf(s).length === n + 2 ? pollsOf(s)[n + 1].at - tFail : -1);
        s.f.put(KEY.lock, 'UNLOCKED', null, s.clk.now() - MIN);
        s.f.release();
    }
    is(same, rows.map(() => true), '7 no verdict (' + rows.map((x) => x[0]).join('; ') + '): state.json as before, net, the last good poll still named');
    is(codes, rows.map((x) => x[2]), '7 ... the log has a code of ours or the errno, never a text');
    is(waits, rows.map(() => 5 * MIN), '7 ... and the next try five minutes later, not sooner');
    ok(s.f.reqs.filter((r) => r.on === 'other').length === 0, '7 ... the redirect was not followed: the other host saw nothing');
    s.f.data[KEY.lock] = { value: 'SECURED', timestamp: iso(T0 - 2 * HOUR) };
    // exactly at the cap it is taken
    s.f.next('poll', { status: 200, raw: big(1024 * 1024) });
    const nb = pollsOf(s).length;
    await s.run(36 * MIN + 4000, () => pollsOf(s).length > nb);
    await s.run(4000);
    ok(s.f1('lock') === 'unlocked' && s.status().why === null, '7 an answer of exactly 1 MiB is read', [s.f1('lock'), s.status().why]);
    // three in a row: 5, 10, 20 minutes, then the pace
    s.f.next('poll', { status: 500 }, { status: 500 }, { status: 500 }, { status: 500 }, { status: 500 });
    const n3 = pollsOf(s).length;
    await s.run(3 * HOUR, () => pollsOf(s).length >= n3 + 6);
    await s.run(4000);
    is(gaps(pollsOf(s).slice(n3)).map((x) => x / 60), [5, 10, 20, 36, 36], '7 failures in a row: again after 5, 10, 20 minutes, then at the regular pace');
    ok(s.status().why === null && s.keep().poll.fails === 0, '7 ... and a good answer ends the count');
    await s.end();

    // 401
    s = await scene();
    await s.start();
    await s.connect();
    s.f.put(KEY.lock, 'UNLOCKED', null, s.clk.now() - MIN);
    s.f.next('poll', exve(401, 'CU-102'));
    let n = pollsOf(s).length, calls0 = s.keep().calls.length;
    await s.run(36 * MIN + 4000, () => pollsOf(s).length >= n + 2);
    await s.run(4000);
    const two = pollsOf(s).slice(n);
    ok(two.length === 2 && s.f.count('refresh') === 1 && two[0].headers.authorization === 'Bearer ACCESS-canary-g1-xxxxxxxx' && two[1].headers.authorization === 'Bearer ACCESS-canary-g2-xxxxxxxx' && two[1].at === two[0].at,
        '7 a 401: one refresh, then the same request once more with the new token', [two.length, s.f.count('refresh')]);
    ok(s.keep().calls.length === calls0 + 2 + s.f.count('basic') && s.f1('lock') === 'unlocked' && s.status().why === null && s.status().api.ok === two[1].at, '7 ... both are counted, and the answer is taken', [s.keep().calls.length - calls0, s.status()]);
    is(s.lines('cardata_api', { kind: 'poll', result: 'token' }).map((l) => [l.status, l.code]), [[401, 'CU-102']], '7 ... the log names the 401 once');
    const fBefore = JSON.stringify(s.state().f);
    s.f.next('poll', exve(401, 'CU-102'), exve(401, 'CU-101'), exve(401, 'CU-101'), exve(401, 'CU-101'), exve(401, 'CU-101'), exve(401, 'CU-101'));
    n = pollsOf(s).length;
    const r0 = s.f.count('refresh');
    await s.run(36 * MIN + 4000, () => pollsOf(s).length >= n + 2 && s.status().why === 'denied');
    await s.run(30000);
    const tDen = pollsOf(s)[n + 1].at;
    ok(pollsOf(s).length === n + 2 && s.f.count('refresh') === r0 + 1, '7 a 401 twice: one refresh, one more try, and no third', [pollsOf(s).length - n, s.f.count('refresh') - r0]);
    ok(s.status().why === 'denied' && JSON.stringify(s.keep().box) === UNSURE && s.keep().setup.denied === 1 && s.status().api.next === tDen + HOUR && JSON.stringify(s.state().f) === fBefore, '7 ... denied: the container of keys is to be looked up again (its id stays), the next try in an hour, state.json as before', s.status());
    s.f.script.poll = [];
    await s.run(HOUR + 20000);
    is(apiOf(s).slice(-2), ['containers', 'poll'], '7 ... then the list again, ours taken by its name, a poll');
    ok(s.status().why === null && s.keep().box.id === 'BOX-canary-0001' && s.keep().setup.denied === 0 && s.f.count('create') === 1, '7 ... and all is well', s.status());
    await s.end();

    // BMW's limit
    for (const [name, answer, retry] of [['a 429 without Retry-After', { status: 429, json: {} }, null], ['a 429 with Retry-After: 7200', { status: 429, json: {}, headers: { 'retry-after': '7200' } }, 7200000],
        ['a 429 with a date', (now) => ({ status: 429, headers: { 'retry-after': new Date(now + 20 * HOUR).toUTCString() } }), 'date'], ['a 403 with CU-429', exve(403, 'CU-429'), null], ['a 400 with CU-429', exve(400, 'CU-429'), null]]) {
        s = await scene();
        await s.start({}, { workEveryMs: MIN, pulseMs: HOUR });
        s.press('connect');
        await s.till((v) => v.state === 'wait', 5 * MIN);
        s.f.approve();
        await s.till((v) => v.state === 'on' && v.api.ok !== null, 20 * MIN);
        const before = JSON.stringify(s.state());
        n = pollsOf(s).length;
        await s.run(30 * MIN);
        const dated = s.clk.now();
        s.f.next('poll', typeof answer === 'function' ? answer(dated) : answer);
        await s.run(10 * MIN, () => pollsOf(s).length > n);
        await s.run(MIN);
        const tLim = pollsOf(s)[n].at, rest = P.restUntil(tLim, retry === 'date' ? Math.floor((dated + 20 * HOUR) / 1000) * 1000 - tLim : retry), st = s.status();
        ok(st.why === 'limit' && st.api.rest === rest && s.keep().rest === rest && JSON.stringify(s.state()) === before, '7 ' + name + ': limit, a rest until ' + Math.round((rest - tLim) / MIN) + ' minutes later, state.json as before', st.api);
        const all0 = s.f.reqs.filter((r) => r.on === 'api').length;
        s.press('refresh');
        await s.run(rest - s.clk.now() - MIN);
        ok(s.f.reqs.filter((r) => r.on === 'api').length === all0 && s.status().why === 'limit', '7 ... nothing before it, not for a press either');
        await s.run(3 * MIN);
        ok(s.f.reqs.filter((r) => r.on === 'api').length === all0 + 1 && pollsOf(s).slice(-1)[0].at >= rest && s.status().why === null && s.status().api.rest === null, '7 ... one request after it', s.status().api);
        await s.end();
    }
    s = await scene();
    await s.start({}, { workEveryMs: MIN, pulseMs: HOUR });
    s.press('connect');
    await s.till((v) => v.state === 'wait', 5 * MIN);
    s.f.approve();
    await s.till((v) => v.state === 'on' && v.api.ok !== null, 20 * MIN);
    s.f.limitAfter = 0;                                                    // BMW refuses everything from here on
    const from = s.f.reqs.length;
    await s.run(72 * HOUR);
    const refusedReqs = s.f.reqs.slice(from).filter((r) => r.on === 'api');
    ok(refusedReqs.length >= 3 && refusedReqs.length <= 6 && mostInDay(refusedReqs, () => true) <= 2 && s.status().why === 'limit', '7 BMW refuses for three days: at most two refused requests in any 24 hours, never a storm (' + refusedReqs.length + ' in all)', [refusedReqs.length, mostInDay(refusedReqs, () => true)]);
    await s.end();

    // refused: 403, 404, 400
    for (const [status, id] of [[403, 'CU-104'], [404, 'CU-105'], [400, 'CU-402']]) {
        s = await scene();
        await s.start({}, { workEveryMs: 20000 });
        s.press('connect');
        await s.till((v) => v.state === 'wait', 5 * MIN);
        s.f.approve();
        await s.till((v) => v.state === 'on' && v.api.ok !== null, 10 * MIN);
        const before = JSON.stringify(s.state());
        s.f.next('poll', exve(status, id), exve(status, id));
        n = pollsOf(s).length;
        await s.run(40 * MIN, () => pollsOf(s).length > n && s.status().why === 'denied');
        const t1 = pollsOf(s)[n].at;
        ok(s.status().why === 'denied' && JSON.stringify(s.keep().box) === UNSURE && s.status().api.next === t1 + HOUR && JSON.stringify(s.state()) === before && s.lines('cardata_api', { kind: 'poll', result: 'denied' })[0].code === id,
            '7 a ' + status + ' (' + id + '): denied, the next try in an hour, state.json as before', s.status());
        await s.run(HOUR + MIN);
        ok(apiOf(s).slice(-2).join() === 'containers,poll' && s.status().why === 'denied' && s.keep().setup.denied === 2 && s.status().api.next === pollsOf(s).slice(-1)[0].at + 2 * HOUR, '7 ... the list and a poll; refused again: two hours', apiOf(s).slice(-3));
        await s.run(2 * HOUR + MIN);
        ok(s.status().why === null && s.keep().setup.denied === 0 && s.f.count('create') === 1, '7 ... then it is given, and the count ends');
        await s.end();
    }
}

/* ---------------- 8. the refresh ---------------- */

const tokenOf = (s) => ((s.keep().tok || {}).access || '').replace(/^ACCESS-canary-(g\d+)-.*$/, '$1');
const ID = (n) => 'IDTOKEN-canary-g' + n + '-xxxxxxxx';

async function checkRefresh() {
    // a start with good tokens asks nothing of the address that gives them
    let s = await scene();
    await s.start();
    await s.connect();
    await s.up();
    await s.run(10 * MIN);
    await s.stop();
    const a0 = s.f.reqs.filter((r) => r.on === 'auth').length, n0 = s.S.calls.length, tStart = s.clk.now();
    await s.start();
    await s.run(20 * MIN);
    ok(s.f.reqs.filter((r) => r.on === 'auth').length === a0 && s.S.calls.length === n0 + 1 && s.S.calls[n0].password === ID(1) && s.S.calls[n0].at >= tStart + 30000 && s.S.calls[n0].at < tStart + 36000,
        '8 a start with good tokens: no request for tokens; the stream connects with the ID token of the disk, 30 s after the start', [s.f.reqs.filter((r) => r.on === 'auth').length - a0, s.S.calls.length - n0]);
    // the hour: saved before it is used
    s.hold.refresh_answered = true;
    await s.run(40 * MIN, () => s.reached.refresh_answered === 1);
    const rf = s.f.of('refresh')[0] || { form: {}, headers: {} };
    is([rf.method, rf.path, Object.keys(rf.form).sort().join(), rf.form.grant_type, rf.form.refresh_token, rf.form.client_id, rf.headers['content-type'], rf.headers['user-agent'], rf.headers.authorization],
        ['POST', '/gcdm/oauth/token', 'client_id,grant_type,refresh_token', 'refresh_token', 'REFRESH-canary-g1-xxxxxxxx', CLIENT, 'application/x-www-form-urlencoded', UA, undefined], '8 the refresh, word for word');
    ok(rf.at - s.keep().tok.got >= 45 * MIN && rf.at - s.keep().tok.got < 45 * MIN + 6000, '8 ... when the tokens are 45 minutes old (the stream\'s hour)', rf.at - s.keep().tok.got);
    s.press('refresh');                                                    // a poll is wanted meanwhile
    s.heldUp(2);
    await s.run(20000);
    await sleep(60);
    ok(s.f.gen === 2 && tokenOf(s) === 'g1' && s.keep().refreshes.length === 1, '8 BMW has answered with a new set, and it is not written yet: the disk still has the old one, and the count of this refresh');
    ok(!s.f.reqs.some((r) => /g2/.test(r.headers.authorization || '')) && s.S.calls.every((c) => c.password === ID(1)) && s.S.live && !s.S.live.rec.ended && s.f.count('poll') === pollsOf(s).filter((r) => /g1/.test(r.headers.authorization)).length,
        '8 ... and nothing uses the new one before it is: no request, no stream session; the poll and the old session wait');
    await s.kill();
    s.hold.refresh_answered = false;
    // the kill between BMW's answer and our write: the one window; the old refresh token goes out once more
    await s.start();
    await s.run(MIN);
    const again = s.f.of('refresh').slice(-1)[0];
    ok(s.f.count('refresh') === 2 && again.form.refresh_token === 'REFRESH-canary-g1-xxxxxxxx', '8 a kill at that moment: the next process has the old set, and its refresh token goes out once more');
    await s.till((v) => v.state === 'lost', MIN);
    const kl = s.keep();
    ok(s.status().state === 'lost' && s.status().lost_n === 1 && kl.tok === null && kl.lost === true && kl.lost_n === 1 && JSON.stringify(kl).indexOf('canary-g') < 0, '8 ... BMW has no grace for it: lost, lost_n 1, no token in keep.json', s.status());
    is([kl.car, kl.box, s.S.open, s.f1('lock')], [{ vin: VIN, gcid: GCID }, { id: 'BOX-canary-0001', keys: 1 }, 0, 'locked'], '8 ... the car and the container\'s id stay for the next connect, the last values stay on the page, no stream');
    const r1 = s.f.reqs.length;
    await s.run(3 * HOUR);
    ok(s.f.reqs.length === r1 && s.S.open === 0 && s.status().state === 'lost', '8 ... and nothing more is asked of BMW while lost');
    s.snap();
    // «Подключить BMW» again: the same account, so the car and the container are known
    s.press('connect');
    await s.till((v) => v.state === 'wait', MIN);
    s.f.approve();
    const api1 = apiOf(s).length;
    await s.till((v) => v.state === 'on' && v.api.ok !== null, 2 * MIN);
    ok(s.status().state === 'on' && s.status().lost_n === 1 && apiOf(s).slice(api1).join() === 'poll' && s.keep().lost === false, '8 «Подключить BMW» from lost: the same account needs no start-up call, a poll at once; lost_n stays', apiOf(s).slice(api1));
    await s.end();

    // the same kill when BMW forgives a repeat
    s = await scene({ grace: true });
    await s.start();
    await s.connect();
    s.hold.refresh_answered = true;
    await s.run(50 * MIN, () => s.reached.refresh_answered === 1);
    await s.kill();
    s.hold.refresh_answered = false;
    await s.start();
    await s.run(2 * MIN);
    ok(s.status().state === 'on' && s.f.count('refresh') === 2 && s.f.of('refresh')[1].form.refresh_token === 'REFRESH-canary-g1-xxxxxxxx' && tokenOf(s) === 'g3' && s.status().lost_n === 0, '8 the same kill when BMW forgives a repeat: the old one works once more, the new set is saved, nothing is lost', [s.status().state, tokenOf(s)]);
    await s.end();

    // close() while the answer is on its way
    s = await scene();
    await s.start({}, { timeoutMs: 20000, closeMs: 15000 });
    await s.connect();
    s.f.next('refresh', 'hold');
    await s.run(50 * MIN, () => s.f.count('refresh') === 1);
    s.clk.base = 0;
    let closed = false;
    const closing = s.c.close().then(() => { closed = true; });
    await sleep(150);
    ok(!closed && tokenOf(s) === 'g1', '8 close() while a token request is on the wire: it waits');
    s.f.release();
    await closing;
    ok(tokenOf(s) === 'g2' && s.keep().tok.refresh === 'REFRESH-canary-g2-xxxxxxxx' && s.keep().tok.id === ID(2), '8 ... and the new set is in keep.json afterwards', tokenOf(s));
    s.f.next('refresh', 'hold');
    await s.start({}, { timeoutMs: 20000, closeMs: 400 });
    await s.run(50 * MIN, () => s.f.count('refresh') === 2);
    s.clk.base = 0;
    const t0 = Date.now();
    await s.c.close();
    ok(Date.now() - t0 >= 380 && Date.now() - t0 < 10000 && tokenOf(s) === 'g2', '8 ... an answer that never comes holds a close for its time only (0.4 s here)', Date.now() - t0);
    s.ended = true;
    await s.f.stop();

    // a disk that cannot be written after the answer
    if (!IS_ROOT) {
        s = await scene();
        s.lenient = true;                                                  // here the token in memory is ahead of the disk on purpose
        await s.start();
        await s.connect();
        await s.up();
        s.hold.refresh_answered = true;
        await s.run(50 * MIN, () => s.reached.refresh_answered === 1);
        fs.chmodSync(s.keys, 0o500);
        s.free('refresh_answered');
        await s.run(MIN);
        ok(tokenOf(s) === 'g1' && s.S.calls.slice(-1)[0].password === ID(2) && s.status().stream.state === 'up' && s.status().state === 'on', '8 the keys folder read-only after the answer: the new tokens work on in memory (the stream has the new ID token), the disk has the old set', [tokenOf(s), s.S.calls.slice(-1)[0].password]);
        const tries = s.lines('cardata_file', { name: 'keep' }).length;
        await s.run(2 * HOUR);
        ok(s.f.count('refresh') === 1 && s.lines('cardata_file', { name: 'keep' }).length > tries + 60 && s.f.reqs.filter((r) => r.on === 'api' && /g2/.test(r.headers.authorization)).length === 0, '8 ... the write is tried again and again; no second refresh and no API request until one is on the disk', s.f.count('refresh'));
        fs.chmodSync(s.keys, 0o700);
        await s.run(14000);
        ok(Number(tokenOf(s).slice(1)) >= 2 && s.f.count('refresh') <= 2, '8 ... and within seconds of the folder being writable a set is on the disk again (two hours old by then, so renewed at once)', [tokenOf(s), s.f.count('refresh')]);
        await s.run(HOUR);
        ok(s.f.count('refresh') >= 2 && tokenOf(s) === 'g' + s.f.gen && s.status().why === null, '8 ... then the refreshes go on, and the disk has what BMW gave last', [tokenOf(s), s.f.gen]);
        await s.end();
    }

    // ... and a stop before the next try of that write: close() makes it
    if (!IS_ROOT) {
        s = await scene();
        s.lenient = true;
        await s.start();
        await s.connect();
        await s.up();
        s.hold.refresh_answered = true;
        await s.run(50 * MIN, () => s.reached.refresh_answered === 1);
        fs.chmodSync(s.keys, 0o500);
        s.free('refresh_answered');
        await s.run(3000);
        const behind = tokenOf(s);
        fs.chmodSync(s.keys, 0o700);
        await s.stop();
        ok(behind === 'g1' && tokenOf(s) === 'g2', '8 stopped before the write was tried again: close() puts the new tokens on the disk', [behind, tokenOf(s)]);
        await s.start();
        await s.run(2 * MIN);
        ok(s.status().state === 'on' && s.status().lost_n === 0, '8 ... so the next process is still signed in', s.status());
        await s.end();
    }

    // two who want one at once: one request
    s = await scene();
    await s.start({}, { timeoutMs: 20000 });
    await s.connect();
    await s.up();
    s.f.next('refresh', 'hold');
    await s.run(50 * MIN, () => s.f.count('refresh') === 1);
    const pollsBefore = pollsOf(s).length;
    s.f.next('poll', exve(401, 'CU-102'));                                // the poll will want new tokens too
    s.press('refresh');
    s.heldUp(2);
    await s.run(30000);
    await sleep(60);
    ok(s.f.count('refresh') === 1 && pollsOf(s).length === pollsBefore, '8 the stream is getting new tokens and a poll comes due: it waits for the same answer');
    s.f.release();
    s.heldUp(false);
    await s.run(20000);
    const after = pollsOf(s).slice(pollsBefore).map((r) => r.headers.authorization.replace(/^.*-(g\d)-.*$/, '$1'));
    ok(s.f.count('refresh') === 2 && after.join() === 'g2,g3' && /g[23]/.test(s.S.calls.slice(-1)[0].password), '8 ... one request for the two of them; the 401 after it costs its own', [s.f.count('refresh'), after, s.S.calls.slice(-1)[0].password]);
    await s.end();

    // the other way round: the poll's refresh (after a 401) is on the wire when the stream's hour comes
    s = await scene();
    await s.start({}, { timeoutMs: 20000 });
    await s.connect();
    await s.up();
    await s.run(s.status().api.next - s.clk.now() - 4000);
    s.f.next('poll', exve(401, 'CU-102'));
    s.f.next('refresh', 'hold');
    await s.run(MIN, () => s.f.count('refresh') === 1);
    const asked = s.f.of('refresh')[0].at - s.keep().tok.got;
    s.heldUp(2);
    await s.run(10 * MIN);                                                 // past the 45th minute of the tokens
    await sleep(60);
    ok(asked < 37 * MIN && s.f.count('refresh') === 1 && s.S.calls.length === 1 && !s.S.live.rec.ended && s.clk.now() - s.keep().tok.got > 45 * MIN, '8 a poll is getting new tokens (after a 401) and the stream\'s hour comes: it asks for none of its own', [asked / MIN, s.f.count('refresh')]);
    s.f.release();
    s.heldUp(false);
    await s.run(20000);
    ok(s.f.count('refresh') === 1 && s.S.calls.length === 2 && s.S.calls[1].password === ID(2) && pollsOf(s).slice(-1)[0].headers.authorization === 'Bearer ACCESS-canary-g2-xxxxxxxx' && s.status().why === null,
        '8 ... one request served both: the poll goes again and the stream is renewed with the same new set', [s.f.count('refresh'), s.S.calls.length]);
    await s.end();

    // never a loss: no answer, 5xx, a page, a redirect, a 200 that does not fit
    s = await scene();
    await s.start();
    await s.connect();
    await s.up();
    const sess0 = s.S.live;
    s.f.next('refresh', { status: 500, json: { error: 'server_error', error_description: CN.secret } }, 'html', { redirect: true }, 'drop', tokenAnswer({ gcid: 'gcid-canary-0002' }), tokenAnswer({ access_token: 'a b' }), { status: 502 });
    await s.run(50 * MIN, () => s.f.count('refresh') >= 1);
    await s.run(4000);
    ok(s.status().state === 'on' && s.status().why === 'net' && s.S.live === sess0 && !sess0.rec.ended, '8 a refresh without an answer at the stream\'s hour: net, not lost, the old session stays up', s.status());
    await s.run(100 * MIN, () => s.f.count('refresh') >= 8);
    await s.run(10000);
    const g8 = gaps(s.f.of('refresh'));
    ok(g8.length === 7 && [5, 30, 120, 300, 900, 1800, 1800].every((w, i) => g8[i] >= w && g8[i] < w + 6), '8 a 500, a page, a redirect, a cut line, another account\'s answer, a bad token, a 502: again after 5 s, 30 s, 2, 5, 15, 30, 30 minutes', g8);
    ok(s.status().state === 'on' && s.status().lost_n === 0 && tokenOf(s) === 'g2' && s.status().why === null && s.f.reqs.filter((r) => r.on === 'other').length === 0 && s.S.calls.slice(-1)[0].password === ID(2),
        '8 ... never lost; then the new set, and a stream session with the new ID token', [s.status(), tokenOf(s)]);
    is(s.lines('cardata_auth', { kind: 'refresh', result: 'again' }).map((l) => l.why || l.code || l.status), ['server_error', 'shape', 302, 'ECONNRESET', 'shape', 'shape', 502], '8 ... the log tells each apart: OAuth\'s word, the status or the errno, never BMW\'s text');
    await s.end();

    // a refusal that is not final, and the fifth
    s = await scene();
    s.f.scope = 'authenticate_user openid cardata:api:read';
    await s.start({}, { workEveryMs: 20000 });
    s.press('connect');
    await s.till((v) => v.state === 'wait', 5 * MIN);
    s.f.approve();
    await s.till((v) => v.state === 'on' && v.api.ok !== null, 10 * MIN);
    const unknown = oauth(400, 'invalid_scope');
    s.f.next('refresh', unknown, { status: 403, json: { error: 'invalid_grant' } }, { status: 404, json: {} }, unknown, unknown);
    await s.run(8 * HOUR, () => s.f.count('refresh') >= 4);
    await s.run(MIN);
    ok(s.status().state === 'on' && s.status().why === 'denied' && s.keep().refresh.bad === 4 && s.status().lost_n === 0, '8 a refusal we do not know, four times: not lost (denied meanwhile)', [s.status().state, s.status().why, s.keep().refresh]);
    await s.till((v) => v.state === 'lost', 4 * HOUR);
    const g5 = gaps(s.f.of('refresh')).map((x) => Math.round(x / 60));
    ok(s.f.count('refresh') === 5 && g5.join() === '10,60,120,180' && s.status().lost_n === 1 && s.keep().tok === null, '8 ... tried again after 10 minutes, 1, 2 and 3 hours; the fifth in a row is the loss', g5);
    await s.end();

    // pages without a word for hours: a proxy's, not BMW's answer to our token
    const wall = (n) => Array.from({ length: n }, (x, i) => (i % 3 === 2 ? oauth(400, 'temporarily_unavailable') : { status: 403, json: {} }));
    s = await coarseScene();
    s.f.next('refresh', ...wall(8));
    await s.run(30 * HOUR, () => s.f.count('refresh') >= 8);
    await s.run(MIN);
    const g6 = gaps(s.f.of('refresh')).map((x) => Math.round(x / 60));
    ok(g6.join() === '10,60,120,180,180,180,180' && s.status().state === 'on' && s.status().why === 'denied' && s.status().lost_n === 0 && s.keep().refresh.bad === 5, '8 a 403 without a word, eight times over 15 hours: 10 minutes, 1, 2 and then every 3 hours, not lost', [g6, s.status().state, s.keep().refresh]);
    await s.run(4 * HOUR, () => s.f.count('refresh') >= 9);
    await s.run(MIN);
    ok(s.status().state === 'on' && s.status().why === null && tokenOf(s) === 'g2' && s.keep().refresh.bad === 0, '8 ... and when the page is gone the same token still works', [s.status(), tokenOf(s)]);
    const got = s.keep().tok.got, before = s.f.count('refresh');
    s.f.next('refresh', ...wall(40));
    await s.till((v) => v.state === 'lost', 60 * HOUR);
    const tLost = s.f.of('refresh').slice(-1)[0].at;
    ok(s.status().state === 'lost' && s.status().lost_n === 1 && tLost - got >= 48 * HOUR && tLost - got < 51 * HOUR + 10 * MIN && s.f.count('refresh') - before < 22, '8 ... but not for ever: lost at the first refusal after two days without new tokens', [(tLost - got) / HOUR, s.f.count('refresh') - before]);
    s.f.script.refresh = [];
    await s.end();

    // the words that are final
    const finals = [];
    for (const [status, word] of [[400, 'invalid_grant'], [401, 'invalid_client'], [400, 'unauthorized_client'], [401, 'invalid_token'], [400, 'access_denied']]) {
        s = await scene();
        await s.start({}, { workEveryMs: 20000 });
        s.press('connect');
        await s.till((v) => v.state === 'wait', 5 * MIN);
        s.f.approve();
        await s.till((v) => v.state === 'on' && v.api.ok !== null, 10 * MIN);
        await s.up();
        const live = s.S.live;
        s.f.next('refresh', oauth(status, word));
        await s.till((v) => v.state === 'lost', 2 * HOUR);
        await s.run(HOUR);
        finals.push([s.status().state, s.status().lost_n, s.f.count('refresh'), s.keep().tok, live && live.rec.ended, s.S.open, s.status().stream.state, (s.lines('cardata_auth', { result: 'lost' })[0] || {}).why].join());
        await s.end();
    }
    is(finals, ['invalid_grant', 'invalid_client', 'unauthorized_client', 'invalid_token', 'access_denied'].map((w) => ['lost', 1, 1, null, 'stop', 0, 'off', w].join()), '8 BMW refuses the refresh token with a word that is final (400 or 401): lost at once, one request, the stream ended');

    // 429
    const waits = [];
    for (const headers of [{ 'retry-after': '600' }, {}, { 'retry-after': '5' }, { 'retry-after': '99999' }]) {
        s = await scene();
        s.f.scope = 'authenticate_user openid cardata:api:read';
        await s.start({}, { workEveryMs: 20000, pulseMs: HOUR });
        s.press('connect');
        await s.till((v) => v.state === 'wait', 5 * MIN);
        s.f.approve();
        await s.till((v) => v.state === 'on' && v.api.ok !== null, 10 * MIN);
        s.f.next('refresh', { status: 429, json: { error: 'slow_down' }, headers });
        await s.run(12 * HOUR, () => s.f.count('refresh') >= 2);
        waits.push(Math.round(gaps(s.f.of('refresh'))[0] / 60));
        await s.end();
    }
    is(waits, [10, 10, 1, 360], '8 a 429: again after its Retry-After (a minute at least, six hours at most), else after ten minutes');

    // what a refresh answer may leave out
    s = await scene();
    await s.start();
    await s.connect();
    s.f.next('refresh', { status: 200, json: { access_token: 'ACCESS-canary-g7-xxxxxxxx', expires_in: 1800 } });
    await s.run(50 * MIN, () => s.f.count('refresh') === 1);
    await s.run(4000);
    const kt = s.keep().tok;
    is([kt.access, kt.refresh, kt.id, kt.gcid, kt.exp - kt.got, kt.api, kt.stream], ['ACCESS-canary-g7-xxxxxxxx', 'REFRESH-canary-g1-xxxxxxxx', ID(1), GCID, 1800000, true, true], '8 a refresh answer without a refresh token, an ID token, an account id or a scope: the ones we had');
    await s.end();

    // BMW's tokens of two minutes: bounded by the count of refreshes
    s = await scene();
    s.f.expiresIn = 100;
    await s.start({}, { workEveryMs: MIN, pulseMs: HOUR });
    s.press('connect');
    await s.till((v) => v.state === 'wait', 5 * MIN);
    s.f.approve();
    await s.run(30 * HOUR);
    ok(mostInDay(s.f.of('refresh'), () => true) === 48 && s.lines('cardata_auth', { kind: 'refresh', result: 'often' }).length >= 1 && s.status().state === 'on', '8 tokens that live under two minutes: at most 48 refreshes in any 24 hours, said in the log; never lost', mostInDay(s.f.of('refresh'), () => true));
    await s.end();
    ok(!SEEN.early.length, '8 over the whole run so far: no request and no stream session carried a token that was not on the disk yet', SEEN.early.slice(0, 5));
}

/* ---------------- 9. the stream's supervision ---------------- */

const TOPIC = GCID + '/' + VIN;
const starts = (s, from) => s.S.calls.slice(from).map((c) => c.at);
const diffs = (list) => list.slice(1).map((x, i) => (x - list[i]) / 1000);
/** A connected scene for the long ladders: a pass a minute, a pulse an hour. */
async function coarseScene(o) {
    const s = await scene(o);
    await s.start({}, { workEveryMs: MIN, pulseMs: HOUR });
    s.press('connect');
    await s.till((v) => v.state === 'wait', 5 * MIN);
    s.f.approve();
    await s.till((v) => v.state === 'on' && v.api.ok !== null, 20 * MIN);
    return s;
}
const entry = (name, value, ms, unit) => Object.assign({ name, value, timestamp: iso(ms) }, unit ? { unit } : {});
const formA = (pairs, ms) => { const data = {}; Object.keys(pairs).forEach((k) => { data[k] = { value: pairs[k], timestamp: iso(ms) }; }); return { vin: VIN, data }; };

async function checkStream() {
    // the first session
    let s = await scene();
    const tProc = s.clk.now();
    await s.start({}, { mqtt: { keepAliveS: 7 } });
    await s.connect();
    await s.run(4000);
    const early = s.status().stream;
    ok(s.S.calls.length === 0 && early.state === 'wait' && early.next === tProc + 30000 && early.proved === false, '9 connected within the first seconds: the stream waits, its first try 30 s after the start of the process', early);
    await s.up();
    const c0 = s.S.calls[0];
    is([c0.clientId, c0.username, c0.password, c0.topic, c0.connect, c0.ready, c0.names, c0.at], [GCID, GCID, ID(1), GCID + '/+', 'function', 'secureConnect', 'clientId,connect,keepAliveS,onMessage,onUp,password,ready,topic,username', tProc + 30000],
        '9 the session: the account id as client id and user name, the ID token as password, the topic <account>/+, TLS, a check\'s timing option passed on');
    let st = s.status().stream;
    is([st.state, st.since, st.next, st.msg, st.proved, s.status().api.every_s], ['up', c0.at, null, null, false, 2160], '9 up: since when; not proved yet, so the poll keeps its 36 minutes');
    // the messages
    const sess = s.S.live, t1 = s.clk.now();
    sess.msg(TOPIC, formA({ [KEY.lock]: 'UNLOCKED', [CN.place]: CN.lat }, t1 - 5000));
    await until(() => s.f1('lock') === 'unlocked', 20000);                 // real time only: the clock stands
    ok(s.f1('lock') === 'unlocked' && s.state().f.lock.t === t1 - 5000 && s.state().at === t1, '9 a message, form (a), with the lock: state.json at once, with BMW\'s time', s.state().f.lock);
    await s.run(2000);
    st = s.status();
    await until(() => s.keep().proved === true, 20000);                    // its write is on its way: real time on a busy machine
    ok(st.stream.proved === true && st.stream.msg === t1 && st.api.every_s === 10800 && s.keep().proved === true && s.lines('cardata_stream', { result: 'proved' }).length === 1, '9 ... the stream is proved (it does bring the lock): the regular poll is now one in 3 hours', st);
    is(s.lines('cardata_seen').slice(-1).map((l) => [l.name, l.via, l.lag_s]), [['lock', 'stream', 5]], '9 ... the log says which field came, how, and how long after BMW\'s time: no value');
    sess.msg(TOPIC, [entry(KEY.door_fd, 'OPEN', t1 - 1000), entry(KEY.fuel_l, '31', t1 - 1000, 'l'), entry(CN.place, CN.lat, t1 - 1000)]);
    await until(() => s.f1('door_fd') === 'open', 20000);
    ok(s.f1('door_fd') === 'open' && s.f1('fuel_l') === 31, '9 form (b), a list: taken');
    sess.msg(TOPIC, entry(KEY.fuel_pct, '58', t1 - 500, '%'));
    await sleep(40);
    const lazy = s.f1('fuel_pct');
    await s.run(2000);
    ok(lazy === 61 && s.f1('fuel_pct') === 58, '9 a message without the lock or a door: not at once, with the next pass (within 2 s)', [lazy, s.f1('fuel_pct')]);
    sess.msg(TOPIC, { vin: VIN, data: [entry(KEY.hood, 'OPEN', t1 - 400)] });
    sess.msg(TOPIC, formA({ [KEY.lock]: 'SECURED' }, t1 - 60000));     // older than what we hold
    await until(() => s.f1('hood') === 'open', 20000);
    ok(s.f1('hood') === 'open' && s.f1('lock') === 'unlocked', '9 { vin, data: [..] } is taken; a value older than the one we hold changes nothing');
    await s.run(4000);
    const before = JSON.stringify(s.state().f), msg0 = s.status().stream.msg;
    const long = Array.from({ length: 201 }, (x, i) => (i === 200 ? entry(KEY.win_fd, 'OPEN', s.clk.now()) : entry('vehicle.other.key' + i, 'x', s.clk.now())));
    const strays = [[GCID + '/WBA0CANARY0000025', formA({ [KEY.win_fd]: 'OPEN' }, s.clk.now())], [GCID, formA({ [KEY.win_fd]: 'OPEN' }, s.clk.now())], ['other-account/' + VIN, formA({ [KEY.win_fd]: 'OPEN' }, s.clk.now())],
        [TOPIC, Object.assign(formA({ [KEY.win_fd]: 'OPEN' }, s.clk.now()), { vin: 'WBA0CANARY0000025' })], [TOPIC, '{"data":'], [TOPIC, '"text"'], [TOPIC, '7'], [TOPIC, 'null'], [TOPIC, Buffer.from([0xff, 0xfe, 0x00])],
        [TOPIC, formA({ [CN.place]: CN.lat }, s.clk.now())], [TOPIC, { data: { nothing: 1 } }], [TOPIC, long], [TOPIC, formA({ [KEY.win_fd]: 'OPEN' }, s.clk.now() + HOUR)]];
    strays.forEach((x) => sess.msg(x[0], x[1]));
    await s.run(4000);
    ok(JSON.stringify(s.state().f) === before && s.status().stream.msg > msg0 && s.status().stream.odd > msg0, '9 another topic, another vin, what is not JSON, nothing of ours, a place, the 201st of a list, a time of the future: nothing is taken, the status only says that the car speaks, and that something was not understood (' + strays.length + ' messages)');
    await s.run(2 * MIN);
    strays.forEach((x) => sess.msg(x[0], x[1]));
    await s.run(2 * MIN);
    const dropLines = s.lines('cardata_stream', { result: 'drop' });
    ok(dropLines.length >= 3 && dropLines.length <= 5 && dropLines[0].n === 1 && dropLines[1].why === 'json' && dropLines[1].n === 5 && dropLines.every((l) => ['car', 'json', 'shape'].indexOf(l.why) >= 0) && dropLines.reduce((a, l) => a + l.n, 0) <= 26,
        '9 ... counted in the log by their reason (4 of another car, 5 not JSON, 4 without anything of ours), a line a minute at most', dropLines.map((l) => l.why + ' ' + l.n));
    is(s.lines('cardata_value').map((l) => [l.name, l.why]), [['win_fd', 'time']], '9 ... and a value with a time that cannot be is said once');
    // a poll that knows better: the stream is deaf
    s.f.put(KEY.lock, 'UNLOCKED', null, t1 - 5000);
    s.f.put(KEY.door_fd, 'CLOSED', null, s.clk.now());                     // the car says it to BMW; the stream does not bring it
    s.f.put(KEY.hood, 'OPEN', null, t1 - 400);
    await s.run(MIN);
    s.press('refresh');
    await s.run(4000);
    ok(s.f1('door_fd') === 'closed' && s.status().stream.proved === true, '9 a poll brings a door that the stream did not, a minute old: too fresh to blame the stream', s.status().stream);
    s.f.put(KEY.door_fd, 'OPEN', null, s.clk.now());
    await s.run(3 * MIN);
    s.press('refresh');
    await s.run(4000);
    st = s.status();
    ok(s.f1('door_fd') === 'open' && st.stream.proved === false && st.stream.state === 'up' && st.api.every_s === 2160 && s.keep().proved === false && s.lines('cardata_stream', { result: 'deaf' }).length === 1,
        '9 ... three minutes old, and the stream was up all the while: not proved any more, the poll is back to 36 minutes', st);
    sess.msg(TOPIC, entry(KEY.door_fd, 'CLOSED', s.clk.now()));
    await s.run(2000);
    ok(s.status().stream.proved === true && s.status().api.every_s === 10800, '9 ... and proved again by the next door that comes');
    // the hour
    const since = s.status().stream.since, calls0 = s.S.calls.length;
    await s.run(50 * MIN, () => s.S.calls.length > calls0);
    await s.run(4000);
    const old = s.S.all[calls0 - 1], fresh = s.S.calls[calls0], rf = s.f.of('refresh')[0];
    ok(old.rec.ended === 'renew' && fresh.password === ID(2) && rf.at <= fresh.at && rf.at - s.f.of('token').slice(-1)[0].at >= 45 * MIN, '9 the token\'s hour: a refresh, then the old session is told «renew», then a session with the NEW ID token', [old.rec.ended, fresh.password]);
    st = s.status().stream;
    ok(st.state === 'up' && st.since === since && st.proved === true && s.lines('cardata_stream', { result: 'renew' }).length === 1, '9 ... the stream stays «up» since when it was: our own change of connection is no break', st);
    await s.stop();
    ok(s.S.all.slice(-1)[0].rec.ended === 'stop' && s.status().stream.state === 'off' && s.S.open === 0, '9 close(): the session is told «stop», the last status says off');
    await s.f.stop();
    s.ended = true;

    // no streaming scope; a token with little time left; a check's socket
    s = await scene();
    s.f.scope = 'authenticate_user openid cardata:api:read';
    await s.start();
    await s.connect();
    await s.run(3 * HOUR);
    ok(s.S.calls.length === 0 && s.status().stream.state === 'unset' && s.status().api.every_s === 2160, '9 a token without the stream\'s scope: unset, a session is never asked for', s.status().stream);
    await s.end();
    s = await scene();
    s.f.expiresIn = 100;
    await s.start({}, { connect: () => null });
    await s.connect();
    await s.up();
    ok(s.S.calls[0].password === ID(2) && s.f.count('refresh') === 1 && s.S.calls[0].ready === 'connect', '9 tokens with under two minutes left: a refresh first, the session gets the new ID token (and a check\'s own socket means plain TCP)', [s.S.calls[0].password, s.f.count('refresh')]);
    await s.end();

    // every end and its wait
    s = await coarseScene();
    await s.up();
    let n = s.S.calls.length;
    ['closed', 'net', 'timeout', 'proto', 'flood', 'closed', 'net', 'closed'].forEach((why) => s.S.script.push({ up: false, end: Object.assign({ why }, why === 'net' ? { errno: 'ECONNRESET' } : {}) }));
    s.S.script.push({ up: true, end: { why: 'closed', upMs: 11 * MIN } }, { up: false, end: { why: 'closed' } });
    const tEnd = s.clk.now(), mem = () => s.c.state.stream;             // the status file follows with the next pass: a minute here
    s.S.live.finish({ why: 'closed', upMs: 3000 });
    await s.run(1000);
    ok(mem().state === 'wait' && mem().next === tEnd + 10000, '9 the broker closes: wait, the next try in 10 s', mem());
    await s.run(HOUR, () => s.S.calls.length >= n + 11);
    is([s.S.calls[n].at - tEnd, diffs(starts(s, n)).slice(0, 10)], [10000, [20, 40, 80, 160, 320, 600, 600, 600, 10, 10]], '9 closed, net, timeout, proto, flood in a row: 10 s doubling to 600 s; a session that was up for ten minutes ends the count');
    ok(s.lines('cardata_stream', { result: 'net' })[0].code === 'ECONNRESET' && s.lines('cardata_stream', { result: 'flood' })[0].wait_s === 320 && s.status().state === 'on', '9 ... each said in the log with its wait and the errno', s.lines('cardata_stream').map((l) => l.result + ' ' + l.wait_s).join('; '));
    await s.up();
    // not authorized
    await s.run(10 * MIN);
    n = s.S.calls.length;
    const rf0 = s.f.count('refresh');
    for (let i = 0; i < 9; i++) s.S.script.push({ up: false, end: { why: 'unauthorized', connack: i % 2 ? 4 : 5 } });
    s.S.live.finish({ why: 'closed', upMs: 20 * MIN });
    await s.run(MIN, () => s.S.calls.length >= n + 1);
    await s.run(1000);
    ok(mem().state === 'refused' && mem().next === s.S.calls[n].at + 60000 && s.f.count('refresh') === rf0 + 1, '9 CONNACK 5: refused, one refresh at once (the tokens were over five minutes old), again in 60 s', [mem(), s.f.count('refresh') - rf0]);
    await s.run(2 * MIN);
    ok(s.status().stream.state === 'refused' && s.status().stream.next === mem().next, '9 ... the status says so with the next pass', s.status().stream);
    await s.run(20 * HOUR + 30 * MIN, () => s.S.calls.length >= n + 9);
    is(diffs(starts(s, n)).map((x) => Math.round(x / 60)), [1, 10, 30, 60, 120, 240, 360, 360], '9 not authorized again and again: 60 s, 10 min, 30 min, 1 h, 2 h, 4 h, then 6 h');
    ok(s.lines('cardata_stream', { result: 'unauthorized' }).every((l) => l.status === 4 || l.status === 5) && s.status().state === 'on' && s.status().lost_n === 0, '9 ... the log has the CONNACK code; the login is not lost over it');
    // «Обновить» ends a wait
    await s.run(1000);
    const left = mem().next - s.clk.now();
    s.S.script.push({ up: false, end: { why: 'unauthorized', connack: 5 } });
    s.press('refresh');
    n = s.S.calls.length;
    await s.run(3 * MIN, () => s.S.calls.length > n);
    ok(s.S.calls.length === n + 1 && left > 5 * HOUR, '9 «Обновить» ends the wait (' + Math.round(left / HOUR) + ' hours were left): a try at once', [s.S.calls.length - n, left / HOUR]);
    await s.run(1000);
    ok(mem().state === 'refused' && Math.round((mem().next - s.S.calls[n].at) / HOUR) === 6, '9 ... and the count stays: refused again means six hours again', mem());
    // refused by the broker for another reason
    s.S.script.push({ up: true, end: { why: 'closed', upMs: 15 * MIN } }, { up: false, end: { why: 'refused', connack: 2 } }, { up: false, end: { why: 'refused', suback: 128 } }, { up: false, end: { why: 'refused', connack: 3 } }, { up: false, end: { why: 'bad_arg' } });
    s.press('refresh');
    n = s.S.calls.length;
    await s.run(4 * HOUR, () => s.S.calls.length >= n + 5);
    await s.run(MIN);
    is(diffs(starts(s, n)).map((x) => Math.round(x / 60)), [0, 10, 30, 60], '9 CONNACK 1-3, SUBACK 0x80: refused, the same ladder from its second step: 10 min, 30 min, 1 h');
    ok(mem().state === 'wait' && mem().next === s.S.calls[n + 4].at + HOUR && s.lines('cardata_stream', { result: 'bad_arg' }).length === 1 && s.lines('cardata_stream', { result: 'bad_arg' })[0].lvl === 'error', '9 bad_arg (it cannot happen): an error line, an hour', mem());
    await s.end();

    // six short lives: someone else takes the place
    s = await coarseScene();
    await s.up();
    await s.run(6 * MIN);
    n = s.S.calls.length;
    for (let i = 0; i < 7; i++) s.S.script.push({ up: true, end: { why: 'closed', upMs: 2000 } });
    s.S.live.finish({ why: 'closed', upMs: 2000 });
    const states = [];
    for (let i = 0; i < 7; i++) { await s.run(2 * HOUR, () => s.S.calls.length >= n + i + 1); await s.run(1000); states.push(s.c.state.stream.state); }
    is([states, diffs(starts(s, n)).map((x) => Math.round(x))], [['wait', 'wait', 'wait', 'wait', 'refused', 'refused', 'refused'], [20, 40, 80, 160, 60, 600]],
        '9 accepted and thrown out again and again (10, 20, 40, 80, 160 s): from the sixth short life on it is «refused» with the long waits (60 s, 10 min, ...)');
    await s.end();

    // a refresh that fails at the hour: the session stays (and the next hour is tried by the refresh's own waits)
    s = await scene();
    await s.start();
    await s.connect();
    await s.up();
    const keepSess = s.S.live;
    s.f.next('refresh', { status: 500 }, { status: 500 }, { status: 500 });
    await s.run(47 * MIN);
    ok(s.S.live === keepSess && !keepSess.rec.ended && s.S.calls.length === 1 && s.f.count('refresh') >= 2 && s.status().stream.state === 'up', '9 the refresh fails at the hour: the old connection is left up', [s.S.calls.length, s.f.count('refresh')]);
    await s.run(5 * MIN);
    ok(keepSess.rec.ended === 'renew' && s.S.calls.length === 2 && s.S.calls[1].password === ID(2), '9 ... and renewed as soon as a refresh succeeds');
    await s.end();

    // the stream fell silent after a message: a poll ten minutes later
    s = await scene();
    await s.start();
    await s.connect();
    await s.up();
    s.S.live.msg(TOPIC, entry(KEY.lock, 'SECURED', s.clk.now()));
    await s.run(4000);
    const p0 = pollsOf(s)[0].at;
    ok(s.status().stream.proved && s.status().api.every_s === 10800 && s.status().api.next === p0 + 36 * MIN, '9 a proved stream that spoke right after a poll: the next poll not within 36 minutes of that poll', (s.status().api.next - p0) / MIN);
    await s.run(40 * MIN, () => pollsOf(s).length >= 2);
    await s.run(4000);
    const p1 = pollsOf(s)[1].at;
    ok(pollsOf(s)[1].cls === 'e' && p1 === p0 + 36 * MIN && s.status().api.next === p1 + 3 * HOUR, '9 ... it is an event poll; with no message since, the next one in 3 hours', [pollsOf(s)[1].cls, (s.status().api.next - p1) / MIN]);
    await s.run(40 * MIN - (s.clk.now() - p1));
    const m1 = s.clk.now();
    s.S.live.msg(TOPIC, entry(KEY.fuel_l, '30', m1));
    await s.run(4000);
    ok(s.status().api.next === m1 + 10 * MIN, '9 a message 40 minutes after the last poll: a poll is planned ten minutes after it («the trip seems to have ended»)', (s.status().api.next - m1) / MIN);
    s.S.live.msg(TOPIC, entry(KEY.fuel_l, '29', m1 + 4000));
    await s.run(12 * MIN, () => pollsOf(s).length >= 3);
    ok(pollsOf(s).length === 3 && pollsOf(s)[2].cls === 'e' && pollsOf(s)[2].at >= m1 + 4000 + 10 * MIN && pollsOf(s)[2].at < m1 + 4000 + 10 * MIN + 4000, '9 ... counted from the last message; it is an event poll', pollsOf(s).length);
    // the confirming poll
    await s.run(4000);
    const tBad = s.clk.now() - 1000;
    s.f.put(KEY.lock, 'UNLOCKED', null, tBad);
    s.S.live.msg(TOPIC, entry(KEY.lock, 'UNLOCKED', tBad));
    await s.run(4000);
    ok(s.status().api.next === tBad + 10 * MIN + 30000 && s.keep().poll.confirm === null || s.status().api.next === tBad + 10 * MIN + 30000, '9 the stream says «unlocked»: a poll is planned for ten and a half minutes after BMW\'s time of it', (s.status().api.next - tBad) / 1000);
    n = pollsOf(s).length;
    await s.run(12 * MIN, () => pollsOf(s).length > n);
    await s.run(4000);
    const c1 = pollsOf(s)[n];
    ok(c1.cls === 'e' && c1.at >= tBad + 10 * MIN + 30000 && c1.at < tBad + 10 * MIN + 34000 && s.state().polled === c1.at && s.state().polled - s.state().f.lock.t >= 10 * MIN, '9 ... and made then: state.json now says that the state was seen ten minutes old (what the receiver waits for)', [c1.cls, c1.at - tBad]);
    ok(s.status().api.next === c1.at + 3 * HOUR, '9 ... once confirmed, no second poll for the same state');
    s.S.live.msg(TOPIC, entry(KEY.lock, 'SECURED', s.clk.now()));
    await s.run(2 * MIN);
    const tBad2 = s.clk.now() - 1000;
    s.f.put(KEY.lock, 'UNLOCKED', null, tBad2);
    s.S.live.msg(TOPIC, entry(KEY.lock, 'UNLOCKED', tBad2));
    await s.run(4000);
    ok(s.status().api.next === c1.at + 30 * MIN, '9 locked and left open again two minutes later: the second confirming poll not before 30 minutes after the first', (s.status().api.next - c1.at) / MIN);
    await s.run(35 * MIN, () => pollsOf(s).length > n + 1);
    ok(pollsOf(s)[n + 1].cls === 'e' && pollsOf(s)[n + 1].at >= c1.at + 30 * MIN && pollsOf(s)[n + 1].at < c1.at + 30 * MIN + 4000, '9 ... and it comes then');
    await s.end();

    // BMW's answers fail for two hours while the car stands unlocked: the confirming poll keeps its half an hour
    s = await scene();
    await s.start({}, { workEveryMs: 20000 });
    await s.connect();
    await s.up();
    s.S.live.msg(TOPIC, entry(KEY.lock, 'UNLOCKED', s.clk.now()));
    s.f.next('poll', ...new Array(60).fill({ status: 503 }));
    n = pollsOf(s).length;
    await s.run(2 * HOUR);
    const e1 = pollsOf(s).slice(n).filter((r) => r.cls === 'e');
    ok(e1.length >= 2 && e1.length <= 4 && gaps(e1).every((g) => g >= 1800), '9 two hours of 503: ' + e1.length + ' confirming polls, never two within half an hour', gaps(e1));
    s.f.script.poll = [];
    await s.run(HOUR);
    const tBad3 = s.clk.now();
    s.f.put(KEY.lock, 'UNLOCKED', null, tBad3);
    s.S.live.msg(TOPIC, entry(KEY.lock, 'UNLOCKED', tBad3));
    n = pollsOf(s).length;
    await s.run(40 * MIN, () => pollsOf(s).length > n);
    await s.run(MIN);
    ok(s.status().why === null && s.state().polled >= tBad3 + 10 * MIN, '9 ... and with BMW back the next one is confirmed: there are polls left for it', [s.status().why, (s.state().polled - tBad3) / MIN]);
    await s.end();

    // what the page is told of messages that say nothing to us
    s = await scene();
    await s.start();
    await s.connect();
    await s.up();
    const hear = async (body) => { s.S.live.msg(TOPIC, body); await s.run(4000); const x = s.status().stream; return [x.msg !== null, x.odd !== null, x.proved]; };
    is([await hear({ telemetry: { door: 1 } }), await hear(formA({ [CN.place]: CN.lat }, s.clk.now())), await hear(entry(KEY.lock, 'NEVER_HEARD', s.clk.now())), await hear(entry(KEY.lock, 'SECURED', s.clk.now()))],
        [[false, true, false], [true, true, false], [true, true, false], [true, true, true]], '9 a form we do not know: `odd`; keys that are none of ours: it speaks; a word of the lock we do not know proves nothing; one we know does');
    // driven, and not a word of it by the stream
    await s.run(MIN);
    const drove = async (km, spoke) => {
        s.press('refresh');
        await s.run(4000);
        s.f.put(KEY.odo_km, String(km), 'km', s.clk.now());
        if (spoke) s.S.live.msg(TOPIC, entry(KEY.fuel_l, '30', s.clk.now()));
        await s.run(3 * MIN);
        s.press('refresh');
        await s.run(4000);
        return [s.f1('odo_km'), s.status().stream.proved];
    };
    is([await drove(58230, true), await drove(58260, false)], [[58230, true], [58260, false]], '9 a poll brings more kilometres: with a message since the poll before, the stream stays proved; without one it is deaf');
    await s.end();

    // a good session that we end ourselves ends the count of the bad ones before it
    s = await coarseScene();
    await s.up();
    n = s.S.calls.length;
    s.S.script.push(...new Array(3).fill({ up: false, end: { why: 'closed' } }));
    s.S.live.finish({ why: 'closed', upMs: 2000 });
    await s.run(20 * MIN, () => s.S.calls.length >= n + 4);
    await s.run(MIN);
    n = s.S.calls.length;
    await s.run(HOUR, () => s.S.calls.length > n);
    await s.run(MIN);
    s.S.live.finish({ why: 'closed', upMs: 2000 });
    await s.run(100);
    const after = s.lines('cardata_stream', { result: 'closed' }).slice(-1)[0];
    ok(s.S.all[n - 1].rec.ended === 'renew' && after.wait_s === 10, '9 four lines that broke, then 45 good minutes ended by our own renewal: the next break waits 10 s, not the fifth step', [s.S.all[n - 1].rec.ended, after]);
    await s.end();

    // signed in anew while the stream waits for hours: he may have mended the portal
    s = await coarseScene();
    await s.up();
    n = s.S.calls.length;
    s.S.script.push(...new Array(8).fill({ up: false, end: { why: 'unauthorized', connack: 5 } }));
    s.S.live.finish({ why: 'closed', upMs: 2000 });
    await s.run(8 * HOUR, () => s.S.calls.length >= n + 5);
    await s.run(MIN);
    const long2 = s.c.state.stream.next - s.clk.now();
    s.press('disconnect');
    await s.till((v) => v.state === 'ready', 5 * MIN);
    s.S.script.splice(0);
    s.S.script.push({ up: false, end: { why: 'unauthorized', connack: 5 } });      // BMW may need minutes for a new permission
    n = s.S.calls.length;
    s.press('connect');
    await s.till((v) => v.state === 'wait', 5 * MIN);
    s.f.approve();
    await s.till((v) => v.state === 'on', 5 * MIN);
    const tOn = s.clk.now();
    await s.run(HOUR, () => s.S.calls.length > n + 1);
    ok(long2 > HOUR && s.S.calls[n].at - tOn <= 2 * MIN && s.S.calls[n + 1].at - s.S.calls[n].at <= 61000, '9 «Подключить BMW» anew while the stream had ' + Math.round(long2 / MIN) + ' minutes to wait: it is tried at once, and the count begins anew', [long2 / MIN, s.S.calls.slice(n).map((c) => (c.at - tOn) / 1000)]);
    await s.end();

    // without a stream the poll itself finds the state, and three event polls a day are all there is
    s = await scene();
    s.f.scope = 'authenticate_user openid cardata:api:read';
    await s.start();
    await s.connect();
    const kinds = [];
    for (let i = 0; i < 4; i++) {
        await s.run(s.status().api.next - s.clk.now() - MIN);
        s.f.put(KEY.lock, 'UNLOCKED', null, s.clk.now());
        n = pollsOf(s).length;
        await s.run(2 * MIN);                                              // the regular poll sees it a minute old
        const planned = s.status().api.next - s.state().f.lock.t;
        await s.run(11 * MIN);
        kinds.push([pollsOf(s).slice(n).map((r) => r.cls).join(''), planned === 10 * MIN + 30000]);
        s.f.put(KEY.lock, 'SECURED', null, s.clk.now());
        await s.run(30 * MIN);
    }
    is(kinds.map((x) => x[0]), ['pe', 'pe', 'pe', 'p'], '9 without a stream: the regular poll finds the car unlocked a minute ago and a confirming poll follows; the fourth of a day has no room and is dropped');
    ok(kinds.slice(0, 3).every((x) => x[1]) && s.lines('cardata_api', { kind: 'poll', result: 'skip', why: 'quota' }).length === 1 && classes(s).replace(/[^e]/g, '') === 'eee', '9 ... each at ten and a half minutes after BMW\'s time; the dropped one is said once');
    await s.end();

    ok(STREAMS.reduce((a, S) => a + S.calls.length, 0) >= 40 && STREAMS.every((S) => S.double === 0 && S.maxOpen <= 1), '9 over every scenario of this run: never a second session while one was open (' + STREAMS.reduce((a, S) => a + S.calls.length, 0) + ' sessions)', STREAMS.map((S) => S.double + '/' + S.maxOpen).filter((x) => x !== '0/1' && x !== '0/0'));
    // which keys the stream brings (0.41.1): names and counts, never a value, a place or a VIN
    s = await scene();
    await s.start();
    const heard = () => readJ(path.join(s.out, 'heard.json')), there = () => fs.existsSync(path.join(s.out, 'heard.json'));
    await s.connect();
    await s.up();
    await s.run(4000);
    ok(!there(), '9 heard.json: not there before the first message');
    const h0 = s.clk.now();
    s.S.live.msg(TOPIC, { vin: VIN, data: { 'vehicle.alien.word': { value: CN.secret, unit: 'canary', timestamp: iso(h0 - 1000) }, [KEY.fuel_l]: { value: 31, unit: 'l', timestamp: iso(h0 - 1000) }, [CN.place]: { value: CN.lat, timestamp: iso(h0) }, 'nothing of theirs': 1, ['vehicle.' + VIN + '/x']: 1 } });
    await s.run(2000);
    await until(there, 20000);
    const h1 = heard();
    is([h1.v, h1.since, h1.at, h1.msgs, h1.more, Object.keys(h1.keys).sort(), h1.keys['vehicle.alien.word'], h1.forms], [1, h0, h0, 1, 0, ['vehicle.alien.word', KEY.fuel_l].sort(), { n: 1, first: h0, last: h0 }, { 'data:map vin:text / timestamp:text unit:text value:text': 1 }],
        '9 ... then the names of its keys, ours or not, how often and when, and the message\'s form; no value, nothing about the place, no name that is not a key\'s');
    s.S.live.msg(TOPIC, entry('vehicle.alien.word', 'x', s.clk.now()));
    s.S.live.msg(TOPIC, { [VIN]: { a: 1 }, entityId: 'z' });              // a form that we do not know, the VIN as a member's name
    s.S.live.msg(GCID + '/WBA0CANARY0000025', formA({ 'vehicle.other.car': 1 }, s.clk.now()));
    s.S.live.msg(TOPIC, Object.assign(formA({ 'vehicle.other.car': 1 }, s.clk.now()), { vin: 'WBA0CANARY0000025' }));
    s.S.live.msg(TOPIC, '{"data":');
    const h2t = s.clk.now();
    await s.run(20000);
    ok(heard().msgs === 1, '9 ... written once a minute at most');
    await s.run(MIN);
    await until(() => heard().msgs === 3, 20000);                         // the write is real time: a busy machine
    const h2 = heard();
    is([h2.msgs, h2.keys['vehicle.alien.word'], Object.keys(h2.keys).length, Object.keys(h2.forms).sort()], [3, { n: 2, first: h0, last: h2t }, 2, ['data:map vin:text / timestamp:text unit:text value:text', 'entityId:text other:map', 'name:text timestamp:text value:text']],
        '9 ... counted on; another car\'s and what is not JSON do not count; a member named like a VIN is «other»');
    for (let i = 0; i < 3; i++) s.S.live.msg(TOPIC, Array.from({ length: 200 }, (x, j) => entry('vehicle.many.k' + (i * 200 + j), 'x', s.clk.now())));
    const h3t = s.clk.now();
    await s.stop();                                                        // what is only in memory is written at the end
    const h3 = heard();
    ok(Object.keys(h3.keys).length === 400 && h3.more === 202 && h3.msgs === 6 && h3.at === h3t, '9 ... at most 400 names, the rest is counted as `more`; the last minute is not lost when the container stops', [Object.keys(h3.keys).length, h3.more, h3.msgs]);
    await s.start();
    await s.up();
    s.S.live.msg(TOPIC, entry('vehicle.alien.word', 'x', s.clk.now()));
    await s.run(4000);
    await until(() => heard().msgs === 7, 20000);
    ok(heard().msgs === 7 && heard().since === h0 && heard().keys['vehicle.alien.word'].n === 3, '9 ... a restart goes on counting');
    await s.stop();
    const bad = Object.assign({}, h2, { forms: { ['data:' + VIN]: 1, 'x:text': 2 }, more: -1, keys: { 'vehicle.alien.word': { n: 2, first: h0, last: h0, value: CN.secret }, [CN.place]: { n: 1, first: h0, last: h0 }, 'vehicle.a': { n: 'x', first: h0, last: h0 }, 'vehicle.b': null, '../x': { n: 1, first: h0, last: h0 } } });
    fs.writeFileSync(path.join(s.out, 'heard.json'), JSON.stringify(bad));
    await s.start();
    await s.up();
    s.S.live.msg(TOPIC, entry('vehicle.c', 'x', s.clk.now()));
    await s.run(4000);
    await until(() => heard().msgs === 4, 20000);
    is([Object.keys(heard().keys).sort(), heard().keys['vehicle.alien.word'], heard().more, heard().forms], [['vehicle.alien.word', 'vehicle.c'], { n: 2, first: h0, last: h0 }, 0, { 'x:text': 2, 'name:text timestamp:text value:text': 1 }], '9 ... of a file that somebody spoiled only what fits is taken');
    s.press('disconnect');
    await s.till((v) => v.state === 'ready', MIN);
    await until(() => !there(), 20000);
    ok(!there(), '9 ... and «Отключить BMW» takes it away');
    await s.end();
    await checkFaults();
    const top = fs.readFileSync(path.join(SRV, 'cardata', 'main.js'), 'utf8').split('\nfunction start(')[0];
    ok(!/require\(['"]\.\/mqtt/.test(top) && /require\('\.\/mqtt'\)/.test(fs.readFileSync(path.join(SRV, 'cardata', 'main.js'), 'utf8')), '9 the real MQTT module is asked for inside start() only: main.js loads without it');
}

/** The entries of the fault memory (0.43.0): out/faults.json, addresses and codes alone. How a text is read: tools/faults_check.js. */
async function checkFaults() {
    const xml = (n, list, cut) => '<dtcData dtcCount="' + n + '" countEcuWithErrors="24">' + list.map((e) => '<dtc ecuAddress="' + e[0] + '" ecu="EcuCanary">' + e[1] + '</dtc>').join('') + (cut ? '' : '</dtcData>');
    let s = await scene();
    const file = path.join(s.out, 'faults.json'), got = () => readJ(file), t0 = s.clk.now() - 2 * HOUR, A = [24, 'CF3999'], B = [42, '0A1234'];
    s.f.put(KEY.dtc_n, xml(2, [A, B]), null, t0);
    await s.start();
    await s.connect();
    await until(got, 20000);
    const g1 = got();
    is([Object.keys(g1), g1.v, g1.at, g1.n, g1.whole, g1.list], [['v', 'at', 'n', 'whole', 'car', 'list'], 1, t0, 2, true, [A, B]], '9 faults.json: the first poll\'s entries with BMW\'s own time');
    ok(/^[0-9a-f]{16}$/.test(g1.car) && g1.car !== crypto.createHash('sha256').update(VIN).digest('hex').slice(0, 16) && JSON.stringify(s.state()).indexOf('CF3999') < 0 && s.f1('dtc_n') === 2, '9 ... a mark that says nothing of the VIN; state.json has the count alone, as before', g1.car);
    ok(s.lines('cardata_faults').length === 1 && s.logs.every((l) => !/CF3999|0A1234/.test(JSON.stringify(l))), '9 ... the log: how many, never a code', s.lines('cardata_faults'));
    await s.up();
    const t1 = s.clk.now() - 1000;
    s.S.live.msg(GCID + '/' + VIN, { vin: VIN, data: { [KEY.dtc_n]: { value: xml(3, [A, B], true), timestamp: iso(t1) } } });
    await s.run(4000);
    await until(() => got().at === t1, 20000);
    is([got().n, got().whole, got().list, got().car === g1.car], [3, false, [A, B], true], '9 ... by the stream too; one that was cut off says so');
    await s.stop();
    await s.start();
    ok(got() && got().at === t1, '9 ... a restart keeps it');
    is(Object.keys(s.keep()).sort(), ['applied', 'box', 'calls', 'car', 'cid', 'codes', 'lost', 'lost_n', 'pend', 'poll', 'proved', 'refresh', 'refreshes', 'rest', 'setup', 'tok', 'v'], '9 ... keep.json has not a member more than 0.42.0 reads: put back to it and brought forward again, the car has the same mark and the faults their history');
    s.f.put(KEY.dtc_n, xml(1, [A]), null, t1);
    await s.run(4 * HOUR, () => got().whole === true);
    is([got().at, got().whole, got().list, got().car === g1.car], [t1, true, [A], true], '9 ... the same time, now whole: taken');
    // as 0.41.1 left it: the count is known at this very time and there is no list yet
    await s.stop();
    fs.unlinkSync(file);
    await s.start();
    await s.run(4 * HOUR, () => !!got());
    is(got() && [got().at, got().list], [t1, [A]], '9 ... after an update from 0.41.1: the next poll brings the list, though its time is an old one');
    // a file that somebody spoiled, or another car's
    for (const bad of ['{', JSON.stringify(Object.assign({}, got(), { car: '0123456789abcdef' })), JSON.stringify(Object.assign({}, got(), { list: [[24, '<b>']] }))]) {
        await s.stop();
        fs.writeFileSync(file, bad);
        await s.start();
        await s.run(4 * HOUR, () => !!got() && got().list && got().list.length === 1 && got().list[0][1] === 'CF3999' && got().car === g1.car);
        is(got() && [got().car === g1.car, got().list], [true, [A]], '9 ... spoiled (' + bad.slice(0, 1) + bad.length + '): not believed, written anew by a poll');
    }
    await until(() => (s.status() || {}).state === 'on', 5000);
    s.press('disconnect');
    await s.till((v) => v.state === 'ready', MIN);
    await until(() => !fs.existsSync(file), 20000);
    ok(!fs.existsSync(file), '9 ... «Отключить BMW» takes it away');
    await s.end();
}

/* ---------------- 10. «Отключить BMW» ---------------- */

/** Every file under the scene's two folders: [relative name, text]. */
function filesOf(s) {
    const list = [];
    (function walk(dir) {
        let l = [];
        try { l = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
        l.forEach((x) => { const p = path.join(dir, x.name); if (x.isDirectory()) walk(p); else if (x.isFile()) list.push([path.relative(s.root, p), fs.readFileSync(p, 'latin1')]); });
    })(s.root);
    return list;
}
const LOGIN = ['canary-g', GCID, VIN, 'BOX-canary', 'DEVICE-canary', 'CNRY-', CLIENT];     // what a login leaves: none of it may stay
const leftOf = (s) => filesOf(s).filter((x) => LOGIN.some((w) => x[1].indexOf(w) >= 0)).map((x) => x[0]);

async function checkDisconnect() {
    let s = await scene();
    await s.start();
    await s.connect();
    await s.up();
    const sess = s.S.live;
    sess.msg(TOPIC, entry(KEY.lock, 'SECURED', s.clk.now()));
    await s.run(4000);
    const before = s.keep(), had = leftOf(s);
    ok(before.proved === true && had.join() === path.join('bmw-keys', 'keep.json'), '10 connected: the login is in keep.json and in no other file of the two folders', had);
    s.press('disconnect');
    await s.till((v) => v.state === 'ready', 30000);
    const del = s.f.of('delete')[0] || { headers: {} }, k = s.keep();
    ok(sess.rec.ended === 'stop' && s.S.open === 0 && s.S.calls.length === 1, '10 «Отключить BMW»: the stream\'s session is told «stop» and no other one is started');
    is([s.f.count('delete'), del.method, del.path, del.body, del.headers.authorization, s.f.deleted], [1, 'DELETE', '/customers/containers/BOX-canary-0001', '', 'Bearer ACCESS-canary-g1-xxxxxxxx', ['BOX-canary-0001']], '10 ... one DELETE of our container of keys');
    ok(del.streams === 0, '10 ... which leaves only after the session\'s socket is closed', del.streams);
    is([k.tok, k.pend, k.car, k.box, k.lost, k.proved, k.applied.disconnect_n, k.poll.ok, k.poll.try], [null, null, null, null, false, false, 1, null, null], '10 ... then one write: no tokens, no car, no container; the press is marked');
    is([k.calls.length, k.codes.length, k.lost_n, k.calls.map((e) => e[1]).join('')], [before.calls.length + 1, 1, 0, 'ssspes'.slice(0, before.calls.length) + 's'], '10 ... the ledger stays (BMW\'s day does not begin anew because we forgot), with the DELETE in it');
    is(leftOf(s), [], '10 ... no token, account id, VIN, container id or code in any file of either folder');
    const st = s.status();
    is([st.state, st.why, st.stream.state, st.stream.proved, st.api.ok, st.api.try, st.api.next, s.state().polled, s.state().f], ['ready', null, 'off', false, null, null, null, null, {}], '10 ... state.json is empty, the status says ready');
    ok(s.lines('cardata_ctl', { kind: 'disconnect', result: 'ok' }).length === 1 && s.lines('cardata_api', { kind: 'delete' })[0].status === 204, '10 ... said in the log');
    const r0 = s.f.reqs.length;
    await s.run(2 * HOUR);
    ok(s.f.reqs.length === r0 && s.S.calls.length === 1, '10 ... and nothing more is asked of BMW');
    s.press('connect');
    await s.till((v) => v.state === 'wait', MIN);
    s.f.approve();
    await s.till((v) => v.state === 'on' && v.api.ok !== null, 3 * MIN);
    is(apiOf(s).slice(-4), ['mappings', 'containers', 'create', 'poll'], '10 «Подключить BMW» again: everything anew');
    await s.end();

    // BMW refuses the polls of our container: its id is not forgotten, so it can still be deleted, and a new one is made
    s = await scene();
    await s.start({}, { workEveryMs: 20000 });
    await s.connect();
    s.f.next('poll', ...new Array(4).fill(exve(400, 'CU-400')));
    await s.run(40 * MIN, () => s.status().why === 'denied');
    s.press('disconnect');
    await s.till((v) => v.state === 'ready', MIN);
    s.f.script.poll = [];
    const gone = [s.f.count('delete'), s.f.deleted.join(), s.f.containers.filter((c) => c.name === 'catrec-state-1' && c.state !== 'DELETED').length, s.keep().box];
    await s.connect();
    is([gone, (s.keep().box || {}).id, s.status().why, s.f.count('create')], [[1, 'BOX-canary-0001', 0, null], 'BOX-canary-0002', null, 2], '10 the polls refused, then «Отключить BMW»: one DELETE of that container; «Подключить BMW» makes a new one');
    await s.end();

    // what the DELETE may answer
    for (const [name, answer, dels] of [['a 404', exve(404, 'CU-105'), 1], ['a 500', { status: 500 }, 1], ['held (no answer in its time)', 'hold', 1], ['a 401', exve(401, 'CU-102'), 1]]) {
        s = await scene();
        await s.start();
        await s.connect();
        s.f.next('delete', answer);
        const rf = s.f.count('refresh');
        s.press('disconnect');
        await s.till((v) => v.state === 'ready', 30000);
        ok(s.status().state === 'ready' && s.f.count('delete') === dels && s.keep().tok === null && leftOf(s).length === 0 && s.f.count('refresh') === rf, '10 the DELETE gets ' + name + ': asked once, the rest is left to BMW, everything is forgotten all the same', [s.status().state, s.f.count('delete')]);
        await s.end();
    }
    s = await scene();
    s.f.scope = 'authenticate_user openid cardata:api:read';
    await s.start();
    await s.connect();
    await s.run(59 * MIN + 30000);
    const a0 = s.f.reqs.filter((r) => r.on === 'auth').length;
    s.press('disconnect');
    await s.till((v) => v.state === 'ready', 30000);
    ok(s.f.count('delete') === 0 && s.f.reqs.filter((r) => r.on === 'auth').length === a0 && leftOf(s).length === 0, '10 a token with under a minute left: no DELETE and no refresh for it, everything is forgotten', [s.f.count('delete'), s.keep().tok]);
    await s.end();

    // a kill in the middle: all of it again
    s = await scene();
    await s.start();
    await s.connect();
    s.hold.delete_done = true;
    s.press('disconnect');
    await s.run(30000, () => s.reached.delete_done === 1);
    ok(s.reached.delete_done === 1 && s.f.deleted.length === 1 && s.keep().tok !== null && s.keep().applied.disconnect_n === 0, '10 a kill after the DELETE and before the write: BMW has no container, keep.json has everything');
    await s.kill();
    s.hold.delete_done = false;
    await s.start();
    await s.till((v) => v.state === 'ready', 30000);
    ok(s.f.count('delete') === 2 && s.lines('cardata_api', { kind: 'delete' }).slice(-1)[0].status === 404 && leftOf(s).length === 0 && s.keep().applied.disconnect_n === 1 && JSON.stringify(s.state().f) === '{}',
        '10 ... the next start does all of it again (the DELETE answers 404): nothing is left', [s.f.count('delete'), s.status().state]);
    await s.end();

    // while he is asked to approve: «Отменить»
    s = await scene();
    await s.start();
    s.press('connect');
    await s.till((v) => v.state === 'wait', MIN);
    const asks = s.f.reqs.length;
    s.press('disconnect');
    await s.till((v) => v.state === 'ready', 30000);
    await s.run(2 * MIN);
    ok(s.status().why === null && s.keep().pend === null && s.keep().applied.disconnect_n === 1 && s.f.reqs.length <= asks + 1 && s.f.count('delete') === 0 && s.lines('cardata_ctl', { kind: 'disconnect' })[0].why === 'cancel' && leftOf(s).length === 0,
        '10 «Отменить» while he is asked to approve: only the code goes, nothing is asked of BMW', [s.status(), s.f.reqs.length - asks]);
    s.press('disconnect');
    await s.run(10000);
    ok(s.status().applied.disconnect_n === 2 && s.status().state === 'ready' && s.lines('cardata_ctl', { kind: 'disconnect', result: 'skip' }).length === 1, '10 the button when nothing is connected: marked, nothing done');
    await s.end();

    // lost, then «Отключить BMW»: everything forgotten
    s = await scene();
    await s.start();
    await s.connect();
    s.f.next('refresh', oauth(400, 'invalid_grant'));
    await s.till((v) => v.state === 'lost', 2 * HOUR);
    ok(s.keep().car !== null && s.keep().box !== null, '10 lost: the car and the container\'s id are still kept');
    s.press('disconnect');
    await s.till((v) => v.state === 'ready', 30000);
    ok(s.keep().car === null && s.keep().box === null && s.keep().lost === false && s.keep().lost_n === 1 && s.f.count('delete') === 0 && leftOf(s).length === 0 && JSON.stringify(s.state().f) === '{}' && s.status().lost_n === 1,
        '10 ... «Отключить BMW» there: all forgotten (no DELETE: there is no token), lost_n stays', s.keep());
    await s.end();

    // the write that forgets cannot be made
    if (!IS_ROOT) {
        s = await scene();
        await s.start();
        await s.connect();
        fs.chmodSync(s.keys, 0o500);
        s.press('disconnect');
        await s.run(MIN);
        ok(s.status().state === 'on' && s.keep().tok !== null && s.f.count('delete') === 0, '10 keep.json cannot be written: nothing is forgotten until it is forgotten on the disk (and no request without its count)', [s.status().state, s.f.count('delete')]);
        fs.chmodSync(s.keys, 0o700);
        await s.till((v) => v.state === 'ready', 30000);
        ok(s.f.count('delete') === 1 && leftOf(s).length === 0, '10 ... and it is done as soon as it can be');
        await s.end();
    }
}

/* ---------------- 11. the files ---------------- */

async function checkFiles() {
    // every state through one scene, read by the reader of this check
    const bad0 = SHAPE.bad.length;
    let s = await scene();
    s.control({ v: 1, at: T0, connect_n: 7, disconnect_n: 3, refresh_n: 9 });
    await s.start();
    let st = s.status();
    is([st.state, st.applied, s.keep().applied, s.f.reqs.length], ['ready', { connect_n: 7, disconnect_n: 3, refresh_n: 9 }, { connect_n: 7, disconnect_n: 3, refresh_n: 9 }, 0], '11 a first start takes the buttons pressed before it as history: nothing is done');
    is([mode(path.join(s.keys, 'keep.json')), mode(s.keys), mode(path.join(s.keys, 'tmp')), mode(path.join(s.out, 'status.json')), mode(path.join(s.out, 'state.json')), mode(s.out), mode(path.join(s.data, 'tmp-c'))],
        [0o600, 0o700, 0o700, 0o600, 0o600, 0o700, 0o700], '11 keep.json 0600 in a folder made 0700 (it was 0755); status.json and state.json 0600');
    is([fs.readdirSync(s.keys).sort(), fs.readdirSync(s.out).sort(), fs.readdirSync(s.inDir), fs.readdirSync(path.join(s.data, 'tmp-c')), fs.readdirSync(path.join(s.keys, 'tmp'))], [['keep.json', 'tmp'], ['state.json', 'status.json'], ['control.json'], [], []],
        '11 the files: keep.json; status.json and state.json; nothing left in a tmp folder, nothing made in in/');
    s.press('connect');
    await s.till((v) => v.state === 'wait', MIN);
    s.state();
    s.f.approve();
    await s.till((v) => v.state === 'on' && v.why === 'setup', MIN);
    s.state();
    await s.till((v) => v.state === 'on' && v.api.ok !== null, 3 * MIN);
    s.state();
    await s.up();
    s.S.live.msg(TOPIC, entry(KEY.lock, 'UNLOCKED', s.clk.now()));
    await s.run(4000);
    s.status(); s.state();
    // the pulse while on, with nothing happening
    const at0 = s.status().at, seen = new Set();
    for (let i = 0; i < 6; i++) { await s.run(5 * MIN); seen.add(s.status().at); s.state(); }
    ok(seen.size === 6 && s.status().at - at0 >= 25 * MIN, '11 the pulse while connected: status.json every 5 minutes also when nothing changes', seen.size);
    // a restart keeps the picture
    const pic = JSON.stringify(s.state().f), polled = s.state().polled, polls = pollsOf(s).length;
    await s.stop();
    await s.start();
    await s.run(MIN);
    ok(JSON.stringify(s.state().f) === pic && s.state().polled === polled && pollsOf(s).length === polls && s.f1('lock') === 'unlocked', '11 a restart: state.json is read back and stays as it was, without a poll');
    await s.up();
    s.S.live.msg(TOPIC, entry(KEY.lock, 'SECURED', T0));
    await s.run(4000);
    ok(s.f1('lock') === 'unlocked', '11 ... and it is the baseline: a value older than what was read back changes nothing');
    s.f.next('refresh', oauth(400, 'invalid_grant'));
    await s.till((v) => v.state === 'lost', 2 * HOUR);
    s.status(); s.state();
    await s.end();
    s = await scene();
    await s.start({ RECV_BMW_CLIENT_ID: '' });
    s.status(); s.state();
    await s.end();
    const kinds = Object.keys(SHAPE.status).sort().join();
    ok(SHAPE.bad.length === bad0 && ['off', 'ready', 'wait', 'on', 'lost'].every((x) => SHAPE.status[x] > 0), '11 status.json in every state (' + kinds + '): exactly the keys and kinds of the contract', SHAPE.bad.slice(bad0, bad0 + 3));
    if (!ONLY) ok(SHAPE.bad.length === 0 && SHAPE.state > 300 && Object.keys(SHAPE.status).reduce((a, x) => a + SHAPE.status[x], 0) > 2000, '11 ... and so was every status.json (' + Object.keys(SHAPE.status).reduce((a, x) => a + SHAPE.status[x], 0) + ') and state.json (' + SHAPE.state + ') that this run has read', SHAPE.bad.slice(0, 3));
    is([statusFaults({ v: 1 }, T0).length > 0, stateFaults({ v: 1, at: T0, polled: null, f: { vin: { v: 'x', t: T0 } } }, T0), stateFaults({ v: 1, at: T0, polled: null, f: { lock: { v: 'open', t: T0 } } }, T0), stateFaults({ v: 1, at: T0, polled: null, f: { fuel_l: { v: 33, t: T0, unit: 'l' } } }, T0)],
        [true, ['a name that is not a field: vin'], ['field lock'], ['field fuel_l']], '11 ... (the reader does refuse what the contract does not have)');

    // in/ read-only for a whole run: the container reads it and nothing else
    if (!IS_ROOT) {
        s = await scene();
        const press = (kind) => { fs.chmodSync(s.inDir, 0o700); s.press(kind); fs.chmodSync(s.inDir, 0o500); };
        fs.chmodSync(s.inDir, 0o500);
        await s.start();
        press('connect');
        await s.till((v) => v.state === 'wait', MIN);
        s.f.approve();
        await s.till((v) => v.state === 'on' && v.api.ok !== null, 3 * MIN);
        await s.up();
        s.S.live.msg(TOPIC, formA({ [KEY.lock]: 'UNLOCKED', [KEY.fuel_l]: '30' }, s.clk.now()));
        await s.run(3 * MIN);
        press('refresh');
        await s.run(50 * MIN);
        await s.stop();
        await s.start();
        await s.run(40 * MIN);
        press('disconnect');
        await s.till((v) => v.state === 'ready', MIN);
        ok(s.status().state === 'ready' && s.status().applied.disconnect_n === 1 && pollsOf(s).length >= 4 && s.S.calls.length >= 3 && s.f.count('refresh') >= 1 && s.f.count('delete') === 1, '11 in/ read-only (0500) through a whole run: connect, polls, the stream, a refresh, a restart, disconnect', [s.status().state, pollsOf(s).length, s.S.calls.length]);
        ok(s.loud().length === 0 && s.logs.length > 25, '11 ... without one warn or error line (' + s.logs.length + ' lines)', s.loud().slice(0, 3));
        ok(fs.readdirSync(s.inDir).join() === 'control.json' && mode(s.inDir) === 0o500, '11 ... and nothing was made, renamed or removed in it');
        await s.end();
    }

    // what control.json can be
    s = await scene();
    await s.start();
    const ctl = path.join(s.inDir, 'control.json'), good = { v: 1, at: T0, connect_n: 1, disconnect_n: 0, refresh_n: 0 };
    const elsewhere = path.join(s.root, 'control.elsewhere.json');
    fs.writeFileSync(elsewhere, JSON.stringify(good));
    const variants = [
        ['a link to a good file', () => fs.symlinkSync(elsewhere, ctl), 'link'],
        ['5 MiB', () => fs.writeFileSync(ctl, JSON.stringify(Object.assign({ pad: 'x'.repeat(5 * 1024 * 1024) }, good))), 'too_big'],
        ['broken JSON', () => fs.writeFileSync(ctl, '{"v":1,"connect_n":1'), 'broken'],
        ['a counter of 1.5', () => s.control(Object.assign({}, good, { connect_n: 1.5 })), 'broken'],
        ['a counter of -1', () => s.control(Object.assign({}, good, { disconnect_n: -1 })), 'broken'],
        ['a counter of 1e12', () => s.control(Object.assign({}, good, { refresh_n: 1e12 })), 'broken'],
        ['a counter as a word', () => s.control(Object.assign({}, good, { connect_n: '1' })), 'broken'],
        ['a counter missing', () => s.control({ v: 1, at: T0, connect_n: 1, disconnect_n: 0 }), 'broken'],
        ['another version', () => s.control(Object.assign({}, good, { v: 2 })), 'broken'],
        ['a list', () => s.control([good]), 'broken'],
        ['a folder', () => fs.mkdirSync(ctl), 'not_file']
    ];
    let fifo = false;
    try { require('child_process').execFileSync('mkfifo', [path.join(s.root, 'probe.fifo')], { stdio: 'ignore' }); fifo = true; } catch (e) { fifo = false; }
    if (fifo) variants.push(['a FIFO', () => require('child_process').execFileSync('mkfifo', [ctl]), 'not_file']); else info('skip 11 control.json as a FIFO: no mkfifo here');
    const acted = [], reasons = [];
    for (const [, make] of variants) {
        try { fs.rmSync(ctl, { recursive: true, force: true }); } catch (e) { /* none */ }
        const n = s.lines('cardata_file', { name: 'control' }).length;
        make();
        await s.run(3 * MIN);
        const l = s.lines('cardata_file', { name: 'control' }).slice(n);
        acted.push(s.f.reqs.length + s.status().applied.connect_n + s.status().applied.disconnect_n + s.status().applied.refresh_n + (s.status().state === 'ready' ? 0 : 1));
        reasons.push([l.length >= 1 && l.length <= 4, (l[0] || {}).reason].join());
    }
    is(acted, variants.map(() => 0), '11 control.json as ' + variants.map((x) => x[0]).join(', ') + ': no press, nothing is done');
    is(reasons, variants.map((x) => [true, x[2]].join()), '11 ... said once a minute at most, with the reason');
    fs.rmSync(ctl, { recursive: true, force: true });
    const quiet = s.lines('cardata_file', { name: 'control' }).length;
    await s.run(3 * MIN);
    s.control(good);
    await s.till((v) => v.state === 'wait', MIN);
    ok(s.status().state === 'wait' && s.status().applied.connect_n === 1 && s.lines('cardata_file', { name: 'control' }).length === quiet, '11 no control.json at all is no trouble (not a word in the log); a good one is taken');
    s.control(Object.assign({}, good, { connect_n: 1, disconnect_n: 40 }));
    await s.till((v) => v.state === 'ready', MIN);
    ok(s.status().applied.disconnect_n === 40, '11 a counter that jumps is applied once, to its number');
    await s.end();

    // keep.json that cannot be read now: no flow, never written over
    if (!IS_ROOT) {
        s = await scene();
        await s.start();
        await s.connect();
        await s.stop();
        const file = path.join(s.keys, 'keep.json'), bytes = fs.readFileSync(file, 'latin1'), r0 = s.f.reqs.length, sc0 = s.S.calls.length;
        fs.chmodSync(file, 0);
        await s.start();
        await s.run(10 * MIN);
        st = s.status();
        const said = s.lines('cardata_file', { name: 'keep', reason: 'EACCES' }).length;
        fs.chmodSync(file, 0o600);
        ok(st.state === 'off' && st.why === 'keys_dir' && s.f.reqs.length === r0 && s.S.calls.length === sc0 && fs.readFileSync(file, 'latin1') === bytes && said >= 9 && said <= 12, '11 keep.json unreadable (0000): no flow at all, the file is not written over, said once a minute', [st.state, st.why, said]);
        await s.run(2 * MIN, () => s.status().state === 'on');
        s.clk.base = 3;
        await s.run(MIN);
        ok(s.status().state === 'on' && tokenOf(s) === 'g1' && s.f.reqs.filter((r) => r.on === 'auth').length === 2, '11 ... readable again: within a minute it goes on with the tokens it has, without a new login', s.status().state);
        await s.end();
    }
    // broken, or of a version we do not know: set aside
    for (const [name, text] of [['broken', '{"v":1,"tok":{"access":"ACCESS-canary-g1'], ['of another version', JSON.stringify({ v: 2, tok: { access: 'ACCESS-canary-g1-xxxxxxxx' } })], ['a list', '[1,2]']]) {
        s = await scene();
        fs.writeFileSync(path.join(s.keys, 'keep.json'), text, { mode: 0o644 });
        fs.writeFileSync(path.join(s.keys, 'keep.json.bad'), 'an older one');
        await s.start();
        const badFile = path.join(s.keys, 'keep.json.bad');
        ok(s.status().state === 'ready' && fs.readFileSync(badFile, 'utf8') === text && mode(badFile) === 0o600 && s.keep().v === 1 && s.keep().tok === null && s.lines('cardata_file', { name: 'keep', reason: 'broken' }).length === 1 && s.f.reqs.length === 0,
            '11 keep.json ' + name + ': set aside as keep.json.bad (0600, the last one only), a first start, one line', s.status());
        await s.end();
    }
    s = await scene();
    const target = path.join(s.root, 'keep.elsewhere.json'), hostile = { v: 1, tok: { access: 'ACCESS-canary-g1-xxxxxxxx', refresh: 'REFRESH-canary-g1-xxxxxxxx', id: ID(1), gcid: GCID, got: T0, exp: T0 + HOUR, api: true, stream: true }, cid: 'x' };
    fs.writeFileSync(target, JSON.stringify(hostile));
    fs.symlinkSync(target, path.join(s.keys, 'keep.json'));
    await s.start();
    await s.run(3 * MIN);
    ok(s.status().state === 'off' && s.status().why === 'keys_dir' && fs.readFileSync(target, 'utf8') === JSON.stringify(hostile) && fs.lstatSync(path.join(s.keys, 'keep.json')).isSymbolicLink() && s.f.reqs.length === 0 && s.lines('cardata_file', { name: 'keep', reason: 'link' }).length >= 1,
        '11 keep.json as a link: not followed, not replaced, nothing is asked', s.status());
    await s.end();
    // every member is checked for its type
    s = await scene();
    const cidOk = crypto.createHash('sha256').update(CLIENT).digest('hex').slice(0, 16);
    fs.writeFileSync(path.join(s.keys, 'keep.json'), JSON.stringify({
        v: 1, cid: cidOk, applied: { connect_n: -1, disconnect_n: 'x', refresh_n: 2147483648 }, pend: 'yes',
        tok: { access: 'ACCESS-canary-g1\r\nX-Evil: 1', refresh: 'REFRESH-canary-g1-xxxxxxxx', id: ID(1), gcid: GCID, got: T0, exp: T0 + HOUR, api: true, stream: true },
        lost: 'no', lost_n: -5, car: { vin: 'not a vin', gcid: GCID }, box: { id: 'a/b', keys: 1 }, calls: [[T0, 'x'], 'y', [T0], [T0 - 1000, 'p'], null], codes: 'none', refreshes: [T0, 'x', -1],
        poll: { try: 'x', ok: -1, fails: 1.5, confirm: {}, confirm_last: [] }, setup: 7, rest: 'tomorrow', refresh: null, proved: 'yes', __proto__: { tok: 1 }, extra: 'ExtraCanary'
    }));
    await s.start();
    const kk = s.c.state.keep;                                             // what it made of the file (the file itself is left until there is something to save)
    is([s.status().state, kk.tok, kk.pend, kk.applied, kk.lost, kk.lost_n, kk.car, kk.box, kk.calls, kk.codes, kk.refreshes, kk.poll, kk.setup, kk.rest, kk.refresh, kk.proved, kk.extra, s.f.reqs.length],
        ['ready', null, null, { connect_n: 0, disconnect_n: 0, refresh_n: 0 }, false, 0, null, null, [[T0 - 1000, 'p']], [], [T0], { try: null, ok: null, fails: 0, confirm: null, confirm_last: null }, { next: 0, fails: 0, denied: 0, why: null }, null, { bad: 0, next: 0 }, false, undefined, 0],
        '11 keep.json with members of the wrong kind (a token with a line break among them): each is its empty value, nothing of it goes out');
    await s.end();

    // what a crash left in the tmp folders; a start without tokens empties state.json
    s = await scene();
    fs.mkdirSync(path.join(s.data, 'tmp-c'), { recursive: true });
    fs.mkdirSync(path.join(s.keys, 'tmp'));
    fs.mkdirSync(s.out);
    ['tmp-c', null].forEach((d) => { const dir = d ? path.join(s.data, d) : path.join(s.keys, 'tmp'); fs.writeFileSync(path.join(dir, '4242.7.0a1b2c3d.tmp'), 'half a file'); fs.writeFileSync(path.join(dir, 'notes.txt'), 'someone\'s'); });
    fs.writeFileSync(path.join(s.out, 'state.json'), JSON.stringify({ v: 1, at: T0 - HOUR, polled: T0 - HOUR, f: { lock: { v: 'unlocked', t: T0 - HOUR } } }));
    await s.start();
    is([fs.readdirSync(path.join(s.data, 'tmp-c')), fs.readdirSync(path.join(s.keys, 'tmp')), s.state().f, s.state().polled], [['notes.txt'], ['notes.txt'], {}, null],
        '11 a start: a tmp file that a crash left is removed by its name, nothing else is; without tokens state.json is emptied');
    // a status that cannot be written is tried again
    if (!IS_ROOT) {
        fs.chmodSync(s.out, 0o500);
        s.press('connect');
        await s.run(30000);
        const stale = s.status();
        fs.chmodSync(s.out, 0o700);
        await s.run(4000);
        ok(stale.state === 'ready' && s.status().state === 'wait' && s.lines('cardata_file', { name: 'status' }).length === 1, '11 status.json cannot be written: said, and written at the next look once it can be', [stale.state, s.status().state]);
    }
    await s.end();
}

/* ---------------- 12. secrets and logs ---------------- */

async function checkSecrets() {
    // one more run of everything, so that this section stands on its own
    const s = await scene();
    s.f.extra[CN.place] = { value: CN.lat, unit: 'degrees', timestamp: iso(T0 - HOUR) };
    s.f.next('code', oauth(500, 'server_error'));
    await s.start();
    s.press('connect');
    await s.run(30000);
    s.press('connect');
    await s.till((v) => v.state === 'wait', MIN);
    s.snap();
    s.f.next('token', oauth(400, 'slow_down'));
    s.f.approve();
    s.f.next('mappings', exve(500, 'CU-500'));
    await s.till((v) => v.state === 'on' && v.api.ok !== null, 5 * MIN);
    await s.up();
    s.S.live.msg(TOPIC, formA({ [KEY.lock]: 'UNLOCKED', [CN.place]: CN.lat, [KEY.door_fd]: 'WEIRD_WORD' }, s.clk.now()));
    s.S.live.msg(GCID + '/WBA0CANARY0000025', formA({ [KEY.lock]: 'SECURED' }, s.clk.now()));
    s.f.next('poll', exve(403, 'CU-104'), exve(401, 'CU-102'), 'html');
    await s.run(3 * HOUR);
    s.snap();
    s.f.next('refresh', oauth(400, 'invalid_grant'));
    await s.till((v) => v.state === 'lost', 2 * HOUR);
    s.snap();
    s.press('disconnect');
    await s.till((v) => v.state === 'ready', MIN);
    const verifiers = s.f.of('token').map((r) => r.form.code_verifier).filter(Boolean);
    await s.end();

    const lines = LOGS.map((l) => JSON.stringify(Object.assign(JSON.parse(l), { t: null })));
    const inAny = (list, word) => list.filter((x) => (typeof x === 'string' ? x : x.text).indexOf(word) >= 0);
    // a file's name; one that was on its way through a tmp folder when it was copied counts as what it was becoming
    const kind = (x) => (/\.tmp$/.test(x.file) ? (/"state":/.test(x.text) ? 'status.json' : /"polled":/.test(x.text) ? 'state.json' : /"applied":/.test(x.text) ? 'keep.json' : /"forms":/.test(x.text) ? 'heard.json' : 'tmp') : path.basename(x.file));
    const names = (list) => Array.from(new Set(list.map(kind))).sort().join();
    const floor = !ONLY;
    if (floor) ok(lines.length > 2000 && SNAP.data.length > 300 && SNAP.keys.length > 150 && SEEN.reqs > 1500, '12 the sample: ' + lines.length + ' log lines, ' + SNAP.data.length + ' files of the data folders and ' + SNAP.keys.length + ' of the keys folders as they stood, ' + SEEN.reqs + ' requests', [lines.length, SNAP.data.length, SNAP.keys.length, SEEN.reqs]);
    else info('12 run alone: ' + lines.length + ' log lines, ' + SNAP.data.length + ' + ' + SNAP.keys.length + ' files (the floors are for the whole run)');
    const login = ['canary-g', 'ACCESS-canary', 'REFRESH-canary', 'IDTOKEN-canary', GCID, 'gcid-canary', VIN, 'WBA0CANARY', 'BOX-canary', 'DEVICE-canary'].concat(verifiers);
    const inLines = login.concat([CLIENT, 'client-canary', 'CNRY-', 'oneid', 'user_code', CN.secret, CN.lat, 'currentLocation', 'DescriptionCanary', 'TitleCanary', 'TextCanary', 'EcuCanary', 'bmwgroup', '127.0.0.1', 'localhost', 'http', 'vehicle.']).filter((w) => inAny(lines, w).length);
    ok(inLines.length === 0 && verifiers.length > 0, '12 in no log line: a token, the account id, the VIN, the container\'s id, the device code, the verifier, the Client ID, the code for the owner, BMW\'s link, a host, a key of BMW\'s, an error\'s text, a place', inLines.map((w) => w + ': ' + inAny(lines, w)[0]).slice(0, 3));
    const inData = login.concat([CLIENT, 'client-canary', CN.secret, CN.lat, 'currentLocation', 'DescriptionCanary', 'TitleCanary', 'TextCanary', 'EcuCanary', '127.0.0.1', 'vehicle.', 'error']).filter((w) => inAny(w === 'vehicle.' ? SNAP.data.filter((x) => kind(x) !== 'heard.json') : SNAP.data, w).length);      // the names of the keys are what heard.json is for
    ok(inData.length === 0, '12 in no file under a data folder: a token, the account id, the VIN, the container\'s id, the device code, the verifier, the Client ID, an error\'s text, a place, a key of BMW\'s', inData.map((w) => w + ' in ' + names(inAny(SNAP.data, w))));
    is([names(inAny(SNAP.data, 'CNRY-')), names(inAny(SNAP.data, 'bmwgroup')), names(SNAP.data.filter((x) => ['notes.txt', '.probe.json', 'tmp'].indexOf(kind(x)) < 0))], ['status.json', 'status.json', 'basic.json,control.json,faults.json,heard.json,state.json,status.json'], '12 the code for the owner and BMW\'s link: in status.json alone (while he is asked), of the six files there are');
    const waiting = SNAP.data.filter((x) => path.basename(x.file) === 'status.json' && x.text.indexOf('CNRY-') >= 0);
    ok(waiting.length > 0 && waiting.every((x) => JSON.parse(x.text).state === 'wait'), '12 ... and only in the state «wait»', waiting.length);
    const holders = login.slice(0, 10).map((w) => names(inAny(SNAP.keys, w)));
    ok(holders.every((n) => n === 'keep.json' || n === 'keep.json,keep.json.bad') && inAny(SNAP.keys, 'canary-g').length > (floor ? 50 : 0), '12 the tokens, the account id, the VIN, the container\'s id and the device code are in keep.json, where they belong', holders);
    const inKeys = [CLIENT, 'client-canary', CN.lat, 'currentLocation', 'DescriptionCanary', 'TitleCanary', 'TextCanary', 'EcuCanary', '127.0.0.1', 'vehicle.'].filter((w) => inAny(SNAP.keys, w).length);
    ok(inKeys.length === 0 && inAny(SNAP.keys, CN.secret).length === 0, '12 the Client ID is in no file at all; no error\'s text, no place and no key of BMW\'s in the keys folder either', inKeys.concat(names(inAny(SNAP.keys, CN.secret))));
    // the log's own rules
    ok(C.REFUSED.length === 0 && C.LOG_FIELDS.join() === 'wait_s,via,lag_s' && C.LOG_FIELDS.every((n) => !Log.NEVER.has(n)), '12 the log: no field refused, none of the names that could carry a secret', C.REFUSED);
    const FIELDS_OF = {
        cardata_start: ['version', 'result', 'why'], cardata_setting: ['name'], cardata_dir: ['name', 'reason', 'msg'], cardata_file: ['name', 'reason'], cardata_ctl: ['kind', 'n', 'result', 'why'],
        cardata_auth: ['kind', 'result', 'status', 'why', 'code', 'ms'], cardata_api: ['kind', 'result', 'status', 'code', 'why', 'n', 'used', 'ms', 'wait_s'],
        cardata_stream: ['result', 'status', 'code', 'n', 'ms', 'wait_s', 'why'], cardata_seen: ['name', 'via', 'lag_s', 'detail'], cardata_faults: ['n', 'result'], cardata_value: ['name', 'why', 'detail'], cardata_stop: [], cardata_main: ['name', 'msg']
    };
    const odd = [], events = {};
    LOGS.forEach((l) => {
        const o = JSON.parse(l), allowed = FIELDS_OF[o.ev];
        events[o.ev] = (events[o.ev] || 0) + 1;
        if (!allowed) { odd.push('an event that is not in the list: ' + o.ev); return; }
        Object.keys(o).forEach((k) => { if (['t', 'lvl', 'ev'].indexOf(k) < 0 && allowed.indexOf(k) < 0) odd.push(o.ev + ' has ' + k); });
        ['kind', 'result', 'why', 'name', 'via', 'code', 'reason', 'detail'].forEach((k) => { if (typeof o[k] === 'string' && !/^[A-Za-z0-9_.-]{1,40}$/.test(o[k])) odd.push(o.ev + ' ' + k + ' is no plain word'); });
    });
    ok(odd.length === 0, '12 every line is one of the events of CARDATA.md with its own fields, and its words are plain words', Array.from(new Set(odd)).slice(0, 5));
    const must = ['cardata_start', 'cardata_ctl', 'cardata_auth', 'cardata_api', 'cardata_stream', 'cardata_seen', 'cardata_value', 'cardata_stop'].concat(floor ? ['cardata_setting', 'cardata_dir', 'cardata_file'] : []);
    ok(must.every((e) => events[e] > 0) && !events.cardata_main, '12 ... each event was seen (' + Object.keys(events).sort().map((e) => e.replace('cardata_', '') + ' ' + events[e]).join(', ') + '), and never an unexpected error', must.filter((e) => !events[e]).concat(events.cardata_main ? ['cardata_main'] : []));
    is(LOGS.map((l) => JSON.parse(l)).filter((o) => o.ev === 'cardata_value' && o.detail).map((o) => o.detail).filter((d) => !/^[A-Z_]{2,24}$/.test(d)), [], '12 a word of BMW\'s that we did not know is logged only when it is one');
    // who reads the Client ID, who names BMW's hosts
    const read = (f) => fs.readFileSync(path.join(SRV, f), 'utf8');
    const reads = /(?:\benv\b|process\.env)\s*(?:\.\s*RECV_BMW_CLIENT_ID\b|\[\s*['"`]RECV_BMW_CLIENT_ID)|Config\.\w+\([^)]*RECV_BMW_CLIENT_ID/;
    const code = ['receiver.js'].concat(...['lib', 'cams', 'tg', 'cardata'].map((d) => fs.readdirSync(path.join(SRV, d)).filter((f) => /\.js$/.test(f)).map((f) => d + '/' + f)));
    is(code.filter((f) => reads.test(read(f))), ['cardata/main.js'], '12 RECV_BMW_CLIENT_ID is read by server/cardata/main.js alone');
    const own4 = ['cardata/main.js', 'cardata/bmw.js', 'cardata/keys.js', 'cardata/plan.js'];
    is(fs.readdirSync(path.join(SRV, 'cardata')).filter((f) => /\.js$/.test(f)).map((f) => 'cardata/' + f).filter((f) => /customer\.bmwgroup\.com|api-cardata\.bmwgroup\.com/.test(read(f))), ['cardata/bmw.js'], '12 BMW\'s two hosts are named in server/cardata/bmw.js alone');
    ok(fs.readdirSync(path.join(SRV, 'cardata')).every((f) => /\.js$/.test(f)), '12 server/cardata holds .js files only (the folder goes into the image whole)');
    const core = ['fs', 'path', 'crypto', 'tls', 'http', 'https'], wants = [];
    own4.forEach((f) => { const re = /require\(\s*['"]([^'"]+)['"]\s*\)/g; let m = re.exec(read(f)); while (m) { if (core.indexOf(m[1]) < 0 && !/^\.\.?\//.test(m[1])) wants.push(f + ' ' + m[1]); m = re.exec(read(f)); } });
    is(wants, [], '12 no package: the four files need core modules and files of this repository only');
    ok(own4.every((f) => !/console\.|process\.stdout|process\.stderr/.test(read(f))) && !/\.message\b/.test(read('cardata/main.js') + read('cardata/bmw.js')), '12 they write to the log through lib/log.js only, and never an error\'s own message');
    ok(!/error_description|exveErrorMsg|exveNote|exveErrorRef/.test(read('cardata/main.js') + read('cardata/keys.js') + read('cardata/plan.js')), '12 ... the texts of BMW\'s errors are not even named outside the client, which drops them');
    ok(/^const PLACE_RE = /m.test(read('cardata/keys.js')) && !/location|latitude|longitude/i.test(read('cardata/keys.js').replace(/^const PLACE_RE = .*$/m, '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')), '12 no key of a place anywhere in keys.js, but for the rule that keeps their names out of heard.json');
    ok(!SEEN.late.length && !SEEN.early.length && STREAMS.every((S) => S.double === 0 && S.maxOpen <= 1), '12 over the whole run: every request was counted on the disk before it left, no token was used before it was saved, never two stream sessions', SEEN.late.concat(SEEN.early).slice(0, 3));
    // the fuse itself: a raw socket to another host is stopped and counted (the made-up tries are taken out of the list again)
    const fuseAt = NET_BAD.length, tries = [() => net.connect({ host: 'broker.example.invalid', port: 9000 }), () => net.createConnection(9000, 'broker.example.invalid'), () => new net.Socket().connect(9000, 'broker.example.invalid'),
        () => tls.connect({ host: 'broker.example.invalid', port: 9000 }), () => https.request({ hostname: 'api.example.invalid', path: '/' }), () => http.get('http://api.example.invalid/')];
    const stopped = tries.map((go) => { try { go(); return 'went'; } catch (e) { return e.code; } });
    const counted = NET_BAD.length - fuseAt;
    NET_BAD.length = fuseAt;
    is([stopped, counted], [tries.map(() => 'EFUSE'), tries.length], '12 the fuse of this check does stop a raw socket, a TLS socket and a request to any host but 127.0.0.1');
    const hookBad = FAKES.reduce((a, x) => a.concat(x.hookErrors), []), strays = FAKES.reduce((a, x) => a + x.reqs.filter((r) => r.on === 'other' || r.route === 'none').length, 0);
    ok(!hookBad.length && strays === 0, '12 ... and BMW was never asked anything but its nine routes; the redirect\'s target never saw a request', hookBad.slice(0, 2).concat([strays]));
}

async function checkBasic() {
    const file = (s) => path.join(s.out, 'basic.json'), asks = (s) => s.f.of('basic');
    let s = await scene();
    await s.start();
    await s.connect();
    const p0 = pollsOf(s)[0].at;
    ok(asks(s).length === 0 && !fs.existsSync(file(s)), '13 not asked before the car has answered a poll, and there is no file');
    await s.run(5 * MIN);
    const a = asks(s)[0] || { headers: {} };
    is([asks(s).length, a.method, a.path, a.body, a.headers['x-version'], a.cls, a.at >= p0 + 2 * MIN && a.at < p0 + 2 * MIN + 5000], [1, 'GET', '/customers/vehicles/' + VIN + '/basicData', '', 'v1', 's', true], '13 one request, two minutes after the first poll, counted as every other one');
    const b = readJ(file(s)) || {};
    is([Object.keys(b).sort().join(), b.v, b.at, b.next, /^[0-9a-f]{16}$/.test(b.car)], ['at,car,card,next,v', 1, a.at, a.at + 180 * DAY, true], '13 the file: its members and no other');
    is(b.card, { make: 'BMW', model: 'M240i xDrive', series: 'G42', engine: 'B58B', year: 2022, power: 'petrol', turbo: true, gear: null, awd: true, kw: null }, '13 ... the ten values, the gearbox and the power left open');
    is([mode(file(s)), s.status().api.used, s.status().why], [0o600, 5, null], '13 ... 0600, one more in the count, nothing on the page');
    ok(!/canary|WBA0|Colour|Country|Option/i.test(fs.readFileSync(file(s), 'utf8')) && !/M240i|G42|B58|WBA0|Colour|Country|Option/i.test(JSON.stringify(s.logs)) && !/M240i|G42|Colour|Option/i.test(fs.readFileSync(path.join(s.keys, 'keep.json'), 'utf8')), '13 no VIN, colour, country or option in it; not a word of it in a log line or in keep.json');
    is(s.lines('cardata_api', { kind: 'basic' }).map((l) => [l.lvl, l.result, l.status, l.why, l.n]), [['info', 'ok', 200, 's', 8]], '13 the log: how it went and how many values');
    await s.stop();
    await s.start();
    await s.run(3 * HOUR);
    ok(asks(s).length === 1 && fs.existsSync(file(s)), '13 a restart and three hours: not again');
    is(pollsOf(s).slice(0, 4).map((r, i, l) => (i ? Math.round((r.at - l[i - 1].at) / 1000) : 0)).slice(1).every((x) => x <= 2164), true, '13 ... the polls keep their pace');

    // 180 days later; the file of a later or earlier clock
    await s.stop();
    fs.writeFileSync(file(s), JSON.stringify(Object.assign({}, b, { at: b.at - 181 * DAY, next: b.at - DAY })));
    s.f.basic = Object.assign({}, s.f.basic, { modelName: 'M240i', engine: 'N20B' });
    await s.start();
    await s.run(40 * MIN);
    is([asks(s).length, (readJ(file(s)).card || {}).model, readJ(file(s)).card.engine], [2, 'M240i', 'N20B'], '13 after 180 days: once more, and what is new stands');

    // another car's file
    await s.stop();
    fs.writeFileSync(file(s), JSON.stringify(Object.assign({}, b, { car: '0123456789abcdef' })));
    await s.start();
    await s.run(40 * MIN);
    ok(asks(s).length === 3 && readJ(file(s)).car === b.car, '13 the file of another car is not taken: asked anew', [asks(s).length]);
    s.press('disconnect');
    await s.till((v) => v.state === 'ready', MIN);
    ok(!fs.existsSync(file(s)), '13 «Отключить BMW»: the file is gone');
    await s.end();

    // what is no answer
    const cases = [
        ['403', exve(403, 'CU-104'), 30 * DAY, 'denied'], ['404', exve(404, 'CU-120'), 30 * DAY, 'denied'], ['401', exve(401, 'CU-102'), 30 * DAY, 'denied'], ['500', exve(500, 'CU-500'), DAY, 'again'], ['a page', 'html', DAY, 'again'], ['a list', { status: 200, json: [1] }, DAY, 'again'],
        ['nothing in it', { status: 200, json: {} }, 30 * DAY, 'ok'], ['other types', { status: 200, json: { brand: 5, modelName: { x: 1 }, engine: [], constructionDate: 7, seriesDevt: null, driveTrain: 'WARP' } }, 30 * DAY, 'ok'], ['a motorcycle', { status: 200, json: { brand: 'BMW Motorrad', modelName: 'R 1250 GS' } }, 30 * DAY, 'ok'], ['the line cut', 'drop', DAY, 'again']
    ];
    for (const [name, answer, wait, result] of cases) {
        s = await scene();
        s.f.next('basic', answer);
        await s.start();
        await s.connect();
        await s.run(3 * MIN);
        const x = readJ(file(s)) || {}, at = asks(s).length && asks(s)[0].at, polls = pollsOf(s).length;
        await s.run(75 * MIN);
        const l = s.lines('cardata_api', { kind: 'basic' });
        ok(asks(s).length === 1 && x.card === null && x.next - at >= wait && x.next - at < wait + 60000 && l.length === 1 && l[0].result === result && s.status().why === null && s.status().state === 'on' && s.f.count('refresh') <= 1 && s.keep().setup.why === null && pollsOf(s).length === polls + 2,
            '13 ' + name + ': said in the log, asked again after a long wait, and nothing else changes', [asks(s).length, x, l.map((y) => y.result), s.status().why, pollsOf(s).length - polls, s.keep().setup]);
        await s.end();
    }
    // BMW's day is used up: that is so for every request
    s = await scene();
    s.f.next('basic', exve(429, 'CU-429'));
    await s.start();
    await s.connect();
    await s.run(3 * MIN);
    ok(s.status().why === 'limit' && s.keep().rest > s.clk.now(), '13 429: the rest of the day, as for every request');
    await s.end();

    // a full ledger: the polls first
    s = await scene();
    await s.start();
    await s.connect();
    await s.stop();
    const k = s.keep(), base = s.clk.now();
    k.calls = Array.from({ length: 49 }, (x, i) => [base - 20 * HOUR + i * 10 * MIN, i < 40 ? 'p' : 's']);
    k.poll.try = base;
    k.poll.ok = base;
    fs.writeFileSync(path.join(s.keys, 'keep.json'), JSON.stringify(k));
    await s.start();
    await s.run(20 * MIN);
    ok(asks(s).length === 0 && !fs.existsSync(file(s)) && s.loud().length === 0, '13 no room in the 24 hours: not asked, no warning', [asks(s).length, s.loud()]);
    await s.run(5 * HOUR);
    ok(asks(s).length === 1 && !!readJ(file(s)).card, '13 ... and asked once there is', [asks(s).length]);
    await s.end();
}

/* ---------------- the sections ---------------- */

const ALL = [checkKeys, checkPlan, checkOff, checkConnect, checkSetup, checkPolls, checkAnswers, checkRefresh, checkStream, checkDisconnect, checkFiles, checkSecrets, checkBasic];

async function main() {
    const t0 = Date.now();
    const limit = FSYNC ? 1800 : 600;
    const watchdog = setTimeout(() => { console.log('FAIL cardata_check did not finish in ' + limit + ' s'); process.exit(1); }, limit * 1000);
    watchdog.unref();
    if (!FSYNC) {                                                          // see the header: the writes are real, their fsync is not waited for
        const h = await fs.promises.open(__filename, 'r');
        Object.getPrototypeOf(h).sync = function () { return Promise.resolve(); };
        await h.close();
    }
    try {
        for (let i = 0; i < ALL.length; i++) {
            if (!want(i + 1)) continue;
            const t1 = Date.now();
            await ALL[i]();
            if (VERBOSE) info('section ' + (i + 1) + ': ' + ((Date.now() - t1) / 1000).toFixed(1) + ' s');
        }
    } finally { rmAll(); }
    ok(!NET_BAD.length, 'the network fuse: nothing but 127.0.0.1', NET_BAD);
    console.log((failed ? 'FAIL' : 'ok') + ' cardata_check: ' + passed + ' passed, ' + failed + ' failed (' + ((Date.now() - t0) / 1000).toFixed(1) + ' s)');
    process.exit(failed ? 1 : 0);
}

main();
