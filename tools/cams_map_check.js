'use strict';
/**
 * cams_map_check.js - a speed camera on the theme "BMW + map" (0.42.0: shared/cam_block.js, shaders.js CAMGLOW, layout stockmap.json):
 *
 *   node tools/cams_map_check.js [--verbose] [--only 3,4]     (--only: these parts alone)
 *   node tools/cams_map_check.js --mutants     the same against copies of the app with one rule broken in each: every one must fail
 *   node tools/cams_map_check.js --pixels      a Mac with Chrome: CAMGLOW itself, run there, against glowAt() of this file, pixel by pixel
 *
 * The real engine, the real client and the real camera model (cams_show.js) on the small cluster-render and the virtual clock of
 * stock_map_check.js, whose own two rules are held here too. What is sent for the block's two layers is read back:
 *   1 nothing of it without a camera; it comes and goes softly, and nothing else moves
 *   2 every kind of camera: the sign, how far, the word, as cams_show.js says them; nothing cut; a zone is never a camera
 *   3 the tones: the speed's number, the average inside a section, the bar, the red halo that breathes slowly
 *   4 it is read on a white map and on a dark one, by day, by night and with the time not known (measured on the pixels)
 *   5 nothing of it on BMW's numbers, its road sign, the phone's arrow, the turn; no edge to see
 *   6 BMW's warnings and messages, the settings, the cameras' show from the page, the fault's card
 *   7 the sign and the pill of every other theme and of the HUD: byte for byte as before; CAMGLOW is the text that --pixels compared
 * One line per check ("ok", "FAIL"), exit 1 on any failure. Plain Node 8 (the car's 8.16.2), no dependencies.
 */
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
if (process.argv.indexOf('--mutants') >= 0) { mutants(); return; }

const T = require('./stock_map_check.js');
const { drive, clock, clean, why, ok, contrast, lum, lay, mapAt, over, shaders, LAYOUT, NUMBERS, SIGN, SHARED, KIT } = T;
const CamsShow = require(path.join(SHARED, 'cams_show.js'));
const CamBlock = require(path.join(SHARED, 'cam_block.js'));
const camDraw = require(path.join(SHARED, 'cam_draw.js'));
const hudText = require(path.join(SHARED, 'hud_text.js'));
const { Canvas } = require(path.join(KIT, 'canvas.js'));
const i18n = require(path.join(KIT, 'i18n.js'));
const J = JSON.stringify;
const BLOCK = LAYOUT.widgets.find((w) => w.type === 'camblock'), GLOW = LAYOUT.widgets.find((w) => w.type === 'camglow');

/* ---------------- the camera service, as shared/cams.js says it ---------------- */

const CAM = (o) => Object.assign({ kind: 'fixed', phase: 'ahead', m: 350, warn: 500, len: 0, drS: 0, lim: 60, q: 2, dir: true, unofficial: false, cc: 'RS', n: 1 }, o);
const SEC = (o) => Object.assign({ phase: 'in', avg: 124, lim: 130, left: 4200, len: 7000, unofficial: false, corridor: null, ticket: false, sinceS: 120 }, o);
const S = {
    calm: { cam: CAM(), speed: 56 }, amber: { cam: CAM({ n: 2 }), speed: 64 }, red: { cam: CAM({ n: 3 }), speed: 112 },
    nolimit: { cam: CAM({ lim: 0, m: 240, n: 4 }), speed: 72 }, light: { cam: CAM({ kind: 'red', lim: 0, m: 120, n: 5 }), speed: 45 }, light50: { cam: CAM({ kind: 'red', lim: 50, m: 120, n: 6 }), speed: 45 },
    ahead: { cam: CAM({ kind: 'section', lim: 130, m: 1200, warn: 1500, len: 12500, n: 7 }), speed: 128 },
    avg: { cam: null, sec: SEC(), speed: 145 }, avgA: { cam: null, sec: SEC({ avg: 134 }), speed: 128 }, avgR: { cam: null, sec: SEC({ avg: 141 }), speed: 120 }, avgNone: { cam: null, sec: SEC({ avg: null }), speed: 120 },
    zoneAhead: { cam: CAM({ kind: 'zone', m: 820, warn: 1000, len: 2000, lim: 90, cc: 'FR', n: 8 }), speed: 88 }, zone: { cam: CAM({ kind: 'zone', phase: 'in', m: 1210, warn: null, len: 2000, lim: 0, cc: 'FR', n: 9 }), speed: 95 },
    circle: { cam: CAM({ kind: 'zone', phase: 'in', m: null, warn: null, len: 300, lim: 0, dir: false, cc: 'FR', n: 10 }), speed: 48 },
    mobile: { cam: CAM({ kind: 'mobile', phase: 'in', m: null, warn: null, len: 1000, lim: 50, n: 11 }), speed: 48 },
    unofficial: { cam: CAM({ kind: 'section', lim: 130, m: 350, warn: 900, len: 12500, unofficial: true, n: 12 }), speed: 128 }, estimate: { cam: CAM({ drS: 6, n: 13 }), speed: 58 },
    ticket: { cam: null, sec: SEC({ avg: 137, left: null, len: 0, corridor: 'A1', ticket: true }), speed: 120 },
};

/** A drive with the map in the theme, and the cameras as main.js puts them there. sky: 'day', 'night', '' (not known). */
async function road(sky, o) {
    const D = await drive(Object.assign({ flags: { curves: 1 } }, o)), h = D.h, g = D.g;
    D.st = null; D.view = { data: { src: 'server' }, pos: { state: 'ok' } };
    D.show = new CamsShow({ cams: { status: () => (D.st ? Object.assign({ v: 1, seq: 1, on: true, cam: null, sec: null }, D.st) : { v: 1, seq: 1, on: true, cam: null, sec: null, speed: D.kmh }), view: () => D.view, on() {}, off() {} },
        settings: D.store, log: { info() {}, warn(m) { D.camErr = m; }, error() {}, debug() {} }, extras: null,
        hooks: { stage: () => (h.demo.real.live ? h.demo.real.live.stage : undefined), demo: () => h.demoPlaying() || h.alertsDemoPlaying() || h.camsDemoPlaying(), waze: () => null, hud: () => null } });
    h.cams = D.show;
    if (sky !== undefined) { h._sunPlace = () => (sky ? [44.8, 20.5] : null); h._sunNight = () => sky === 'night'; }
    // everything sent to a layer, kept with it
    const take = g.take;
    D.sent = [];
    g.take = function (c, m) {
        take.call(g, c, m);
        const n = g.conns.get(c), l = n && n.layers.get(m.ref);
        if (!l) return;
        if (m.op === 'layer') { l.op = m.opacity === undefined ? 1 : m.opacity; l.anims = {}; }
        if (m.op === 'set' && m.opacity !== undefined) { l.op = m.opacity; }
        if (m.op === 'animate') { l.anims[m.anim] = m; if (!m.loop) l.u[m.name] = m.keys.split(' ').pop().split(':')[1].split(',').map(Number); }
        if (m.op === 'stop') delete l.anims[m.anim];
        D.sent.push({ op: m.op, l, m, at: Date.now() });
    };
    // what is written, and where
    D.words = [];
    const mask = h.text.mask, own = Object.create(h.text);
    own.mask = function (W, H, s, q) { D.words.push({ s, font: q.font, x: q.x, y: q.offsetY, W, H }); return mask.call(h.text, W, H, s, q); };
    h.text = own;
    D.glow = () => g.layers((l) => l.fs === shaders.camglow)[0];
    D.pic = () => { const x = h.widgets.get(BLOCK.id); return g.layers((l) => l.ref === x.ref && l.kind === 'image' && l.w === BLOCK.w && l.h === BLOCK.h)[0]; };
    D.px = (id) => h.widgets.get(id).px;
    /** The camera of S (or none) for so long. */
    D.cam = async (name, ms) => { D.st = name ? S[name] : null; if (name && S[name].speed) D.kmh = S[name].speed; D.words = []; await D.on(ms || 900); };
    g.phone = true; D.kmh = 60;
    await D.until(D.shows, 12000);
    await D.on(400);
    return D;
}

