'use strict';
/**
 * fx_parts.js - the big drawings of a theme (widget types that used to be one shader over the whole panel) as a few small
 * effect layers, each with a shader made for it:
 *
 *   parts(w, look) the layers widget w is drawn by, bottom first: [{ x, y, w, h (target px), fs, as, set }], or null: one
 *                 layer with the type's own shader (shaders.js). as: { u_rpm: 'u_v' }: the name a value has in this part;
 *                 set: what this part alone is told once
 *   count(w)      how many layers that is
 *   drawn(widgets) the shaders these widgets are drawn by, as one text (user_dash.js: has a dashboard been tried as it is drawn now?)
 *   Layers        those layers as one: what hud.js and glide.js say to a widget's layer goes to the parts that have use for it
 *
 * Why (0.45.1). An app's shaders are drawn by the instrument cluster's own renderer, which has a watchdog: too much work in
 * one pass and the cluster restarts, warnings and all. The Map theme of 0.45.0, one shader over the whole panel, did that to an F40
 * twice; which part of it, is not known (tools/shader_budget.js says what it had). About 70 uniform vectors with loops of up to 80
 * steps a pixel did it to a G21; "M view" had 68 vectors and a loop over the scale's 15 pieces at every pixel, "Vector" 63. So:
 *   - the shape (points, arcs, brackets) is written into the shader's text and costs no uniform;
 *   - what stands still over the whole panel is one cheap layer (the ground, the map's window in it), and what moves is as
 *     large as it has to be and draws nothing it does not show;
 *   - the left and the right scale are one shader on two layers (u_side), so that the display compiles it once.
 * The figures nothing here may exceed, and where they come from: tools/shader_budget.js. The pictures are the ones the whole
 * shaders drew.
 *
 * A part over the ground gives its colour with an alpha of its brightest channel: over black that is the colour itself, and
 * where it draws nothing the ground, or the map in its window, stays as it is. Map's three parts lie side by side instead.
 */
const shaders = require('./shaders');
const rim = require('./dash/rim');

const isNum = (v) => typeof v === 'number' && isFinite(v);
/** A number as GLSL writes a float. */
function f(n, d) {
    const s = String(Number(Number(n).toFixed(isNum(d) ? d : 3)));
    return /e/.test(s) ? '0.0' : s.indexOf('.') < 0 ? s + '.0' : s;
}
const v2 = (a, d) => 'vec2(' + f(a[0], d) + ', ' + f(a[1], d) + ')';
const v3 = (a, d) => 'vec3(' + a.slice(0, 3).map((n) => f(n, d)).join(', ') + ')';

const HEAD = `#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 v_uv;
`;
const COV = 'float cov(float d) { return clamp(0.5 - d, 0.0, 1.0); }\n';
// a drive mode's colour (look) where the app sends one, else (0, 0, 0: never sent, or put back) the theme's own
const PICK = 'vec3 pick(vec3 own, vec3 look) { return look.r + look.g + look.b > 0.0 ? look : own; }\n';
// over the ground: the colour, as opaque as its brightest channel
const OVER = '    float lum = max(c.r, max(c.g, c.b));\n    gl_FragColor = vec4(c / max(lum, 0.004), lum);\n';
/** The part's pixel in the widget's own px. */
const at = (b) => 'v_uv * ' + v2([b.w, b.h]) + ' + ' + v2([b.x, b.y]);
/** A box round points [[x, y], ...] with `pad` px on every side, whole px, inside w. */
function boxOf(pts, pad, w) {
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    const x = Math.max(0, Math.floor(Math.min.apply(null, xs) - pad)), y = Math.max(0, Math.floor(Math.min.apply(null, ys) - pad));
    return { x, y, w: Math.min(w.w, Math.ceil(Math.max.apply(null, xs) + pad)) - x, h: Math.min(w.h, Math.ceil(Math.max.apply(null, ys) + pad)) - y };
}
const mirror = (b, w) => ({ x: w.w - b.x - b.w, y: b.y, w: b.w, h: b.h });
const part = (w, b, fs, more) => Object.assign({ x: w.x + b.x, y: w.y + b.y, w: b.w, h: b.h, fs }, more);

/* ---------------- a line of straight pieces and arcs ---------------- */

/** { pts, arcs, cum, len } of a line: arcs[i] the piece from pts[i]: [centre x, y, radius, sweep], or null for a straight one. */
function lineOf(pts, arcs) {
    const cum = [0];
    for (let i = 1; i < pts.length; i++) {
        const g = arcs[i - 1];
        cum.push(cum[i - 1] + (g ? Math.abs(g[2] * g[3]) : Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])));
    }
    return { pts, arcs, cum, len: cum[cum.length - 1] };
}
/** The same without the arcs that leave their corner by less than 0.3 px: its two straight neighbours meet there instead. */
function plain(L) {
    const pts = [L.pts[0]], arcs = [];
    for (let i = 0; i + 1 < L.pts.length; i++) {
        const g = L.arcs[i], half = g ? Math.abs(g[3]) / 2 : 0, a = L.pts[i];
        if (g && i > 0 && i + 2 < L.pts.length && !L.arcs[i - 1] && !L.arcs[i + 1] && half < 1 && g[2] * (1 / Math.cos(half) - 1) < 0.3) {
            const b = L.pts[i - 1], n = Math.hypot(a[0] - b[0], a[1] - b[1]), k = g[2] * Math.tan(half) / n;
            pts[pts.length - 1] = [a[0] + (a[0] - b[0]) * k, a[1] + (a[1] - b[1]) * k];
        } else { pts.push(L.pts[i + 1]); arcs.push(g || null); }
    }
    return lineOf(pts, arcs);
}
/** Points along it, about `step` px apart. */
function along(L, step) {
    const out = [];
    for (let i = 0; i + 1 < L.pts.length; i++) {
        const a = L.pts[i], b = L.pts[i + 1], g = L.arcs[i], n = Math.max(1, Math.ceil((L.cum[i + 1] - L.cum[i]) / step));
        for (let k = 0; k < n; k++) {
            const h = k / n;
            if (!g) { out.push([a[0] + (b[0] - a[0]) * h, a[1] + (b[1] - a[1]) * h]); continue; }
            const t = Math.atan2(a[1] - g[1], a[0] - g[0]) + g[3] * h;
            out.push([g[0] + Math.cos(t) * g[2], g[1] + Math.sin(t) * g[2]]);
        }
    }
    out.push(L.pts[L.pts.length - 1]);
    return out;
}
/**
 * The nearest point of the line to q, one call a piece: `best` how far, `s` its arc length, `sd` the distance to the side the
 * line turns to (+). An arc only counts within its own angle: its ends are its neighbours' ends.
 */
const NEAR = `float best = 1.0e6, s = 0.0, sd = 1.0;
vec2 q;
void run(vec2 a, vec2 t, float len, float s0) {
    vec2 c = q - a;
    float h = clamp(dot(c, t), 0.0, len);
    c -= t * h;
    float l = length(c);
    if (l < best) { best = l; s = s0 + h; sd = t.x * c.y - t.y * c.x; }
}
// m: from the centre to the arc's middle; tmax: tan of a quarter of its angle; k: 1 or -1, the way it turns; sm: arc length at its middle.
// t is tan of half the angle from the middle, the angle itself a series in it (exact to 0.0001 up to 50 degrees): no atan
void bend(vec2 o, float r, vec2 m, float tmax, float k, float sm) {
    vec2 c = q - o;
    float l = length(c), e = r - l, t = k * (m.x * c.y - m.y * c.x) / max(l + dot(m, c), 0.001), t2 = t * t;
    if (abs(t) < tmax && abs(e) < best) { best = abs(e); s = sm + r * t * (2.0 - t2 * (0.666667 - t2 * (0.4 - t2 * (0.285714 - t2 * 0.222222)))); sd = e * k; }
}
`;
/** The arc g from point a, in n pieces no wider than the series above is good for: [{ m, half (angle), from }], from: arc length from a. */
function bends(a, g) {
    const n = Math.ceil(Math.abs(g[3]) / 1.7), half = Math.abs(g[3]) / n / 2, a0 = Math.atan2(a[1] - g[1], a[0] - g[0]), out = [];
    for (let i = 0; i < n; i++) { const t = a0 + g[3] * (i + 0.5) / n; out.push({ m: [Math.cos(t), Math.sin(t)], half, from: half * 2 * g[2] * i }); }
    return out;
}
function nearCalls(L) {
    const out = [], arc = (i) => !!L.arcs[i];
    const dot = (i) => out.push('run(' + v2(L.pts[i]) + ', vec2(0.0), 0.0, ' + f(L.cum[i]) + ');');
    for (let i = 0; i + 1 < L.pts.length; i++) {
        const a = L.pts[i], b = L.pts[i + 1], g = L.arcs[i], len = L.cum[i + 1] - L.cum[i];
        if (!g) { out.push('run(' + v2(a) + ', ' + v2([(b[0] - a[0]) / len, (b[1] - a[1]) / len], 6) + ', ' + f(len) + ', ' + f(L.cum[i]) + ');'); continue; }
        if (i === 0 || arc(i - 1)) dot(i);                      // no straight neighbour brings that end
        bends(a, g).forEach((p) => out.push('bend(' + v2(g) + ', ' + f(g[2]) + ', ' + v2(p.m, 6) + ', ' + f(Math.tan(p.half / 2) + 0.0005, 5) + ', ' + f(Math.sign(g[3])) + ', ' + f(L.cum[i] + p.from + p.half * g[2]) + ');'));
        if (i + 2 >= L.pts.length) dot(i + 1);
    }
    return out;
}
/** The largest rectangle [x0, y0, y1] at the right edge of box b with no point of the line within `far` px: there is none to look for. */
function emptyOf(L, b, far) {
    const pts = along(L, 8), step = 16, nx = Math.floor(b.w / step), ny = Math.floor(b.h / step), from = [];
    for (let j = 0; j <= ny; j++) {
        const y = b.y + j * step;
        let i = nx;
        while (i >= 0 && !pts.some((p) => Math.hypot(p[0] - (b.x + i * step), p[1] - y) < far + step)) i--;
        from.push(i + 1);
    }
    let best = null;
    for (let j = 0; j <= ny; j++) for (let k = j, x = 0; k <= ny; k++) {
        x = Math.max(x, from[k]);
        const area = (nx - x) * (k - j);
        if (area > 0 && (!best || area > best.area)) best = { area, x: b.x + x * step, y0: b.y + j * step, y1: b.y + k * step };
    }
    return best;
}

/* ---------------- M view ---------------- */

const MV = `const vec3 WHITE = vec3(0.92, 0.93, 0.95);
const vec3 GREY = vec3(0.55, 0.57, 0.6);
const vec3 RED = vec3(0.95, 0.1, 0.12);
`;
/** Black, the bottom lines towards the middle, the lines under the figures, and the map's window: an oval feathered over w.holeOval px,
 *  else a framed one. */
