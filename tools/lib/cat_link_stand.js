'use strict';
/**
 * cat_link_stand.js - the page of apps/cat_link on a head unit made of the kit's real parts (display.js with its touch and controller, the settings, the language, the
 * recorder); only the renderer's socket and the HMI are stand-ins (as tools/lib/faults_stand.js does it). What the page is told (facts.js) is an object made by hand:
 * tools/lib/cat_link_states.js. What it does is written down: w.did.
 *
 *   const w = world({ dir, lang: 'ru' | 'en', path: 'gpu' | 'soft' });   w.show(facts, { v, f, side, ask })   w.seen   w.targets()   w.tap(key)   w.knob(1)   w.press()   w.push('W')
 *   w.png(file)     the picture on the display, 1920 x 720
 */
const fs = require('fs');
const path = require('path');
const Module = require('module');
const EventEmitter = require('events');

const real = (...a) => fs.realpathSync(path.join(...a));
const ROOT = process.env.ROOT || path.resolve(__dirname, '..', '..'), APP = real(ROOT, 'apps', 'cat_link'), KIT = real(ROOT, 'kit', 'runtime'), SHARED = real(ROOT, 'shared');
process.env.MGU_RENDERER = 'software';                     // the renderer's socket is not looked for: gpu below stands in
const SPEC = JSON.parse(fs.readFileSync(path.join(APP, 'app.json'), 'utf8'));
/** In the package everything of apps/cat_link, shared/ and kit/runtime lies in one place (kit/tools/build.py). */
const resolve = Module._resolveFilename;
Module._resolveFilename = function (req, parent, isMain, opts) {
    const dir = parent && parent.filename ? path.dirname(parent.filename) : '';
    if (dir === APP || dir === SHARED) {
        const m = /^\.\/kit\/(.+)$/.exec(req), s = /^\.\/([a-z_]+)$/.exec(req);
        if (m) return resolve.call(this, path.join(KIT, m[1]), parent, isMain, opts);
        if (dir === APP && s && SPEC.shared.indexOf(s[1] + '.js') >= 0) return resolve.call(this, path.join(SHARED, s[1]), parent, isMain, opts);
    }
    return resolve.call(this, req, parent, isMain, opts);
};
const { Display } = require(path.join(KIT, 'display.js'));
const { Canvas } = require(path.join(KIT, 'canvas.js'));
const rec = require(path.join(KIT, 'record.js'));
const themes = require(path.join(KIT, 'themes.js'));
const languages = require(path.join(KIT, 'hmi-language.js'));
const makePage = require(path.join(APP, 'page.js'));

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


