#!/usr/bin/env node
'use strict';
/**
 * clock_check.js - the head unit's clock is set while the app runs (0.46.0; kit/runtime/steady.js): GPS sets it some time after a start, by
 * seconds or by days, in either direction, and nothing of the drive may stand still or jump for it.
 *
 *   node tools/clock_check.js [--only=words] [--jobs=2]          ROOT=<tree>: another tree
 *
 *   1  steady.js alone: the same number as Date.now() while nobody sets it, a set clock both ways, a sleep, with /proc/uptime and without it
 *   2  the whole apps/cat_clusters/main.js (both displays, the cameras, the recorder, the diagnostic link) on a made-up clock through a made-up drive of 5
 *      minutes, past three cameras. Once as it is, then with the clock set by 3 s, 1 h and 1 day, back and forward, right after the start and in the middle
 *      of the drive in front of a camera. Each second must be the second of the first run: every text and number on both displays (but the time
 *      of day itself), the camera's note with its distance, what the units are asked, and the rows of the recording
 * Everything in it is made up (10 N 10 E). Node 20 and Node 8.16.2.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');

const ROOT = process.env.ROOT || path.resolve(__dirname, '..'), SHARED = path.join(ROOT, 'shared'), APP = path.join(ROOT, 'apps', 'cat_clusters'), KIT = path.join(ROOT, 'kit', 'runtime');
const arg = (k, d) => { const a = process.argv.find((x) => x.indexOf('--' + k + '=') === 0); return a ? a.slice(k.length + 3) : d; };
const J = JSON.stringify;
let good = 0, failed = 0;
const ok = (c, t, more) => { if (c) good++; else failed++; console.log((c ? 'ok   ' : 'FAIL ') + t + (c || more === undefined ? '' : ': ' + more)); };

/* ---------------- 1. the clock alone ---------------- */
function alone() {
    let file = path.join(KIT, 'steady.js');
    if (!fs.existsSync(file)) { ok(false, '1 no kit/runtime/steady.js'); return; }
    const { Steady } = require(file), dn = Date.now, hr = process.hrtime, c = { w: 1.8e12, m: 5e6, u: 9e6 };
    const go = (ms) => { c.w += ms; c.m += ms; c.u += ms; }, sleep = (ms) => { c.w += ms; c.u += ms; }, up = () => c.u, none = () => null;
    Date.now = () => c.w; process.hrtime = () => [Math.floor(c.m / 1000), Math.round((c.m % 1000) * 1e6)];
    try {
        [['with /proc/uptime', up], ['without it', none]].forEach((x) => {
            const s = new Steady({ uptime: x[1] }), T = '1 ' + x[0] + ': ';
            let same = true; for (let i = 0; i < 500; i++) { go(i % 7 * 40); if (s.now() !== c.w) same = false; } ok(same, T + 'nobody sets the clock: Date.now() to the millisecond');
            const t0 = s.now(); c.w -= 3600000; go(1000); const back = s.now() - t0; go(1000); const back2 = s.now() - t0; ok(back === 1000 && back2 === 2000, T + 'an hour back: a second is a second', J([back, back2]));
            c.w -= 400; const b3 = s.now() - t0; go(500); ok(b3 >= 2000 && s.now() - t0 >= 2500 && s.now() - t0 <= 2600, T + 'a little back: never less than before', J([b3, s.now() - t0]));
            const t1 = s.now(); sleep(8 * 3600000); go(1000); ok(Math.abs(s.now() - t1 - 8 * 3600000 - 1000) < 1000, T + 'a night asleep counts', String(s.now() - t1));
            if (x[1]() !== null) { const t2 = s.now(); c.w += 86400000; go(1000); const d = s.now() - t2; ok(d === 1000, T + 'a day forward: a second is a second', String(d)); }
            const t3 = s.now(); let less = 0, last = t3; for (let i = 0; i < 2000; i++) { if (i % 9 === 0) c.w += (i % 2 ? 1 : -1) * (i * 977 % 5000); go(100); const n = s.now(); if (n < last) less++; last = n; } ok(!less, T + 'set 200 times by up to 5 s: never back', String(less));
            if (x[1]() !== null) ok(Math.abs(last - t3 - 200000) < 2500, T + '... and 200 s of it are 200 s', String(last - t3));
        });
    } finally { Date.now = dn; process.hrtime = hr; }
}