function mviewGround(w, L, radius) {
    const b = { x: 0, y: 0, w: w.w, h: w.h }, x0 = L.pts[0][0], x1 = w.line[3] - w.x, y = L.pts[0][1];
    const l0 = w.line[0] - w.x, l1 = w.line[1] - w.x;
    const oval = isNum(w.holeOval) && w.holeOval > 0;
    return part(w, b, `// The M view theme's ground (GLSL ES 1.00; shared/fx_parts.js): black, the lines that never move, the map's window (u_hole).
` + HEAD + `uniform vec4 u_hole;       // the map window x, y, w, h (w 0 = none)
` + COV + `
void main() {
    vec2 p = ` + at(b) + `;
    float qx = min(p.x, ` + f(w.w) + ` - p.x), alpha = 1.0, y = abs(p.y - ` + f(w.line[2] - w.y) + `);
    vec3 c = vec3(0.0);
    // the bottom line, on from the scale's end towards the middle
    if (qx >= ` + f(x0) + ` && qx <= ` + f(x1) + `) c = vec3(0.55, 0.57, 0.6) * cov(abs(p.y - ` + f(y) + `) - 1.0) * (1.0 - smoothstep(` + f(x1 - 140) + `, ` + f(x1) + `, qx));
    // the line under the figure, fading in from the outer end, with a double dash there
    if (y < 8.0 && qx >= ` + f(l0) + ' && qx <= ' + f(l1) + `) {
        float k = qx < ` + f(l0 + 48) + ` ? cov(abs(y - 4.0) - 1.6) : qx < ` + f(l0 + 56) + ` ? 0.0 : cov(y - 1.2) * (0.35 + 0.65 * smoothstep(` + f(l0 + 56) + ', ' + f(l0 + 116) + `, qx) * (1.0 - smoothstep(` + f(l1 - 4) + ', ' + f(l1) + `, qx)));
        c = vec3(0.92, 0.93, 0.95) * k;
    }
    if (u_hole.z > 0.0) {
        vec2 hs = u_hole.zw * 0.5, e = p - u_hole.xy - hs;
` + (oval ? `        alpha = smoothstep(` + f(-w.holeOval) + `, 0.0, (length(e / hs) - 1.0) * min(hs.x, hs.y));
` : `        e = abs(e) - hs + ` + f(radius) + `;
        float hd = length(max(e, 0.0)) + min(max(e.x, e.y), 0.0) - ` + f(radius) + `, ring = cov(abs(hd - 2.0) - 1.0) * 0.8;
        alpha = max(clamp(hd + 0.5, 0.0, 1.0), ring);
        c = mix(c, vec3(0.55, 0.57, 0.6), ring);
`) + `    }
    gl_FragColor = vec4(c, alpha);
}
`);
}
/** One scale with its line, marks, lit band and needle, and the chevron edge inside it: the left one, or (u_side 1) its mirror. */
function mviewScale(w, L) {
    const b = boxOf(along(L, 8), 2, w), s0 = w.scale[0], s1 = w.scale[1], none = emptyOf(L, b, 120);
    b.w += b.x; b.x = Math.max(0, b.x - 16); b.w -= b.x; b.h += b.y; b.y = Math.max(0, b.y - 16); b.h -= b.y;     // the rev marks stand outside the line
    const pn = w.panel, P = pn ? pn.slice(0, 3).map((p) => [p[0] - w.x, p[1] - w.y]) : null;
    const slope = (i) => (P[i + 1][0] - P[i][0]) / (P[i + 1][1] - P[i][1]);
    const edge = (i) => '{ ex = ' + f(P[i][0] - P[i][1] * slope(i)) + ' + q.y * ' + f(slope(i), 6) + '; k = ' + f(1 / Math.sqrt(1 + slope(i) * slope(i)), 6) + '; }';
    const calls = nearCalls(L).map((c) => '        ' + c + '\n').join('');
    const fs = `// One scale of the M view theme (GLSL ES 1.00; shared/fx_parts.js), after Asksket's f90 branch (MIT, issue #15): a white line
// with round corners, marks inside it, the band inside it lit up to the value with dots of the needle's colour by the needle, the
// needle across the line, and red / yellow marks outside the rev line from the redline. Its line is the calls below.
` + HEAD + `uniform float u_side;      // 0: the left scale, 1: its mirror
uniform float u_v;         // where it stands, 0..1
uniform vec4 u_ticks;      // speed: numbered marks, steps per number; rpm: the same
uniform float u_redFrom;   // 0..1 of the rev scale
uniform float u_orange;    // 0..1, orange marks from here to the redline
uniform vec3 u_needle;     // the drive mode's colour for the needle and its glow (0 = red)
uniform vec3 u_frame;      // and for the line, the lit band and the chevron edge (0 = white and grey)
` + MV + COV + PICK + NEAR + `
void main() {
    bool right = u_side > 0.5;
    q = vec2(right ? 1.0 - v_uv.x : v_uv.x, v_uv.y) * ` + v2([b.w, b.h]) + ` + ` + v2([b.x, b.y]) + `;
    vec3 c = vec3(0.0), needle = pick(RED, u_needle), dim = pick(GREY, u_frame);
    // a pale look (COMFORT's white) lights less behind the white numbers; 1 with no look sent
    float softN = 1.0 - 0.6 * min(u_needle.g, u_needle.b), softF = 1.0 - 0.45 * min(u_frame.g, u_frame.b);
` + (none ? '    if (q.x < ' + f(none.x) + ' || q.y < ' + f(none.y0) + ' || q.y > ' + f(none.y1) + ') {      // no line in the middle\n' : '    {\n') + calls + `    }
    float sv = mix(` + f(s0) + ', ' + f(s1) + `, u_v), back = sv - s;
` + (P && pn[3] > 0 ? `    // the chevron edge facing the middle: a thin line that fades out at both ends and by the figures
    if (sd > 0.0) {
        float ex, k;
        if (q.y < ` + f(P[1][1]) + ') ' + edge(0) + ' else ' + edge(1) + `
        float inner = (ex - q.x) * k;
        float fade = smoothstep(` + f(P[0][1] + 75) + ', ' + f(P[0][1] + 170) + `, q.y) * (1.0 - smoothstep(` + f(P[2][1] - 90) + ', ' + f(P[2][1] - 40) + `, q.y)) * smoothstep(70.0, 170.0, abs(q.y - ` + f(P[1][1] + 10) + `));
        c = mix(c, dim, (cov(abs(inner) - 0.9) + 0.22 * exp(-abs(inner) / 9.0) * step(0.0, inner)) * fade * 0.8);
    }
` : '') + `    if (best < 140.0) {
        float spot = length(mod(q, 6.0) - 3.0);        // the panel is a whole number of dots wide: its mirror has them at the same places
        // from 0 up to the value the band inside the line is lit, brightest by the line and towards the needle, with dots right behind it
        if (s >= ` + f(s0 - 6) + ` && s <= sv && sd > 0.0 && sd < 100.0) {
            float lit = (0.18 + 0.82 * exp(-back / 320.0)) * pow(1.0 - sd / 100.0, 1.6) * smoothstep(` + f(s0 - 6) + ', ' + f(s0 + 10) + `, s);
            c = mix(c, pick(vec3(0.86, 0.87, 0.9), u_frame), lit * 0.8 * softF);
            c = mix(c, needle, cov(spot - 1.4) * exp(-back / 55.0) * (1.0 - smoothstep(40.0, 95.0, sd)) * 0.9 * softN);
        }
` + (P && pn[3] > 0 ? `        // the glow by the needle at any value (also at 0, parked)
        if (sd > 0.0 && sd < 120.0) {
            float glow = softN * exp(-abs(back) / 60.0) * (1.0 - smoothstep(20.0, 120.0, sd)) * smoothstep(` + f(s0 - 90) + ', ' + f(s0 - 30) + `, s);
            c = mix(c, needle, cov(spot - 1.5) * glow * 0.85);
            c = mix(c, needle * 0.35, glow * 0.35);
        }
` : '') + `        // the line, fading out at both ends, with a faint second one inside it
        float ends = smoothstep(0.0, 40.0, s) * smoothstep(0.0, 30.0, ` + f(L.len) + ` - s);
        c = mix(c, pick(WHITE, u_frame), cov(abs(sd) - 1.6) * ends);
        c = mix(c, dim, cov(abs(sd - 7.0) - 0.8) * ends * 0.5);
        // the marks inside it: a long one at each number and a short one between two
        vec2 tk = right ? u_ticks.zw : u_ticks.xy;
        float n = tk.x * tk.y, f = (s - ` + f(s0) + ') / ' + f(s1 - s0) + `, k = floor(f * n + 0.5), off = abs(f * n - k) * ` + f(s1 - s0) + ` / n;
        bool major = mod(k, tk.y) < 0.5;
        if (k >= 0.0 && k <= n && sd > 0.0) c = mix(c, major ? WHITE : GREY, cov(off - (major ? 1.7 : 1.1)) * cov(sd - (major ? 26.0 : 14.0)) * smoothstep(2.0, 4.0, sd));
        // the rev scale: orange then red dashes outside the line, up to the redline and from it on
        if (right && f >= u_orange && f <= 1.0) c = mix(c, f >= u_redFrom ? RED : vec3(1.0, 0.82, 0.1), cov(abs(sd + 10.0) - 3.5) * cov(abs(mod(f * ` + f(s1 - s0) + `, 46.0) - 23.0) - 19.0));
        // the needle: a bar across the line, stopping short of the numbers (centred 56 px in)
        c = mix(c, needle, cov(abs(back) - 3.0) * smoothstep(-14.0, -8.0, sd) * (1.0 - smoothstep(30.0, 36.0, sd)));
    }
` + OVER + `}
`;
    return [part(w, b, fs, { as: { u_speed: 'u_v' }, set: { u_side: [0] } }), part(w, mirror(b, w), fs, { as: { u_rpm: 'u_v' }, set: { u_side: [1] } })];
}
/** The corner dials: fuel, and (u_side 1) its mirror, the oil's temperature. */
function mviewDial(w) {
    const D = [w.dial[0] - w.x, w.dial[1] - w.y, w.dial[2]], a0 = w.dialAng[0], a1 = w.dialAng[1], pts = [];
    for (let i = -2; i <= 26; i++) [D[2] - 26, D[2] + 3].forEach((r) => { const a = (a1 + (a0 - a1) * i / 24) * Math.PI / 180; pts.push([D[0] + Math.cos(a) * r, D[1] + Math.sin(a) * r]); });
    const b = boxOf(pts, 1, w);
    const fs = `// A corner dial of the M view theme (GLSL ES 1.00; shared/fx_parts.js): an arc with three marks and its value as a mark.
` + HEAD + `uniform float u_side;      // 0: fuel, 1: its mirror, the oil's temperature
uniform float u_v;         // 0 empty / cold .. 1 full / hot
uniform vec3 u_needle;     // the drive mode's colour for the mark (0 = red)
` + MV + COV + PICK + `
void main() {
    bool right = u_side > 0.5;
    vec2 d = vec2(right ? 1.0 - v_uv.x : v_uv.x, v_uv.y) * ` + v2([b.w, b.h]) + ' + ' + v2([b.x - D[0], b.y - D[1]]) + `;
    float r = length(d) - ` + f(D[2]) + ', t = (degrees(atan(d.y, d.x)) - ' + f(a1) + ') / ' + f(a0 - a1) + `;
    vec3 c = vec3(0.0);
    if (t > -0.03 && t < 1.03) {
        vec3 rim = right ? (t < 0.15 ? vec3(0.25, 0.55, 1.0) : t > 0.85 ? RED : WHITE) : t < 0.12 ? RED : WHITE;
        c = mix(c, rim, cov(abs(r) - 1.5) * smoothstep(-0.02, 0.0, t) * (1.0 - smoothstep(1.0, 1.02, t)));
        c = mix(c, pick(RED, u_needle), cov(abs(t - u_v) * ` + f(Math.abs(a0 - a1) * Math.PI / 180 * D[2]) + ` - 3.0) * cov(abs(r + 12.0) - 12.0));
        c = mix(c, WHITE, cov(abs(t - floor(t * 2.0 + 0.5) * 0.5) * ` + f(Math.abs(a0 - a1) * Math.PI / 180 * D[2]) + ` - 1.2) * cov(abs(r + 8.0) - 8.0) * 0.9);
    }
` + OVER + `}
`;
    return [part(w, b, fs, { as: { u_fuel: 'u_v' }, set: { u_side: [0] } }), part(w, mirror(b, w), fs, { as: { u_oil: 'u_v' }, set: { u_side: [1] } })];
}
function mview(w) {
    const pts = w.path.slice(0, 16).map((p) => [p[0] - w.x, p[1] - w.y]);
    const L = plain(lineOf(pts, pts.map((p, i) => { const g = (w.arcs || [])[i]; return g && g[2] ? [g[0] - w.x, g[1] - w.y, g[2], g[3]] : null; })));
    return [mviewGround(w, L, isNum(w.holeRadius) ? w.holeRadius : 28)].concat(mviewScale(w, L), mviewDial(w));
}

/* ---------------- Vector ---------------- */

