'use strict';
/**
 * seed.cjs - a local receiver with made-up trips, for working on the web page and taking its screenshots. Nothing of it
 * runs on the server. The trips are synthetic: a car "car-demo", positions around 10N 10E (open land, not a real route),
 * a city drive, a motorway run, a track day with launches, a short hop, one still on the way and one with a gap.
 *
 *   node server/web/dev/seed.cjs [--data DIR] [--port 8091] [--fresh] [--reader] [--car] [--read] [--bmw[=SCENE]]
 *
 * It fills DIR (default server/data-dev, ignored by git) once, then keeps serving it on 127.0.0.1:PORT with the owner's
 * login dev / dev-password-12 (the login page: RECV_UI_PASS migrated into DIR/auth/owner.json at the first start, the
 * cookies without Secure, cc_sid / cc_pre, since this is plain http) and a pairing request waiting on /cars, the page
 * from server/web/dist (npm run build; RECV_WEB_DIR elsewhere). --fresh empties DIR first.
 *
 * «Документы» has ten made-up papers (DIR/tg/out/papers.json, written once; a DIR from before 0.42.0: --fresh): a refuel with questions, one
 * whose numbers do not agree, a work order of 14 lines, one with something not read, a policy and a parking slip without anything to ask, and four older ones
 * that fill «Техсостояние» (server/HEALTH.md) with every state and its questions. The phone app corrects and confirms them (server/APP.md «Looking a paper over»).
 *
 * --reader plays the Telegram bridge's status (DIR/tg/out/status.json, now and every 5 minutes) and its reading: the receiver then takes papers
 * from the phone app (server/APP.md «Sending a paper»), and 6 s later each is «read»: a made-up parking slip with a question. His words about
 * a paper: a number in them becomes its total («итог 4300»), with «не» in them they fail, else the paper comes back as it stands; so it does
 * with a page more. What is said in the app (server/VOICE.md) is «read» as well: a sum is its first number, «масло» and «колодки» (передние, задние) are works of
 * «Техсостояние», «запомни» is no record. Nothing is asked of Claude. Without --reader all that is refused (reading_off), once a status left by an earlier run with
 * it is 15 minutes old or DIR was emptied by --fresh.
 *
 * --bmw plays the BMW container (server/cardata) by its two files, DIR/cardata/out/status.json and state.json, with made-up values, now,
 * at every change and every 5 minutes: «Состояние» then shows «По данным BMW». The page's buttons work against it: «Подключить BMW»
 * gets a code that «is confirmed at BMW» by itself 20 s later, «Обновить» is a poll (three a day), «Отключить BMW» forgets the car.
 * Nothing is asked of BMW. Its fault memory (BMW_FAULTS) asks for new rear pads: «Техсостояние» says so too, until they are said or marked as changed. It has two
 * codes that our table does not know: with --reader too they are being looked for (on a server only with RECV_CLAUDE_FAULTS=on, it is paid), and a minute after the start one has a made-up meaning and the other none (--fresh again to see it again).
 * SCENE is where it starts (BMW_SCENES below): on (the default: shut and locked), open, old, empty, wait, nolink, ready, lost, off, stale,
 * or a state with its reason as the container names them, e.g. on:limit, on:net, on:setup, ready:expired, off:bad_id.
 * It also says what car this is (BMW_CARD, basic.json): the terms of «Техсостояние» are then worked out for it, and its gearbox is asked for.
 * Without --bmw the page says «Модуль BMW ещё не отвечал», or, after an earlier run with it, «не отвечает с ...».
 *
 * --read plays the car's app «Ошибки» (POST /api/v1/faults): a reading of yesterday, and one of just now, after a clear in three units: some entries are gone, one is back,
 * one unit was silent. With --bmw its list and BMW's are one, without it the list stands by itself on «Состояние».
 *
 * «Приборы» has its own dashboards in every state a card can have (seedDash, once a DIR; a DIR from before 0.44.0: --fresh): a draft, one with
 * something wrong in it, on its way, in the car, on the cluster, an older one there, a refused one; and a second car, car-older, whose
 * Cat Clusters cannot draw them yet. --car plays the car after that: every 5 s it asks for its list and fetches what is new, as the app does, so
 * «Отправить в машину» becomes «В машине» by itself.
 *
 * For «Состояние» the six trips tell one story (the rear left loses air, a refuel before the motorway) after five weeks of
 * history whose trips are no longer there: reports/<car>/health.json written before the first start (seedHealth). Two
 * more cars have only such a file: car-fresh (one trip yet) and car-partly (a wheel without a sensor, no odometer lately). A
 * fourth, car-wheels, changed to its winter set before the last trip but one (wheels.json): «Отменить», the break in the chart.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const zlib = require('zlib');
const crypto = require('crypto');
const F = require('../../../shared/rec_format');
const R = require('../../receiver');
const Paper = require('../../lib/paper');

const args = process.argv.slice(2);
const arg = (name, def) => { const i = args.indexOf(name); return i >= 0 && args[i + 1] ? args[i + 1] : def; };
const DATA = path.resolve(arg('--data', path.join(__dirname, '..', '..', 'data-dev')));
const PORT = Number(arg('--port', '8091'));
const CAR = 'car-demo';
const TOKEN = 'dev-' + 'x'.repeat(40);
const OLDER = 'car-older', OLDER_TOKEN = 'dev-' + 'y'.repeat(40);      // a second paired car, for «Приборы» alone
const USER = 'dev', PASS = 'dev-password-12';
const LAT0 = 10.0, LON0 = 10.0;
const NC = F.KEYS.length;
const IDX = {};
F.KEYS.forEach((k, i) => { IDX[k] = i; });
const FAST = new Set(F.COLUMNS.filter((c) => c.group === 'fast' || c.group === 'state').map((c) => c.key));

/* ---------------- the drives ---------------- */

const DAY = 86400000;
let TRACK_ROWS = null;
const now = Date.now();
const at = (daysAgo, h, mi) => {
    const d = new Date(now - daysAgo * DAY);
    d.setHours(h, mi, 0, 0);
    return d.getTime();
};

/** Speed in km/h at t seconds: a list of [untilS, fn(tInStep)] steps. */
function steps(list) {
    return (t) => {
        let t0 = 0;
        for (const s of list) {
            if (t < s[0]) return Math.max(0, s[1](t - t0, t));
            t0 = s[0];
        }
        return 0;
    };
}
const launch = (cap) => (t) => Math.min(cap, 26 * t - 0.6 * t * t);
const cruise = (v, a, p) => (t) => v + a * Math.sin(t / p);
const brake = (v0, dec) => (t) => v0 - dec * t;

// curvature along the road (1/m) by distance s (m); a lap of the track closes its heading every 3 km
const LAP = 3000;
const circuit = (s) => (2 * Math.PI / LAP) * (1 + 1.7 * Math.sin(2 * Math.PI * s / 1000) + 0.6 * Math.sin(2 * Math.PI * s / 600));
const meander = (a, b) => (s) => a * Math.sin(s / 160) + b * Math.sin(s / 41);
/** On the track: as fast as the next 150 m of curvature lets (0.9 g sideways), 175 at most. */
const lapSpeed = (s) => {
    let k = 0;
    for (let x = 0; x <= 150; x += 25) k = Math.max(k, Math.abs(circuit(s + x)));
    return Math.min(175, Math.sqrt(8.8 / Math.max(k, 1e-4)) * 3.6);
};

// odo, fuel: at the start; rl: the rear left's pressure at 20 C in that trip (the other three hold P20)
const P20 = { fl: 2.44, fr: 2.45, rl: 2.34, rr: 2.44 };
const L100 = 11;
/** A tyre's gauge pressure at temp C, from its pressure at 20 C. */
const hot = (p20, temp) => (p20 + 1) * (temp + 273.15) / 293.15 - 1;

