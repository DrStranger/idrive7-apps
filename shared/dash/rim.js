'use strict';
/**
 * The line of the theme «Карта» (the widget "rim", shared/fx_parts.js): one closed line with cut corners round the map, the
 * speed scale on its left half, the rev scale mirrored on the right. rimLine, rimAt and rimScale are the geometry the engine
 * draws it by (hud.js takes them from here); FRAME is the one shape an own dashboard's "rim" has, with the scales a file may
 * choose from.
 */
const RIM_POINTS = 8;              // the shader's points at most (7 pieces)

/**
 * The line from its corners [[x, y], [x, y, r], ...]: the ends as they are, every corner between them rounded with radius r.
 * { pts: the points where its pieces meet, arcs: piece i's [centre x, y, r, sweep] or null for a straight one, cum: the arc
 * length at each point, len }. Throws when it has too many corners or a rounding does not fit between its neighbours.
 */
function rimLine(corners) {
    const pts = [corners[0].slice(0, 2)], arcs = [];
    for (let i = 1; i < corners.length - 1; i++) {
        const P = corners[i], A = corners[i - 1], B = corners[i + 1];
        const la = Math.hypot(P[0] - A[0], P[1] - A[1]), lb = Math.hypot(B[0] - P[0], B[1] - P[1]);
        const a = [(P[0] - A[0]) / la, (P[1] - A[1]) / la], b = [(B[0] - P[0]) / lb, (B[1] - P[1]) / lb];
        const turn = Math.atan2(a[0] * b[1] - a[1] * b[0], a[0] * b[0] + a[1] * b[1]), r = P[2], side = turn < 0 ? -1 : 1;
        const cut = r * Math.tan(Math.abs(turn) / 2), from = [P[0] - a[0] * cut, P[1] - a[1] * cut], was = pts[pts.length - 1];
        if (!(r > 0) || !((from[0] - was[0]) * a[0] + (from[1] - was[1]) * a[1] > 0) || cut >= lb) throw new Error('rim: corner ' + i + ' does not fit');
        pts.push(from, [P[0] + b[0] * cut, P[1] + b[1] * cut]);
        arcs.push(null, [from[0] - a[1] * r * side, from[1] + a[0] * r * side, r, turn]);
    }
    pts.push(corners[corners.length - 1].slice(0, 2));
    arcs.push(null);
    if (pts.length > RIM_POINTS) throw new Error('rim: more than ' + (RIM_POINTS / 2 - 1) + ' corners');
    const cum = [0];
    for (let i = 1; i < pts.length; i++) {
        const g = arcs[i - 1];
        cum.push(cum[i - 1] + (g ? Math.abs(g[2] * g[3]) : Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])));
    }
    return { pts, arcs, cum, len: cum[cum.length - 1] };
}
/** The point at arc length s of a rimLine, inset px to its inner side: [x, y]. */
function rimAt(L, s, inset) {
    let i = 0;
    while (i < L.arcs.length - 1 && s > L.cum[i + 1]) i++;
    const a = L.pts[i], b = L.pts[i + 1], g = L.arcs[i], h = (s - L.cum[i]) / (L.cum[i + 1] - L.cum[i]);
    if (g) {
        const ang = Math.atan2(a[1] - g[1], a[0] - g[0]) + g[3] * h, r = g[2] + (g[3] > 0 ? -1 : 1) * inset;
        return [g[0] + Math.cos(ang) * r, g[1] + Math.sin(ang) * r];
    }
    const l = L.cum[i + 1] - L.cum[i], t = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    return [a[0] + (b[0] - a[0]) * h - t[1] * inset, a[1] + (b[1] - a[1]) * h + t[0] * inset];
}
/** Arc length at the scales' 0 and top mark: "zero" and "top", their x on the line's first and last straight piece. */
function rimScale(w, L) {
    const n = L.pts.length, a = L.pts[0], b = L.pts[n - 2], z = L.pts[n - 1];
    return [Math.abs(a[0] - w.zero), L.cum[n - 2] + (w.top - b[0]) / (z[0] - b[0]) * (L.len - L.cum[n - 2])];
}

/** The frame: the theme's line, scales and gauges, and the look the theme had up to 0.44 (its own is another since 0.45.0: fx_parts.js
 *  rimmap); an own dashboard keeps the picture it was made with. */
const FRAME = {
    line: [[960, 648], [262, 648, 140], [30, 364, 140], [330, 104, 320], [960, 52]],
    zero: 384, top: 700, glow: 58, gap: 32,
    hole: [144, 90, 1632, 546], part: [0, 62, 1088, 364], melt: [50, 40, 22, 60],
    gauges: [752, 968, 44, 0.125],
    font: 'k_scale', cell: 36, digit: 26,
};
/**
 * The speed scales by where they end, km/h, each with the mph one the same car shows on "мили": the numbers stand evenly
 * along the line, the town's speeds take most of it. steps: marks between two numbers, then twice (marks, from span n on).
 */
