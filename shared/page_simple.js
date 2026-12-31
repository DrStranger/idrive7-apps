'use strict';
/**
 * page_simple.js - the simple page (0.47.0, "B, list"): one column of rows, each with a small picture of what is on, and on the right one large
 * picture of the row the controller is on. Turning only looks, a press sets. The former page stands whole behind its last row «Как раньше» (page.js
 * 'main', opened over this one: «Назад» or a push left leads back here).
 *
 * Another face, never another way round a gate: a theme goes through page.js chooseLayout() (the shared screen's question, a calibration left, the
 * guard: parked, the trial), a switch through setOn() / setByMode() / set(). Nothing is written by looking.
 *
 *   start(p)            page.js start(), with p.simple = true (apps/cat_clusters/main.js): the simple page is the bottom view
 *   VIEWS.simple        «Главная»: the line of state (page_status.js phrase(), in words that fit), then the six rows
 *   VIEWS.simpleThemes  «Приборы»: «По режимам езды», then the themes; v.set: a mode's key, the theme for that mode alone
 *   VIEWS.simpleModes   «По режимам езды»
 *   VIEWS.simpleHud, simpleMap, simpleCams, simpleMore    «HUD», «Карта телефона», «Камеры», «Тонкая настройка»: simple_views.js
 *   scope(p)            what a pick on «Приборы» sets: { all, keys, mode }
 * A view here has whole: true (it draws its own head and «Назад») and draws rows(); { key, h, label, value, thumb, on, off, sw, chev, amber, run, look }:
 *   run() on a press; look() -> what the right card shows: { pic(x, y, w, h), name, desc, foot, tone } or { name, lines, desc }
 *   { head }: a line of words between the rows, no place. A row with a value has side: { title, cur, options: [[value, words, more]], pic(value), set(value) }:
 *   the card then lists its choices. A press on the row gives them the controller (v.side: { key: the row, f: the choice }), a push left or a choice gives
 *   it back. What the controller has not got at the moment (the choices, or then the rows) only a finger takes: v.hits, ctx.onTap.
 *
 * The controller: kit ctx.focus / onFocus / onPush. v.f is the row it is on, kept with the view, so one comes back to it. A row out of sight is a
 * target of no height: a place for the knob, which brings it into view; a press on it does no more than that. Plain Node 8 (the car's 8.16.2).
 */
const G = require('./kit/gauges');
const PT = require('./page_text');
const S = require('./page_style');
const T = require('./simple_text');
const scene = require('./simple_scene');
const Pics = require('./simple_pics');

const L = PT.L, C = S.C;
const X0 = 20, LW = 770, PX = 804, PW = 776, Y0 = 36, LY = 102, SY = 30, MY = 90, FOOT = 164;
const DIM = '#66707e', ON = '#212225';            // a row that can't be pressed; the ground of the row in focus
const MODES = ['inComfort', 'inSport', 'inEco'], OTHERS = ['inHybrid', 'inElectric', 'inSportInd'];

/* ---------------- what is on ---------------- */
const cl = (p) => p.E.cluster, hd = (p) => p.E.hud;
const alive = (e) => !!(e && e.hud);
const isOff = (e, p) => p.get(e, 'on') === false;
/** The theme on the cluster by his choice, 'off' while the display is switched off. */
const themeNow = (p) => (isOff(cl(p), p) ? 'off' : p.chosen(cl(p)));
const themeName = (p, v) => (v === 'off' ? L('As from the factory') : p.themeName(cl(p), v));
function themeLine(p, v) {
    if (v === 'off') { const o = p.offCard(cl(p)); return o.pic ? cap(o.tag) : L('BMW\'s own dials, nothing changed'); }
    const t = T.THEMES.find((x) => x[0] === v);
    return t ? L(t[1]) : p.isOwn(v) ? L('Your own dashboard') : '';
}
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
/** The three modes have one theme, and nothing else has its own: a pick sets them all. */
function alike(p) {
    const e = cl(p), a = p.get(e, MODES[0]);
    return p.get(e, 'byMode') === true && MODES.every((k) => p.get(e, k) === a) && OTHERS.every((k) => !p.item(e, k) || p.get(e, k) === 'same');
}
/** keys: the setting that shows now first, page.js chooseLayout() writes the others beside it without a second redraw of the display. */
function scope(p) {
    const e = cl(p), key = p.lookKey(e);
    if (p.get(e, 'byMode') !== true) return { all: true, keys: 'hudLayout', mode: '' };
    if (!alike(p)) return { all: false, keys: key, mode: p.modeName(key) };
    return { all: true, keys: [key].concat(['hudLayout'].concat(MODES).filter((k) => k !== key)), mode: '' };
}
function pick(p, name, set) {
    const e = cl(p), s = scope(p);
    if (!set && name === 'off' && (s.all || isOff(e, p))) { if (!isOff(e, p)) p.setOn(e, false); return; }
    p.chooseLayout(e, set || s.keys, name);
}
/** Where the phone's map shows: { cluster, hud, lost, known, bmw } (page_map.js's own words for it); bmw: on the dials, but in none of the themes. */
function mapNow(p) {
    const m = p.mapPage, W = p.woc ? p.woc.W() : null;
    const out = { cluster: false, hud: false, lost: false, known: false, bmw: false };
    if (!m || !p.woc) return out;
    const c = p.clusterMap(), h = p.woc.shown('hud');
    out.known = c !== null && (h === 0 || h === 1);
    out.cluster = c === true;
    out.bmw = c === true && p.get(cl(p), 'mapInTheme') !== true;
    out.hud = h === 1;
    out.lost = !!m.lost(W);
    return out;
}
const where = (a) => (a.cluster ? (a.hud ? 'both' : 'cluster') : a.hud ? 'hud' : 'none');
const WHERE = { both: 'Dials and HUD', cluster: 'Only the dials', hud: 'Only the HUD', none: 'Nowhere' };
const LOW = { both: 'dials and HUD', cluster: 'the dials', hud: 'HUD' };
const MAP_LINE = { both: 'The phone\'s map on both displays', cluster: 'The HUD keeps its layout', hud: 'The themes go without a map', none: 'The map is on the phone only' };
const CAM_LINE = { both: 'The sign and the metres on both displays', cluster: 'Nothing will show on the HUD', hud: 'Nothing will show on the dials', none: 'No warning of cameras' };
const low = (w, off) => (w === 'none' ? L(off) : w === 'hud' ? 'HUD' : L(LOW[w]));
/** The map is on the HUD's glass now (or due there in a moment): the layout waits. */
function hudMap(p) {
    const h = alive(hd(p)) && !isOff(hd(p), p) ? hd(p).hud : null, m = h && h.wocHeld === true && typeof h.wocMapNow === 'function' ? h.wocMapNow() : null;
    return !!m && m.now !== 'lost';
}
const camsNow = (p) => (p.kget('camsOn') === false ? 'none' : p.kget('camsWhere') || 'both');