const VD = `const vec3 WHITE = vec3(0.93, 0.94, 0.96);
const vec3 GREY = vec3(0.5, 0.53, 0.58);
const vec3 TRACK = vec3(0.15, 0.16, 0.19);
const vec3 RED = vec3(0.95, 0.12, 0.14);
`;
// signed distance (about px) to a box with its corners cut at 45 degrees
const OCT = `float octd(vec2 p, vec4 r, float ch) {
    vec2 hs = r.zw * 0.5;
    vec2 q = abs(p - (r.xy + hs));
    return max(max(q.x - hs.x, q.y - hs.y), (q.x + q.y - (hs.x + hs.y - ch)) * 0.70710678);
}
`;
/** The eight bracket lines that make one box with cut corners: { r: [x, y, w, h], cut, w, br, n: lines used }, or null. */
function octagonOf(segs) {
    const S = segs.slice(0, 8);
    if (S.length < 8 || !S.every((g, i) => { const n = S[(i + 1) % 8]; return g[2] === n[0] && g[3] === n[1] && g[4] === S[0][4] && g[5] === S[0][5]; })) return null;
    const xs = S.map((g) => g[0]), ys = S.map((g) => g[1]);
    const x = Math.min.apply(null, xs), y = Math.min.apply(null, ys), r = [x, y, Math.max.apply(null, xs) - x, Math.max.apply(null, ys) - y], cut = Math.min.apply(null, xs.filter((v) => v > x)) - x;
    const on = (px, py) => { const qx = Math.abs(px - x - r[2] / 2), qy = Math.abs(py - y - r[3] / 2); return Math.abs(Math.max(qx - r[2] / 2, qy - r[3] / 2, (qx + qy - (r[2] / 2 + r[3] / 2 - cut)) * Math.SQRT1_2)) < 0.01; };
    return S.every((g) => on(g[0], g[1]) && on((g[0] + g[2]) / 2, (g[1] + g[3]) / 2)) ? { r, cut, w: S[0][4], br: S[0][5], n: 8 } : null;
}
/** Black, the bracket lines, and the map's window: a box with cut corners. */
function vdashGround(w) {
    const b = { x: 0, y: 0, w: w.w, h: w.h }, segs = (w.segs || []).slice(0, 20).map((g) => [g[0] - w.x, g[1] - w.y, g[2] - w.x, g[3] - w.y,
        Math.max(1, Math.floor(g[4] || 2)), Math.min(0.99, Math.max(0, isNum(g[5]) ? g[5] : 0.99))]);
    const O = octagonOf(segs), rest = O ? segs.slice(O.n) : segs, mid = w.h / 2;
    const far = (g) => {
        if (g[1] === g[3]) return 'length(vec2(max(abs(p.x - ' + f((g[0] + g[2]) / 2) + ') - ' + f(Math.abs(g[2] - g[0]) / 2) + ', 0.0), p.y - ' + f(g[1]) + '))';
        const len = Math.hypot(g[2] - g[0], g[3] - g[1]);
        return 'off(' + v2(g) + ', ' + v2([(g[2] - g[0]) / len, (g[3] - g[1]) / len], 6) + ', ' + f(len) + ')';
    };
    // the lines of one width and brightness together: the nearest of them
    const call = (list) => {
        const kinds = {};
        list.forEach((g) => { const k = g[4] + ' ' + g[5]; (kinds[k] = kinds[k] || []).push(g); });
        return Object.keys(kinds).map((k) => '        k = cov(' + kinds[k].map(far).reduce((a, d) => 'min(' + a + ', ' + d + ')') + ' - ' + f(kinds[k][0][4] / 2) + '); if (k > line) { line = k; lit = ' + f(kinds[k][0][5]) + '; }\n').join('');
    };
    // those above and those below the middle, each looked at only where it can be
    const top = rest.filter((g) => Math.max(g[1], g[3]) < mid), low = rest.filter((g) => Math.min(g[1], g[3]) > mid), all = rest.filter((g) => top.indexOf(g) < 0 && low.indexOf(g) < 0);
    const reach = (l, k, side) => l.reduce((a, g) => Math[k](a, g[1], g[3]), side) + (k === 'max' ? 6 : -6);
    return part(w, b, `// The Vector theme's ground (GLSL ES 1.00; shared/fx_parts.js): black, the bracket lines, the map's window (u_hole).
` + HEAD + `uniform vec4 u_hole;       // the map window x, y, w, h (w 0 = none)
uniform vec3 u_frame;      // the drive mode's colour for the lines (0 = grey to white)
` + VD + COV + OCT + `vec2 p;
float off(vec2 a, vec2 t, float len) { vec2 d = p - a; return length(d - t * clamp(dot(d, t), 0.0, len)); }

void main() {
    p = ` + at(b) + `;
    float line = 0.0, lit = 0.0, k;             // how much of a line is here, how bright it is
` + (O ? '    line = cov(abs(octd(p, vec4(' + O.r.map((n) => f(n)).join(', ') + '), ' + f(O.cut) + ')) - ' + f(O.w / 2) + '); lit = ' + f(O.br) + ';\n' : '') +
    (top.length ? '    if (p.y < ' + f(reach(top, 'max', 0)) + ') {\n' + call(top) + '    }\n' : '') +
    (low.length ? '    if (p.y > ' + f(reach(low, 'min', w.h)) + ') {\n' + call(low) + '    }\n' : '') +
    (all.length ? '    {\n' + call(all) + '    }\n' : '') +
    `    vec3 col = u_frame.r + u_frame.g + u_frame.b > 0.0 ? u_frame * (0.6 + 0.4 * lit) : mix(GREY, WHITE, lit);
    gl_FragColor = vec4(col * line, u_hole.z > 0.0 ? clamp(octd(p, u_hole, ` + f(isNum(w.holeCut) ? w.holeCut : 40) + `) + 0.5, 0.0, 1.0) : 1.0);
}
`);
}
/** The rev counter: segments round the dial, lit up to the revs, red from the redline. */
function vdashTach(w) {
    const T = w.tach, o = [T[0] - w.x, T[1] - w.y], r0 = T[2], r1 = T[3], b = boxOf([o], r1 + 16, w), per = T[5] / 8;
    return part(w, b, `// The Vector theme's rev counter (GLSL ES 1.00; shared/fx_parts.js).
` + HEAD + `uniform vec4 u_tachA;      // start (deg, clockwise from 3 o'clock), sweep (deg), segments, revs 0..1
uniform float u_redFrom;   // 0..1 of the rev counter
uniform vec3 u_needle;     // the drive mode's colour for the lit revs (0 = white)
uniform vec3 u_frame;      // and for the inner ring (0 = grey)
` + VD + COV + PICK + `
void main() {
    vec2 d = v_uv * ` + v2([b.w, b.h]) + ' + ' + v2([b.x - o[0], b.y - o[1]]) + `;
    float r = length(d);
    vec3 c = vec3(0.0);
    if (r > ` + f(r0 - 24) + `) {
        float rel = mod(degrees(atan(d.y, d.x)) - u_tachA.x + 720.0, 360.0), f = rel / u_tachA.y;
        if (f <= 1.0) {
            float n = u_tachA.z, k = floor(f * n), within = fract(f * n);
            float edge = min(within, 1.0 - within) * radians(u_tachA.y) / n * r;     // px to the segment's side
            float m = cov(-min(r - ` + f(r0) + ', ' + f(r1) + ` - r)) * clamp(edge - 1.0, 0.0, 1.0), mid = (k + 0.5) / n;
            bool red = mid >= u_redFrom, look = u_needle.r + u_needle.g + u_needle.b > 0.0;
            vec3 off = red ? vec3(look ? 0.55 : 0.3, 0.05, 0.06) : TRACK, lit = red ? RED : mix(pick(GREY, u_needle * 0.62), pick(WHITE, u_needle), mid);
            c = mix(c, mid <= u_tachA.w ? lit : off, m);
            // a thin ring inside, and a mark outside at every 1000
            c = mix(c, pick(GREY * 0.8, u_frame * 0.8), cov(abs(r - ` + f(r0 - 14) + `) - 0.7));
            float tk = abs(radians(mod(rel + ` + f(per / 2) + ', ' + f(per) + ') - ' + f(per / 2) + `)) * r;
            c = mix(c, f >= u_redFrom - 0.01 ? RED : WHITE, cov(tk - 1.5) * cov(abs(r - ` + f(r1 + 9) + `) - 5.0));
        }
    }
` + OVER + `}
`);
}
const PICKED = ['x', 'y', 'z', 'w'];
/** The ring gauges: a 300 degree track open at the bottom, filled to the value in the ring's colour. */
function vdashRings(w) {
    const R = (w.rings || []).slice(0, 4).map((g, i) => ({ i, o: [g.cx - w.x, g.cy - w.y], r: g.r, c: g.color || [1, 1, 1] })).filter((g) => g.r > 0);
    if (!R.length) return [];
    const pts = [];
    R.forEach((g) => pts.push([g.o[0] - g.r, g.o[1] - g.r], [g.o[0] + g.r, g.o[1] + g.r]));
    const b = boxOf(pts, 6, w);
    return [part(w, b, `// The Vector theme's ring gauges (GLSL ES 1.00; shared/fx_parts.js).
` + HEAD + `uniform vec4 u_ringV;      // their values, 0..1
` + VD + COV + `
void main() {
    vec2 p = ` + at(b) + `, d = vec2(9999.0);
    float R = 1.0, v = 0.0;
    vec3 col = WHITE, c = vec3(0.0);
` + R.map((g) => '    if (distance(p, ' + v2(g.o) + ') < ' + f(g.r + 8) + ') { d = p - ' + v2(g.o) + '; R = ' + f(g.r) + '; v = u_ringV.' + PICKED[g.i] + '; col = ' + v3(g.c) + '; }\n').join('') +
    `    float r = length(d), f = mod(degrees(atan(d.y, d.x)) + 600.0, 360.0) / 300.0, ring = cov(abs(r - R) - 4.0);
    if (f <= 1.0) {
        c = mix(TRACK, col, step(f, v)) * ring;
        c = mix(c, GREY * 0.55, cov(abs(r - R + 11.0) - 0.6));
    }
` + OVER + `}
`)];
}
/** The three bars in the middle, with a mark every 10 %: gone while the map shows. */
function vdashBars(w) {
    const B = (w.bars || []).slice(0, 3).map((g, i) => ({ i, x: g.x - w.x, y: g.y - w.y, w: g.w })).filter((g) => g.w > 0);
    if (!B.length) return [];
    const pts = [];
    B.forEach((g) => pts.push([g.x, g.y - 5], [g.x + g.w, g.y + 17]));
    const b = boxOf(pts, 1, w);
    return [part(w, b, `// The Vector theme's middle bars (GLSL ES 1.00; shared/fx_parts.js).
` + HEAD + `uniform vec4 u_barV;       // their values, 0..1; w: 1 while they show
uniform vec3 u_needle;     // the drive mode's colour (0 = grey to white)
` + VD + COV + PICK + `
void main() {
    vec2 p = ` + at(b) + `;
    vec3 g = vec3(0.0, -999.0, 1.0), c = vec3(0.0);      // the bar here: left x, y, width
    float v = 0.0;
` + B.map((g) => '    if (abs(p.y - ' + f(g.y + 6) + ') < 12.0) { g = ' + v3([g.x, g.y, g.w]) + '; v = u_barV.' + PICKED[g.i] + '; }\n').join('') +
    `    float t = (p.x - g.x) / g.z;
    if (u_barV.w > 0.5 && t >= 0.0 && t <= 1.0) {
        c = mix(TRACK, pick(mix(GREY, WHITE, t), u_needle * (0.6 + 0.4 * t)), step(t, v)) * cov(abs(p.y - g.y) - 4.0);
        c = mix(c, GREY * 0.7, cov(abs(fract(t * 10.0 + 0.5) - 0.5) * g.z / 10.0 - 0.6) * cov(abs(p.y - g.y - 13.0) - 3.0));
    }
` + OVER + `}
`)];
}
/** The music panel: its thin edge with cut corners, the record (red while something plays), the song's progress. */
function vdashMusic(w) {
    const pn = w.panel, vn = w.vinyl, pr = w.prog, pts = [];
    if (pn) pts.push([pn[0] - w.x, pn[1] - w.y], [pn[0] + pn[2] - w.x, pn[1] + pn[3] - w.y]);
    if (vn) pts.push([vn[0] - vn[2] - w.x, vn[1] - vn[2] - w.y], [vn[0] + vn[2] - w.x, vn[1] + vn[2] - w.y]);
    if (pr) pts.push([pr[0] - 6 - w.x, pr[1] - 6 - w.y], [pr[0] + pr[2] + 6 - w.x, pr[1] + 6 - w.y]);
    if (!pts.length) return [];
    const b = boxOf(pts, 2, w), R = vn ? vn[2] : 0;
    return [part(w, b, `// The Vector theme's music panel (GLSL ES 1.00; shared/fx_parts.js).
` + HEAD + `uniform vec2 u_song;       // 1 while something plays; how far it is, 0..1
uniform vec3 u_needle;     // the drive mode's colour for the record's label and the progress (0 = red, white)
uniform vec3 u_frame;      // and for the panel's edge (0 = grey)
` + VD + COV + PICK + (pn ? OCT : '') + `
void main() {
    vec2 p = ` + at(b) + `;
    vec3 c = vec3(0.0);
` + (pn ? '    c = pick(GREY, u_frame) * 0.6 * cov(abs(octd(p, vec4(' + [pn[0] - w.x, pn[1] - w.y, pn[2], pn[3]].map((n) => f(n)).join(', ') + '), 26.0)) - 1.0);\n' : '') +
    (vn ? `    vec2 d = p - ` + v2([vn[0] - w.x, vn[1] - w.y]) + `;
    float r = length(d);
    if (r < ` + f(R + 2) + `) {      // the grooves, a sheen, the label
        vec3 vc = mix(vec3(0.025), vec3(0.1, 0.105, 0.12), (0.4 + 0.4 * sin(r * 0.9)) * smoothstep(` + f(R * 0.38) + ', ' + f(R * 0.42) + `, r));
        vc += pow(abs(cos(atan(d.y, d.x) - 0.8)), 12.0) * 0.16 * smoothstep(` + f(R * 0.4) + ', ' + f(R * 0.5) + `, r);
        vc = mix(vc, u_song.x > 0.5 ? pick(RED, u_needle) * 0.85 : GREY * 0.45, cov(r - ` + f(R * 0.36) + `));
        vc *= 1.0 - cov(r - 5.0);
        c = mix(c, vc, cov(r - ` + f(R) + `));
        c = mix(c, GREY * 0.7, cov(abs(r - ` + f(R) + `) - 0.8));
    }
` : '') + (pr ? `    if (u_song.x > 0.5) {            // the progress line, with a dot at the position
        float t = (p.x - ` + f(pr[0] - w.x) + ') / ' + f(pr[2]) + ', y = p.y - ' + f(pr[1] - w.y) + `;
        if (t >= 0.0 && t <= 1.0) c = mix(c, t <= u_song.y ? pick(WHITE, u_needle) : TRACK, cov(abs(y) - 2.0));
        c = mix(c, WHITE, cov(length(vec2((t - u_song.y) * ` + f(pr[2]) + `, y)) - 6.0));
    }
` : '') + OVER + `}
`)];
}
function vdash(w) { return [vdashGround(w), vdashTach(w)].concat(vdashRings(w), vdashBars(w), vdashMusic(w)); }

