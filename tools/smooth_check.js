'use strict';
/**
 * smooth_check.js - how soon and how evenly the pointers follow the car (shared/glide.js), on a synthetic drive:
 *
 *   node tools/smooth_check.js [--verbose]
 *   node tools/smooth_check.js --table [--tree <another checkout>] [--name <label>] [--only bigmap,sport]     the numbers only, as table
 *                              rows; --old: a service that plays no animations; --flush 33: one that takes messages 30 times a second only
 *   node tools/smooth_check.js --cost [--tree <another checkout>]                       the engine's own time only
 *
 * One line per check ("ok", "FAIL", "info"), exit 1 on any failure. Node 8 or later; no car data in here: the drive is made up.
 *
 * What is simulated:
 *   - the drive (makeDrive): idling with an uneven engine, a full launch with three gear changes, a lift, a cruise, a
 *     kickdown, hard braking with a blip at each downshift, a stop, two blips standing, a calm start and stop;
 *   - the car's notifications: a field is sent on change only; the speed at about 46 a second in bursts (90 % of the gaps
 *     38 ms or less, 300 ms at most) as measured on the car; how often the revs come was never measured there, so
 *     everything is run at two paces: the speed's, and ten a second;
 *   - the real engine (shared/hud.js, kit/runtime/car.js) on a virtual clock;
 *   - cluster-render as PROTOCOL.md describes it: a message is taken 1-4 ms later and flushed at once; an "animate" of a
 *     uniform plays from its own first key at the flush, linear between keys, and holds the last; one sent with the same
 *     number replaces it; "stop" gives the uniform its own value back. The display draws 60 times a second. The way from a
 *     flush to the glass is the same for every variant and is not counted.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const Module = require('module');

const argAfter = (k) => { const i = process.argv.indexOf(k); return i >= 0 ? process.argv[i + 1] : null; };
const ROOT = path.resolve(argAfter('--tree') || path.join(__dirname, '..'));
const SHARED = path.join(ROOT, 'shared');
const APP = path.join(ROOT, 'apps', 'cat_clusters');
const KIT = path.join(ROOT, 'kit', 'runtime');
const VERBOSE = process.argv.indexOf('--verbose') >= 0;
const TABLE = process.argv.indexOf('--table') >= 0, COST = process.argv.indexOf('--cost') >= 0;

/* ---------------- a virtual clock; the time the engine's own code takes is added up ---------------- */

const REAL_NOW = Date.now(), realHr = process.hrtime, realImmediate = setImmediate;
let now = REAL_NOW, spent = 0, inside = 0;
const problems = [];
function timed(fn) {
    if (inside) return fn();
    inside++;
    const t = realHr();
    try { return fn(); } catch (e) { problems.push('' + (e && e.stack || e)); return undefined; } finally { const d = realHr(t); spent += d[0] * 1e3 + d[1] / 1e6; inside--; }
}
const clock = (() => {
    let seq = 0;
    const q = new Map();
    class Handle {
        constructor(id) { this.id = id; }
        ref() { return this; }
        unref() { return this; }
        hasRef() { return false; }
        [Symbol.toPrimitive]() { return this.id; }
    }
    const add = (fn, ms, args, every) => {
        const id = ++seq, d = Math.max(1, Number(ms) || 0);
        q.set(id, { at: now + d, ms: d, fn, args, every });
        return new Handle(id);
    };
    const clear = (h) => { if (h !== null && h !== undefined) q.delete(typeof h === 'object' ? h.id : Number(h)); };
    global.setTimeout = (fn, ms, ...a) => add(fn, ms, a, false);
    global.setInterval = (fn, ms, ...a) => add(fn, ms, a, true);
    global.clearTimeout = clear;
    global.clearInterval = clear;
    global.setImmediate = (fn, ...a) => realImmediate(() => timed(() => fn.apply(null, a)));
    Date.now = () => Math.floor(now);
    process.hrtime = (prev) => {
        const ms = now - REAL_NOW + 1e6, s = Math.floor(ms / 1000), ns = Math.round((ms - s * 1000) * 1e6);
        if (!prev) return [s, ns];
        let ds = s - prev[0], dns = ns - prev[1];
        if (dns < 0) { ds--; dns += 1e9; }
        return [ds, dns];
    };
    return {
        async tick(ms) {
            const end = now + (ms || 0);
            for (let guard = 0; guard < 200000; guard++) {
                let best = null, bestId = 0;
                q.forEach((t, id) => { if (t.at <= end && (!best || t.at < best.at || (t.at === best.at && id < bestId))) { best = t; bestId = id; } });
                if (!best) break;
                now = Math.max(now, best.at);
                if (best.every) best.at = now + best.ms; else q.delete(bestId);
                timed(() => best.fn.apply(null, best.args));
                await flush();
            }
            now = end;
        },
    };
})();
function flush() { return new Promise((res) => realImmediate(() => realImmediate(res))); }

/* ---------------- the car's module layout, a temporary data folder (as speed_check.js) ---------------- */

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'smooth_check-'));
['claims', 'screen', 'share', 'data'].forEach((d) => fs.mkdirSync(path.join(TMP, d)));
Object.assign(process.env, {
    HUD_CLUSTER_SOCKET: path.join(TMP, 'render.sock'), MGU_RENDERD_SOCKET: path.join(TMP, 'no-renderd.sock'),
    WAZE_STATUS: path.join(TMP, 'waze.json'), WAZE_CTL: path.join(TMP, 'waze.sock'),
    MIRROR_STATUS: path.join(TMP, 'mirror.json'), MIRROR_CTL: path.join(TMP, 'mirror.sock'),
    MGU_HUD_CLAIMS: path.join(TMP, 'claims'), SCREEN_DIR: path.join(TMP, 'screen'), REDLINE_SHARE_DIR: path.join(TMP, 'share'),
});
process.on('exit', () => { try { rmTree(TMP); } catch (e) { /* gone */ } });
function rmTree(p) {
    let st;
    try { st = fs.lstatSync(p); } catch (e) { return; }
    if (st.isDirectory()) { fs.readdirSync(p).forEach((f) => rmTree(path.join(p, f))); fs.rmdirSync(p); } else fs.unlinkSync(p);
}
const realResolve = Module._resolveFilename;
Module._resolveFilename = function (req, parent, isMain, opts) {
    const m = /^\.\/kit\/(.+)$/.exec(req);
    if (m && parent && parent.filename && path.dirname(parent.filename) === SHARED) return realResolve.call(this, path.join(KIT, m[1]), parent, isMain, opts);
    return realResolve.call(this, req, parent, isMain, opts);
};
const pack = require(path.join(KIT, 'pack.js'));
const packOpen = pack.open;
pack.open = (dir) => packOpen(path.dirname(dir) === SHARED ? path.join(APP, path.basename(dir)) : dir);
const HudApp = require(path.join(SHARED, 'hud.js'));

