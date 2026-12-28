'use strict';
/**
 * dials_check.js - the themes whose dials a shader draws (Sport, M, M view, Vector) and the car's drive modes (0.45.0):
 *
 *   node tools/dials_check.js [--verbose]
 *
 *   1  every colour a mode sends goes to a uniform its shader declares; what is not sent leaves the shader its own colour
 *   2  a theme's own look sends no colour of a mode's; COMFORT -> SPORT -> COMFORT and own -> every mode -> own leave the
 *      same uniforms (0, 0, 0 = never sent) without a layer made again
 *   3  the modes can be told apart: another colour each, the mode's own; the red zone the same in all of them
 *   4  the layouts: nothing of M's with the map runs into its neighbour, Vector's rev numbers are clear of the window,
 *      Vector writes a Russian song in Russian letters
 *
 * One line per check ("ok", "FAIL"), exit 1 on any failure. Node 8 or later; the real engine (shared/hud.js) with a stand-in
 * for cluster-render that keeps the uniforms it is sent. No car data in here.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const Module = require('module');

const ROOT = path.join(__dirname, '..'), SHARED = path.join(ROOT, 'shared'), APP = path.join(ROOT, 'apps', 'cat_clusters'), KIT = path.join(ROOT, 'kit', 'runtime');
const VERBOSE = process.argv.indexOf('--verbose') >= 0;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'dials_check-'));
['claims', 'screen', 'share', 'data'].forEach((d) => fs.mkdirSync(path.join(TMP, d)));
Object.assign(process.env, {
    HUD_CLUSTER_SOCKET: path.join(TMP, 'render.sock'), MGU_RENDERD_SOCKET: path.join(TMP, 'no-renderd.sock'),
    WAZE_STATUS: path.join(TMP, 'waze.json'), WAZE_CTL: path.join(TMP, 'waze.sock'),
    MIRROR_STATUS: path.join(TMP, 'mirror.json'), MIRROR_CTL: path.join(TMP, 'mirror.sock'),
    MGU_HUD_CLAIMS: path.join(TMP, 'claims'), SCREEN_DIR: path.join(TMP, 'screen'), REDLINE_SHARE_DIR: path.join(TMP, 'share'),
});
function rmTree(p) {
    let st;
    try { st = fs.lstatSync(p); } catch (e) { return; }
    if (st.isDirectory()) { fs.readdirSync(p).forEach((f) => rmTree(path.join(p, f))); fs.rmdirSync(p); } else fs.unlinkSync(p);
}
process.on('exit', () => { try { rmTree(TMP); } catch (e) { /* gone */ } });
const realResolve = Module._resolveFilename;
Module._resolveFilename = function (req, parent, isMain, opts) {
    const m = /^\.\/kit\/(.+)$/.exec(req);
    if (m && parent && parent.filename && path.dirname(parent.filename) === SHARED) return realResolve.call(this, path.join(KIT, m[1]), parent, isMain, opts);
    return realResolve.call(this, req, parent, isMain, opts);
};
const pack = require(path.join(KIT, 'pack.js')), packOpen = pack.open;
pack.open = (dir) => packOpen(path.dirname(dir) === SHARED ? path.join(APP, path.basename(dir)) : dir);

const FxParts = require(path.join(SHARED, 'fx_parts.js'));
const HudApp = require(path.join(SHARED, 'hud.js')), shaders = require(path.join(SHARED, 'shaders.js')), T = require(path.join(SHARED, 'hud_themes.js'));
const hudText = require(path.join(SHARED, 'hud_text.js'));
const { ClusterRender } = require(path.join(SHARED, 'cluster_render_client.js'));

let failed = 0, passed = 0;
const J = (v) => JSON.stringify(v), wait = (ms) => new Promise((res) => setTimeout(res, ms));
function ok(cond, what, why) {
    if (cond) { passed++; console.log('ok   ' + what + (VERBOSE && why ? ': ' + why : '')); } else { failed++; console.log('FAIL ' + what + (why ? ': ' + why : '')); }
}

/* ---------------- cluster-render's stand-in: every client's uniforms by layer ---------------- */

const HELLO = { ev: 'hello', proto: 1, backend: 'id7', targets: 'map:1088x480,panel:1920x720,hud:480x240', repeat: 1, host_edge: 1, preload: 1, others_fps: 1,
    render_state: 1, samplers: 1, host_layers: 1, canvas: 1, curves: 1, nodes: 1, draw: 1, instances: 1, cube: 1, values: 1, text: 1, over_order: 1, cutout: 1 };
