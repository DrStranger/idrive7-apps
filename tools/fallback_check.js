'use strict';
/**
 * fallback_check.js - a layout that can't be drawn is replaced by a built-in one (0.38.0, shared/hud.js _standIns):
 *
 *   node tools/fallback_check.js [--verbose]
 *
 * The real engines (the cluster, the HUD), a stand-in cluster-render and a virtual clock, as tools/speed_check.js. The
 * broken layouts are files in the engine's own <data>/layouts/, one per stage: loading (not JSON, not there), checking
 * (an unknown widget), fitting to another HUD size, building (a throw in a sheet and on another connection), painting a
 * text, the first tick of an effect. BMW's own cluster ("off") is not rebuilt by the minute timer either.
 * 0.39.0: the Map theme with a part of it missing or broken (9), and without a map (10: no map engine, no phone, the map
 * off in the themes); the developer's test over BMW's dials (11, calibration.js DialsTest): what is sent, by what
 * cluster-render says it takes, and every way it ends; Map's window open only while the map is in it (10b, waze.js strict());
 * its one big layer refused (10c); the driver camera (10d). 0.45.3: the readouts' picks and the HUD sizes seen, the power gone in the middle of a write (12). One line per check ("ok", "FAIL"), exit 1 on any failure. Node 8
 * or later.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const Module = require('module');

const ROOT = process.env.ROOT || path.resolve(__dirname, '..');
const SHARED = path.join(ROOT, 'shared');
const APP = path.join(ROOT, 'apps', 'cat_clusters');
const KIT = path.join(ROOT, 'kit', 'runtime');
const VERBOSE = process.argv.indexOf('--verbose') >= 0;
const J = JSON.stringify;

/* ---------------- a virtual clock (tools/speed_check.js) ---------------- */

const T0 = Date.now(), hr0 = process.hrtime;
let now = Date.UTC(2027, 1, 10, 11, 0);          // an ordinary winter noon: no holiday, day in central Europe
const NOON = now;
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
        if (typeof fn !== 'function') return new Handle(0);
        const id = ++seq, d = Math.max(1, Number(ms) || 0);
        q.set(id, { at: now + d, ms: d, fn, args, every });
        return new Handle(id);
    };
    const clear = (h) => { if (h !== null && h !== undefined) q.delete(typeof h === 'object' ? h.id : Number(h)); };
    global.setTimeout = (fn, ms, ...a) => add(fn, ms, a, false);
    global.setInterval = (fn, ms, ...a) => add(fn, ms, a, true);
    global.clearTimeout = clear;
    global.clearInterval = clear;
    Date.now = () => now;
    process.hrtime = (prev) => {
        const ms = now - NOON + 1e6, s = Math.floor(ms / 1000), ns = Math.round((ms - s * 1000) * 1e6);
        if (!prev) return [s, ns];
        let ds = s - prev[0], dns = ns - prev[1];
        if (dns < 0) { ds--; dns += 1e9; }
        return [ds, dns];
    };
    process.hrtime.bigint = hr0.bigint;
    return {
        async tick(ms) {
            const end = now + (ms || 0);
            for (let guard = 0; guard < 400000; guard++) {
                let best = null, bestId = 0;
                q.forEach((t, id) => { if (t.at <= end && (!best || t.at < best.at || (t.at === best.at && id < bestId))) { best = t; bestId = id; } });
                if (!best) break;
                now = Math.max(now, best.at);
                if (best.every) best.at = now + best.ms; else q.delete(bestId);
                try { best.fn.apply(null, best.args); } catch (e) { thrown.push('timer: ' + (e && e.stack || e)); }
                await flush();
            }
            now = end;
            await flush();
        },
    };
})();
const thrown = [];
function flush() { return new Promise((res) => setImmediate(() => setImmediate(res))); }

/* ---------------- the car's module layout, a temporary data folder ---------------- */

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'fallback_check-'));
['claims', 'screen', 'share', 'data'].forEach((d) => fs.mkdirSync(path.join(TMP, d)));
Object.assign(process.env, {
    HUD_CLUSTER_SOCKET: path.join(TMP, 'render.sock'), MGU_RENDERD_SOCKET: path.join(TMP, 'no-renderd.sock'),
    WAZE_STATUS: path.join(TMP, 'waze.json'), WAZE_CTL: path.join(TMP, 'waze.sock'),
    MIRROR_STATUS: path.join(TMP, 'mirror.json'), MIRROR_CTL: path.join(TMP, 'mirror.sock'),
    MGU_HUD_CLAIMS: path.join(TMP, 'claims'), SCREEN_DIR: path.join(TMP, 'screen'), REDLINE_SHARE_DIR: path.join(TMP, 'share'),
});
fs.watch = () => ({ on() { return this; }, close() {} });       // the folder's watch: E.changed calls its listener, at a known moment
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

let failed = 0, passed = 0;
function ok(cond, what, why) {
    if (cond) { passed++; console.log('ok   ' + what + (VERBOSE && why ? ': ' + why : '')); } else { failed++; console.log('FAIL ' + what + (why ? ': ' + why : '')); }
    return !!cond;
}

/* ---------------- the stand-in kit: settings, signals, cluster-render ---------------- */

const HudApp = require(path.join(SHARED, 'hud.js'));
const SettingsView = require(path.join(SHARED, 'settings_view.js'));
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
const APP_JSON = JSON.parse(fs.readFileSync(path.join(APP, 'app.json'), 'utf8'));
const ENGINES = fromMain('ENGINES'), SHARED_KEYS = fromMain('SHARED');
class Store {
    constructor(schema, values) {
        this.byKey = new Map();
        schema.forEach((s) => { if (!this.byKey.has(s.key)) this.byKey.set(s.key, s); });
        this.values = {};
        schema.forEach((s) => { this.values[s.key] = s.default; });
        Object.assign(this.values, values || {});
        this.listeners = [];
        this.sets = [];
    }
    get(k) { return this.values[k]; }
    set(k, v) { this.values[k] = v; this.sets.push(k); this.listeners.forEach((fn) => fn(k, v)); }
    onChange(fn) { this.listeners.push(fn); }
    item(k) { return this.byKey.get(k); }
    display(k) { return String(this.values[k]); }
}
function fakeSignals() {
    const h = {};
    return {
        watch(iface, inst, handlers) {
            Object.keys(handlers || {}).forEach((f) => { (h[iface + '.' + f] = h[iface + '.' + f] || []).push(handlers[f]); });
            return Promise.resolve({ iface, available: true, proxy: null, error: null, shutdown: () => Promise.resolve() });
        },
        feed(iface, field, v) { (h[iface + '.' + field] || []).forEach((fn) => fn(v)); },
        proxy() { return Promise.reject(new Error('none')); }, call() { return Promise.reject(new Error('none')); }, set() { return Promise.reject(new Error('none')); },
        on() { return Promise.resolve(); }, onAvailable() { return Promise.resolve(); }, loadConfig() { throw new Error('none'); }, hasNative() { return false; },
    };
}
const crc = require(path.join(SHARED, 'cluster_render_client.js')), ClusterRender = crc.ClusterRender || crc;
const fakeSock = { write() { return true; }, destroy() {}, end() {}, on() {}, once() {}, removeAllListeners() {}, setNoDelay() {} };
let HUD_SIZE = '480x240';
let HELLO = {};                   // over the hello of a new cluster-render: an older one's { cutout: 0, render_state: 0 }
const hello = (c) => c._event(Object.assign({ ev: 'hello', proto: 1, backend: 'id7', targets: 'map:1088x480,panel:1920x720,hud:' + HUD_SIZE, repeat: 1, host_layers: 1, host_hide: 1, canvas: 1, values: 1, text: 1, cutout: 1, render_state: 1 }, HELLO));
ClusterRender.prototype._open = function () {
    if (this.closed || this.sock) return;
    this.sock = fakeSock;
    this.connected = true;
    setImmediate(() => hello(this));
};
ClusterRender.prototype._write = function () {};

const CDS = 'de.bmw.infotainment.vehicle.CDS', V2 = 'de.bmw.infotainment.vehicle.Vehicle2', VI = 'de.bmw.infrastructure.VehicleInformation';
const VC = 'de.bmw.infrastructure.VehicleCondition', FES = 'de.bmw.infotainment.drivingexcitement.FES';

