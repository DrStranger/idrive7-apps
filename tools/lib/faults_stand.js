'use strict';
/**
 * faults_stand.js - the whole of apps/cat_faults on the bench: its own main.js, unchanged, on a fake car (fake_car.js)
 * and a head unit made of the kit's real parts (display.js with its touch and controller, the settings, the language, the
 * recorder); only the renderer's socket and the HMI are stand-ins. tools/faults_app_check.js uses it.
 *
 *   const w = await world({ dir, units, speed, lang: 'ru', path: 'gpu' | 'soft' })   // the app is started, its page closed
 *   await w.openPage(); await w.run(5000); await w.tap('clear'); await w.finger(1, x, y); await w.knob(3); await w.press();
 *   w.texts() -> the frame's texts; w.has(/.../); w.targets(); w.car.sent; w.png(file)
 */
const fs = require('fs');
const path = require('path');
const Module = require('module');
const EventEmitter = require('events');
const { clock, FakeCar, fakeLog } = require('./fake_car');

const T = clock();
const ROOT = path.resolve(__dirname, '..', '..'), APP = path.join(ROOT, 'apps', 'cat_faults'), KIT = path.join(ROOT, 'kit', 'runtime'), SHARED = path.join(ROOT, 'shared');
process.env.MGU_RENDERER = 'software';                     // the renderer's socket is not looked for: gpu() below stands in

const SPEC = JSON.parse(fs.readFileSync(path.join(APP, 'app.json'), 'utf8'));
let impl = null;
const mguStub = { run: (x) => { impl = x; } };
/** In the package everything of apps/cat_faults, shared/ and kit/runtime lies in one place (kit/tools/build.py). */
const resolve = Module._resolveFilename, load = Module._load;
Module._load = function (req, parent, isMain) {
    if (req === './kit/mgu' && parent && path.dirname(parent.filename) === APP) return mguStub;
    return load.call(this, req, parent, isMain);
};
Module._resolveFilename = function (req, parent, isMain, opts) {
    const dir = parent && parent.filename ? path.dirname(parent.filename) : '';
    if (dir === APP || dir === SHARED) {
        const m = /^\.\/kit\/(.+)$/.exec(req), s = /^\.\/([a-z_]+)$/.exec(req);
        if (m) return resolve.call(this, path.join(KIT, m[1]), parent, isMain, opts);
        // a shared file finds beside it only what the package has (app.json "shared")
        if (dir === SHARED && s && SPEC.shared.indexOf(s[1] + '.js') < 0) { const e = new Error('not in the package: ' + req); e.code = 'MODULE_NOT_FOUND'; throw e; }
        if (dir === APP && s && SPEC.shared.indexOf(s[1] + '.js') >= 0) return resolve.call(this, path.join(SHARED, s[1]), parent, isMain, opts);
    }
    return resolve.call(this, req, parent, isMain, opts);
};

const { Display } = require(path.join(KIT, 'display.js'));
const { Canvas } = require(path.join(KIT, 'canvas.js'));
const rec = require(path.join(KIT, 'record.js'));
const themes = require(path.join(KIT, 'themes.js'));
const i18n = require(path.join(KIT, 'i18n.js'));
const languages = require(path.join(KIT, 'hmi-language.js'));
const { Page } = require(path.join(APP, 'page.js'));
const GREEN = require(path.join(SHARED, 'page_style.js')).C.green;
require(path.join(APP, 'main.js'));

/** The kit's own Settings class, taken out of mgu.js (which itself needs BMW's SDK). */
function settingsIn(dir, log) {
    const m = fs.readFileSync(path.join(KIT, 'mgu.js'), 'utf8').match(/class Settings[\s\S]*?\n}\n/);
    const { Settings } = new Function('fs', 'path', 'DATA_DIR', 'log', m[0] + '\nreturn { Settings };')(fs, path, dir, log);
    return new Settings(SPEC.settings);
}