/* ---------------- output ---------------- */

let failed = 0, passed = 0;
function ok(cond, what, why) {
    if (cond) { passed++; console.log('ok   ' + what + (VERBOSE && why ? ': ' + why : '')); } else { failed++; console.log('FAIL ' + what + (why ? ': ' + why : '')); }
    return !!cond;
}
function info(what, why) { console.log('info ' + what + (why ? ': ' + why : '')); }
const J = (v) => JSON.stringify(v);
const pct = (a, p) => (a.length ? a.slice().sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))] : NaN);
/** A small seeded generator: the same drive and the same gaps on every run. */
function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const gauss = (r) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(6.283185307 * r());

/* ---------------- the drive ---------------- */

const KMH_PER_K = [0, 8.5, 13.6, 20.6, 27.0, 33.5, 40.5];      // km/h per 1000 rpm in each gear, an ordinary automatic's
/** { ms, speed[ms], rpm[ms] }: the true values each millisecond, without the engine's unevenness (noise() adds it). */
function makeDrive() {
    const speed = [], rpm = [];
    let v = 0, n = 780, g = 1;
    const put = () => { speed.push(v); rpm.push(n); };
    const hold = (ms, f) => { for (let i = 0; i < ms; i++) { f(i, i / ms); put(); } };
    const shift = (to, ms) => { const a = n; hold(ms, (i, f) => { v += 0.0005; n = a + (v * 1000 / KMH_PER_K[to] - a) * f; }); g = to; };
    const pull = (top, acc) => { while (n < top) { v += acc * 3.6 / 1000; n = v * 1000 / KMH_PER_K[g]; put(); } };
    hold(3000, () => { n = 780; });
    // the launch: the clutch slips at first, then full throttle to 4th
    hold(700, (i, f) => { v = 21 * f * f; n = 780 + 2700 * Math.min(1, f * 1.4); });
    { const a = n, b = v; hold(250, (i, f) => { v = b + 1.6 * f; n = a + (v * 1000 / KMH_PER_K[1] - a) * f; }); }
    pull(6500, 6.2); shift(2, 140); pull(6500, 4.8); shift(3, 140); pull(6300, 3.6); shift(4, 160); pull(4700, 2.6);
    hold(400, () => { v -= 0.0008; n = v * 1000 / KMH_PER_K[4]; });               // the lift
    { const a = v; hold(6000, (i) => { v = a + 0.4 * Math.sin(i / 1400); n = v * 1000 / KMH_PER_K[4]; }); }      // a cruise
    shift(2 + 1, 220); pull(6400, 3.4); shift(4, 150); pull(5200, 2.4);           // a kickdown
    // braking hard from there, a blip at each downshift
    [4, 3, 2].forEach((from) => {
        g = from;
        while (n > 2300) { v = Math.max(0, v - 9.2 * 3.6 / 1000); n = v * 1000 / KMH_PER_K[g]; put(); }
        const a = n, to = from - 1;
        hold(180, (i, f) => { v = Math.max(0, v - 9.2 * 3.6 / 1000); n = a + (v * 1000 / KMH_PER_K[to] - a) * Math.min(1, f * 1.3); });
        g = to;
    });
    while (v > 0) { v = Math.max(0, v - 8.5 * 3.6 / 1000); n = Math.max(780, v * 1000 / KMH_PER_K[1]); put(); }
    { const a = n; hold(300, (i, f) => { n = a + (780 - a) * f; }); }
    hold(3000, () => { n = 780; });
    // two blips standing: up in 0.3 s, down in 0.8 s
    [4800, 6200].forEach((top) => { hold(300, (i, f) => { n = 780 + (top - 780) * f; }); hold(800, (i, f) => { n = top - (top - 780) * Math.pow(f, 0.8); }); hold(700, () => { n = 780; }); });
    // calm: up to 48, along, down again
    hold(7000, (i, f) => { v = 48 * f * f * (3 - 2 * f); const k = v < 14 ? 1 : v < 26 ? 2 : 3; const want = Math.max(780, v * 1000 / KMH_PER_K[k]); n += (want - n) * 0.02; });
    hold(4000, () => { n += (48 * 1000 / KMH_PER_K[3] - n) * 0.02; });
    hold(6000, (i, f) => { v = 48 * (1 - f * f * (3 - 2 * f)); const k = v < 12 ? 1 : v < 22 ? 2 : 3; n += (Math.max(780, v * 1000 / KMH_PER_K[k]) - n) * 0.02; });
    v = 0;
    hold(2500, () => { n += (780 - n) * 0.02; });
    return { ms: speed.length, speed, rpm };
}
/** The gaps between two samples: 'fast' about 46 a second in bursts (p90 38 ms, 300 at most), 'slow' ten a second. */
function gapsOf(pace, r) {
    if (pace === 'slow') return () => 100 + (r() - 0.5) * 8;
    return () => { const u = r(); return u < 0.18 ? 2 + 6 * r() : u < 0.60 ? 18 + 4 * r() : u < 0.88 ? 22 + 14 * r() : u < 0.995 ? 36 + 12 * r() : u < 0.9993 ? 60 + 60 * r() : 150 + 150 * r(); };
}
/** [[t ms, 'speed' | 'rpm', value], ...] in time order: what the car sends, on change only. */
function samplesOf(d, pace, seed) {
    const out = [], r = rng(seed);
    [['speed', 0.015625, (v) => (v > 0 ? 0.03 : 0), 'fast'], ['rpm', 0.25, (v) => (v < 1000 ? 6 : 4), pace]].forEach((q) => {
        const gap = gapsOf(q[3], r);
        let last = null;
        for (let t = 5 + 20 * r(); t < d.ms; t += gap()) {
            const true0 = d[q[0]][Math.floor(t)], raw = Math.max(0, Math.round((true0 + gauss(r) * q[2](true0)) / q[1]));
            if (raw !== last) out.push([t, q[0], raw * q[1]]);
            last = raw;
        }
    });
    return out.sort((a, b) => a[0] - b[0]);
}

/* ---------------- the stand-in kit (as speed_check.js) ---------------- */