/* ---------------- the pictures ---------------- */
/** The names a theme's picture goes by, best first: the display's own size, then the one it was drawn for. */
function names(e, v) {
    const h = e.hud, sz = h && h.size, ds = h && h.design, other = sz && ds && (sz[0] !== ds[0] || sz[1] !== ds[1]);
    return other ? [v + '@' + sz[0] + 'x' + sz[1], v] : [v];
}
/** One theme (or layout) in the box, by the picture there is; none: its name. */
function themePic(p, cv, v, size, x, y, w, h) {
    const e = cl(p);
    if (v !== 'off' && p.isOwn(v)) { cv.fillRect(x, y, w, h, '#000000'); p.dashPage.picture(p, cv, v, size, x, y, w, h); return; }
    const o = v === 'off' ? p.offCard(e).pic : v, q = o ? p.pics[size](e.hud ? e.hud.target : 'panel', names(e, o)) : null;
    if (q) { cv.fillRect(x, y, w, h, '#000000'); fit(cv, q, x, y, w, h); return; }
    if (v === 'off') scene.dials(cv, x, y, w, h);
    else { cv.fillRect(x, y, w, h, '#000000'); p.tx(cv, themeName(p, v), x + w / 2, y + h / 2 + 8, 24, C.dim, { align: 'center', maxW: w - 16 }); }
}
function fit(cv, q, x, y, w, h) { const k = Math.min(w / q.w, h / q.h), a = q.w * k, b = q.h * k; cv.image(q.id, x + (w - a) / 2, y + (h - b) / 2, a, b); }
/** What is on the HUD's glass, over the road. */
function hudPic(p, cv, v, size, x, y, w, h) {
    scene.road(cv, x, y, w, h);
    if (v === 'map') { scene.mapGlass(cv, x + w * 0.143, y + h * 0.14, w * 0.713, h * 0.72); return; }
    const e = hd(p), q = v === 'off' ? null : p.pics[size](e.hud ? e.hud.target : 'hud', names(e, v), true);
    if (q) fit(cv, q, x + w * 0.1, y + h * 0.08, w * 0.8, h * 0.84);
    else if (v === 'off') { cv.text('98', x + w * 0.46, y + h * 0.42, h * 0.24, '#ffffff', { font: 'bold', literal: true, align: 'center' }); scene.sign(cv, x + w * 0.62, y + h * 0.335, h * 0.24, true, '100'); }
}
const thumbTheme = (p, v) => (cv, x, y, w, h) => themePic(p, cv, v, 'small', x, y, w, h);
const bigTheme = (p, v) => (cv, x, y, w, h) => scene.cluster(cv, x, y, w, h, (g, a, b, c, d) => themePic(p, g, v, 'big', a, b, c, d));

/* ---------------- the frame ---------------- */
const isSimple = (v) => !!v && !!VIEWS[v.v];
const keyOf = (v, k) => v.v + (v.set ? ':' + v.set : '') + ':' + k;
const YBof = (cv) => Math.min(566, G.pageBottom(cv) + 5);

/** The controller goes on from row k. */
function go(p, v, k) { v.f = k; v.show = true; p.ctx.focus && p.ctx.focus(keyOf(v, k)); }
/** The place the controller has: a choice of the row that is open, else the row. */
const at = (v) => (v.side ? v.side.f : v.f);
function step(p, v, k) { if (!v.side) { go(p, v, k); return; } v.side.f = k; if (p.ctx.focus) p.ctx.focus(keyOf(v, k)); }
function turnTo(p, v, d) {
    const l = v.places || [], i = l.indexOf(at(v));
    step(p, v, l[Math.max(0, Math.min(l.length - 1, i + d))]);
    p.kick();
}
/** The choices of row r take the controller, on the one that is set; back to the row. */
function openSide(p, v, r) {
    v.f = r.key;
    v.side = { key: r.key, f: 'opt:' + Math.max(0, r.side.options.findIndex((o) => o[0] === r.side.cur)) };
    step(p, v, v.side.f);
}
function closeSide(p, v) { const k = v.side ? v.side.key : v.f; v.side = null; go(p, v, k); }

