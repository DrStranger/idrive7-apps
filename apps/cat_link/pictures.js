'use strict';
/**
 * pictures.js - the page's pictures, all drawn: the car and the server, a trip, the comparison, the fault list, the code and the address, the two apps, and what the
 * driver sees of the cameras (which Cat Clusters draws; here it is only a picture on our own page).
 *
 *   P.draw(cv, [name, ...arguments], x, y, w, h, r)      the large ones, in the card
 *   P.thumb(cv, [name, ...], x, y, w, h)                 the small ones, at the left of a row
 * Plain Node 8 (the car's 8.16.2).
 */
const S = require('./page_style');
const { L } = require('./words');

const { C } = S, B = { font: 'bold' };
const NIGHT = [[0, '#22303f'], [1, '#141a21']], EDGE = '#ffffff1c';
const TONES = { ok: C.green, wait: C.blueHi, none: '#5b6675', bad: C.amber };
const NEED = 20;

/** Page style's icons are 30 px: here in any size (s: 1 = 30 px). */
function car(cv, x, y, s, c) {
    const q = (a) => a.map((p) => [x + p[0] * s, y + p[1] * s]);
    cv.polyline(q([[-15, 6], [-15, -1], [-9, -3], [-5, -10], [6, -10], [10, -3], [15, -1], [15, 6], [-15, 6]]), 2.4 * s, c);
    cv.circle(x - 8 * s, y + 7 * s, 3.4 * s, c); cv.circle(x + 8 * s, y + 7 * s, 3.4 * s, c);
}
function rack(cv, x, y, s, c) {
    [-13, 2].forEach((d) => {
        cv.strokeRoundRect(x - 14 * s, y + d * s, 28 * s, 11 * s, 3 * s, 2.4 * s, c);
        cv.circle(x - 7 * s, y + (d + 5.5) * s, 2 * s, c); cv.line(x + s, y + (d + 5.5) * s, x + 8 * s, y + (d + 5.5) * s, 2.4 * s, c);
    });
}
function warning(cv, x, y, s, c) {
    cv.polyline([[x, y - 13 * s], [x + 14 * s, y + 11 * s], [x - 14 * s, y + 11 * s], [x, y - 13 * s]], 2.4 * s, c);
    cv.line(x, y - 4 * s, x, y + 3 * s, 2.4 * s, c); cv.circle(x, y + 7 * s, 1.5 * s, c);
}
function badge(cv, x, y, r, c, what) {
    const k = r / 16, d = '#0c0c0e';
    cv.circle(x, y, r + 3, '#141a21'); cv.circle(x, y, r, c);
    if (what === 'ok') { cv.line(x - 10 * k, y, x - 3 * k, y + 7 * k, 3.5 * k, d); cv.line(x - 3 * k, y + 7 * k, x + 10 * k, y - 8 * k, 3.5 * k, d); }
    else if (what === 'no') { cv.line(x - 6 * k, y - 6 * k, x + 6 * k, y + 6 * k, 3.4 * k, d); cv.line(x - 6 * k, y + 6 * k, x + 6 * k, y - 6 * k, 3.4 * k, d); }
    else if (what === 'dots') [-6, 0, 6].forEach((i) => cv.circle(x + i * k, y, 2 * k, d));
    else if (what) cv.text(what, x, y + r * 0.42, r * (what.length > 2 ? 0.8 : 1.15), d, { align: 'center', font: 'bold', literal: true });
}
function sign(cv, x, y, d, dark) {
    cv.circle(x, y, d / 2, '#dc1e28'); cv.circle(x, y, d * 0.385, dark ? '#0c0c0e' : '#f4f4f4');
    cv.text('60', x, y + d * 0.155, d * 0.44, dark ? '#ffffff' : '#0c0c0e', { align: 'center', font: 'bold', literal: true });
}
const ground = (cv, x, y, w, h, r, stops) => { cv.card(x, y, w, h, r, stops || NIGHT); };
const ahead = () => L('wM', 350);

/* ---------------- the driver's place, for the cameras ---------------- */