const sock = { write() { return true; }, destroy() {}, end() {}, on() {}, once() {}, removeAllListeners() {}, setNoDelay() {} };
ClusterRender.prototype._open = function () {
    if (this.closed || this.sock) return;
    this.sock = sock; this.connected = true; this.glass = {};
    this._replay(false);
    setImmediate(() => this._event(Object.assign({}, HELLO)));
};
ClusterRender.prototype._write = function (b) {
    if (!this.sock || !this.connected || b[4] !== 0x4a) return;
    const m = JSON.parse(b.toString('utf8', 5));
    if (m.op === 'uniform') { const u = this.glass[m.ref] || (this.glass[m.ref] = {}); u[m.name] = String(m.v); }
};

function fromMain(name) {
    const src = fs.readFileSync(path.join(APP, 'main.js'), 'utf8'), m = new RegExp('const ' + name + ' = ([\\[{][\\s\\S]*?\\n?[\\]}]);').exec(src);
    return vm.runInNewContext('(' + m[1] + ')');
}
const APP_JSON = JSON.parse(fs.readFileSync(path.join(APP, 'app.json'), 'utf8'));
class Store {
    constructor(schema, values) {
        this.byKey = new Map(); this.values = {}; this.listeners = [];
        schema.forEach((s) => { if (!this.byKey.has(s.key)) this.byKey.set(s.key, s); this.values[s.key] = s.default; });
        Object.assign(this.values, values);
    }
    get(k) { return this.values[k]; }
    set(k, v) { this.values[k] = v; this.listeners.forEach((fn) => fn(k, v)); }
    onChange(fn) { this.listeners.push(fn); }
    item(k) { return this.byKey.get(k); }
    display(k) { return String(this.values[k]); }
}
const errors = [];
async function engine(theme) {
    const SettingsView = require(path.join(SHARED, 'settings_view.js')), all = APP_JSON.config || {}, config = {};
    const none = () => Promise.reject(new Error('none in this check')), E = fromMain('ENGINES');
    Object.keys(all).forEach((k) => { if (!E[k]) config[k] = all[k]; });
    Object.assign(config, all.cluster);
    const store = new Store(APP_JSON.settings, { c_hudLayout: theme, c_on: true, demo: 'off', c_nightDim: 'off', c_byMode: false }), log = {};
    ['info', 'warn', 'error', 'debug'].forEach((l) => { log[l] = (...a) => { if (l === 'error') errors.push(theme + ': ' + a.join(' ')); }; });
    const signals = { watch: (iface) => Promise.resolve({ iface, available: true, proxy: null, error: null, shutdown: () => Promise.resolve() }), proxy: none, call: none, set: none,
        on: () => Promise.resolve(), onAvailable: () => Promise.resolve(), loadConfig() { throw new Error('none'); }, hasNative: () => false };
    const app = new HudApp({ log, settings: new SettingsView(store, { prefix: E.cluster.prefix, own: E.cluster.own, shared: fromMain('SHARED') }), signals,
        spec: Object.assign({}, APP_JSON, { id: E.cluster.hello, config }), dataDir: fs.mkdtempSync(path.join(TMP, 'data', 'c')) });
    app.start();
    for (let i = 0; i < 100 && !(app.client && app.client.ready && app.widgets.size); i++) await wait(20);
    await wait(100);
    return app;
}

/* ---------------- what the four themes send ---------------- */

const DIALS = { sport: ['sdash'], m: ['mdash', 'mtach'], mview: ['mview'], vector: ['vdash'] };
const LOOK = ['u_needle', 'u_frame', 'u_left', 'u_right'];
const MODES = { comfort: ['comfort', null], adaptive: ['comfort', 'adaptive'], sport: ['sport', null], sportind: ['sport', 'individual'], sportplus: ['sport', 'plus'], eco: ['eco', null] };
/** What a widget's layers were sent, under the widget's own names: a dial is one layer or several small ones (shared/fx_parts.js). */
const toldTo = (x) => {
    const base = x.c.base || x.c, out = {};
    if (!x.parts) return base.glass[x.ref] || {};
    x.c.list.forEach((l) => { const g = base.glass[l.ref] || {}, back = {}; Object.keys(l.takes).forEach((k) => { back[l.takes[k]] = k; }); Object.keys(g).forEach((k) => { out[back[k] || k] = g[k]; }); });
    return out;
};
const sourcesOf = (w) => (FxParts.parts(w) || [{ fs: shaders[w.type] }]).map((p) => p.fs);
const declared = (src) => { const out = {}; src.replace(/^uniform\s+\w+\s+(\w+)/gm, (m, n) => { out[n] = true; return m; }); return out; };
const zero = (v) => /^0( 0)*$/.test(v);