function toggle(cv, x, y, on, off) {
    cv.roundRect(x, y, 84, 42, 21, on ? (off ? '#2b7fff66' : C.blue) : C.edge);
    cv.circle(on ? x + 63 : x + 21, y + 21, 16, on ? '#ffffff' : '#c9d1dc');
}
function drawRow(p, cv, r, y, w, foc, last) {
    const h = r.hh, m = y + h / 2, more = r.chev || !!r.side;
    if (foc) cv.roundRect(X0, y + 2, w, h - 5, 12, ON);
    if (!last) cv.fillRect(X0 + 12, y + h - 1, w - 24, 1, C.line);
    let x = X0 + 14, right = X0 + w - 18;
    if (r.thumb) {
        const th = h - 16, tw = Math.min(th * 8 / 3, 176), bg = foc ? ON : C.bg;
        scene.clip(cv, x, y + 7, tw, th, () => r.thumb(cv, x, y + 7, tw, th, bg));
        if (!r.two) scene.edge(cv, x, y + 7, tw, th, 7, bg);
        if (r.off) cv.fillRect(x, y + 7, tw, th, '#0b0c0ea0');
        x += tw + 20;
    } else x += 8;
    if (r.on) { S.check(cv, right - 12, m, C.blueHi); right -= 40; }
    if (more) { S.chevron(cv, right - 6, m, foc ? '#ffffff' : C.dim, 9); right -= 28; }
    if (r.sw !== undefined) { toggle(cv, right - 84, m - 21, r.sw, r.off); right -= 104; }
    const a = p.tx(cv, r.label, x, m + 10, 28, r.off ? DIM : r.on ? '#ffffff' : C.text, { font: 'bold', maxW: right - x });
    if (r.value) p.tx(cv, r.value, right, m + 9, 24, r.amber ? C.amber : r.off ? DIM : C.off, { align: 'right', maxW: right - x - a - 16 });
}
function drawLook(p, cv, q, yb) {
    const x = PX + 28, w = PW - 56, h = yb - Y0, pic = h - FOOT;
    cv.roundRect(PX, Y0, PW, h, 16, C.card); cv.strokeRoundRect(PX, Y0, PW, h, 16, 1, C.edge);
    if (!q.pic) {
        p.tx(cv, q.name, x, Y0 + 56, 34, q.tone || '#ffffff', { font: 'bold', maxW: w }); cv.fillRect(x, Y0 + 82, w, 1, C.edge);
        if (q.text) p.note(cv, x, Y0 + 126, q.text, w, { lines: 8, size: 26, color: C.text });
        (q.lines || []).forEach((l, i) => {
            const y = Y0 + 82 + i * 62, a = p.tx(cv, l[0], x, y + 40, 26, l[1] ? C.off : C.text, { maxW: w });
            if (l[1]) p.tx(cv, l[1], x + w, y + 40, 26, '#ffffff', { font: 'bold', align: 'right', maxW: w - a - 20 });
            cv.fillRect(x, y + 61, w, 1, C.line);
        });
        if (q.desc) p.tx(cv, q.desc, x, yb - 26, 22, C.dim, { maxW: w });
        return;
    }
    q.pic(cv, PX + 10, Y0 + 10, PW - 20, pic - 10);
    scene.edge(cv, PX + 10, Y0 + 10, PW - 20, pic - 10, 10, C.card);
    p.tx(cv, q.name, x, Y0 + pic + 48, 34, '#ffffff', { font: 'bold', maxW: w });
    const dot = !!q.tone && q.tone !== C.dim;
    // a reason longer than its line: over the description's place too
    const long = q.foot && cv.textWidth(q.foot, 22, { font: 'label', literal: true }) > w - 24 ? p.wrap(cv, q.foot, 22, w - 24).slice(0, 3) : null;
    if (long) { if (dot) cv.circle(x + 7, Y0 + pic + 76, 6, q.tone); long.forEach((t, i) => p.tx(cv, t, x + (dot ? 24 : 0), Y0 + pic + 84 + i * 28, 22, q.tone || C.dim, { maxW: w - 24 })); return; }
    if (q.desc) p.tx(cv, q.desc, x, Y0 + pic + 86, 24, C.off, { maxW: w });
    if (q.foot) {
        if (dot) cv.circle(x + 7, Y0 + pic + 126, 6, q.tone);
        p.tx(cv, q.foot, x + (dot ? 24 : 0), Y0 + pic + 134, 24, q.tone || C.dim, { maxW: w - 24 });
    }
}
/** The choices of a row in the same card, a picture over them when there is one. */
function drawSide(p, cv, v, r, yb) {
    const q = r.side, h = yb - Y0, n = q.options.length, open = !!v.side, x = PX + 12, w = PW - 24;
    const i = open ? Number(v.side.f.slice(4)) : Math.max(0, q.options.findIndex((o) => o[0] === q.cur)), pic = q.pic ? q.pic(q.options[i][0]) : null, rh = pic ? 58 : Math.min(66, (h - 90) / n);
    let y = Y0 + 78;
    cv.roundRect(PX, Y0, PW, h, 16, C.card); cv.strokeRoundRect(PX, Y0, PW, h, 16, 1, C.edge);
    if (pic) {
        const ph = h - 32 - rh * n;
        pic(cv, PX + 10, Y0 + 10, PW - 20, ph); scene.edge(cv, PX + 10, Y0 + 10, PW - 20, ph, 10, C.card);
        y = Y0 + 22 + ph;
    } else { p.tx(cv, q.title, PX + 28, Y0 + 50, 28, '#ffffff', { font: 'bold', maxW: PW - 56 }); cv.fillRect(PX + 28, Y0 + 72, PW - 56, 1, C.edge); }
    q.options.forEach((o, j) => {
        const yy = y + j * rh, m = yy + rh / 2, on = o[0] === q.cur, k = 'opt:' + j;
        if (j < n - 1) cv.fillRect(x + 16, yy + rh - 1, w - 32, 1, C.line);
        p.tx(cv, o[1], x + 24, m + 9, 26, on ? '#ffffff' : C.text, { font: on ? 'bold' : 'label', maxW: w - 100 });
        if (on) S.check(cv, x + w - 36, m, C.blueHi); else if (o[2]) S.chevron(cv, x + w - 32, m, C.dim, 9);
        const run = () => { v.side = null; go(p, v, r.key); if (!on) q.set(o[0]); p.kick(); };
        if (open) cv.target(x + 3, yy + 3, w - 6, rh - 7, run, keyOf(v, k), 10); else v.hits.push({ x, y: yy, w, h: rh, run });
    });
    if (!pic && y + rh * n < yb - 60) p.tx(cv, open ? L('Push left: back to the list') : L('Press the row on the left, then choose here'), PX + 28, yb - 26, 22, C.dim, { maxW: PW - 56 });
}
/** A view of rows from y0 down, its line over them (top: { key: a place of its own or null, draw, look }) and the card on the right. */
function drawList(p, cv, v, rows, y0, top) {
    rows.forEach((r) => { if (r.head) r.h = 36; });
    const yb = YBof(cv), room = yb - y0, fixed = rows.reduce((a, r) => a + (r.h || 0), 0), real = rows.filter((r) => !r.head), heads = (rows.length - real.length) * 36;
    const fitH = (room - heads) / real.length, rh = Math.min(92, fitH >= 52 ? fitH : room / 7), k = fixed && !heads ? Math.min(1, room / fixed) : 1;
    let all = 0;
    rows.forEach((r) => { r.y = all; r.hh = r.head ? 36 : r.h ? r.h * k : rh; all += r.hh; });
    const bar = all > room + 1, w = LW - (bar ? 20 : 0), max = Math.max(0, all - room);
    const keys = (top.key ? [top.key] : []).concat(real.map((r) => r.key));
    // the row he came from is gone (a setting put back as it was): the one in its place
    if (keys.indexOf(v.f) < 0) { v.side = null; go(p, v, (real.find((r) => r.on) || real[Math.max(0, Math.min(real.length - 1, v.n || 0))]).key); }
    const i = rows.findIndex((r) => r.key === v.f), chosen = rows[i];
    if (v.side && !(chosen && chosen.side && v.side.key === v.f && Number(v.side.f.slice(4)) < chosen.side.options.length)) v.side = null;
    v.n = real.indexOf(chosen);
    v.places = v.side ? chosen.side.options.map((o, j) => 'opt:' + j) : keys;
    focusOf(p, v);
    // the row and its neighbours in sight, only when the controller (or a press) went there: a finger's own scroll stays
    if (v.show && i >= 0) { const a = rows[Math.max(0, i - 1)], b = rows[Math.min(rows.length - 1, i + 1)]; if (v.y > a.y) v.y = a.y; if (b.y + b.hh > v.y + room) v.y = b.y + b.hh - room; }
    if (v.show && i < 0) v.y = 0;
    v.show = false;
    v.y = Math.max(0, Math.min(max, v.y || 0)); v.max = max;
    const top0 = max ? Math.min(max, heads ? v.y : Math.round(v.y / rh) * rh) : 0;        // whole rows
    v.right = {}; v.hits = [];
    // while the choices have the controller, the left half is for a finger alone
    const target = cv.target;
    if (v.side) cv.target = function (x, y, tw, th, run) { if (th) v.hits.push({ x, y, w: tw, h: th, run: () => { v.side = null; run(); } }); return this; };
    try {
        top.draw();
        rows.forEach((r, j) => {
            const y = y0 + r.y - top0, seen = y >= y0 - 1 && y + r.hh <= yb + 1;
            if (r.head) { if (seen) p.tx(cv, r.head, X0 + 22, y + 27, 22, C.blueHi, { font: 'bold', maxW: w - 40 }); return; }
            const key = keyOf(v, r.key), act = r.side ? () => openSide(p, v, r) : r.run;
            const run = () => { v.f = r.key; if (!seen) v.show = true; else if (act) act(); p.kick(); };
            if (!seen) { cv.target(X0, y + r.hh / 2, w, 0, run, key, 12); return; }
            if ((r.chev || r.side) && act) v.right[r.key] = act;
            drawRow(p, cv, r, y, w, r.key === v.f && (!!v.side || lit(p, key)), j === rows.length - 1 || !!rows[j + 1].head || y + r.hh > yb - 2);
            cv.target(X0 + 4, y + 2, w - 8, r.hh - 5, run, key, 9);
        });
    } finally { cv.target = target; }
    if (bar) {
        const t = room * room / all, bx = X0 + LW - 9;
        cv.roundRect(bx, y0, 8, room, 4, C.field); cv.roundRect(bx, y0 + (room - t) * top0 / max, 8, t, 4, DIM);
        cv.scroll = { touch: true };
    }
    const r = chosen || real.find((q) => q.on) || real[0];
    if (r.side && (i >= 0 || !top.look)) drawSide(p, cv, v, r, yb);
    else drawLook(p, cv, i < 0 && top.look ? top.look() : r.look(), yb);
}
/** The ground under the row the controller is on, only while the controller is in use (a finger has no place). */
const lit = (p, key) => { const d = p.ctx.display; return !!d && d.focusKey === 'tgt:' + key; };
/** A question over the view: the controller on its first button, afterwards back on the row. */
function focusOf(p, v) {
    const q = p.confirm;
    if (q === (v.q || null)) return;
    v.q = q;
    if (!p.ctx.focus) return;
    p.ctx.focus(q ? 'confirm:yes' : keyOf(v, at(v)));
}
function head(p, cv, v, title, note) {
    return { key: 'back', draw() {
        cv.roundRect(X0, Y0, 176, 52, 18, '#ffffff17'); cv.strokeRoundRect(X0, Y0, 176, 52, 18, 1, '#ffffff26');
        S.chevron(cv, X0 + 30, Y0 + 26, '#ffffff', 9, true);
        p.tx(cv, L('Back'), X0 + 50, Y0 + 35, 24, '#ffffff', { font: 'bold', maxW: 120 });
        cv.target(X0 + 4, Y0, 168, 52, () => p.back(), keyOf(v, 'back'), 14);
        const w = p.tx(cv, title, X0 + 200, Y0 + 36, 28, '#ffffff', { font: 'bold', maxW: LW - 200 });
        if (note) p.tx(cv, note, X0 + 200 + w + 20, Y0 + 36, 22, C.dim, { maxW: LW - 220 - w });
    } };
}

