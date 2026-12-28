'use strict';
/**
 * What a compiled dashboard asks of the cluster (docs/DASH_FORMAT.md, "Limits"). plan() is the engine's own packing of layers
 * (hud.js _plan and planBudget: every text and icon goes into shared pictures where they fit, everything else is a layer of its
 * own), written without the engine so that the editor and the server can count too; tools/dash_check.js holds the two together on
 * random layouts. Small numbers do not prove a dashboard safe: static load does not explain every crash (tools/shader_budget.js), so
 * the car tries each one parked first.
 *
 *   plan(widgets, waste?)      { counts: layers per connection, layers: [{ kind, conn, w, h, ids }], waste, pixels }
 *   count(widgets, fonts, waste?, flow?)      { layers, conns, area, shader, moving, pixels, fonts, flow, big, share, tight, blame }
 *   flowOf(sources, w, h, red)         KB a second one text sends while driving
 *
 * share: 0..1+ of the tightest limit, tight: which one it is, blame: the widget that takes most of it.
 * Pure. Plain ES2017 (the car's Node 8).
 */
const { LIMITS } = require('./elements');

const AREA = 1920 * 720;
const SHEET_AREA = Math.floor(AREA / 4);        // hud.js SHEET_AREA_FRAC
const PACK = 3;                                 // the compiled layout's "packWaste" (compile.js: 6 with a rim, whose numbers stand far apart)
const NAV = 200 * 76 * 8;                       // the turn's picture, whatever its box

/** Shader work of one pixel (tokens x loops). Written by "node tools/dash_check.js --write" from shared/shaders.js and shared/fx_parts.js. */
const WEIGHTS = {
    fill: 128, box: 316, meter: 262, arc: 494, lights: 478, gmeter: 6878, rim: 3682,
};
/** Layers whose shader is told something new while driving. */
const MOVING = { meter: true, arc: true, lights: true, gmeter: true, rim: true };

/**
 * How often a second the whole place of a value's digits is sent anew in the busiest five seconds of a hard drive: the engine paints a
 * text when its words change and sends the part that changed, 4 bytes a pixel. Speed, engine speed and boost were measured in the
 * demo drive (tools/dash_check.js, part 7, measures them again and holds the table to it); the others change once in many seconds
 * and stand here with what they average. The renderer takes 2,000 KB/s at worst for the cluster and the HUD together (hud.js, its
 * header), and the speed waits in the same queue: more than that, and the number on the glass is an old one.
 */
const FLOW = {
    speed: 3.3, rpm: 2.2, boost: 1.45, oil: 0.4, coolant: 0.2, gear: 0.3, tripDist: 0.15, range: 0.05, tripSpeed: 0.1, tripTime: 0.05,
    fuel: 0.02, outside: 0.02, time: 0.02,
};
const FLOW_RED = 0.6;                           // "shift": "red": the whole text again at each change of its colour
/** sources: the values in the text; w, h: the place from its first value to its last one, px; red: it reddens at the shift point. */
function flowOf(sources, w, h, red) {
    return w * h * 4 / 1024 * (sources.reduce((a, id) => a + (FLOW[id] || 0), 0) + (red ? FLOW_RED : 0));
}

const IMAGE = { text: true, icon: true, nav: true };
const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

function pack(widgets, maxPx, waste) {
    const out = [];
    widgets.forEach((w) => {
        const klass = w.class || 'content', z = w.z || 0, conn = w.conn || 0;
        if (!IMAGE[w.type] || w.type === 'nav') { out.push({ kind: 'layer', w, klass, z, conn }); return; }
        let after = -1;
        out.forEach((e, i) => {
            if (e.klass !== klass || e.z !== z || e.conn !== conn) return;
            if (e.kind === 'layer' ? hit(e.w, w) : e.members.some((m) => hit(m, w))) after = i;
        });
        let sheet = null, box = null;
        for (let i = after + 1; i < out.length && !sheet; i++) {
            const s = out[i];
            if (s.kind !== 'sheet' || s.klass !== klass || s.z !== z || s.conn !== conn) continue;
            if ((s.members[0].stripRow || '') !== (w.stripRow || '')) continue;
            const x = Math.min(s.x, w.x), y = Math.min(s.y, w.y);
            const u = { x, y, w: Math.max(s.x + s.w, w.x + w.w) - x, h: Math.max(s.y + s.h, w.y + w.h) - y };
            const own = s.members.reduce((a, m) => a + m.w * m.h, 0) + w.w * w.h;
            if (u.w * u.h <= maxPx && (u.w * u.h <= waste * own || w.stripRow)) { sheet = s; box = u; }
        }
        if (!sheet) { sheet = { kind: 'sheet', klass, z, conn, x: w.x, y: w.y, w: w.w, h: w.h, members: [] }; out.push(sheet); }
        else { sheet.x = box.x; sheet.y = box.y; sheet.w = box.w; sheet.h = box.h; }
        sheet.members.push(w);
    });
    return out;
}
/** Element types the engine draws by more than one layer (fx_parts.js). */
const PARTS = { rim: 2 };
function perConn(p) { const c = [0]; p.forEach((e) => { while (c.length <= e.conn) c.push(0); c[e.conn] += (e.kind === 'layer' && PARTS[e.w.type]) || 1; }); return c; }

