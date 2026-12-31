'use strict';
/**
 * simple_scene.js - the drawings of the simple page (page_simple.js, 0.47.0): the road through the windscreen, the dash with the cluster in it, a map
 * with a route, the glass of the HUD, a camera's sign. All of it drawn by the kit's canvas from numbers: no picture is baked, nothing of BMW's.
 *
 *   clip(cv, x, y, w, h, fn)                 fn draws inside the box; one inside another is their common part (the kit's clip is one box, no stack)
 *   edge(cv, x, y, w, h, r, bg)              rounds the corners of what was drawn in the box: bg is the colour round it; and a hairline
 *   road(cv, x, y, w, h, horizon)            map(cv, x, y, w, h)            mapGlass(cv, x, y, w, h)
 *   dials(cv, x, y, w, h)                    BMW's own cluster without a map, by two arcs
 *   cluster(cv, x, y, w, h, draw)            the road, the dash and the cluster in it: draw(cv, x, y, w, h) puts the picture there
 *   place(cv, x, y, w, h, o)                 the driver's place, both displays: o { kind: 'map' | 'cam', cluster, hud, draw }
 *   pair(cv, kind, { cluster, hud }, x, y, w, h, bg)      both displays as two small boxes, in a row of «Карта» and «Камеры»
 *   sign(cv, x, y, d, dark, n)               mark(cv, kind, off, x, y, w, h)      the small ones of the main screen
 * Plain Node 8 (the car's 8.16.2).
 */
const S = require('./page_style');

const C = S.C, B = { font: 'bold', literal: true }, MID = { font: 'bold', literal: true, align: 'center' };
let box = null;

function clip(cv, x, y, w, h, fn) {
    const was = box, a = was ? Math.max(x, was[0]) : x, b = was ? Math.max(y, was[1]) : y;
    const r = was ? Math.min(x + w, was[2]) : x + w, d = was ? Math.min(y + h, was[3]) : y + h;
    if (r <= a || d <= b) return;
    box = [a, b, r, d];
    cv.clip(a, b, r - a, d - b);
    try { fn(); } finally {
        box = was;
        if (was) cv.clip(was[0], was[1], was[2] - was[0], was[3] - was[1]); else cv.noclip();
    }
}
/** A frame of the colour round the box over its corners (6 px of it reach past a corner's arc of up to 14). */
function edge(cv, x, y, w, h, r, bg) {
    clip(cv, x, y, w, h, () => cv.strokeRoundRect(x - 6, y - 6, w + 12, h + 12, r + 6, 6, bg));
    cv.strokeRoundRect(x, y, w, h, r, 1, '#ffffff1c');
}

/* ---------------- the road, the map ---------------- */
function road(cv, x, y, w, h, hz) {
    const hy = y + h * (hz || 0.54), cx = x + w / 2, pw = Math.min(w, h * 2.6), low = y + h - hy;
    cv.gradientRect(x, y, w, hy - y, [[0, '#17212f'], [1, '#4a5d70']]);
    const hill = (k, amp, col, ph) => {
        const pts = [];
        for (let i = 0; i <= 30; i++) { const t = i / 30; pts.push([x + w * t, hy - h * amp * (0.45 + 0.35 * Math.sin(t * k + ph) + 0.2 * Math.sin(t * k * 2.3 + ph * 2))]); }
        cv.fillUnder(pts, hy + 1, col);
    };
    hill(7, 0.17, '#34465a', 0.4); hill(11, 0.09, '#22303f', 2);
    cv.gradientRect(x, hy, w, low, [[0, '#24313a'], [1, '#141c22']]);
    const strip = (a, b, c, d, col) => cv.quad([[cx + a * pw, hy], [cx + b * pw, hy], [cx + c * pw, y + h], [cx + d * pw, y + h]], col);
    strip(-0.012, 0.012, 0.40, -0.40, '#30373f');
    strip(0.010, 0.011, 0.370, 0.352, '#b9c4cd70'); strip(-0.010, -0.011, -0.370, -0.352, '#b9c4cd70');
    [[0.10, 0.17], [0.27, 0.40], [0.58, 0.82]].forEach((q) => {
        const a = pw * 0.010 * q[0] + 0.5, b = pw * 0.010 * q[1] + 0.5, ya = hy + low * q[0], yb = hy + low * q[1];
        cv.quad([[cx - a, ya], [cx + a, ya], [cx + b, yb], [cx - b, yb]], '#dfe6ec90');
    });
}
const GREEN = [[[-1.6, 0.50], [-0.62, 0.42], [-0.69, 0.88], [-1.6, 0.88]], [[0.44, 0.46], [0.98, 0.42], [1.04, 0.72], [0.50, 0.78]]];
const STREETS = [[-1.6, 0.86, 1.8, 0.74], [-0.66, 0, -0.74, 1], [-1.1, 0, -1.2, 1], [0.40, 0, 0.54, 1], [1.0, 0, 1.2, 1], [-1.6, 0.14, 1.8, 0.02], [-0.28, 0, -0.34, 1], [-1.6, 0.62, 0, 0.56]];
/** A map with a route, in units of its height; no real place. */
function map(cv, x, y, w, h) {
    clip(cv, x, y, w, h, () => {
        const cx = x + w * 0.46, P = (a, b) => [cx + a * h, y + b * h];
        const ln = (p, lw, c) => { for (let i = 2; i < p.length; i += 2) { const a = P(p[i - 2], p[i - 1]), b = P(p[i], p[i + 1]); cv.line(a[0], a[1], b[0], b[1], lw * h, c); if (i + 2 < p.length) cv.circle(b[0], b[1], lw * h / 2, c); } };
        cv.fillRect(x, y, w, h, '#1b2531');
        GREEN.forEach((a) => cv.quad(a.map((q) => P(q[0], q[1])), '#1e3b30'));
        cv.quad([[-1.6, 0], [-1.0, 0], [-1.12, 0.32], [-1.6, 0.36]].map((q) => P(q[0], q[1])), '#1a3550');
        STREETS.forEach((p) => ln(p, 0.022, '#3a4a5c'));
        ln([-1.6, 0.42, 1.8, 0.28], 0.06, '#50627a'); ln([0.10, 0, 0.02, 0.36, 0, 1], 0.055, '#50627a');
        const rt = [0, 0.80, 0.012, 0.355, 1.8, 0.281];
        ln(rt, 0.095, '#123f86'); ln(rt, 0.066, '#4a9bff');
        const arrow = (k, c) => { const tip = P(0, 0.80 - 0.15 * k), in_ = P(0, 0.80 + 0.055 * k); [1, -1].forEach((s) => { const o = P(s * 0.105 * k, 0.80 + 0.11 * k); cv.quad([tip, o, in_, in_], c); }); };
        arrow(1.32, '#ffffff'); arrow(1, '#1f6fe0');
    });
}
/** The phone's map on the glass: rounded, whatever lies behind it (a cross of three boxes; the corners are the map's ground). */
function mapGlass(cv, x, y, w, h) {
    const r = h * 0.1, part = (a, b, c, d) => clip(cv, a, b, c, d, () => map(cv, x, y, w, h));
    cv.roundRect(x, y, w, h, r, '#1b2531');
    part(x + r, y, w - 2 * r, h); part(x, y + r, r, h - 2 * r); part(x + w - r, y + r, r, h - 2 * r);
    cv.strokeRoundRect(x, y, w, h, r, 1.2, '#ffffff60');
}