function fromMain(name) {
    const src = fs.readFileSync(path.join(APP, 'main.js'), 'utf8');
    let j = src.indexOf('=', src.indexOf('const ' + name + ' =')) + 1;
    while (/\s/.test(src[j])) j++;
    const open = src[j], close = open === '{' ? '}' : ']';
    let depth = 0, k = j, str = null;
    for (; k < src.length; k++) {
        const ch = src[k];
        if (str) { if (ch === '\\') k++; else if (ch === str) str = null; continue; }
        if (ch === '"' || ch === "'" || ch === '`') { str = ch; continue; }
        if (ch === '/' && src[k + 1] === '/') { k = src.indexOf('\n', k); continue; }
        if (ch === '/' && src[k + 1] === '*') { k = src.indexOf('*/', k) + 1; continue; }
        if (ch === open) depth++;
        else if (ch === close && --depth === 0) break;
    }
    return vm.runInNewContext('(' + src.slice(j, k + 1) + ')');
}
const APP_JSON = JSON.parse(fs.readFileSync(path.join(APP, 'app.json'), 'utf8'));
const ENGINES = fromMain('ENGINES'), SHARED_KEYS = fromMain('SHARED');
class Store {
    constructor(schema, values) {
        this.byKey = new Map(); this.values = {}; this.listeners = [];
        schema.forEach((s) => { if (!this.byKey.has(s.key)) this.byKey.set(s.key, s); this.values[s.key] = s.default; });
        Object.assign(this.values, values || {});
    }
    get(k) { return this.values[k]; }
    set(k, v) { this.values[k] = v; this.listeners.forEach((fn) => fn(k, v)); }
    onChange(fn) { this.listeners.push(fn); }
    item(k) { return this.byKey.get(k); }
    display(k) { return String(this.values[k]); }
}
function fakeSignals() {
    const h = {}, none = () => Promise.reject(new Error('none in this check'));
    return {
        watch(iface, inst, handlers) {
            Object.keys(handlers || {}).forEach((f) => { (h[iface + '.' + f] = h[iface + '.' + f] || []).push(handlers[f]); });
            return Promise.resolve({ iface, available: true, proxy: null, error: null, shutdown: () => Promise.resolve() });
        },
        feed(iface, field, v) { (h[iface + '.' + field] || []).forEach((fn) => fn(v)); },
        proxy: none, call: none, set: none, on: () => Promise.resolve(), onAvailable: () => Promise.resolve(),
        loadConfig() { throw new Error('none'); }, hasNative: () => false,
    };
}

/* ---------------- cluster-render and its display, as far as a uniform goes ---------------- */

const { ClusterRender } = require(path.join(SHARED, 'cluster_render_client.js'));
const net = { r: rng(7), log: [], hello: {}, flushMs: 0, up: true };
const HELLO = { ev: 'hello', proto: 1, backend: 'id7', targets: 'map:1088x480,panel:1920x720,hud:480x240', repeat: 1, host_edge: 1, preload: 1, others_fps: 1,
    render_state: 1, samplers: 1, host_layers: 1, canvas: 1, curves: 1, nodes: 1, draw: 1, instances: 1, cube: 1, values: 1, text: 1, over_order: 1, cutout: 1 };
// --cost: every message goes down a real pipe, as on the car to the service's socket: writing one costs more than making it
const sink = COST ? require('child_process').spawn('sh', ['-c', 'cat > /dev/null'], { stdio: ['pipe', 'ignore', 'ignore'] }).stdin : null;
const fakeSock = { write() { return true; }, destroy() {}, end() {}, on() {}, once() {}, removeAllListeners() {}, setNoDelay() {} };
ClusterRender.prototype._open = function () {
    if (this.closed || this.sock || !net.up) return;
    this.sock = fakeSock; this.connected = true;
    this._replay(false);
    realImmediate(() => timed(() => this._event(Object.assign({}, HELLO, net.hello))));
};
/** One client's messages reach the service in order, 1-4 ms later; it flushes at once (or at its next 1000 / 30 ms, flushMs). */
ClusterRender.prototype._write = function (m) {
    if (!this.sock || !this.connected) return;
    if (sink) { sink.write(m); return; }
    if (m[4] !== 0x4a) return;
    const at0 = Math.max(this.lastAt || 0, now + 1 + 3 * net.r()), at = net.flushMs ? Math.ceil(at0 / net.flushMs) * net.flushMs : at0;
    this.lastAt = at0;
    net.log.push({ sent: now, at, c: this, bytes: m.length, raw: m });
};
const opOf = (q) => q.op || (q.op = JSON.parse(q.raw.toString('utf8', 5)));

/** A widget's connection and its layers' refs: a dial may be several small layers (shared/fx_parts.js). */
const connOf = (x) => x.c.base || x.c, refsOf = (x) => x.parts || [x.ref];
/** What stands on the glass: the log's messages applied up to t, those to the layers of widget x, under the widget's own names. */
class Glass {
    constructor(x) {
        this.c = connOf(x); this.names = {};
        const seen = {};
        refsOf(x).forEach((r) => { this.names[r] = null; });
        // a uniform that goes to more than one part is watched on the first of them
        (x.c.list || []).forEach((l) => { this.names[l.ref] = {}; Object.keys(l.takes).forEach((k) => { if (!seen[k]) { seen[k] = true; this.names[l.ref][l.takes[k]] = k; } }); });
        this.i = 0; this.own = {}; this.anims = new Map(); this.sent = 0; this.bytes = 0; this.keys = 0; this.refused = []; this.starts = [];
    }
    /** Everything taken by t. */
    run(t) {
        // in the order it arrives; one client's messages keep their order, so a plain walk is enough for one layer
        for (; this.i < net.log.length && net.log[this.i].at <= t; this.i++) {
            const q = net.log[this.i], m = opOf(q);
            if (q.c !== this.c || !(m.ref in this.names)) continue;
            const names = this.names[m.ref], name = names ? names[m.name] : m.name;
            if (m.op === 'uniform') { if (name) this.own[name] = String(m.v).split(' ').map(Number); this.count(q, 0); }
            else if (m.op === 'animate') {
                const k = m.keys.split(' ').map((s) => { const i = s.indexOf(':'); return [Number(s.slice(0, i)), s.slice(i + 1).split(',').map(Number)]; });
                const bad = !(m.anim > 0) || m.property !== 'uniform' || !m.name || k.length > 256 || [1, 3, 4].indexOf(k[0][1].length) < 0 ||
                    k.some((e, i) => !isFinite(e[0]) || e[0] < 0 || (i && e[0] <= k[i - 1][0]) || e[1].length !== k[0][1].length || e[1].some((v) => !isFinite(v)));
                if (bad) { this.refused.push(m.keys); continue; }
                if (!name) { this.count(q, k.length * (4 + 4 * k[0][1].length)); continue; }
                const now0 = this.value(name, q.at);
                this.anims.set(m.ref + ' ' + m.anim, { name, k, at: q.at });
                if (now0) this.starts.push({ t: q.at, was: now0, is: k[0][1] });
                this.count(q, k.length * (4 + 4 * k[0][1].length));
            } else if (m.op === 'stop') { this.anims.delete(m.ref + ' ' + m.anim); this.count(q, 0); }
        }
    }
    count(q, keys) { this.sent++; this.bytes += q.bytes; this.keys += keys; }
    value(name, t) {
        let v = this.own[name] || null;
        this.anims.forEach((a) => {
            if (a.name !== name) return;
            const x = Math.max(0, t - a.at), k = a.k;
            let i = 0;
            while (i + 1 < k.length && k[i + 1][0] <= x) i++;
            if (i + 1 >= k.length) { v = k[k.length - 1][1]; return; }
            const f = (x - k[i][0]) / (k[i + 1][0] - k[i][0]);
            v = k[i][1].map((q, j) => q + (k[i + 1][1][j] - q) * f);
        });
        return v;
    }
}

