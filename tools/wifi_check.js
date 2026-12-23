'use strict';
/**
 * wifi_check.js - the search for a known Wi-Fi when parked (shared/wifi_seek.js, Cat Clusters 0.37), the link to the
 * root helper (shared/helper_link.js). The recorder's side (setSeek) is in tools/rec_check.js, the helper itself in
 * tools/mirror_helper_check.js.
 *
 *   node tools/wifi_check.js [--verbose]
 *
 * One line per check ("ok", "FAIL"), exit 1 on any failure. Node 8 or later (the car's 8.16.2), core modules only.
 *   W1 never while driving, never without a drive before, never within 150 s of a wake, never without something to send
 *      or a saved network, Wi-Fi off or no uplink.
 *   W2 parked after a drive (P, still 2 s): scans at once, at 10, 25 and 55 s, then each minute while the trip is open;
 *      the trip closed: at once, each 10 s for 2 min, then each 30 s, 10 min at most.
 *   W3 joined: no more scans, onOnline once a parking, hurry on while parked, off when it moves or the window ends.
 *   W4 the button now(): up to 3 scans 10 s apart, then «notfound» for a while; not while moving; ends when online.
 *   W5 view() in each state; an onChange per change; no network name in it or in the log.
 *   W6 the status file: broken, huge, missing, other types: no throw.
 *   W7 helper_link: the codes, 'nohelper' without a socket, on silence, garbage and an unknown code; the map's log.
 */
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const WifiSeek = require(path.join(ROOT, 'shared', 'wifi_seek.js'));
const HelperLink = require(path.join(ROOT, 'shared', 'helper_link.js'));
const VERBOSE = process.argv.indexOf('--verbose') >= 0;
const T = WifiSeek.T;

let failed = 0, passed = 0;
const problems = [];
process.on('uncaughtException', (e) => problems.push('uncaught ' + (e && e.stack || e)));
process.on('unhandledRejection', (e) => problems.push('unhandled ' + (e && e.stack || e)));
function ok(cond, what, why) {
    if (cond) passed++; else failed++;
    console.log((cond ? 'ok   ' : 'FAIL ') + what + (cond && !VERBOSE ? '' : why ? ': ' + why : ''));
    return cond;
}
const J = (x) => JSON.stringify(x);
const NAME = 'Garage 5G', PHONE = 'My phone';
const flush = () => new Promise((r) => setImmediate(() => setImmediate(() => setImmediate(r))));

/** The uplink's status.json as the Store's component writes it (the fields the search reads, and names it must not keep). */
function status(o) {
    const x = o || {};
    return { state: x.state || 'offline', device: { kind: null },
        wifi: { enabled: x.enabled !== false, link: x.link || 'idle', ssid: x.link === 'online' ? NAME : null, scanning: !!x.scanning,
            networks: [{ ssid: NAME }], saved: x.saved === undefined ? [{ ssid: NAME }, { ssid: PHONE }] : x.saved } };
}
/** A world on a clock of its own: the car, the uplink's status, the helper's answers; sec(n) beats once a second. */
function world(o) {
    const x = o || {};
    const w = { t: 1000000, st: status(x.status), wants: x.wants !== false, code: 'ok', scans: [], hurry: [], online: 0, logs: [], changes: 0, timers: [], car: { speed: 0, lever: 'P', trip: false }, raw: null };
    w.fs = { readFile: (p, cb) => setImmediate(() => (w.st === null ? cb(Object.assign(new Error('x'), { code: 'ENOENT' })) : cb(null, Buffer.from(w.raw !== null ? w.raw : J(w.st))))) };
    const log = {};
    ['info', 'warn', 'error'].forEach((l) => { log[l] = (m) => w.logs.push(String(m)); });
    w.seek = new WifiSeek({
        log, up: { hurry: (on) => w.hurry.push(on) }, moving: () => w.moves === true, wants: () => w.wants, fs: w.fs, mono: () => w.t,
        scan: () => { w.scans.push(w.t); if (w.onScan) w.onScan(); return Promise.resolve(w.code); },
        setTimeout: (fn, ms) => { const y = { at: w.t + ms, fn }; w.timers.push(y); return y; },
        clearTimeout: (y) => { const i = w.timers.indexOf(y); if (i >= 0) w.timers.splice(i, 1); },
    });
    w.seek.onOnline = () => { w.online++; };
    w.seek.onChange(() => { w.changes++; });
    w.sec = async (n, car) => {
        if (car) Object.assign(w.car, car);
        for (let i = 0; i < n; i++) {
            w.t += 1000;
            w.timers.filter((y) => y.at <= w.t).forEach((y) => { w.timers.splice(w.timers.indexOf(y), 1); y.fn(); });
            await flush();
            if (!w.noBeat) w.seek.beat(w.car);
            await flush();
        }
    };
    /** 200 s after the start, a drive of 60 s, then parked: P0 is the first second in P. */
    w.park = async (car) => {
        await w.sec(200);
        await w.sec(60, { speed: 50, lever: 'D', trip: true });
        w.p0 = w.t + 1000;
        await w.sec(1, Object.assign({ speed: 0, lever: 'P', trip: true }, car));
    };
    w.at = () => w.scans.map((s) => Math.round((s - w.p0) / 1000));
    return w;
}