/* ---------------- the displays ---------------- */
function sign(cv, x, y, d, dark, n) {
    cv.circle(x, y, d / 2, '#dc1e28'); cv.circle(x, y, d * 0.385, dark ? '#0c0c0e' : '#f4f4f4');
    cv.text(n || '60', x, y + d * 0.155, d * 0.44, dark ? '#ffffff' : '#0c0c0e', MID);
}
function dials(cv, x, y, w, h, dim) {
    cv.fillRect(x, y, w, h, '#000000');
    [[0.16, 60, '98'], [0.84, -20, 'D3']].forEach((q) => {
        const ax = x + w * q[0], ay = y + h * 0.55, r = h * 0.34;
        cv.arc(ax, ay, r - h * 0.05, r, -135, 135, '#2a323d'); cv.arc(ax, ay, r - h * 0.05, r, -135, q[1], dim ? '#59636f' : '#8792a2');
        if (!dim) cv.text(q[2], ax, ay + h * 0.07, h * 0.2, '#ffffff', MID);
    });
}
function dash(cv, x, y, w, h, top) {
    const pts = [];
    for (let i = 0; i <= 24; i++) { const t = i / 24; pts.push([x + w * t, top + h * 0.05 - h * 0.1 * 2 * t * (1 - t)]); }
    cv.fillUnder(pts, top + h * 0.06, '#2a3038');
    cv.gradientRect(x, top + h * 0.05, w, y + h - top - h * 0.05, [[0, '#2a3038'], [0.2, '#1a1e24'], [1, '#101317']]);
}
function bezel(cv, x, y, w, h) {
    const e = Math.max(4, h * 0.045);
    cv.roundRect(x - e, y - e, w + 2 * e, h + 2 * e, h * 0.12, '#050607'); cv.strokeRoundRect(x - e, y - e, w + 2 * e, h + 2 * e, h * 0.12, 1, '#ffffff20');
}
/** Where cluster() puts the display in its box: fn(x, y, w, h). */
function onCluster(x, y, w, h, fn) { const cw = w * 0.94, ch = cw * 3 / 8; fn(x + (w - cw) / 2, y + h - ch - (h - ch) * 0.24, cw, ch); }
function cluster(cv, x, y, w, h, draw) {
    clip(cv, x, y, w, h, () => {
        road(cv, x, y, w, h * 0.5, 0.40); dash(cv, x, y, w, h, y + h * 0.16);
        onCluster(x, y, w, h, (cx, cy, cw, ch) => { bezel(cv, cx, cy, cw, ch); draw(cv, cx, cy, cw, ch); cv.strokeRoundRect(cx, cy, cw, ch, 12, 1, '#ffffff1c'); });
    });
}
/** A box in short strokes, its corners round: a display with nothing on it. */
function dashed(cv, x, y, w, h, c) {
    const r = h * 0.1, run = (n, fn) => { for (let a = r; a < n - r; a += 12) fn(a, Math.min(6, n - r - a)); };
    run(w, (a, l) => { cv.fillRect(x + a, y, l, 1.4, c); cv.fillRect(x + a, y + h - 1.4, l, 1.4, c); });
    run(h, (a, l) => { cv.fillRect(x, y + a, 1.4, l, c); cv.fillRect(x + w - 1.4, y + a, 1.4, l, c); });
    [[x + r, y + r, -75], [x + w - r, y + r, 15], [x + w - r, y + h - r, 105], [x + r, y + h - r, 195]].forEach((q) => cv.arc(q[0], q[1], r - 1.4, r, q[2], q[2] + 60, c));
}
function place(cv, x, y, w, h, o) {
    clip(cv, x, y, w, h, () => {
        const ch = Math.min(w * 0.88 * 3 / 8, h * 0.42), cw = ch * 8 / 3, hh = Math.min(w * 0.66 / 2.1, h * 0.32), hw = hh * 2.1, top = y + h * 0.50;
        road(cv, x, y, w, h * 0.62, 0.62); dash(cv, x, y, w, h, top);
        const hx = x + (w - hw) / 2, hy = y + (top - y - hh) * 0.42, cx = x + (w - cw) / 2, cy = top + (y + h - top - ch) * 0.62;
        if (o.hud && o.kind === 'map') mapGlass(cv, hx, hy, hw, hh);
        else if (o.hud) {
            cv.roundRect(hx, hy, hw, hh, hh * 0.1, '#070a0eb8'); cv.strokeRoundRect(hx, hy, hw, hh, hh * 0.1, 1.2, '#ffffff60');
            const d = hh * 0.6, t = hh * 0.27, tw = cv.textWidth(o.metres, t, B), gx = hx + (hw - d - hw * 0.05 - tw) / 2;
            sign(cv, gx + d / 2, hy + hh / 2, d, true); cv.text(o.metres, gx + d + hw * 0.05, hy + hh / 2 + t * 0.35, t, '#ffffff', B);
        } else dashed(cv, hx, hy, hw, hh, '#ffffff58');
        bezel(cv, cx, cy, cw, ch);
        if (o.draw) o.draw(cv, cx, cy, cw, ch);
        else {
            dials(cv, cx, cy, cw, ch, true);
            if (o.cluster && o.kind === 'map') map(cv, cx + cw * 0.3, cy + ch * 0.12, cw * 0.4, ch * 0.76);
            else if (o.cluster) { sign(cv, cx + cw / 2, cy + ch * 0.37, ch * 0.52, false); cv.text(o.metres, cx + cw / 2, cy + ch * 0.87, ch * 0.20, '#ffffff', MID); }
        }
        cv.strokeRoundRect(cx, cy, cw, ch, ch * 0.08, 1, '#ffffff1c');
    });
}
/** off: false | 'none' (his choice) | 'bad' (it should be there). */
function mark(cv, kind, off, x, y, w, h, metres) {
    clip(cv, x, y, w, h, () => {
        if (kind === 'map') map(cv, x, y, w, h);
        else { cv.gradientRect(x, y, w, h, [[0, '#2c3f55'], [1, '#1c2733']]); sign(cv, x + w * 0.27, y + h / 2, h * 0.72, false); cv.text(metres, x + w * 0.49, y + h / 2 + 8, 23, '#ffffff', B); }
        if (!off) return;
        cv.fillRect(x, y, w, h, '#0b0c0ed0');
        if (off === 'bad') S.icon(cv, 'alert', x + w / 2, y + h / 2, C.amber);
        else { cv.arc(x + w / 2, y + h / 2, 12, 15, 0, 360, C.off); cv.line(x + w / 2 - 9, y + h / 2 + 9, x + w / 2 + 9, y + h / 2 - 9, 3, C.off); }
    });
}
/** Two displays side by side, the cluster and the HUD's glass: the map or a sign on the ones that have it (bg: the ground behind the corners). */
function pair(cv, kind, a, x, y, w, h, bg) {
    const g = 6, cw = (w - g) / 2;
    [a.cluster, a.hud].forEach((on, i) => {
        const cx = x + i * (cw + g);
        if (!on) { cv.strokeRoundRect(cx, y, cw, h, 7, 1, '#ffffff1c'); cv.roundRect(cx + cw / 2 - 9, y + h / 2 - 1.5, 18, 3, 1.5, '#4a525d'); return; }
        clip(cv, cx, y, cw, h, () => { if (kind === 'map') map(cv, cx, y, cw, h); else { cv.fillRect(cx, y, cw, h, '#22303f'); sign(cv, cx + cw / 2, y + h / 2, h * 0.66, false); } });
        edge(cv, cx, y, cw, h, 7, bg);
    });
}

module.exports = { pair, onCluster, clip, edge, road, map, mapGlass, sign, dials, cluster, place, mark };
