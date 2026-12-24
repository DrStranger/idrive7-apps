'use strict';
/**
 * fallback_check.js - a layout that can't be drawn is replaced by a built-in one (0.38.0, shared/hud.js _standIns):
 *
 *   node tools/fallback_check.js [--verbose]
 *
 * The real engines (the cluster, the HUD), a stand-in cluster-render and a virtual clock, as tools/speed_check.js. The
 * broken layouts are files in the engine's own <data>/layouts/, one per stage: loading (not JSON, not there), checking
 * (an unknown widget), fitting to another HUD size, building (a throw in a sheet and on another connection), painting a
 * text, the first tick of an effect. BMW's own cluster ("off") is not rebuilt by the minute timer either. One line per
 * check ("ok", "FAIL"), exit 1 on any failure. Node 8 or later.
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
const hello = (c) => c._event({ ev: 'hello', proto: 1, backend: 'id7', targets: 'map:1088x480,panel:1920x720,hud:' + HUD_SIZE, repeat: 1, host_layers: 1, host_hide: 1, canvas: 1, values: 1, text: 1, cutout: 1 });
ClusterRender.prototype._open = function () {
    if (this.closed || this.sock) return;
    this.sock = fakeSock;
    this.connected = true;
    setImmediate(() => hello(this));
};
ClusterRender.prototype._write = function () {};

const CDS = 'de.bmw.infotainment.vehicle.CDS', V2 = 'de.bmw.infotainment.vehicle.Vehicle2', VI = 'de.bmw.infrastructure.VehicleInformation';
const VC = 'de.bmw.infrastructure.VehicleCondition', FES = 'de.bmw.infotainment.drivingexcitement.FES';

/** An engine as main.js makes it. o: { hud, values, files: { 'ribbon.json': text or object }, clock }. builds: the names built. */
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
    const dir = fs.mkdtempSync(path.join(TMP, 'data', 'e'));
    fs.mkdirSync(path.join(dir, 'layouts'));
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
        const names = (e) => (e.store.item(e.h.target === 'panel' ? 'c_hudLayout' : 'h_hudLayout').options || []).map((x) => x[0]).filter((n) => n !== 'off');
        const E = await engine({ values: { c_mapNight: 80 } }), bad = [];
        for (const n of names(E)) { E.builds.length = 0; await E.pick(n); if (!drawn(E.h, n) || E.h.fallback || J(E.builds) !== J([n]) || E.h.lastGood !== n) bad.push(n + ' ' + J([E.h.activeName, E.h.fallback, E.builds, leftover(E.h)])); }
        ok(names(E).length === 13 && !bad.length && !errorsOf(E).length, '1 the cluster\'s 13 themes: each built once, drawn as itself, no fallback, no error', bad.concat(errorsOf(E)).join('; ').slice(0, 400));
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

    ok(!thrown.length, 'no timer threw', thrown.slice(0, 2).join(' | '));
    console.log(passed + ' ok, ' + failed + ' failed (' + ((process.uptime())).toFixed(1) + ' s)');
    process.exit(failed ? 1 : 0);
})().catch((e) => { console.log('FAIL ' + (e && e.stack || e)); process.exit(1); });