async function never() {
    let w = world();
    await w.sec(400);
    ok(!w.scans.length && !w.hurry.length, 'W1 parked, no drive before: no scan, no hurry', J([w.scans.length, w.hurry]));
    await w.sec(300, { speed: 60, lever: 'D', trip: true });
    await w.sec(60, { speed: 5 });
    await w.sec(120, { speed: 0, lever: 'D' });
    ok(!w.scans.length, 'W1 driving, crawling, at a red light in D: no scan', w.scans.length);
    await w.sec(60, { lever: null });
    ok(!w.scans.length, 'W1 the lever not known, the trip open: no scan', w.scans.length);
    w = world();
    await w.sec(20);
    await w.sec(60, { speed: 50, lever: 'D', trip: true });
    const start = w.t;
    await w.sec(200, { speed: 0, lever: 'P' });
    ok(w.scans.length && w.scans[0] - 1000000 >= T.WAKE_MS, 'W1 a short drive right after the start: the first scan at 150 s after the start at the earliest', J([start - 1000000, w.scans[0] - 1000000]));
    w = world();
    await w.park();
    await w.sec(30);
    w.seek.onWake();
    const n = w.scans.length;
    await w.sec(600);
    ok(n > 0 && w.scans.length === n, 'W1 slept and woke while parked: no scan until the next drive', J([n, w.scans.length]));
    for (const c of [['nothing to send', { wants: false }], ['no saved network', { status: { saved: [] } }], ['Wi-Fi off', { status: { enabled: false } }], ['joining', { status: { link: 'connecting' } }],
        ['the uplink scanning', { status: { scanning: true } }], ['online already', { status: { state: 'online', link: 'online' } }]]) {
        w = world(c[1]);
        await w.park();
        await w.sec(300);
        ok(!w.scans.length, 'W1 ' + c[0] + ': no scan', w.scans.length);
    }
    w = world();
    w.st = null;
    await w.park();
    await w.sec(300);
    ok(!w.scans.length && w.seek.view().state === 'nouplink', 'W1 no uplink: no scan', J([w.scans.length, w.seek.view()]));
    w = world();
    await w.park({ speed: 0 });
    w.seek.leave();
    await w.sec(120);
    ok(!w.scans.length, 'W1 the recorder switched off: no scan', w.scans.length);
    // the car's services lost on the motorway: no speed, the trip closed by it
    w = world();
    await w.sec(200);
    await w.sec(60, { speed: 100, lever: 'D', trip: true });
    await w.sec(60, { speed: null, lever: null, trip: false });
    ok(!w.scans.length && !w.hurry.length, 'W1 the speed lost at 100 km/h: no standing, no scan', J(w.scans.length));
    await w.sec(5, { speed: 0, lever: 'P' });
    ok(w.scans.length === 1, 'W1 ... until it stands in P again', w.scans.length);
    w = world();
    await w.sec(200);
    await w.sec(60, { speed: 50, lever: 'D', trip: true });
    await w.sec(5, { speed: 0, lever: 'P' });
    const inP = w.scans.length;
    await w.sec(200, { lever: 'D' });
    ok(inP === 1 && w.scans.length === 1 && J(w.hurry) === '[true,false]', 'W1 P for a moment at a level crossing, then D: the parking is over', J([w.scans.length, w.hurry]));
    w = world();
    await w.park();
    w.moves = true;
    const m0 = w.scans.length;
    await w.sec(60);
    ok(w.scans.length === m0, 'W1 the engines say it moves (their own speed): nothing asked', J([m0, w.scans.length]));
    w = world({ status: { link: 'unavailable', saved: [] } });
    await w.park();
    await w.sec(20);
    const u0 = w.scans.length;
    w.st = status();
    await w.sec(6);
    ok(u0 === 0 && w.scans.length === 1 && !w.logs.some((l) => /no network saved/.test(l)), 'W1 the car uses its Wi-Fi itself: waits, then asks soon after it is free', J([u0, w.scans.length, w.logs]));
}