/* ---------------- the line of state ---------------- */
const SHORT = { fault: 'Something is wrong', task: 'A question for you', news: 'The app was updated', demo: 'A demo is running', wait: 'One moment', map: 'All but the map works', off: 'One moment' };
const TONE = { fault: C.amber, news: C.blueHi, task: C.amber, demo: C.blueHi, wait: C.blueHi, map: C.amber, ok: C.green, off: C.dim };
/** One line of page_status.js in the place there is: a quiet one, or a button. Too long for it: short words, the whole text in the card. */
function stateLine(p, cv, v) {
    const ph = p.status.phrase({ tasks: true }), m = mapNow(p), quiet = ph.tone === 'ok' || ph.tone === 'off', b = { font: 'bold', literal: true };
    if (ph.task === 'news' && p.seen) p._news('seen');
    const tone = ph.red ? C.red : TONE[ph.tone] || C.dim, y = SY + 26;
    if (quiet) {
        return { key: null, draw() {
            cv.circle(X0 + 10, y, 7, tone);
            const a = p.tx(cv, ph.text, X0 + 30, y + 9, 26, C.text, { font: 'bold', maxW: LW - 40 });
            const t = ph.tone === 'ok' && typeof p.linkLine === 'function' ? p.linkLine() : '';      // what Cat Link does, once it is there
            if (t) p.tx(cv, t, X0 + 50 + a, y + 9, 22, C.dim, { maxW: LW - 60 - a });
        } };
    }
    const lost = ph.tone === 'map' && m.lost, act = lost ? L('Bring it back') : '', full = lost ? L('The phone\'s map is gone') : ph.text;
    const room = LW - 46 - 44 - (act ? cv.textWidth(act, 24, b) + 24 : 0);
    const fits = cv.textWidth(full, 22, b) <= room, text = fits ? full : ph.red ? L('BMW\'s warnings are off') : L(SHORT[ph.tone] || SHORT.wait);
    const run = lost ? () => p.open({ v: 'map' }) : ph.run || (ph.tone === 'fault' && p.aboutPage ? () => p.open({ v: 'about' }) : null);
    return { key: 'state', draw() {
        cv.roundRect(X0, SY, LW, 52, 14, S.alpha(tone, 0.12)); cv.strokeRoundRect(X0, SY, LW, 52, 14, 2, S.alpha(tone, 0.85));
        cv.circle(X0 + 26, y, 7, tone);
        p.tx(cv, text, X0 + 46, y + 9, 26, tone, { font: 'bold', maxW: room, min: 22 });
        if (run) S.chevron(cv, X0 + LW - 24, y, tone, 9);
        if (act) p.tx(cv, act, X0 + LW - 44, y + 9, 24, tone, { align: 'right', font: 'bold' });
        cv.target(X0 + 4, SY, LW - 8, 52, () => { v.f = 'state'; if (run) run(); p.kick(); }, keyOf(v, 'state'), 10);
    }, look: lost ? () => mapLook(p, m) : () => ({ name: L(ph.red ? 'BMW\'s warnings are off' : SHORT[ph.tone] || SHORT.wait), tone, text: ph.text, desc: run ? L('Press to open') : '' }) };
}