/* ---------------- a frame of the renderer as a picture: page px placed and scaled, the header in screen px, clips ---------------- */
const OP = rec.OP;
const LEN = { CLEAR: 1, RECT: 5, RRECT: 6, RSTROKE: 7, RAMPRECT: 8, ARC: 11, LINE: 6, QUAD: 9, LAYER: 3, IMAGE: 6, CLIP: 4, NOCLIP: 0, ALPHA: 1, XF: 3 };
const lenOf = new Map(Object.keys(LEN).map((k) => [OP[k], LEN[k]]));
/** The drawing calls of record.js play(), moved and scaled onto cv. */
function placed(cv, k, ox, oy) {
    const X = (v) => v * k + ox, Y = (v) => v * k + oy, P = (p) => [X(p[0]), Y(p[1])];
    return {
        clear: (c) => cv.clear(c), fillRect: (x, y, w, h, c) => cv.fillRect(X(x), Y(y), w * k, h * k, c), gradientRect: (x, y, w, h, st) => cv.gradientRect(X(x), Y(y), w * k, h * k, st),
        card: (x, y, w, h, r, st) => cv.card(X(x), Y(y), w * k, h * k, r * k, st), roundRect: (x, y, w, h, r, c) => cv.roundRect(X(x), Y(y), w * k, h * k, r * k, c),
        strokeRoundRect: (x, y, w, h, r, lw, c) => cv.strokeRoundRect(X(x), Y(y), w * k, h * k, r * k, lw * k, c), arc: (x, y, a, b, c0, c1, c, o) => cv.arc(X(x), Y(y), a * k, b * k, c0, c1, c, o),
        line: (x0, y0, x1, y1, lw, c) => cv.line(X(x0), Y(y0), X(x1), Y(y1), lw * k, c), quad: (p, c) => cv.quad(p.map(P), c), triangle: (p, c) => cv.triangle(p.map(P), c),
        _blit: (f, gx, gy, gw, gh, x, y, s, c) => cv._blit(f, gx, gy, gw, gh, X(x), Y(y), s * k, c),
    };
}
function picture(words, place, W, H) {
    const u = words, f = new Float32Array(u.buffer, u.byteOffset, u.length), cv = new Canvas(W, H);
    let to = placed(cv, place.scale, place.ox, place.oy), kept = null, rect = null, from = 0, i = 0;
    let t = [place.scale, place.ox, place.oy];
    const flush = (end) => { if (end > from) rec.play(u.slice(from, end), to); };
    const unclip = () => {
        if (!rect) return;
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (x < rect[0] || x >= rect[2] || y < rect[1] || y >= rect[3]) { const p = (y * W + x) * 4; for (let c = 0; c < 4; c++) cv.d[p + c] = kept[p + c]; }
        rect = null;
    };
    while (i < u.length) {
        const op = u[i], at0 = i;
        i++;
        if (lenOf.has(op)) i += lenOf.get(op); else if (op === OP.GRAD) i += 5 + u[i + 4] * 2; else if (op === OP.CARD) i += 6 + u[i + 5] * 2; else if (op === OP.TRIS) i += 1 + u[i] * 9; else if (op === OP.GLYPHS) i += 3 + u[i + 2] * 8; else throw new Error('op ' + op);
        if (op !== OP.CLIP && op !== OP.NOCLIP && op !== OP.XF) continue;
        flush(at0); from = i;
        if (op === OP.XF) { t = f[at0 + 1] > 0 ? [f[at0 + 1], f[at0 + 2], f[at0 + 3]] : [place.scale, place.ox, place.oy]; to = placed(cv, t[0], t[1], t[2]); continue; }
        unclip();
        if (op === OP.CLIP) { const q = [f[at0 + 1], f[at0 + 2], f[at0 + 1] + f[at0 + 3], f[at0 + 2] + f[at0 + 4]]; rect = q.map((v, n) => Math.round(v * t[0] + t[1 + n % 2])); kept = Buffer.from(cv.d); }
    }
    flush(u.length); unclip();
    return cv;
}

let stale = null, pages = [];
const start = Page.prototype.start;
Page.prototype.start = function () { pages.push(this); return start.call(this); };