/** Our own peak and the shifts without a known gear (shift_score.js): the drive above shows neither. */
function shifts() {
    const Score = require(path.join(SHARED, 'shift_score.js')), dn = Date.now, hr = process.hrtime;
    [['back', -3600000], ['forward', 3600000]].forEach((x) => {
        const c = { w: dn(), m: 5e6 }; let feed = null;
        Date.now = () => c.w; process.hrtime = () => [Math.floor(c.m / 1000), Math.round((c.m % 1000) * 1e6)];
        try {
            const s = new Score({ onSample: (f) => { feed = f; }, data: () => ({ oil: 95 }) }, () => ({ redline: 7000, shiftBefore: 300, coldGuard: true, mode: 'M' }), { info() {}, warn() {} });
            const drive = (rpm, n) => { for (let i = 0; i < n; i++) { c.w += 50; c.m += 50; feed({ rpm, speed: 80, gear: null }, c.m); } };
            drive(6400, 20); drive(4200, 20); const one = s.own && s.own.at; c.w += x[1]; drive(6300, 40); drive(4100, 20);
            ok(one && s.own.at > one && (x[1] > 0 || s.own.at - one < 10000), '1 the clock an hour ' + x[0] + ': the next shift is still told', J([one, s.own && s.own.at]));
            drive(3000, 400); ok(s.peak < 4500, '1 ... and the highest rpm shown lets go again', String(s.peak));
        } finally { Date.now = dn; process.hrtime = hr; }
    });
}