function road(cv, x, y, w, h, hz) {
    const hy = y + h * hz, cx = x + w / 2, pw = Math.min(w, h * 2.6);
    cv.gradientRect(x, y, w, hy - y, [[0, '#17212f'], [0.6, '#2c3f55'], [1, '#5d6f80']]);
    [[7, 0.17, '#34465a', 0.4], [11, 0.09, '#22303f', 2]].forEach((q) => {
        const p = [];
        for (let i = 0; i <= 40; i++) { const t = i / 40; p.push([x + w * t, hy - h * q[1] * (0.45 + 0.35 * Math.sin(t * q[0] + q[3]) + 0.2 * Math.sin(t * q[0] * 2.3 + q[3] * 2))]); }
        cv.fillUnder(p, hy + 1, q[2]);
    });
    cv.gradientRect(x, hy, w, y + h - hy, [[0, '#24313a'], [1, '#141c22']]);
    const strip = (a, b, c, d, col) => cv.quad([[cx + a * pw, hy], [cx + b * pw, hy], [cx + c * pw, y + h], [cx + d * pw, y + h]], col);
    strip(-0.012, 0.012, 0.40, -0.40, '#333a41'); strip(0.010, 0.011, 0.370, 0.352, '#b9c4cd70'); strip(-0.011, -0.010, -0.352, -0.370, '#b9c4cd70');
    [[0.12, 0.2], [0.3, 0.44], [0.58, 0.8]].forEach((t) => { const at = (k, s) => [cx + s * pw * (0.0008 + 0.012 * k), hy + (y + h - hy) * k]; cv.quad([at(t[0], -1), at(t[0], 1), at(t[1], 1), at(t[1], -1)], '#b9c4cd70'); });
}
/** what: 'both' (the box on the cluster and on the HUD), 'none' */
function place(cv, what, x, y, w, h, r, under) {
    const on = what !== 'none', ch = Math.min(w * 0.33, h * 0.42), cw = ch * 8 / 3, hh = Math.min(w * 0.66 / 2.1, h * 0.32), hw = hh * 2.1, top = y + h * 0.5;
    cv.clip(x, y, w, h);
    road(cv, x, y, w, h * 0.62, 0.62);
    const p = [];
    for (let i = 0; i <= 24; i++) { const t = i / 24; p.push([x + w * t, top + h * 0.05 - h * 0.2 * t * (1 - t)]); }
    cv.fillUnder(p, y + h, '#2a3038');
    cv.gradientRect(x, top + h * 0.05, w, y + h - top - h * 0.05, [[0, '#2a3038'], [0.2, '#1a1e24'], [1, '#101317']]);
    const hx = x + (w - hw) / 2, hy = y + (top - y - hh) * 0.42, cx = x + (w - cw) / 2, cy = top + (y + h - top - ch) * 0.62;
    if (on) {
        cv.roundRect(hx, hy, hw, hh, hh * 0.1, '#070a0eb8'); cv.strokeRoundRect(hx, hy, hw, hh, hh * 0.1, 1.2, '#ffffff60');
        const d = hh * 0.6, t = hh * 0.27, tw = cv.textWidth(ahead(), t, B), gx = hx + (hw - d - hw * 0.05 - tw) / 2;
        sign(cv, gx + d / 2, hy + hh / 2, d, true); cv.text(ahead(), gx + d + hw * 0.05, hy + hh / 2 + t * 0.35, t, '#ffffff', { font: 'bold', literal: true });
    } else {
        for (let a = hx; a < hx + hw - 6; a += 12) { cv.fillRect(a, hy, 6, 1.4, '#ffffff58'); cv.fillRect(a, hy + hh, 6, 1.4, '#ffffff58'); }
        for (let b = hy; b < hy + hh - 6; b += 12) { cv.fillRect(hx, b, 1.4, 6, '#ffffff58'); cv.fillRect(hx + hw, b, 1.4, 6, '#ffffff58'); }
    }
    const e = Math.max(4, ch * 0.045);
    cv.roundRect(cx - e, cy - e, cw + 2 * e, ch + 2 * e, ch * 0.12, '#050607'); cv.strokeRoundRect(cx - e, cy - e, cw + 2 * e, ch + 2 * e, ch * 0.12, 1, '#ffffff20');
    [[0.16, 60], [0.84, -20]].forEach((q) => { const ax = cx + cw * q[0], ay = cy + ch * 0.55, rr = ch * 0.34; cv.arc(ax, ay, rr - ch * 0.05, rr, -135, 135, '#2a323d'); cv.arc(ax, ay, rr - ch * 0.05, rr, -135, q[1], on ? '#8792a2' : '#59636f'); });
    if (on) { sign(cv, cx + cw / 2, cy + ch * 0.37, ch * 0.52, false); cv.text(ahead(), cx + cw / 2, cy + ch * 0.87, ch * 0.2, '#ffffff', { align: 'center', font: 'bold', literal: true }); }
    cv.noclip();
    // the kit clips to rectangles only: the four corners are covered with what is under the picture
    [[x + r, y + r, -90, 0], [x + w - r, y + r, 0, 90], [x + w - r, y + h - r, 90, 180], [x + r, y + h - r, 180, 270]].forEach((q) => cv.arc(q[0], q[1], r, r * 1.5, q[2], q[3], under || C.card));
}
/** The small mark of the cameras: a sign and how far; off: crossed out. */
function mark(cv, off, x, y, w, h, r) {
    ground(cv, x, y, w, h, r, [[0, '#2c3f55'], [1, '#1c2733']]);
    sign(cv, x + w * 0.27, y + h / 2, h * 0.72, false); cv.text(ahead(), x + w * 0.49, y + h / 2 + 8, 23, '#ffffff', { font: 'bold', literal: true });
    if (off) { const a = x + w / 2, b = y + h / 2; cv.roundRect(x, y, w, h, r, '#0b0c0ed0'); cv.arc(a, b, 12, 15, 0, 360, C.off); cv.line(a - 9, b + 9, a + 9, b - 9, 3, C.off); }
}