async function parked() {
    let w = world();
    await w.park();
    await w.sec(200);
    const open = w.at();
    ok(J(open.slice(0, 5)) === '[2,12,27,57,117]', 'W2 parked, the trip still open: scans 2 s after P, then 10, 25 and 55 s after the first, then each minute', J(open));
    w = world();
    await w.park();
    await w.sec(20);
    const before = w.scans.length;
    await w.sec(1, { trip: false });
    const shut = Math.round((w.t - w.p0) / 1000);
    await w.sec(200);
    const a = w.at().slice(before);
    const gaps = a.slice(1).map((v, i) => v - a[i]);
    ok(a[0] === shut && gaps.slice(0, 11).every((g) => g === 10) && gaps[gaps.length - 1] === 30, 'W2 the trip closed: at once, each 10 s for 2 min, then each 30 s', J([shut, a]));
    await w.sec(700);
    const all = w.at();
    ok(all[all.length - 1] <= shut + T.WINDOW_MS / 1000 && w.hurry[w.hurry.length - 1] === false && w.logs.some((l) => /not joined in this parking/.test(l)),
        'W2 10 min after the trip it gives up, said once', J([shut, all[all.length - 1], w.hurry, w.logs]));
    w = world();
    await w.sec(200);
    await w.sec(60, { speed: 50, lever: 'D', trip: true });
    await w.sec(2, { speed: 0 });
    w.p0 = w.t + 1000;
    await w.sec(5, { speed: null, lever: null, trip: false });
    ok(w.scans.length === 1, 'W2 the engine off at once (no signals, the trip closed): parked too', J(w.at()));
    w = world();
    await w.park();
    await w.sec(660);
    const tail = w.scans.length, last = w.hurry[w.hurry.length - 1];
    w.p0 = w.t + 1000;
    await w.sec(60, { trip: false });
    ok(last === false && w.scans.length - tail >= 6 && w.hurry[w.hurry.length - 1] === true && w.at()[tail] === 0, 'W2 11 min in P with the engine on, then off: a window of its own', J([tail, w.at().slice(tail), w.hurry]));
    w = world();
    w.code = 'nohelper';
    await w.park();
    await w.sec(130);
    ok(w.scans.length <= 3 && w.logs.filter((l) => /not taken: nohelper/.test(l)).length === 1, 'W2 no helper: asked about once a minute, said once', J([w.at(), w.logs]));
}