/* ---------------- the engine ---------------- */

const CDS = 'de.bmw.infotainment.vehicle.CDS', V2 = 'de.bmw.infotainment.vehicle.Vehicle2';
/** An engine as main.js makes it, on `theme`; hello: what the service's hello says besides HELLO. */
async function engine(theme, opts) {
    const o = opts || {};
    net.hello = o.hello || {}; net.log.length = 0; net.flushMs = o.flushMs || 0; net.r = rng(7); net.up = true;
    const SettingsView = require(path.join(SHARED, 'settings_view.js')), hud = !!o.hud, e = hud ? ENGINES.hud : ENGINES.cluster;
    const values = Object.assign(hud ? { h_hudLayout: theme, h_on: true, demo: 'off' } : { c_hudLayout: theme, c_on: true, demo: 'off' }, o.values || {});
    const store = new Store(APP_JSON.settings, values), all = APP_JSON.config || {}, config = {};
    Object.keys(all).forEach((k) => { if (!ENGINES[k]) config[k] = all[k]; });
    Object.assign(config, hud ? all.hud : all.cluster);
    const signals = fakeSignals(), logs = [], log = {};
    ['info', 'warn', 'error', 'debug'].forEach((l) => { log[l] = (...a) => { logs.push(l + ' ' + a.join(' ')); if (l === 'error') problems.push(a.join(' ')); }; });
    const app = new HudApp({ log, settings: new SettingsView(store, { prefix: e.prefix, own: e.own, shared: SHARED_KEYS }), signals, spec: Object.assign({}, APP_JSON, { id: e.hello, config }),
        dataDir: fs.mkdtempSync(path.join(TMP, 'data', 'c')) });
    app.start();
    await clock.tick(500);
    return { app, store, signals, logs, stop: () => { app.stop(); } };
}
function feed(E, what, v) {
    timed(() => (what === 'speed' ? E.signals.feed(V2, 'statusCarSpeed2', { speedVehicleCentreOfGravity: v === null ? 65535 : Math.round(v / 0.015625) })
        : E.signals.feed(CDS, 'statusEngineSpeed2', { actualValueRPMEngineCrankshaft: v === null ? 65535 : Math.round(v / 0.25) })));
}
const widget = (E, type) => Array.from(E.app.widgets.values()).find((x) => x.w.type === type);

/** The themes with a pointer or a bar that runs: which uniform holds the revs and the speed, as parts of their scale. */
const THEMES = {
    bigmap: { type: 'rim', rpm: ['u_val', 1], speed: ['u_val', 0] },
    sport: { type: 'sdash', rpm: ['u_rpm', 0], speed: ['u_speed', 0] },
    mview: { type: 'mview', rpm: ['u_rpm', 0], speed: ['u_speed', 0] },
    m: { type: 'mtach', rpm: ['u_value', 0] },
    ribbon: { type: 'ribbon', rpm: ['u_value', 0] },
    'hud redline': { type: 'revbar', rpm: ['u_value', 0], hud: 'redline', max: 7000 },
};
const start = (name, o) => engine(THEMES[name].hud || name, Object.assign({ hud: !!THEMES[name].hud }, o));

/** What the pointer shows for a steady value: measured on the engine itself, so every theme's own scale is right. */
async function scaleOf(name, what) {
    const T = THEMES[name], E = await start(name), x = widget(E, T.type), top = what === 'rpm' ? 6500 : 250, pts = [];
    const G = new Glass(x);
    for (let i = 0; i <= 26; i++) {
        const v = top * i / 26;
        feed(E, 'speed', what === 'speed' ? v : 0); feed(E, 'rpm', what === 'rpm' ? v : 900);
        await flush(); await clock.tick(1500); G.run(now + 10);
        pts.push([v, G.value(T[what][0], now + 10)[T[what][1]] / (T.max || 1)]);
    }
    E.stop();
    return (v) => { const i = Math.min(25, Math.max(0, Math.floor(v / top * 26))), a = pts[i], b = pts[i + 1]; return a[1] + (b[1] - a[1]) * (v - a[0]) / (b[0] - a[0]); };
}