(async () => {
    const SEEN = {};
    for (const name of Object.keys(DIALS)) {
        const app = await engine(name), rev = [];
        const xs = Array.from(app.widgets.values()).filter((x) => DIALS[name].indexOf(x.w.type) >= 0);
        /** The dials' uniforms now, by layer; a mode's colour that is back at 0, 0, 0 counts as never sent. */
        const state = () => xs.map((x) => {
            const u = toldTo(x), out = { type: x.w.type };
            Object.keys(u).sort().forEach((k) => { if (LOOK.indexOf(k) < 0 || !zero(u[k])) out[k] = u[k]; });
            return out;
        });
        const go = async (k) => { const m = MODES[k] || [null, null]; app._driveMode(m[0], m[1], 'check'); await wait(20); return state(); };
        const own = state(), S = {};
        ok(xs.length === (name === 'm' ? 3 : 1) && own.every((u) => Object.keys(u).length > 6), name + ': its dials are up and told their shape (' + own.map((u) => u.type + ' ' + (Object.keys(u).length - 1)).join(', ') + ')', J(own).slice(0, 200));
        const before = Array.from(app.widgets.values()).map((x) => x.ref), sentOwn = xs.map((x) => LOOK.filter((k) => toldTo(x)[k] !== undefined).join()).join('');
        ok(sentOwn === '', '2 ' + name + ': the theme\'s own look sends no colour of a mode\'s', sentOwn);
        for (const k of Object.keys(MODES)) { S[k] = await go(k); rev.push(k); }
        SEEN[name] = S;
        const undecl = [];
        xs.forEach((x) => { const src = sourcesOf(x.w); (x.parts || [x.ref]).forEach((r, i) => { const d = declared(src[i]); Object.keys((x.c.base || x.c).glass[r] || {}).forEach((k) => { if (!d[k]) undecl.push(x.w.type + ' part ' + (i + 1) + ' ' + k); }); }); });
        ok(!undecl.length, '1 ' + name + ': every uniform sent in ' + rev.length + ' modes is declared in its shader', undecl.join(', '));
        await go('comfort');
        const a = J(state()); await go('sport'); const b = J(state()); await go('comfort'); const c = J(state());
        ok(a === c && a !== b, '2 ' + name + ': COMFORT -> SPORT -> COMFORT leaves the same uniforms as before', a === b ? 'SPORT changed nothing' : 'before ' + a + '\n     after ' + c);
        const back = [];
        for (const k of Object.keys(MODES)) { await go(k); if (J(await go(null)) !== J(own)) back.push(k); }
        ok(!back.length, '2 ' + name + ': from every mode back to the theme\'s own look: as it was made', back.join(', '));
        const after = Array.from(app.widgets.values()).map((x) => x.ref);
        ok(before.length === after.length && before.every((r, i) => r === after[i]), '2 ' + name + ': all ' + before.length + ' widgets on the layers they had, no rebuild');
        app.stop();
        await wait(20);
    }

    /* ---- the modes apart ---- */
    const uni = (c) => c.slice(0, 3).map((v) => v / 255), near = (s, c) => { const v = String(s || '').split(' ').map(Number); return v.length === 3 && v.every((q, i) => Math.abs(q - uni(c)[i]) < 0.005); };
    const ACC = { sport: ['u_left', 'u_right'], m: ['u_needle', 'u_frame'], mview: ['u_needle', 'u_frame'], vector: ['u_needle', 'u_frame'] };
    Object.keys(DIALS).forEach((n) => {
        const S = SEEN[n], last = (k) => S[k][S[k].length - 1];
        const wrong = ['sport', 'sportplus', 'eco'].filter((k) => !ACC[n].every((u) => near(last(k)[u], T.MODE[k])));
        ok(!wrong.length, '3 ' + n + ': SPORT red, SPORT PLUS orange, ECO PRO blue (' + ACC[n].join(', ') + ')', wrong.map((k) => k + ' ' + J(ACC[n].map((u) => last(k)[u]))).join('; '));
        const look = (k) => J(S[k].map((u) => Object.assign({}, u, { u_segLit: null })));      // M's setup bars say what the car set
        ok(look('adaptive') === look('comfort') && look('sportind') === look('sport') && look('sport') !== look('comfort'), '3 ' + n + ': ADAPTIVE as COMFORT, SPORT INDIVIDUAL as SPORT');
        const zone = (k) => J(S[k].map((u) => [u.u_redFrom, u.u_orange, u.type === 'mtach' ? u.u_red : null]));
        ok(Object.keys(S).every((k) => zone(k) === zone('comfort')) && zone('comfort').indexOf('.') > 0, '3 ' + n + ': the red zone stands where it was in every mode', zone('comfort') + ' / ' + zone('eco'));
    });
    const grey = ['m', 'mview', 'vector'].filter((n) => { const u = SEEN[n].comfort[SEEN[n].comfort.length - 1], v = String(u.u_needle || '').split(' ').map(Number); return !(v.length === 3 && Math.min.apply(null, v) > 0.8 && Math.max.apply(null, v) - Math.min.apply(null, v) < 0.1); });
    ok(!grey.length, '3 the themes that are red by themselves have white needles in COMFORT', grey.join(', '));
    const dial = (n, type) => sourcesOf(JSON.parse(fs.readFileSync(path.join(APP, 'panel', 'layouts', n + '.json'), 'utf8')).widgets.find((w) => w.type === type));
    const looks = { sdash: dial('sport', 'sdash'), mdash: dial('m', 'mdash'), mtach: [shaders.mtach], mview: dial('mview', 'mview'), vdash: dial('vector', 'vdash') };
    const noPick = Object.keys(looks).filter((k) => !looks[k].some((src) => /uniform vec3 (u_needle|u_frame|u_left|u_right|u_look);/.test(src)) || !looks[k].filter((src) => /uniform vec3 (u_needle|u_frame|u_left|u_right|u_look);/.test(src)).every((src) => /vec3 pick\(vec3 own, vec3 look\) \{ return look\.r \+ look\.g \+ look\.b > 0\.0 \? look : own; \}|u_frame\.r \+ u_frame\.g \+ u_frame\.b > 0\.0 \? u_frame/.test(src)));
    ok(!noPick.length, '1 a colour that is not sent (0, 0, 0) is the shader\'s own in all five', noPick.join(', '));

    /* ---- the layouts ---- */
    const layout = (n) => JSON.parse(fs.readFileSync(path.join(APP, 'panel', 'layouts', n + '.json'), 'utf8')), by = (d, id) => d.widgets.find((w) => w.id === id);
    const P = hudText.of('panel');
    /** The ink's box of a text in its widget: [left, right, top, bottom of its cell]. */
    const ink = (w, s) => { const n = P.measure(s, w.font, w.spacing), x = w.align === 'right' ? w.x + w.w - n : w.align === 'center' ? w.x + (w.w - n) / 2 : w.x; return [x, x + n, w.y, w.y + P.loadFont(w.font).metrics.cellHeight]; };
    const apart = (a, b, gap) => a[1] + gap <= b[0] || b[1] + gap <= a[0] || a[3] <= b[2] || b[3] <= a[2];
    const M = layout('m'), bad = [];
    const rows = [1, 2, 3, 4].map((i) => [ink(by(M, 'ms' + i + '_head'), 'COOLANT'), ink(by(M, 'ms' + i), '0.60'), ink(by(M, 'ms' + i + '_unit'), 'BAR')]);
    const speed = [['speed', ink(by(M, 'mspeed'), '188')], ['unit', ink(by(M, 'mspeed_unit'), 'km/h')], ['mode', ink(by(M, 'mmode'), 'SPORT INDIVIDUAL')], ['gear', ink(by(M, 'mgear'), 'D4')]];
    const all = [].concat.apply([], rows.map((r, i) => r.map((b, j) => [i + 1 + ' ' + ['name', 'value', 'unit'][j], b]))).concat(speed);
    all.forEach((a, i) => all.slice(i + 1).forEach((b) => { if (!apart(a[1], b[1], 5)) bad.push(a[0] + ' / ' + b[0]); }));
    ok(!bad.length, '4 M with the map: names, values, units, the speed, its unit, the mode and the gear all clear of each other', bad.join(', '));
    const V = layout('vector'), left = Math.min.apply(null, by(V, 'vdash').segs.slice(0, 8).map((g) => Math.min(g[0], g[2])));
    const over = [0, 1, 2, 3, 4, 5, 6, 7, 8].filter((i) => ink(by(V, 'rpm' + i), String(i))[1] + 12 > left);
    ok(!over.length && by(V, 'vdash').hole[0] >= left, '4 Vector: the rev counter\'s numbers are clear of the window (from x ' + left + ')', over.join(', '));
    const songs = [['media_title', 'Дорога на юг'], ['media_artist', 'Ночной экспресс']].map((q) => [P.fold(q[1], by(V, q[0]).font), q[1]]);
    ok(songs.every((q) => q[0] === q[1]), '4 Vector: a Russian song in Russian letters', J(songs));
    ok(!errors.length, 'no error in the engine\'s log', errors.join('; '));
    console.log((failed ? 'FAIL ' : 'ok   ') + 'dials_check: ' + passed + ' passed, ' + failed + ' failed');
    process.exit(failed ? 1 : 0);
})().catch((e) => { console.log('FAIL ' + (e && e.stack || e)); process.exit(1); });