const DRIVES = [
    { id: 'city', start: Math.min(at(0, 8, 32), now - 2 * 3600000), odo: 24902, fuel: 41, rl: 2.12, durS: 22 * 60, curv: meander(0.004, 0.003), oil0: 40, speed: steps([
        [8, () => 0], [30, (t) => Math.min(50, t * 3.2)], [420, (t) => cruise(42, 12, 25)(t)], [460, (t) => brake(40, 1)(t)],
        [500, () => 0], [900, (t) => Math.min(55, t * 2) - 8 * Math.max(0, Math.sin(t / 40))], [1320, (t) => cruise(38, 14, 30)(t)]]) },
    { id: 'motorway', start: at(1, 17, 5), odo: 24790, fuel: 52, rl: 2.15, durS: 48 * 60, curv: meander(0.0004, 0.0001), oil0: 70, speed: steps([
        [5, () => 0], [40, (t) => Math.min(90, t * 3)], [2200, (t) => cruise(128, 9, 70)(t)], [2400, (t) => cruise(105, 5, 30)(t)],
        [2880, (t) => cruise(70, 20, 40)(t)]]) },
    { id: 'track', start: at(2, 11, 40), odo: 24706, fuel: 25, rl: 2.17, durS: 30 * 60, oil0: 85, launches: true, lapFrom: 150, curv: (s, t) => (t < 150 ? 0 : circuit(s)),
        speed: (t, s) => steps([[10, () => 0], [24, launch(140)], [40, (x) => brake(140, 8)(x)], [70, () => 0], [84, launch(150)],
            [100, (x) => brake(150, 9)(x)], [130, () => 0], [146, launch(160)], [150, () => 120], [1720, () => lapSpeed(s)], [1800, (x) => brake(80, 1)(x)]])(t) },
    { id: 'hop', start: at(3, 19, 12), odo: 24668, fuel: 27, rl: 2.20, durS: 6 * 60, curv: meander(0.006, 0.002), oil0: 30, speed: steps([[10, () => 0], [360, (t) => cruise(35, 10, 20)(t)]]) },
    { id: 'gap', start: at(5, 9, 0), odo: 24620, fuel: 31, rl: 2.25, durS: 15 * 60, curv: meander(0.002, 0.001), oil0: 55, drop: [7], speed: steps([[6, () => 0], [900, (t) => cruise(75, 25, 50)(t)]]) },
    { id: 'now', start: now - 9 * 60000, odo: 24921, fuel: 39, rl: 2.12, durS: 8 * 60, curv: meander(0.003, 0.001), oil0: 60, open: true, speed: steps([[4, () => 0], [480, (t) => cruise(60, 15, 30)(t)]]) }
];

function tripId(d, i) {
    const x = new Date(d.start);
    const p = (n, w) => String(n).padStart(w || 2, '0');
    return x.getFullYear() + p(x.getMonth() + 1) + p(x.getDate()) + '-' + p(x.getHours()) + p(x.getMinutes()) + p(x.getSeconds()) + '-' + d.id + i;
}

function gearOf(v) { return v < 1 ? 1 : v < 22 ? 1 : v < 42 ? 2 : v < 65 ? 3 : v < 90 ? 4 : v < 115 ? 5 : v < 140 ? 6 : 7; }
const RATIO = [0, 120, 75, 52, 40, 32, 27, 23];

/** The rows of one drive at 10 Hz: [{ u, m, fresh, cells }]. */
function rows(d) {
    const out = [];
    const mono0 = 3600000 + Math.round(d.start % 1000000);
    const off = d.start - mono0;
    const n = d.durS * 10;
    const held = {};
    let lat = LAT0 + (d.start % 7) * 0.01, lon = LON0 + (d.start % 5) * 0.01, hdg = (d.start % 360) * Math.PI / 180;
    let vPrev = 0, odo = d.odo, dist = 0, lapDist = 0;
    const r = crypto.createHash('sha256').update(d.id).digest();
    let ri = 0;
    const rnd = () => { ri = (ri + 1) % r.length; return r[ri] / 255 - 0.5; };
    for (let i = 0; i < n; i++) {
        const t = i / 10;
        // the car's own inertia: at most 0.8 g up (less at speed) and 1 g down, whatever the drive's steps say
        const up = 2.8 * Math.min(1, 70 / Math.max(vPrev, 70));
        const v = Math.max(0, Math.min(vPrev + up, Math.max(vPrev - 3.5, d.speed(t, lapDist))));
        const a = (v - vPrev) / 3.6 * 10;               // m/s2
        vPrev = v;
        const gear = gearOf(v);
        const rpm = v < 1 ? 800 : Math.min(6900, 900 + v * RATIO[gear]);
        const thr = Math.max(0, Math.min(1, a / 6 + v / 250));
        const step = v / 3.6 / 10;
        dist += step;
        if (!d.lapFrom || t >= d.lapFrom) lapDist += step;
        const k = d.curv(d.lapFrom ? lapDist : dist, t);
        hdg += k * step;
        lat += Math.cos(hdg) * step / 111320;
        lon += Math.sin(hdg) * step / (111320 * Math.cos(lat * Math.PI / 180));
        odo += step / 1000;
        const vals = {
            speed_kmh: v, rpm, gear: v < 0.5 && t < 3 ? 1 : gear, lever: 'D', program: d.launches ? 'S' : 'D',
            drive_mode: d.launches ? 'SPORT' : d.id === 'motorway' ? 'COMFORT' : 'COMFORT', vstate: 8,
            g_long: a / 9.81 + rnd() * 0.02, g_lat: Math.max(-1.2, Math.min(1.2, k * (v / 3.6) * (v / 3.6) / 9.81 + rnd() * 0.02)),
            boost_fes_kpa: 100 + 150 * thr, torque_nm: 450 * thr, power_pct: 100 * thr, torque_pct: 100 * thr,
            coolant_temp_c: Math.min(92, d.oil0 + 20 + t / 20), oil_temp_c: Math.min(d.launches ? 118 : 104, d.oil0 + t / 25),
            gearbox_oil_temp_c: Math.min(95, d.oil0 - 5 + t / 35), ambient_temp_c: 6.5 + Math.sin(t / 600),
            fuel_l: Math.round(d.fuel - (odo - d.odo) * L100 / 100), range_km: Math.round((d.fuel - (odo - d.odo) * L100 / 100) * 100 / L100), odo_km: Math.floor(odo)
        };
        if (i % 20 === 0) Object.assign(vals, { boost_dme_kpa: 98 + 150 * thr, boost_target_kpa: 100 + 160 * thr, oil_press_bar: 1.5 + rpm / 2500, intake_temp_c: 22 + 8 * thr, charge_air_temp_c: 30 + 20 * thr, battery_v: 14.2, rev_limit_rpm: 6900 });
        if (i % 10 === 0) Object.assign(vals, { lat, lon, alt_m: 120 + 10 * Math.sin(t / 200), heading_deg: ((hdg * 180 / Math.PI) % 360 + 360) % 360, gps_fix: 3, gnss_lat: lat + 0.00001, gnss_lon: lon });
        if (i % 100 === 0) {
            const T = { fl: 14 + Math.min(20, t / 60), fr: 14 + Math.min(20, t / 58), rl: 13 + Math.min(20, t / 62), rr: 13 + Math.min(20, t / 61) };
            Object.keys(T).forEach((w) => { vals['tyre_temp_' + w + '_c'] = T[w]; vals['tyre_press_' + w + '_bar'] = hot(w === 'rl' ? d.rl : P20[w], T[w]); });
        }
        const flags = new Array(NC).fill(false);
        Object.keys(vals).forEach((k) => {
            if (IDX[k] === undefined) return;
            const c = F.cell(k, vals[k]);
            if (FAST.has(k) || held[k] !== c || /^(lat|lon|gnss_|alt_m|heading|gps_fix|boost_dme|boost_target|oil_press|intake|charge_air|battery|rev_limit)/.test(k)) {
                held[k] = c;
                flags[IDX[k]] = true;
            }
        });
        const m = mono0 + i * 100;
        out.push({ u: m + off, m, fresh: F.freshHex(flags, NC), cells: F.KEYS.map((k) => (held[k] === undefined ? '' : held[k])) });
    }
    return { rows: out, off };
}

function segments(d, trip) {
    const { rows: all, off } = rows(d);
    if (d.id === 'track') TRACK_ROWS = all;
    const per = 600;
    const out = [];
    const total = Math.ceil(all.length / per);
    for (let seq = 0; seq < total; seq++) {
        const part = all.slice(seq * per, (seq + 1) * per);
        const last = seq === total - 1;
        const final = last && !d.open;
        const meta = {
            v: 1, car: CAR, trip, seq, n: seq + 1, final, why: final ? 'end' : 'time', app: '0.34.0', node: 'v8.16.2',
            boot: '3f1c2b9a-0000-4000-8000-0000000000' + String(DRIVES.indexOf(d)).padStart(2, '0'), clock: 'ok', off_ms: off,
            tz_min: -new Date(d.start).getTimezoneOffset(), mono0: part[0].m, mono1: part[part.length - 1].m, rows: part.length, cols: NC + 3, upd: {}, lost: 0
        };
        const lines = part.map((x) => F.rowLine(x.u, x.m, x.fresh, x.cells));
        const gz = zlib.gzipSync(Buffer.from(F.segmentText(meta, F.KEYS, lines)), { level: 6 });
        out.push({ meta, gz, sha: crypto.createHash('sha256').update(gz).digest('hex') });
    }
    return out.filter((s) => !(d.drop || []).includes(s.meta.seq));
}

/* ---------------- HTTP ---------------- */