async function joined() {
    let w = world();
    await w.park();
    w.onScan = () => { if (w.scans.length === 2) w.st = status({ scanning: true }); };
    await w.sec(14);
    w.st = status({ link: 'connecting' });
    await w.sec(4);
    const n = w.scans.length;
    w.st = status({ state: 'online', link: 'online' });
    await w.sec(120);
    ok(n === 2 && w.scans.length === 2 && w.online === 1 && J(w.hurry) === '[true]', 'W3 joined after the 2nd scan: no more scans, onOnline once, still in a hurry', J([n, w.scans.length, w.online, w.hurry]));
    ok(w.logs.some((l) => /^wifi: online \d+ s after parking, 2 scan\(s\)$/.test(l)), 'W3 the log says how long it took', J(w.logs));
    await w.sec(5, { speed: 20, lever: 'D' });
    ok(J(w.hurry) === '[true,false]', 'W3 it drives off: hurry off', J(w.hurry));
    w.st = status();
    const k = w.scans.length;
    w.p0 = w.t + 1000;
    await w.sec(10, { speed: 0, lever: 'P' });
    ok(w.scans.length === k + 1, 'W3 the next parking looks again', J(w.at().slice(k)));
    // the phone's hotspot turned on a while after parking
    w = world();
    await w.park();
    await w.sec(20, { trip: false });
    w.onScan = () => { w.st = status({ link: 'connecting' }); };
    const from = w.t;
    while (w.t - from < 60000 && w.seek.view().state !== 'joining') await w.sec(1);
    ok(w.t - from <= 13000, 'W3 a hotspot turned on later: found within 13 s', String(w.t - from));
}