/** The drive on one theme: what stood on the glass at each frame, against the true values. */
async function driveOn(name, pace, opts) {
    const T = THEMES[name], o = opts || {}, d = makeDrive(), S = samplesOf(d, pace, 11), E = await start(name, o), x = widget(E, T.type), G = new Glass(x);
    const kinds = ['speed', 'rpm'].filter((k) => T[k]), shown = { speed: [], rpm: [] }, frames = [];
    G.run(now); G.sent = G.bytes = G.keys = 0; spent = 0; net.log.length = 0; G.i = 0;
    const t0 = now;
    let next = o.deaf ? t0 + d.ms + 1 : t0 + 1000 / 60, si = 0;      // deaf: nobody watches the glass, only the engine's work counts
    while (now - t0 < d.ms) {
        const sample = si < S.length ? t0 + S[si][0] : Infinity;
        await clock.tick(Math.min(sample, next) - now);
        if (sample <= next) { feed(E, S[si][1], S[si][2]); si++; await flush(); continue; }
        if (o.deaf) break;
        G.run(now); frames.push(now - t0);
        kinds.forEach((k) => { const v = G.value(T[k][0], now); shown[k].push(v ? v[T[k][1]] / (T.max || 1) : NaN); });
        next += 1000 / 60;
    }
    const ms = spent, all = net.log.length;
    E.stop();
    return { d, S, frames, shown, kinds, G, ms, all, secs: d.ms / 1000, E };
}
/** The numbers for one pointer of a drive; line: the true scale function. */
function judge(D, k, line) {
    const truth = Float64Array.from(D.d[k], line), v = D.shown[k], at = (t) => truth[Math.max(0, Math.min(truth.length - 1, Math.round(t)))];
    // the lag: the shift of the true curve that lies best under what was shown
    let lag = 0, best = Infinity;
    for (let L = 0; L <= 500; L += 2) { let e = 0; for (let i = 0; i < v.length; i++) { const q = v[i] - at(D.frames[i] - L); e += q * q; } if (e < best) { best = e; lag = L; } }
    // moving: the true value goes by more than 5 % of the scale a second
    let still = 0, moving = 0, jump = 0, rough = 0, over = 0;
    const steps = [];
    for (let i = 60; i < v.length; i++) {      // the first second: nothing known yet
        const t = D.frames[i] - lag, slope = Math.abs(at(t + 25) - at(t - 25)) / 0.05, step = v[i] - v[i - 1];
        // past everything the car had in the last 0.6 s: an overshoot
        let lo = Infinity, hi = -Infinity;
        for (let q = D.frames[i] - 600; q <= D.frames[i]; q += 5) { const y = at(q); if (y < lo) lo = y; if (y > hi) hi = y; }
        over = Math.max(over, v[i] - hi, lo - v[i]);
        if (slope < 0.05) continue;
        moving++;
        if (Math.abs(step) < slope / 60 * 0.1) still++;
        jump = Math.max(jump, Math.abs(step));
        const off = step - (at(t) - at(t - 1000 / 60)); rough += off * off; steps.push(Math.abs(off));
    }
    return { lag, off: Math.sqrt(best / v.length) * 100, still: 100 * still / Math.max(1, moving), jump: jump * 100, rough: Math.sqrt(rough / Math.max(1, moving)) * 100, over: over * 100 };
}
/** Single steps: ms from the sample to the first frame with 90 % of it, one new value and then nothing (a field is sent on
 *  change). o.busy: in the middle of other values ten a second, all of them near by. */
async function stepsOn(name, k, from, to, opts) {
    const T = THEMES[name], o = opts || {}, E = await start(name, o), x = widget(E, T.type), G = new Glass(x), r = rng(5), out = [], read = () => { G.run(now); return G.value(T[k][0], now)[T[k][1]] / (T.max || 1); };
    let over = 0;
    feed(E, 'speed', k === 'speed' ? from : 0); feed(E, 'rpm', k === 'rpm' ? from : 900);
    for (let i = 0; i < 24; i++) {
        const target = i % 2 ? from : to, back = i % 2 ? to : from;
        await clock.tick(900 + 60 * r());
        if (o.busy) for (let j = 0; j < 8; j++) { feed(E, k, back * (1 + 0.004 * (j % 2))); await flush(); await clock.tick(96 + 8 * r()); }
        const a = read(), t0 = now;
        feed(E, k, target); await flush();
        const seen = [];
        for (let f = t0 + (1000 / 60) * r(); f < t0 + 800; f += 1000 / 60) { await clock.tick(f - now); seen.push([now - t0, read()]); }
        const b = seen[seen.length - 1][1];
        out.push(seen.find((q) => Math.abs(q[1] - a) >= 0.9 * Math.abs(b - a))[0]);
        over = Math.max.apply(null, [over].concat(seen.map((q) => (b > a ? Math.max(q[1] - b, a - q[1]) : Math.max(b - q[1], q[1] - a)))));
    }
    E.stop();
    return { p50: pct(out, 0.5), max: Math.max.apply(null, out), over: over * 100, refused: G.refused };
}

async function table(label, opts) {
    const row = (a) => '| ' + a.join(' | ') + ' |', f1 = (v) => v.toFixed(1), f2 = (v) => v.toFixed(2);
    const out = [];
    for (const name of (argAfter('--only') || Object.keys(THEMES).join(',')).split(',')) {
        const lines = {};
        for (const k of ['rpm', 'speed']) if (THEMES[name][k]) lines[k] = await scaleOf(name, k);
        for (const pace of name === 'bigmap' ? ['fast', 'slow'] : ['fast']) {
            const D = await driveOn(name, pace, opts);
            for (const k of D.kinds) {
                if (pace === 'slow' && k === 'speed') continue;
                const q = judge(D, k, lines[k]), st = pace === 'fast' ? await stepsOn(name, k, k === 'rpm' ? 2000 : 40, k === 'rpm' ? 5000 : 70, opts) : null;
                out.push(row([label, name, k + (k === 'rpm' ? (pace === 'fast' ? ' 46/s' : ' 10/s') : ' 46/s'), q.lag, st ? Math.round(st.p50) + ' / ' + Math.round(st.max) : '', f1(q.still), f2(q.jump), f2(q.rough), f2(Math.max(q.over, st ? st.over : 0)),
                    f1(D.G.sent / D.secs), Math.round(D.G.bytes / D.secs), Math.round(D.G.keys / D.secs), f2(D.ms / D.secs)]));
            }
        }
    }
    return out;
}
const HEAD = ['| code | theme | pointer | lag, ms | 90 % of a step, ms p50 / max | frames it stands while the value moves, % | largest frame step, % of the scale | unevenness, % a frame | past the value, % | messages/s | bytes/s | key bytes/s | engine ms/s |',
    '|---|---|---|---|---|---|---|---|---|---|---|---|---|'];

/* ---------------- the checks ---------------- */

const LIMIT = { step: 120, over: 1, lag: 110, still: 12, seam: 0.6 };
const near = (a, b, d) => Math.abs(a - b) <= d;
/** Watches one layer frame by frame for `ms`: [[ms since the start, the uniform's numbers], ...]. */
async function watch(G, name, ms) {
    const t0 = now, out = [];
    for (let f = t0 + 1000 / 60; f <= t0 + ms; f += 1000 / 60) { await clock.tick(f - now); G.run(now); out.push([now - t0, G.value(name, now)]); }
    return out;
}
const glassOf = (E, type) => { const x = widget(E, type); return new Glass(x); };
const sentTo = (x) => net.log.filter((q) => q.c === connOf(x) && refsOf(x).indexOf(opOf(q).ref) >= 0).map(opOf);