/* ---------------- «Главная» ---------------- */
/** The driver's place with the map (or a camera) where a = { cluster, hud, kind, metres } has it; without it the theme itself, unless its picture has a map in it. */
function placePic(p, a) {
    const t = alive(cl(p)) ? themeNow(p) : 'off', none = a.cluster || a.plain || ['off', 'bigmap', 'stockmap'].indexOf(t) >= 0 || p.isOwn(t);
    const o = Object.assign({ kind: 'map' }, a, none ? null : { draw: (cv, x, y, w, h) => themePic(p, cv, t, 'big', x, y, w, h) });
    return (cv, x, y, w, h) => scene.place(cv, x, y, w, h, o);
}
function mapLook(p, m) {
    const w = where(m);
    if (m.lost) return { pic: placePic(p, {}), name: L('No map from the phone'), desc: L('The dials and the HUD work without it'), foot: L('Not back by itself? Connect the phone again'), tone: C.amber };
    const ln = p.mapPage ? p.mapPage.cardLine(p) : null, bad = !m.known || (ln && ln.tone === 'amber');
    return { pic: placePic(p, { cluster: m.cluster, hud: m.hud, plain: !m.known }), name: m.known ? L(WHERE[w]) : L('No map from the phone'), desc: m.known ? (m.bmw ? L('With BMW\'s own dials only, not in the themes') : L(MAP_LINE[w])) : L('The dials and the HUD work without it'), foot: bad && ln ? cap(ln.text) : L('So it is now'), tone: bad ? C.amber : C.live };
}
function guardFoot(p, e) { let g = null; try { g = p.guard && p.guardPage ? p.guardPage.card(p, e) : null; } catch (err) { g = null; } return g ? { foot: cap(g.text), tone: g.color } : null; }
/** The cameras' own line while they are chosen and not at work (yet), else null: { text, color }. */
function camsWhy(p) {
    const ln = p.camsPage && camsNow(p) !== 'none' ? p.camsPage.cardLine(p) : null;
    return ln && ln.tone !== 'green' ? { text: cap(ln.text), color: ln.tone === 'amber' ? C.amber : C.dim } : null;
}
const hudName = (p, v) => (v === 'off' ? L('As from the factory') : p.themeName(hd(p), v));
const hudLine = (p, v) => { const t = T.HUDS.find((x) => x[0] === v); return v === 'off' ? L('BMW\'s own HUD, nothing changed') : t ? L(t[1]) : cap(PT.themeTag('hud', v)); };
function mainRows(p) {
    const c = cl(p), h = hd(p), m = mapNow(p), cam = camsNow(p), metres = L('{0} m', 350), t = alive(c) ? themeNow(p) : null, s = t ? scope(p) : null;
    const hv = !alive(h) ? null : hudMap(p) ? 'map' : isOff(h, p) ? 'off' : p.chosen(h), hName = (v) => hudName(p, v);
    const dead = (name, value) => ({ off: true, value: L(value), look: () => ({ name: L(name), tone: C.amber, text: cap(L(value)) + '. ' + L('Details: As before, More, About') }) });
    return [
        Object.assign({ key: 'cluster', h: 90, label: L('Dials') }, !t ? dead('Dials', 'the dials did not start') : {
            value: themeName(p, t), chev: true, thumb: thumbTheme(p, t), run: () => p.open({ v: 'simpleThemes' }),
            look: () => Object.assign({ pic: bigTheme(p, t), name: themeName(p, t), desc: themeLine(p, t), foot: s.mode ? L('Now, in {0}', s.mode) : L('On the dials now'), tone: C.live }, guardFoot(p, c)),
        }),
        Object.assign({ key: 'hud', h: 90, label: 'HUD' }, !hv ? dead('HUD', 'the HUD did not start') : {
            value: hv === 'map' ? L('the phone\'s map') : hName(hv), chev: true, thumb: (cv, x, y, w, k) => hudPic(p, cv, hv, 'small', x, y, w, k), run: () => p.open({ v: 'simpleHud' }),
            look: () => Object.assign({ pic: (cv, x, y, w, k) => hudPic(p, cv, hv, 'big', x, y, w, k), name: hv === 'map' ? L('The phone\'s map') : hName(hv),
                desc: hv === 'map' ? L('Without the map the HUD shows {0}', hName(p.chosen(h))) : hudLine(p, hv), foot: L('On the HUD now'), tone: C.live }, guardFoot(p, h)),
        }),
        { key: 'map', h: 90, label: L('Phone map'), value: m.lost || !m.known ? L('no link') : low(where(m), 'is off'), amber: m.lost || !m.known, chev: true, run: () => p.open({ v: 'simpleMap' }),
            thumb: (cv, x, y, w, k) => scene.mark(cv, 'map', m.lost || !m.known ? 'bad' : where(m) === 'none' ? 'none' : false, x, y, w, k), look: () => mapLook(p, m) },
        { key: 'cams', h: 90, label: L('Speed cameras ahead'), value: low(cam, 'are off'), chev: true, run: () => p.open({ v: 'simpleCams' }), thumb: (cv, x, y, w, k) => scene.mark(cv, 'cam', cam === 'none' ? 'none' : false, x, y, w, k, metres),
            look: () => {
                const not = camsWhy(p);
                return { pic: (cv, x, y, w, k) => scene.place(cv, x, y, w, k, { kind: 'cam', cluster: cam === 'both' || cam === 'cluster', hud: cam === 'both' || cam === 'hud', metres }), name: L(WHERE[cam] || WHERE.both), desc: L(CAM_LINE[cam] || CAM_LINE.both), foot: not ? not.text : L('So it is now'), tone: not ? not.color : C.live };
            } },
        Object.assign({ key: 'more', h: 58, label: L('Fine tuning'), chev: true, run: () => p.open({ v: 'simpleMore' }) }, V.moreRow(p)),
        { key: 'old', h: 58, label: L('As before'), value: L('the former page'), chev: true, run: () => p.open({ v: 'main' }), look: () => ({ name: L('The former page'), desc: L('Back here: push left'),
            lines: ['Nothing was taken away', 'Every setting is in its place', 'The recorder and the server are there', 'The HUD\'s position is there too'].map((x) => [L(x), '']) }) },
    ];
}