const putFile = fs.writeFileSync;         // a file that was there before the start: not one of the engine's writes (12)
/** An engine as main.js makes it. o: { hud, values, files: { 'ribbon.json': text or object }, data: { 'slots.json': text }, dir (of one before), clock }. builds: the names built. */
async function engine(o) {
    o = o || {};
    const e = o.hud ? ENGINES.hud : ENGINES.cluster, p = e.prefix;
    const base = { demo: 'off', holiday: 'off' };
    base[p + 'hudLayout'] = o.hud ? 'daily' : 'track'; base[p + 'on'] = true; base[p + 'byMode'] = false;
    if (!o.hud) base.c_mapInTheme = true;
    const store = o.store || new Store(APP_JSON.settings, Object.assign(base, o.values || {}));
    const settings = new SettingsView(store, { prefix: p, own: e.own, shared: SHARED_KEYS });
    const all = APP_JSON.config || {}, config = {};
    Object.keys(all).forEach((k) => { if (!ENGINES[k]) config[k] = all[k]; });
    Object.assign(config, o.hud ? all.hud : all.cluster);
    const dir = o.dir || fs.mkdtempSync(path.join(TMP, 'data', 'e'));
    if (!o.dir) fs.mkdirSync(path.join(dir, 'layouts'));
    Object.keys(o.data || {}).forEach((n) => putFile(path.join(dir, n), o.data[n]));
    const file = (name, body) => {
        const f = path.join(dir, 'layouts', name);
        if (body === null) { try { fs.unlinkSync(f); } catch (x) { /* none */ } } else fs.writeFileSync(f, typeof body === 'string' ? body : J(body));
    };
    Object.keys(o.files || {}).forEach((n) => file(n, o.files[n]));
    const signals = fakeSignals(), logs = [], log = {};
    ['info', 'warn', 'error', 'debug'].forEach((l) => { log[l] = (...a) => logs.push(l + ' ' + a.join(' ')); });
    const h = new HudApp({ log, settings, signals, spec: Object.assign({}, APP_JSON, { id: e.hello, config }), dataDir: dir, clock: o.clock || null, runs: null });
    if (h.drive) h.drive.uptime = () => (now - NOON) / 1000 + 1000;
    const E = { h, store, signals, logs, dir, file, builds: [], left: [], status: [] };
    const build = h._build;
    h._build = function (name) { E.builds.push(name); E.left.push(leftover(h)); return build.call(this, name); };       // what is still up as the next one begins
    const update = h._update;
    h._update = function (x, t, force) { if (x.w.id === 'bomb' && !force) throw new Error('tick bomb'); return update.call(this, x, t, force); };
    const inner = h._rebuildInner;
    E.rebuilds = 0;
    h._rebuildInner = function () { E.rebuilds++; return inner.call(this); };
    h.onStatus((s) => E.status.push(s));
    // the folder's watch, at once (layouts.js debounces the real one)
    E.changed = async () => { h.layouts.changeListeners.forEach((fn) => fn()); await clock.tick(120); };
    E.pick = async (v) => { store.set(p + 'hudLayout', v); await clock.tick(120); };
    E.stop = () => h.stop();
    h.start();
    await clock.tick(o.wait === undefined ? 400 : o.wait);
    return E;
}
/** The layers the connections hold that are neither the layout's nor a kept asset ('' for none): what a broken layout left up. */
function leftover(h) {
    const mine = {};
    h._layerRefs().forEach((r) => { mine[r.key] = true; });
    h.atlases.forEach((a) => { mine[a.ci + ':' + a.ref] = true; });
    if (h.gEnvTex) h.gEnvTex.forEach((ref, k) => { mine[k.slice(0, k.indexOf(':')) + ':' + ref] = true; });
    const out = [];
    h.clients.forEach((c, ci) => c.layers.forEach((l, ref) => { if (!mine[ci + ':' + ref]) out.push(ci + ':' + ref + ' ' + l.kind); }));
    return out.join(', ');
}
const layerCount = (h) => h.clients.reduce((a, c) => a + Array.from(c.layers.values()).filter((l) => l.kind !== 'asset').length, 0);
const hostsOf = (h) => h.clients.reduce((a, c) => a + c.layerHosts.size, 0);
const needsOf = (h) => J([h.needsBoost, h.needsIntake, h.needsHv, h.needsFuel, Object.keys(h.sensNeeds).sort()]);
const errorsOf = (E) => E.logs.filter((l) => /^error /.test(l));
/** Drawn as it should be: the layout named, its layers up and nothing else, no problem. */
const drawn = (h, name) => h.activeName === name && !h.problem && layerCount(h) > 0 && leftover(h) === '' && h.unproven === false && !!h.resolved && h.resolved.name === name;
/** Nothing of ours up: no layer, no asset of it, no map's window, nothing asked from the car. */
const empty = (h) => layerCount(h) === 0 && leftover(h) === '' && hostsOf(h) === 0 && (!h.waze || h.waze.wanted === false) && !h.mapLayout && needsOf(h) === J([false, false, false, false, []]);

/** A uniform as cluster-render has it: of the first of a widget's layers that takes it (shared/fx_parts.js: a dial may be several small ones). */
const told = (x, name) => {
    if (!x) return undefined;
    const c = x.c.base || x.c, l = x.parts ? x.c.list.find((q) => q.takes[name]) : { ref: x.ref, takes: { [name]: name } }, at = l && c.layers.get(l.ref);
    return at && at.uniforms ? at.uniforms['0:' + l.takes[name]] : undefined;
};

/* ---------------- the broken layouts ---------------- */

const text = (id, x, y, o) => Object.assign({ id, type: 'text', x, y, w: 200, h: 40, text: '{{speed}}', font: 's_label' }, o);
/** A layout for the cluster with a map window, layers on connections 0..3 and a boost readout; bad: the widget that breaks it. */
const sample = (bad, o) => Object.assign({ schemaVersion: 2, name: 'Broken', theme: 'track', widgets: [
    { id: 'back', type: 'fill', x: 0, y: 0, w: 1920, h: 660, hole: [600, 120, 700, 300], holeWhen: 'mapUp', conn: 1 },
    { id: 'gm', type: 'gmeter', x: 40, y: 40, w: 200, h: 200, conn: 2 },
    text('a', 100, 300), text('b', 1500, 300, { text: '{{boost}}' }), text('c', 100, 500, { conn: 3 }),
].concat(bad || [], [text('z', 1500, 500)]) }, o);
const STAGES = {
    'loading: not JSON': { body: '{ "schemaVersion": 2, "wid', why: /ribbon\.json is not valid JSON/ },
    'checking: an unknown widget': { body: sample({ id: 'x', type: 'hologram', x: 0, y: 0, w: 10, h: 10 }), why: /unknown type "hologram"/ },
    'checking: not even a widget': { body: { schemaVersion: 2, name: 'x', widgets: [null] }, why: /null|undefined/ },
    'building: a sheet\'s picture': { body: sample({ id: 'x', type: 'scale', x: 700, y: 480, w: 400, h: 40, font: 'nosuch' }), why: /font "nosuch"/ },
    'building: an effect\'s geometry': { body: sample({ id: 'x', type: 'mview', x: 300, y: 0, w: 10, h: 10, path: 5, scale: [0, 1], dial: [0, 0, 0], dialAng: [0, 0], line: [0, 0, 0, 0], conn: 2 }), why: /slice/ },
    'building: a glyph atlas on connection 4': { body: sample([{ id: 'at', type: 'atext', x: 300, y: 0, w: 100, h: 30, text: '1', font: 's_label', conn: 3 }, { id: 'x', type: 'atext', x: 300, y: 50, w: 100, h: 30, text: '1', font: 'nosuch', conn: 3 }]), why: /font "nosuch"/ },
    'painting: a text\'s font': { body: sample(text('x', 700, 480, { font: 'nosuch' })), why: /font "nosuch"/ },
    'painting: the first text of a sheet of its own': { body: sample(text('x', 700, 480, { font: 'nosuch', conn: 3, z: 9 })), why: /font "nosuch"/ },
    'painting: an effect\'s value': { body: sample({ id: 'x', type: 'arc', x: 300, y: 0, w: 100, h: 100, signal: 5, min: 0, max: 1 }), why: /indexOf/ },
    // a widget named "bomb" throws at its first update from the tick (engine() below), after it was painted well
    'the first tick: a text': { body: sample(text('bomb', 700, 480)), why: /^tick bomb$/, tick: true },
    'the first tick: an effect on connection 4': { body: sample({ id: 'bomb', type: 'arc', x: 300, y: 0, w: 100, h: 100, signal: 'rpm', min: 0, max: 7000, conn: 3 }), why: /^tick bomb$/, tick: true },
};