const HOLE = 'uniform vec4 u_hole;       // the map window x, y, w, h (w 0 = none)\n';
/** Black, and the map's window with round corners: what a theme's other parts stand on. */
const groundOf = (w, name, r) => part(w, { x: 0, y: 0, w: w.w, h: w.h }, '// The ' + name + ` theme's ground (GLSL ES 1.00; shared/fx_parts.js): black, and the map's window with round corners.
` + HEAD + HOLE + `
void main() {
    float a = 1.0;
    if (u_hole.z > 0.0) {
        vec2 hs = u_hole.zw * 0.5, q = abs(v_uv * ` + v2([w.w, w.h]) + ` - u_hole.xy - hs) - hs + ` + f(r) + `;
        a = clamp(length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) + ` + f(0.5 - r) + `, 0.0, 1.0);
    }
    gl_FragColor = vec4(0.0, 0.0, 0.0, a);
}
`);

/* ---------------- Sport ---------------- */

const SD = `const vec3 BLUE_LINE = vec3(0.36, 0.62, 1.0), BLUE_BAND = vec3(0.13, 0.3, 0.78), BLUE_LIT = vec3(0.62, 0.86, 1.0), BLUE_IN = vec3(0.2, 0.45, 0.98);
const vec3 RED_LINE = vec3(0.95, 0.12, 0.16), RED_BAND = vec3(0.33, 0.06, 0.1), RED_LIT = vec3(0.93, 0.1, 0.15), RED_IN = vec3(0.86, 0.08, 0.13);
`;
/** The Sport theme, after BMW's Live Cockpit Sport view: a blue speed bracket on the left, a red rev bracket on the right. */
function sdash(w) {
    const g = w.geo, k = w.k, inner = w.inner || w.band + 18, sc = w.scale || [g[2], g[0]], st = w.strip, yi = g[0] + 8, W = w.w, sq = Math.sqrt;
    // the outer line, left: x and slope at a height
    const kOf = (y) => (y < g[1] ? k[0] : k[1]), rootOf = (y) => sq((y - g[1]) * (y - g[1]) + k[2] * k[2]);
    const outer = (y) => g[3] + kOf(y) * (rootOf(y) - k[2]), slope = (y) => kOf(y) * (y - g[1]) / rootOf(y);
    const tl = [outer(g[0]), g[0]], bl = [outer(g[2]), g[2]], xi = outer(yi) + inner * sq(1 + slope(yi) * slope(yi)), hz = w.road ? w.road[0] : 0, holeR = isNum(w.holeRadius) ? w.holeRadius : 28;
    const hole = HOLE, ground = groundOf(w, 'Sport', holeR);

    // one bracket: from its outer glow to the end of the top run, the slanted bar (fuel, oil) inside it
    const F = w.fuelSeg, O = [W - w.oilSeg[0], w.oilSeg[1], W - w.oilSeg[2], w.oilSeg[3]];
    const b = boxOf([[g[3] - 30, g[0] - 8], [w.topEnd + 4, g[2] + 8], [Math.max(F[0], F[2], O[0], O[2]) + 28, g[0]]], 0, w);
    const barOf = (q) => { const l = Math.hypot(q[0] - q[2], q[1] - q[3]); return [v2([q[2], q[3]]), v2([(q[0] - q[2]) / l, (q[1] - q[3]) / l], 6), f(l)]; };
    const fb = barOf(F), ob = barOf(O);
    const side = `// One bracket of the Sport theme (GLSL ES 1.00; shared/fx_parts.js), the speed's on the left or its mirror, the revs' on the right
// (u_side 1): a thin bright outer line, a band that fills from the bottom with a white marker at the value, a dark gap and a thin
// inner line; inside it a slanted bar, the fuel or the oil, off while the map shows (it ran across it).
` + HEAD + SD + `uniform float u_side;      // 0: the left side, 1: the right one
uniform float u_v;         // 0..1 along the scale
uniform float u_g;         // 0..1, the slanted bar
uniform float u_redFrom;   // 0..1 of the revs (the redline)
uniform float u_orange;    // 0..1, yellow marks from here to the redline
` + hole + `uniform vec3 u_look;       // the drive mode's colour for this side (0 = blue, red)
` + PICK + COV + `
void main() {
    bool right = u_side > 0.5;
    vec2 q = vec2(right ? 1.0 - v_uv.x : v_uv.x, v_uv.y) * ` + v2([b.w, b.h]) + ' + ' + v2([b.x, b.y]) + `;
    vec3 line = pick(right ? RED_LINE : BLUE_LINE, u_look), c = vec3(0.0);
    // px from the outer line, inwards
    float dy = q.y - ` + f(g[1]) + ', k = dy < 0.0 ? ' + f(k[0], 5) + ' : ' + f(k[1], 5) + ', root = sqrt(dy * dy + ' + f(k[2] * k[2]) + `), slope = k * dy / root;
    float d = (q.x - ` + f(g[3]) + ' - k * (root - ' + f(k[2]) + `)) / sqrt(1.0 + slope * slope);
    bool inY = q.y > ` + f(g[0] + 5) + ' && q.y < ' + f(g[2] - 4) + `;
    float t = (` + f(sc[0]) + ' - q.y) / ' + f(sc[0] - sc[1]) + `;       // 0 at the scale's 0
    // the band: lit up to the value, white marker on top
    float inB = inY ? cov(5.0 - d) * cov(d - ` + f(5 + w.band) + `) : 0.0;
    if (inB > 0.0) {
        vec3 lit = pick(right ? RED_LIT : BLUE_LIT, u_look), col = pick(right ? RED_BAND : BLUE_BAND, u_look * 0.3);
        if (t <= u_v) col = mix(lit, vec3(1.0), 0.25 * clamp((d - 5.0) / ` + f(w.band) + `, 0.0, 1.0)) * mix(0.8, 1.0, clamp(t / max(u_v, 0.01), 0.0, 1.0));
        // in a mode's look the band past the redline is red, lit or not, whatever the side's colour
        if (right && t >= u_redFrom && u_look.r + u_look.g + u_look.b > 0.0) col = t <= u_v ? vec3(1.0, 0.16, 0.16) : vec3(0.62, 0.03, 0.05);
        c = col * 0.96 * inB;
        if (u_v > 0.002) c = mix(c, vec3(1.0), inB * cov(abs(t - u_v) * ` + f(sc[0] - sc[1]) + ` - 2.0));
        // marks at every label, on the band's outer half
        float n = right ? ` + f(w.ticks[1]) + ' : ' + f(w.ticks[0]) + `, kk = floor(t * n + 0.5);
        if (kk >= 0.0 && kk <= n && d > 7.0 && d < 19.0) c = mix(c, line, 0.9 * cov(abs(t - kk / n) * ` + f(sc[0] - sc[1]) + ` - 1.2));
        // redline: yellow dashes, then a solid red line, on the outer edge of the band
        if (right && d > 8.0 && d < 13.0) {
            if (t >= u_redFrom && t <= 1.02) c = vec3(1.0, 0.2, 0.2);
            else if (t >= u_orange && t < u_redFrom && mod(q.y, 16.0) < 7.0) c = vec3(1.0, 0.85, 0.1);
        }
    }
    // the outer line, its top run and its bottom run
    float o = inY || abs(q.y - ` + f(g[0]) + ') < 6.0 || abs(q.y - ' + f(g[2]) + `) < 6.0 ? cov(abs(d - 1.0) - 1.8) : 0.0;
    o = max(o, cov(length(vec2(max(max(` + f(tl[0]) + ' - q.x, q.x - ' + f(w.topEnd) + '), 0.0), q.y - ' + f(g[0]) + `)) - 2.2));
    o = max(o, cov(length(vec2(max(max(` + f(bl[0]) + ' - q.x, q.x - ' + f(bl[0] + inner + 40) + '), 0.0), q.y - ' + f(g[2]) + `)) - 2.2));
    if (inY && d <= 0.0) c = mix(c, line, 0.35 * exp(d / 5.0));
    c = mix(c, line, o);
    // the inner line: down the bracket from its top run to the bottom
    float il = q.y > ` + f(yi) + ' && q.y < ' + f(g[2] - 6) + ' ? cov(abs(d - ' + f(inner) + `) - 1.6) : 0.0;
    il = max(il, cov(length(vec2(max(max(` + f(xi) + ' - q.x, q.x - ' + f(w.topEnd - 14) + '), 0.0), q.y - ' + f(yi) + `)) - 1.6));
    c = mix(c, pick(right ? RED_IN : BLUE_IN, u_look * 0.85), 0.95 * il);
    // the slanted bar: a grey track, the part in use white (the oil's hot end red, its cold one blue), a thin rail beside it
    if (u_hole.z <= 0.0) {
        vec2 e = q - (right ? ` + ob[0] + ' : ' + fb[0] + '), dir = right ? ' + ob[1] + ' : ' + fb[1] + `;
        float len = right ? ` + ob[2] + ' : ' + fb[2] + `, up = dot(e, dir), h = clamp(up / len, 0.0, 1.0);
        float across = (dir.x * e.y - dir.y * e.x) * (right ? -1.0 : 1.0), along = length(e - dir * h * len);
        if (along < 26.0) {
            float body = cov(abs(across) - 7.0) * cov(along - 7.5);
            c = mix(c, vec3(0.36, 0.38, 0.44), 0.9 * body);
            if (h <= u_g && u_g >= 0.001) c = mix(c, right && h > 0.88 ? vec3(1.0, 0.2, 0.22) : right && h < 0.1 ? vec3(0.25, 0.5, 1.0) : vec3(0.92, 0.94, 0.97), body);
            c = mix(c, vec3(0.5, 0.52, 0.58), 0.8 * cov(abs(across + 12.0) - 1.0) * cov(along - 13.0));
        }
    }
` + OVER + `}
`;

    // the bottom line between the brackets and the strip under it, over their bottom runs
    const sb = boxOf([[Math.min(bl[0], st[0]), g[2] - 4], [W - Math.min(bl[0], st[0]), st[1] + st[2] + 3]], 0, w), half = W / 2 - bl[0];
    const strip = part(w, sb, `// The Sport theme's bottom line and strip (GLSL ES 1.00; shared/fx_parts.js): slanted ends, the speed's colour left of the middle,
// the revs' right of it, thin dividers.
` + HEAD + SD + `uniform vec3 u_left;       // the drive mode's colour for the speed's side (0 = blue)
uniform vec3 u_right;      // and for the revs' side (0 = red)
` + PICK + COV + `
void main() {
    vec2 p = ` + at(sb) + `;
    bool left = p.x < ` + f(W / 2) + `;
    vec3 c = vec3(0.0), look = left ? u_left : u_right;
    float dx = abs(p.x - ` + f(W / 2) + '), sy = p.y - ' + f(st[1]) + `;
    if (dx < ` + f(half) + `) c = pick(left ? BLUE_LINE : RED_LINE, look) * 0.8 * cov(abs(p.y - ` + f(g[2]) + `) - 1.2);
    float a = c.r + c.g + c.b > 0.0 ? cov(abs(p.y - ` + f(g[2]) + `) - 1.2) : 0.0;
    if (sy > -2.0 && sy < ` + f(st[2] + 2) + `) {
        float up = ` + f(st[2]) + ' - sy, xe = ' + f(W / 2 - st[0]) + ' - up * ' + f(st[3] / st[2], 5) + `;          // the ends lean in at the top
        a = cov(dx - xe) * cov(-sy) * cov(-up);
        c = pick(left ? vec3(0.06, 0.2, 0.62) : vec3(0.4, 0.05, 0.1), look * 0.4);
        c = mix(c, pick(left ? vec3(0.15, 0.36, 0.92) : vec3(0.85, 0.1, 0.16), look * 0.85), dx / xe) * 0.95 * a;
        c = mix(c, vec3(0.02, 0.03, 0.08), 0.5 * a * cov(abs(mod(p.x - up * 0.45, 150.0) - 75.0) - 73.8));
        c = mix(c, vec3(1.0), 0.25 * a * cov(abs(sy) - 1.0));
    }
    gl_FragColor = vec4(c / max(a, 0.004), a);
}
`);
    const sides = [part(w, b, side, { as: { u_speed: 'u_v', u_fuel: 'u_g', u_left: 'u_look' }, set: { u_side: [0] } }),
        part(w, mirror(b, w), side, { as: { u_rpm: 'u_v', u_oil: 'u_g', u_right: 'u_look' }, set: { u_side: [1] } })];
    if (!w.road) return [ground].concat(sides, [strip]);

    const wide = 1.5 * (g[2] - hz) / w.road[1] + 110, rb = boxOf([[W / 2 - wide, hz], [W / 2 + wide, g[2]]], 0, w);
    const road = part(w, rb, `// The Sport theme's road while no map shows (GLSL ES 1.00; shared/fx_parts.js): solid outer lines with a glow of the speed's side,
// dashed lane lines in perspective from the horizon to the bottom line; the dashes run towards the driver with the speed.
` + HEAD + SD + `uniform vec4 u_road;       // z: where the dashes are, 0..1
` + hole + `uniform vec3 u_left;       // the drive mode's colour for the glow (0 = blue)
` + PICK + COV + `
void main() {
    vec2 p = ` + at(rb) + `;
    float dy = p.y - ` + f(hz) + `;
    vec3 c = vec3(0.0);
    if (u_hole.z <= 0.0 && dy > 1.0 && p.y < ` + f(g[2] - 3) + `) {
        float px = dy / ` + f(w.road[1]) + ', across = abs(p.x - ' + f(W / 2) + `) / px;       // screen px a lane; lanes 1 wide
        float fade = smoothstep(0.0, 70.0, dy) * (1.0 - smoothstep(-30.0, 0.0, p.y - ` + f(g[2] - 3) + `) * 0.5);
        float edge = abs(across - 1.5) * px, hw = 1.2 + dy * 0.012;      // half a line's width, wider nearer
        c = pick(BLUE_LINE, u_left) * 0.5 * fade * exp(-edge / (3.0 + dy * 0.09));
        float lane = cov(abs(across - 0.5) * px - hw) * step(fract(` + f(w.road[1] * 120) + ` / dy + u_road.z), 0.5);
        c = mix(c, vec3(0.85, 0.93, 1.0), fade * max(cov(edge - hw), lane));
    }
` + OVER + `}
`);
    return [ground, road].concat(sides, [strip]);
}