async function follow() {
    for (const name of Object.keys(THEMES)) {
        const T = THEMES[name], D = await driveOn(name, 'fast');
        for (const k of D.kinds) {
            const line = await scaleOf(name, k), q = judge(D, k, line), to = k === 'rpm' ? [2000, 5000] : [40, 70];
            const st = await stepsOn(name, k, to[0], to[1]), busy = await stepsOn(name, k, to[0], to[1], { busy: true });
            ok(st.max <= LIMIT.step && busy.max <= LIMIT.step, name + ', ' + k + ': 90 % of a step within ' + LIMIT.step + ' ms of its sample',
                'after a rest ' + Math.round(st.p50) + ' (at most ' + Math.round(st.max) + '), among ten values a second ' + Math.round(busy.p50) + ' (' + Math.round(busy.max) + ') ms');
            ok(Math.max(q.over, st.over, busy.over) <= LIMIT.over, name + ', ' + k + ': never more than ' + LIMIT.over + ' % of the scale past the value', Math.max(q.over, st.over, busy.over).toFixed(2) + ' %');
            ok(q.lag <= LIMIT.lag && q.still <= LIMIT.still, name + ', ' + k + ': the drive is followed evenly', q.lag + ' ms behind, stands still in ' + q.still.toFixed(1) + ' % of the frames it should move in, unevenness ' + q.rough.toFixed(2) + ' % a frame');
        }
        // a replacement plays from its own first key: it must be where the pointer stands
        const seam = D.G.starts.map((s) => Math.max.apply(null, s.was.map((v, i) => (v < 0 || s.is[i] < 0 ? 0 : Math.abs(v - s.is[i]) / (T.max || 1))))).sort((a, b) => a - b);
        ok(D.G.starts.length > 100 && pct(seam, 0.99) * 100 <= LIMIT.seam && !D.G.refused.length, name + ': every run starts where the last one stands',
            D.G.starts.length + ' replaced, the seam ' + (pct(seam, 0.5) * 100).toFixed(2) + ' % of the scale, 99 % under ' + (pct(seam, 0.99) * 100).toFixed(2) + (D.G.refused.length ? ', bad keys ' + D.G.refused[0] : ''));
        const names = new Set(Array.from(D.G.anims.values()).map((a) => a.name));
        ok(names.size === D.G.anims.size && D.G.anims.size <= 2, name + ': one animation a uniform, always the same number', J(Array.from(D.G.anims.keys())));
        ok(D.G.keys / D.secs < 4000 && D.G.sent / D.secs < 100, name + ': few and small messages', (D.G.sent / D.secs).toFixed(1) + ' a second, ' + Math.round(D.G.bytes / D.secs) + ' bytes, of them ' + Math.round(D.G.keys / D.secs) + ' of keys');
    }
    const slow = judge(await driveOn('bigmap', 'slow'), 'rpm', await scaleOf('bigmap', 'rpm'));
    ok(slow.lag <= 120 && slow.still <= LIMIT.still && slow.over <= LIMIT.over, 'bigmap, the revs ten a second: still one even motion', slow.lag + ' ms behind, still ' + slow.still.toFixed(1) + ' %, past ' + slow.over.toFixed(2) + ' %');
}

async function steady() {
    const E = await start('bigmap'), x = widget(E, 'rim'), G = glassOf(E, 'rim'), r = rng(3);
    feed(E, 'speed', 83.4); feed(E, 'rpm', 2210); await flush(); await clock.tick(2000);
    net.log.length = 0; await clock.tick(20000);
    ok(!sentTo(x).length, 'a steady value: nothing is sent', J(sentTo(x).slice(0, 2)));
    // an idling engine: +-15 rpm around 780, a new number every 20 ms
    feed(E, 'speed', 0); feed(E, 'rpm', 780); await clock.tick(1000); net.log.length = 0; G.i = 0; G.own = {}; G.anims.clear();
    G.own.u_val = x.glide.u_val.lines.map((l) => l.b);
    const seen = [];
    for (let i = 0; i < 500; i++) { feed(E, 'rpm', 780 + gauss(r) * 6); await flush(); await clock.tick(20); G.run(now); seen.push(G.value('u_val', now)[1]); }
    const lo = Math.min.apply(null, seen), hi = Math.max.apply(null, seen);
    ok(hi - lo <= 0.004 && sentTo(x).length <= 60, 'an idling engine: the pointer stands', 'moved ' + ((hi - lo) * 100).toFixed(2) + ' % of the scale in 10 s, ' + sentTo(x).length + ' messages');
    // the car's clock set back an hour, then forward: no flood, the value still followed
    feed(E, 'rpm', 3000); await flush(); await clock.tick(20);
    now -= 3600000; net.log.forEach((q) => { q.at -= 3600000; }); net.log.length = 0;
    E.app.widgets.forEach((w) => { if (w.w.type !== 'rim') return; });
    await clock.tick(500); feed(E, 'rpm', 4000); await flush(); await clock.tick(500);
    ok(sentTo(x).length <= 12 && near(x.glide.u_val.lines[1].b, 4000 / x.w.rpmMax, 0.002), 'the clock set back an hour: followed, no flood', sentTo(x).length + ' messages');
    now += 3600000;
    E.stop();
}