(async () => {
    /* ---------------- 1. nothing changes for a layout that can be drawn ---------------- */
    {
        const names = (e) => (e.store.item(e.h.target === 'panel' ? 'c_hudLayout' : 'h_hudLayout').options || []).map((x) => x[0]).filter((n) => n !== 'off' && n !== 'stockmap');      // (stockmap: BMW's own cluster until the map is there, tools/stock_map_check.js)
        const E = await engine({ values: { c_mapNight: 80 } }), bad = [];
        for (const n of names(E)) { E.builds.length = 0; await E.pick(n); if (!drawn(E.h, n) || E.h.fallback || J(E.builds) !== J([n]) || E.h.lastGood !== n) bad.push(n + ' ' + J([E.h.activeName, E.h.fallback, E.builds, leftover(E.h)])); }
        ok(names(E).length === 14 && names(E)[0] === 'bigmap' && !bad.length && !errorsOf(E).length, '1 the cluster\'s 14 themes, Map first: each built once, drawn as itself, no fallback, no error', bad.concat(errorsOf(E)).join('; ').slice(0, 400));
        await E.pick('off');
        ok(E.h.activeName === 'off' && !E.h.fallback && !E.h.problem && empty(E.h), '1 "off": nothing up, no fallback, no problem', J([E.h.activeName, E.h.problem, leftover(E.h)]));
        ok(E.h.alerts.o.theme() === 'off', '1 bmw_alerts\' theme(): "off"');
        E.stop();
        for (const size of ['800x480', '480x240', '640x384']) {
            HUD_SIZE = size;
            const H = await engine({ hud: true }), hb = [];
            for (const n of names(H)) { H.builds.length = 0; await H.pick(n); if (!drawn(H.h, n) || H.h.fallback || J(H.builds) !== J([n]) || H.h.lastGood !== n) hb.push(n + ' ' + J([H.h.activeName, H.h.fallback, H.builds])); }
            ok(names(H).length >= 12 && !hb.length && !errorsOf(H).length, '1 the HUD\'s ' + names(H).length + ' layouts at ' + size + ': the same', hb.concat(errorsOf(H)).join('; ').slice(0, 400));
            H.stop();
        }
        HUD_SIZE = '480x240';
    }

    /* ---------------- 2. a throw at each stage ---------------- */
    for (const stage of Object.keys(STAGES)) {
        const S = STAGES[stage], E = await engine({ values: { c_hudLayout: 'gt3' }, files: { 'ribbon.json': S.body } }), h = E.h;
        const plain = needsOf(h), host = h.hostKey, kept = Array.from(h.atlases.keys()).join(), env = h.gEnvTex ? h.gEnvTex.size : 0, saved = J(E.store.values);
        E.builds.length = 0; E.left.length = 0; E.store.sets.length = 0;
        E.store.set('c_hudLayout', 'ribbon');
        const atOnce = h.activeName;                    // before any tick
        await clock.tick(120);
        const F = h.fallback;
        ok(atOnce === (S.tick ? 'ribbon' : 'gt3') && drawn(h, 'gt3') && !!F && F.from === 'ribbon' && F.to === 'gt3' && S.why.test(F.why) && h.problem === null,
            '2 ' + stage + ': GT3 (the last that drew) instead of Ribbon, the reason kept, no problem', J([atOnce, h.activeName, F, h.problem]).slice(0, 300));
        ok(J(E.builds) === J(['ribbon', 'gt3']) && E.left.every((l) => l === '') && leftover(h) === '', '2 ' + stage + ': Ribbon tried once; every layer of it was down before GT3', J([E.builds, E.left]).slice(0, 300));
        ok(Array.from(h.atlases.keys()).join() === kept && (h.gEnvTex ? h.gEnvTex.size : 0) === env && needsOf(h) === plain && h.hostKey === host && hostsOf(h) === (host ? 1 : 0) && h.waze.wanted === !!host && h.layoutTheme === 'gt3',
            '2 ' + stage + ': GT3\'s own readouts, map window and theme; no font or envelope of Ribbon left', J([Array.from(h.atlases.keys()), needsOf(h), h.hostKey, hostsOf(h), h.waze.wanted, h.layoutTheme]));
        ok(E.store.values.c_hudLayout === 'ribbon' && J(E.store.sets) === J(['c_hudLayout']) && J(Object.assign({}, E.store.values, { c_hudLayout: 'gt3' })) === saved, '2 ' + stage + ': the driver\'s choice stays Ribbon, nothing saved');
        ok(h.alerts.o.theme() === 'gt3' && /GT3/.test(h.statusText()) && /instead of Ribbon \(/.test(E.status[E.status.length - 1] || ''), '2 ' + stage + ': the status line tells the page', E.status[E.status.length - 1]);
        E.builds.length = 0;
        const loads = [], load = h.layouts.load;
        h.layouts.load = function (n) { loads.push(n); return load.call(this, n); };
        await clock.tick(70000);             // past the minute timer
        ok(!E.builds.length && !loads.length, '2 ' + stage + ': 70 s on: nothing built or read again', J([E.builds, loads]));
        E.stop();
    }
    {
        const E = await engine({ files: { 'ribbon.json': STAGES['building: a glyph atlas on connection 4'].body }, values: { c_hudLayout: 'ribbon' } }), h = E.h;
        ok(drawn(h, 'track') && h.fallback && h.fallback.to === 'track' && h.clients.length === 4, '2 broken from the start, nothing drawn before: the default, Track', J([h.activeName, h.fallback]));
        E.stop();
        const F = await engine({ files: { 'track.json': '{', 'ribbon.json': '{' }, values: { c_hudLayout: 'ribbon' } });
        ok(drawn(F.h, 'minimal') && F.h.fallback.to === 'minimal' && J(F.builds) === J(['ribbon', 'track', 'minimal']) && /ribbon\.json/.test(F.h.fallback.why), '2 the default broken too: Minimal, the reason still Ribbon\'s', J([F.builds, F.h.fallback]));
        F.stop();
        const G = await engine({ files: { 'track.json': '{' } });
        ok(drawn(G.h, 'minimal') && J(G.builds) === J(['track', 'minimal']) && G.h.fallback.from === 'track', '2 the default itself broken: Minimal, each tried once', J([G.builds, G.h.fallback]));
        G.stop();
        const H = await engine({ values: { c_hudLayout: 'ribbon' }, files: { 'ribbon.json': STAGES['the first tick: a text'].body, 'track.json': STAGES['the first tick: an effect on connection 4'].body } });
        await clock.tick(300);
        ok(drawn(H.h, 'minimal') && J(H.builds) === J(['ribbon', 'track', 'minimal']) && H.left.every((l) => l === ''), '2 two in a row break at their first tick: Minimal, each tried once', J([H.builds, H.left, H.h.fallback]));
        H.stop();
    }

    /* ---------------- 3. the HUD: fitting to its size, a new size ---------------- */
    {
        HUD_SIZE = '640x384';               // no hand-made layouts for it: every one is fitted
        const H = await engine({ hud: true }), h = H.h, load = h.layouts.load;
        // what is read can be used, the fit of it throws (hud_fit.js copies it first)
        h.layouts.load = function (n) { const l = load.call(this, n); if (n === 'cruise') Object.defineProperty(l, 'toJSON', { value: () => { throw new Error('no fit'); }, enumerable: false }); return l; };
        H.builds.length = 0;
        await H.pick('cruise');
        ok(drawn(h, 'daily') && h.fallback && h.fallback.from === 'cruise' && h.fallback.why === 'no fit' && h.resolved.source === 'fit' && J(H.builds) === J(['cruise', 'daily']), '3 the HUD at 640x384, a layout whose fit throws: Daily, fitted', J([h.activeName, h.fallback, h.resolved && h.resolved.source, H.builds]));
        H.stop();
        // the HUD moves to its real size about 10 s after the start: another file, tried again
        HUD_SIZE = '800x480';
        const K = await engine({ hud: true, files: { 'daily.json': '{' } }), k = K.h;
        const first = [k.activeName, k.fallback && k.fallback.from];
        HUD_SIZE = '480x240';
        k.clients.forEach((c) => { c.ready = false; hello(c); });
        await clock.tick(200);
        ok(J(first) === J(['minimal', 'daily']) && drawn(k, 'daily') && !k.fallback && k.resolved.source === 'hand', '3 Daily broken at 800x480: Minimal; the hello says 480x240: Daily\'s own file for it, drawn', J([first, k.activeName, k.fallback]));
        K.stop();
    }

    /* ---------------- 4. none of them ---------------- */
    {
        const store = new Store(APP_JSON.settings, { demo: 'off', holiday: 'off', c_hudLayout: 'ribbon', c_byMode: false, c_mapInTheme: true, h_hudLayout: 'daily', h_byMode: false });
        const H = await engine({ hud: true, store }), hudRefs = J(H.h._layerRefs().map((r) => r.key));
        const place = { offset: () => 60, place: () => ({ lat: 48, lon: 10 }), source: () => 'car', carNow: () => null, mismatch: () => null, onChange: () => () => {} };
        const E = await engine({ store, clock: place, files: { 'ribbon.json': STAGES['building: an effect\'s geometry'].body, 'track.json': '{', 'minimal.json': STAGES['the first tick: a text'].body } }), h = E.h;
        await clock.tick(300);
        ok(J(E.builds) === J(['ribbon', 'track', 'minimal']) && E.left.every((l) => l === '') && empty(h) && h.fallback === null && /slice/.test(h.problem) && h.activeName === 'ribbon',
            '4 all three broken, each at another stage: nothing up, no window for the map, nothing asked from the car, the problem is Ribbon\'s', J([E.builds, E.left, h.problem, leftover(h), hostsOf(h), h.waze.wanted, needsOf(h)]));
        ok(/^Cluster: /.test(h.statusText()) && h.statusText().indexOf(h.problem) > 0 && h.alerts.o.theme() === 'off' && h.alertsDemoBlocked() !== null, '4 ... the status line says it, theme() "off", no warnings demo', h.statusText());
        const n = E.builds.length, l = E.logs.length, rb = E.rebuilds;
        now = Date.UTC(2027, 1, 10, 20, 0) - 60000;          // night by the minute timer
        await clock.tick(600000);
        ok(E.builds.length === n && E.rebuilds - rb <= 1 && empty(h) && E.logs.slice(l).filter((x) => /showing nothing/.test(x)).length === 0, '4 ... ten minutes on, night fallen: nothing tried or said again (one rebuild for the night)', J([E.rebuilds - rb, E.builds.slice(n), E.logs.slice(l).slice(0, 3)]));
        ok(drawn(H.h, 'daily') && !H.h.fallback && J(H.h._layerRefs().map((r) => r.key)) === hudRefs && J(H.builds) === J(['daily']), '4 the HUD\'s engine beside it: Daily, never touched', J([H.h.activeName, H.builds]));
        E.file('ribbon.json', null);
        await E.changed();
        ok(drawn(h, 'ribbon') && !h.fallback && h.problem === null, '4 the broken file taken away: Ribbon', J([h.activeName, h.problem]));
        E.stop(); H.stop();
    }

    /* ---------------- 4b. BMW's own cluster picked ("off"): the same quiet ---------------- */
    {
        now = Date.UTC(2027, 1, 10, 11, 0);
        const E = await engine({ values: { c_hudLayout: 'off' }, clock: { offset: () => 60, place: () => ({ lat: 48, lon: 10 }), source: () => 'car', carNow: () => null, mismatch: () => null, onChange: () => () => {} } }), h = E.h;
        await clock.tick(1000);
        const l = E.logs.length, rb = E.rebuilds;
        await clock.tick(600000);
        const day = E.rebuilds - rb;
        now = Date.UTC(2027, 1, 10, 20, 0) - 60000;
        await clock.tick(600000);
        ok(h.activeName === 'off' && empty(h) && !h.fallback && h.problem === null && day === 0 && E.rebuilds - rb <= 1 && E.logs.slice(l).filter((x) => /nothing drawn/.test(x)).length <= 1,
            '4 "off": ten minutes: not rebuilt, night fallen: once', J([h.activeName, day, E.rebuilds - rb, E.logs.slice(l).slice(0, 3)]));
        await E.pick('gt3');
        ok(drawn(h, 'gt3') && !h.fallback, '4 "off", then a theme picked: drawn', J([h.activeName, h.problem]));
        E.stop();
    }

    /* ---------------- 5. a calibration layout ---------------- */
    {
        const E = await engine({ files: { 'grid.json': '{', 'mapcal.json': STAGES['building: a sheet\'s picture'].body } }), h = E.h;
        await E.pick('grid');
        ok(h.activeName === 'grid' && h.fallback === null && /grid\.json is not valid JSON/.test(h.problem) && empty(h) && J(E.builds) === J(['track', 'grid']), '5 a broken calibration: nothing up, the problem said, nothing in its place', J([h.activeName, h.problem, E.builds]));
        await E.pick('mapcal');
        ok(h.fallback === null && /font "nosuch"/.test(h.problem) && empty(h), '5 ... one that breaks half built: the same', J([h.problem, leftover(h)]));
        await E.pick('track');
        ok(drawn(h, 'track') && !h.fallback, '5 a theme picked after it: drawn');
        E.stop();
        HUD_SIZE = '640x384';
        const H = await engine({ hud: true, values: { h_hudLayout: 'wincal' } });
        ok(/has no version for 640x384/.test(H.h.problem) && H.h.fallback === null && empty(H.h), '5 a calibration without a version for this HUD: nothing, as before', J([H.h.problem, H.h.fallback]));
        H.stop();
        HUD_SIZE = '480x240';
    }

    /* ---------------- 6. when the broken one is tried again ---------------- */
    {
        const bad = STAGES['the first tick: a text'].body;
        const E = await engine({ values: { c_hudLayout: 'gt3', c_inSport: 'dyno', c_inComfort: 'ribbon' }, files: { 'ribbon.json': bad } }), h = E.h;
        const tries = () => { const n = E.builds.filter((x) => x === 'ribbon').length; E.builds.length = 0; return n; };
        await E.pick('ribbon');
        const t = [tries()];
        E.store.set('units', E.store.get('units') === 'us' ? 'metric' : 'us'); await clock.tick(120); t.push(tries());   // another setting: a rebuild of GT3
        h.client.emit('ready'); await clock.tick(120); t.push(tries());                                                 // cluster-render back
        ok(J(t) === J([1, 0, 0]) && drawn(h, 'gt3') && h.fallback, '6 a rebuild for another reason (a setting, a reconnect): GT3 again, Ribbon not tried', J([t, h.activeName]));
        await E.pick('dyno'); await E.pick('ribbon');
        ok(tries() === 1 && drawn(h, 'dyno') && h.fallback.to === 'dyno', '6 another theme and back: tried again; its place now goes to Dyno, the last that drew', J([h.activeName, h.fallback]));
        E.file('ribbon.json', '{'); await E.changed();
        ok(tries() === 1 && /not valid JSON/.test(h.fallback.why), '6 the file changed, broken in another way: tried once, the new reason', J(h.fallback));
        E.file('ribbon.json', null); await E.changed();
        ok(tries() === 1 && drawn(h, 'ribbon') && h.fallback === null && !/instead of/.test(E.status[E.status.length - 1]), '6 the file repaired: Ribbon itself, no fallback', J([h.activeName, h.fallback]));
        E.file('ribbon.json', bad); await E.changed();
        ok(drawn(h, 'dyno') === false && h.fallback && h.fallback.to !== 'ribbon', '6 broken again while it shows: replaced, never by itself', J([h.activeName, h.fallback]));
        E.stop();
    }
    {
        // the drive mode: COMFORT broken, SPORT not
        const E = await engine({ values: { c_byMode: true, c_hudLayout: 'track', c_inComfort: 'ribbon', c_inSport: 'gt3', c_inEco: 'off' }, files: { 'ribbon.json': STAGES['building: an effect\'s geometry'].body } }), h = E.h;
        const mode = async (m) => { h._driveMode(m, null, 'test'); await clock.tick(120); };
        await mode('comfort');
        const a = [h.activeName, h.fallback && h.fallback.from];
        const rb = E.rebuilds;
        h._driveMode('comfort', 'individual', 'test'); await clock.tick(120);      // the same broken theme for it: nothing to do
        const same = E.rebuilds - rb;
        await mode('sport');
        const b = [h.activeName, h.fallback];
        await mode('comfort');
        const c = [h.activeName, h.fallback && h.fallback.to];
        await mode('eco');
        const d = [h.activeName, h.fallback, empty(h)];
        await mode('comfort');
        ok(same === 0 && J(a) === J(['track', 'ribbon']) && J(b) === J(['gt3', null]) && J(c) === J(['gt3', 'gt3']) && J(d) === J(['off', null, true]) && drawn(h, 'gt3') && E.builds.filter((x) => x === 'ribbon').length === 1,
            '6 the drive mode: COMFORT\'s broken Ribbon replaced, SPORT\'s GT3 itself, ECO off, back to COMFORT: replaced without another try', J([same, a, b, c, d, E.builds]));
        E.stop();
    }
    {
        // the HUD's claim timer runs every second
        const H = await engine({ hud: true, values: { h_hudLayout: 'cruise' }, files: { 'cruise@480x240.json': '{' } }), h = H.h;
        const rb = H.rebuilds;
        await clock.tick(20000);
        ok(drawn(h, 'daily') && H.rebuilds === rb && J(H.builds) === J(['cruise', 'daily']), '6 the HUD: 20 s of its claim timer, no rebuild', J([H.rebuilds - rb, H.builds]));
        H.stop();
    }

    /* ---------------- 7. night, the map, the demos, the switch-off guard ---------------- */
    {
        now = Date.UTC(2027, 1, 11, 11, 0);
        const place = { offset: () => 60, place: () => ({ lat: 48, lon: 10 }), source: () => 'car', carNow: () => null, mismatch: () => null, onChange: () => () => {} };
        const E = await engine({ clock: place, values: { c_hudLayout: 'gt3', c_nightDim: 'auto' }, files: { 'ribbon.json': '{' } }), h = E.h;
        await E.pick('ribbon');
        const day = h.nightOn, n = E.builds.length;
        now = Date.UTC(2027, 1, 11, 20, 0);
        await clock.tick(200000);
        ok(day === false && h.nightOn === true && drawn(h, 'gt3') && h.themeName === 'gt3' && J(E.builds.slice(n)) === J(['gt3']), '7 night falls: GT3 built once in its night colours, Ribbon not tried', J([day, h.nightOn, h.themeName, E.builds.slice(n)]));
        E.stop();
        now = Date.UTC(2027, 1, 12, 11, 0);
    }
    {
        // the map: from a theme with a window to a stand-in without one, and the other way
        const noMap = JSON.parse(J(sample()));
        noMap.widgets[0].holeWhen = undefined;
        const E = await engine({ values: { c_hudLayout: 'minimal' }, files: { 'ribbon.json': STAGES['the first tick: a text'].body, 'track.json': noMap } }), h = E.h;
        const min = [h.mapLayout, h.hostKey, h.waze.wanted, hostsOf(h)];
        await E.pick('ribbon');
        ok(drawn(h, 'minimal') && J([h.mapLayout, h.hostKey, h.waze.wanted, hostsOf(h)]) === J(min), '7 the map: Ribbon had its window for a moment; Minimal\'s own state after it', J([min, h.mapLayout, h.hostKey, h.waze.wanted, hostsOf(h)]));
        E.stop();
        const F = await engine({ values: { c_hudLayout: 'ribbon' }, files: { 'ribbon.json': STAGES['the first tick: a text'].body, 'track.json': noMap } }), f = F.h;
        ok(drawn(f, 'track') && !f.mapLayout && f.hostKey === '' && f.waze.wanted === false && hostsOf(f) === 0, '7 ... a stand-in without a window: the hosting ended, the map not asked for', J([f.mapLayout, f.hostKey, f.waze.wanted, hostsOf(f)]));
        F.stop();
    }
    {
        const E = await engine({ values: { c_hudLayout: 'gt3' }, files: { 'ribbon.json': '{' } }), h = E.h;
        E.signals.feed(VI, 'statusGearboxDrive', { statusActualGearDrive: 'G0', statusActualStageDrive: 'P' });
        E.signals.feed(V2, 'statusCarSpeed2', { speedVehicleCentreOfGravity: 0 });
        await clock.tick(100);
        await E.pick('ribbon');
        const why = h.alertsDemoBlocked();
        const ad = h.playAlertsDemo(0);
        await clock.tick(3000);
        const up = [h.alertsDemoPlaying(), h.widgets.has('demo_tag'), h.activeName];
        h.stopAlertsDemo(); await clock.tick(300);
        const pd = h.playDemo();
        await clock.tick(3000);
        const dr = [h.demoPlaying(), h.activeName, !!h.fallback];
        // a theme that breaks at its first tick while the drive demo plays
        E.file('ribbon.json', STAGES['the first tick: a text'].body); await E.changed();
        const mid = [h.demoPlaying(), h.activeName, h.fallback && h.fallback.to, h.widgets.has('demo_tag')];
        h.stopDemo(); await clock.tick(300);
        ok(why === null && ad && J(up) === J([true, true, 'gt3']) && pd && J(dr) === J([true, 'gt3', true]) && J(mid) === J([true, 'gt3', 'gt3', true]) && drawn(h, 'gt3') && h.fallback,
            '7 both demos play on the stand-in with their DEMO tag; one that breaks meanwhile does not stop the drive', J([why, ad, up, pd, dr, mid, h.activeName]));
        E.stop();
    }
    {
        // the car switches off (state 8: layers up stay, no new ones) between the build and its first tick
        const E = await engine({ values: { c_hudLayout: 'gt3' }, files: { 'ribbon.json': STAGES['the first tick: a text'].body } }), h = E.h;
        E.store.set('c_hudLayout', 'ribbon');
        const hold = h.vstate.hold, drop = h.vstate.drop;
        h.vstate.hold = () => true; h.vstate.drop = () => false;
        await clock.tick(300);
        const held = [h.activeName, empty(h), h.vehHeld];
        h.vstate.hold = hold; h.vstate.drop = drop;
        h._vehicleState(); await clock.tick(200);
        ok(J(held) === J(['off', true, true]) && drawn(h, 'gt3') && h.fallback && E.builds.filter((x) => x === 'ribbon').length === 1, '7 the car switching off at that moment: nothing new until it is on, then GT3', J([held, h.activeName, E.builds]));
        E.stop();
    }

    /* ---------------- 8. what does not replace a theme ---------------- */
    {
        const E = await engine(), h = E.h, up = h._update;
        h._update = function (x, t, f) { if (x.w.id === 'speed_hero') throw new Error('later'); return up.call(this, x, t, f); };
        await clock.tick(500);
        ok(drawn(h, 'track') && !h.fallback && E.logs.some((l) => /hud widget speed_hero: Error: later/.test(l)), '8 a throw after the first tick: logged, the theme stays (as before)', J([h.activeName, h.fallback]));
        h._update = function (x, t, f) { if (x.w.type === 'nav' || x.w.id === 'demo_tag') throw new Error('outside'); return up.call(this, x, t, f); };
        await E.pick('gt3'); await E.pick('track');
        ok(drawn(h, 'track') && !h.fallback && E.logs.some((l) => /hud widget demo_tag: Error: outside/.test(l)), '8 the directions and the DEMO tag throwing: the theme stays', J([h.activeName, h.fallback]));
        E.stop();
    }

    /* ---------------- 9. the Map theme with a part missing or broken (0.39.0) ---------------- */
    {
        const own = JSON.parse(fs.readFileSync(path.join(APP, 'panel', 'layouts', 'bigmap.json'), 'utf8'));
        const other = (fn) => { const l = JSON.parse(J(own)); fn(l, l.widgets.find((w) => w.type === 'rim')); return l; };
        const parts = {
            'the file cut short': ['{ "schemaVersion": 2, "name"', /bigmap\.json is not valid JSON/],
            'the line round the map gone': [other((l, r) => { delete r.line; }), /needs "line"/],
            'the line with a corner that does not fit': [other((l, r) => { r.line[1][2] = 5000; }), /rim: corner 1 does not fit/],
            'the speed scale gone': [other((l, r) => { r.speed = {}; }), /./],
            'the map\'s window outside the phone\'s picture': [other((l, r) => { r.holePart = [0, 200, 1088, 364]; }), /"holePart" must be/],
        };
        // each of the fonts of its numbers, its speed, its gear and its small print, missing
        ['s_speed@38', 's_speed@92', 's_gear@66', 'k_label', 'c_val@46'].forEach((f) => { parts['its font ' + f + ' missing'] = [other((l) => { l.widgets.filter((w) => w.font === f).forEach((w) => { w.font = 'gone_' + f; }); }), new RegExp('font "gone_' + f.split('@')[0] + '"')]; });
        for (const what of Object.keys(parts)) {
            // no other theme can stand in: Minimal; then with one that drew before: that one
            const E = await engine({ values: { c_hudLayout: 'bigmap' }, files: { 'bigmap.json': parts[what][0], 'track.json': '{' } }), h = E.h, first = h.fallback;
            await clock.tick(300);
            const min = [drawn(h, 'minimal'), first && first.from, first && first.to, J(E.builds), E.store.values.c_hudLayout];
            const why = first ? first.why : '';
            await E.pick('gt3'); await E.pick('bigmap');
            ok(J(min) === J([true, 'bigmap', 'minimal', J(['bigmap', 'track', 'minimal']), 'bigmap']) && parts[what][1].test(why) && drawn(h, 'gt3') && h.fallback.from === 'bigmap' && E.left.every((l) => l === ''),
                '9 Map, ' + what + ': Minimal at once (Track broken too), the last that drew when there is one; the choice stays', J([min, why, h.activeName, E.left]).slice(0, 300));
            E.stop();
        }
    }

    /* ---------------- 10. the Map theme without a map ---------------- */
    {
        // no status file: the map engine is not installed (or too old to write one); then an engine with no phone; then a map
        const file = process.env.WAZE_STATUS, say = async (o) => { if (o) fs.writeFileSync(file, J(o)); else try { fs.unlinkSync(file); } catch (e) { /* none */ } await clock.tick(8000); };
        const words = (h) => { const x = h.widgets.get('no_map'); return !!x && h._shownNow(x.w); };
        const hole = (h) => { const x = h.widgets.get('rim'), u = told(x, 'u_hole'); return u ? Number(u.v.split(' ')[2]) : null; };
        const E = await engine({ values: { c_hudLayout: 'bigmap' } }), h = E.h, seen = [];
        await say(null); seen.push([drawn(h, 'bigmap'), h.setting('mapUp'), words(h), hole(h)]);
        await say({ app: 'waze-on-cluster', state: 'idle' }); seen.push([drawn(h, 'bigmap'), h.setting('mapUp'), words(h), hole(h)]);
        await say({}); seen.push([drawn(h, 'bigmap'), h.setting('mapUp'), words(h), hole(h)]);
        ok(J(seen) === J([[true, false, true, 0], [true, false, true, 0], [true, false, true, 0]]) && !h.fallback && !h.problem && !errorsOf(E).length,
            '10 Map with no map engine, with one that has no phone, with a status of another version: the scales, a dark middle and its words; no error', J([seen, errorsOf(E)]).slice(0, 300));
        E.store.set('c_mapInTheme', false); await clock.tick(300);
        ok(drawn(h, 'bigmap') && !h.widgets.has('no_map') && hostsOf(h) === 0 && !h.waze.wanted && hole(h) === 0, '10 ... the map off in the themes: the same without the words, no window asked for', J([h.widgets.has('no_map'), hostsOf(h), h.waze.wanted, hole(h)]));
        const offWords = ['map_off', 'map_off2'].map((id) => { const x = h.widgets.get(id); return x ? x.w.text : ''; });
        ok(offWords[0] === 'Карта в темах выключена' && /плитка «Карта»/.test(offWords[1]), '10 ... and says that it is off, and where to turn it on', J(offWords));
        await say(null);
        E.stop();
    }

    /* ---------------- 10b. Map's window is most of the cluster: open only while the map is really in it (waze.js strict()) ---------------- */
    {
        const file = process.env.WAZE_STATUS, SHOWS = { app: 'waze-on-cluster', state: 'showing', target: 'map', cluster: 1 };
        let frames = 0;
        const line = (o) => { fs.writeFileSync(file, J(Object.assign({ page: 'frame ' + (++frames) }, SHOWS, o))); fs.utimesSync(file, Date.now() / 1000, Date.now() / 1000); };
        const gone = () => { try { fs.unlinkSync(file); } catch (e) { /* none */ } };
        const hosting = (h, state) => h.clients[h.hostCi]._event({ ev: 'hosting', target: 'map', into: 'panel', state, reason: state === 'live' ? '' : 'its layers are hidden', by: '' });
        const hosted = (h, into) => h.client._event({ ev: 'host', target: 'map', into, shown: 1, x: 0, y: 0, w: 1, h: 1 });
        const hole = (h) => { const w = h.shown.find((x) => x.holeWhen === 'mapUp' && Array.isArray(x.hole)), x = w && h.widgets.get(w.id), u = told(x, 'u_hole'); return u ? Number(u.v.split(' ')[2]) : null; };
        // the clock is made up, the disk is not: its three reads in a row (waze.js quick, _poll) are waited for at every step
        const disk = async () => { for (let i = 0; i < 4; i++) await new Promise((r) => fs.stat(file, () => fs.readFile(file, () => setImmediate(r)))); };
        const until = async (fn, max) => { let t = 0; while (t < max && !fn()) { await clock.tick(20); await disk(); t += 20; } return fn() ? t : null; };
        /** The map in the window of h's theme: our host live, the render's line says so, a new line each second for 4 s. */
        const up = async (h) => { hosting(h, 'live'); hosted(h, 'panel'); for (let i = 0; i < 4; i++) { line({ hosted: 1 }); await clock.tick(1000); } return hole(h) > 0; };
        gone();
        const E = await engine({ values: { c_hudLayout: 'bigmap' } }), h = E.h, t = {}, was = [];
        const lost = async (what, fn, max) => { if (!(await up(h))) was.push(what); await fn(); t[what] = await until(() => hole(h) === 0, max || 12000); };
        await lost('our host not live', async () => hosting(h, 'waiting'));
        await lost('the map on its own slot', async () => hosted(h, ''));
        await lost('a line without "hosted"', async () => line({}));
        await lost('a line "idle"', async () => line({ state: 'idle' }));
        await lost('the render ended', async () => gone());
        ok(!was.length && t['our host not live'] <= 100 && t['the map on its own slot'] <= 100 && t['a line without "hosted"'] <= 340 && t['a line "idle"'] <= 340 && t['the render ended'] <= 340,
            '10b Map, the map lost: the window shut within 100 ms of cluster-render\'s word, 0.34 s of the render\'s', J([was, t]));
        // a phone's picture that stands still (at a light): its line stays as it is, the window too; a render that hangs: 10 s, as anywhere
        await up(h); await clock.tick(7000);
        const still = hole(h) > 0, hung = await until(() => hole(h) === 0, 6000);
        ok(still && hung !== null && hung <= 3200, '10b ... a line that stands: still open after 7 s, shut 10 s after it', J([still, hung]));
        // redrawn with the map in it: shut in the first frame, open again without a new line, no words in between
        await up(h);
        const said = []; h._rebuild(); const first = hole(h);
        hosting(h, 'live'); hosted(h, 'panel');
        const back = await until(() => { const x = h.widgets.get('no_map'); if (x && h._shownNow(x.w)) said.push(1); return hole(h) > 0; }, 8000);
        ok(first === 0 && back !== null && back > 500 && back <= 3600 && !said.length, '10b ... redrawn: shut at once, open again by itself on the same line, «Карта ждёт телефон» not said', J([first, back, said.length]));
        // from another theme with its window open: nothing through Map's window before the map is in it
        for (const from of ['mview', 'gt3']) {
            await E.pick(from); await up(h);
            const open0 = hole(h) > 0, seen = [];
            E.store.set('c_hudLayout', 'bigmap');
            const n = 60;
            for (let i = 0; i < n; i++) { await clock.tick(20); if (h.activeName === 'bigmap') seen.push(hole(h)); }
            line({ hosted: 1 }); hosted(h, ''); await clock.tick(60); seen.push(hole(h));             // the old window's last line and its end
            await clock.tick(400); seen.push(hole(h));
            hosting(h, 'live'); await clock.tick(200); seen.push(hole(h));                                // our host live, the map not told to be there
            line({}); await clock.tick(1100); seen.push(hole(h));
            const shut = seen.length > 40 && seen.every((q) => q === 0);
            ok(open0 && shut && await up(h), '10b ' + from + ' to Map with the map up: shut until a line of now says the map is in it', J([open0, seen.filter((q) => q !== 0).length, seen.length]));
        }
        // the other themes' small windows keep their 8 s
        await E.pick('gt3'); await up(h);
        const keep = []; for (let i = 0; i < 10; i++) { line({}); await clock.tick(1000); keep.push(hole(h) > 0 ? 1 : 0); }
        ok(keep.slice(0, 7).every((q) => q === 1) && keep[9] === 0, '10b GT3\'s window: open for 8 s after the map left it, as before', J(keep));
        // the speed and the gear with the map and without it
        await E.pick('bigmap');
        const figures = () => ['speed', 'gear'].every((id) => { const x = h.widgets.get(id); return !!x && x.w.showWhen === undefined && h._shownNow(x.w) && (!x.c || !x.c.layers.get(x.ref) || x.c.layers.get(x.ref).hidden !== true); });
        const f0 = figures(), f1 = await up(h) && figures();
        ok(f0 && f1 && !errorsOf(E).length, '10b the speed and the gear drawn with the map and without it', J([f0, f1, errorsOf(E)]));
        gone(); E.stop();
    }

    /* ---------------- 10c. cluster-render can't draw Map's one big layer ---------------- */
    {
        for (const [how, op] of [['refused', 'layer'], ['refused', 'effect'], ['error']]) {
            const E = await engine({ values: { c_hudLayout: 'gt3' } }), h = E.h;
            await E.pick('bigmap');
            const x = h.widgets.get('rim'), c = h.clients[x.ci];
            if (how === 'refused') c._event({ ev: 'error', op, ref: x.ref, reason: 'the shader does not compile' });
            else c._event({ ev: 'layer', ref: x.ref, state: 'error', reason: 'the shader does not compile' });
            await clock.tick(200);
            const st = h.fallback;
            ok(drawn(h, 'gt3') && st && st.from === 'bigmap' && /can't draw its "rim"/.test(st.why) && E.store.values.c_hudLayout === 'bigmap' && E.builds.filter((n) => n === 'bigmap').length === 1,
                '10c Map\'s ring ' + how + (op ? ' (' + op + ')' : '') + ' by cluster-render: the last theme that drew, not a map without scales; the choice stays', J([h.activeName, st, E.builds]).slice(0, 300));
            // a small part refused: as before, only said
            const g = h.widgets.get(Array.from(h.widgets.keys()).find((id) => h.widgets.get(id).w.type !== 'rim'));
            h.clients[g.ci]._event({ ev: 'error', op: op || 'effect', ref: g.ref, reason: 'x' }); await clock.tick(200);
            ok(drawn(h, 'gt3'), '10c ... another layer refused (' + how + '): the theme stays', h.activeName);
            E.stop();
        }
    }

    /* ---------------- 10d. Map on a car with the driver camera (visible.js CAMERA) ---------------- */
    {
        const C = require(path.join(SHARED, 'visible.js')).CAMERA;
        const pad = (w) => (w.shadow ? 2 * w.shadow.r : 0);      // 0.45.0: a text's shadow may lie under it, its letters not
        const under = (h) => h.shown.filter((w) => w.type !== 'rim' && w.x + pad(w) < C[2] && C[0] < w.x + w.w - pad(w) && w.y + pad(w) < C[3]).map((w) => w.id);
        const E = await engine({ values: { c_hudLayout: 'bigmap', c_cameraNotch: true } }), h = E.h, L = h.shown.find((w) => w.id === 'lights');
        const F = await engine({ values: { c_hudLayout: 'bigmap' } }), l = F.h.shown.find((w) => w.id === 'lights');
        ok(!under(h).length && L.y >= C[3] && J(under(F.h)) === J(['lights']) && l.y < L.y && J(h._wings(L)) === J(F.h._wings(l)),
            '10d Map with the room for the driver camera: the shift lights under it, all of them seen; without: at the top', J([under(h), under(F.h), L.y, l.y]));
        E.stop(); F.stop();
    }

    /* ---------------- 11. the test over BMW's dials (calibration.js DialsTest) ---------------- */
    {
        const park = async (E) => {
            E.signals.feed(VI, 'statusGearboxDrive', { statusActualGearDrive: 'G0', statusActualStageDrive: 'P' });
            E.signals.feed(V2, 'statusCarSpeed2', { speedVehicleCentreOfGravity: 0 });
            E.signals.feed(CDS, 'statusEngineSpeed2', { actualValueRPMEngineCrankshaft: 800 * 4 });
            await clock.tick(100);
        };
        /** ms on, parked with the engine on: the revs keep coming. */
        const idle = async (E, ms, rpm) => { for (let t = 0; t < ms; t += 500) { E.signals.feed(CDS, 'statusEngineSpeed2', { actualValueRPMEngineCrankshaft: (rpm || 800) * 4 }); await clock.tick(500); } };
        const CC = 'de.bmw.infotainment.KombiIF', cc = (n) => ({ numberCheckControlMessage1: n, numberCheckControlMessage2: 0, numberCheckControlMessage3: 0 });
        const sentCuts = (h) => J(Array.from(h.client.cutouts.values()).map((m) => [m.target, m.id, m.x, m.y, m.w, m.h]));
        const look = (h, id) => { const x = h.widgets.get(id), l = x && x.c.layers.get(x.ref); return l ? l.opts || l.msg || l : null; };
        const gone = (h, theme) => !h.dials.on && drawn(h, theme) && h.client.cutouts.size === 0 && !h.widgets.has('b_mask');
        const DIALS = 'bmwdials';
        const fresh = async (o) => { const E = await engine(Object.assign({ values: { c_hudLayout: 'gt3' } }, o)); await park(E); E.store.sets.length = 0; return E; };

        const E = await fresh(), h = E.h, saved = J(E.store.values), before = fs.readdirSync(E.dir).sort().join();
        const sent = [], raw = h.client._send;
        h.client._send = function (m) { if (m.op === 'cutout') sent.push([m.id, m.w || 0]); return raw.apply(this, arguments); };
        const on = h.dials.start(); await clock.tick(200);
        const kinds = Array.from(h.widgets.values()).map((x) => x.w.id).sort();
        ok(on && drawn(h, DIALS) && layerCount(h) === 8 && J(kinds) === J(['a', 'a_name', 'b', 'b_mask', 'b_name', 'c', 'c_alpha', 'c_mask', 'c_name', 'd', 'd_name']) && hostsOf(h) === 0 && !h.widgets.has('demo_tag'),
            '11 parked: four stripes, three masks and one sheet of letters on one connection, no DEMO tag, no fill over the cluster', J([on, h.activeName, layerCount(h), kinds]));
        ok(sentCuts(h) === J([['panel', 0, 40, 490, 200, 120], ['panel', 1, 240, 490, 100, 60]]) && J(sent) === J([[0, 200], [1, 100]]), '11 ... stripe D\'s two cut-outs, once each', J([sentCuts(h), sent]));
        const m = look(h, 'b_mask'), a = look(h, 'c_alpha'), plain = look(h, 'b');
        ok(m && m.blend_src === 'zero' && m.blend_dst === 'src_alpha' && m.blend_src_alpha === 'zero' && m.blend_dst_alpha === 'src_alpha' && a.blend_dst === 'one' && a.blend_dst_alpha === 'src_alpha' && plain.blend_src === undefined && !m.exclusive,
            '11 ... the masks multiply what is under them by their alpha (C\'s lower half: the alpha only), the stripes blend as any layer', J([m, a]).slice(0, 300));
        ok(J(E.store.values) === saved && !E.store.sets.length && fs.readdirSync(E.dir).sort().join() === before, '11 ... nothing saved: no setting touched, no file in data/', J([E.store.sets, fs.readdirSync(E.dir)]));
        await idle(E, 130000);
        ok(h.dials.on && drawn(h, DIALS), '11 ... two minutes on, parked: still there');
        h.dials.stop('the view closed'); await clock.tick(120);
        ok(gone(h, 'gt3') && J(sent.slice(2)) === J([[0, 0], [1, 0]]) && E.logs.some((l) => /dials test: on \(cluster-render id7, render_state 1, cutout 1\)/.test(l)) && E.logs.some((l) => /dials test: off \(the view closed\)/.test(l)),
            '11 the view closed: its layers and both cut-outs gone, GT3 again; the log says when and what the renderer takes', J([h.activeName, sent, E.logs.filter((l) => /dials/.test(l))]));

        // every other way it ends
        const ends = {
            '5 km/h': async () => { E.signals.feed(V2, 'statusCarSpeed2', { speedVehicleCentreOfGravity: 5 * 64 }); },
            'the lever out of P': async () => { E.signals.feed(VI, 'statusGearboxDrive', { statusActualGearDrive: 'G1', statusActualStageDrive: 'D' }); },
            'another app takes the screen': async () => { h.claimBy = 'other'; },
            'the car switching off': async () => { h.vstate.hold = () => true; },
            'a warning of BMW': async () => { h.alerts.ccShow.push(15); },
            'an open door, as the car sends it': async () => { E.signals.feed(CC, 'statusMenuCCMessage', cc(0)); await clock.tick(50); E.signals.feed(CC, 'statusMenuCCMessage', cc(15)); },
            'the revs of a car being driven': async () => { E.signals.feed(CDS, 'statusEngineSpeed2', { actualValueRPMEngineCrankshaft: 3000 * 4 }); },
            'a warning with BMW\'s warnings off in the themes': async () => { E.store.set('c_bmwAlerts', false); await clock.tick(100); h.dials.start(); await clock.tick(100); if (!h.dials.on) throw new Error('not on'); h.alerts.ccShow.push(15); },
        };
        const hold = h.vstate.hold, bad = [];
        for (const what of Object.keys(ends)) {
            await park(E); await clock.tick(1000);
            const ok1 = h.dials.start(); await clock.tick(100);
            const up = h.activeName;
            await ends[what](); await clock.tick(120);
            const down = [h.dials.on, h.client.cutouts.size, h.widgets.has('b_mask'), h.activeName];
            const again = h.dials.start();
            h.claimBy = null; h.vstate.hold = hold; if (/door/.test(what)) E.signals.feed(CC, 'statusMenuCCMessage', cc(0)); h.alerts.ccShow.length = 0;
            await park(E); await clock.tick(300);
            if (h.vehPending || h.vehHeld) { h._vehicleState(); await clock.tick(200); }
            h._rebuild(); await clock.tick(100);
            if (!ok1 || up !== DIALS || down[0] || down[1] || down[2] || down[3] === DIALS || again || !gone(h, 'gt3')) bad.push(what + ' ' + J([ok1, up, down, again, h.activeName, h.dials.last]));
        }
        ok(!bad.length, '11 it ends within 0.12 s and does not start again at 5 km/h, out of P, when another app takes the screen, as the car switches off, on a warning of BMW (their setting off too); then GT3', bad.join('; ').slice(0, 500));
        E.store.set('c_bmwAlerts', true); await clock.tick(100);
        h.dials.start(); await clock.tick(100);
        const was = h.activeName;
        await E.pick('dyno');
        ok(was === DIALS && gone(h, 'dyno'), '11 a theme picked: that theme', J([was, h.activeName, h.dials.last]));

        // the connection to cluster-render lost, on it and on another one of ours
        h.dials.start(); await clock.tick(100);
        h.client.ready = false; h.client.emit('disconnected');
        const cut = [h.dials.on, h.client.cutouts.size, layerCount(h)];
        hello(h.client); h.client.ready = true; h.client.emit('ready'); await clock.tick(200);
        ok(J(cut) === J([false, 0, 0]) && gone(h, 'dyno'), '11 the link lost: over at once, nothing kept to be sent at the next hello; back on the link: the theme', J([cut, h.activeName]));
        E.stop();

        // forgotten, or the car's signals gone (the last lever P and 0 km/h say nothing of now)
        {
            const T = await fresh(), k = T.h, on1 = k.dials.start(); await idle(T, 290000);
            const at290 = k.dials.on; await idle(T, 11000);
            const a = [on1, at290, k.dials.on, k.dials.last];
            const on2 = k.dials.start(); await clock.tick(4000);
            const at4 = k.dials.on; await clock.tick(1500);
            a.push(on2, at4, k.dials.on, k.dials.last, k.dials.start(), k.dials.last);
            await park(T); a.push(k.dials.start()); k.dials.stop('x'); await clock.tick(100);
            ok(J(a) === J([true, true, false, 'time', true, true, false, 'silent', false, 'silent', true]) && gone(k, 'gt3'), '11 over by itself after 5 minutes; 5 s after the last speed and revs from the car, and not on again until they come', J(a));
            T.stop();
        }

        // not parked, no data from the car, no link: refused
        const F = await engine({ values: { c_hudLayout: 'gt3' } }), f = F.h;
        const no = [f.dials.start(), f.dials.last];
        F.signals.feed(VI, 'statusGearboxDrive', { statusActualGearDrive: 'G1', statusActualStageDrive: 'D' }); await clock.tick(50);
        no.push(f.dials.start(), f.dials.last);
        await park(F); f.client.ready = false; no.push(f.dials.start(), f.dials.last); f.client.ready = true;
        ok(J(no) === J([false, 'notP', false, 'notP', false, 'off']) && drawn(f, 'gt3'), '11 refused with nothing from the car, in D, without the link', J(no));
        // over a calibration, the switch off, BMW's own: the test shows, and what was there comes back
        const back = [];
        for (const v of ['grid', 'off']) { await F.pick(v); await park(F); const s1 = f.dials.start(); await clock.tick(100); const up = f.activeName; f.dials.stop('x'); await clock.tick(100); back.push([v, s1, up, f.activeName]); }
        ok(J(back) === J([['grid', true, DIALS, 'grid'], ['off', true, DIALS, 'off']]), '11 over a calibration and over BMW\'s own cluster: each comes back', J(back));
        F.stop();
        // a saved or hand-written name does not start it
        const S = await engine({ values: { c_hudLayout: DIALS } });
        ok(S.h.activeName === 'track' && !S.h.dials.on && !S.builds.some((n) => n === DIALS), '11 its name in the settings file: no value there, the default theme, at the start too', J([S.h.activeName, S.builds]));
        S.stop();
        // broken: nothing in its place
        const B = await fresh({ files: { 'bmwdials.json': '{' } }), b = B.h, r = b.dials.start(); await clock.tick(100);
        ok(r === false && b.dials.last === 'broken' && gone(b, 'gt3') && !b.fallback, '11 its file broken: refused, the theme again', J([r, b.dials.last, b.activeName, b.problem]));
        B.stop();

        // an older cluster-render: what it can't take is not sent, the letter says so
        for (const old of [{ cutout: 0, render_state: 0 }, { render_state: 0 }, { cutout: 0 }]) {
            HELLO = old;
            const O = await fresh(), q = O.h, s2 = q.dials.start(); await clock.tick(100);
            const ids = Array.from(q.widgets.keys()), masks = ids.filter((x) => /_(mask|alpha)$/.test(x)).length, not = ids.filter((x) => /_no$/.test(x)).join();
            const wantMasks = old.render_state === 0 ? 0 : 3, wantNo = (old.render_state === 0 ? ['b_no', 'c_no'] : []).concat(old.cutout === 0 ? ['d_no'] : []).join();
            ok(s2 && masks === wantMasks && not === wantNo && q.client.cutouts.size === (old.cutout === 0 ? 0 : 2), '11 a cluster-render without ' + Object.keys(old).join(' and ') + ': not sent, "no" beside ' + wantNo, J([s2, ids]));
            O.stop();
        }
        HELLO = {};
        // the HUD's engine has none
        const H = await engine({ hud: true });
        ok(H.h.dials === null, '11 the HUD: no such test');
        H.stop();
    }

    /* ---- 12. slots.json and hud_size.json: the power goes in the middle of a write (0.45.3) ---- */
    {
        // what the flash holds under `name` halfway through every write, and in which order the disk was asked
        const spy = (name) => {
            const w = fs.writeFileSync, sy = fs.fsyncSync, mv = fs.renameSync, S = { halves: [], order: [] };
            fs.writeFileSync = function (p, d) {
                if (typeof p !== 'string' || path.basename(p).indexOf(name) !== 0) return w.apply(fs, arguments);
                w.call(fs, p, String(d).slice(0, String(d).length >> 1));
                const real = path.join(path.dirname(p), name);
                S.halves.push(fs.existsSync(real) ? fs.readFileSync(real, 'utf8') : null); S.order.push('write');
                return w.apply(fs, arguments);
            };
            fs.fsyncSync = function () { S.order.push('fsync'); return sy.apply(fs, arguments); };
            fs.renameSync = function (a, b) { if (path.basename(b) === name) S.order.push('rename'); return mv.apply(fs, arguments); };
            S.off = () => { fs.writeFileSync = w; fs.fsyncSync = sy; fs.renameSync = mv; };
            return S;
        };
        const read = (E, n) => { try { return fs.readFileSync(path.join(E.dir, n), 'utf8'); } catch (e) { return null; } };
        const picks = J({ drag: { x: 'oilTemp' }, sport: { y: 'coolant' } });
        const A = await engine({ data: { 'slots.json': picks } }), slot = A.h.slotsOf('track')[0].id;
        let s = spy('slots.json');
        A.h.setSlot('track', slot, 'coolant');
        s.off();
        ok(J(s.halves) === J([picks]) && J(s.order) === J(['write', 'fsync', 'rename']), '12 a readout picked, the power gone halfway: the picks of before are on the flash (tmp, fsync, rename)', J([s.halves, s.order]));
        A.stop();
        const A2 = await engine({ dir: A.dir });
        ok(A2.h.slotPicks.track[slot] === 'coolant' && A2.h.slotPicks.drag.x === 'oilTemp' && !read(A, 'slots.json.tmp'), '12 ... and the whole write: the new pick beside the old ones at the next start', J(A2.h.slotPicks));
        // a flash that takes no more: the old file whole, no tmp, one line, the pick shown for now
        const wr = fs.writeFileSync, held = read(A, 'slots.json');
        fs.writeFileSync = function (p) { if (/slots\.json/.test(String(p))) { fs.closeSync(fs.openSync(p, 'w')); throw Object.assign(new Error('ENOSPC: no space left on device, write'), { code: 'ENOSPC' }); } return wr.apply(fs, arguments); };
        try { A2.h.setSlot('track', slot, 'boost'); } finally { fs.writeFileSync = wr; }
        ok(read(A, 'slots.json') === held && !fs.existsSync(path.join(A.dir, 'slots.json.tmp')) && A2.logs.filter((l) => /^warn slots: cannot save/.test(l)).length === 1, '12 the flash full: the old picks stay in the file', J(read(A, 'slots.json')));
        A2.stop();

        // the HUD: cluster-render's first word is the old size, the real one comes seconds later, at every start
        const place = { h_hudX: -40, h_hudY: 10, h_hudScale: 90 }, MIDDLE = J([0, 0, 100]), HIS = J([-40, 10, 90]);
        const at = (E) => J([E.store.get('h_hudX'), E.store.get('h_hudY'), E.store.get('h_hudScale')]);
        const begin = async (o) => {
            HUD_SIZE = '800x480';
            const E = await engine(Object.assign({ hud: true, values: place }, o));
            HUD_SIZE = '480x240';
            E.h.clients.forEach((c) => hello(c));
            await clock.tick(3000);
            return E;
        };
        const seen = J({ seen: ['800x480', '480x240'], last: '480x240', reset: null });
        s = spy('hud_size.json');
        const H1 = await begin({ data: { 'hud_size.json': seen } });
        s.off();
        ok(s.order.indexOf('write') < 0 && read(H1, 'hud_size.json') === seen && at(H1) === HIS && J(H1.h.size) === J([480, 240]), '12 the HUD, an ordinary start: both sizes known, nothing written, the place stays', J([s.order, at(H1), H1.h.size]));
        H1.stop();
        // cut by 0.45.2 or before: there, and empty or half
        for (const torn of ['', seen.slice(0, 20)]) {
            const H2 = await begin({ data: { 'hud_size.json': torn } });
            const memo = JSON.parse(read(H2, 'hud_size.json') || '{}');
            ok(at(H2) === HIS && J(memo.seen) === J(['800x480', '480x240']) && memo.reset === null, '12 hud_size.json ' + (torn ? 'half' : 'empty') + ': the place stays, the sizes noted anew', J([at(H2), memo]));
            H2.stop();
        }
        // a real first time (no file): to the middle, once; the notes written whole
        s = spy('hud_size.json');
        const H3 = await begin({});
        s.off();
        ok(at(H3) === MIDDLE && J(s.order) === J(['write', 'fsync', 'rename', 'write', 'fsync', 'rename']) && s.halves[0] === null && J(JSON.parse(s.halves[1]).seen) === J(['800x480']) && !!JSON.parse(read(H3, 'hud_size.json')).reset,
            '12 a size never seen (no file): the HUD back to the middle, each note written beside and renamed', J([at(H3), s.halves, s.order]));
        H3.stop();
        const H4 = await begin({ dir: H3.dir });
        ok(at(H4) === HIS, '12 ... once: a place chosen after it stays at the next start', at(H4));
        H4.stop();
        HUD_SIZE = '480x240';
    }

    ok(!thrown.length, 'no timer threw', thrown.slice(0, 2).join(' | '));
    console.log(passed + ' ok, ' + failed + ' failed (' + ((process.uptime())).toFixed(1) + ' s)');
    process.exit(failed ? 1 : 0);
})().catch((e) => { console.log('FAIL ' + (e && e.stack || e)); process.exit(1); });