/* ---------------- 2. the whole app, one run ---------------- */
const START = 20, MID = 128;           // s: right after the start; on the road, a camera ahead
const PTS = [[0, 0], [50, 0], [60, 90], [120, 95], [135, 88], [150, 60], [175, 62], [185, 110], [215, 112], [230, 40], [250, 45], [262, 0], [300, 0]];
const speedAt = (t) => { for (let i = 1; i < PTS.length; i++) if (t <= PTS[i][0]) { const a = PTS[i - 1], b = PTS[i]; return a[1] + (b[1] - a[1]) * (t - a[0]) / (b[0] - a[0]); } return 0; };
async function whole(shift, at, out) {
    const Module = require('module'), EE = require('events'), zlib = require('zlib'), crypto = require('crypto');
    const D = fs.mkdtempSync(path.join(os.tmpdir(), 'clockrun-')), shm = path.join(D, 'shm'), data = path.join(D, 'data');
    [shm, data, path.join(data, 'rec')].forEach((x) => fs.mkdirSync(x));
    ['cat-clusters', 'bimmer-lab', 'redline', 'mgu-hud'].forEach((n) => fs.mkdirSync(path.join(shm, n)));
    // /proc/uptime of the made-up clock, there before anything of the app is loaded
    let DE = null;
    const up = () => 1000 + (DE ? (DE.clock.now() - DE.clock.NOON) / 1000 : 0), isUp = (f) => f === '/proc/uptime', rfs = fs.readFileSync;
    fs.readFileSync = function (f) { return isUp(f) ? up().toFixed(2) + ' 1.00\n' : rfs.apply(fs, arguments); };
    DE = require('./dash_engine')(ROOT);
    const clock = DE.clock;
    Object.assign(process.env, { CAT_LINK_SHM: shm, CAT_FAULTS_SHM: shm, CAT_HUD_EXTRAS_DIR: path.join(shm, 'cat-clusters'), SCREEN_DIR: path.join(shm, 'bimmer-lab'), REDLINE_SHARE_DIR: path.join(shm, 'redline'), MGU_HUD_CLAIMS: path.join(shm, 'mgu-hud'), WOC_PENDING: path.join(D, 'none') });
    const secs = () => (clock.now() - clock.NOON) / 1000, dnow = Date.now, S = (n) => require(path.join(SHARED, n + '.js'));
    let set = 0;
    Date.now = () => dnow() + set;
    let rs = 7; crypto.randomBytes = (n) => { const b = Buffer.alloc(n); for (let i = 0; i < n; i++) { rs = (rs * 48271) % 2147483647; b[i] = rs & 255; } return b; };
    // a file's time is the head unit's clock; the disk answers at once
    const ren = fs.renameSync;
    fs.renameSync = function (a, b) { const r = ren.apply(fs, arguments); try { fs.utimesSync(b, Date.now() / 1000, Date.now() / 1000); } catch (e) { /* not ours */ } return r; };
    Object.keys(fs).filter((k) => /Sync$/.test(k) && typeof fs[k.slice(0, -4)] === 'function' && !/^exists|^realpath|^open|^close|^read|^fstat/.test(k)).forEach((k) => { fs[k.slice(0, -4)] = (...a) => { const cb = a.pop(); let r, e = null; try { r = fs[k].apply(fs, a); } catch (x) { e = x; } cb(e, r); }; });
    fs.readFile = (...a) => { const cb = a.pop(); let r, e = null; try { r = fs.readFileSync.apply(fs, a); } catch (x) { e = x; } cb(e, r); };
    ['gzip', 'gunzip', 'deflateRaw', 'inflateRaw'].forEach((k) => { const f = zlib[k + 'Sync']; zlib[k] = (b, o, cb) => { if (typeof o === 'function') { cb = o; o = {}; } let r, e = null; try { r = f(b, o); } catch (x) { e = x; } setImmediate(() => cb(e, r)); }; });
    // a server that is known and never answers; the cameras come from the made-up base
    fs.writeFileSync(path.join(data, 'rec', 'server.json'), J({ host: 'rec.example.test', port: 443, prefix: '', key: 'k'.repeat(43), paired: true }));
    require('https').request = () => { const q = new EE(); q.setTimeout = q.abort = q.destroy = q.end = q.write = () => {}; return q; };
    const P = S('cams_pack'), CC = S('cams_countries'), MD = 111195, D2 = Math.PI / 180, HDG = 60, place = (m) => ({ lat: 10 + m * Math.cos(HDG * D2) / MD, lon: 10 + m * Math.sin(HDG * D2) / (MD * Math.cos(10 * D2)) });
    const dist = [0]; for (let k = 1; k <= 3100; k++) dist.push(dist[k - 1] + speedAt((k - 1) / 10) / 36);
    const cams = [[90, 50], [138, 60], [205, 90]].map((x, i) => { const p = place(dist[x[0] * 10]); return { id: 'syn:c' + i, lat: p.lat, lon: p.lon, type: 'fixed', maxspeed: x[1], bearing: HDG, bidir: false, country: 'RS', confidence: 0.9 }; });
    const base = P.encode(cams, { set: 'europe', serial: 3, built: '2026-12-16T00:00:00.000Z', attr: 'syn', lic: [['osm', 'ODbL-1.0', 'syn']], cc: CC.ROWS.reduce((o, c) => { o[c[0]] = ['warn', 0]; return o; }, {}) });
    const pack = require(path.join(KIT, 'pack.js')), open = pack.open; pack.open = (d) => (path.basename(d) === 'cams' ? { has: () => true, json: () => base } : open(d));
    let impl = null; const load = Module._load, resolve = Module._resolveFilename;
    Module._load = function (r, parent, m) { return r === './kit/mgu' ? { run: (x) => { impl = x; } } : load.call(this, r, parent, m); };
    Module._resolveFilename = function (r, parent, a, b) {
        const k = /^\.\/kit\/(.+)$/.exec(r), s = /^\.\/([a-z0-9_]+)$/.exec(r), dir = parent && parent.filename ? path.dirname(parent.filename) : '';
        if (k && dir === APP) return resolve.call(this, path.join(KIT, k[1]), parent, a, b);
        if (s && dir === APP && !fs.existsSync(path.join(APP, s[1] + '.js'))) return resolve.call(this, path.join(SHARED, s[1]), parent, a, b);
        return resolve.call(this, r, parent, a, b);
    };
    require(path.join(APP, 'main.js'));
    const spec = JSON.parse(rfs(path.join(APP, 'app.json'), 'utf8')), store = new DE.Store(spec.settings, { recOn: true, camsOn: true, camsWhere: 'both', autoStart: true, uiLanguage: 'ru', c_on: true, h_on: true, c_hudLayout: 'track', h_hudLayout: 'daily', c_byMode: true, holiday: 'off' });
    const errs = [], log = { info() {}, warn() {}, debug() {}, error: (...a) => errs.push(a.join(' ').split('\n').slice(0, 3).join(' ')) };
    // the car: a watch is there at once; the engine units answer after 20 ms with what the second says
    const h = {}, frames = [], asked = [], none = () => Promise.reject(new Error('none')), feed = (i, f, v) => { if (h[i] && typeof h[i][f] === 'function') h[i][f](v); };
    const signals = {
        watch(iface, inst, x) { h[iface] = Object.assign({}, h[iface], x); return Promise.resolve({ iface, available: true, proxy: { getValue: none }, error: null, shutdown: () => Promise.resolve() }); },
        loadConfig: (i) => (spec.signals[i] ? { fields: spec.signals[i] } : null), hasNative: () => true, set: none,
        proxy: (i) => (/InternalTasu/.test(i) ? Promise.resolve({}) : none()), on(p, n, f) { if (n === 'sendTasuResponse') frames.push(f); return Promise.resolve(); }, onAvailable(p, f) { f(true); return Promise.resolve(); },
        call(p, m, x) {
            const d = Array.from(x.udsData), w = Math.floor(secs() / 7) % 9, b = x.serviceID === 0x22 ? (d[0] === 0xF1 ? [0x62, 0xF1, 0x50, 0x0F, 0x2A, 0x10] : [0x62].concat(d, [0x40, 3, 0x50 + w, 0x10, 0x60, w, 0x30, 0x20])) : [0x41, d[0], 0x60 + w, 0x10, 0x20, 0x30];
            asked.push([Math.floor(secs()), x.targetAddress, d.map((v) => v.toString(16)).join('')].join(' '));
            setTimeout(() => frames.forEach((f) => f({ udsResponse: Buffer.from([0, 0, 0, 0, 0, 0, x.targetAddress, 0xF2, 0].concat(b)), errorCode: 'NO_ERROR' })), 20);
            return Promise.resolve({ TasuErrorEnum: 'NO_ERROR' });
        },
    };
    const engines = impl.background({ log, settings: store, signals, spec, dataDir: data }), show = engines[0].hud.cams, IF = S('rec_signals').IF, seen = [];
    engines.forEach((e) => { if (e.hud.drive) e.hud.drive.uptime = up; });
    const can = (d) => Math.round(d * 3600000 + 2147483648), g = (x) => Math.round((x * 9.80665 + 65) / 0.002);
    for (let k = 0; k < 3000; k++) {
        const t = k / 10, v = speedAt(t), on = t >= 30 && t < 280, p = place(dist[k]);
        if (at !== null && k === at * 10) set = shift;
        if (k === 0) { feed(IF.VEH, 'statusNewCurrentUnitsStatusExt', { unitOfMeasurementAirPressure: 1, unitOfMeasurementTemperature: 1 }); feed(IF.ENV, 'ExteriorTemperature', { temperatureExterior: 90 }); feed(IF.VC, 'VehicleCondition', { statusConditionVehicle: 'FAHRBEREITSCHAFT_HERSTELLEN' }); feed(IF.FES, 'statusFESVehicleDynamicSwitchHMI', { actualValueModeDrivingExperience: 'SPORT' }); }
        if (k === 300) feed(IF.VC, 'VehicleCondition', { statusConditionVehicle: 'FAHREN' });
        if (k === 2800) feed(IF.VC, 'VehicleCondition', { statusConditionVehicle: 12 });
        feed(IF.V2, 'statusCarSpeed2', { speedVehicleCentreOfGravity: Math.round(v * 64) });
        feed(IF.CDS, 'statusEngineSpeed2', { actualValueRPMEngineCrankshaft: Math.round((on ? Math.min(6500, 800 + v * 30) : 0) * 4) });
        feed(IF.CDS2, 'statusLateralAccelerationMassCenter', { lateralAccelerationCentreOfGravity: g(0.2 * Math.sin(t / 7)) }); feed(IF.CDS2, 'statusLongitudinalAccelerationMassCenter', { longitudinalAccelerationCentreOfGravity: g(0.05 * Math.sin(t / 3)) });
        if (k % 2 === 0) feed(IF.FES, 'statusSwitchDriveDynamicSport2', { displayBoostPressure: Math.round(20 + v) });
        if (k % 3 === 0) feed(IF.POS, 'currentLocation', { latitude: p.lat, longitude: p.lon, coordinatesValid: true, height: { rawLengthMeter: 150 }, heightValid: true, heading: HDG, status: 'MATCHED', city: 'x', street: 'x', country: 'RS' });
        if (k % 10 === 0) {
            const D_ = t >= 48 && t < 264;
            feed(IF.VI, 'statusGearboxDrive', { statusActualGearDrive: D_ ? 'G' + Math.min(8, 1 + Math.floor(v / 15)) : 'N_OR_P', statusActualStageDrive: D_ ? 'D' : 'P' });
            feed(IF.BDS, 'basicDataSet', { valueTemperatureTransmissionOil: 108 + Math.floor(t / 30), valueDistributionLongitudinalTorqueRearAxisFrontAxis: 3500, qualifierValueDistributionLongitudinalTorqueRearAxisFrontAxis: 2 });
            feed(IF.GPS, 'GPSPositionCAN', { statusGPSLatitudeCAN: can(p.lat), statusGPSLongitudeCAN: can(p.lon) }); feed(IF.GPS, 'GPSPositionExtendedCAN', { statusQualityPositionGPSCAN: 256, statusHeadingGPSCAN: 450, speedGPSCAN: Math.round(v * 10), statusHeightGPSCAN: 1500 });
        }
        if (k % 50 === 0) feed(IF.CDS, 'statusEngineTemperature', { temperatureEngineDrive: 136 + Math.floor(t / 60), temperatureEngineOilDrive: 143 + Math.floor(t / 45) });
        if (k % 100 === 0) {
            const s = new Date(dnow() + 180 * 60000 - 4000);        // the instrument cluster has a clock of its own, and nobody sets that
            feed(IF.KOMBI, 'statusShowTimeDate', { displayHour: s.getUTCHours(), displayMinute: s.getUTCMinutes(), displaySecond: s.getUTCSeconds(), displayDateDay: s.getUTCDate(), displayDateWeekDay: 'MONTAG', displayDateMonth: s.getUTCMonth() + 1, displayDateYear: s.getUTCFullYear(), statusDisplayClockTimeDate: 1 });
            feed(IF.TPMS, 'statusTyrePressure', { actualValuePressureTyreFLH: 25, actualValuePressureTyreFRH: 25, actualValuePressureTyreRLH: 27, actualValuePressureTyreRRH: 27 });
        }
        await clock.tick(100);
        if (k % 10 === 9) {
            const o = {};
            engines.forEach((e, i) => e.hud.widgets.forEach((x, id) => { if (x.last !== null && x.last !== undefined && !/clock|time|date/i.test(id + ' ' + (x.w.text || '') + ' ' + (x.w.src || ''))) o[(i ? 'hud ' : 'cluster ') + id] = String(x.last).slice(0, 80); }));
            const n = show && show.note ? show.note(process.hrtime()[0] * 1000 + process.hrtime()[1] / 1e6) : null;
            seen.push({ s: Math.floor(t), on: o, note: J(n), asks: asked.splice(0).length });
        }
    }
    await clock.tick(120000);
    // the rows of the recording: the car's columns; the time in them is the monotonic clock's
    const q = path.join(data, 'rec', 'q'), rows = [];
    fs.readdirSync(q).sort().forEach((n) => { const t = zlib.gunzipSync(rfs(path.join(q, n))).toString().split('\n').filter((l) => l && l[0] !== '#'); rows.push(n.replace(/_.*_/, '_') + ' ' + (t.length - 1)); });
    fs.writeFileSync(out, J({ seen, rows, errs, thrown: clock.thrown }));
    cp.spawnSync('chmod', ['-R', 'u+w', D]); cp.spawnSync('rm', ['-rf', D]);
    process.exit(0);
}