async function world(o) {
    o = o || {};
    if (stale) { await stale(); stale = null; }
    const w = { log: fakeLog(), visible: false, focus: true, clicks: {}, frames: 0, last: null, soft: null, seen: [], closed: 0, dir: o.dir, shm: o.shm };
    w.car = o.car || new FakeCar(Object.assign({ zone: 180 }, o));
    const vis = [], foc = [], comps = {};
    const comp = (n) => comps[n] || (comps[n] = Object.assign(new EventEmitter(), { name: n }));
    const ui = {
        rhmi: { getByName: comp },
        onVisible: (fn) => vis.push(fn), onFocus: (fn) => foc.push(fn),
        isVisible: (n) => n === 'MAIN' && w.visible, hasFocus: (n) => n !== 'MAIN' || w.focus,
        _setFocus() {}, visible() {}, close: () => { w.closed++; return Promise.resolve(); },
        onClick: (n, fn) => { w.clicks[n] = fn; }, trackText() {},
        image: (n, cv) => { w.frames++; w.page1 = cv; return w.display.present(n, cv, (name, img) => { w.soft = img; return Promise.resolve(); }); },
        refreshLanguage: () => w.display.refreshLanguage(),
    };
    const settings = settingsIn(o.dir, w.log);
    if (o.lang) settings.set('uiLanguage', o.lang);
    if (o.scope) settings.set('scope', o.scope);
    w.settings = settings;
    const theme = () => themes.theme('m_tricolour');
    const d = w.display = new Display(ui, w.log, SPEC, settings, theme);
    languages.followUiLanguage(settings, ui, w.log);
    if (o.path !== 'soft') {
        d.gpu = { ready: true, native: true, touch: true, visible: false, waiting: false, screen: { w: 1920, h: 720 }, info: { controller: true }, place() {}, show(v) { this.visible = v; }, claim() {}, grab() {}, close() {}, dropLayer() {}, frame(r) { w.last = { words: new Uint32Array(r.words()) }; } };
        d._place();
    }
    const canvas = d.canvas.bind(d);
    d.canvas = (cw, ch) => {
        const r = canvas(cw, ch);
        w.seen = []; w.rings = [];
        w.clip = null;
        if (!r.watched) {
            r.watched = true;
            const text = r.text, clip = r.clip, noclip = r.noclip, arc = r.arc;
            r.arc = function (x, y, a, b, from, to, c) { w.rings.push(c); return arc.apply(this, arguments); };
            r.clip = function (x, y, cw1, ch1) { w.clip = { x, y, w: cw1, h: ch1 }; return clip.apply(this, arguments); };
            r.noclip = function () { w.clip = null; return noclip.apply(this, arguments); };
            r.text = function (s, x, y, size, c, opt) {
                const at = opt || {}, width = this.textWidth(s, size, at), left = at.align === 'right' ? x - width : at.align === 'center' ? x - width / 2 : x;
                w.seen.push({ s: String(s), x: left, y, w: width, size, font: at.font || 'label', literal: !!at.literal, clip: w.clip });
                return text.apply(this, arguments);
            };
        }
        return r;
    };
    const ctx = {
        ui, settings, log: w.log, spec: SPEC, dataDir: o.dir, display: d, signals: w.car.signals, theme,
        canvas: (a, b) => d.canvas(a, b), onLayout: (fn) => d.onLayout(fn), hideButton: (id) => d.hideButton(id), openSettings() {}, onBack: (fn) => { d.onBack = fn; },
        // the kit's loop (mgu.js), without its log lines
        loop(name, fps, fn) {
            let timer = null, on = false, running = false;
            const tick = async () => { timer = null; if (!on || running) return; running = true; try { await fn(); } catch (e) { w.log.error('loop', e); } running = false; if (on && timer === null) timer = setTimeout(tick, 1000 / fps); };
            const set = (v) => { on = v; if (on && timer === null && !running) timer = setTimeout(tick, 0); if (!on && timer !== null) { clearTimeout(timer); timer = null; } };
            vis.push((n, v) => { if (n === name) set(v); });
            return { stop: () => set(false), kick: () => { if (on && !running) { if (timer !== null) clearTimeout(timer); timer = setTimeout(tick, 0); } } };
        },
    };
    if (o.shm) process.env.CAT_FAULTS_SHM = o.shm; else delete process.env.CAT_FAULTS_SHM;
    pages = [];
    await impl.start(ctx);
    w.page = pages[0];
    w.model = w.page.m;
    w.run = (ms) => T.tick(ms === undefined ? 50 : ms);
    w.setVisible = async (v) => { w.visible = v; vis.slice().forEach((fn) => fn('MAIN', v)); await T.flush(); };
    w.setFocus = async (v) => { w.focus = v; foc.slice().forEach((fn) => fn('MAIN', v)); await T.flush(); };
    w.openPage = async (ms) => { await w.setVisible(true); await w.run(ms === undefined ? 500 : ms); };
    w.closePage = async () => { await w.setVisible(false); await w.run(50); };
    stale = async () => { if (w.visible) await w.setVisible(false); await T.tick(60000); };
    /* what is on the page now */
    w.texts = () => w.seen.map((t) => t.s);
    w.all = () => w.texts().join(' | ');
    w.has = (re) => re.test(w.texts().join(' ')) || w.seen.some((t) => re.test(t.s));
    /** The green tick is on the page. */
    w.tick = () => w.rings.indexOf(GREEN) >= 0;
    w.targets = () => (w.page1 && w.page1.targets) || [];
    w.target = (key) => w.targets().find((t) => t.key === key);
    /* the finger, in the page's px, and the controller: the kit's own handlers */
    w.finger = async (phase, x, y, ms) => { d._touch(phase, x, y); await w.run(ms || 0); };
    w.tap = async (key, ms) => {
        const t = w.target(key);
        if (!t) throw new Error('no ' + key + ' on the page: ' + w.targets().map((q) => q.key).join(', '));
        const x = t.x + t.w / 2, y = t.y + t.h / 2;
        await w.finger(1, x, y, 60); await w.finger(3, x, y, ms === undefined ? 100 : ms);
    };
    let turn = 0;
    const ccu = (pb, df) => d._ccu({ frontRotaryEncoderOperation: turn & 0xffff, frontRotaryEncoderPushButton: pb, frontRotaryEncoderDeflection: df });
    ccu(0, 0);
    w.knob = async (n) => { turn += n; ccu(0, 0); await w.run(100); };
    w.press = async (ms) => { ccu(1, 0); ccu(0, 0); await w.run(ms === undefined ? 100 : ms); };
    w.push = async (dir) => { ccu(0, { N: 1, E: 4, S: 7, W: 10 }[dir]); ccu(0, 0); await w.run(100); };
    /** Turn the knob until it is on key. */
    w.knobTo = async (key) => {
        for (let i = 0; i < 80 && d.focusKey !== 'tgt:' + key; i++) {
            const ring = d._ring(), at = ring.findIndex((p) => p.k === d.focusKey), to = ring.findIndex((p) => p.k === 'tgt:' + key);
            const rows = (w.page.places || []).map((p) => 'tgt:' + p.key), up = rows.indexOf('tgt:' + key) >= 0 && rows.indexOf('tgt:' + key) < rows.indexOf(d.focusKey);
            await w.knob(at < 0 ? 1 : to < 0 ? (up ? -1 : 1) : to > at ? 1 : -1);
        }
        if (d.focusKey !== 'tgt:' + key) throw new Error('the knob does not reach ' + key + ' (on ' + d.focusKey + ')');
    };
    /** The picture on the display, 1920 x 720 (the picture path: the HMI's image). */
    w.png = (file) => {
        if (o.path === 'soft') { fs.writeFileSync(file, w.soft.png()); return; }
        const cv = picture(w.last.words, d.place, 1920, 720);
        // under the see-through corners the HMI shows: black here
        for (let i = 0; i < cv.d.length; i += 4) { const k = cv.d[i + 3] / 255; cv.d[i] *= k; cv.d[i + 1] *= k; cv.d[i + 2] *= k; cv.d[i + 3] = 255; }
        fs.writeFileSync(file, cv.png());
    };
    return w;
}

module.exports = { world, T, ROOT, APP, KIT, SHARED, SPEC, i18n };