/** A second hand of CAMGLOW: what it draws at x, y of the panel: { rgb (its alpha in it), a }, the veil's and the bar's share too. */
function glowAt(l, x, y, breath) {
    const u = l.u, p = [x - l.x, y - l.y], s = (v) => { v = Math.max(0, Math.min(1, v)); return v * v * (3 - 2 * v); }, step = (a, b, v) => s((v - a) / (b - a));
    if (p[0] < 0 || p[1] < 0 || p[0] >= l.w || p[1] >= l.h) return { rgb: [0, 0, 0], a: 0 };
    let o = { rgb: [0, 0, 0], a: 0 };
    const put = (c, a) => { o = { rgb: o.rgb.map((v, i) => v * (1 - a) + c[i] * 255 * a), a: 1 - (1 - o.a) * (1 - a) }; };
    const foot = 1 - step(u.u_foot[0], u.u_foot[1], p[1]), w = u.u_words, b = u.u_bar;
    put(u.u_veil, u.u_veil[3] * foot * (1 - step(0, u.u_soft[0], Math.hypot(Math.max(w[0] - p[0], p[0] - w[2], 0), Math.max(w[1] - p[1], p[1] - w[3], 0)))));
    const r = Math.max(Math.hypot(p[0] - u.u_sign[0], p[1] - u.u_sign[1]) - u.u_sign[2], 0);
    put([1, 0.16, 0.13], 0.9 * u.u_halo[0] * (breath === undefined ? 1 : breath) * Math.exp(-r / 9) * (1 - step(16, 34, r)) * foot);
    const h = b[3] / 2, q = [p[0] - b[0] - h, p[1] - b[1] - h], len = b[2] - b[3], cap = (to) => Math.hypot(q[0] - Math.max(0, Math.min(to, q[0])), q[1]) - h, d = cap(len), bar = u.u_ink[3];
    put(u.u_under, u.u_under[3] * bar * (1 - step(2, 11, d)));
    put(u.u_ink, 0.3 * bar * Math.max(0, Math.min(1, 0.5 - d)));
    if (u.u_val[0] > 0.002) put(u.u_tone, bar * Math.max(0, Math.min(1, 0.5 - cap(len * u.u_val[0]))));
    return o;
}

/** How much of the map the veil round our other words takes (a second hand of CONTOUR): { day, at(x, y) }. */
function shadeOf(D) {
    const l = D.g.layers((q) => q.fs === shaders.contour)[0], u = l.u, s = u.u_shade || [], m = D.g.map(), ex = (v) => Math.exp(-0.7 * v);
    return { day: u.u_day[0] === 1, at: (x, y) => {
        let light = 1;
        for (let i = 0; i + 3 < s.length; i += 4) if (s[i + 2] > 0) light *= Math.pow(1 - ex(Math.hypot(Math.pow((x - l.x - s[i]) * s[i + 2], 2), Math.pow((y - l.y - s[i + 1]) * s[i + 3], 2))), 2);
        return u.u_dark[0] * (1 - light) * u.u_on[0] * over(m, x, y).cover;
    } };
}

const over2 = (top, p) => ({ rgb: top.rgb.map((v, i) => v + (1 - top.a) * p.rgb[i]), a: top.a + (1 - top.a) * p.a });
const MAPS = { white: [255, 255, 255], dark: [60, 77, 99] };
/**
 * The contrast of what is written in the widget `id`, inside `box` (panel px, null: all of it), with what is round it: the pixels sent, over the
 * veil under them, over a map of that colour; the lower of the two ways the cluster may lay us. ink: the pixels of the picture that are words.
 */
function read(D, id, box, ink, below) {
    const x = D.h.widgets.get(id), w = x.w, px = x.px, W = w.w, H = w.h, m = D.g.map(), all = shadeOf(D), day = all.day, veil = day ? [246, 248, 252] : [28, 36, 48];
    const dark = (X, Y) => { const v = all.at(X, Y); return { rgb: veil.map((c) => c * v), a: v }; };
    const is = new Uint8Array(W * H), inks = [], ring = [], y0 = box ? box[1] - w.y : 0, y1 = box ? box[3] - w.y : H, x0 = box ? box[0] - w.x : 0, x1 = box ? box[2] - w.x : W;
    for (let Y = Math.max(0, y0); Y < Math.min(H, y1); Y++) for (let X = Math.max(0, x0); X < Math.min(W, x1); X++) { const i = Y * W + X, o = i * 4; if (px[o + 3] > 250 && ink.every((v, k) => Math.abs(px[o + k] - v) <= 3)) { is[i] = 1; inks.push(i); } }
    if (inks.length < 20) return null;
    const near = (X, Y, r) => { for (let j = Math.max(0, Y - r); j <= Math.min(H - 1, Y + r); j++) for (let i = Math.max(0, X - r); i <= Math.min(W - 1, X + r); i++) if (is[j * W + i]) return true; return false; };
    for (let Y = Math.max(0, y0); Y < Math.min(H, y1); Y++) for (let X = Math.max(0, x0); X < Math.min(W, x1); X++) if (px[(Y * W + X) * 4 + 3] < 250 && near(X, Y, 5) && !near(X, Y, 2)) ring.push(Y * W + X);
    const out = {};
    Object.keys(MAPS).forEach((k) => {
        out[k] = Math.min.apply(null, [false, true].map((straight) => {
            const at = (i) => {
                const X = i % W, Y = (i - X) / W, gx = w.x + X + 0.5, gy = w.y + Y + 0.5, a = px[i * 4 + 3] / 255;
                let p = over2(dark(gx, gy), mapAt(m, gx, gy, MAPS[k]));
                if (below) p = over2(glowAt(below, gx, gy), p);
                return lum(lay(over2({ rgb: [0, 1, 2].map((c) => px[i * 4 + c] * a), a }, p), [0, 0, 0], straight));
            };
            const a = inks.map(at).sort((p, q) => p - q), b = ring.map(at).sort((p, q) => p - q), mid = a[a.length >> 1];
            return mid < b[b.length >> 1] ? (b[Math.floor(b.length * 0.1)] + 0.05) / (mid + 0.05) : (mid + 0.05) / (b[Math.floor(b.length * 0.9)] + 0.05);
        }));
    });
    return out;
}
/** The contrast of our words with a street's name of the phone's map that runs through their lines, in the lower of the two ways; day: a white map's, dark. */
function names(D, l, day) {
    const x = D.h.widgets.get('cam'), w = x.w, m = D.g.map(), ink = inkOf(D, 'cam', [GLOW.bar[0] - 3, GLOW.bar[1] + 9, w.x + w.w, w.y + w.h]), name = day ? [64, 70, 80] : [205, 212, 222], r = l.u.u_words, out = [];
    for (let X = BLOCK.text[0]; X < l.x + r[2]; X += 4) for (let Y = Math.round(l.y + r[1]); Y < l.y + r[3]; Y += 4) {
        if (x.px[((Y - w.y) * w.w + X - w.x) * 4 + 3] > 8 || Math.abs(Y - GLOW.bar[1]) < 18) continue;        // beside our letters and the bar, not under their halo
        [false, true].forEach((st) => { const c = contrast(lay({ rgb: ink, a: 1 }, [0, 0, 0], st), lay(over2(glowAt(l, X, Y), mapAt(m, X, Y, name)), [0, 0, 0], st)); out.push(Math.max(c, 1 / c)); });
    }
    return out.length > 20 ? Math.min.apply(null, out) : 0;
}
/** The pixels most of a widget's words have: their colour. */
function inkOf(D, id, box) {
    const x = D.h.widgets.get(id), w = x.w, px = x.px, n = {};
    let best = null;
    for (let Y = box ? box[1] - w.y : 0; Y < (box ? box[3] - w.y : w.h); Y++) for (let X = box ? box[0] - w.x : 0; X < (box ? box[2] - w.x : w.w); X++) {
        const o = (Y * w.w + X) * 4;
        if (px[o + 3] < 252) continue;
        const k = px[o] + ',' + px[o + 1] + ',' + px[o + 2];
        n[k] = (n[k] || 0) + 1;
        if (!best || n[k] > n[best]) best = k;
    }
    return best ? best.split(',').map(Number) : null;
}
const reddish = (c) => c[0] > 150 && c[1] < 110 && c[2] < 110, amberish = (c) => c[0] > 150 && c[1] > 55 && c[1] < 190 && c[2] < 30 && c[0] - c[1] > 60, plain = (c) => Math.max.apply(null, c) - Math.min.apply(null, c) < 40;
const said = (D) => D.words.filter((q) => q.W === BLOCK.w && q.H === BLOCK.h).map((q) => q.s), last = (a, n) => a.slice(-n);