/* ---------------- 2. all of them ---------------- */
async function drives() {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'clockcheck-')), only = arg('only', ''), cases = [];
    [['3 s', 3000], ['1 h', 3600000], ['1 day', 86400000]].forEach((s) => [['back', -1], ['forward', 1]].forEach((d) => [['right after the start', START], ['in the middle of the drive', MID]].forEach((w) => cases.push({ t: s[0] + ' ' + d[0] + ' ' + w[0], ms: s[1] * d[1], at: w[1] }))));
    const run = (c, f) => new Promise((resolve) => {
        const p = cp.spawn(process.execPath, [__filename, '--run=' + c.ms, '--at=' + c.at, '--out=' + f], { stdio: ['ignore', 'inherit', 'inherit'] }), late = setTimeout(() => p.kill('SIGKILL'), 1200000);
        p.on('exit', () => { clearTimeout(late); let j = null; try { j = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { /* none */ } resolve(j); });
    });
    const plain = await run({ ms: 0, at: -1 }, path.join(tmp, 'plain.json'));
    if (!plain) { ok(false, '2 the drive itself did not come to its end'); cp.spawnSync('rm', ['-rf', tmp]); return; }
    const num = (f) => new Set(plain.seen.map(f)).size, keys = Object.keys(plain.seen[140].on), notes = plain.seen.filter((x) => x.note !== 'null').length;
    ok(keys.length > 12 && keys.some((k) => /^hud/.test(k)) && num((x) => J(x.on)) > 180 && notes > 20 && num((x) => x.note) > 15 && plain.seen.filter((x) => x.asks > 0).length > 200 && plain.rows.length > 1 && !plain.errs.length && !plain.thrown.length,
        '2 the drive as it is: ' + keys.length + ' texts on both displays, a camera\'s note in ' + notes + ' of ' + plain.seen.length + ' s, the units asked, ' + plain.rows.length + ' pieces recorded', J([keys.length, num((x) => J(x.on)), notes, plain.rows, plain.errs.slice(0, 3), plain.thrown.slice(0, 2)]));
    const todo = cases.filter((c) => c.t.indexOf(only) >= 0);
    const work = async () => { for (;;) { const c = todo.shift(); if (!c) return; c.r = await run(c, path.join(tmp, c.ms + '-' + c.at + '.json')); } };
    await Promise.all(Array.from({ length: Number(arg('jobs', 2)) }, work));
    cases.filter((c) => c.r !== undefined).forEach((c) => {
        if (!c.r) { ok(false, '2 ' + c.t + ': did not come to its end'); return; }
        const diff = {}, first = {};
        let note = 0, asks = 0;
        c.r.seen.forEach((x, i) => {
            const y = plain.seen[i];
            Object.keys(Object.assign({}, x.on, y.on)).forEach((k) => { if (x.on[k] !== y.on[k]) { diff[k] = (diff[k] || 0) + 1; first[k] = first[k] || [x.s, 'should', y.on[k], 'shown', x.on[k]]; } });
            if (x.note !== y.note) note++;
            asks = Math.max(asks, Math.abs(x.asks - y.asks));
        });
        const calm = (list) => { let run_ = 0, most = 0; list.forEach((x) => { run_ = x.asks ? 0 : run_ + 1; most = Math.max(most, run_); }); return most; };
        // a text may be a paint later or earlier than in the other run where the clock was set; it may not stay behind
        const bad = Object.keys(diff).filter((k) => diff[k] > 2);
        ok(!bad.length, '2 ' + c.t + ': every text and number on both displays goes on', bad.slice(0, 5).map((k) => k + ' wrong for ' + diff[k] + ' s ' + J(first[k])).join('; '));
        ok(note <= 2, '2 ' + c.t + ': the camera\'s note and its distance go on', note + ' s differ');
        ok(calm(c.r.seen.slice(5, 270)) <= calm(plain.seen.slice(5, 270)) + 2, '2 ' + c.t + ': the units are asked on', 'silent for ' + calm(c.r.seen.slice(5, 270)) + ' s, else ' + calm(plain.seen.slice(5, 270)));
        const n = (r) => r.rows.reduce((s, x) => s + Number(x.split(' ')[1]), 0);
        ok(Math.abs(n(c.r) - n(plain)) <= 5 && !c.r.errs.length && !c.r.thrown.length, '2 ' + c.t + ': every row is recorded, no error', J([n(c.r), n(plain), c.r.errs.slice(0, 2), c.r.thrown.slice(0, 2)]));
    });
    cp.spawnSync('rm', ['-rf', tmp]);
}

(async () => {
    if (arg('run', null) !== null) { await whole(Number(arg('run')), Number(arg('at')) < 0 ? null : Number(arg('at')), arg('out')); return; }
    alone();
    shifts();
    await drives();
    console.log(good + ' ok, ' + failed + ' failed');
    process.exit(failed ? 1 : 0);
})().catch((e) => { console.log('FAIL threw: ' + (e && e.stack || e)); process.exit(1); });