async function comesAndGoes() {
    const E = await start('bigmap'), x = widget(E, 'rim'), G = glassOf(E, 'rim');
    G.run(now);
    ok(G.value('u_val', now)[0] < 0 && G.value('u_val', now)[1] < 0, 'no value yet: no pointer');
    feed(E, 'speed', 120); feed(E, 'rpm', 3000);
    let w = await watch(G, 'u_val', 400);
    const bad = (i, want) => w.filter((q) => q[1][i] >= 0 && Math.abs(q[1][i] - want) > 0.002);
    ok(!bad(1, 3000 / x.w.rpmMax).length && w[w.length - 1][1][0] > 0.2 && w.findIndex((q) => q[1][1] > 0) <= 4, 'the first value: the pointer is there, no sweep up to it', J(w.slice(0, 6).map((q) => q[1].slice(0, 2))));
    const was = w[w.length - 1][1];
    feed(E, 'rpm', null); w = await watch(G, 'u_val', 400);
    ok(w.every((q) => q[1][1] < 0 || q[1][1] === was[1]) && w.findIndex((q) => q[1][1] < 0) <= 4 && w.every((q) => near(q[1][0], was[0], 0.002)),
        'the revs gone: that pointer goes at once, the speed\'s stands', J(w.slice(0, 5).map((q) => q[1].slice(0, 2))));
    feed(E, 'rpm', 5000); w = await watch(G, 'u_val', 400);
    ok(w.every((q) => q[1][1] < 0 || near(q[1][1], 5000 / x.w.rpmMax, 0.002)), 'they come back: at once at the new place');
    // gone in the middle of a run
    feed(E, 'rpm', 2000); await flush(); await clock.tick(25); feed(E, 'rpm', null); await flush(); await clock.tick(60); G.run(now);
    ok(G.value('u_val', now)[1] < 0, 'gone in the middle of a run: gone', J(G.value('u_val', now)));
    // the speed's messages stop while driving: gone too (speedStale), as the digits
    feed(E, 'speed', 121); await flush(); await clock.tick(8000); G.run(now);
    ok((G.value('u_val', now)[0] < 0) === (E.app._speedKmh() === null), 'the speed no longer sent: the pointer goes with the digits', J(G.value('u_val', now)));
    E.stop();
    // a theme whose shader has no "unknown": 0 at once, and back at once
    const M = await start('m'), mx = widget(M, 'mtach'), MG = glassOf(M, 'mtach');
    feed(M, 'rpm', 4000); await flush(); await clock.tick(500); feed(M, 'rpm', null); w = await watch(MG, 'u_value', 300);
    const top = mx.w.max || 8000;
    ok(w.every((q) => q[1][0] === 0 || near(q[1][0], 4000 / top, 0.002)) && w[w.length - 1][1][0] === 0, 'm: the revs gone: the bar goes at once, no slide down', J(w.slice(0, 5).map((q) => q[1][0])));
    M.stop();
}

async function demoDrive() {
    const E = await start('bigmap', { values: { demo: 'on' } }), G = glassOf(E, 'rim');
    await clock.tick(3000);
    const w = await watch(G, 'u_val', 20000);
    let still = 0, moving = 0;
    for (let i = 6; i < w.length; i++) { const far = Math.abs(w[i][1][1] - w[i - 6][1][1]); if (far < 0.02) continue; moving++; if (Math.abs(w[i][1][1] - w[i - 1][1][1]) < far / 6 * 0.1) still++; }
    ok(moving > 100 && still / moving < 0.15, 'the demo drive (20 values a second) runs evenly too', still + ' of ' + moving + ' frames still');
    E.stop();
}

async function switches() {
    const E = await start('bigmap'), old = widget(E, 'rim');
    feed(E, 'speed', 100); feed(E, 'rpm', 2000); await flush(); await clock.tick(600);
    feed(E, 'rpm', 6000); await flush(); await clock.tick(20);
    net.log.length = 0;
    E.store.set('c_hudLayout', 'sport'); await flush(); await clock.tick(400);
    // the new theme's layer: the value itself first, no run before the next new value
    const x = widget(E, 'sdash'), first = sentTo(x).filter((m) => { const l = x.c.list.find((q) => q.ref === m.ref); return l.takes.u_rpm && m.name === l.takes.u_rpm; });
    ok(x && first.length && first[0].op === 'uniform' && near(Number(first[0].v), 6000 / x.w.rpmMax, 0.002) && first.every((m) => m.op === 'uniform' || m.keys.split(' ').every((k) => near(Number(k.split(':')[1]), 6000 / x.w.rpmMax, 0.005))),
        'another theme in the middle of a run: its pointer starts at the value', J(first.slice(0, 2)));
    const dropAt = net.log.findIndex((q) => q.c === connOf(old) && opOf(q).op === 'drop' && refsOf(old).indexOf(opOf(q).ref) >= 0);
    ok(dropAt >= 0 && !net.log.slice(dropAt + 1).some((q) => q.c === connOf(old) && opOf(q).ref === old.ref), 'nothing more to the layer that is gone');
    // back on another theme and without animations: the timer stops with the layer
    E.stop(); net.log.length = 0; await clock.tick(300);
    ok(!net.log.some((q) => ['uniform', 'animate'].indexOf(opOf(q).op) >= 0), 'the app stopped: nothing more is sent');
}

/** The service goes and comes back: every connection again, with the hello given. */
async function reconnect(E, hello) {
    net.up = false;
    E.app.clients.forEach((c) => { const was = c.ready; c.sock = null; c.connected = c.ready = false; if (was) timed(() => c.emit('disconnected')); });
    await flush(); await clock.tick(300);
    net.up = true; net.hello = hello || {}; net.log.length = 0;
    E.app.clients.forEach((c) => timed(() => c._open()));
    await flush(); await clock.tick(500);
}
async function reconnects() {
    const E = await start('bigmap');
    feed(E, 'speed', 100); feed(E, 'rpm', 2000); await flush(); await clock.tick(600);
    for (let v = 2100; v < 4000; v += 100) { feed(E, 'rpm', v); await flush(); await clock.tick(22); }
    await reconnect(E);
    let x = widget(E, 'rim'), G = glassOf(E, 'rim'), top = x.w.rpmMax;
    let seen = await watch(G, 'u_val', 100);
    ok(seen.every((q) => near(q[1][1], 3900 / top, 0.01)), 'the service made again: the pointer stands at the value', J(seen[0][1]));
    // the client's own replay (a connection that is not made anew): the last value as a uniform, no old run
    x = widget(E, 'rim'); feed(E, 'rpm', 5000); await flush(); await clock.tick(300);
    net.log.length = 0; timed(() => connOf(x)._replay(false));
    const m = sentTo(x).filter((q) => q.name === 'u_val');
    const takers = x.parts ? x.c.list.filter((l) => l.takes.u_val).length : 1;       // Map's two sides
    ok(m.length === takers && m.every((q) => q.op === 'uniform' && near(Number(q.v.split(' ')[1]), 5000 / top, 0.002)), 'a replay sends the last value, not a run', J(m));
    feed(E, 'rpm', 3000); await flush(); await clock.tick(20);
    const next = sentTo(x).filter((q) => q.op === 'animate');
    ok(next.length === takers && near(Number(next[0].keys.split(' ')[0].split(',')[1]), 5000 / top, 0.01), 'and the next run starts there', J(next[0]));
    // an older service after it: uniforms only
    await reconnect(E, { curves: 0 });
    net.log.length = 0; feed(E, 'rpm', 5000); await flush(); await clock.tick(300);
    ok(!net.log.some((q) => ['animate', 'stop'].indexOf(opOf(q).op) >= 0), 'an older service after it: no animation is sent or stopped');
    E.stop();
}