const SPEEDS = {
    200: { metric: { marks: [0, 20, 40, 60, 80, 100, 150, 200], steps: [10, 5, 5] }, us: { marks: [0, 10, 20, 30, 40, 60, 80, 100, 120], steps: [10, 4, 4] } },
    260: { metric: { marks: [0, 20, 40, 60, 100, 140, 200, 260], steps: [10, 4, 3, 6, 5] }, us: { marks: [0, 10, 20, 30, 40, 60, 80, 120, 160], steps: [10, 4, 4, 8, 6] } },
    320: { metric: { marks: [0, 20, 40, 60, 100, 140, 200, 260, 320], steps: [10, 4, 3, 6, 5] }, us: { marks: [0, 10, 20, 30, 40, 60, 80, 120, 160, 200], steps: [10, 4, 4, 8, 6] } },
};
const RPMS = [5000, 6000, 7000, 8000];

/** Where a scale's numbers stand: [{ x, y, w, h, text }], evenly along the line, each `gap` px inside it whatever its width. */
function numbers(texts, right) {
    const F = FRAME, L = rimLine(F.line), sc = rimScale(F, L);
    return texts.map((t, i) => {
        const s = sc[0] + (sc[1] - sc[0]) * i / (texts.length - 1);
        const a = rimAt(L, s, 0), b = rimAt(L, s, 1), nx = Math.abs(b[0] - a[0]), ny = Math.abs(b[1] - a[1]);
        const p = rimAt(L, s, F.gap + nx * t.length * F.digit / 2 + ny * 15), w = t.length * F.digit + 10;
        return { x: Math.round((right ? 1920 - p[0] : p[0]) - w / 2), y: Math.round(p[1] - F.cell / 2), w, h: F.cell, text: t };
    });
}

let walked = null;
/** How dark the rim itself makes the map at a point, 0..1 (the shader's "dark", without its grounds): 1 outside the line, less inwards. */
function dark(x, y) {
    const F = FRAME, G = F.glow, L = rimLine(F.line), sc = rimScale(F, L), px = x > 960 ? 1920 - x : x;
    if (!walked) { walked = []; for (let s = 0; s <= L.len; s += 6) walked.push([s].concat(rimAt(L, s, 0), rimAt(L, s, 1))); }
    const ease = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
    let s = 0, d = 1e9, sd = 0;
    walked.forEach((q) => { const l = Math.hypot(px - q[1], y - q[2]); if (l < d) { d = l; s = q[0]; sd = Math.hypot(px - q[3], y - q[4]) < l ? l : -l; } });
    const under = ease(sc[0] - 200, sc[0] - 20, s) * (1 - ease(sc[1] - 20, sc[1] + 240, s));
    const edge = (sd - (0.2 + 0.6 * under) * G) / ((0.7 - 0.5 * under) * G + F.melt[3] * under);
    return 1 - ease(0, F.melt[0], px - F.hole[0]) * ease(0, F.melt[1], y - F.hole[1]) * ease(0, F.melt[2], F.hole[1] + F.hole[3] - y) * ease(0, 1, edge);
}
/**
 * Whether letters in r would stand on the rim's own things: a number of a scale (of either units), the marks and the bright tube
 * behind them, the line itself, a corner gauge with its pointer. o: { speed, rpm, gauges }, the element's settings. (The long pointer
 * reaches a little further in, as it did over the theme's speed up to 0.44.)
 */
function onScale(r, o) {
    const F = FRAME, L = rimLine(F.line), sc = rimScale(F, L), S = SPEEDS[o.speed];
    const inR = (x, y) => x > r.x && x < r.x + r.w && y > r.y && y < r.y + r.h;
    const boxes = numbers(S.metric.marks.map(String), false).concat(numbers(S.us.marks.map(String), false),
        numbers(Array.from({ length: o.rpm / 1000 + 1 }, (x, i) => String(i)), true));
    // (a number's box has some 4 px of air round its digits)
    if (boxes.some((b) => b.x + 4 < r.x + r.w && r.x < b.x + b.w - 4 && b.y + 4 < r.y + r.h && r.y < b.y + b.h - 4)) return true;
    const across = (s, from, to) => {
        const a = rimAt(L, s, 0), b = rimAt(L, s, 1);
        for (let d = from; ; d = Math.min(to, d + 4)) {
            const x = a[0] + (b[0] - a[0]) * d, y = a[1] + (b[1] - a[1]) * d;
            if (inR(x, y) || inR(1920 - x, y)) return true;
            if (d >= to) return false;
        }
    };
    for (let s = 120; s <= L.len; s += 4) {             // before 120 the line has faded out (the shader's "run")
        const scale = s > sc[0] - 20 && s < sc[1] + 10, g = o.gauges && s > F.gauges[0] - 4 && s < F.gauges[1] + 4;
        if (across(s, g ? -F.gauges[2] - 14 : -4, scale ? F.glow + 8 : 4)) return true;
    }
    return false;
}

module.exports = { RIM_POINTS, rimLine, rimAt, rimScale, FRAME, SPEEDS, RPMS, numbers, dark, onScale };