async function button() {
    let w = world();
    await w.sec(5);
    w.seek.pageOpen(true);
    await w.sec(1);
    ok(w.seek.view().state === 'idle' && w.seek.view().can && w.seek.view().saved === 2, 'W4 the page open: the state read, the button on', J(w.seek.view()));
    const from = w.t;
    const r = w.seek.now();
    ok(r === true && w.seek.view().state === 'seeking' && w.seek.now() === false, 'W4 now(): starts, a second press does nothing meanwhile', J(w.seek.view()));
    await w.sec(29);
    const a = w.scans.map((s) => Math.round((s - from) / 1000));
    ok(a.length === 3 && a[1] - a[0] >= 10 && a[2] - a[1] >= 10, 'W4 three scans, 10 s apart or more', J(a));
    await w.sec(20);
    ok(w.scans.length === 3 && w.seek.view().state === 'notfound' && w.seek.view().can, 'W4 nothing found: «notfound», the button on again', J(w.seek.view()));
    await w.sec(Math.ceil(T.NOW_SHOWN / 1000) + 2);
    ok(w.seek.view().state === 'idle', 'W4 «notfound» goes after a while', J(w.seek.view()));
    w.seek.now();
    w.onScan = () => { w.st = status({ link: 'connecting' }); };
    await w.sec(3);
    const j = w.seek.view().state;
    w.st = status({ state: 'online', link: 'online' });
    await w.sec(4);
    ok(j === 'joining' && w.seek.view().state === 'online' && !w.seek.view().can, 'W4 found: joining, then online, the button off', J([j, w.seek.view()]));
    w = world();
    w.seek.pageOpen(true);
    await w.sec(2, { speed: 30, lever: 'D', trip: true });
    ok(!w.seek.view().can && w.seek.now() === false && !w.scans.length, 'W4 not while moving', J(w.seek.view()));
    // no recorder beat (it is off): the engines' word alone ends it
    w = world();
    w.noBeat = true;
    w.seek.pageOpen(true);
    await w.sec(1);
    w.seek.now();
    await w.sec(3);
    w.seek.pageOpen(false);
    w.moves = true;
    await w.sec(60);
    ok(w.scans.length === 1 && !w.seek.view().can && w.seek.now() === false && !w.timers.length, 'W4 it drives off with the recorder off: no more scans', J([w.scans.length, w.seek.view()]));
    for (const f of ['leave', 'onWake']) {
        w = world();
        w.noBeat = true;
        w.seek.pageOpen(true);
        await w.sec(1);
        w.seek.now();
        await w.sec(3);
        w.seek[f]();
        await w.sec(60);
        ok(w.scans.length === 1, 'W4 ' + f + '(): the button\'s search ends', w.scans.length);
    }
    // found, but the password is wrong: joining for 40 s each time
    w = world();
    w.seek.pageOpen(true);
    await w.sec(1);
    const j0 = w.t;
    w.onScan = () => { const u = w.t + 40000; w.st = status({ link: 'connecting' }); w.back = u; };
    w.seek.now();
    for (let i = 0; i < 150; i++) { await w.sec(1); if (w.back && w.t >= w.back) { w.st = status(); w.back = 0; } }
    ok(w.scans.length === 2 && (w.scans[1] - j0) <= T.NOW_MAX_MS, 'W4 a join that fails: at most a minute of scans', J(w.scans.map((s) => s - j0)));
    w.onScan = () => { w.st = status({ link: 'connecting' }); };
    w.seek.now();
    await w.sec(5);
    w.st = status();
    w.onScan = null;
    for (let i = 0; i < 90 && w.seek.view().state !== 'joinfail'; i++) await w.sec(1);
    ok(w.seek.view().state === 'joinfail' && w.seek.view().can, 'W4 ... said as «joinfail», not «not found»', J(w.seek.view()));
    // the button at a red light, then in P with D put in after it
    w = world();
    w.wants = false;
    await w.sec(200);
    await w.sec(60, { speed: 50, lever: 'D', trip: true });
    w.seek.pageOpen(true);
    await w.sec(5, { speed: 0 });
    const inD = [w.seek.view().can, w.seek.now()];
    await w.sec(30);
    const ch = w.changes;
    await w.sec(1, { lever: 'P' });
    ok(J(inD) === '[false,false]' && !w.scans.length && w.changes > ch && w.seek.view().can, 'W4 a halt with the lever in D: the button is off, on again in P', J([inD, w.scans.length, w.changes - ch]));
    w.seek.now();
    await w.sec(3);
    await w.sec(60, { lever: 'D' });
    ok(w.scans.length === 1 && !w.seek.man, 'W4 pressed in P, then D: no more scans', w.scans.length);
    // the uplink busy, or without a radio, after the press: the search does not wait for ever
    for (const l of ['unavailable', 'connected', 'connecting']) {
        w = world();
        w.noBeat = true;
        w.seek.pageOpen(true);
        await w.sec(1);
        w.seek.now();
        await w.sec(3);
        w.seek.pageOpen(false);
        w.st = status(l === 'unavailable' ? { link: l, saved: [] } : { link: l });
        await w.sec(120);
        ok(!w.seek.man && !w.timers.length && w.scans.length === 1, 'W4 ' + l + ' for long after the press: the search ends, no timer stays', J([!!w.seek.man, w.timers.length, w.scans.length]));
    }
    for (const c of ['refused', 'noanswer']) {
        w = world();
        w.code = c;
        w.seek.pageOpen(true);
        await w.sec(1);
        w.seek.now();
        await w.sec(3);
        ok(w.seek.view().state === 'noscan' && w.seek.view().can, 'W4 ' + c + ': the search did not start, not «not found»', J(w.seek.view()));
    }
    w = world({ status: { link: 'unavailable', saved: [] } });
    w.seek.pageOpen(true);
    await w.sec(1);
    ok(w.seek.view().state === 'starting' && !w.seek.view().can && w.seek.now() === false, 'W4 the car\'s Wi-Fi not free: the button off', J(w.seek.view()));
    w = world();
    w.code = 'starting';
    w.seek.pageOpen(true);
    await w.sec(2);
    w.seek.now();
    await w.sec(3);
    const s0 = w.seek.view();
    await w.sec(T.WAKE_MS / 1000);
    ok(s0.state === 'starting' && s0.can && w.scans.length === 1 && w.seek.view().state === 'idle', 'W4 the car\'s Wi-Fi still starting: said so, not asked again and again; gone later', J([s0, w.scans.length, w.seek.view()]));
    w.code = 'nohelper';
    w.seek.now();
    await w.sec(3);
    ok(w.seek.view().state === 'nohelper' && w.seek.view().can, 'W4 no helper: said so', J(w.seek.view()));
    w.seek.pageOpen(false);
    await w.sec(5);
    ok(!w.timers.length, 'W4 the page left: no timer', w.timers.length);
}