function req(port, o) {
    return new Promise((resolve, reject) => {
        const r = http.request({ host: '127.0.0.1', port, method: o.method, path: o.path, headers: o.headers }, (res) => {
            const b = [];
            res.on('data', (c) => b.push(c));
            res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text: Buffer.concat(b).toString('utf8') }));
        });
        r.on('error', reject);
        r.end(o.body);
    });
}

async function upload(port, s) {
    return req(port, { method: 'POST', path: '/api/v1/segments', body: s.gz, headers: {
        authorization: 'Bearer ' + TOKEN, 'content-type': 'application/gzip', 'x-car-id': CAR, 'x-trip-id': s.meta.trip,
        'x-seq': String(s.meta.seq), 'x-sha256': s.sha, 'x-rec-format': '1', 'user-agent': 'cat-clusters/0.34.0 node/v8.16.2', 'content-length': s.gz.length
    } });
}

/** The owner's login as the browser does it: the form and its token cookie, the POST, then the session's CSRF token. */
let SESSION = null;
const cookieOf = (r, name) => ((r.headers['set-cookie'] || []).map((c) => c.split(';')[0]).find((c) => c.indexOf(name + '=') === 0) || null);
async function login(port) {
    if (SESSION) return SESSION;
    const same = { origin: 'http://127.0.0.1:' + port, 'sec-fetch-site': 'same-origin' };
    const g = await req(port, { method: 'GET', path: '/login' });
    const pre = cookieOf(g, 'cc_pre');
    const tok = (/name="_csrf" value="([^"]+)"/.exec(g.text) || [])[1];
    const body = new URLSearchParams({ user: USER, pass: PASS, _csrf: tok || '', next: '/' }).toString();
    const p = await req(port, { method: 'POST', path: '/login', body, headers: Object.assign({ cookie: pre || '', 'content-type': 'application/x-www-form-urlencoded', 'content-length': Buffer.byteLength(body) }, same) });
    const sid = cookieOf(p, 'cc_sid');
    if (p.status !== 303 || !sid) throw new Error('login: ' + p.status);
    const a = await req(port, { method: 'GET', path: '/ui/api/app', headers: { cookie: sid } });
    SESSION = { cookie: sid, csrf: JSON.parse(a.text).csrf, same };
    return SESSION;
}

async function form(port, p) {
    const s = await login(port);
    return req(port, { method: 'POST', path: p, body: '', headers: Object.assign({ cookie: s.cookie, 'x-csrf-token': s.csrf, 'content-type': 'application/x-www-form-urlencoded', 'content-length': 0 }, s.same) });
}

/**
 * A RaceBox session over the track drive's first ten laps' minutes (RaceBox's own CSV, 25 Hz): the car's speed and
 * shape with a little noise, its clock 1.3 s behind the RaceBox's, so the match has something to find.
 */
function raceboxCsv() {
    if (!TRACK_ROWS) return null;
    const iS = IDX.speed_kmh, iLa = IDX.lat, iLo = IDX.lon, iGx = IDX.g_long, iGy = IDX.g_lat;
    const pts = [];
    let la = null, lo = null;
    TRACK_ROWS.forEach((r) => {
        if (r.cells[iLa] !== '') la = Number(r.cells[iLa]);
        if (r.cells[iLo] !== '') lo = Number(r.cells[iLo]);
        pts.push({ u: r.u + 1300, v: Number(r.cells[iS]) || 0, la, lo, gx: Number(r.cells[iGx]) || 0, gy: Number(r.cells[iGy]) || 0 });
    });
    const from = pts[0].u + 140000, to = from + 600000;
    let s = 'Record,Time,Latitude,Longitude,Altitude,Speed,GForceX,GForceY,GForceZ,Lap,GyroX,GyroY,GyroZ\r\n';
    let k = 0, n = 0;
    for (let u = from; u < to; u += 40) {
        while (k < pts.length - 2 && pts[k + 1].u <= u) k++;
        const a = pts[k], b = pts[k + 1], f = Math.max(0, Math.min(1, (u - a.u) / (b.u - a.u)));
        const lerp = (x, y) => x + (y - x) * f;
        if (a.la === null || b.la === null) continue;
        const noise = Math.sin(u / 37) * 0.08;
        s += (++n) + ',' + new Date(u).toISOString() + ',' + lerp(a.la, b.la).toFixed(7) + ',' + lerp(a.lo, b.lo).toFixed(7) + ',121.0,' + Math.max(0, lerp(a.v, b.v) + noise).toFixed(2) + ',' +
            lerp(a.gx, b.gx).toFixed(3) + ',' + lerp(a.gy, b.gy).toFixed(3) + ',1.000,0,0.10,-0.20,0.00\r\n';
    }
    return s;
}

async function uploadRacebox(port, csv) {
    const b = '----dashseed' + crypto.randomBytes(6).toString('hex');
    const body = Buffer.concat([Buffer.from('--' + b + '\r\nContent-Disposition: form-data; name="file"; filename="RaceBox Track Session.csv"\r\nContent-Type: text/csv\r\n\r\n'), Buffer.from(csv), Buffer.from('\r\n--' + b + '--\r\n')]);
    const se = await login(port);
    return req(port, { method: 'POST', path: '/racebox/upload', body, headers: Object.assign({ cookie: se.cookie, 'x-csrf-token': se.csrf, 'content-type': 'multipart/form-data; boundary=' + b, 'content-length': body.length }, se.same) });
}

/**
 * A made-up state of the camera builder for «Камеры» (numbers only, places around 10N 10E, no real camera): its
 * status, the counts per country, the packs, two marks from the car, two records of the owner's, one hidden camera.
 * The builder's own files are written at every start (so it never looks stopped); the owner's only once.
 */
function seedCams() {
    const out = path.join(DATA, 'cams', 'out'), inn = path.join(DATA, 'cams', 'in');
    fs.mkdirSync(path.join(out, 'packs'), { recursive: true });
    fs.mkdirSync(inn, { recursive: true });
    const t = Date.now(), iso = (ms) => new Date(ms).toISOString();
    const w = (dir, f, o) => fs.writeFileSync(path.join(dir, f), JSON.stringify(o));
    const cc = { RS: [612, 430, 60, 112, 10], HR: [388, 301, 41, 40, 6], HU: [905, 702, 160, 0, 43], AT: [1203, 980, 120, 88, 15], SI: [214, 170, 22, 18, 4], PL: [1460, 1100, 260, 90, 10], FR: [3320, 2400, 600, 300, 20], IT: [6105, 5200, 500, 380, 25], DE: [0, 0, 0, 0, 0], ME: [96, 80, 10, 0, 6] };
    const countries = {};
    Object.keys(cc).forEach((k) => {
        const [total, fixed, red, avg, mob] = cc[k];
        if (!total) return;
        countries[k] = { total, hidden: k === 'RS' ? 1 : 0, types: { fixed, red_light: red, average_section: avg, mobile_zone: mob }, sources: k === 'RS' ? { osm: total - 102, rs_toll: 102 } : k === 'PL' ? { osm: 900, pl_canard: 560 } : k === 'FR' ? { osm: 1200, fr_radars: 2120 } : { osm: total }, fresh: t - 3 * 3600000 };
    });
    w(out, 'status.json', {
        at: t - 40000, job: { key: 'osm:HU', try: 1, since: t - 90000 },
        jobs: { 'osm:RS': { source: 'osm', cc: 'RS' }, 'no_nvdb:NO': { source: 'no_nvdb', cc: 'NO', fails: 3, err: 'timeout' }, 'pl_canard:PL': { source: 'pl_canard', cc: 'PL', held: { id: 'held-pl-canard-0001', prev: 1210, count: 640 } } },
        files: {}, warnings: []
    });
    w(out, 'summary.json', {
        countries,
        sources: { osm: { last_ok: t - 3600000, count: 13150 }, rs_toll: { last_ok: t - 86400000, count: 102 }, pl_canard: { last_ok: t - 7200000, count: 560 }, fr_radars: { last_ok: t - 5 * 3600000, count: 2120 } },
        merge: { osm: { merged: 0, added: 13150 }, rs_toll: { merged: 14, added: 88 }, pl_canard: { merged: 212, added: 348 }, fr_radars: { merged: 930, added: 1190 } },
        hidden: [{ mark: 'mark-demo-0001', type: 'fixed', maxspeed: 60, cc: 'RS', lat: 10.052, lon: 10.041 }],
        dups: { europe: { removed: 37, xborder: 2, left: 0 } }
    });
    w(path.join(out, 'packs'), 'current.json', {
        serial: 12, sets: {
            balkans: { serial: 12, etag: '"12-a1b2c3d4"', file: 'balkans-12.json.gz', count: 2720, bytes: 98304, built: iso(t - 3600000) },
            europe: { serial: 12, etag: '"12-0f0e0d0c"', file: 'europe-12.json.gz', count: 14290, bytes: 1048576, built: iso(t - 3600000) },
            rs: { serial: 12, etag: '"12-11223344"', file: 'rs-12.json.gz', count: 612, bytes: 24576, built: iso(t - 3600000) }
        }
    });
    w(out, 'marks_view.json', { marks: { 'mark-demo-0002': { near: { type: 'fixed', lim: 60, d: 35, id: 'osm:n1001' }, cc: 'RS' }, 'mark-demo-0003': { near: { type: 'fixed', lim: 80, d: 22, id: 'osm:n1002' }, cc: 'RS' } } });
    if (!fs.existsSync(path.join(inn, 'marks.json'))) {
        w(inn, 'marks.json', { marks: [
            { id: 'mark-demo-0002', car: CAR, state: 'pending', kind: 'camera', t: t - 2 * 3600000, lat: 10.0123, lon: 10.0345, kmh: 74, hdg: 92 },
            { id: 'mark-demo-0003', car: CAR, state: 'pending', kind: 'not_here', t: t - 26 * 3600000, lat: 10.0456, lon: 10.0789, kmh: 51 },
            { id: 'mark-demo-0001', car: CAR, state: 'accepted', kind: 'not_here', t: t - 50 * 3600000, lat: 10.052, lon: 10.041, kmh: 60, hide: 'osm:n1000', decided: t - 49 * 3600000 }
        ] });
    }
    if (!fs.existsSync(path.join(inn, 'manual.json'))) {
        w(inn, 'manual.json', { items: [
            { id: '0a1b2c3d4e5f', at: t - 5 * 86400000, type: 'average_section', lat: 10.101, lon: 10.202, end_lat: 10.121, end_lon: 10.251, maxspeed: 80, bearing: null, bidir: true, cc: 'RS', unofficial: false, note: 'участок у моста' },
            { id: '1b2c3d4e5f60', at: t - 2 * 86400000, type: 'fixed', lat: 10.083, lon: 10.144, maxspeed: 50, bearing: 270, bidir: false, cc: 'RS', unofficial: true, note: '' }
        ] });
    }
}