/* ---------------- M ---------------- */

const STACK = `vec4 over(vec4 top, vec4 under) {
    float a = top.a + under.a * (1.0 - top.a);
    if (a <= 0.0) return vec4(0.0);
    return vec4((top.rgb * top.a + under.rgb * under.a * (1.0 - top.a)) / a, a);
}
`;
/** The M theme's backdrop, traced off a photo of a current M8's cluster (design/photos/ref-m8-cluster.png): the rims of two cards,
 *  the centre line and the tricolour mark, two dials (thin glass brackets), the four setup bars. Black under it all. */
function mdash(w) {
    const W = w.w, L = w.gaugeL, R = w.gaugeR, k = L.r / 120, out = [groundOf(w, 'M', isNum(w.holeRadius) ? w.holeRadius : 28)];
    const b = w.blade || {};

    if (w.card && w.cardTop) {
        const [cx, cb, cr, cs] = w.card, t = w.cardTop, cut = w.cardCutR || [0, 0, 0], gap = isNum(w.bladeGap) ? w.bladeGap : 14, bx = b.xm - w.x, by = b.ym - w.y, br = b.round || 40;
        const top = (x) => t[0] * x * x + t[1] * x + t[2], edge = (y) => { const d = y - by; return bx + (d < 0 ? b.kTop : b.kBot) * (Math.sqrt(d * d + br * br) - br) - gap; };
        const pts = [[cx, cb]];
        for (let x = cx; x < W / 2; x += 4) if (top(x) < cb && edge(top(x)) >= x) pts.push([x, top(x)]);
        for (let y = 0; y <= cb; y += 4) if (top(edge(y)) <= y + 4) pts.push([edge(y), y]);
        const box = boxOf(pts, 6, w);
        // the rim stops inside the dial's area (as on the M8, where the dial covers the card's edge), so no label sits on it
        const card = `// The rim of one of the M theme's two cards (GLSL ES 1.00; shared/fx_parts.js), left or (u_side 1) its mirror on the right: a wedge
// whose top edge is the traced curve y = a x^2 + b x + c and whose inner side runs along the rev blade, a big round at the bottom's
// outer corner (the dial sits over it); the right card's lower outer corner is cut back on a circle, as on the M8.
` + HEAD + 'uniform float u_side;\nuniform vec3 u_frame;      // the drive mode\'s colour (0 = grey)\n' + PICK + COV + `
// smooth intersection of two signed distances (rounds the corner where they meet)
float smax(float a, float b, float k) { float h = clamp(0.5 + 0.5 * (a - b) / k, 0.0, 1.0); return mix(b, a, h) + k * h * (1.0 - h); }

void main() {
    bool right = u_side > 0.5;
    vec2 p = vec2(right ? 1.0 - v_uv.x : v_uv.x, v_uv.y) * ` + v2([box.w, box.h]) + ' + ' + v2([box.x, box.y]) + `;
    float fx = (` + f(t[0], 9) + ' * p.x + ' + f(t[1], 7) + ') * p.x + ' + f(t[2], 3) + ', slope = ' + f(2 * t[0], 9) + ' * p.x + ' + f(t[1], 7) + `;
    float d = smax((fx - p.y) / sqrt(1.0 + slope * slope), ` + f(cx) + ' - p.x, ' + f(cs) + `);
    d = max(d, p.y - ` + f(cb) + `);
    vec2 r = p - ` + v2([cx + cr, cb - cr]) + `;
    if (r.x < 0.0 && r.y > 0.0) d = max(d, length(r) - ` + f(cr) + `);
    float dy = p.y - ` + f(by) + `;
    d = max(d, p.x - ` + f(bx - gap) + ' - (dy < 0.0 ? ' + f(b.kTop, 5) + ' : ' + f(b.kBot, 5) + ') * (sqrt(dy * dy + ' + f(br * br) + ') - ' + f(br) + `));
` + (cut[2] ? '    if (right) d = max(d, length(p - ' + v2(cut) + ') - ' + f(cut[2]) + ');\n' : '') + '    float shown = smoothstep(' + f(118 * k) + ', ' + f(130 * k) + ', length(p - (right ? ' + v2([W - R.cx, R.cy]) + ' : ' + v2([L.cx, L.cy]) + `)));
    gl_FragColor = vec4(pick(vec3(0.5, 0.53, 0.58), u_frame), 0.5 * cov(abs(d + 1.2) - 0.9) * shown);
}
`;
        out.push(part(w, box, card, { set: { u_side: [0] } }), part(w, mirror(box, w), card, { set: { u_side: [1] } }));
    }

    // the centre line with its bright end caps, and the tricolour mark
    const ln = w.line, mk = w.mark, pts = [];
    if (ln) pts.push([ln[0], ln[1]], [ln[2], ln[1]]);
    if (mk) pts.push([mk[0], mk[1]], [mk[0] + 58 * mk[2], mk[1] + 20 * mk[2]]);
    if (pts.length) {
        const box = boxOf(pts, 6, w);
        out.push(part(w, box, `// The middle of the M theme (GLSL ES 1.00; shared/fx_parts.js): ` + (ln ? 'the centre line, brighter at both ends, and ' : '') + `the mark's three slanted bars.
` + HEAD + (mk ? 'uniform vec3 u_mark;       // z: 0 = none (the driver camera sits there)\n' : '') + COV + STACK + `
void main() {
    vec2 p = ` + at(box) + `;
    vec4 c = vec4(0.0);
` + (ln ? `    float y = p.y - ` + f(ln[1]) + `;
    if (abs(y) < 6.0) {
        float a = p.x - ` + f(ln[0]) + ', b = ' + f(ln[2]) + ` - p.x;       // from the left end, from the right one
        c = vec4(0.62, 0.66, 0.73, 0.8 * cov(length(vec2(max(-min(a, b), 0.0), y)) - 1.6));
        float l = length(vec2(max(max(6.0 - a, a - ` + f(ln[3]) + '), 0.0), y)) - 2.0 - 1.2 * clamp(a / ' + f(ln[3]) + `, 0.0, 1.0);
        float r = length(vec2(max(max(6.0 - b, b - ` + f(ln[3]) + '), 0.0), y)) - 2.0 - 1.2 * clamp(b / ' + f(ln[3]) + `, 0.0, 1.0);
        c = over(vec4(0.95, 0.96, 0.98, cov(min(l, r))), c);
    }
` : '') + (mk ? '    vec2 m = (p - ' + v2(mk) + ') / ' + f(mk[2]) + `;
    if (u_mark.z > 0.0 && m.y > -1.0 && m.y < 21.0 && m.x > -2.0 && m.x < 60.0) {
        float lx = m.x - 7.0 * (1.0 - m.y / 20.0), i = floor(lx / 16.0);
        float inside = cov(max(abs(lx - i * 16.0 - 6.5) - 6.5, abs(m.y - 10.0) - 10.0) * ` + f(mk[2]) + `);
        if (i >= 0.0 && i <= 2.0) c = vec4(i < 0.5 ? vec3(0.31, 0.71, 1.0) : i < 1.5 ? vec3(0.17, 0.29, 0.78) : vec3(0.9, 0.13, 0.17), inside);
    }
` : '') + `    gl_FragColor = c;
}
`));
    }

    // a dial: its frame is px from the circle's centre, the right one mirrored
    const db = { w: Math.ceil(210 * k), h: Math.ceil(162 * k) }, dial = `// One dial of the M theme (GLSL ES 1.00; shared/fx_parts.js), the fuel's on the left or (u_side 1) the oil's on the right, mirrored.
// Not a round gauge but a tall thin bracket cut from big circles, in the photo's px: the glass lies inside a circle of radius 120 round
// (0, 0) and outside one of 180 round (57, -68), a hatched chrome bezel (radii 113 to 124 round (-13, 11)) runs down its outer
// side. The glass is lit from the bottom up to the level, faint with a thin outline above it, a crisp line across it at the level.
// Both end on the same lines, y -10 at the top and a ray from the bezel's centre at the bottom, corners rounded 2 px.
` + HEAD + `uniform float u_side;
uniform vec4 u_dial;       // w: the value 0..1
uniform vec3 u_red;        // the level's line
uniform vec3 u_frame;      // the drive mode's colour for the bezel (0 = chrome)
` + PICK + COV + STACK + `
float rIn(float a, float b, float r) {          // two "inside" distances (positive inside) intersected, corner rounded r
    return -(min(-r, max(-a, -b)) + length(max(vec2(r - a, r - b), 0.0)));
}

void main() {
    bool right = u_side > 0.5;
    vec2 q = (vec2(right ? 1.0 - v_uv.x : v_uv.x, v_uv.y) * ` + v2([db.w, db.h]) + ' + ' + v2([-140 * k, Math.round(L.cy - 22 * k) - L.cy]) + ') / ' + f(k) + `;
    vec4 c = vec4(0.0);
    vec2 qb = q - vec2(-13.0, 11.0);
    float ends = min(q.y + 10.0, dot(qb, right ? ` + v2([-Math.sin(100 * Math.PI / 180), Math.cos(100 * Math.PI / 180)], 6) + ' : ' + v2([-Math.sin(75 * Math.PI / 180), Math.cos(75 * Math.PI / 180)], 6) + `));       // positive on the dial's side of both cuts
    float rb = length(qb), bez = rIn(min(rb - 112.5, 124.0 - rb), ends, 2.0);
    if (bez > -1.5) {
        float hatch = step(0.5, fract(atan(qb.y, qb.x) * 30.0));
        c = vec4(pick(vec3(0.8, 0.82, 0.88), u_frame), min(1.0, cov(-bez * ` + f(k) + ') * (0.4 + 0.35 * hatch) + 0.7 * cov(abs(bez) * ' + f(k) + ` - 0.8)));
    }
    float dOut = 120.0 - length(q), dIn = length(q - vec2(57.0, -68.0)) - 180.0, inside = rIn(min(dOut, dIn), ends, 2.0);
    if (inside > -1.5) {
        float e = clamp(dOut / max(dOut + max(dIn, 0.0), 1.0), 0.0, 1.0);        // 0 at the outer edge, 1 at the inner
        float v = clamp(u_dial.w, 0.0, 1.0), yv = right ? mix(97.0, 7.0, v) : mix(100.0, 2.0, v);
        float lit = clamp((q.y - yv) * ` + f(k) + ' + 0.5, 0.0, 1.0), a = cov(-inside * ' + f(k) + `);
        vec4 glass = mix(vec4(0.55, 0.57, 0.63, 0.16), vec4(mix(vec3(0.96, 0.97, 0.99), vec3(0.55, 0.57, 0.63), e), mix(1.0, 0.55, e)), lit);
        c = over(vec4(glass.rgb, glass.a * a), c);
        c = over(vec4(0.85, 0.87, 0.92, 0.45 * cov(abs(inside * ` + f(k) + `) - 0.6) * (1.0 - lit)), c);
        c = over(vec4(u_red, a * cov(abs(q.y - yv) * ` + f(k) + ` - 1.2)), c);
    }
    gl_FragColor = c;
}
`;
    const placed = (g, x) => ({ x: Math.round(x), y: Math.round(g.cy - 22 * k), w: db.w, h: db.h });
    out.push(part(w, placed(L, L.cx - 140 * k), dial, { as: { u_gaugeL: 'u_dial' }, set: { u_side: [0] } }),
        part(w, placed(R, R.cx + 140 * k - db.w), dial, { as: { u_gaugeR: 'u_dial' }, set: { u_side: [1] } }));

    // the setup level bars: slanted segments, the one at the level lit, the rest grey
    const bars = (Array.isArray(w.segbars) ? w.segbars : []).slice(0, 4), sl = isNum(w.segSlant) ? w.segSlant : 9;
    if (bars.length) {
        const pt = [];
        bars.forEach((q) => pt.push([q.x - w.x, q.y - w.y], [q.x - w.x + q.w, q.y - w.y + q.h]));
        const box = boxOf(pt, 2, w);
        out.push(part(w, box, `// The M theme's setup bars (GLSL ES 1.00; shared/fx_parts.js).
` + HEAD + `uniform vec3 u_red;        // the lit segment
uniform vec4 u_segLit;     // the level per bar (1-based; 0 = none lit)

// b: x, y, width; n segments, number lit of them lit
vec4 bar(vec2 p, vec4 b, float n, float lit, vec4 c) {
    if (p.y < b.y - 1.0 || p.y > b.y + b.w + 1.0 || p.x < b.x - 1.0 || p.x > b.x + b.z + 1.0) return c;
    float x = p.x - b.x - ` + f(sl) + ' * (1.0 - (p.y - b.y) / b.w), slot = (b.z - ' + f(sl) + ` + 10.0) / n, i = floor(x / slot), at = x - i * slot;
    float a = clamp(at + 0.5, 0.0, 1.0) * clamp(slot - 9.5 - at, 0.0, 1.0) * clamp(p.y - b.y + 0.5, 0.0, 1.0) * clamp(b.y + b.w - p.y + 0.5, 0.0, 1.0);
    if (i < 0.0 || i >= n || a <= 0.0) return c;
    return abs(i + 1.0 - lit) < 0.5 ? vec4(u_red * mix(0.85, 1.0, at / (slot - 10.0)), a) : vec4(0.5, 0.53, 0.58, 0.8 * a);
}

void main() {
    vec2 p = ` + at(box) + `;
    vec4 c = vec4(0.0);
` + bars.map((q, i) => '    c = bar(p, vec4(' + [q.x - w.x, q.y - w.y, q.w, q.h].map((n) => f(n)).join(', ') + '), ' + f(q.max || 1) + ', u_segLit.' + 'xyzw'[i] + ', c);\n').join('') + `    gl_FragColor = c;
}
`));
    }
    return out;
}

