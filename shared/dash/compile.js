'use strict';
/**
 * A dashboard's document -> the engine's layout (docs/DASH_FORMAT.md, "The compiler"): compile(doc, { plan }) ->
 * { layout, theme, notes, grounds }, for a document check() passes. The layout is one the built-in themes could have (shared/layouts.js), but
 * its colours come with it: layout.theme is the colour table itself (theme, the same object), not the name of one in
 * hud_themes.js. Same document, same bytes on any machine: no clock, no chance, no files.
 *
 *   1  black over the cluster down to y 660, with the map's window in it; the strip under it, BMW's gear window left open
 *   2  list order -> depth: a widget goes one step over whatever earlier one it overlaps (text over text: the same step)
 *   3  connections 0..2 for the dashboard, 8 layers each; 3 for the warning's plate
 *   4  a face and a size -> a baked sheet; a colour -> a named one (night dims by names); a source -> its token; a condition -> "showWhen"
 *   5  the warning's plate, last and over everything, whatever the document says: no key of a file reaches it but its place
 *
 * A widget of an element is called "e_<id>", ours are "sys_...": no id of a file can take the name of a part of the engine.
 * notes: [{ code, element, text }], what is softer than asked (check() gives them on as warnings). grounds: the ids of the elements under which
 * a rim darkens the map.
 * opts.plan: the engine's planBudget as (widgets, packWaste) -> { counts, waste }, instead of cost.js's own, which gives the same.
 *
 * Plain ES2017 (the car's Node 8).
 */
const { BY_ID, UNIT_LETTERS, IS_BY_ID } = require('./sources');
const F = require('./faces');
const E = require('./elements');
const P = require('./place');
const R = require('./rim');
const C = require('./cost');

const ALERT = { x: 610, y: 496, w: 700, h: 160 };
const BIG_MAP = 1100;           // a map window wider than this lies over BMW's own dials
const AMBER = [255, 176, 0, 255];
const GROUNDS = 6;              // the rim's dark grounds at most (hud.js RIM_SHADES)
const NAV = [200, 76];          // the turn's picture (hud_nav.js)
// what the night leaves of the whites (hud.js NIGHT_DIM; over a bright map more: hud_themes.js bigmap) and of a warm colour at least (WARM_DIM)
const NIGHT = 0.6, NIGHT_MAP = 0.86, NIGHT_WARM = 0.75;
const TOKEN = /\{([a-zA-Z]+)(\.unit)?\}/g;

