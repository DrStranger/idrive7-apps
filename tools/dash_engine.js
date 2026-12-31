'use strict';
/**
 * dash_engine.js - the real cluster engine (shared/hud.js) on a virtual clock with a stand-in cluster-render, for the checks of the own
 * dashboards (tools/dash_check.js). Every byte the engine would send is handed to `sent(client, bytes)`.
 *
 *   const { clock, engine, HudApp, APP_JSON } = require('./dash_engine')(root?);       // root: another tree of this repository
 *   const E = await engine({ values, dash, sent, night });      // values: settings over their defaults; dash: ctx.ownDash (hud.js); guard: ctx.guard
 *                                                              // (theme_guard.js); store: another engine's settings, for the two of one app
 *   await E.pick('u_abc123'); await clock.tick(1000); E.stop();
 *
 * The clock is virtual: Date.now, setTimeout, setInterval, process.hrtime and Math.random are the same in every run, so two runs of the same
 * thing send the same bytes. One root per process. Plain Node 8 (the car's 8.16.2) or later; writes only to a temporary folder.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const Module = require('module');

module.exports = function make(root) {
    const ROOT = root || path.resolve(__dirname, '..');
    const SHARED = path.join(ROOT, 'shared'), APP = path.join(ROOT, 'apps', 'cat_clusters'), KIT = path.join(ROOT, 'kit', 'runtime');

    /* ---------------- the clock ---------------- */
    const NOON = Date.UTC(2027, 1, 10, 11, 0);           // an ordinary winter noon: no holiday, day in central Europe
    let now = NOON, seed = 1, seq = 0;
    const real = { now: Date.now, setImmediate: global.setImmediate };
    const thrown = [], q = new Map();
    class Handle {
        constructor(id) { this.id = id; }
        ref() { return this; }
        unref() { return this; }
        hasRef() { return false; }
        [Symbol.toPrimitive]() { return this.id; }
    }
    const add = (fn, ms, args, every) => {
        if (typeof fn !== 'function') return new Handle(0);
        const id = ++seq, d = Math.max(1, (every && clock.light && Number(ms) < 200 ? 500 : Number(ms)) || 0);
        q.set(id, { at: now + d, ms: d, fn, args, every });
        return new Handle(id);
    };
    const clear = (h) => { if (h !== null && h !== undefined) q.delete(typeof h === 'object' ? h.id : Number(h)); };
    global.setTimeout = (fn, ms, ...a) => add(fn, ms, a, false);
    global.setInterval = (fn, ms, ...a) => add(fn, ms, a, true);
    global.clearTimeout = clear;
    global.clearInterval = clear;
    Date.now = () => now;
    Math.random = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
    process.hrtime = (prev) => {
        const ms = now - NOON + 1e8, s = Math.floor(ms / 1000), ns = Math.round((ms - s * 1000) * 1e6);
        if (!prev) return [s, ns];
        const d = ns - prev[1];
        return d < 0 ? [s - prev[0] - 1, d + 1e9] : [s - prev[0], d];
    };
    const flush = () => new Promise((res) => real.setImmediate(() => real.setImmediate(res)));
    const clock = {
        now: () => now,
        realNow: () => real.now.call(Date),
        thrown,
        /** Another moment (night), before an engine is made. */
        at(ms) { now = ms; },
        /** For weeks at a time (tools/theme_guard_life_check.js): what repeats faster than 5 times a second does it twice a second. */
        light: false,
        clearAll() { q.clear(); },
        /** How many timers wait. */
        pending: () => q.size,
        NOON,
        async tick(ms) {
            const end = now + (ms || 0);
            for (;;) {
                let best = null, bestId = 0;
                for (const [id, t] of q) if (t.at <= end && (!best || t.at < best.at || (t.at === best.at && id < bestId))) { best = t; bestId = id; }
                if (!best) break;
                now = Math.max(now, best.at);
                if (best.every) best.at = now + best.ms; else q.delete(bestId);
                try { best.fn.apply(null, best.args); } catch (e) { thrown.push('timer: ' + (e && e.stack || e)); }
            }
            now = end;
            await flush();
        },
    };

    /* ---------------- the car's module layout, a temporary data folder ---------------- */
    const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'dash_check-'));
    ['claims', 'screen', 'share', 'data'].forEach((d) => fs.mkdirSync(path.join(TMP, d)));
    Object.assign(process.env, {
        HUD_CLUSTER_SOCKET: path.join(TMP, 'render.sock'), MGU_RENDERD_SOCKET: path.join(TMP, 'no-renderd.sock'),
        WAZE_STATUS: path.join(TMP, 'waze.json'), WAZE_CTL: path.join(TMP, 'waze.sock'),
        MIRROR_STATUS: path.join(TMP, 'mirror.json'), MIRROR_CTL: path.join(TMP, 'mirror.sock'),
        MGU_HUD_CLAIMS: path.join(TMP, 'claims'), SCREEN_DIR: path.join(TMP, 'screen'), REDLINE_SHARE_DIR: path.join(TMP, 'share'),
    });
    fs.watch = () => ({ on() { return this; }, close() {} });
    // a file read in the background answers at once and in order: when the disk is ready must not decide what is sent
    ['stat', 'readFile', 'readdir'].forEach((k) => {
        const sync = fs[k + 'Sync'];
        fs[k] = (...a) => {
            const cb = a.pop();
            let r, err = null;
            try { r = sync.apply(fs, a); } catch (e) { err = e; }
            cb(err, r);
        };
    });
    // ... also one read by a descriptor (kit/runtime/plain_file.js readLater: open, fstat, read, close). Told by its flags, a number there: a
    // stream's ('r') has nobody listening yet when it opens, so it keeps the disk's own time
    const mine = new Set(), later = { open: fs.open, fstat: fs.fstat, read: fs.read, close: fs.close };
    Object.keys(later).forEach((k) => {
        const sync = fs[k + 'Sync'];
        fs[k] = function (...a) {
            if (k === 'open' ? typeof a[1] !== 'number' : !mine.has(a[0])) return later[k].apply(fs, a);
            const cb = a.pop();
            let r, err = null;
            if (k === 'close') mine.delete(a[0]);
            try { r = sync.apply(fs, a); } catch (e) { err = e; }
            if (k === 'open' && !err) mine.add(r);
            cb(err, r);
        };
    });
    const rmTree = (p) => {
        let st;
        try { st = fs.lstatSync(p); } catch (e) { return; }
        if (st.isDirectory()) { fs.readdirSync(p).forEach((f) => rmTree(path.join(p, f))); fs.rmdirSync(p); } else fs.unlinkSync(p);
    };
    process.on('exit', () => { try { rmTree(TMP); } catch (e) { /* gone */ } });
    const realResolve = Module._resolveFilename;
    Module._resolveFilename = function (req, parent, isMain, opts) {
        const m = /^\.\/kit\/(.+)$/.exec(req);
        if (m && parent && parent.filename && path.dirname(parent.filename) === SHARED) return realResolve.call(this, path.join(KIT, m[1]), parent, isMain, opts);
        return realResolve.call(this, req, parent, isMain, opts);
    };
    const pack = require(path.join(KIT, 'pack.js')), packOpen = pack.open;
    pack.open = (dir) => packOpen(path.dirname(dir) === SHARED ? path.join(APP, path.basename(dir)) : dir);

    /* ---------------- the stand-in kit: settings, signals, cluster-render ---------------- */
    const HudApp = require(path.join(SHARED, 'hud.js'));
    const SettingsView = require(path.join(SHARED, 'settings_view.js'));
    /** A table of main.js by its name, without running main.js. */
    const fromMain = (name) => {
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
    };
    const APP_JSON = JSON.parse(fs.readFileSync(path.join(APP, 'app.json'), 'utf8'));
    const ENGINES = fromMain('ENGINES'), SHARED_KEYS = fromMain('SHARED');
    class Store {
        constructor(schema, values) {
            this.byKey = new Map();
            this.values = {};
            this.listeners = [];
            schema.forEach((s) => { if (!this.byKey.has(s.key)) { this.byKey.set(s.key, s); this.values[s.key] = s.default; } });
            Object.assign(this.values, values);
        }
        get(k) { return this.values[k]; }
        set(k, v) { this.values[k] = v; this.listeners.forEach((fn) => fn(k, v)); }
        onChange(fn) { this.listeners.push(fn); }
        item(k) { return this.byKey.get(k); }
        display(k) { return String(this.values[k]); }
    }
    const fakeSignals = () => {
        const h = {}, none = () => Promise.reject(new Error('none'));
        return {
            watch(iface, inst, handlers) {
                Object.keys(handlers || {}).forEach((f) => { (h[iface + '.' + f] = h[iface + '.' + f] || []).push(handlers[f]); });
                return Promise.resolve({ iface, available: true, proxy: null, error: null, shutdown: () => Promise.resolve() });
            },
            feed(iface, field, v) { (h[iface + '.' + field] || []).forEach((fn) => fn(v)); },
            proxy: none, call: none, set: none, on: () => Promise.resolve(), onAvailable: () => Promise.resolve(), loadConfig() { throw new Error('none'); }, hasNative: () => false,
        };
    };
    const crc = require(path.join(SHARED, 'cluster_render_client.js')), ClusterRender = crc.ClusterRender || crc;
    const HELLO = { ev: 'hello', proto: 1, backend: 'id7', targets: 'map:1088x480,panel:1920x720,hud:480x240', repeat: 1, host_layers: 1, host_hide: 1, canvas: 1, values: 1, text: 1, cutout: 1, render_state: 1 };
    let sink = null, hello = null;
    ClusterRender.prototype._open = function () {
        if (this.closed || this.sock) return;
        this.sock = { write: (m) => { if (sink) sink(this, m); return true; }, destroy() {}, end() {}, on() {}, once() {}, removeAllListeners() {}, setNoDelay() {} };
        this.connected = true;
        real.setImmediate(() => this._event(Object.assign({}, HELLO, hello)));
    };

    /** The cluster engine as main.js makes it (see the top); hud: the HUD's instead. */
    async function engine(o) {
        o = o || {};
        const e = o.hud ? ENGINES.hud : ENGINES.cluster, p = e.prefix, base = { demo: 'off', holiday: 'off' };
        base[p + 'hudLayout'] = 'off'; base[p + 'on'] = true; base[p + 'byMode'] = false;
        if (!o.hud) base.c_mapInTheme = true;
        const store = o.store || new Store(APP_JSON.settings, Object.assign(base, o.values));
        const settings = new SettingsView(store, { prefix: p, own: e.own, shared: SHARED_KEYS });
        const all = APP_JSON.config || {}, config = {};
        Object.keys(all).forEach((k) => { if (!ENGINES[k]) config[k] = all[k]; });
        Object.assign(config, o.hud ? all.hud : all.cluster);
        const dir = fs.mkdtempSync(path.join(TMP, 'data', 'e'));
        fs.mkdirSync(path.join(dir, 'layouts'));
        const signals = fakeSignals(), logs = [], log = {};
        ['info', 'warn', 'error', 'debug'].forEach((l) => { log[l] = (...a) => logs.push(l + ' ' + a.join(' ')); });
        sink = o.sent || null;
        hello = o.hello || null;            // what cluster-render's hello says otherwise (another size of the HUD)
        const h = new HudApp({ log, settings, signals, spec: Object.assign({}, APP_JSON, { id: e.hello, config }), dataDir: dir, clock: o.clock || null, runs: null, ownDash: o.dash || null, guard: o.guard || null });
        if (o.guard) o.guard.attach(o.hud ? 'hud' : 'panel', h);
        if (h.drive) h.drive.uptime = () => (now - NOON) / 1000 + 1000;
        h.start();
        await clock.tick(400);
        return {
            h, store, signals, logs, dir,
            errors: () => logs.filter((l) => /^error /.test(l)),
            pick: async (v, ms) => { store.set(p + 'hudLayout', v); await clock.tick(ms === undefined ? 120 : ms); },
            set: async (k, v, ms) => { store.set(k, v); await clock.tick(ms === undefined ? 120 : ms); },
            /** Maps on cluster's map in the theme's window, or gone: as waze.js tells it. */
            map: async (on) => { if (h.waze) { h.waze._poll = () => {}; h.waze.up = on; } if (h.mapShown !== h.setting('mapUp')) { if (h.mapLive) h._mapLive(); else h._rebuild(); } await clock.tick(60); },
            media: async (title, artist) => { h.media = title ? { title, artist, elapsed: 30, total: 200, at: now, moved: now } : null; await clock.tick(60); },
            /** A BMW warning as the theme's own plate shows it, { head, title, sub, red }, or none. */
            warn: async (n, ms) => { h._boxNote = n ? () => n : HudApp.prototype._boxNote; await clock.tick(ms === undefined ? 200 : ms); },
            stop: () => { h.stop(); sink = null; },
        };
    }
    return { ROOT, SHARED, APP, clock, engine, HudApp, APP_JSON, Store, fromMain };
};