async function views() {
    const want = [['starting', status({ link: 'unavailable', saved: [] })], ['starting', status({ link: 'failed', saved: [] })], ['off', status({ enabled: false })], ['nosaved', status({ saved: [] })], ['joining', status({ link: 'connecting' })], ['joining', status({ link: 'connected' })], ['seeking', status({ scanning: true })],
        ['online', status({ state: 'online', link: 'online' })], ['nouplink', null]];
    const bad = [];
    for (const c of want) {
        const w = world();
        const v0 = w.seek.view();
        w.st = c[1];
        w.seek.pageOpen(true);
        await w.sec(3);
        const v = w.seek.view();
        if (v0.state !== 'unknown' || v.state !== c[0] || v.can || w.changes < 1 || J(Object.keys(v).sort()) !== '["can","enabled","saved","state"]' || WifiSeek.STATES.indexOf(v.state) < 0) bad.push(J([c[0], v0, v, w.changes]));
        if (J([v, w.logs]).indexOf(NAME) >= 0) bad.push(c[0] + ' names a network');
        w.seek.close();
    }
    ok(!bad.length, 'W5 view(): unknown before the first look, then each state; { state, saved, can, enabled } only', bad.join(' | '));
    const w = world();
    await w.park();
    await w.sec(60, { trip: false });
    w.st = status({ state: 'online', link: 'online' });
    await w.sec(30);
    ok(w.logs.length >= 2 && J(w.logs).indexOf(NAME) < 0 && J(w.logs).indexOf(PHONE) < 0, 'W5 the log says what it did without a network\'s name', J(w.logs));
    const odd = [];
    for (const raw of ['', '{', 'null', '[]', '5', '{"wifi":5}', '{"wifi":{"enabled":true,"saved":5,"link":{"a":1}}}', '{"state":{"x":1},"wifi":{"saved":[1],"enabled":"yes"}}', J({ state: 'online', x: 'y'.repeat(300000) })]) {
        const x = world();
        x.raw = raw;
        await x.park();
        await x.sec(10);
        if (x.scans.length || ['nouplink', 'off', 'nosaved'].indexOf(x.seek.view().state) < 0) odd.push(raw.slice(0, 30) + ' ' + J(x.seek.view()) + ' ' + x.scans.length);
    }
    ok(!odd.length, 'W6 a broken, huge or odd status file: no scan, no throw', odd.join(' | '));
    const x = world();
    x.fs.readFile = () => { throw new Error('boom'); };
    x.seek.up = { hurry() { throw new Error('boom'); } };
    x.seek.onOnline = () => { throw new Error('boom'); };
    x.seek.onChange(() => { throw new Error('boom'); });
    await x.park();
    x.seek.now();
    x.seek.beat(null);
    x.seek.beat({});
    await x.sec(5);
    ok(true, 'W6 a file system, an uploader and listeners that throw: nothing comes out');
}