const hex = (c) => {
    const n = parseInt(c.slice(1, 7), 16);
    return [n >> 16 & 255, n >> 8 & 255, n & 255, c.length === 9 ? parseInt(c.slice(7), 16) : 255];
};
const BLACK = [0, 0, 0];
/** hud.js headDim: how far the night dims a colour read against `ink`, k or as much more as keeps 4.6:1. */
function readable(c, ink, k) {
    const lum = (q, m) => [0.2126, 0.7152, 0.0722].reduce((sum, w, i) => {
        const v = q[i] * m / 255;
        return sum + w * (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
    }, 0);
    let m = k;
    while (m < 1 && (lum(c, m) + 0.05) / (lum(ink, 1) + 0.05) < 4.6) m = Math.min(1, m + 0.01);
    return m;
}
/** An element's setting, or what stands when it is left out. */
const val = (e, k) => (e[k] === undefined ? E.ELEMENTS[e.type].keys[k].def : e[k]);
/** The conditions an element shows under: its group's and its own. */
function whens(doc, e) {
    const g = e.group === undefined ? null : (doc.groups || []).find((x) => x.id === e.group);
    return ((g && g.when) || []).concat(e.when || []);
}
/** One condition as the engine's "showWhen". */
function condition(c) {
    if (c.mode) return (c.not ? '!' : '') + 'mode:' + c.mode.slice().sort().join(',');
    return c.not ? IS_BY_ID[c.is].not : IS_BY_ID[c.is].when;
}

/**
 * A text's template taken apart: the engine's text, the letters its font needs, how it looks at its widest, whether any length can come;
 * sources: the values in it, moves: the part of the widest text from its first value to its last one (what is sent anew while driving).
 */
function template(text) {
    const need = Object.create(null), add = (s) => { for (const ch of s) need[ch] = true; }, sources = [];
    let open = false, from = -1, to = 0;
    let out = '', wide = '', at = 0;
    const lit = (s) => { add(s); out += s; wide += s; };
    text.replace(TOKEN, (m, id, unit, i) => {
        lit(text.slice(at, i));
        at = i + m.length;
        const s = BY_ID[id];
        if (unit) { add(UNIT_LETTERS[s.unitText] || s.unitText); out += s.unitText; wide += s.unitWide; return ''; }
        add(s.letters); out += '{{' + s.token + '}}';
        if (from < 0) from = wide.length;
        if (s.wide === null) open = true; else wide += s.wide;
        to = wide.length; sources.push(id);
        return '';
    });
    lit(text.slice(at));
    return { text: out, letters: Object.keys(need).sort().join(''), wide, open, sources, moves: from < 0 ? '' : wide.slice(from, to) };
}

/** A plate's corners as they are drawn: no rounder than half its shorter side. */
const radiusOf = (e) => Math.min(val(e, 'radius'), Math.floor(Math.min(e.w, e.h) / 2));
/** Where a text's letters stand when it is at its widest: { x, y, w, h }, its font and whether it fits its box. */
function inkOf(e) {
    const t = template(e.text), f = F.pick(e.font.face, e.font.px, t.letters), align = val(e, 'align');
    const w = F.measure(f, t.wide, val(e, 'spacing')), h = F.cell(f);
    const box = { x: e.x, y: e.y + (h < e.h ? Math.round((e.h - h) / 2) : 0), w: e.w, h: Math.min(h, e.h) };
    const x = align === 'right' ? e.x + e.w - w : align === 'center' ? e.x + Math.round((e.w - w) / 2) : e.x;
    return { t, f, box, ink: { x, y: box.y, w, h }, fits: w <= e.w, tall: h > e.h };
}

/** How bright the night leaves the whites of a dashboard: with a rim, or a map over BMW's own dials, brighter. */
const nightOf = (doc) => (doc.elements.some((e) => e.type === 'rim' || (e.type === 'map' && E.SHAPE_BY_ID[e.shape].w > BIG_MAP)) ? NIGHT_MAP : NIGHT);

/** The palette and the fixed colours as the engine's theme; name(colour) makes any colour of the file a named one; rgba(colour) is what it is by
 *  day, night(colour) what is left of it after sunset. */
function colours(doc) {
    const pal = Object.create(null), T = {
        name: doc.id, glow: 0, stripe: false,
        bg: [0, 0, 0, 255], panel: [0, 0, 0, 255], well: [0, 0, 0, 255], ink: [12, 12, 14, 255], hot: hex(E.HOT),
        // the warning's plate has its own two, so no palette can make it unreadable
        plate: [244, 247, 252, 255], plate2: [176, 184, 196, 255],
        bar: { low: [57, 222, 72], mid: [255, 196, 0], high: [255, 42, 42], midAt: 'shift' }, rev: { from: [57, 222, 72], to: [57, 222, 72] },
    };
    Object.keys(E.PALETTE).forEach((k) => { pal[k] = T[k] = hex(doc.palette[k] || E.PALETTE[k].def); });
    pal.hot = T.hot;
    T.arc = T.accent; T.head = T.accent; T.faint = T.dim;
    const name = (c) => {
        if (c.charAt(0) === '@') return c.slice(1);
        const v = hex(c), k = 'c_' + v.map((n) => (n < 16 ? '0' : '') + n.toString(16)).join('');
        T[k] = v;
        return k;
    };
    const rgba = (c) => (c.charAt(0) === '@' ? pal[c.slice(1)] : hex(c)), dim = nightOf(doc);
    // as hud.js dimTheme, which goes by the names: the greys and the accent go down, a strong colour stays, so white on blue is lost by night;
    // the accent and "dim" only as far as they stay readable (hud.js headDim)
    const night = (c) => {
        const v = rgba(c), grey = Math.max(v[0], v[1], v[2]) - Math.min(v[0], v[1], v[2]) < 40;
        const k = c === '@warm' ? Math.max(dim, NIGHT_WARM) : c === '@accent' ? readable(v, T.ink, dim) : c === '@dim' && grey ? readable(v, BLACK, dim) : grey ? dim : 1;
        return v.map((n, i) => (i < 3 ? Math.round(n * k) : n));
    };
    return { theme: T, name, rgba, night };
}

function compile(doc, opts) {
    const plan = (opts && opts.plan) || C.plan;
    const { theme, name } = colours(doc), out = [], notes = [];
    const note = (code, element, text) => notes.push({ code, element, text });
    const rim = doc.elements.find((e) => e.type === 'rim'), map = doc.elements.find((e) => e.type === 'map');
    let strict = false;

    /* the field and what a rim brings with it */
    const bg = { id: 'sys_bg', type: 'fill', x: 0, y: 0, w: P.SIZE[0], h: P.FIELD_H, color: 'bg' };
    out.push(bg);
    if (rim) {
        const G = R.FRAME;
        delete bg.color;
        Object.assign(bg, {
            type: 'rim', line: G.line, zero: G.zero, top: G.top, glow: G.glow, digit: G.digit,
            speed: R.SPEEDS[val(rim, 'speed')], rpmMax: val(rim, 'rpm'), rpmSteps: [10, 10, 0],
            gauges: val(rim, 'gauges') ? G.gauges : [-1000, -999, 44, 0],       // none: a stretch of the line that is not there
            lineColor: name(val(rim, 'color')), glowColor: name(val(rim, 'glow')), melt: G.melt,
        });
        if (val(rim, 'map')) { Object.assign(bg, { hole: G.hole, holeWhen: 'mapUp', holeInset: 0, holePart: G.part }); strict = true; }
        const num = (id, texts, right, toggle) => R.numbers(texts, right).forEach((q, i) => out.push(Object.assign({ id: 'sys_' + id + i, type: 'text', x: q.x, y: q.y, w: q.w, h: q.h,
            text: q.text, font: G.font, color: name(val(rim, 'numbers')), align: 'center' }, toggle ? { toggle } : null)));
        num('km', bg.speed.metric.marks.map(String), false, '!units=us');
        num('mi', bg.speed.us.marks.map(String), false, 'units=us');
        num('rpm', Array.from({ length: bg.rpmMax / 1000 + 1 }, (x, i) => String(i)), true);
    } else if (map) {
        const S = E.SHAPE_BY_ID[map.shape];
        Object.assign(bg, { hole: [map.x, map.y, S.w, S.h], holeWhen: 'mapUp', holeInset: 0, holeRadius: val(map, 'radius'), holePart: S.part });
        strict = S.w > BIG_MAP;
    }

    /* the elements */
    const bare = [];
    doc.elements.forEach((e) => {
        if (e.type === 'map' || e.type === 'rim') return;
        const w = { id: 'e_' + e.id, type: '', x: e.x, y: e.y, w: e.w, h: e.h }, cond = whens(doc, e).map(condition);
        const col = (k) => name(val(e, k));
        if (cond.length) w.showWhen = cond.length === 1 ? cond[0] : cond;
        if (e.type === 'text') {
            const k = inkOf(e);
            if (k.f.grow > F.SOFT) note('soft', e.id, 'Буквы увеличены в ' + k.f.grow.toFixed(1).replace('.', ',') + ' раза и станут мягкими: возьмите размер ' + Math.floor(k.f.size * F.SOFT) + ' или меньше.');
            Object.assign(w, k.box, { type: 'text', text: k.t.text, font: k.f.font, color: col('color'), align: val(e, 'align') });
            if (val(e, 'spacing')) w.spacing = e.spacing;
            if (val(e, 'fit') === 'ellipsis') w.ellipsis = true;
            if (val(e, 'shift') === 'red') w.hotWhen = 'now';
            if (rim) bare.push({ e, w, k });
        } else if (e.type === 'bar') {
            const s = BY_ID[e.src], q = s.scale || 1, z = val(e, 'zones'), cs = [col('color')].concat(z.map((x) => name(x.color)));
            const at = (i) => (z[i] ? (z[i].from - e.min) / (e.max - e.min) : 1);
            Object.assign(w, { type: 'meter', signal: s.signal, min: e.min * q, max: e.max * q, segments: val(e, 'segments'), gap: val(e, 'gap'),
                colors: [cs[0], cs[1] || cs[0], cs[2] || cs[1] || cs[0]], at: [at(0), at(1)], trackColor: col('track') });
            if (val(e, 'dir') === 'up') w.vertical = true;
            if (val(e, 'peak')) w.peak = e.peak;
        } else if (e.type === 'arc') {
            const s = BY_ID[e.src], q = s.scale || 1;
            Object.assign(w, { type: 'arc', signal: s.signal, min: e.min * q, max: e.max * q, start: e.start, sweep: e.sweep, width: e.band, color: col('color') });
            if (val(e, 'peak')) w.peak = e.peak;
        } else if (e.type === 'lights') {
            Object.assign(w, { type: 'lights', count: val(e, 'count'), from: val(e, 'from') });
            if (val(e, 'round')) w.round = true;
            if (!val(e, 'idle')) w.idle = false;
        } else if (e.type === 'gball') Object.assign(w, { type: 'gmeter', line: col('line'), dot: col('color') });
        else if (e.type === 'shape') {
            const r = radiusOf(e);
            if (!e.line && !r) Object.assign(w, { type: 'fill', color: name(e.fill) });
            else Object.assign(w, { type: 'box', fill: name(e.fill || '#00000000'), line: name(e.line || e.fill), border: e.line ? val(e, 'border') : 0, radius: r });
        } else if (e.type === 'icon') Object.assign(w, { type: 'icon', icon: e.icon, color: col('color') });
        else if (e.type === 'turn') {
            // the picture keeps its shape: as large as the box takes, in its middle
            const k = Math.min(e.w / NAV[0], e.h / NAV[1]), nw = Math.round(NAV[0] * k), nh = Math.round(NAV[1] * k);
            Object.assign(w, { type: 'nav', x: e.x + Math.floor((e.w - nw) / 2), y: e.y + Math.floor((e.h - nh) / 2), w: nw, h: nh, color: col('color') });
            if (val(e, 'brief')) w.brief = true;
            if (val(e, 'plate')) w.plate = true;
            else if (rim) bare.push({ e, w, k: null });
        }
        out.push(w);
    });
    const dark = rim && bg.hole ? grounds(doc, bg, bare, note) : [];

    /* the strip under the field: two black covers beside BMW's gear window, and what "own" writes on them */
    const cover = (id, x, w, side) => out.push({ id: 'sys_strip_' + side, type: 'fill', x, y: P.FIELD_H, w, h: P.SIZE[1] - P.FIELD_H, color: 'bg', stripRow: side });
    cover('l', 0, P.GEAR.x, 'l');
    cover('r', P.GEAR.x + P.GEAR.w, P.SIZE[0] - P.GEAR.x - P.GEAR.w, 'r');
    if (doc.strip !== 'none') {
        const s = (id, x, w, text, color, align, side) => out.push({ id: 'sys_' + id, type: 'text', x, y: 676, w, h: 30, text, font: 'r_label', color, align, stripRow: side });
        s('time', 200, 68, '{{time}}', 'fg', 'right', 'l'); s('ampm', 274, 40, '{{ampm}}', 'dim', 'left', 'l');
        s('range', 930, 60, '{{range}}', 'fg', 'right', 'l'); s('range_u', 996, 40, '{{u:distLc}}', 'dim', 'left', 'l');
        s('out', 1706, 50, '{{ambientN}}', 'fg', 'right', 'r'); s('out_u', 1762, 32, '{{u:temp}}', 'dim', 'left', 'r');
    }

    /* depth, then connections */
    out.forEach((w, i) => {
        let z = i === 0 || (w.type === 'fill' && w.stripRow) ? 0 : 1;
        for (let j = 0; j < i; j++) if (P.hit(out[j], w)) z = Math.max(z, out[j].z + (w.type === 'text' && out[j].type === 'text' ? 0 : 1));
        w.z = z;
    });
    const pack = rim ? C.PACK * 2 : C.PACK;
    spread(out, plan, pack);

    /* the warning's plate */
    const a = Object.assign({}, ALERT, doc.alert);
    const plate = (id, o) => out.push(Object.assign({ id: 'sys_alert_' + id, class: 'overlay', conn: 3 }, o));
    const box = { type: 'box', z: 90, x: a.x, y: a.y, w: a.w, h: a.h, head: 36, radius: 4, border: 2, fill: 'bg' };
    const line = (id, y, h, token, font, color) => plate(id, { type: 'text', z: 91, x: a.x + 22, y: a.y + y, w: a.w - 44, h, text: token, font, color, align: 'left', ellipsis: true, showWhen: 'alertUp' });
    plate('amber', Object.assign({}, box, { line: AMBER, headColor: AMBER, showWhen: 'alertAmber' }));
    plate('red', Object.assign({}, box, { line: 'hot', headColor: 'hot', showWhen: 'alertRed' }));
    line('head', 1, 35, '{{alertHead}}', 'ru_artist', 'ink');
    line('title', 46, 52, '{{alertTitle}}', 'ru_title', 'plate');
    line('sub', 104, 38, '{{alertSub}}', 'ru_artist', 'plate2');

    if (nightOf(doc) !== NIGHT) theme.nightDim = nightOf(doc);
    const layout = { schemaVersion: 2, name: doc.id, title: doc.name, own: true, theme, packWaste: pack, mapLive: true };
    if (strict) layout.mapStrict = true;
    layout.widgets = out;
    return { layout, theme, notes, grounds: dark };
}

/**
 * The rim's dark grounds: what lies on its map without a plate, and not already in the black by the line, gets one that melts into the
 * map, as the theme Map had them up to 0.44. Neighbours of one condition share one; there are six at most, the speed's first of all. -> what stands on them.
 */
function grounds(doc, bg, bare, note) {
    const isSpeed = (b) => b.e.type === 'text' && b.e.text.indexOf('{speed}') >= 0, key = (w) => JSON.stringify(w.showWhen || '');
    const list = [];
    const on = bare.filter((b) => onMap(b.w) && !onPlate(doc, b.e) && !whens(doc, b.e).some((c) => c.is === 'map' && c.not));
    on.filter(isSpeed).concat(on.filter((b) => !isSpeed(b))).forEach((b) => {
        const w = b.w, open = b.k && b.k.t.open, ink = b.k && !open && b.k.ink.w < w.w ? b.k.ink : w, hugs = !!b.k && w.align === 'right';
        const r = { x: ink.x, y: Math.round(w.y + w.h * 0.18), w: ink.w, h: Math.max(1, Math.round(w.h * 0.64)) };
        const near = list.find((g) => g.key === key(w) && g.hugs === hugs && r.y <= g.y + g.h + 40 && g.y <= r.y + r.h + 40
            && (hugs ? g.x + g.w === r.x + r.w : r.x < g.x + g.w + 40 && g.x < r.x + r.w + 40));
        if (hugs) w.hugged = true;
        if (!near) { list.push(Object.assign(r, { key: key(w), hugs, ids: [w.id], els: [b.e.id], when: w.showWhen, nav: w.type === 'nav' })); return; }
        const x = Math.min(near.x, r.x), y = Math.min(near.y, r.y);
        near.w = Math.max(near.x + near.w, r.x + r.w) - x; near.h = Math.max(near.y + near.h, r.y + r.h) - y; near.x = x; near.y = y;
        near.ids.push(w.id); near.els.push(b.e.id); near.nav = near.nav && w.type === 'nav';
    });
    list.slice(GROUNDS).forEach((g) => g.els.forEach((id) => note('ground', id, 'Над картой не хватает затемнения (их шесть): положите под это плашку.')));
    if (list.length) {
        bg.shades = list.slice(0, GROUNDS).map((g) => {
            const c = [].concat(g.when || []).concat(g.nav ? ['navUp'] : []), out = { at: [g.x, g.y, g.w, g.h] };
            if (g.hugs) out.hug = g.ids;
            if (c.length) out.showWhen = c.length === 1 ? c[0] : c;
            return out;
        });
    }
    return [].concat.apply([], list.slice(0, GROUNDS).map((g) => g.els));
}
/** Whether a bright map would show behind some of a box in the rim's window. */
function onMap(w) {
    return [[0, 0], [1, 0], [0.5, 0.5], [0, 1], [1, 1]].some((p) => R.dark(w.x + w.w * p[0], w.y + w.h * p[1]) < 0.6);
}
/** Whether an earlier, always shown, dark enough plate lies under the whole element (its corners too: a plate's may be round). */
function onPlate(doc, e) {
    const all = doc.elements, i = all.indexOf(e);
    return all.some((s, j) => j < i && s.type === 'shape' && s.fill && !whens(doc, s).length && P.holds(s, radiusOf(s), e) && (s.fill.length < 9 || parseInt(s.fill.slice(7), 16) >= 128));
}

/**
 * Connections 0..2: every widget on the first one that still has room for it, in list order. 7 layers each, so that what the engine
 * itself adds (the map's night dimming on connection 0, the DEMO tag) has a place; 8 on the others when that is not enough; what
 * fits nowhere goes on the last, where the planner then packs looser. Depth is by "z", so the order holds across connections.
 */
function spread(widgets, plan, pack) {
    const strip = widgets.filter((w) => w.stripRow), rest = widgets.filter((w) => !w.stripRow), most = E.LIMITS.connLayers;
    const fits = (list, max) => C.variants(list).every((l) => { const r = plan(l, pack); return r.waste === pack && r.counts.every((n) => n <= max); });
    strip.forEach((w) => { w.conn = 0; });
    for (let max = most - 1; max <= most; max++) {
        const conns = [strip.slice(), [], []];
        let left = 0;
        rest.forEach((w) => {
            for (let c = 0; c < 3; c++) {
                w.conn = c;
                if (fits(conns[c].concat([w]), c ? max : most - 1)) { conns[c].push(w); return; }
            }
            left++;
            conns[2].push(w);
        });
        if (!left) return;
    }
}

module.exports = { compile, val, template, inkOf, radiusOf, colours, whens, condition, onPlate, ALERT, TOKEN, hex };