/**
 * What reports/<car>/health.json (server/lib/car_health.js) keeps of trips that are no longer on the server: five weeks
 * of the demo car up to its first trip here, and the two cars for the page's empty and partly unknown states.
 */
function seedHealth() {
    let k = 0;
    const wob = () => { k++; return Math.sin(k * 12.9898) * 0.012; };
    const r3 = (v) => Math.round(v * 1000) / 1000;
    const row = (daysAgo, o) => {
        const start = at(daysAgo, 8 + (k % 10), 15);
        const p20 = {};
        Object.keys(P20).forEach((w) => { const p = o.p20 && w in o.p20 ? o.p20[w] : P20[w]; p20[w] = p === null ? null : r3(p + wob()); });
        return { trip: tripId({ start, id: 'old' }, daysAgo), sort: start, start, end: start + 35 * 60000, odo0: o.odo0, odo1: o.odo1, fuel0: o.fuel0, fuel1: o.fuel1, p20, n: 12000 };
    };
    const save = (car, trips) => {
        const dir = path.join(DATA, 'reports', car);
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, 'health.json'), JSON.stringify({ v: 1, trips }));
    };
    const demo = [];
    let odo = 22700, fuel = 24;
    for (let d = 41; d >= 7; d--) {
        if (d % 5 === 3) continue;                              // no trip that day
        const km = 38 + (d * 17) % 40, l = km * (10.5 + (d % 7) / 2) / 100;
        if (fuel - l < 6) fuel = 52;                            // refuelled before this trip
        demo.push(row(d, { odo0: odo, odo1: odo + km, fuel0: Math.round(fuel), fuel1: Math.round(fuel - l) }));
        odo += km;
        fuel -= l;
    }
    // the last of them runs into the first trip here (24620 km, 31 l): what lies between was driven unrecorded
    const shift = 24620 - Math.round((fuel - 31) / L100 * 100) - odo;
    demo.forEach((r) => { r.odo0 += shift; r.odo1 += shift; });
    save(CAR, demo);
    // what the owner answered to some of those refuels (server/lib/report_price.js): every third one he forgot
    const paid = demo.map((r, i) => [r, demo[i - 1]]).filter((x) => x[1] && x[0].fuel0 - x[1].fuel1 >= 5).filter((x, i) => i % 3 !== 1).map(([r, was], i) => {
        const litres = r.fuel0 - was.fuel1;
        return { n: r.start + 600000, id: 'fuel-' + CAR + '-' + r.trip + '-1', odo: r.odo0, lo: was.odo1, t: r.start, litres, more: false, value: Math.round(litres * (196 + i * 2) / 10) * 10, per: 'sum', cur: 'RSD', at: r.start + 600000 };
    });
    fs.writeFileSync(path.join(DATA, 'reports', CAR, 'prices.json'), JSON.stringify({ v: 1, prices: paid }));
    save('car-fresh', [row(1, { odo0: 8010, odo1: 8033, fuel0: 47, fuel1: 44 })]);
    save('car-partly', [12, 11, 9, 8, 6, 5, 3, 2].map((d, i) => row(d, {
        odo0: i < 6 ? 51200 + i * 60 : null, odo1: i < 6 ? 51250 + i * 60 : null, fuel0: i < 4 ? 40 - i * 7 : 54 - (i - 4) * 6, fuel1: i < 4 ? 34 - i * 7 : 49 - (i - 4) * 6,
        p20: { fl: 2.44 - i * 0.027, rr: null }
    })));
    const swap = [20, 18, 17, 15, 13, 12, 10, 8, 6, 4, 2, 1].map((d, i) => row(d, {
        odo0: 30100 + i * 50, odo1: 30140 + i * 50, fuel0: 50 - i % 6 * 7, fuel1: 45 - i % 6 * 7, p20: i < 10 ? {} : { fl: 2.25, fr: 2.26, rl: 2.24, rr: 2.25 }
    }));
    save('car-wheels', swap);
    fs.writeFileSync(path.join(DATA, 'reports', 'car-wheels', 'wheels.json'), JSON.stringify({ v: 1, marks: [{ at: swap[10].sort, set: at(1, 20, 0) }] }));
    // the last values as a trip's report would leave them (state.json): no range, no rear right
    fs.writeFileSync(path.join(DATA, 'reports', 'car-partly', 'state.json'), JSON.stringify({
        v: 1, trip: null, at: at(2, 15, 50), odo_km: null, range_km: null, fuel_l: 31, tyres: { fl: 2.3, fr: 2.5, rl: 2.4, rr: null }
    }));
}

/* ---------------- papers: the bridge, played ---------------- */

/** A picture of a receipt that is none: a white sheet with grey bars, different for each seed. */
function sheet(seed) {
    const w = 360, h = 520, rnd = (i) => crypto.createHash('sha256').update(seed + ':' + i).digest()[0] / 255, raw = Buffer.alloc((w + 1) * h, 250);
    for (let y = 0; y < h; y++) raw[y * (w + 1)] = 0;
    for (let i = 0; i < 17; i++) {
        const y0 = 30 + i * 28, x1 = 40 + Math.round(90 + rnd(i) * 120);
        for (let y = y0; y < y0 + (i ? 9 : 16); y++) { raw.fill(i ? 150 : 90, y * (w + 1) + 41, y * (w + 1) + 1 + x1); if (i) raw.fill(120, y * (w + 1) + 270, y * (w + 1) + 321); }
    }
    const part = (type, data) => {
        const b = Buffer.concat([Buffer.from(type, 'latin1'), data]), o = Buffer.alloc(b.length + 8);
        o.writeUInt32BE(data.length, 0); b.copy(o, 4); o.writeUInt32BE(zlib.crc32 ? zlib.crc32(b) : crc(b), b.length + 4);
        return o;
    };
    const head = Buffer.alloc(13);
    head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8;
    return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), part('IHDR', head), part('IDAT', zlib.deflateSync(raw)), part('IEND', Buffer.alloc(0))]);
}
/** The PNG's checksum (zlib has one from Node 22 on). */
function crc(b) {
    let c = 0xffffffff;
    for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; }
    return (c ^ 0xffffffff) >>> 0;
}

const TG_OUT = path.join(DATA, 'tg', 'out'), TG_IN = path.join(DATA, 'tg', 'in'), readOr = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return d; } };
/** As the bridge writes: a new file renamed into place. */
function tgOut(name, o) {
    fs.mkdirSync(path.join(TG_OUT, 'papers'), { recursive: true, mode: 0o700 });
    fs.writeFileSync(path.join(TG_OUT, name + '.new'), JSON.stringify(o));
    fs.renameSync(path.join(TG_OUT, name + '.new'), path.join(TG_OUT, name));
}
const paperJob = (n, o) => Object.assign({
    n, u: [], mg: null, at: n, note: null, re: null, of: null, pages: [], state: 'read', tries: 1, bills: 1, next: 0, why: null, told: null, result: null, model: 'claude-opus-5-6', usd: 0.03, done: n + 15000
}, o);