/* ---------------- Map ---------------- */

/** The point of the line at arc length sv and its inner side: A and N, a branch a piece, for the pieces between s0 and s1. */
function footCalls(L, s0, s1) {
    const out = [];
    for (let i = L.pts.length - 2; i >= 0; i--) {
        if (L.cum[i] >= s1 || L.cum[i + 1] <= s0) continue;
        const a = L.pts[i], b = L.pts[i + 1], g = L.arcs[i], len = L.cum[i + 1] - L.cum[i], first = L.cum[i] <= s0;
        const t = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
        if (!g) {      // straight: written out as start + way * sv
            out.push((first ? '' : 'if (sv >= ' + f(L.cum[i]) + ') ') + '{ A = ' + v2([a[0] - t[0] * L.cum[i], a[1] - t[1] * L.cum[i]]) + ' + ' + v2(t, 6) + ' * sv; N = ' + v2([-t[1], t[0]], 6) + '; }');
            continue;
        }
        // an arc: its angle from the middle and the way from its centre there, cos and sin written out (within 50 degrees: exact to 0.00001)
        bends(a, g).reverse().forEach((p) => {
            const from = L.cum[i] + p.from, k = Math.sign(g[3]);
            if (from >= s1 || from + 2 * p.half * g[2] <= s0) return;
            out.push((from <= s0 ? '' : 'if (sv >= ' + f(from) + ') ') + '{ float g = (sv - ' + f(from + p.half * g[2]) + ') * ' + f(k / g[2], 8) + ', g2 = g * g; N = ' + v2(p.m, 6) + ' * (1.0 - g2 * (0.5 - g2 * (0.0416667 - g2 * 0.0013889))) + ' + v2([-p.m[1], p.m[0]], 6)
                + ' * g * (1.0 - g2 * (0.1666667 - g2 * (0.0083333 - g2 * 0.0001984))); A = ' + v2(g) + ' + N * ' + f(g[2]) + ';' + (k > 0 ? ' N = -N;' : '') + ' }');
        });
    }
    return out.map((c, i) => '        ' + (i ? 'else ' : '') + c + '\n').join('');
}
/** The theme «Карта» (a "rim" with look "map"): its two sides (one shader, the right one its mirror) and what is between them. */
function rimmap(w) {
    const M = rim.rimLine(w.line), sc = rim.rimScale(w, M), s0 = sc[0], s1 = sc[1], foot = w.foot, glow = w.glow;
    const L = lineOf(M.pts.map((p) => [p[0] - w.x, p[1] - w.y]), M.arcs);
    L.arcs = M.arcs.map((g) => (g ? [g[0] - w.x, g[1] - w.y, g[2], g[3]] : null));
    const top = rim.rimAt(M, s1, 0).map((v, i) => v - (i ? w.y : w.x)), bo = L.pts[0], G = w.gauges || [0, 0, 40, 0], R = [w.rule[0] - w.x, w.rule[1] - w.y, w.rule[2]];
    // the sides reach past the scale's end with the pointer on it (and past the line under the figure); there is no line beyond
    const x1 = Math.ceil(Math.max(top[0] + 14, bo[0] - foot + 44, R[0] + R[2] + 10)), b = { x: 0, y: 0, w: x1, h: w.h }, none = emptyOf(L, b, 172);
    const near = nearCalls(L).map((c) => '        ' + c + '\n').join('');
    const side = `// One side of the Map theme (GLSL ES 1.00; shared/fx_parts.js), after BMW's own cluster with the map in it: the phone's map
// lies under everything right up to a bold line with cut corners (the calls below), beyond that line all is black. The line stands where
// a scale does, the speed's on the left and the revs' on the right. Along it, over the map: a glow that is lit up to the value, in the
// sporty modes a band of that colour (u_rim.y), the marks, the red part of the revs, and at the value a pointer with a wedge of
// light behind it. No ground anywhere: the texts over it have shadows of their own. Without a map the inside is black.
` + HEAD + `uniform float u_mirror;    // 0: the left side, 1: the right one, its mirror
uniform vec4 u_tickL;      // speed marks: numbered spans, steps a span, steps a span from span w on, w
uniform vec4 u_tickR;      // rev marks: the same
uniform vec4 u_tickM;      // speed marks: steps a span from span y on, y
uniform vec4 u_val;        // 0..1: speed, revs, fuel, oil temperature; below 0: not known (no pointer, nothing lit)
uniform vec4 u_red;        // 0..1 of the rev scale: red from, amber from; the shift flash 0 / 1; the glow's strength (night)
uniform vec4 u_hole;       // the map window x, y, w, h (w 0 = none)
uniform vec4 u_rim;        // half the line's width, the band's width (0: none), the glow's strength, how far in the pointer goes, px
uniform vec4 u_prog;       // the line under the gear: left end x, y, width; the song's 0..1 (below 0: the whole line plain)
uniform vec3 u_rimC;       // the line
uniform vec3 u_line;       // the marks, the two lines under the speed and the gear
uniform vec3 u_glow;       // the glow, the band, the pointers
uniform vec3 u_tip;        // the pointer where it crosses the scale
uniform vec3 u_hot;        // the red strip, the shift flash
uniform vec3 u_cold;       // the cold end of the oil gauge
` + COV + NEAR + `vec4 o = vec4(0.0);                    // what is drawn so far, its colour already times its alpha
void lay(vec3 c, float k) { o = mix(o, vec4(c, 1.0), k); }

void main() {
    bool right = u_mirror > 0.5;
    q = vec2(right ? 1.0 - v_uv.x : v_uv.x, v_uv.y) * ` + v2([b.w, b.h]) + `;
    float px = right ? ` + f(w.w) + ` - q.x : q.x;
` + (none ? '    if (q.x < ' + f(none.x) + ' || q.y < ' + f(none.y0) + ' || q.y > ' + f(none.y1) + ') {      // no line in the middle\n' : '    {\n') + near + `    } else sd = 999.0;
    float B = u_rim.y, v = right ? u_val.y : u_val.x, z = right ? u_red.z : 0.0;
    float sv = mix(` + f(s0) + ', ' + f(s1) + `, v), f = (s - ` + f(s0) + ') / ' + f(s1 - s0) + `, back = sv - s;
    float end = step(s, ` + f(s1 + 2.3) + '), ln = step(' + f(foot) + ', s) * end, on = smoothstep(' + f(foot - 20) + ', ' + f(s0) + `, s) * end;      // where the line stands

    // the map up to the line; between the line's ends it goes out along a level edge, from the top mark's end and from the hook's
    float map = smoothstep(0.0, 1.0, sd);
    if (q.x > ` + f(top[0] + 1) + ' && q.y < ' + f(w.h / 2) + ') map *= smoothstep(' + f(top[1] + 2) + ', ' + f(top[1] + 28) + `, q.y);
    if (q.y > ` + f(w.h / 2) + ' && q.x > ' + f(bo[0] - foot + bo[1] * 1.08) + ' - q.y * 1.08) map *= 1.0 - smoothstep(' + f(bo[1] - 27) + ', ' + f(bo[1] - 2) + `, q.y);
    o.a = u_hole.z > 0.0 ? 1.0 - map : 1.0;

    vec3 G = mix(u_glow, u_hot, z), deep = G * G;
    if (sd > -40.0 && sd < 170.0) {
        // the glow over the map: a deep colour at the line that is gone within ` + f(glow) + ` px, bright from 0 up to the value
        float past = max(smoothstep(-1.0, 1.0, back), z), toward = max(exp(-max(back, 0.0) / 230.0), z), in0 = step(0.0, sd);
        float k = u_rim.z * u_red.w, fall = (1.0 - smoothstep(0.0, ` + f(glow) + `, max(sd - B, 0.0))) * in0 * on;
        lay(deep * 0.12, 0.82 * fall);
        lay(mix(deep * 0.62, mix(deep, G, 0.35 + 0.4 * toward), past), min(1.0, fall * fall * mix(0.62, 0.98, past) * k));
        // outside the line a breath of it on the black
        lay(mix(deep, G, 0.4), exp(min(sd, 0.0) / 8.0) * 0.5 * k * ln * (1.0 - in0));
        if (B > 0.0) {        // the band
            float x = clamp((sd - u_rim.x) / (B - u_rim.x), 0.0, 1.0);
            lay(mix(deep * 0.5, G, 0.3 + 0.7 * x * x) * mix(0.42, 1.0, past), cov(abs(sd - B * 0.5) - B * 0.5) * on * 0.96);
            lay(mix(G, vec3(1.0), 0.25) * mix(0.55, 1.0, past), cov(abs(sd - B) - 1.3) * on);
        }
        // the wedge of light behind the pointer; at the shift point it fills the whole rev side
        float fan = max(exp(-max(back, 0.0) / 66.0) * step(0.0, back), z) * in0 * (1.0 - smoothstep(B, 140.0, sd)) * on * (1.0 - z * smoothstep(` + f(s1 - 70) + ', ' + f(s1) + `, s));
        lay(mix(G, u_tip, 0.25 * toward * (1.0 - z)), fan * mix(0.8, 0.6, z) * min(1.0, k));

        // the marks: long at a number, a middle one between two, short ones between
        if (f > -0.003 && f < 1.003) {
            vec4 tk = right ? u_tickR : u_tickL;
            float t = f * tk.x, i = floor(t);
            float n = i < tk.w - 0.5 ? tk.y : !right && i > u_tickM.y - 0.5 ? u_tickM.x : tk.z, u = (t - i) * n, m = floor(u + 0.5);
            float off = abs(u - m) * ` + f(s1 - s0) + ` / (tk.x * n);
            // the revs from the shift zone on: amber, then red blocks on black under the marks, the same over any band
            bool major = m < 0.5 || m > n - 0.5, mid = abs(m * 2.0 - n) < 0.5, red = right && f >= u_red.x;
            if (right && f >= u_red.y) {
                float far = red ? 17.0 : 9.0;
                lay(vec3(0.0), (0.9 - 0.9 * smoothstep(far, far + 7.0, sd)) * in0);
                lay(red ? u_hot : vec3(1.0, 0.66, 0.1), cov(abs(sd - (red ? 11.0 : 7.0)) - (red ? 7.0 : 2.5)) * (red && (major || mid) ? smoothstep(1.4, 2.6, off) : 1.0));
            }
            if (major || !red) lay(u_line * (major || s < sv ? 1.0 : 0.82), cov(off - (major ? 2.5 : 1.2)) * cov(sd - (major ? 26.0 : mid ? 18.0 : 13.0)) * in0);
        }
        // the pointer: a straight blade square to the line at the value, wide there and still 6 px at its tip, which comes out behind
        // the widest number, on a dark edge so that it stands on any map. Its own foot (A, inwards N): the nearest point of the line
        // says nothing past the middle of a rounding
        vec2 A, N;
` + footCalls(L, s0, s1) + `        float in1 = dot(q - A, N), across = abs(N.x * (q.y - A.y) - N.y * (q.x - A.x));
        float w = mix(6.0, 3.0, clamp(in1 / u_rim.w, 0.0, 1.0)), reach = step(0.0, v) * smoothstep(0.0, 2.0, in1) * (1.0 - smoothstep(u_rim.w - 4.0, u_rim.w, in1));
        lay(vec3(0.0), (1.0 - smoothstep(w, w + 6.0, across)) * reach * mix(0.5, 0.3, step(B + 6.0, in1)));
        lay(mix(u_tip, u_glow, smoothstep(B, B + 16.0, in1)), cov(across - w) * reach);
    }

    // the line; at the bottom it ends with a short stroke up, as BMW's does
    vec2 h0 = q - ` + v2([bo[0] - foot, bo[1]]) + `;
    float hook = length(h0 - vec2(27.0, -25.0) * clamp(dot(h0, vec2(0.019941, -0.018464)), 0.0, 1.0)) - u_rim.x;
    lay(vec3(0.0), 0.5 * (1.0 - smoothstep(0.0, 7.0, hook)));
    lay(u_rimC, max(cov(abs(sd) - u_rim.x) * ln, cov(hook)));

    // the lines under the speed and under the gear, this one the song's progress
    vec4 r = right ? u_prog : vec4(` + R.map((n) => f(n)).join(', ') + `, -1.0);
    vec2 e = vec2(max(r.x - px, px - r.x - r.z), abs(q.y - r.y));
    if (e.y < 9.0) {
        lay(vec3(0.0), 0.5 * (1.0 - smoothstep(1.0, 8.0, length(max(e, 0.0)))));
        lay(r.w < 0.0 ? u_line : px < r.x + r.z * r.w ? G : u_line * 0.5, cov(e.x) * cov(e.y - 1.8));
    }

    // the small gauges outside the line: a thin rail, the part in use lit, a pointer
    vec3 c = o.rgb;
    float g = (s - ` + f(G[0]) + ') / ' + f(G[1] - G[0]) + `;
    if (sd < -14.0 && g > -0.1 && g < 1.1) {
        float x = -sd - ` + f(G[2]) + `, y = abs(x), gv = right ? u_val.w : u_val.z;
        vec3 rail = u_line * 0.8, bar = u_line * mix(0.2, 0.62, clamp(g / max(gv, 0.01), 0.0, 1.0));
        if (right) { if (g < ` + f(G[3] * 1.6) + `) { rail = u_cold; bar = u_cold * 0.6; } else if (g > 0.84) rail = u_hot; }
        else if (g < ` + f(G[3]) + `) { rail = u_hot; bar = u_hot * 0.7; }
        float in1 = smoothstep(-0.012, 0.0, g) * (1.0 - smoothstep(1.0, 1.012, g));
        c = mix(c, rail, cov(abs(x - 13.0) - 2.1) * in1);
        c = mix(c, g <= gv ? bar : u_line * 0.16, cov(y - 9.0) * in1);
        c = mix(c, rail, cov(abs(g - clamp(floor(g * 2.0 + 0.5), 0.0, 2.0) * 0.5) * ` + f(G[1] - G[0]) + ` - 2.0) * cov(abs(x - 2.0) - 11.0));
        c = mix(c, u_glow, cov(abs(g - gv) * ` + f(G[1] - G[0]) + ` - 3.1) * cov(abs(x + 1.0) - 15.0));
    }
    gl_FragColor = vec4(min(c / max(o.a, 0.004), vec3(1.0)), o.a);
}
`;
    const mb = { x: x1, y: 0, w: w.w - 2 * x1, h: w.h };
    const mid = `// Between the two sides of the Map theme (GLSL ES 1.00; shared/fx_parts.js): the map goes out along a level edge at the top and
// at the bottom; a soft shadow under the shift lights while one is lit. Without a map all is black.
` + HEAD + `uniform vec4 u_hole;       // the map window x, y, w, h (w 0 = none)
uniform vec4 u_lamps;      // the shift lights while one is lit: x, y, w, h (w 0 = none)

void main() {
    vec2 p = ` + at(mb) + `, e = abs(p - u_lamps.xy - u_lamps.zw * 0.5) - u_lamps.zw * 0.5;
    float map = u_hole.z > 0.0 ? smoothstep(` + f(top[1] + 2) + ', ' + f(top[1] + 28) + ', p.y) * (1.0 - smoothstep(' + f(bo[1] - 27) + ', ' + f(bo[1] - 2) + `, p.y)) : 0.0;
    if (u_lamps.z > 0.0) map *= 0.36 + 0.64 * smoothstep(0.0, 16.0, length(max(e, 0.0)));
    gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0 - map);
}
`;
    return [part(w, mb, mid), part(w, b, side, { set: { u_mirror: [0] } }), part(w, mirror(b, w), side, { set: { u_mirror: [1] } })];
}