/* ---------------- «Приборы» ---------------- */
/** The themes as the list has them: the order of simple_text.js, any other after, his own dashboard first while it is the chosen one. */
function themes(p, cur) {
    const have = p.looks(cl(p)), known = T.THEMES.map((x) => x[0]);
    const list = known.filter((v) => have.indexOf(v) >= 0 || v === 'stockmap').concat(have.filter((v) => known.indexOf(v) < 0));
    return p.isOwn(cur) ? [cur].concat(list) : list;
}
function themeRow(p, v, name, cur) {
    const e = cl(p), on = name === cur, no = name === 'stockmap' && !on && p.stockMap(e) !== true, b = !on && !no && p.guard && p.guardPage ? p.guard.need(e.hud.target === 'hud' ? 'hud' : 'panel', name) : null;
    const foot = no ? [p.stockMap(e) === false ? L('This version of Cluster renderer can\'t show it') : L('Cluster renderer has not answered yet'), C.amber]
        : on ? [v.set ? L('Set for {0}', p.modeName(v.set)) : L('On the dials now'), C.live] : name !== 'off' && b === 'refused' ? [L('Taken off after a failure'), C.amber] : [name !== 'off' && b === 'new' ? L('Press: its trial comes first') : L('Press to set it'), C.dim];
    return { key: name, label: themeName(p, name), on, off: no, thumb: thumbTheme(p, name), run: no ? null : () => { if (!on || (!v.set && guardFoot(p, e))) pick(p, name, v.set); },
        look: () => Object.assign({ pic: bigTheme(p, name), name: themeName(p, name), desc: themeLine(p, name), foot: foot[0], tone: foot[1] }, on && !v.set ? guardFoot(p, e) : null) };
}
const curOf = (p, v) => (v.set ? p.get(cl(p), v.set) : themeNow(p));
function themeRows(p, v) {
    const e = cl(p), cur = curOf(p, v), rows = themes(p, cur).map((n) => themeRow(p, v, n, cur));
    if (v.set) return rows;
    const by = p.get(e, 'byMode') === true, sp = p.get(e, by ? 'inSport' : 'hudLayout');
    return [{ key: 'modes', label: L('By drive mode'), value: !by ? L('one theme for all') : alike(p) ? L('{0} everywhere', themeName(p, p.get(e, 'inComfort'))) : L('different ones'), chev: true, run: () => p.open({ v: 'simpleModes' }),
        look: () => ({ pic: bigTheme(p, sp), name: L('By drive mode'), desc: L('Its own theme for COMFORT, SPORT and ECO PRO'), foot: L('Press to open') }) }].concat(rows);
}