function seedPapers() {
    if (fs.existsSync(path.join(TG_OUT, 'papers.json'))) return;
    fs.mkdirSync(path.join(TG_OUT, 'papers'), { recursive: true, mode: 0o700 });
    const iso = (ms) => { const d = new Date(ms), p = (v) => String(v).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); };
    const L = (name, orig, type, qty, sum) => ({ name, orig, type, qty, sum }), fuelOf = (litres, per, sum) => ({ litres, per_litre: per, sum, type: 'BMB 98' });
    const list = [
        // the refuel before the motorway: what Claude was not sure of, and a mileage that is not the car's
        [at(1, 17, 20), 1, { kind: 'fuel', title: 'Чек с заправки', date: iso(at(1, 0, 0)), time: '16:50', seller: 'Primer Petrol', total: 7295, odometer_km: 14790, fuel: fuelOf(36.75, 198.5, 7295),
            doubts: [{ field: 'total', values: ['7295', '7795'] }], unclear: 'название топлива размыто' }],
        [at(4, 18, 0), 1, { kind: 'fuel', title: 'Чек с заправки', date: iso(at(4, 0, 0)), time: '17:40', seller: 'Primer Petrol', total: 4300, fuel: fuelOf(18.3, 198.5, 4300) }],
        [at(6, 15, 0), 2, { kind: 'service', title: 'Замена масла и тормозов', date: iso(at(6, 0, 0)), seller: 'Primer Servis', total: 74900, odometer_km: 24610, pages: [1, 2],
            services: ['oil', 'oil_filter', 'cabin_filter', 'brake_pads', 'brake_discs', 'brake_fluid', 'wipers'], next_service: { km: 39600, date: iso(now + 359 * DAY) }, items: [
                L('Замена масла и фильтра', 'Zamena ulja i filtera', 'work', 1, 3500), L('Масло 5W-30', 'Motorno ulje 5W-30', 'fluid', 5.5, 13200), L('Фильтр масляный', 'Filter ulja', 'part', 1, 2400), L('Фильтр салона', 'Filter kabine', 'part', 1, 3900),
                L('Замена фильтра салона', 'Zamena filtera kabine', 'work', 1, 1200), L('Колодки тормозные передние', 'Disk pločice prednje', 'part', 1, 9800), L('Диски тормозные передние', 'Diskovi prednji', 'part', 2, 24600), L('Замена дисков и колодок', 'Zamena diskova i pločica', 'work', 1, 6500),
                L('Жидкость тормозная DOT 4', 'Kočiona tečnost DOT 4', 'fluid', 1, 1700), L('Замена тормозной жидкости', 'Zamena kočione tečnosti', 'work', 1, 2100), L('Щётки стеклоочистителя', 'Metlice brisača', 'part', 1, 3600), L('Омыватель', 'Tečnost za vetrobran', 'fluid', 2, 600),
                L('Диагностика', 'Dijagnostika', 'work', 1, 1500), L('Утилизация', 'Odlaganje otpada', 'other', 1, 300)] }],
        [at(9, 12, 0), 1, { kind: 'other', title: 'Коврики', date: iso(at(9, 0, 0)), seller: 'Primer Delovi', total: 5400, items: [L('Коврики в салон', 'Patosnice', 'part', 1, 5400)], unclear: 'срок гарантии не попал на фото' }],
        [at(20, 10, 0), 1, { kind: 'insurance', title: 'Полис', date: iso(at(20, 0, 0)), seller: 'Primer Osiguranje', total: 31500 }],
        [at(24, 19, 0), 1, { kind: 'road', title: 'Парковка', date: iso(at(24, 0, 0)), time: '18:20', seller: 'Primer Parking', currency: 'EUR', total: 3.5 }],
        // older ones, for «Техсостояние»: a work whose term is over, one that ends soon, a part that was only bought, a work that does not say where, an advice
        [at(5, 13, 0), 1, { kind: 'insurance', title: 'Страховка на год', date: iso(at(345, 0, 0)), seller: 'Primer Osiguranje', total: 29800, valid_until: iso(now + 20 * DAY) }],
        [at(5, 13, 5), 1, { kind: 'other', title: 'Чек магазина запчастей', date: iso(at(12, 0, 0)), seller: 'Primer Delovi', total: 6100, items: [L('Воздушный фильтр', 'Filter vazduha', 'part', 1, 6100)] }],
        [at(5, 13, 10), 1, { kind: 'service', title: 'Заказ-наряд', date: iso(at(410, 0, 0)), seller: 'Primer Servis', total: 21900, odometer_km: 12900, services: ['oil', 'oil_filter', 'transfer_oil'],
            items: [L('Замена масла и фильтра', 'Zamena ulja i filtera', 'work', 1, 3500), L('Масло 5W-30', 'Motorno ulje 5W-30', 'fluid', 5.5, 12400), L('Замена масла в раздатке', 'Zamena ulja u razvodniku', 'work', 1, 6000)] }],
        [at(5, 13, 15), 1, { kind: 'service', title: 'Заказ-наряд', date: iso(at(60, 0, 0)), seller: 'Primer Gume', total: 9200, services: ['wheel_swap', 'brake_pads'],
            items: [L('Сезонная смена колёс, зимние', 'Sezonska zamena točkova', 'work', 1, 4200), L('Замена тормозных колодок', 'Zamena pločica', 'work', 1, 5000), L('Рекомендуется замена свечей зажигания', 'Preporuka: svećice', 'other', 1, null)] }]
    ].sort((a, b) => a[0] - b[0]);
    tgOut('papers.json', { v: 1, spent: {}, papers: list.map(([n, k, p]) => paperJob(n, {
        pages: Array.from({ length: k }, (v, i) => {
            const name = n + '-' + (i + 1) + '.png', data = sheet(name);
            fs.writeFileSync(path.join(TG_OUT, 'papers', name), data);
            return { f: null, kind: 'photo', mid: null, name, size: data.length };
        }),
        result: Paper.clean({ papers: [Object.assign({ pages: [1], currency: 'RSD' }, p)] }, now).papers
    })) });
}

/** What the played bridge makes of something said: the fields of its job. Of his words nothing is kept, as the real one does it (tg/say.js). */
function heardAs(text) {
    const d = new Date(), day = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'), sum = /\d+/.exec(text), total = sum ? Number(sum[0]) : null;
    if (/запомни/i.test(text)) return { state: 'failed', why: 'memory', text: 'Это демо: здесь ничего не запоминается', heard: null, day };
    const [title, services] = /масл/i.test(text) ? ['Масло', ['oil', 'oil_filter']] : /колод/i.test(text) ? (/задн/i.test(text) ? ['Задние колодки', ['brake_pads']] : ['Передние колодки', ['brake_pads']]) : ['Расход на машину', []];
    const paper = Paper.clean({ papers: [{ kind: services.length ? 'service' : 'other', title, pages: [], date: day, currency: 'RSD', total, services, items: [] }] }, Date.now()).papers;
    return { state: 'read', result: paper, notes: [], line: 'Записал: ' + title.toLowerCase() + (total === null ? '' : ', ' + total + ' дин'), heard: null, day };
}