/* ---------------- Ribbon's backdrop ---------------- */

/** One layer as before, its shader with the art of the holiday that is on (hud_themes.js "deco") and no other's. */
function deco(w, look) {
    const mode = (look && look.deco) || 0;
    const src = shaders.deco.replace(/\/\/ART(\d)\n([\s\S]*?)\/\/END\n/g, (m, n, art) => (Number(n) === mode ? art : ''));
    return [part({ x: 0, y: 0 }, w, mode ? src : src.replace(/\/\/ANY\n([\s\S]*?)\/\/END\n/g, ''))];
}

/* ---------------- a frame of even tiles ---------------- */

/**
 * A "boxes" layer (shaders.js) whose layout says "even": its tiles are of one size and one look and stand in full rows and columns, without a
 * map window. The same picture, and a pixel finds its tile by a division instead of asking twelve. Null when that is not so (a tile
 * toggled off, a size the fit rounded): the type's own shader draws it. Dyno, 0.45.1: its two layers took a third longer than Track's whole theme.
 */
function boxes(w) {
    const list = Array.isArray(w.boxes) ? w.boxes : [], a = list[0], uniq = (k) => Array.from(new Set(list.map((b) => b[k]))).sort((x, y) => x - y);
    if (w.even !== true || !a || w.hole || list.some((b) => b.toggle || ['w', 'h', 'head', 'border', 'radius', 'headColor'].some((k) => b[k] !== a[k]))) return null;
    const xs = uniq('x'), ys = uniq('y'), step = (l, size) => (l.length > 1 ? l[1] - l[0] : size + 4), px = step(xs, a.w), py = step(ys, a.h);
    const even = (l, d) => l.every((v, i) => Math.abs(v - l[0] - i * d) < 0.01);
    if (xs.length * ys.length !== list.length || !even(xs, px) || !even(ys, py) || px < a.w + 2 || py < a.h + 2) return null;
    const rad = a.radius || 0, gap = [(px - a.w) / 2, (py - a.h) / 2], border = a.border === undefined ? 2 : a.border;
    const fs = `// Even tiles in one layer (GLSL ES 1.00; shared/fx_parts.js boxes): the ground u_bg, ${xs.length} x ${ys.length} rounded tiles ${a.w} x ${a.h} on it, each filled
// u_fill in a frame of u_line, a strip along its top. The tile a pixel is in comes from a division: no loop.
precision mediump float;
varying vec2 v_uv;
uniform vec2 u_size;
uniform vec4 u_bg;
uniform vec4 u_fill;
uniform vec4 u_line;
uniform vec4 ${a.headColor === 'accent' ? 'u_accent' : 'u_head'};
void main() {
    vec2 p = v_uv * u_size - ${v2([xs[0] - w.x - gap[0], ys[0] - w.y - gap[1]])};
    vec2 n = clamp(floor(p / ${v2([px, py])}), vec2(0.0), ${v2([xs.length - 1, ys.length - 1])});
    p -= n * ${v2([px, py])} + ${v2(gap)};
    vec2 q = abs(p - ${v2([a.w / 2, a.h / 2])}) - ${v2([a.w / 2 - rad, a.h / 2 - rad])};
    float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - ${f(rad)};
    vec4 c = mix(p.y < ${f(a.head || 0)} ? ${a.headColor === 'accent' ? 'u_accent' : 'u_head'} : u_fill, u_line, clamp(d + ${f(border + 0.5)}, 0.0, 1.0));
    c.a *= clamp(0.5 - d, 0.0, 1.0);
    float o = c.a + u_bg.a * (1.0 - c.a);
    gl_FragColor = o > 0.0 ? vec4((c.rgb * c.a + u_bg.rgb * u_bg.a * (1.0 - c.a)) / o, o) : vec4(0.0);
}
`;
    return [part(w, { x: 0, y: 0, w: w.w, h: w.h }, fs)];
}

/* ---------------- the parts as one ---------------- */

/**
 * An own dashboard's map in its frame (shared/dash/rim.js FRAME), the Map theme as it was up to 0.44: its two halves, one shader. Up to
 * 0.45.0 one layer whose loop looked for the nearest of 7 pieces in uniform arrays, with atan, cos and sin in it, at every pixel.
 */