/* ---------------- ours ---------------- */

const APPS = {
    give: ['draws', 'ready', 1, 0, C.blueHi, 1], on: ['drawsOnly', 'records', 0, 1, C.live, 1], off: ['drawsOnly', 'recOff', 0, 0, '#5b6675', 1],
    gone: ['drawsOnly', 'noneHere', 1, 2, C.amber, 0], on2: ['records', 'ready', 1, 0, '#5b6675', 1], off2: ['recOff', 'ready', 0, 0, '#5b6675', 1], mute2: ['silent', 'records', 2, 1, C.amber, 0],
    old: ['oldVer', 'waits', 2, 0, C.amber, 0], mute: ['silent', 'waits', 2, 1, C.amber, 0], mute3: ['silent', 'recOff', 2, 0, C.amber, 0], back: ['ready', 'ready', 1, 1, '#5b6675', 0], unk: ['unknown', 'unknown', 0, 0, '#5b6675', 0], wait: ['thisTrip', 'nextTrip', 1, 1, C.blueHi, 1],
};
const SAID = {
    draws: ['draws and records', 'рисует и пишет'], ready: ['ready', 'готов'], drawsOnly: ['draws', 'рисует'], records: ['records', 'пишет'], recOff: ['recording off', 'запись выключена'],
    noneHere: ['records nothing', 'не пишет'], oldVer: ['old version', 'старая версия'], waits: ['waits', 'ждёт'], silent: ['silent', 'молчит'], unknown: ['not known yet', 'пока не известно'], thisTrip: ['records this trip', 'пишет эту поездку'], nextTrip: ['does the next', 'запишет следующую'],
};
const one = (t, k) => { const ax = 3 * (t[1] - t[0]), bx = 3 * (t[2] - t[1]) - ax, cx = t[3] - t[0] - ax - bx; return ((cx * k + bx) * k + ax) * k + t[0]; };
/** The way of a trip in units of its height: two curves. */
const WAY = [];
[[[0.18, 0.62, 0.52, 0.98], [0.74, 0.92, 0.18, 0.34]], [[0.98, 1.34, 1.2, 1.62], [0.34, 0.46, 0.8, 0.62]]].forEach((s, i) => { for (let k = i ? 1 : 0; k <= 32; k++) WAY.push([one(s[0], k / 32), one(s[1], k / 32)]); });
/** The same way as short dashes, equally far apart: where each is, and which way it lies. */
const DASH = [], LONG = 0.02;
for (let i = 1, left = 0.13; i < WAY.length; i++) {
    const a = WAY[i - 1], b = WAY[i], d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    for (; left <= d; left += 0.16) DASH.push([a[0] + (b[0] - a[0]) * left / d, a[1] + (b[1] - a[1]) * left / d, (b[0] - a[0]) / d * LONG, (b[1] - a[1]) / d * LONG]);
    left -= d;
}