const ONLY = process.argv.indexOf('--only') >= 0 ? process.argv[process.argv.indexOf('--only') + 1].split(',') : null;
const part = (n) => !ONLY || ONLY.indexOf(String(n)) >= 0;

/** The text of CAMGLOW as the compiler has it: no comments, no blank lines. */
const shaderSum = () => crypto.createHash('sha256').update(shaders.camglow.replace(/\/\/[^\n]*/g, '').split('\n').map((l) => l.trim()).filter(Boolean).join('\n')).digest('hex').slice(0, 16);

/**
 * --pixels: CAMGLOW itself in the WebGL of a headless Chrome ($CHROME, else where a Mac has it), with the numbers of the real block, against glowAt(),
 * by which everything here is measured. After any change of the shader: this first, then its new sum into SHADER.
 */
async function pixels() {
    const chrome = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', scenes = [], dir = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'cams_map_pixels-'));
    for (const sky of ['day', 'night']) {
        const D = await road(sky);
        for (const name of ['calm', 'amber', 'red', 'avgR', 'mobile']) {
            await D.cam(name, 1500);
            const l = D.glow();
            [[], [0.2, 1], [0.7, 0.4]].forEach((v) => scenes.push({ what: [sky, name].concat(v).join(' '), x: l.x, y: l.y, w: l.w, h: l.h, u: Object.assign({}, l.u, v.length ? { u_val: [v[0]], u_breath: [v[1]] } : null) }));
        }
        D.stop();
    }
    const page = path.join(dir, 'p.html');
    fs.writeFileSync(page, '<!doctype html><pre id="o"></pre><script>const FS = ' + J(shaders.camglow) + ', L = ' + J(scenes) + ';(' + String(() => {
        const c = document.createElement('canvas'), gl = c.getContext('webgl', { premultipliedAlpha: false, alpha: true, preserveDrawingBuffer: true }), out = [];
        const mk = (t, s) => { const q = gl.createShader(t); gl.shaderSource(q, s); gl.compileShader(q); if (!gl.getShaderParameter(q, gl.COMPILE_STATUS)) out.push('ERROR ' + gl.getShaderInfoLog(q)); return q; };
        const p = gl.createProgram(); gl.attachShader(p, mk(gl.VERTEX_SHADER, 'attribute vec2 a; varying vec2 v_uv; void main() { v_uv = vec2(a.x * 0.5 + 0.5, 0.5 - a.y * 0.5); gl_Position = vec4(a, 0.0, 1.0); }')); gl.attachShader(p, mk(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(p); gl.useProgram(p);
        gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(gl.getAttribLocation(p, 'a'), 2, gl.FLOAT, false, 0, 0);
        L.forEach((s) => {
            c.width = s.w; c.height = s.h; gl.viewport(0, 0, s.w, s.h);
            Object.keys(s.u).forEach((k) => { const at = gl.getUniformLocation(p, k); if (at) gl['uniform' + s.u[k].length + 'fv'](at, s.u[k]); else out.push('ERROR no ' + k); });
            gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
            const b = new Uint8Array(s.w * s.h * 4); gl.readPixels(0, 0, s.w, s.h, gl.RGBA, gl.UNSIGNED_BYTE, b);
            let t = ''; for (let i = 0; i < b.length; i += 8190) t += String.fromCharCode.apply(null, b.subarray(i, i + 8190));
            out.push('PX ' + btoa(t));
        });
        document.getElementById('o').textContent = out.join('\n');
    }) + ')()</script>');
    let r = null;
    for (let i = 0; i < 2 && !(r && /PX /.test(r.stdout)); i++) r = spawnSync(chrome, [      // now and then it hangs (tools/previews.py); drawn without a GPU, on a busy Mac it takes over 40 s
        '--headless=new', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-first-run', '--disable-background-networking', '--user-data-dir=' + path.join(dir, 'c'), '--virtual-time-budget=5000', '--dump-dom', 'file://' + page], { encoding: 'utf8', maxBuffer: 1 << 28, timeout: 200000 });
    try { rmAll(dir); } catch (e) { /* Chrome's folder: the system's to clear */ }
    const got = String(r.stdout).split('\n').map((q) => q.replace(/^.*<pre id="o">|<\/pre>.*$/g, '')), errors = got.filter((q) => /^ERROR/.test(q)), px = got.filter((q) => /^PX /.test(q)).map((q) => Buffer.from(q.slice(3), 'base64'));
    ok(px.length === scenes.length && !errors.length, 'the shader compiles and draws in Chrome\'s WebGL, ' + scenes.length + ' pictures', errors.join(' ') || px.length + ' pictures ' + (r.error || ''));
    px.forEach((b, n) => {
        const s = scenes[n];
        let most = 0, where = null, ink = 0;
        for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) {
            const i = ((s.h - 1 - y) * s.w + x) * 4, a = b[i + 3], o = glowAt(s, s.x + x + 0.5, s.y + y + 0.5, s.u.u_breath[0]), d = Math.max(Math.abs(a - o.a * 255), Math.abs(b[i] * a / 255 - o.rgb[0]), Math.abs(b[i + 1] * a / 255 - o.rgb[1]), Math.abs(b[i + 2] * a / 255 - o.rgb[2]));
            if (a > 0) ink++;
            if (d > most) { most = d; where = [x, y]; }
        }
        ok(most <= 2 && ink > 1000, s.what + ': ' + most.toFixed(1) + ' of 255 apart at most over ' + s.w * s.h + ' pixels', J([where, ink]));
    });
    console.log('the sum of the shader: ' + shaderSum() + (shaderSum() === SHADER ? '' : ', not the one of this file (SHADER)'));
}
function rmAll(p) { if (fs.lstatSync(p).isDirectory()) { fs.readdirSync(p).forEach((f) => rmAll(path.join(p, f))); fs.rmdirSync(p); } else fs.unlinkSync(p); }

async function main() {
    i18n.forceLanguage('ru');
    if (process.argv.indexOf('--pixels') >= 0) { await pixels(); process.exit(T.counts().failed ? 1 : 0); }

    /* ---------------- 1. comes and goes ---------------- */
    if (part(1)) {
        const D = await road('night'), h = D.h, g = D.g, before = g.count();
        ok(D.glow().op === 0 && D.pic().op === 0 && !Object.keys(D.glow().anims).length && plain(inkOf(D, 'speed')) && clean(D), '1 without a camera nothing of it shows, and the speed is as white as ever', why(D, [D.glow().op, D.pic().op]));
        const steps = async (name) => {
            D.sent = []; D.st = name ? S[name] : null;
            const from = Date.now();
            await D.on(1200);
            const ops = D.sent.filter((q) => q.op === 'set' && q.m.opacity !== undefined), a = ops.filter((q) => q.l === D.glow()).map((q) => [q.at - from, q.m.opacity]), b = ops.filter((q) => q.l === D.pic()).map((q) => [q.at - from, q.m.opacity]);
            const others = D.sent.filter((q) => q.l !== D.glow() && q.l !== D.pic() && q.op === 'set' && ['visible', 'opacity', 'x', 'y', 'w', 'h', 'rotate', 'sx', 'sy'].some((k) => q.m[k] !== undefined));
            const vals = [name ? 0 : 1].concat(a.map((q) => q[1])), jump = Math.max.apply(null, vals.slice(1).map((v, i) => Math.abs(v - vals[i])));
            return { same: J(a) === J(b), n: a.length, end: vals[vals.length - 1], jump, ms: a.length ? a[a.length - 1][0] - a[0][0] : 0, even: vals.slice(1).every((v, i) => (name ? v >= vals[i] : v <= vals[i])), others: others.length, made: D.sent.filter((q) => /^(layer|drop)$/.test(q.op)).length };
        };
        D.kmh = 56; await D.on(500);
        const nav = Buffer.from(D.px('speed')), up = await steps('calm'), then = Buffer.from(D.px('speed')), pic = Buffer.from(D.px('cam')), down = await steps(null);
        ok(up.same && up.end === 1 && up.even && up.jump <= 0.2 && up.ms >= 180 && up.ms <= 320 && down.same && down.end === 0 && down.even && down.jump <= 0.2 && down.ms >= 180 && down.ms <= 320,
            '1 it comes in ' + up.ms + ' ms and goes in ' + down.ms + ', evenly, its two layers together', J([up, down]));
        ok(!up.others && !down.others && !up.made && !down.made && g.count() === before && nav.equals(then) && pic.equals(D.px('cam')) && h.widgets.get('speed').w.x === LAYOUT.widgets.find((w) => w.id === 'speed').x && clean(D),
            '1 ... nothing else moves, no layer is made; while it goes its picture stays', why(D, [up, down, g.count(), before]));
        D.stop();
    }

    /* ---------------- 2. every kind of camera ---------------- */
    const W = CamsShow.W;
    for (const lang of part(2) ? ['ru', 'en'] : []) {
        i18n.forceLanguage(lang);
        const D = await road('day'), s = W[lang].short, km = ' km', m = 'm', dot = '.';      // the units as the speed's and the turn's are, in either language
        // [what is on the road, the sign's number (0: a picture of what it is), what is written, large first]
        const want = {
            calm: ['60', '350', m, s.fixed], nolimit: ['', '240', m, s.fixed], light: ['', '120', m, s.red_light], light50: ['50', '120', m, s.red_light], ahead: ['130', '1' + dot + '2', 'k' + m, s.avg],
            avg: ['130', 'Ø 124', W[lang].left('4' + dot + '2' + km)], avgNone: ['130', 'Ø --', W[lang].left('4' + dot + '2' + km)], ticket: ['130', 'Ø 137', W[lang].ticket],
            zoneAhead: ['90', '800', m, s.zone], zone: ['', s.zone, W[lang].left('1' + dot + '2' + km)], circle: ['', s.zone], mobile: ['50', s.mobile, W[lang].mobileIn],
            unofficial: ['130', '350', m, s.avg + W[lang].unofficial], estimate: ['60', '350', m, s.fixed + W[lang].estimate],
        };
        const bad = [], wide = [], icons = {}, icon0 = camDraw.icon;
        let kind = '';
        camDraw.icon = function (cv, k) { kind = k; return icon0.apply(null, arguments); };
        for (const name of Object.keys(want)) {
            await D.cam(null, 700); kind = ''; await D.cam(name);
            const list = D.words.filter((q) => (q.W === BLOCK.w)), num = list.filter((q) => q.H === BLOCK.sign[2]).map((q) => q.s), got = said(D), exp = want[name];
            icons[name] = kind;
            if (J(last(got, exp.length - 1)) !== J(exp.slice(1)) || last(num, 1).join('') !== exp[0] || (exp[0] === '') !== (kind !== '')) bad.push([name, got, num, kind]);
            last(list.filter((q) => q.H === BLOCK.h), exp.length - 1).forEach((q) => {
                const end = BLOCK.x + q.x + D.h.text.measure(q.s, q.font), M = D.h.text.loadFont(q.font).metrics, g = M.glyphs;
                if (end > BLOCK.text[0] + BLOCK.text[1] || q.y < 0 || q.y + M.baseline > BLOCK.h - 8 || /\.\.\.$/.test(q.s) || q.s.split('').some((c) => !g[c])) wide.push([name, q.s, q.font, end]);
            });
        }
        camDraw.icon = icon0;
        ok(!bad.length && !D.camErr && clean(D), '2 ' + lang + ': ' + Object.keys(want).length + ' kinds of camera, each its sign, how far in cams_show.js\'s steps, and its word; its units in the letters of km/h', why(D, [bad, D.camErr]));
        ok(!wide.length, '2 ' + lang + ': every word whole, in letters its font has', J(wide));
        const words = [s.zone].concat(W[lang].left('1' + km));
        ok(icons.zone === 'section' && icons.circle === 'section' && icons.light === 'light' && icons.nolimit === 'camera' && !words.some((q) => /камер|camera|radar|радар/i.test(q)), '2 ' + lang + ': a zone (France) has its own sign and words, no camera in either', J([icons, words]));
        D.stop();
    }
    i18n.forceLanguage('ru');

    /* ---------------- 3. the tones ---------------- */
    for (const sky of part(3) ? ['night', 'day'] : []) {
        const D = await road(sky), big = [GLOW.bar[0], BLOCK.y, GLOW.bar[0] + 200, GLOW.bar[1] - 6], got = {};
        for (const k of ['calm', 'amber', 'red', 'avg', 'avgA', 'avgR', 'amber', 'red', 'calm']) {
            await D.cam(k, 1200);
            const u = D.glow().u, an = Object.keys(D.glow().anims).map((a) => D.glow().anims[a]).filter((a) => a.name === 'u_breath');
            got[k] = { speed: inkOf(D, 'speed'), big: inkOf(D, 'cam', big), bar: u.u_tone.map((v) => Math.round(v * 255)), val: u.u_val[0], halo: u.u_halo[0], breath: an.map((a) => a.keys + (a.loop ? ' loop' : '')) };
        }
        const is = (k, speed, big, bar) => speed(got[k].speed) && big(got[k].big) && bar(got[k].bar);
        ok(is('calm', plain, plain, plain) && is('amber', amberish, plain, amberish) && is('red', reddish, plain, reddish), '3 ' + sky + ': before a camera the speed and the bar are calm, amber over the limit, red well over; the metres stay as they are', J(got));
        ok(is('avg', plain, plain, plain) && is('avgA', plain, amberish, amberish) && is('avgR', plain, reddish, reddish), '3 ' + sky + ': inside a section the average and its bar, not the speed (145 with an average of 124: calm)', J([got.avg, got.avgA, got.avgR]));
        ok(Math.abs(got.calm.val - 0.7) < 0.011 && Math.abs(got.avg.val - 0.6) < 0.011, '3 ' + sky + ': the bar is what is left of the warning\'s way, or of the section', J([got.calm.val, got.avg.val]));
        const keys = got.red.breath.length === 1 ? got.red.breath[0].replace(' loop', '').split(' ').map((q) => q.split(':').map(Number)) : [[0, 0]], turns = keys.map((q, i) => (i ? Math.sign(q[1] - keys[i - 1][1]) : 0)).filter((v, i, a) => v && v !== a[i - 1]).length;
        ok(['calm', 'amber', 'avg', 'avgA'].every((k) => got[k].halo === 0 && !got[k].breath.length) && got.red.halo === 1 && got.avgR.halo === 1 && / loop$/.test(got.red.breath[0]) && keys[keys.length - 1][0] >= 1000 && turns === 2 && keys[0][1] === keys[keys.length - 1][1]
            && Math.max.apply(null, keys.slice(1).map((q, i) => Math.abs(q[1] - keys[i][1]) / (q[0] - keys[i][0]))) * 100 < 0.12, '3 ' + sky + ': a red halo round the sign only in red; it breathes once in ' + keys[keys.length - 1][0] / 1000 + ' s, with no step in it, and stops with the red', J([got.red.breath, turns]));
        // the bar runs down with the way, never by itself
        const bars = [], told = []; D.st = { cam: CAM({ n: 40 }), speed: 56 };
        for (let q = 480; q > 20; q -= 23) { D.st.cam.m = q; await D.on(300); bars.push([q, D.glow().u.u_val[0], D.show.note().bar]); told.push(last(said(D), 3)[0] === D.show.note().block.big); }
        ok(bars.every((q, i) => Math.abs(q[1] - q[2]) < 0.001 && (!i || q[1] <= bars[i - 1][1])) && bars[bars.length - 1][1] < 0.1 && told.every(Boolean) && clean(D), '3 ' + sky + ': on the way to the camera the bar empties and the metres go down, as the model says', why(D, [bars, told]));
        D.stop();
    }

    if (part(3)) {
        // a cluster-render without cheap animations: the halo stands still, nothing is asked of it
        const D = await road('night', { flags: {} });
        await D.cam('red', 1200);
        ok(D.glow().u.u_halo[0] === 1 && D.glow().u.u_breath[0] === 1 && !D.sent.some((q) => q.op === 'animate' && q.l === D.glow()) && clean(D), '3 a cluster-render without animations: the red halo is there and stands still', why(D, D.glow().u));
        D.stop();
    }

    /* ---------------- 4. read on every map ---------------- */
    for (const sky of part(4) ? ['day', 'night', ''] : []) {
        const D = await road(sky), low = [], least = { speed: 99, large: 99, small: 99, bar: 99, sign: 99, name: 99 }, b = GLOW.bar, up = [b[0] - 3, BLOCK.y, BLOCK.x + BLOCK.w, b[1] - 5], down = [b[0] - 3, b[1] + 9, BLOCK.x + BLOCK.w, BLOCK.y + BLOCK.h];
        const note = (k, name, v, need) => { if (!v || v.white < need || v.dark < need) low.push([name, k, v]); if (v) least[k] = Math.min(least[k], v.white, v.dark); };
        for (const name of ['calm', 'amber', 'red', 'avgA', 'avgR', 'mobile', 'unofficial', 'fault']) {
            if (name === 'fault') { D.st = null; D.show.fault = { at: 0, until: Infinity, what: 'pos' }; D.show._faultNote('pos'); await D.on(1500); } else await D.cam(name, 1500);
            const l = D.glow(), fault = name === 'fault', words = name === 'mobile';
            note('speed', name, read(D, 'speed', null, inkOf(D, 'speed'), l), 3);
            const box = fault ? [b[0] - 3, BLOCK.y, BLOCK.x + BLOCK.w, b[1] + 60] : words ? [b[0] - 3, BLOCK.y, BLOCK.x + BLOCK.w, b[1]] : up, ink = inkOf(D, 'cam', box);
            note(fault || words ? 'small' : 'large', name, read(D, 'cam', box, ink, l), fault || words ? 4.5 : 3);
            if (!fault) note('small', name, read(D, 'cam', words ? [b[0] - 3, b[1] + 5, BLOCK.x + BLOCK.w, BLOCK.y + BLOCK.h] : down, inkOf(D, 'cam', down), l), 4.5);
            // a street's name of the phone's in the middle of our words, as dark as they are by day, as light by night: ours stay well over it
            least.name = Math.min(least.name, names(D, l, sky === 'day'));
            // the bar: its lit part against the map beside it, above and below
            if (l.u.u_ink[3] && l.u.u_val[0] > 0.1) {
                const m = D.g.map(), v = {}, veil = shadeOf(D);
                Object.keys(MAPS).forEach((k) => { v[k] = Math.min.apply(null, [false, true].map((st) => {
                    const at = (y) => { const x = b[0] + 12, a = veil.at(x, y), under = over2({ rgb: (veil.day ? [246, 248, 252] : [28, 36, 48]).map((c) => c * a), a }, mapAt(m, x, y, MAPS[k])); return lum(lay(over2(glowAt(l, x, y), under), [0, 0, 0], st)); };
                    const mid = at(b[1] + b[3] / 2), by = [at(b[1] - 3), at(b[1] + b[3] + 3)];
                    return Math.min.apply(null, by.map((q) => (Math.max(q, mid) + 0.05) / (Math.min(q, mid) + 0.05)));
                })); });
                note('bar', name, v, 3);
            }
            // the sign: black on its disc
            const x = D.h.widgets.get('cam'), px = x.px, at = (X, Y) => { const o = ((Y - BLOCK.y) * BLOCK.w + X - BLOCK.x) * 4; return Array.from(px.slice(o, o + 4)); }, disc = at(BLOCK.sign[0], BLOCK.sign[1] - 36), c = contrast(disc, [12, 12, 14]);
            least.sign = Math.min(least.sign, c);
            if (c < 11 || disc[3] !== 255 || disc[0] < 200 || (sky === 'night' && disc[0] > 230)) low.push([name, 'the disc', disc, c]);
        }
        if (least.name < 4) low.push(['a name of the map', least.name]);
        ok(!low.length && clean(D), '4 ' + (sky === 'day' ? 'by day' : sky === 'night' ? 'by night' : 'with the time not known') + ', on a white map and on a dark one: the speed ' + least.speed.toFixed(1) + ' : 1 in any tone, how far or how fast ' + least.large.toFixed(1)
            + ', the words ' + least.small.toFixed(1) + ', the bar ' + least.bar.toFixed(1) + ' at least, against a street\'s name of the map under them ' + least.name.toFixed(1) + ', the sign ' + least.sign.toFixed(0) + '; its disc not glaring at night', why(D, [low, least]));

        /* ---------------- 5. nothing where it must not be ---------------- */
        await D.cam('red', 1500);
        const l = D.glow(), a = (x, y) => glowAt(l, x, y).a, at = [].concat.apply([], NUMBERS.map((n) => [[n[0], n[1]], [n[2], n[1]], [n[0], n[3]], [n[2], n[3]], [(n[0] + n[2]) / 2, n[1]]])).concat([[500, 589], [541, 589], [582, 589], SIGN, [946, 525], [896, 525]]);
        const most = Math.max.apply(null, at.map((p) => a(p[0], p[1])));
        // the veil alone: no edge anywhere (4 px on), nothing left at the layer's own border
        const u = l.u, keep = [u.u_halo, u.u_ink]; u.u_halo = [0]; u.u_ink = u.u_ink.slice(0, 3).concat([0]);
        let step = 0, rim = 0;
        for (let x = l.x - 4; x < l.x + l.w + 4; x += 4) for (let y = l.y - 4; y < l.y + l.h + 4; y += 4) { step = Math.max(step, Math.abs(a(x + 4, y) - a(x, y)), Math.abs(a(x, y + 4) - a(x, y))); if (x <= l.x + 1 || y <= l.y + 1 || x >= l.x + l.w - 5 || y >= l.y + l.h - 5) rim = Math.max(rim, a(x, y)); }
        u.u_halo = keep[0]; u.u_ink = keep[1];
        ok(most < 0.01 && rim < 0.02 && step < 0.1 && step > 0.01, '5 ' + (sky || 'not known') + ': nothing of it on BMW\'s numbers, its road sign, the phone\'s arrow; the veil has no edge (4 px on: at most ' + (step * 100).toFixed(1) + ' %)', J([most, rim, step]));
        D.stop();
    }
    if (part(5)) {
        // the picture itself: inside its box, clear of the line under the speed, of BMW's sign and of the turn; and with a turn near both are there
        const D = await road('night'), said1 = { turn: 'right', turn_exit_deg: 0, turn_dist: '200 m', turn_src: 'carplay', turn_age_ms: 300 }, say = D.say;
        D.say = () => say(said1);
        await D.cam('red', 3000);
        const px = D.px('cam'), box = [9999, 9999, 0, 0], rule = LAYOUT.widgets.find((w) => w.type === 'contour').rule;
        let solid = 0;      // the first row of the sign itself, below the line under the speed
        for (let i = 0; !solid && i < BLOCK.w * BLOCK.h; i++) if (px[i * 4 + 3] > 250) solid = BLOCK.y + Math.floor(i / BLOCK.w) - rule[2] - rule[3];
        for (let y = 0; y < BLOCK.h; y++) for (let x = 0; x < BLOCK.w; x++) if (px[(y * BLOCK.w + x) * 4 + 3] > 8) { box[0] = Math.min(box[0], x + BLOCK.x); box[1] = Math.min(box[1], y + BLOCK.y); box[2] = Math.max(box[2], x + BLOCK.x); box[3] = Math.max(box[3], y + BLOCK.y); }
        const nav = D.h.widgets.get('nav'), turn = nav && D.h.navShown;
        ok(turn && D.pic().op === 1 && solid >= 10 && box[0] >= 338 && box[1] >= 437 && box[3] < 575 && box[2] < 890 && nav.w.y + nav.w.h - 40 <= 360 && clean(D), '5 a turn and a camera near: both are there, the turn over the speed, the camera under its line, over BMW\'s own number', why(D, [turn, box, solid]));
        ok(BLOCK.sign[2] >= 96 && BLOCK.sign[2] <= 104 && D.h.text.capHeight(BLOCK.fonts.big[0]) >= 38 && D.h.text.isBaked('k_cam'), '5 the sign is ' + BLOCK.sign[2] + ' px, the metres in digits of ' + D.h.text.capHeight(BLOCK.fonts.big[0]) + ' px drawn for that size');
        // how tall the limit's digits are, from the picture: the largest thing there after the speed, three of them too
        const tall = async (name) => { await D.cam(name, 1500); const q = D.px('cam'), rows = []; for (let y = BLOCK.sign[1] - 40; y < BLOCK.sign[1] + 40; y++) for (let x = BLOCK.sign[0] - 30; x < BLOCK.sign[0] + 30; x++) { const o = ((y - BLOCK.y) * BLOCK.w + x - BLOCK.x) * 4; if (q[o] < 60 && q[o + 1] < 60) { rows.push(y); break; } } return rows[rows.length - 1] - rows[0] + 1; };
        const digits = [await tall('calm'), await tall('avgA')];
        ok(digits[0] >= 42 && digits[1] >= 32 && clean(D), '5 the limit\'s own digits: ' + digits[0] + ' px tall for 60, ' + digits[1] + ' for 130', why(D, digits));
        D.stop();
    }

    /* ---------------- 6. warnings, settings, the show, the fault ---------------- */
    if (part(6)) {
        const D = await road('night');
        await D.cam('red');
        D.cc(23); await D.on(1000);
        const msg = [D.g.see(), D.pic() && D.pic().op];
        D.cc(0); await D.on(2500);
        D.collision(true); await D.on(300);
        const hit = D.g.see();
        await D.on(1500); D.collision(false); await D.on(5000);
        const back = [D.g.see(), D.pic() && D.pic().op];
        ok(msg[0].map && msg[0].plate === 0 && msg[1] === 1 && !hit.map && !hit.texts && back[0].map && back[1] === 1 && clean(D), '6 a message of BMW at the bottom: the camera stays as the speed does; a collision warning: it goes with everything at once, and comes back', why(D, [msg, hit, back]));
        D.store.set('camsOn', false); await D.on(1200); const off = D.pic().op;
        D.store.set('camsOn', true); await D.on(1200); const on = D.pic().op;
        D.store.set('camsWhere', 'hud'); await D.on(1200); const hud = D.pic().op;
        D.store.set('camsWhere', 'cluster'); await D.on(1200); const own = D.pic().op;
        ok(off === 0 && on === 1 && hud === 0 && own === 1 && clean(D), '6 «Камеры: предупреждать» and «Показывать на» rule here as everywhere', why(D, [off, on, hud, own]));
        // the fault's card, from the model's own rule
        await D.cam(null); D.kmh = 60; D.view = { data: { src: 'server' }, pos: { state: 'none' } };
        D.show.trip = { base: 0, n: 0, a: 0, r: 0, shown: 0, tickets: 0, fast: 61000, fault: false, faultShown: false };
        D.words = [];
        await D.on(1500);
        // its sign is a camera struck out: ink all along the diagonal, the disc's white on both sides of it
        const at = (dx, dy) => { const o = ((BLOCK.sign[1] - BLOCK.y + dy) * BLOCK.w + BLOCK.sign[0] - BLOCK.x + dx) * 4; return D.px('cam')[o + 1]; }, line = [-24, -18, -12, -6, 0, 6, 12, 18, 24];
        const struck = line.every((k) => at(k, k) < 60) && line.every((k) => at(k + 3, k - 4) > 150 && at(k - 4, k + 3) > 150);
        const w = CamsShow.W.ru, card = last(said(D), 3), seen = D.pic().op, calm = inkOf(D, 'speed'), halo = D.glow().u.u_halo[0], bar = D.glow().u.u_ink[3];
        await D.on(9000);
        ok(J(card) === J([w.fault, w.noPos, w.faultSub]) && struck && seen === 1 && plain(calm) && halo === 0 && bar === 0 && D.pic().op === 0 && clean(D), '6 no position: a camera struck out, «КАМЕРЫ НЕ РАБОТАЮТ» with why and where to read more, for its 8 s, with no bar, and the speed stays calm', why(D, [card, struck, seen, calm, D.pic().op]));
        // it comes once a drive: due while the phone's map is gone (for a moment, for long) it waits for the map
        const kept = [];
        for (const gone of [6000, 30000]) {
            D.g.phone = false; D.say(); D.show.fault = null; await D.until(() => !D.h.stock.open, 4000);
            D.show.trip = { base: 0, n: 0, a: 0, r: 0, shown: 0, tickets: 0, fast: 61000, fault: false, faultShown: false };
            await D.on(gone);
            const unspent = !D.show.trip.faultShown, name = D.h.activeName;
            D.g.phone = true; D.say(); await D.until(D.shows, 70000); await D.on(1500);
            kept.push([unspent, name, D.pic().op, J(last(said(D), 3)) === J(card)]);
            await D.on(9000); kept[kept.length - 1].push(D.pic().op);
        }
        ok(J(kept) === J([[true, 'stockmap', 1, true, 0], [true, 'off', 1, true, 0]]) && clean(D), '6 ... due while the map is not there it is not spent unseen: it comes with the map', why(D, kept));
        D.stop();
    }
    if (part(6)) {
        const D = await road('night'), h = D.h;
        D.kmh = 0; h.demo.real.live.stage = 'P'; await D.on(500);
        const alerts = h.alertsDemoBlocked(), blocked = h.camsDemoBlocked(), started = h.playCamsDemo(), seen = [];
        for (const ms of [2500, 5500, 5500, 5500, 5500]) { D.words = D.words.slice(-40); await D.on(ms); seen.push([D.pic().op, last(said(D), 4)]); }
        const steps = D.show.demoNotes().map((q) => q.note.block);
        ok(alerts === 'noWidgets' && blocked === null && started === true && seen.length === steps.length && seen.every((q, i) => q[0] === 1 && q[1].indexOf((steps[i].form === 'avg' ? 'Ø ' : '') + steps[i].big) >= 0) && h.widgets.get('demo_tag') && clean(D),
            '6 «Показать на приборке» plays here, all its ' + steps.length + ' steps, with the DEMO tag; BMW\'s own show stays not offered: nothing here draws it', why(D, [alerts, blocked, started, seen]));
        await D.on(6000);
        ok(!h.camsDemoPlaying() && D.pic().op === 0, '6 ... and is gone at its end');
        D.stop();
    }

    /* ---------------- 7. everywhere else as before ---------------- */
    if (part(7)) {
        ok(shaderSum() === SHADER, '7 the shader of the bar, the halo and the veil is the one whose pixels --pixels compared with this file\'s own', shaderSum() + ': run --pixels, then put it into SHADER');
        const text = hudText.of('panel'), sum = crypto.createHash('sha256');
        [[70, 60], [70, 130], [58, 5], [44, 90], [30, 50]].forEach((q) => [0, 0.86, true].forEach((night) => { const b = Buffer.alloc(200 * 76 * 4); sum.update(camDraw.signInto(b, 200, 76, 3, q[0], q[1], { text, night })); }));
        const P = (o) => Object.assign({ lim: 0, icon: 'camera', l1: '350', u1: 'm', l2: 'AVG', over: '', code: 'n' }, o);
        [P(), P({ icon: 'light', code: 'a' }), P({ icon: 'section', code: 'r', over: '+5' }), P({ lim: 60 }), P({ lim: 130, l2: '' })].forEach((p) => { const cv = new Canvas(200, 76); camDraw.pill(cv, p, { color: [255, 255, 255], hot: [255, 72, 56] }); sum.update(Buffer.from(cv.d)); });
        const got = sum.digest('hex').slice(0, 16);
        ok(got === SAME, '7 the limit\'s sign of the other themes and the camera on the HUD: byte for byte as in 0.40', got);
        const n = CamsShow.noteOf({ kind: 'point', type: 'fixed', phase: 'ahead', lim: 60, len: 0, avg: null, ticket: false, unofficial: false, dr: 0, warn: 500, m: 350, shown: 350, speed: 72, v: 72, code: 'r', id: 1 }, 'ru');
        const block = n.block; delete n.block;
        ok(J(Object.keys(n).sort()) === J(['ahead', 'bar', 'code', 'dist', 'head', 'id', 'kind', 'red', 'sign', 'sub', 'title', 'tone']) && J(block) === J({ icon: 'camera', form: 'dist', big: '350', unit: 'm', line: 'Камера', sub: '', byAvg: false }), '7 the note of the model has one member more, nothing else in it changed', J([n, block]));
    }

    const n = T.counts();
    console.log(n.passed + ' ok, ' + n.failed + ' failed');
    process.exit(n.failed ? 1 : 0);
}
const SAME = '25071e762d19d380', SHADER = 'c6f30014baac968d';
main().catch((e) => { console.log('FAIL the check itself: ' + (e && e.stack || e)); process.exit(1); });

/* ---------------- --mutants: a rule broken on purpose, each in a copy ---------------- */

function mutants() {
    const B = 'shared/cam_block.js', H = 'shared/hud.js', C = 'shared/cams_show.js', D = 'shared/cam_draw.js', L = 'apps/cat_clusters/panel/layouts/stockmap.json';
    // [what is broken, the part that must see it, file, the text, what it becomes]
    const list = [
        ['the block shows without a camera', 1, B, 'op: this.on ? 1 : 0,', 'op: 1,'],
        ['it comes and goes at once', 1, B, 'const FADE_MS = 250,', 'const FADE_MS = 1,'],
        ['it comes in a second', 1, B, 'const FADE_MS = 250,', 'const FADE_MS = 1000,'],
        ['its two layers do not go together', 1, B, '[g, this.img].forEach((x) => x.c.set(', '[g].forEach((x) => x.c.set('],
        ['a zone is a camera', 2, C, "g.type === 'zone' ? 'section' : 'camera'", "'camera'"],
        ['a zone is called a camera', 2, C, "mobile: 'Мобильная', zone: 'Зона контроля'", "mobile: 'Мобильная', zone: 'Камера'"],
        ['a distance that is not the model\'s', 2, C, 'const p = parts(dist(g.shown, \'en\')); b.big', 'const p = parts(Math.round(g.m) + \' m\'); b.big'],
        ['the camera\'s metres in other letters than the speed\'s', 2, C, 'const p = parts(dist(g.shown, \'en\')); b.big', 'const p = parts(dist(g.shown, \'ru\')); b.big'],
        ['what is left of a section too', 2, C, "w.left(dist(g.shown, 'en')) : '';\n    if (g.phase", "w.left(dist(g.shown, 'ru')) : '';\n    if (g.phase"],
        ['the unit is left out', 2, B, 'if (b.unit) put(b.unit', 'if (false) put(b.unit'],
        ['the words have no room', 2, L, '460,\n        340', '460,\n        150'],
        ['a camera without a limit has an empty sign', 2, B, 'if (!(n.sign > 0)) {', 'if (false) {'],
        ['inside a section the speed has the average\'s tone', 3, B, '!n.fault && !n.block.byAvg && n.code', '!n.fault && n.code'],
        ['the speed stays calm over the limit', 3, H, 'role = this.camBlock.tone(role);', ';'],
        ['the red halo in amber too', 3, B, "this.on && this.n.code === 'r'", "this.on && this.n.code !== 'n'"],
        ['the halo flashes', 3, B, 'const BREATH_MS = 2400,', 'const BREATH_MS = 500,'],
        ['the halo goes on breathing after the red', 3, B, 'g.c.stop(g.ref, this.breath); this.breath = 0;', ''],
        ['an animation asked of a service without them', 3, B, 'g.c.curves === true && !g.c.noGlide', 'true'],
        ['the bar stands full', 3, B, '[isNum(n.bar) ? Math.max(0, Math.min(1, n.bar)) : 0]', '[1]'],
        ['the metres stand still', 3, B, 'b.form, b.big, b.unit,', 'b.form, b.unit,'],
        ['the tones of the night by day', 4, B, 't = day ? TONES.day : TONES.night', 't = TONES.night'],
        ['the tones of the day by night', 4, B, 't = day ? TONES.day : TONES.night', 't = TONES.day'],
        ['no veil under the words', 4, B, 'part(halo.rgb).concat([veil])', 'part(halo.rgb).concat([0])'],
        ['no veil by day: the map\'s names run into our words', 4, L, '0.68,\n        0.5\n', '0.68,\n        0\n'],
        ['a dark veil by day', 4, B, "'u_veil', part(halo.rgb)", "'u_veil', part(x.w.shadow.rgb)"],
        ['a thin halo under a tone', 4, B, 'day: 0.92, night: 0.85 }', 'day: 0.2, night: 0.2 }'],
        ['the bar without its halo', 4, B, "part(halo.rgb).concat([this.halo(halo, n.code !== 'n' ? tone : '').a])", 'part(halo.rgb).concat([0])'],
        ['the sign as dim at night as in the box', 4, B, 'night: night < 1 ? night : 0,', 'night: night < 1,'],
        ['the veil runs on to BMW\'s number', 4, L, '532,\n        577', '590,\n        640'],
        ['the veil has an edge', 4, L, '"soft": 84', '"soft": 8'],
        ['the picture stands on the line under the speed', 5, L, '391,\n        499,\n        100\n      ],\n      "text"', '391,\n        491,\n        100\n      ],\n      "text"'],
        ['a limit of three digits in the small ones', 5, B, 'F.sign[n.sign > 99 ? 1 : 0]', 'F.sign[0]'],
        ['the fault\'s camera is not struck out', 6, B, "if (b.form === 'fault') {           //", 'if (false) {           //'],
        ['the fault\'s card is spent with the map away', 6, B, 'a.now(!!(h.stock && h.stock.unseen()))', 'a.now()'],
        ['... by the warnings\' box, which this theme has not', 6, H, 'this.alerts.now(!!(this.stock && this.stock.unseen()))', 'this.alerts.now()'],
        ['... with the theme\'s layers gone', 6, 'shared/stock_map.js', 'return !!this.timer && !this.open;', 'return !!this.w && !this.open;'],
        ['a message of BMW takes the camera away', 6, B, 'a.raised().red ? null : a._cam(true)', 'null'],
        ['the fault makes the speed amber', 6, B, 'return n && !n.fault &&', 'return n &&'],
        ['the cameras\' show is not offered here', 6, H, "if (!camOwn && !this._alertWidgets()) return 'noWidgets';", "if (!this._alertWidgets()) return 'noWidgets';"],
        ['BMW\'s own show is offered here', 6, H, "if (!camOwn && !this._alertWidgets()) return 'noWidgets';", ''],
        ['the shader\'s bar always full', 7, 'shared/shaders.js', 'len * u_val), q.y)) - h;', 'len), q.y)) - h;'],
        ['the shader\'s red halo on BMW\'s number', 7, 'shared/shaders.js', '(1.0 - smoothstep(16.0, 34.0, r)) * foot);', '(1.0 - smoothstep(16.0, 34.0, r)));'],
        ['the shader\'s veil twice as wide', 7, 'shared/shaders.js', 'smoothstep(0.0, u_soft, length(', 'smoothstep(0.0, u_soft * 2.0, length('],
        ['the pictures of the HUD have grown', 7, D, 'const k = s / 40;', 'const k = s / 36;'],
        ['the sign of the other themes in another font', 7, D, "const face = font || 'ru_title'", "const face = font || 'ru_artist'"],
    ];
    const root = path.resolve(__dirname, '..'), tmp = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'cams_map_mutants-'));
    const copy = (rel) => {
        const from = path.join(root, rel), to = path.join(tmp, rel);
        if (fs.statSync(from).isDirectory()) { fs.mkdirSync(to); fs.readdirSync(from).forEach((f) => copy(path.join(rel, f))); } else fs.writeFileSync(to, fs.readFileSync(from));
    };
    ['kit', 'apps'].forEach((d) => fs.mkdirSync(path.join(tmp, d)));
    ['shared', path.join('kit', 'runtime'), path.join('apps', 'cat_clusters')].forEach(copy);
    const run = (n) => spawnSync(process.execPath, [__filename].concat(n ? ['--only', String(n)] : []), { encoding: 'utf8', env: Object.assign({}, process.env, { ROOT: tmp }), maxBuffer: 1 << 26 });
    let bad = 0;
    const base = run();
    if (base.status !== 0) { console.log('FAIL the copy as it is does not pass:\n' + (base.stdout + base.stderr).split('\n').filter((l) => /FAIL|Error/.test(l)).slice(0, 5).join('\n')); process.exit(1); }
    list.forEach((m) => {
        const edits = [[m[2], m[3], m[4]]].concat(m[5] || []).filter((e) => e[1] !== e[2]), was = edits.map((e) => fs.readFileSync(path.join(tmp, e[0]), 'utf8'));
        if (!edits.every((e, i) => was[i].split(e[1]).length === 2)) { bad++; console.log('FAIL ' + m[0] + ': its text is not in ' + m[2] + ' once (bring --mutants in step)'); return; }
        edits.forEach((e, i) => fs.writeFileSync(path.join(tmp, e[0]), was[i].split(e[1]).join(e[2])));
        const r = run(m[1]), hit = r.stdout.split('\n').filter((l) => /^FAIL/.test(l));
        edits.forEach((e, i) => fs.writeFileSync(path.join(tmp, e[0]), was[i]));
        if (hit.length) console.log('ok   caught: ' + m[0] + ' (' + hit.length + ': ' + hit[0].slice(5, 105) + ')'); else { bad++; console.log('FAIL not caught: ' + m[0]); }
    });
    rmAll(tmp);
    console.log((list.length - bad) + ' of ' + list.length + ' caught');
    process.exit(bad ? 1 : 0);
}