async function link() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wifi_check-'));
    const sockPath = path.join(dir, 'c.sock'), mapsPath = path.join(dir, 'maps.gz');
    const got = [];
    let answer = null;
    const logs = [];
    const mk = () => new HelperLink({ sockPath, mapsPath, log: { info: (m) => logs.push(m) } });
    ok(await mk().scan() === 'nohelper' && await mk().mapLog() === null, 'W7 no socket: nohelper, no log', J(logs));
    const srv = net.createServer((s) => {
        s.setEncoding('utf8');
        s.on('error', () => {});
        let b = '';
        s.on('data', (d) => {
            b += d;
            if (b.indexOf('\n') < 0) return;
            got.push(b.trim());
            const a = typeof answer === 'function' ? answer(JSON.parse(b)) : answer;
            if (a === null) return;
            if (a === 'hangup') { s.destroy(); return; }
            s.write(typeof a === 'string' ? a : J(a) + '\n');
        });
    });
    await new Promise((r) => srv.listen(sockPath, r));
    const bad = [];
    for (const c of HelperLink.CODES) { answer = { type: 'x', op: 'wifi', code: c }; const r = await mk().scan(); if (r !== c) bad.push(c + ' -> ' + r); }
    ok(!bad.length && got.every((g) => g === '{"op":"wifi"}'), 'W7 scan(): {"op":"wifi"}, each code as it is', bad.join(', '));
    const odd = [];
    for (const a of ['hangup', 'garbage\n', 'null\n', { op: 'wifi', code: 'evil' }, { op: 'x', code: 'ok' }, 'x'.repeat(9000)]) { answer = a; const r = await mk().scan(); if (r !== 'nohelper') odd.push(J(a).slice(0, 30) + ' -> ' + r); }
    ok(!odd.length, 'W7 a hang-up, garbage, an unknown code, an endless line: nohelper', odd.join(', '));
    answer = null;
    const t0 = Date.now();
    const quick = new HelperLink({ sockPath, setTimeout: (fn, ms) => setTimeout(fn, ms / 100) });
    ok(await quick.scan() === 'nohelper' && Date.now() - t0 < 2000, 'W7 a helper that says nothing: nohelper after its time', String(Date.now() - t0));
    fs.writeFileSync(mapsPath, Buffer.from('gz bytes'));
    got.length = 0;
    answer = (q) => (q.op === 'maplog' ? { type: 'ok', op: 'maplog', code: 'ok', id: 'abc1' } : { type: 'ok', op: 'maplog-done' });
    const m = await mk().mapLog();
    const n = got.length;
    if (m) await m.done();
    ok(m && String(m.gz) === 'gz bytes' && n === 1 && got[1] === '{"op":"maplog-done","id":"abc1"}', 'W7 the map\'s log: the file\'s bytes; done() names the part', J(got));
    const no = [];
    for (const a of [{ op: 'maplog', code: 'none' }, { op: 'maplog', code: 'noapp' }, { op: 'maplog', code: 'ok', id: '../x' }, { op: 'maplog', code: 'ok' }, 'garbage\n']) { answer = a; if (await mk().mapLog() !== null) no.push(J(a)); }
    fs.unlinkSync(mapsPath);
    answer = { op: 'maplog', code: 'ok', id: 'abc2' };
    if (await mk().mapLog() !== null) no.push('no file');
    fs.writeFileSync(mapsPath, Buffer.alloc(1048577));
    if (await mk().mapLog() !== null) no.push('too big');
    ok(!no.length, 'W7 nothing new, a refusal, an odd id, no file, a file over 1 MiB: null', no.join(', '));
    srv.close();
    fs.unlinkSync(mapsPath);
    try { fs.unlinkSync(sockPath); } catch (e) { /* the server removed it */ }
    fs.rmdirSync(dir);
}

async function main() {
    await Promise.all([never(), parked(), joined(), button(), views(), link()]);
    ok(!problems.length, 'no uncaught exception or unhandled rejection', problems.slice(0, 3).join(' | '));
    console.log('\n' + passed + ' ok, ' + failed + ' failed');
    process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.log('FAIL the check itself: ' + (e && e.stack || e)); process.exit(1); });