async function without() {
    for (const k of ['rpm', 'speed']) {
        const o = { hello: { curves: 0 } }, st = await stepsOn('bigmap', k, k === 'rpm' ? 2000 : 40, k === 'rpm' ? 5000 : 70, o), D = await driveOn('bigmap', 'fast', o), q = judge(D, k, await scaleOf('bigmap', k));
        ok(st.max <= LIMIT.step && Math.max(st.over, q.over) <= LIMIT.over && !D.G.anims.size, 'without animations, ' + k + ': quick as well, by uniforms',
            '90 % of a step in ' + Math.round(st.p50) + ' (at most ' + Math.round(st.max) + ') ms, ' + q.lag + ' ms behind, still in ' + q.still.toFixed(0) + ' % of the frames, ' + (D.G.sent / D.secs).toFixed(1) + ' messages a second');
    }
    const E = await start('bigmap', { hello: { curves: 0 } }), x = widget(E, 'rim');
    feed(E, 'speed', 50); feed(E, 'rpm', 2000); await flush(); await clock.tick(1000); net.log.length = 0;
    await clock.tick(5000);
    ok(!sentTo(x).length && !E.app.glide.timer && !E.app.glide.moving.size, 'without animations, a steady value: nothing is sent, no timer left');
    E.stop();
    // a service that refuses one
    const R = await start('bigmap'), rx = widget(R, 'rim');
    feed(R, 'speed', 50); feed(R, 'rpm', 2000); await flush(); await clock.tick(500); feed(R, 'rpm', 6000); await flush(); await clock.tick(10);
    timed(() => connOf(rx)._event({ ev: 'error', op: 'animate', ref: rx.parts ? rx.c.list.find((l) => l.takes.u_val).ref : rx.ref, reason: 'too many animations' }));
    net.log.length = 0; const G = new Glass(rx);
    await clock.tick(300); feed(R, 'rpm', 3000); await flush(); await clock.tick(300); G.run(now);
    ok(!net.log.some((q) => opOf(q).op === 'animate') && near(G.value('u_val', now)[1], 3000 / rx.w.rpmMax, 0.002) && !R.app.refused, 'an animation refused: uniforms from then on, the theme stays', J(G.value('u_val', now)));
    R.stop();
}

/** The red light (u_red) against the pointer: a pull through the shift point; ms between the two on the glass. */
async function inStep() {
    const E = await start('bigmap', { values: { shiftCue: 'rpm' } }), x = widget(E, 'rim'), G = glassOf(E, 'rim'), sp = E.app._shift().rpm, off = [];
    for (let n = 0; n < 8; n++) {
        feed(E, 'speed', 60); feed(E, 'rpm', sp - 1500); await flush(); await clock.tick(700 + 13 * n); G.run(now);
        let red = 0, there = 0; const t0 = now;
        for (let t = 0; t < 900; t += 1000 / 60) {
            feed(E, 'rpm', Math.min(sp + 300, sp - 1500 + t * 2.4)); await flush(); await clock.tick(1000 / 60); G.run(now);
            if (!red && G.own.u_red && G.own.u_red[2] === 1) red = now - t0;
            if (!there && G.value('u_val', now)[1] >= sp / x.w.rpmMax) there = now - t0;
        }
        if (red && there) off.push(red - there);
    }
    E.stop();
    ok(off.length === 8 && off.every((v) => Math.abs(v) <= 85), 'the red light and the pointer pass the shift point together', 'the light ' + off.map((v) => Math.round(v)).join(', ') + ' ms after the pointer');
    // the shift-light test (no samples of the car): the pointer climbs with it
    const T = await start('bigmap'), tx = widget(T, 'rim'), TG = glassOf(T, 'rim');
    feed(T, 'speed', 0); feed(T, 'rpm', 780); await flush(); await clock.tick(500);
    timed(() => T.app.testShift()); const w = await watch(TG, 'u_val', 3000), high = Math.max.apply(null, w.map((q) => q[1][1]));
    ok(high * tx.w.rpmMax > sp, 'the shift-light test moves the pointer', Math.round(high * tx.w.rpmMax) + ' rpm');
    T.stop();
}

function filter() {
    const Glide = require(path.join(SHARED, 'glide.js')), g = new Glide({ widgets: new Map(), _guard: (n, f) => f() });
    ok(g.rpm(780, 0) === 780 && g.rpm(3000, 5) === 3000 && g.rpm(null, 10) === null && g.rpm(900, 15) === 900, 'the filter lets a big change, a first and a last value through at once');
    let f = g.rpm(1000, 100), worst = 0;
    for (let t = 120, v = 1000; t < 1600; t += 22) { v += 4 * 22; f = g.rpm(v, t); worst = Math.max(worst, v - f); }      // a pull of 4000 rpm a second
    ok(worst < 5, 'a pull is not held back', worst.toFixed(1) + ' rpm behind');
}

module.exports = { engine, feed, widget, Glass, clock, flush, net, rng };

/** The engine's own time per second of the drive, ms, the lowest and the median of `runs` drives after a warm-up one. */
async function cost(name, runs) {
    const out = [];
    for (let i = 0; i <= runs; i++) { const D = await driveOn(name, 'fast', { deaf: true }); if (i) out.push(D.ms / D.secs); }
    return { min: Math.min.apply(null, out), p50: pct(out, 0.5) };
}

(async () => {
    if (COST) {
        for (const name of (argAfter('--only') || Object.keys(THEMES).join(',')).split(',')) { const c = await cost(name, Number(argAfter('--runs')) || 8); console.log(name + ' | ' + c.min.toFixed(3) + ' | ' + c.p50.toFixed(3)); }
        return;
    }
    if (!TABLE) {
        for (const f of [filter, follow, steady, comesAndGoes, demoDrive, switches, reconnects, without, inStep]) await f();
        const seen = Array.from(new Set(problems));
        ok(!seen.length, 'no error in the log of all of it', seen.slice(0, 3).join(' | '));
        console.log((failed ? 'FAIL ' : 'ok   ') + 'smooth_check: ' + passed + ' passed, ' + failed + ' failed');
        return;
    }
    if (TABLE) { HEAD.concat(await table(argAfter('--name') || path.basename(ROOT), { hello: process.argv.indexOf('--old') >= 0 ? { curves: 0 } : {}, flushMs: Number(argAfter('--flush')) || 0 })).forEach((l) => console.log(l)); if (problems.length) console.log('problems: ' + problems.slice(0, 3).join('\n')); return; }
})().then(() => process.exit(failed ? 1 : 0), (e) => { console.error(e && e.stack || e); process.exit(2); });