/** The bridge's reading, played each second: what is handed over becomes a job at once and is «read» 6 s later. -> its timer */
function playReader() {
    const status = () => tgOut('status.json', { on: true, why: null, at: Date.now(), chat: false, papers: { on: true, why: null, month_usd: 0, limit_usd: 10, month_n: 0, say: true }, faults: { why: null, known: 0 } });
    let told = 0;
    const step = () => {
        if (Date.now() - told >= 5 * 60000) { status(); told = Date.now(); }
        const file = readOr(path.join(TG_OUT, 'papers.json'), { v: 1, spent: {}, papers: [] }), jobs = file.papers, up = path.join(TG_IN, 'up'), was = JSON.stringify(jobs), known = readOr(path.join(TG_IN, 'papers.json'), {});
        const manifests = (() => { try { return fs.readdirSync(up).filter((f) => /^[0-9a-f]{32}\.json$/.test(f)); } catch (e) { return []; } })();
        const pagesOf = (root) => jobs.filter((j) => j.n === root || j.of === root).reduce((a, j) => a + j.pages.length, 0);
        for (const m of manifests.map((f) => readOr(path.join(up, f), null)).filter((x) => x && !jobs.some((j) => j.up === x.id)).sort((a, b) => a.at - b.at)) {
            const n = Math.max(Date.now(), known.seen || 0, m.of || 0, ...jobs.map((j) => j.n)) + 1, root = m.of || n, had = pagesOf(root);
            if (m.say) { jobs.push(paperJob(n, { up: m.id, at: m.at, say: true, state: 'new', tries: 0, bills: 0, usd: 0, done: null })); continue; }
            const pages = m.pages.map((p, i) => {
                const name = root + '-' + (had + i + 1) + '.' + p.ext;
                fs.copyFileSync(path.join(up, m.id + '-' + (i + 1) + '.' + p.ext), path.join(TG_OUT, 'papers', name));
                return { f: null, kind: p.ext === 'pdf' ? 'doc' : 'photo', mid: null, name, size: p.size };
            });
            jobs.push(paperJob(n, Object.assign({ up: m.id, at: m.at, note: m.note, pages, state: 'new', tries: 0, bills: 0, usd: 0, done: null }, m.of ? { of: m.of, k: m.k } : {})));
        }
        for (const j of jobs.filter((x) => x.state === 'new' && Date.now() - x.n >= 6000)) {
            if (j.say) { Object.assign(j, { tries: 1, bills: 1, done: Date.now() }, heardAs((readOr(path.join(up, j.up + '.json'), {}).say || {}).text || '')); continue; }
            if (j.of && (known.gone || []).indexOf(j.of) >= 0) { Object.assign(j, { state: 'failed', why: 'del', done: Date.now() }); continue; }
            const now1 = readOr(path.join(TG_IN, 'now.json'), { papers: [] }).papers.find((x) => x.n === j.of), last = jobs.filter((x) => (x.n === j.of || x.of === j.of) && x.n < j.n && x.state === 'read').pop();
            const former = j.of ? (now1 && (!last || now1.last >= last.n) ? now1.list.map((x) => x.paper) : last ? last.result : null) : null, sum = /\d+(?:[.,]\d+)?/.exec((j.of && j.note) || '');
            if (j.of && (!former || /(^|\s)не(\s|$)/i.test(j.note || ''))) { Object.assign(j, { state: 'failed', why: 'answer', told: 'answer', bills: 1, done: Date.now() }); continue; }
            const at0 = former && former[j.k - 1] ? j.k - 1 : 0, total = sum && Number(sum[0].replace(',', '.'));
            const result = former ? former.map((p, i) => Object.assign({}, p, { said: total && i === at0 ? ['total'] : [] }, total && i === at0 ? { total } : {}, { pages: j.pages.length ? Array.from({ length: Math.min(10, pagesOf(j.of)) }, (v, x) => x + 1) : p.pages }))
                : Paper.clean({ papers: [{ kind: 'road', title: 'Парковка', pages: j.pages.map((p, i) => i + 1), seller: 'Primer Parking', currency: 'RSD', total: 240, doubts: [{ field: 'total', values: ['240', '340'] }] }] }, Date.now()).papers;
            Object.assign(j, { state: 'read', tries: 1, bills: 1, done: Date.now(), result });
        }
        if (JSON.stringify(jobs) !== was) tgOut('papers.json', file);
    };
    const run = () => { try { step(); } catch (e) { process.stderr.write('seed: --reader: ' + (e.code || e.message) + '\n'); } };
    run();
    return setInterval(run, 1000);
}

/* ---------------- BMW: the cardata container, played ---------------- */

// a state of the container and the reasons it may give with it (its status.json; null: none)
const BMW_WHY = {
    off: ['no_id', 'bad_id', 'keys_dir'], ready: [null, 'expired', 'denied', 'refused', 'net', 'often', 'changed'], wait: [null],
    on: [null, 'setup', 'no_car', 'many', 'denied', 'full', 'limit', 'net', 'quota'], lost: [null]
};
// with these the container knows nothing of the car yet
const BMW_BARE = ['setup', 'no_car', 'many', 'denied', 'full'];
const BMW_PARTS = ['door_fd', 'door_fp', 'door_rd', 'door_rp', 'win_fd', 'win_fp', 'win_rd', 'win_rp', 'boot', 'hood'];
// the scenes with a name of their own: open (not locked, a window and the boot open, the hood unknown), old (BMW's word three hours old:
// older than the demo's trip on the way, and the block says so), empty (connected, nothing told yet), stale (the container stopped 20
// minutes ago), nolink (a code without BMW's link)
const BMW_SCENES = { on: 'on', open: 'on', old: 'on', empty: 'on', stale: 'on', wait: 'wait', nolink: 'wait', ready: 'ready', lost: 'lost', off: 'off:no_id' };

/** --bmw=SCENE -> { scene, state, why }; throws with the list when it is none. */
function bmwScene(scene) {
    const [state, why = null] = (BMW_SCENES[scene] || scene).split(':');
    if (!BMW_WHY[state] || BMW_WHY[state].indexOf(why) < 0) {
        throw new Error('--bmw=' + scene + ': no such scene. There are: ' + Object.keys(BMW_SCENES).join(', ') + ', and a state with its reason: ' +
            Object.keys(BMW_WHY).map((k) => BMW_WHY[k].filter(Boolean).map((w) => k + ':' + w).join(', ')).filter(Boolean).join(', '));
    }
    return { scene, state, why };
}

/**
 * The made-up car as BMW would know it: the lock, the ten doors, windows and lids, the figures, each with BMW's own time t. It
 * fits the demo car's last trip (the rear left low). over: other values for some fields.
 */
function bmwCar(t, over) {
    const due = new Date(t + 240 * DAY);
    const v = Object.assign({
        lock: 'locked', moving: false, ignition: false, engine: false, fuel_l: 38, fuel_pct: 73, range_km: 340, odo_km: 24929,
        tyre_fl: 2.5, tyre_fr: 2.5, tyre_rl: 2.2, tyre_rr: 2.5, tyre_fl_t: 2.5, tyre_fr_t: 2.5, tyre_rl_t: 2.6, tyre_rr_t: 2.6,
        volt: 12.6, service_km: 7400, service_ym: due.getFullYear() * 100 + due.getMonth() + 1, dtc_n: BMW_FAULTS.length
    }, over || {});
    const f = {};
    BMW_PARTS.concat(Object.keys(v)).forEach((k) => { f[k] = { v: k in v ? v[k] : 'closed', t }; });
    return f;
}

/** The made-up fault memory: known ones, one that is only likely, rear pads that are worn, two that nobody has explained. As many as dtc_n in bmwCar(). */
const BMW_FAULTS = [[64, '804081'], [109, '802A1E'], [18, '213601'], [64, '804070'], [24, 'CF3999'], [42, '0A1234'], [41, '480A12']];
/** The made-up car's card. */
const BMW_CARD = { make: 'BMW', model: 'M240i xDrive', series: 'G42', engine: 'B58B', year: 2022, power: 'petrol', turbo: true, gear: null, awd: true, kw: null };

/**
 * --bmw: the BMW container played by its files, written as it writes them (a new file in cardata/tmp-c renamed into cardata/out).
 * Every second it looks at the receiver's cardata/in/control.json: a counter that grew is that button's press. A code that a button
 * asked for «is confirmed» 20 s later and the first values come 4 s after that; the code of the scene «wait» is never confirmed and
 * runs out after 5 minutes, as BMW's does. -> the timer.
 */