function plan(widgets, waste) {
    let k = waste === undefined ? PACK : waste, maxPx = SHEET_AREA, p = pack(widgets, maxPx, k), counts = perConn(p);
    while (counts.some((n) => n > LIMITS.connLayers) && (maxPx !== Infinity || k !== Infinity)) {
        maxPx = maxPx * 2 >= AREA ? Infinity : maxPx * 2;
        k = k * 2 > 64 ? Infinity : k * 2;
        p = pack(widgets, maxPx, k); counts = perConn(p);
    }
    let pixels = 0;
    const layers = p.map((e) => {
        if (e.kind === 'sheet') { pixels += e.w * e.h * 8; return { kind: 'sheet', conn: e.conn, w: e.w, h: e.h, ids: e.members.map((m) => m.id) }; }
        if (e.w.type === 'nav') pixels += NAV;
        return { kind: 'layer', conn: e.conn, w: e.w.w, h: e.w.h, ids: [e.w.id] };
    });
    return { counts, layers, waste: k, pixels };
}

/** The widgets as they show in metric and in US units (a rim has a set of numbers for each), or the one list. */
function variants(widgets) {
    if (!widgets.some((w) => w.toggle)) return [widgets];
    return ['units=us', '!units=us'].map((on) => widgets.filter((w) => !w.toggle || w.toggle === on));
}

/** flow: [{ id (the widget's), kb }], what each text sends a second (flowOf). */
function count(widgets, fonts, waste, flow) {
    const plans = variants(widgets).map((l) => plan(l, waste));
    const total = (p) => p.counts.reduce((a, n) => a + n, 0);
    const p = plans.reduce((a, b) => (total(b) > total(a) ? b : a));
    const out = {
        layers: total(p), conns: p.counts, area: 0, shader: 0, moving: 0, pixels: Math.max.apply(null, plans.map((q) => q.pixels)),
        fonts: fonts || 0, flow: 0, big: 0, share: 0, tight: 'layers', blame: null,
    };
    const most = { area: null, shader: null, moving: null, pixels: null, layers: null, fonts: null, flow: null };
    const take = (k, id, v) => { if (!most[k] || v > most[k].v) most[k] = { id, v }; };
    widgets.forEach((w) => {
        const a = w.w * w.h / AREA;
        if (IMAGE[w.type]) { take('pixels', w.id, w.type === 'nav' ? NAV : w.w * w.h); return; }
        const load = (WEIGHTS[w.type] || 0) * a;
        out.area += a; out.shader += load;
        if (a >= 0.5) out.big++;
        take('area', w.id, a); take('shader', w.id, load);
        if (MOVING[w.type]) { out.moving++; take('moving', w.id, load); }
    });
    (flow || []).forEach((f) => { out.flow += f.kb; take('flow', f.id, f.kb); });
    out.flow = Math.round(out.flow);
    out.area = Math.round(out.area * 1000) / 1000;
    out.shader = Math.round(out.shader);
    ['layers', 'area', 'shader', 'moving', 'pixels', 'fonts', 'flow'].forEach((k) => {
        const s = out[k] / LIMITS[k];
        if (s > out.share) { out.share = s; out.tight = k; }
    });
    const conn = Math.max.apply(null, p.counts) / LIMITS.connLayers;
    if (conn > 1 && conn > out.share) { out.share = conn; out.tight = 'layers'; }
    out.share = Math.round(out.share * 1000) / 1000;
    out.blame = most[out.tight] ? most[out.tight].id : null;
    return out;
}

module.exports = { plan, count, variants, flowOf, WEIGHTS, PARTS, MOVING, FLOW, PACK };