/* ---------------- «По режимам езды» ---------------- */
function modeRows(p) {
    const e = cl(p), by = p.get(e, 'byMode') === true, tint = p.get(e, 'modeLook') === true, now = themeNow(p), one = p.get(e, 'hudLayout');
    const state = (on) => ({ foot: on ? L('On now') : L('Off now'), tone: on ? C.live : C.dim });
    return [
        { key: 'byMode', label: L('A theme for each mode'), sw: by, run: () => p.setByMode(e, !by), look: () => Object.assign({ pic: bigTheme(p, now), name: L('A theme for each mode'), desc: by ? L('It changes by itself with the mode') : L('One for all now: {0}', themeName(p, one)) }, state(by)) },
    ].concat(MODES.map((k) => {
        const v = by ? p.get(e, k) : one, name = p.modeName(k);
        return { key: k, label: name, value: themeName(p, v), chev: true, off: !by, thumb: thumbTheme(p, v), run: by ? () => p.open({ v: 'simpleThemes', set: k }) : null,
            look: () => ({ pic: bigTheme(p, v), name: themeName(p, v), desc: L('The theme for {0}', name), foot: by ? L('Press to change it') : L('Switch the top row on first') }) };
    }), [
        { key: 'modeLook', label: L('Theme colour by mode'), sw: tint, run: () => p.set(e, 'modeLook', !tint), look: () => Object.assign({ pic: bigTheme(p, by ? p.get(e, 'inSport') : one), name: L('Theme colour by mode'), desc: L('SPORT is red, ECO PRO light blue') }, state(tint)) },
    ]);
}