function world(o) {
    const w = { did: [], frames: 0, seen: [], last: null, soft: null, closed: 0, facts: null, clicks: {}, bad: [] };
    const log = {}; ['info', 'warn', 'debug'].forEach((l) => { log[l] = () => {}; }); log.error = (...a) => { w.bad.push(a.map((x) => String((x && x.stack) || x)).join(' ')); };
    const comps = {}, vis = [], ui = {
        rhmi: { getByName: (n) => comps[n] || (comps[n] = Object.assign(new EventEmitter(), { name: n })) }, onVisible: (fn) => vis.push(fn), onFocus() {}, isVisible: (n) => n === 'MAIN', hasFocus: () => true, _setFocus() {}, visible() {}, trackText() {},
        close: () => { w.closed++; return Promise.resolve(); }, onClick: (n, fn) => { w.clicks[n] = fn; },
        image: (n, cv) => { w.frames++; w.cv = cv; return w.display.present(n, cv, (name, img) => { w.soft = img; return Promise.resolve(); }); }, refreshLanguage: () => w.display.refreshLanguage(),
    };
    const settings = w.settings = settingsIn(o.dir, log), theme = () => themes.theme('m_tricolour'), d = w.display = new Display(ui, log, SPEC, settings, theme);
    settings.set('uiLanguage', o.lang || 'ru');
    languages.followUiLanguage(settings, ui, log);
    if (o.path !== 'soft') {
        d.gpu = { ready: true, native: true, touch: true, visible: true, waiting: false, screen: { w: 1920, h: 720 }, info: { controller: true }, place() {}, show(v) { this.visible = v; }, claim() {}, grab() {}, close() {}, dropLayer() {}, frame(r) { w.last = { words: new Uint32Array(r.words()) }; } };
        d._place();
    }
    const canvas = d.canvas.bind(d);
    d.canvas = (cw, ch) => {
        const r = canvas(cw, ch);
        w.seen = [];
        if (!r.watched) {
            r.watched = true;
            const text = r.text;
            r.text = function (s, x, y, size, c, opt) {
                const at = opt || {}, width = this.textWidth(s, size, at), left = at.align === 'right' ? x - width : at.align === 'center' ? x - width / 2 : x;
                w.seen.push({ s: String(s), x: left, y, w: width, size, font: at.font || 'label' });
                return text.apply(this, arguments);
            };
        }
        return r;
    };
    const did = (name, back) => (...a) => { w.did.push([name].concat(a)); return typeof back === 'function' ? back(...a) : back; };
    const u = { grant: { take: did('take', () => w.takes || null), answer: did('answer', () => w.answers !== false) }, recorder: { wifiNow: did('wifiNow', true), reconnect: did('reconnect'), clearLost: did('clearLost', () => Promise.resolve(w.keeps !== false)), forget: did('forget'), pageOpen: did('pageOpen'), setHost: did('setHost', (t) => Promise.resolve(w.hosts || { ok: true, why: null, t }) ) },
        cams: { cams: { checkNow: did('checkNow', () => w.checks || 'ok') } }, diary: { heard() {}, tell: did('tell') } };
    w.kicks = 0;
    const ctx = { ui, settings, log, display: d, theme, canvas: (a, b) => d.canvas(a, b), onLayout: (fn) => d.onLayout(fn), hideButton: (id) => d.hideButton(id), onBack: (fn) => { d.onBack = fn; },
        spell: did('spell', () => (w.types === undefined ? Promise.resolve(null) : w.types instanceof Error ? Promise.reject(w.types) : Promise.resolve(w.types))), loop: () => ({ kick() { w.kicks++; } }) };
    w.facts = o.facts;
    const p = w.page = makePage(ctx, u, { facts: () => Object.assign({}, w.facts, w.own ? w.own() : null) });
    w.draw = () => { p.render(); return w; };
    /** The page opened anew with these facts, at a view and a place. */
    w.show = (f, at) => {
        const a = at || {};
        w.facts = f; w.did.length = 0;
        vis.forEach((fn) => fn('MAIN', true));
        w.did.length = 0;
        if (a.v) p.stack.push({ v: a.v, f: null });
        w.draw();
        if (a.f) { d.focusKey = 'tgt:' + a.f; w.draw(); }
        if (a.side) { p.press(a.f); w.draw(); }
        if (a.ask) { p.question(a.ask); w.draw(); }
        return w;
    };
    w.close = () => { vis.forEach((fn) => fn('MAIN', false)); };
    w.targets = () => (w.cv && w.cv.targets) || [];
    w.focus = () => (d.focusKey || '').replace(/^tgt:/, '');
    w.settle = () => new Promise((r) => setImmediate(() => { w.draw(); r(); }));
    w.tap = async (key) => { const t = w.targets().find((q) => q.key === key); if (!t) throw new Error('no ' + key + ': ' + w.targets().map((q) => q.key).join(' ')); d._touch(1, t.x + t.w / 2, t.y + t.h / 2); d._touch(3, t.x + t.w / 2, t.y + t.h / 2); await w.settle(); };
    let turn = 0;
    const ccu = (pb, df) => d._ccu({ frontRotaryEncoderOperation: turn & 0xffff, frontRotaryEncoderPushButton: pb, frontRotaryEncoderDeflection: df });
    ccu(0, 0);
    w.knob = async (n) => { turn += n; ccu(0, 0); await w.settle(); };
    w.press = async () => { ccu(1, 0); ccu(0, 0); await w.settle(); };
    w.push = async (dir) => { ccu(0, { N: 1, E: 4, S: 7, W: 10 }[dir]); ccu(0, 0); await w.settle(); };
    w.png = (file) => {
        if (o.path === 'soft') { fs.writeFileSync(file, w.soft.png()); return; }
        d._repaint();
        const cv = picture(w.last.words, d.place, 1920, 720);
        for (let i = 0; i < cv.d.length; i += 4) { const k = cv.d[i + 3] / 255; cv.d[i] *= k; cv.d[i + 1] *= k; cv.d[i + 2] *= k; cv.d[i + 3] = 255; }
        fs.writeFileSync(file, cv.png());
    };
    return w;
}

module.exports = { world, ROOT, APP, KIT, SHARED, SPEC };