function playBmw(plan) {
    const MIN = 60000, t0 = Date.now(), scene = plan.scene, NAMES = ['connect_n', 'disconnect_n', 'refresh_n'];
    const dir = path.join(DATA, 'cardata'), out = path.join(dir, 'out'), tmp = path.join(dir, 'tmp-c'), ctl = path.join(dir, 'in', 'control.json');
    const counters = () => {
        let c = null;
        try { c = JSON.parse(fs.readFileSync(ctl, 'utf8')); } catch (e) { return null; }
        return c && c.v === 1 && NAMES.every((k) => Number.isSafeInteger(c[k]) && c[k] >= 0) ? { connect_n: c.connect_n, disconnect_n: c.disconnect_n, refresh_n: c.refresh_n } : null;
    };
    // BMW's time of every value: the car was shut two minutes before this start, so not before the demo's trip on the way ended
    // (three hours ago in «old», 16 days ago in «lost»)
    const shut = scene === 'lost' ? t0 - 16 * DAY : scene === 'old' ? t0 - 3 * 3600000 : t0 - 2 * MIN;
    const code = (link) => ({ user: 'DEMO-7Q4K', link: link ? 'https://customer.bmwgroup.com/oneid/link?user_code=DEMO-7Q4K' : null, exp: Date.now() + 5 * MIN });
    const knows = plan.state === 'lost' || (plan.state === 'on' && scene !== 'empty' && BMW_BARE.indexOf(plan.why) < 0);
    // what the played container remembers; the presses made before this start are history, as for the real one
    const m = {
        state: plan.state, why: plan.why, code: plan.state === 'wait' ? code(scene !== 'nolink') : null, lost_n: plan.state === 'lost' ? 1 : 0,
        applied: counters() || { connect_n: 0, disconnect_n: 0, refresh_n: 0 },
        f: knows ? bmwCar(shut, scene === 'open' ? { lock: 'unlocked', win_fd: 'open', boot: 'open', hood: null } : {}) : {},
        ok: knows && plan.state === 'on' ? t0 - (plan.why === 'net' ? 50 : 6) * MIN : null, used: plan.state === 'on' ? 12 : 0, hand: 3,
        confirm: null, first: null, wrote: 0
    };
    const write = () => {
        const now = Date.now(), on = m.state === 'on', every = on && scene === 'on' ? 10800 : 2160;
        const status = {
            v: 1, at: scene === 'stale' ? now - 20 * MIN : now, state: m.state, why: m.why, code: m.state === 'wait' ? m.code : null, lost_n: m.lost_n, applied: m.applied,
            api: {
                ok: m.ok, try: on && m.why === 'net' ? now - 2 * MIN : m.ok, next: on ? Math.max(now + MIN, (m.ok || now) + every * 1000) : null, every_s: every,
                rest: on && m.why === 'limit' ? now + 5 * 3600000 : null, used: m.used, hand: m.hand
            },
            // the stream: delivering in the scene «on», between two tries in the others while a car is known, else off
            stream: !on || BMW_BARE.indexOf(m.why) >= 0 ? { state: 'off', proved: false, since: null, msg: null, next: null } :
                scene === 'on' ? { state: 'up', proved: true, since: t0 - 2 * 3600000, msg: shut, next: null } :
                    { state: 'wait', proved: false, since: t0 - 4 * MIN, msg: null, next: now + 3 * MIN }
        };
        try {
            [out, tmp].forEach((d) => fs.mkdirSync(d, { recursive: true, mode: 0o700 }));
            [['status.json', status], ['state.json', { v: 1, at: now, polled: m.ok, f: m.f }]].forEach(([name, o]) => {
                fs.writeFileSync(path.join(tmp, name), JSON.stringify(o), { mode: 0o600 });
                fs.renameSync(path.join(tmp, name), path.join(out, name));
            });
            // the list of the fault memory, as long as the car is known
            const d = m.f.dtc_n, faults = path.join(out, 'faults.json');
            if (d) fs.writeFileSync(faults, JSON.stringify({ v: 1, at: d.t, n: d.v, whole: true, car: '00000000000000de', list: BMW_FAULTS }), { mode: 0o600 });
            else fs.rmSync(faults, { force: true });
            // what car it is, asked once after the login: the gearbox is not in BMW's answer, so «Техсостояние» asks for it
            const basic = path.join(out, 'basic.json');
            if (Object.keys(m.f).length) fs.writeFileSync(basic, JSON.stringify({ v: 1, at: t0, next: t0 + 180 * DAY, car: '00000000000000de', card: BMW_CARD }), { mode: 0o600 });
            else fs.rmSync(basic, { force: true });
            m.wrote = now;
        } catch (e) { process.stderr.write('seed: --bmw: ' + (e.code || e.message) + '\n'); }
    };
    const step = () => {
        const now = Date.now(), c = counters(), was = JSON.stringify([m.state, m.why, m.applied, m.ok]);
        // in the container's own order: «Отключить BMW» (in «wait» it is «Отменить» and only drops the code), «Подключить BMW», «Обновить»
        if (c && c.disconnect_n > m.applied.disconnect_n && m.state !== 'off') {
            Object.assign(m, { state: 'ready', why: null, code: null, confirm: null, first: null }, m.state === 'wait' ? {} : { f: {}, ok: null });
        }
        if (c && c.connect_n > m.applied.connect_n && (m.state === 'ready' || m.state === 'lost')) Object.assign(m, { state: 'wait', why: null, code: code(true), confirm: now + 20000 });
        if (c && c.refresh_n > m.applied.refresh_n && m.state === 'on' && m.hand > 0) Object.assign(m, { ok: now, used: m.used + 1, hand: m.hand - 1 }, m.why === 'net' ? { why: null } : {});
        if (c) m.applied = c;
        // the code is confirmed, or it runs out; the first poll after a confirmation brings the car
        if (m.state === 'wait' && m.confirm !== null && now >= m.confirm) Object.assign(m, { state: 'on', why: 'setup', code: null, confirm: null, first: now + 4000, f: {}, ok: null, used: 3 });
        else if (m.state === 'wait' && now >= m.code.exp) Object.assign(m, { state: 'ready', why: 'expired', code: null });
        if (m.state === 'on' && m.why === 'setup' && m.first !== null && now >= m.first) Object.assign(m, { why: null, first: null, ok: now, used: m.used + 1, f: bmwCar(now - MIN) });
        // at every change and every 5 minutes; a stopped container («stale») writes nothing more
        if (scene !== 'stale' && (was !== JSON.stringify([m.state, m.why, m.applied, m.ok]) || now - m.wrote >= 5 * MIN)) write();
    };
    write();
    return setInterval(step, 1000);
}

/** --read: what the car read out of its fault memory itself, twice, as Cat Clusters sends it. The codes are those of BMW_FAULTS and one more. */
async function playRead(port) {
    const HOUR = 3600000, send = (o) => {
        const b = JSON.stringify(Object.assign({ v: 1, scope: 'stored', cleared: null }, o));
        return req(port, { method: 'POST', path: '/api/v1/faults', body: b, headers: { authorization: 'Bearer ' + TOKEN, 'x-car-id': CAR, 'x-car-now': String(Date.now()), 'content-type': 'application/json', 'content-length': Buffer.byteLength(b) } });
    };
    const ok = [[18, null, 'ok'], [24, null, 'ok'], [41, null, 'ok'], [42, null, 'ok'], [64, null, 'ok'], [109, null, 'ok']], t = Date.now();
    await send({ at: t - 26 * HOUR, units: ok, list: [[64, '804081', 8], [109, '802A1E', 8], [18, '213601', 9], [64, '804070', 8], [24, 'CF3999', 8], [42, '0A1234', 9], [41, '480A12', 9]] });
    const r = await send({ at: t - 30000, units: ok.map((u) => (u[0] === 109 ? [109, null, 'silent'] : u)), list: [[18, '213601', 9], [42, '0A1234', 8], [41, '480A12', 9]], cleared: { at: t - 70000, units: [18, 24, 64] } });
    process.stdout.write('the car read its fault memory: ' + r.status + '\n');
}

/** --bmw --reader: the bridge's dictionary of fault codes (tg/faults.js), a minute later: one that «was found», one that was not. */
function playWords() {
    const out = path.join(DATA, 'tg', 'out');
    const word = { at: now, ru: 'Выдуманный пример: блок не дождался ответа датчика', text: 'Это придумано для проверки страницы, про настоящую машину здесь ничего нет.', care: 'show', src: ['https://example.com/bmw/0a1234'] };
    return setTimeout(() => {
        try {
            fs.mkdirSync(out, { recursive: true, mode: 0o700 });
            fs.writeFileSync(path.join(out, 'faults.json.new'), JSON.stringify({ v: 1, dict: { '42:0A1234': word, '24:CF3999': { at: now, ru: null } } }));
            fs.renameSync(path.join(out, 'faults.json.new'), path.join(out, 'faults.json'));
        } catch (e) { process.stderr.write('seed: --reader: ' + (e.code || e.message) + '\n'); }
    }, 60000);
}

/* ---------------- own dashboards ---------------- */

const TEMPLATES = path.join(__dirname, '..', 'src', 'dash', 'templates');
const template = (name) => JSON.parse(fs.readFileSync(path.join(TEMPLATES, 't_' + name + '.json'), 'utf8'));
/** The car's own two questions: its list with what it has (h) and refused (e), and a file. */
const ask = (port, tok, app, p) => req(port, { method: 'GET', path: p, headers: { authorization: 'Bearer ' + tok, 'user-agent': 'cat-clusters/' + app + ' node/v8.16.2' } });