const DRAW = {
    server(cv, x, y, w, h, r, m) {
        ground(cv, x, y, w, h, r);
        const k = Math.min(h / 78, w / 190), cy = y + h / 2, mx = x + w / 2, c = TONES[m];
        car(cv, mx - 62 * k, cy, 1.35 * k, '#eef2f8'); rack(cv, mx + 62 * k, cy, 1.25 * k, m === 'none' ? '#8a96a8' : '#eef2f8');
        for (let i = -3; i <= 3; i++) if (Math.abs(i) > 1 || m === 'none') cv.circle(mx + i * 10.5 * k, cy, 2 * k, c);
        if (m !== 'none') badge(cv, mx, cy, 10 * k, c, m === 'ok' ? 'ok' : m === 'bad' ? 'no' : 'dots');
    },
    /** m: ok, none, bad, rec, wait (n trips), wait0 (none so far) */
    trips(cv, x, y, w, h, r, m, n) {
        ground(cv, x, y, w, h, r);
        const q = Math.min(h, w / 2.05), ox = x + w / 2 - q, oy = y + (h - q) / 2, p = WAY.map((a) => [ox + a[0] * q, oy + a[1] * q]), dots = m === 'none' || m === 'bad';
        const col = m === 'none' ? '#5b6675' : m === 'bad' ? C.amber : '#4a9bff', a = p[0], b = p[p.length - 1];
        p.forEach((c) => cv.circle(c[0], c[1], q * 0.065, '#0e151d'));
        cv.polyline(p, q * 0.13, '#0e151d');
        if (dots) DASH.forEach((d) => { const u = ox + d[0] * q, v = oy + d[1] * q, u1 = u + d[2] * q, v1 = v + d[3] * q; cv.circle(u, v, q * 0.0325, col); cv.circle(u1, v1, q * 0.0325, col); cv.line(u, v, u1, v1, q * 0.065, col); }); else { p.forEach((c) => cv.circle(c[0], c[1], q * 0.0325, col)); cv.polyline(p, q * 0.065, col); }
        cv.circle(a[0], a[1], q * 0.085, '#eef2f8'); cv.circle(a[0], a[1], q * 0.045, '#141a21');
        if (m === 'rec') { cv.circle(b[0], b[1], q * 0.16, '#ff5a4e40'); cv.circle(b[0], b[1], q * 0.09, C.red); return; }
        badge(cv, b[0], b[1], q * 0.17, m === 'wait' || m === 'wait0' ? C.blueHi : TONES[m] || C.green, m === 'wait0' ? 'dots' : m === 'wait' ? String(n) : m === 'none' ? '' : m === 'bad' ? 'no' : 'ok');
    },
    /** n of NEED the same; n null: how many is not known (Cat Clusters 0.46.0 does not say) */
    shadow(cv, x, y, w, h, r, n) {
        ground(cv, x, y, w, h, r);
        const cy = y + h * 0.42, d = h * 0.4;
        [[-1, 'Cat Clusters'], [1, 'Cat Link']].forEach((q) => { const cx = x + w / 2 + q[0] * w * 0.2; sign(cv, cx, cy - h * 0.05, d, false); if (h > 150) cv.text(q[1], cx, cy + d / 2 + h * 0.075, 22, C.off, { align: 'center', literal: true }); });
        cv.text('=', x + w / 2, cy + h * 0.03, h * 0.22, C.live, { align: 'center', font: 'bold', literal: true });
        if (n === null) return;
        const tw = w * 0.86 / NEED, x0 = x + w * 0.07;
        for (let i = 0; i < NEED; i++) cv.roundRect(x0 + i * tw + 2, y + h * 0.84, tw - 4, Math.max(6, h * 0.05), 3, i < n ? C.live : '#3a4654');
    },
    count(cv, x, y, w, h, r, n) {
        ground(cv, x, y, w, h, r);
        sign(cv, x + w * 0.27, y + h * 0.42, h * 0.58, false);
        if (n === null) { sign(cv, x + w * 0.73, y + h * 0.42, h * 0.58, false); cv.text('=', x + w / 2, y + h * 0.42 + 9, 26, C.live, { align: 'center', font: 'bold', literal: true }); return; }
        const t = String(n), z = w * 0.84, tail = L('cSame', '', NEED).trim();
        cv.text(t, x + w * 0.49, y + h * 0.42 + 9, 26, '#ffffff', { font: 'bold', literal: true });
        cv.text(tail, x + w * 0.49 + cv.textWidth(t, 26, B) + 7, y + h * 0.42 + 8, 20, C.off, { literal: true });
        cv.roundRect(x + w * 0.08, y + h * 0.82, z, 5, 2.5, '#3a4654'); if (n > 0) cv.roundRect(x + w * 0.08, y + h * 0.82, z * n / NEED, 5, 2.5, C.live);
    },
    faults(cv, x, y, w, h, r, m) {
        ground(cv, x, y, w, h, r);
        const q = h * 0.76, sw = q * 0.78, x0 = x + w / 2 - sw / 2, y0 = y + (h - q) / 2;
        cv.roundRect(x0, y0, sw, q, q * 0.07, '#e8edf3'); warning(cv, x0 + sw / 2, y0 + q * 0.27, q / 95, '#c47f10');
        [0.52, 0.66, 0.8].forEach((t, i) => cv.roundRect(x0 + sw * 0.16, y0 + q * t, sw * (i === 2 ? 0.42 : 0.68), Math.max(2, q * 0.05), 1, '#9aa6b8'));
        badge(cv, x0 + sw, y0 + q * 0.86, q * 0.14, TONES[m], m === 'ok' ? 'ok' : m === 'wait' ? 'dots' : '');
    },
    /** 428913 -> 428 913, as large as there is room for; the server's page shows the same */
    code(cv, x, y, w, h, r, code) {
        ground(cv, x, y, w, h, r);
        const z = Math.min(h * 0.5, 104);
        cv.text(L('codeFor'), x + w / 2, y + h * 0.24, 24, C.off, { align: 'center', literal: true });
        cv.text(code, x + w / 2, y + h * 0.58 + z * 0.3, z, '#ffffff', { align: 'center', font: 'bold', spacing: 4, literal: true });
    },
    address(cv, x, y, w, h, r, host) {
        ground(cv, x, y, w, h, r);
        const z = Math.max(26, Math.min(68, Math.floor(68 * (w - 40) / Math.max(1, cv.textWidth(host, 68, B)))));
        cv.text(L('onPhone'), x + w / 2, y + h * 0.3, 26, C.off, { align: 'center', literal: true });
        cv.text(host, x + w / 2, y + h * 0.66, z, '#ffffff', { align: 'center', font: 'bold', literal: true });
    },
    apps(cv, x, y, w, h, r, m) {
        ground(cv, x, y, w, h, r);
        const a = APPS[m], bh = Math.min(h * 0.56, 120), bw = Math.min(w * 0.36, 262), cy = y + h / 2, mx = x + w / 2, ru = require('./words').lang();
        [['Cat Clusters', x + w * 0.05], ['Cat Link', x + w * 0.95 - bw]].forEach((q, i) => {
            const s = a[2 + i], bx = q[1];
            cv.roundRect(bx, cy - bh / 2, bw, bh, 14, '#0f1419'); cv.strokeRoundRect(bx, cy - bh / 2, bw, bh, 14, 2, s === 2 ? C.amber : s ? C.live : '#4a525d');
            cv.text(q[0], bx + bw / 2, cy - 2, 25, '#ffffff', { align: 'center', font: 'bold', literal: true }); cv.text(SAID[a[i]][ru], bx + bw / 2, cy + 30, 21, s === 2 ? C.amber : s ? C.live : C.dim, { align: 'center', literal: true });
        });
        if (a[5]) { cv.line(mx - 34, cy, mx + 30, cy, 5, a[4]); cv.line(mx + 14, cy - 17, mx + 32, cy, 5, a[4]); cv.line(mx + 32, cy, mx + 14, cy + 17, 5, a[4]); }
        else if (m === 'mute' || m === 'mute2' || m === 'gone') { cv.line(mx - 13, cy - 13, mx + 13, cy + 13, 5, a[4]); cv.line(mx - 13, cy + 13, mx + 13, cy - 13, 5, a[4]); }
    },
    place(cv, x, y, w, h, r, what) { place(cv, what, x, y, w, h, r); },
    mark(cv, x, y, w, h, r, off) { mark(cv, off, x, y, w, h, r); },
};
function draw(cv, pic, x, y, w, h, r) {
    DRAW[pic[0]].apply(null, [cv, x, y, w, h, r].concat(pic.slice(1)));
    cv.strokeRoundRect(x, y, w, h, r, 1, EDGE);
}

module.exports = { draw, thumb: (cv, pic, x, y, w, h) => draw(cv, pic, x, y, w, h, 7), SAID };