function rimOwn(w) {
    const M = rim.rimLine(w.line), sc = rim.rimScale(w, M), s0 = sc[0], s1 = sc[1], G = w.glow, melt = w.melt || [60, 40, 46, 90], g = w.gauges || [0, 0, 40, 0];
    const L = lineOf(M.pts.map((p) => [p[0] - w.x, p[1] - w.y]), M.arcs.map((a) => (a ? [a[0] - w.x, a[1] - w.y, a[2], a[3]] : null)));
    // further in than this nothing of the line shows and no ground is drawn to it (edge 2.4 and more)
    const b = { x: 0, y: 0, w: w.w / 2, h: w.h }, none = emptyOf(L, b, Math.max(190, G + 104, 0.8 * G + 2.4 * (0.2 * G + melt[3])));
    const near = NEAR.replace('vec2 q;', 'vec2 q, dir = vec2(1.0, 0.0);').replace('sd = t.x * c.y - t.y * c.x; }', 'sd = t.x * c.y - t.y * c.x; dir = t; }').replace('sd = e * k; }', 'sd = e * k; dir = vec2(-c.y, c.x) * k / max(l, 0.001); }');
    const half = `// One half of an own dashboard's map in its frame (GLSL ES 1.00; shared/fx_parts.js): the phone's map fills the cluster, and one closed line
// with cut corners runs round it (the calls below: from the middle of the bottom to the middle of the top). Along the line, inside
// it: the speed scale on the left, the rev scale on the right (marks, a glow behind the numbers that is lit up to the value, a
// pointer, the red strip from the redline on); outside it, along the lower cut corner, a small gauge: fuel left, oil temperature
// right. Outside the line all is black. Inside, the map shows while u_hole is set and melts into black towards the line, just deep
// enough under the numbers to read them over a bright map; u_shade are soft dark grounds for what lies on the map, flowing into
// that black where they come near it. The glow gives way round each number. Without a map the inside is black.
` + HEAD + `uniform float u_mirror;    // 0: the left half, 1: the right one, its mirror
uniform vec4 u_tickL;      // speed marks: numbered spans, steps a span, steps a span from span w on, w
uniform vec4 u_tickR;      // rev marks: the same
uniform vec4 u_tickM;      // speed marks: steps a span from span y on, y; the numbers: half a digit's width, 3 digits from mark w on
uniform vec4 u_val;        // 0..1: speed, revs, fuel, oil temperature; below 0: not known (no pointer, nothing lit)
uniform vec4 u_red;        // 0..1 of the rev scale: red from, amber from; the shift flash 0 / 1; the glow's strength (night)
uniform vec4 u_hole;       // the map window x, y, w, h (w 0 = none)
uniform vec4 u_shade[6];   // soft dark grounds over the map, round ended: centre x, y, half width, half height (0 = none)
uniform vec4 u_prog;       // the song's progress line: left end x, y, width (0 = none), 0..1
uniform vec3 u_line;       // the line and the marks
uniform vec3 u_glow;       // the glow and the pointers
uniform vec3 u_hot;        // the red strip, the shift flash
uniform vec3 u_cold;       // the cold end of the oil gauge
` + COV + near + `// how dark it is with ground sh too: the ground and the black at the line (edge: 0 black .. 1 clear) are one shape, a gap between
// them narrower than their slopes closes
float ground(float dark, vec4 sh, vec2 p, float edge) {
    if (sh.z <= 0.0) return dark;
    float r = min(sh.z, sh.w);
    float g = max(length(max(abs(p - sh.xy) - sh.zw + r, 0.0)) - r, 0.0) / 58.0, h = max(1.3 - abs(g - edge), 0.0);
    g = min(g, edge) - h * h * 0.1923;
    return 1.0 - (1.0 - dark) * (1.0 - 0.94 * (1.0 - smoothstep(0.0, 1.0, g)));
}

void main() {
    bool right = u_mirror > 0.5;
    q = vec2(right ? 1.0 - v_uv.x : v_uv.x, v_uv.y) * ` + v2([b.w, b.h]) + `;
    vec2 p = vec2(right ? ` + f(w.w) + ` - q.x : q.x, q.y);
    vec3 c = vec3(0.0);        // colour, already times its coverage
` + (none ? '    if (q.x < ' + f(none.x) + ' || q.y < ' + f(none.y0) + ' || q.y > ' + f(none.y1) + ') {      // no line in the middle\n' : '    {\n') + nearCalls(L).map((n) => '        ' + n + '\n').join('') + `    } else sd = 999.0;
    float v = right ? u_val.y : u_val.x, sv = mix(` + f(s0) + ', ' + f(s1) + ', v), f = (s - ' + f(s0) + ') / ' + f(s1 - s0) + `;
    float on = smoothstep(` + f(s0 - 60) + ', ' + f(s0) + ', s) * (1.0 - smoothstep(' + f(s1) + ', ' + f(s1 + 60) + `, s));      // along the scale, soft past its ends

    // how much black lies over the map: all of it outside the line and round the window's edge, less and less inwards
    float dark = 1.0;
    if (u_hole.z > 0.0) {
        vec2 lo = p - u_hole.xy, hi = u_hole.xy + u_hole.zw - p;
        float open = smoothstep(0.0, ` + f(melt[0]) + `, min(lo.x, hi.x)) * smoothstep(0.0, ` + f(melt[1]) + `, lo.y) * smoothstep(0.0, ` + f(melt[2]) + `, hi.y);
        float under = smoothstep(` + f(s0 - 200) + `, ` + f(s0 - 20) + `, s) * (1.0 - smoothstep(` + f(s1 - 20) + `, ` + f(s1 + 240) + `, s));
        float edge = (sd - mix(` + f(0.2 * G) + `, ` + f(0.8 * G) + `, under)) / (mix(` + f(0.7 * G) + `, ` + f(0.2 * G + melt[3]) + `, under));      // 0 black .. 1 clear
        open *= smoothstep(0.0, 1.0, edge);
        dark = 1.0 - open;
        edge = max(edge, 0.0);
        dark = ground(ground(ground(ground(ground(ground(dark, u_shade[0], p, edge), u_shade[1], p, edge), u_shade[2], p, edge), u_shade[3], p, edge), u_shade[4], p, edge), u_shade[5], p, edge);
    }
    float a = dark;

    if (sd > -4.0 && sd < 190.0) {
        // the glow: a tube at G behind the whole scale, dark red, sharp to the map and soft to the line; from 0 up to the
        // value it is lit, hotter towards the pointer, and behind the pointer its light falls over the map
        float d = sd - ` + f(G) + `, back = sv - s;
        float ramp = d < 0.0 ? exp(d / 15.0) : exp(-d / 2.2);
        float core = exp(-abs(d) / 1.6);
        // round a number (at mark m0; as wide along the line as the digits are across it) the tube nearly goes out
        float m0 = clamp(floor(f * (right ? u_tickR.x : u_tickL.x) + 0.5), 0.0, right ? u_tickR.x : u_tickL.x);
        float wide = u_tickM.z * (right || m0 < 0.5 ? 1.0 : m0 < u_tickM.w - 0.5 ? 2.0 : 3.0);
        float at = abs(f * (right ? u_tickR.x : u_tickL.x) - m0) * ` + f(s1 - s0) + ` / (right ? u_tickR.x : u_tickL.x);
        wide = abs(dir.x) * wide + abs(dir.y) * 15.0;
        float gap = mix(0.16, 1.0, smoothstep(wide - 2.0, wide + 26.0, at)) * u_red.w;
        ramp *= gap; core *= gap;
        c += u_glow * vec3(0.62, 0.1, 0.06) * (ramp * 0.6 + core * 0.35) * on;
        float past = smoothstep(-1.0, 1.0, back), toward = exp(-max(back, 0.0) / 210.0);
        vec3 lit = mix(u_glow * vec3(1.0, 0.36, 0.16), u_glow, toward);
        c += lit * (ramp * (0.5 + 0.5 * toward) + core * 0.6) * past * on;
        float fan = exp(-max(back, 0.0) / 62.0) * past * smoothstep(-8.0, 26.0, sd) * (1.0 - smoothstep(` + f(G - 10) + `, ` + f(G + 104) + `, sd));
        c += u_glow * vec3(1.0, 0.72, 0.5) * fan * 0.62 * u_red.w;
        // at the shift point the rev side's tube goes red
        if (right) c = mix(c, u_hot * min(1.0, (ramp + core) / u_red.w), u_red.z * on);
        a = max(a, min(1.0, max(c.r, max(c.g, c.b))));

        // the marks: long at a number, a middle one between two, short ones between
        vec4 tk = right ? u_tickR : u_tickL;
        float t = f * tk.x, k = floor(t);
        float n = k < tk.w - 0.5 ? tk.y : !right && k > u_tickM.y - 0.5 ? u_tickM.x : tk.z, u = (t - k) * n, m = floor(u + 0.5);
        float off = abs(u - m) * ` + f(s1 - s0) + ` / (tk.x * n);
        bool major = m < 0.5 || m > n - 0.5;
        float len = major ? 24.0 : abs(m * 2.0 - n) < 0.5 ? 16.0 : 10.0;
        if (f > -0.002 && f < 1.002) {
            float mk = cov(off - (major ? 1.9 : 0.8)) * cov(sd - 5.0 - len) * smoothstep(4.0, 5.0, sd);
            vec3 mc = u_line * (major ? 1.0 : s < sv ? 0.9 : 0.62);
            c = mix(c, mc, mk); a = max(a, mk);
            // the rev scale from the redline on: a red strip under the marks, amber before it
            if (right && f >= u_red.y) {
                float st = cov(abs(sd - 10.0) - 3.6) * (major ? smoothstep(1.8, 3.4, off) : 1.0);
                c = mix(c, f >= u_red.x ? u_hot : vec3(0.75, 0.5, 0.08), st); a = max(a, st);
            }
        }
        // the pointer across the scale, thinner inwards, on a dark edge (gone before its tip) so it stands on any map
        float w = mix(3.4, 1.7, clamp(sd / (` + f(G + 60) + `), 0.0, 1.0));
        float along = abs(s - sv);
        float reach = smoothstep(1.0, 3.0, sd) * (1.0 - smoothstep(` + f(G + 56) + `, ` + f(G + 60) + `, sd));
        float sh = (1.0 - smoothstep(w, w + 7.0, along)) * reach * 0.55 * (1.0 - smoothstep(` + f(G + 4) + `, ` + f(G + 52) + `, sd));
        c *= 1.0 - sh * 0.6; a = max(a, sh);
        float pn = cov(along - w) * reach;
        c = mix(c, mix(u_glow, vec3(1.0, 0.93, 0.8), 0.35 * cov(along - w + 1.6)), pn); a = max(a, pn);
    }

    // the line itself with a soft bloom, quieter past the scale's top end and in the middle
    float run = 1.0 - smoothstep(` + f(s1 + 4) + `, ` + f(s1 + 190) + `, s);
    run *= 1.0 - 0.75 * (1.0 - smoothstep(120.0, 330.0, s));
    float ln = cov(abs(sd) - 2.3) * run;
    c += u_line * exp(-abs(sd) / 7.0) * 0.2 * run;
    c = mix(c, u_line, ln); a = max(a, ln);

    // the song's progress
    if (u_prog.z > 0.0) {
        float px = p.x - u_prog.x, pl = cov(abs(p.y - u_prog.y) - 1.5) * cov(-px) * cov(px - u_prog.z);
        c = mix(c, px < u_prog.z * u_prog.w ? u_glow : u_line * 0.34, pl); a = max(a, pl);
    }

    // the small gauges outside the line: a thin rail, the part in use lit, a pointer
    float gf = (s - ` + f(g[0]) + ') / ' + f(g[1] - g[0]) + `;
    if (sd < -14.0 && gf > -0.1 && gf < 1.1) {
        float o = -sd - ` + f(g[2]) + `, gv = right ? u_val.w : u_val.z;
        float in1 = smoothstep(-0.012, 0.0, gf) * (1.0 - smoothstep(1.0, 1.012, gf));
        vec3 rail = u_line * 0.8, bar = u_line * mix(0.2, 0.62, clamp(gf / max(gv, 0.01), 0.0, 1.0));
        if (right) { if (gf < ` + f(g[3] * 1.6) + `) { rail = u_cold; bar = u_cold * 0.6; } else if (gf > 0.84) rail = u_hot; }
        else if (gf < ` + f(g[3]) + `) { rail = u_hot; bar = u_hot * 0.7; }
        c = mix(c, rail, cov(abs(o - 12.0) - 1.4) * in1);
        c = mix(c, bar, cov(abs(o) - 8.0) * in1 * step(gf, gv));
        c = mix(c, u_line * 0.16, cov(abs(o) - 8.0) * in1 * step(gv, gf));
        float g2 = min(abs(gf), min(abs(gf - 0.5), abs(gf - 1.0))) * ` + f(g[1] - g[0]) + `;
        c = mix(c, rail, cov(g2 - 1.3) * cov(abs(o - 2.0) - 10.0));
        c = mix(c, u_glow, cov(abs(gf - gv) * ` + f(g[1] - g[0]) + ` - 2.4) * cov(abs(o + 1.0) - 14.0));
    }
    gl_FragColor = vec4(min(c / max(a, 0.004), vec3(1.0)), a);
}
`;
    return [part(w, b, half, { set: { u_mirror: [0] } }), part(w, mirror(b, w), half, { set: { u_mirror: [1] } })];
}

const MAKE = { mview, vdash, sdash, mdash, deco, boxes, rim: (w) => (w.look === 'map' ? rimmap(w) : rimOwn(w)) };
const kept = new WeakMap();
/** The layers widget w is drawn by (the file's header), or null: one, by its type's own shader. look: the theme's colours. */
function parts(w, look) {
    if (!w || !MAKE[w.type]) return null;
    if (w.type === 'boxes' && w.even !== true) return null;
    const key = String((look && look.deco) || 0), was = kept.get(w);
    if (was && was.key === key) return was.list;
    const list = MAKE[w.type](w, look);
    kept.set(w, { key, list });
    return list;
}
const count = (w) => { const p = parts(w); return p ? p.length : 1; };
const named = (fs) => { const out = {}; fs.replace(/^uniform\s+\w+\s+(\w+)/gm, (m, n) => { out[n] = n; return m; }); return out; };

/**
 * The shaders these widgets are drawn by, each with the size of its layer (comments and blanks apart), as one text: what an own dashboard
 * passed its trial with (user_dash.js). A widget without a shader of ours (a text, a picture) says nothing.
 */
function drawn(widgets) {
    const out = new Set(), add = (fs, l) => out.add(l.w + 'x' + l.h + ' ' + String(fs).replace(/\/\/.*$/gm, '').replace(/\s+/g, ' '));
    (widgets || []).forEach((w) => { const list = parts(w); if (list) list.forEach((p) => add(p.fs, p)); else if (Object.prototype.hasOwnProperty.call(shaders, w.type)) add(shaders[w.type], w); });
    return Array.from(out).sort().join('\n');
}

/**
 * A widget's layers behind the calls one layer takes (cluster_render_client.js): `ref` is any of them, a uniform goes to the
 * parts that declare it, what is true of the layer (visible, opacity) to all of them.
 */
class Layers {
    /** c: the connection; make(part) -> its layer's ref, 0 when refused. */
    constructor(c, list, make) {
        this.base = c;
        this.refused = false;
        this.list = list.map((p) => {
            const names = named(p.fs), as = p.as || {}, takes = {}, ref = make(p);
            Object.keys(names).forEach((n) => { if (!Object.keys(as).some((k) => as[k] === n)) takes[n] = n; });
            Object.keys(as).forEach((k) => { if (names[as[k]]) takes[k] = as[k]; });
            if (!ref) this.refused = true;
            else Object.keys(p.set || {}).forEach((k) => c.uniform(ref, k, p.set[k]));
            return { ref, takes, anims: {} };
        }).filter((l) => l.ref);
        this.nextAnim = 1;
    }
    get refs() { return this.list.map((l) => l.ref); }
    get curves() { return this.base.curves; }
    get noGlide() { return this.base.noGlide; }
    _for(name, fn) { this.list.forEach((l) => { if (l.takes[name]) fn(l, l.takes[name]); }); }
    /** fn(ref, name) for every part that takes the uniform, by the name it has there. */
    eachTaker(name, fn) { this._for(name, (l, n) => fn(l.ref, n)); }
    uniform(ref, name, values, opts) { this._for(name, (l, n) => this.base.uniform(l.ref, n, values, opts)); }
    set(ref, opts) { this.list.forEach((l) => this.base.set(l.ref, opts)); }
    /** One number for the animations of every part that has the uniform, as animate() of the client gives one. */
    animate(ref, opts) {
        const id = opts.anim > 0 ? opts.anim : this.nextAnim++;
        this._for(opts.name, (l, n) => { l.anims[id] = this.base.animate(l.ref, Object.assign({}, opts, { name: n, anim: l.anims[id] || 0 })); });
        return id;
    }
    stop(ref, id) { this.list.forEach((l) => { if (l.anims[id]) { this.base.stop(l.ref, l.anims[id]); delete l.anims[id]; } }); }
}

module.exports = { parts, count, drawn, Layers };