/** «Сохранить» as the page does it. -> its answer */
async function saveDash(port, car, doc, id, base) {
    const s = await login(port), b = '----seed' + crypto.randomBytes(8).toString('hex');
    const field = (k, v) => '--' + b + '\r\nContent-Disposition: form-data; name="' + k + '"\r\n\r\n' + v + '\r\n';
    const body = Buffer.from(field('id', id || '') + field('base', String(base || 0)) + field('car', car) +
        '--' + b + '\r\nContent-Disposition: form-data; name="file"; filename="dash.json"\r\nContent-Type: application/json\r\n\r\n' + JSON.stringify(doc) + '\r\n--' + b + '--\r\n');
    const r = await req(port, { method: 'POST', path: '/dash/save', body, headers: Object.assign({ cookie: s.cookie, 'x-csrf-token': s.csrf, 'content-type': 'multipart/form-data; boundary=' + b, 'content-length': body.length }, s.same) });
    const j = JSON.parse(r.text);
    if (!j.ok) throw new Error('dash save: ' + r.status + ' ' + r.text.slice(0, 200));
    return j;
}
async function sendDash(port, id) {
    const s = await login(port), body = 'id=' + id;
    const r = await req(port, { method: 'POST', path: '/dash/send', body, headers: Object.assign({ cookie: s.cookie, 'x-csrf-token': s.csrf, 'content-type': 'application/x-www-form-urlencoded', 'content-length': body.length }, s.same) });
    if (!/m=(sent|same)$/.test(r.headers.location || '')) throw new Error('dash send: ' + r.status + ' ' + r.headers.location);
}
async function seedDash(port) {
    const l = JSON.parse((await req(port, { method: 'GET', path: '/ui/api/dash?car=' + CAR, headers: { cookie: (await login(port)).cookie } })).text);
    if (l.items && l.items.length) return;
    const named = (t, name, change) => { const d = Object.assign(template(t), { name, from: 'b_' + t }); if (change) change(d); return d; };
    const paint = (d, colors) => { Object.assign(d.palette, colors); };
    const older = await saveDash(port, OLDER, named('minimal', 'Для второй машины'));
    await sendDash(port, older.id);
    await ask(port, OLDER_TOKEN, '0.39.0', '/api/v1/dash/index?f=1&h=');
    const bad = await saveDash(port, CAR, named('cruise', 'Недорисованная', (d) => {
        d.elements.find((e) => e.id === 'speed').y = 4;                                            // under the hood
        d.elements.push({ id: 'song', type: 'text', x: 200, y: 560, w: 300, h: 60, text: 'Музыка: {title}', font: { face: 'calm', px: 38 } });       // a face without letters
    }));
    const draft = await saveDash(port, CAR, named('tour', 'Дальняя дорога'));
    const refused = await saveDash(port, CAR, named('rally', 'Трек', (d) => paint(d, { accent: '#FF5C93', track: '#3A1B28' })));
    const old = await saveDash(port, CAR, named('retro80s', 'Табло'));
    const inCar = await saveDash(port, CAR, named('minimal', 'Тихая', (d) => paint(d, { accent: '#2BE39B', fg: '#EFFBF5' })));
    const on = await saveDash(port, CAR, named('map', 'Ночная карта'));
    for (const d of [refused, old, inCar, on]) await sendDash(port, d.id);
    const h = [[refused, 'r'], [old, 'o'], [inCar, 'o'], [on, 's']].map(([d, s]) => d.id.slice(2) + s + '1').join('.');
    await ask(port, TOKEN, '0.40.0', '/api/v1/dash/index?f=1&h=' + h + '&e=' + refused.id + '.heavy');
    const next = template('retro80s');
    paint(next, { accent: '#3CD7FF' });
    await saveDash(port, CAR, Object.assign(next, { name: 'Табло', from: 'b_retro80s' }), old.id, old.n);
    await sendDash(port, old.id);
    const sent = await saveDash(port, CAR, named('route', 'На работу'));
    await sendDash(port, sent.id);
    process.stdout.write('own dashboards in every state: ' + [bad, draft, refused, old, inCar, on, sent, older].length + '\n');
}
/** --car: the car's half of server/DASH.md in small: what is new in the list is fetched and from then on said to be there. */
function playCar(port) {
    const have = {};
    let busy = false;
    const step = async () => {
        if (busy) return;
        busy = true;
        try {
            const state = () => Object.keys(have).map((k) => k + 'o' + have[k]).join('.');
            const l = JSON.parse((await ask(port, TOKEN, '0.40.0', '/api/v1/dash/index?f=1&h=' + state())).text);
            let news = 0;
            for (const x of l.items || []) {
                if (have[x.id.slice(2)] === x.rev) continue;
                const f = await ask(port, TOKEN, '0.40.0', '/api/v1/dash?id=' + x.id);
                if (f.status === 200 && crypto.createHash('sha256').update(f.text).digest('hex') === x.sha) { have[x.id.slice(2)] = x.rev; news++; }
            }
            if (news) await ask(port, TOKEN, '0.40.0', '/api/v1/dash/index?f=1&h=' + state());
        } catch (e) { process.stderr.write('seed: --car: ' + (e.code || e.message) + '\n'); }
        busy = false;
    };
    return setInterval(step, 5000);
}

async function main() {
    const bmwArg = args.find((a) => a === '--bmw' || a.indexOf('--bmw=') === 0);
    const bmwPlan = bmwArg ? bmwScene(bmwArg.slice(6) || 'on') : null;         // a wrong scene stops the start here
    if (args.includes('--fresh')) fs.rmSync(DATA, { recursive: true, force: true });
    const seeded = fs.existsSync(path.join(DATA, '.seeded'));
    fs.mkdirSync(DATA, { recursive: true });
    seedCams();
    if (!seeded) seedHealth();
    seedPapers();
    const env = {
        RECV_DATA: DATA, RECV_UI_USER: USER, RECV_UI_PASS: PASS, PORT: String(PORT), RECV_HOST: '127.0.0.1', RECV_DOMAIN: '127.0.0.1:' + PORT,
        RECV_TOKENS: CAR + ':' + TOKEN + ',' + OLDER + ':' + OLDER_TOKEN, RECV_TZ: process.env.RECV_TZ || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
    };
    // the page this checkout built (npm run build): the receiver serves it on the old pages' paths
    env.RECV_WEB_DIR = process.env.RECV_WEB_DIR || path.join(__dirname, '..', 'dist');
    // the map's tiles (lib/tiles.js): RECV_TILES=off, another provider, a contact for its User-Agent, the cache's size
    for (const k of ['RECV_TILES', 'RECV_TILES_URL', 'RECV_TILES_CONTACT', 'RECV_TILES_MAX_MB']) if (process.env[k]) env[k] = process.env[k];
    // cookies without Secure (cc_sid, cc_pre): a browser on plain http would drop __Host- ones (tests and this seed only)
    // the reports at once, not two minutes after the start
    const srv = await R.start({ env, over: { cookieInsecure: true, reportFirstMs: 2000, reportSweepMs: 5000, reportPriceMs: 1000, reportBatch: 6 }, sink: (line) => { if (/"lvl":"(warn|error)"/.test(line)) process.stderr.write(line + '\n'); } });
    let reader = null;
    if (args.includes('--reader')) {
        // (no chat is bound, the month's limit is untouched)
        reader = playReader();
        process.stdout.write('playing the bridge: papers from the phone app and words about them are «read» 6 s later\n');
    }
    const bmw = bmwPlan ? playBmw(bmwPlan) : null;
    const words = bmwPlan && args.includes('--reader') ? playWords() : null;
    if (bmw) process.stdout.write('playing the BMW container (' + bmwPlan.scene + '): «По данным BMW» on /car, its buttons work\n');
    if (!seeded) {
        let n = 0;
        for (let i = 0; i < DRIVES.length; i++) {
            const d = DRIVES[i];
            const trip = tripId(d, i);
            for (const s of segments(d, trip)) {
                const r = await upload(srv.port, s);
                if (r.status >= 300) throw new Error('upload ' + trip + '/' + s.meta.seq + ': ' + r.status + ' ' + r.text.slice(0, 200));
                n++;
            }
        }
        const csv = raceboxCsv();
        if (csv) {
            const r = await uploadRacebox(srv.port, csv);
            process.stdout.write('racebox session: ' + r.status + ' ' + String(r.text).slice(0, 80).replace(/\s+/g, ' ') + '\n');
        }
        fs.writeFileSync(path.join(DATA, '.seeded'), new Date().toISOString() + '\n');
        process.stdout.write('seeded ' + DRIVES.length + ' trips, ' + n + ' segments into ' + DATA + '\n');
    }
    await seedDash(srv.port);
    const car = args.includes('--car') ? playCar(srv.port) : null;
    if (args.includes('--read')) await playRead(srv.port);
    if (car) process.stdout.write('playing the car: it fetches the dashboards that are sent to it\n');
    // a pairing request waiting on /cars: the window open and one car asking
    await form(srv.port, '/cars/open');
    const pair = JSON.stringify({ car: 'car-guest', key_sha256: crypto.createHash('sha256').update(os.hostname() + Date.now()).digest('hex'), app: '0.34.0' });
    await req(srv.port, { method: 'POST', path: '/api/v1/pair', body: pair, headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(pair) } });
    process.stdout.write('serving http://127.0.0.1:' + srv.port + '/  login ' + USER + ' / ' + PASS + '\n');
    const stop = () => { clearInterval(reader); clearTimeout(words); clearInterval(bmw); clearInterval(car); return srv.close().then(() => process.exit(0)); };
    process.on('SIGTERM', stop);
    process.on('SIGINT', stop);
}

main().catch((e) => { process.stderr.write('seed: ' + (e && e.stack || e) + '\n'); process.exit(1); });