/* ---------------- the views ---------------- */
const V = require('./simple_views')({ cl, hd, isOff, alive, cap, mapNow, where, camsNow, camsWhy, hudMap, hudPic, hudName, hudLine, guardFoot, bigTheme, placePic, WHERE, MAP_LINE, CAM_LINE, DIM: C.dim });
/** The pictures go once neither this page nor its question is on the screen. */
function letGo(p) { setImmediate(() => { if (p.pics && !(p.seen && isSimple(p.top()))) p.pics.drop(); }); }
const common = {
    whole: true, title: () => '',
    resume(p, v) { go(p, v, v.f); if (p.seen) p._mapPeek(); },
    // a view holds its own pictures alone: the next one reads what it shows (at most a few rows and one large)
    leave(p, v) { v.side = null; if (p.pics) p.pics.drop(); },
    shown(p, v, on) { if (on) p._mapPeek(); else letGo(p); },
};
const VIEWS = {
    simple: Object.assign({}, common, { draw(p, cv, v) { const l = stateLine(p, cv, v); drawList(p, cv, v, mainRows(p), MY, l); } }),
    simpleThemes: Object.assign({}, common, {
        open(p, v) { v.y = 0; go(p, v, curOf(p, v)); },
        draw(p, cv, v) {
            const rows = themeRows(p, v), s = v.set ? null : scope(p);
            drawList(p, cv, v, rows, LY, head(p, cv, v, v.set ? L('Theme for {0}', p.modeName(v.set)) : L('Dials'), v.set ? '' : s.all ? L('{0} in all', rows.length - 1) : s.mode ? L('changes it for {0}', s.mode) : L('the drive mode is not known yet')));
        },
    }),
    simpleModes: Object.assign({}, common, { open(p, v) { go(p, v, 'byMode'); }, draw(p, cv, v) { drawList(p, cv, v, modeRows(p), LY, head(p, cv, v, L('By drive mode'))); } }),
};
// a view of simple_views.js: { title(p), note(p, v), rows(p, v), hook(p, v) } hook: also when it is opened, left, shown, hidden
Object.keys(V.VIEWS).forEach((k) => {
    const d = V.VIEWS[k], hook = (fn) => function (p, v, on) { if (fn) fn(p, v, on); if (d.hook) d.hook(p, v); };
    VIEWS[k] = Object.assign({}, common, {
        open: hook((p, v) => { v.y = 0; const l = d.rows(p, v); go(p, v, (l.find((r) => r.on) || l[0]).key); }), leave: hook(common.leave), resume: hook(common.resume), shown: hook(common.shown),
        draw(p, cv, v) { drawList(p, cv, v, d.rows(p, v), LY, head(p, cv, v, d.title(p), d.note ? d.note(p, v) : '')); },
    });
});

/* ---------------- the controller, a finger ---------------- */
function start(p) {
    const ctx = p.ctx, mine = () => { const v = p.top(); return !p.confirm && !p.picker && isSimple(v) ? v : null; };
    p.pics = new Pics(() => p.kick());
    p.stack = [{ v: 'simple', f: 'cluster', y: 0 }];
    if (ctx.focus) ctx.focus(keyOf(p.stack[0], 'cluster'));
    if (ctx.onFocus) ctx.onFocus((key) => {
        const v = mine(), k = v && key ? (v.places || []).find((x) => keyOf(v, x) === key) : null;
        if (k && v.side) v.side.f = k; else if (k) { v.f = k; v.show = true; }
        p.kick();
    });
    // a push left that closed something: the controller goes on from the row it came from
    if (ctx.onBack) ctx.onBack(() => { const done = p.back(), v = done ? mine() : null; if (v) { v.q = null; go(p, v, v.f); } return done; });
    // up and down as the knob goes; right opens what opens; left closes the view, on the first one the kit has it (the app closes)
    if (ctx.onPush) ctx.onPush((dir, key) => {
        const v = mine();
        if (!v) return false;
        if (dir === 'W' && v.side) { closeSide(p, v); p.kick(); return true; }
        if (dir === 'W') { if (v.v === 'simple') return false; p.back(); return true; }
        if (!key || !(v.places || []).some((x) => keyOf(v, x) === key)) return false;
        if (dir === 'N' || dir === 'S') { turnTo(p, v, dir === 'S' ? 1 : -1); return true; }
        if (!v.side && v.right[v.f]) { v.right[v.f](); p.kick(); }
        return true;
    });
    if (ctx.onTap) ctx.onTap((x, y) => { const v = mine(), t = v && (v.hits || []).find((q) => x >= q.x && x < q.x + q.w && y >= q.y && y < q.y + q.h); if (t) { t.run(); p.kick(); } });
    if (ctx.onScroll) ctx.onScroll((dy) => { const v = mine(); if (!v || !v.max) return false; const y = Math.max(0, Math.min(v.max, v.y + dy)), moved = y !== v.y; v.y = y; if (moved) p.kick(); return moved; });
}

module.exports = { VIEWS, start, scope, alike, pick, mapNow };
