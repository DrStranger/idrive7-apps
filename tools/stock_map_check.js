'use strict';
/**
 * stock_map_check.js - the theme "BMW + map" (0.41.0: shared/stock_map.js, layout stockmap.json, design/make_stockmap.py):
 *
 *   node tools/stock_map_check.js [--verbose]
 *   node tools/stock_map_check.js --mutants     the same against copies of the app with one safety rule broken in each: every one must fail
 *
 * The real engine and the real client (cluster_render_client.js) against a small cluster-render of this file (Glass) that reads what the
 * client sends and works out what the driver sees: whether the phone's map is on the panel, how much of it at a point, which of our texts
 * show. After every single message two rules are held, whatever a test does:
 *   - never the map without its outline while this theme is there (the other themes draw their own ground and scales round their windows);
 *   - with the outline: nothing of the map on the glow or outside of it, and every number of BMW's readable on the map, white or dark, in
 *     both ways the cluster may lay our picture on its own (our colour added, or multiplied by its alpha once more); with the setting's
 *     "up to the numbers" none of the map on them at all.
 * And after every 20 ms of a virtual clock, while the theme is up: our texts only over the map (never on BMW's cluster), the map only with
 * the car's speed known, no map at all while BMW warns of a collision, none on BMW's message plate while a message is up, and no
 * light, veil or night's black of our see-through layer on BMW's dials without the map.
 * The tests: an older cluster-render (1), nothing to show (2), the order of coming up and going (3), the map lost (4), the speed lost (5),
 * BMW's warnings (6), the mask refused, the layer refused, the connection gone (7), the edge setting, and no black between the map and the
 * glow (8), other themes (9), the layout (10),
 * our white words read on a white map as on a dark one, measured on the pixels that are sent (11), what BMW draws under the map: its own map with its
 * arrow, a car's lettering, the bottom row (12), the smooth map by its switch and the hello alone (13).
 * One line per check ("ok", "FAIL"), exit 1 on any failure. Plain Node 8 (the car's 8.16.2), no dependencies. In an ARM image of Node 8 (docker on a Mac)
 * give --no-opt: V8's ARM assembler stops there on this file's pixel loops ("Check failed: is_int19"); the car is x64 and has another assembler.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const Module = require('module');
const { spawnSync } = require('child_process');

const HERE = path.resolve(__dirname, '..');
const ROOT = process.env.ROOT || HERE;
const SHARED = path.join(ROOT, 'shared');
const APP = path.join(ROOT, 'apps', 'cat_clusters');
const KIT = path.join(ROOT, 'kit', 'runtime');
const VERBOSE = process.argv.indexOf('--verbose') >= 0;
const J = JSON.stringify;
if (process.argv.indexOf('--mutants') >= 0) { mutants(); return; }

/* ---------------- a virtual clock (tools/fallback_check.js) ---------------- */

const hr0 = process.hrtime, START = hr0()[0];
let now = Date.UTC(2027, 1, 10, 11, 0);          // an ordinary winter noon: no holiday, day in central Europe
const NOON = now;
const thrown = [];
function flush() { return new Promise((res) => setImmediate(() => setImmediate(res))); }
const clock = (() => {
    let seq = 0;
    const q = new Map();
    class Handle {
        constructor(id) { this.id = id; }
        ref() { return this; }
        unref() { return this; }
        hasRef() { return false; }
        [Symbol.toPrimitive]() { return this.id; }
    }
    const add = (fn, ms, args, every) => {
        if (typeof fn !== 'function') return new Handle(0);
        const id = ++seq, d = Math.max(1, Number(ms) || 0);
        q.set(id, { at: now + d, ms: d, fn, args, every });
        return new Handle(id);
    };
    const clear = (h) => { if (h !== null && h !== undefined) q.delete(typeof h === 'object' ? h.id : Number(h)); };
    global.setTimeout = (fn, ms, ...a) => add(fn, ms, a, false);
    global.setInterval = (fn, ms, ...a) => add(fn, ms, a, true);
    global.clearTimeout = clear;
    global.clearInterval = clear;
    Date.now = () => now;
    process.hrtime = (prev) => {
        const ms = now - NOON + 1e6, s = Math.floor(ms / 1000), ns = Math.round((ms - s * 1000) * 1e6);
        if (!prev) return [s, ns];
        let ds = s - prev[0], dns = ns - prev[1];
        if (dns < 0) { ds--; dns += 1e9; }
        return [ds, dns];
    };
    process.hrtime.bigint = hr0.bigint;
    return {
        async tick(ms) {
            const end = now + (ms || 0);
            for (let guard = 0; guard < 400000; guard++) {
                let best = null, bestId = 0;
                q.forEach((t, id) => { if (t.at <= end && (!best || t.at < best.at || (t.at === best.at && id < bestId))) { best = t; bestId = id; } });
                if (!best) break;
                now = Math.max(now, best.at);
                if (best.every) best.at = now + best.ms; else q.delete(bestId);
                try { best.fn.apply(null, best.args); } catch (e) { thrown.push('timer: ' + (e && e.stack || e)); }
                await flush();
            }
            now = end;
            await flush();
        },
    };
})();

/* ---------------- the car's module layout, a temporary data folder, Maps on cluster's status file in memory ---------------- */

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'stock_map_check-'));
['claims', 'screen', 'share', 'data'].forEach((d) => fs.mkdirSync(path.join(TMP, d)));
const STATUS = path.join(TMP, 'waze.json');
Object.assign(process.env, {
    HUD_CLUSTER_SOCKET: path.join(TMP, 'render.sock'), MGU_RENDERD_SOCKET: path.join(TMP, 'no-renderd.sock'),
    WAZE_STATUS: STATUS, WAZE_CTL: path.join(TMP, 'waze.sock'), MIRROR_STATUS: path.join(TMP, 'mirror.json'), MIRROR_CTL: path.join(TMP, 'mirror.sock'),
    MGU_HUD_CLAIMS: path.join(TMP, 'claims'), SCREEN_DIR: path.join(TMP, 'screen'), REDLINE_SHARE_DIR: path.join(TMP, 'share'),
});
fs.watch = () => ({ on() { return this; }, close() {} });
function rmTree(p) {
    let st;
    try { st = fs.lstatSync(p); } catch (e) { return; }
    if (st.isDirectory()) { fs.readdirSync(p).forEach((f) => rmTree(path.join(p, f))); fs.rmdirSync(p); } else fs.unlinkSync(p);
}
process.on('exit', () => { try { rmTree(TMP); } catch (e) { /* gone */ } });
let line = null;                 // the status line now: { text, at } or null (no file)
const stat0 = fs.stat, read0 = fs.readFile;
const none = () => Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
fs.stat = function (p, cb) { if (p !== STATUS) return stat0.apply(fs, arguments); const l = line; setImmediate(() => (l ? cb(null, { mtime: new Date(l.at) }) : cb(none()))); };
// (0.46.0: shared/waze.js reads it through kit/runtime/plain_file.js, by a descriptor: here an object with the line as it was at the open)
const open0 = fs.open, fstat0 = fs.fstat, fread0 = fs.read, close0 = fs.close, inMemory = (fd) => !!fd && Buffer.isBuffer(fd.status);
fs.open = function (p, flags, cb) { if (p !== STATUS) return open0.apply(fs, arguments); const l = line; setImmediate(() => (l ? cb(null, { status: Buffer.from(l.text) }) : cb(none()))); };
fs.fstat = function (fd, cb) { if (!inMemory(fd)) return fstat0.apply(fs, arguments); cb(null, { isFile: () => true, size: fd.status.length }); };
fs.read = function (fd, b, at, n, pos, cb) { if (!inMemory(fd)) return fread0.apply(fs, arguments); cb(null, fd.status.copy(b, at, pos, pos + n)); };
fs.close = function (fd, cb) { if (!inMemory(fd)) return close0.apply(fs, arguments); cb(null); };
fs.readFile = function (p, o, cb) { if (p !== STATUS) return read0.apply(fs, arguments); const l = line, f = cb || o; setImmediate(() => (l ? f(null, l.text) : f(none()))); };

const realResolve = Module._resolveFilename;
Module._resolveFilename = function (req, parent, isMain, opts) {
    const m = /^\.\/kit\/(.+)$/.exec(req);
    if (m && parent && parent.filename && path.dirname(parent.filename) === SHARED) return realResolve.call(this, path.join(KIT, m[1]), parent, isMain, opts);
    return realResolve.call(this, req, parent, isMain, opts);
};
const pack = require(path.join(KIT, 'pack.js'));
const packOpen = pack.open;
pack.open = (dir) => packOpen(path.dirname(dir) === SHARED ? path.join(APP, path.basename(dir)) : dir);

let failed = 0, passed = 0;
const LISTED = /^10 stockmap\.json/;           // --mutants (FIRST): a broken copy is done with at its first failure, but that the layout is not the script's does not count
function ok(cond, what, why) {
    if (cond) { passed++; console.log('ok   ' + what + (VERBOSE && why ? ': ' + why : '')); } else { failed++; console.log('FAIL ' + what + (why ? ': ' + why : '')); if (process.env.FIRST && !LISTED.test(what)) process.exit(1); }
    return !!cond;
}

/* ---------------- the kit's stand-ins: settings, signals ---------------- */

const HudApp = require(path.join(SHARED, 'hud.js'));
const StockMap = require(path.join(SHARED, 'stock_map.js'));
const Layouts = require(path.join(SHARED, 'layouts.js'));
const shaders = require(path.join(SHARED, 'shaders.js'));
const SettingsView = require(path.join(SHARED, 'settings_view.js'));
const crc = require(path.join(SHARED, 'cluster_render_client.js')), ClusterRender = crc.ClusterRender || crc;
function fromMain(name) {
    const src = fs.readFileSync(path.join(APP, 'main.js'), 'utf8'), at = src.indexOf('const ' + name + ' =');
    let j = src.indexOf('=', at) + 1;
    while (/\s/.test(src[j])) j++;
    const open = src[j], close = open === '{' ? '}' : ']';
    let depth = 0, k = j;
    for (; k < src.length; k++) {
        if (src[k] === '/' && src[k + 1] === '/') { k = src.indexOf('\n', k); continue; }
        if (src[k] === open) depth++; else if (src[k] === close && --depth === 0) break;
    }
    return vm.runInNewContext('(' + src.slice(j, k + 1) + ')');
}
const APP_JSON = JSON.parse(fs.readFileSync(path.join(APP, 'app.json'), 'utf8'));
const LAYOUT = JSON.parse(fs.readFileSync(path.join(APP, 'panel', 'layouts', 'stockmap.json'), 'utf8'));
const UNDER = LAYOUT.widgets.find((w) => w.type === 'contour');
const ENGINES = fromMain('ENGINES'), SHARED_KEYS = fromMain('SHARED');
class Store {
    constructor(schema, values) {
        this.byKey = new Map();
        schema.forEach((s) => { if (!this.byKey.has(s.key)) this.byKey.set(s.key, s); });
        this.values = {};
        schema.forEach((s) => { this.values[s.key] = s.default; });
        Object.assign(this.values, values || {});
        this.listeners = [];
    }
    get(k) { return this.values[k]; }
    set(k, v) { this.values[k] = v; this.listeners.forEach((fn) => fn(k, v)); }
    onChange(fn) { this.listeners.push(fn); }
    item(k) { return this.byKey.get(k); }
    display(k) { return String(this.values[k]); }
}
function fakeSignals() {
    const h = {};
    return {
        watch(iface, inst, handlers) {
            Object.keys(handlers || {}).forEach((f) => { (h[iface + '.' + f] = h[iface + '.' + f] || []).push(handlers[f]); });
            return Promise.resolve({ iface, available: true, proxy: null, error: null, shutdown: () => Promise.resolve() });
        },
        feed(iface, field, v) { (h[iface + '.' + field] || []).forEach((fn) => fn(v)); },
        proxy() { return Promise.reject(new Error('none')); }, call() { return Promise.reject(new Error('none')); }, set() { return Promise.reject(new Error('none')); },
        on() { return Promise.resolve(); }, onAvailable() { return Promise.resolve(); }, loadConfig() { throw new Error('none'); }, hasNative() { return false; },
    };
}
const V2 = 'de.bmw.infotainment.vehicle.Vehicle2', CDS = 'de.bmw.infotainment.vehicle.CDS', VI = 'de.bmw.infrastructure.VehicleInformation';
const KOMBI = 'de.bmw.infotainment.KombiIF', DDS = 'de.bmw.infotainment.displaydataserver.DisplayDataServer';

/* ---------------- BMW's own places on the panel, as measured (design/make_stockmap.py BMW, GLOW; written out here again on purpose) ---------------- */

// 0.44.0: found on the straightened photos themselves, beside a grid of the panel's pixels: each number's own ink (the speed to 260, the revs to 6 and to 7,
// the scale to 330 with its power in per cent at the right, ECO PRO's consumption with the average inside it), and the glow of eight photos along straight lines from
// the middle outwards, both halves, the middle one of each line: the generator's curve is not among what these points were made of
const NUMBERS = [[363, 568, 408, 617], [242, 542, 317, 582], [163, 436, 244, 482], [117, 317, 184, 365], [189, 203, 295, 249], [309, 117, 411, 161], [463, 82, 570, 125], [642, 68, 740, 111],
    [1502, 571, 1562, 612], [1672, 488, 1724, 535], [1762, 315, 1801, 362], [1676, 196, 1720, 243], [1534, 110, 1588, 154], [1374, 80, 1425, 124], [1205, 64, 1250, 109],
    [1618, 542, 1655, 589], [1694, 444, 1739, 483], [1745, 328, 1796, 370], [1666, 202, 1719, 245], [1532, 115, 1589, 162], [1388, 85, 1424, 124], [1206, 70, 1242, 110],
    [649, 73, 741, 109], [475, 86, 571, 122], [325, 122, 411, 158], [212, 210, 295, 246], [127, 326, 212, 359], [169, 435, 251, 474], [281, 542, 313, 578], [356, 580, 410, 612],
    [1185, 72, 1270, 106], [1332, 80, 1395, 114], [1469, 102, 1534, 134], [1576, 152, 1644, 184], [1671, 226, 1740, 258], [1744, 322, 1785, 361], [1469, 585, 1600, 610],
    [1287, 87, 1341, 114], [1438, 106, 1482, 133], [1493, 150, 1614, 177], [1690, 228, 1715, 254], [1757, 333, 1782, 359], [1429, 590, 1552, 615], [1688, 529, 1721, 553]];
const GLOW = [[630, 96], [590, 101], [470, 114], [450, 118], [410, 126], [323, 155], [302, 170], [282, 185], [264, 200], [199, 260], [185, 275], [174, 290], [166, 305], [160, 320],
    [154, 365], [158, 380], [163, 395], [171, 410], [178, 425], [187, 440], [213, 485], [222, 500], [232, 515], [241, 530], [303, 590], [320, 598], [340, 603]];
// "stockEdge": how much of the glow's light the map may take at the glow's edge and TUBE px into it, and the contrast that is left to BMW's
// numbers on a white map and on a dark one; "clear": how much of the map may lie on the nearest corner of a number's box. null: it is moving
const TUBE = 10, SIDE = 40;        // the glow's body begins so far outside its edge; BMW's scale stands SIDE px outside
const RULES = { as: { edge: 0.42, tube: 0.05, white: 3, dark: 4.5 }, near: { edge: 0.5, tube: 0.36, white: 2.6, dark: 4 }, far: { edge: 0.02, tube: 0.001, white: 3.4, dark: 5 },
    clear: { edge: 0.02, tube: 0.001, faint: 0.14 }, null: { edge: 0.5, tube: 0.36, white: 2.6, dark: 4 } };
const SIGN = [541, 605];            // the first row of the digits in BMW's road sign
const DAY = [255, 255, 255], DARK = [42, 42, 42], INK = 240;       // a phone's map by day, by night; BMW's white
const ELSEWHERE = 12;               // px a car's picture of the dials may sit elsewhere
const PLATE = [[960, 597], [760, 597], [1160, 597], [702, 616], [1212, 616], [702, 650], [960, 650], [1212, 650], [960, 699], [1234, 588], [1276, 622]];      // BMW's message, and the triangle at its right
const LETTERS = [836, 90, 1086, 120];       // the lettering at the top of an M135i; other cars have an "M" in the middle of it, many nothing at all
const PHONE = { arrow: [535, 350], at: [946, 525] };      // the arrow in the phone's own picture, and where it stands on the panel, between our words
const MIDDLE = [960, 380];
// BMW's own map lies under ours when the cluster shows it: its arrow (as large as this on the photos), its streets below; and the line under its bottom row
const OWN = { arrow: [[916, 497], [946, 497], [976, 497], [916, 517], [946, 517], [976, 517], [916, 537], [946, 537], [976, 537]], streets: [[700, 575], [820, 575], [960, 575], [1100, 575], [1220, 575]], line: 616 };

const mirrored = (pts) => pts.concat(pts.map((p) => [1920 - p[0], p[1]]));
/** The points of the glow's edge so many px out of it (away from the map; in: less than 0), both halves. */
const beside = (px) => mirrored(GLOW.map((p, i) => {
    const a = GLOW[Math.max(0, i - 1)], b = GLOW[Math.min(GLOW.length - 1, i + 1)], n = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return [p[0] - (b[1] - a[1]) / n * px, p[1] + (b[0] - a[0]) / n * px];
}));
/** The middle of a number's digit that is nearest to the panel's middle. */
const inner = (b) => { const half = Math.min(30, b[2] - b[0]) / 2; return [b[0] < 960 ? b[2] - half : b[0] + half, (b[1] + b[3]) / 2]; };

/** How much of the hosted picture shows at x, y (0..1), from the message alone: a second hand, not shared/stock_map.js's. */
const shown = (m, x, y) => over(m, x, y).show;
/** ... and how much it takes of what is under it (cover), and the most its brightest channel may have (light). */
function over(m, x, y) {
    if (x < m.x || y < m.y || x >= m.x + m.w || y >= m.y + m.h) return { show: 0, cover: 0, light: 1 };
    if (!m.contour) return { show: 1, cover: 1, light: 1 };
    const s = (v) => { v = Math.max(0, Math.min(1, v)); return v * v * (3 - 2 * v); };
    const p = m.contour.split(' ').map((q) => q.split(',').map(Number)), way = p.reduce((a, q, i) => { const r = p[(i + 1) % p.length]; return a + q[0] * r[1] - r[0] * q[1]; }, 0) > 0 ? 1 : -1;
    const d = p.map((q, i) => { const r = p[(i + 1) % p.length]; return way * ((r[0] - q[0]) * (y - q[1]) - (r[1] - q[1]) * (x - q[0])) / Math.hypot(r[0] - q[0], r[1] - q[1]); });
    // the depth: the way to the nearest side, but in a rounded corner's wedge what is left of its arc's radius
    const R = m.contour_round || 0, n = p.length;
    let depth = Math.min.apply(null, d);
    p.forEach((q, i) => {
        const a = p[(i + n - 1) % n], b = p[(i + 1) % n], la = Math.hypot(q[0] - a[0], q[1] - a[1]), lb = Math.hypot(b[0] - q[0], b[1] - q[1]);
        const u = [(q[0] - a[0]) / la, (q[1] - a[1]) / la], v = [(b[0] - q[0]) / lb, (b[1] - q[1]) / lb], half = Math.acos(Math.max(-1, Math.min(1, u[0] * v[0] + u[1] * v[1]))) / 2;
        const back = R / Math.cos(half), e = [v[0] - u[0], v[1] - u[1]], le = Math.hypot(e[0], e[1]), c = [q[0] + e[0] / le * back, q[1] + e[1] / le * back];
        const at = [x - c[0], y - c[1]];
        if (R > 0 && at[0] * u[0] + at[1] * u[1] > 0 && at[0] * v[0] + at[1] * v[1] < 0) depth = R - Math.hypot(at[0], at[1]);
    });
    let a = s(depth / Math.max(m.contour_feather || 0, 1));
    if (m.contour_holes) {
        m.contour_holes.split(' ').forEach((h) => {
            const q = h.split(',').map(Number), dx = Math.max(q[0] - x, 0, x - q[0] - q[2]), dy = Math.max(q[1] - y, 0, y - q[1] - q[3]);
            a *= dx || dy ? s(Math.hypot(dx, dy) / Math.max(m.contour_hole_feather || 0, 1)) : 0;
        });
    }
    const U = m.contour_under || 0, t = U ? s(depth / U) : 1, up = (v) => (v === undefined ? 1 : v + (1 - v) * t);
    return { show: a, cover: a * (U ? up(m.contour_under_cover || 0) : 1), light: U ? up(m.contour_under_light) : 1 };
}
const lin = (v) => { v = Math.max(0, Math.min(255, v)) / 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
const lum = (c) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
/** A picture of ours at a point, { rgb (its alpha in it already), a }, on BMW's own there, as the cluster may lay it: our colour added, or (straight) by its alpha once more. */
const lay = (p, bmw, straight) => p.rgb.map((v, i) => v * (straight ? p.a : 1) + bmw[i] * (1 - p.a));
/** The map alone at x, y, from the message. */
const mapAt = (m, x, y, map) => { const o = over(m, x, y), k = Math.min(1, 255 * o.light / Math.max.apply(null, map.concat(1))) * o.show; return { rgb: map.map((v) => v * k), a: o.cover }; };
const contrast = (a, b) => (lum(a) + 0.05) / (lum(b) + 0.05);
/** The contrast of a white digit of BMW's there with the map round it: the lower of the two ways. */
const reads = (m, x, y, map) => Math.min.apply(null, [false, true].map((w) => { const p = mapAt(m, x, y, map); return contrast(lay(p, [INK, INK, INK], w), lay(p, [0, 0, 0], w)); }));
/** What cluster-render refuses in a contour (its PROTOCOL.md): '' for a good one. */
function wrong(m) {
    const nums = (t, n, name) => { const l = String(t || '').split(' ').filter(Boolean).map((q) => q.split(',')); return l.every((q) => q.length === n && q.every((v) => /^-?\d+(\.\d+)?$/.test(v) && v >= -4096 && v <= 8192)) ? l.map((q) => q.map(Number)) : name; };
    const p = nums(m.contour, 2, 'contour'), h = nums(m.contour_holes, 4, 'contour_holes'), range = (k, hi) => (typeof m[k] === 'number' && m[k] >= 0 && m[k] <= hi ? '' : k);
    if (typeof p === 'string' || (p.length && (p.length < 3 || p.length > 16))) return 'contour';
    const turn = p.map((a, i) => { const b = p[(i + 1) % p.length], c = p[(i + 2) % p.length]; return Math.sign((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])); }).filter(Boolean);
    if (turn.some((t) => t !== turn[0])) return 'contour';
    if (typeof h === 'string' || h.length > 4 || h.some((q) => q[2] <= 0 || q[3] <= 0)) return 'contour_holes';
    return range('contour_round', 400) || range('contour_feather', 240) || range('contour_hole_feather', 80)
        || (m.contour_under === undefined ? '' : range('contour_under', 240) || range('contour_under_cover', 1) || range('contour_under_light', 1))
        || (m.contour_filter === undefined || m.contour_filter === 0 || m.contour_filter === 1 ? '' : 'contour_filter');
}
const corners = (b) => [[b[0], b[1]], [b[2], b[1]], [b[0], b[3]], [b[2], b[3]]];

/* ---------------- the small cluster-render ---------------- */

const DRAW_MS = 40;              // a layer's first frame after it was asked for
const FLAGS = { repeat: 1, host_layers: 1, host_hide: 1, canvas: 1, values: 1, text: 1, cutout: 1, render_state: 1, host_contour: 2, host_filter: 1 };
class Glass {
    constructor(o) {
        this.flags = Object.assign({}, FLAGS, o && o.flags);
        this.conns = new Map();         // client -> { layers: Map(ref -> layer), host }
        this.log = [];                  // the messages that matter: 'host open', 'unhost', 'show 2:5'...
        this.bad = [];                  // broken rules, each once
        this.phone = false;             // the phone's picture comes
        this.refuse = null;             // (message) -> a reason: that op is refused
        this.last = undefined;          // the last "host" event's word
        this.edge = o && o.layout ? 'old' : 'as';
    }
    broken(what) { if (this.bad.indexOf(what) < 0) this.bad.push(what); }
    hello(c) {
        this.conns.set(c, { layers: new Map(), host: null });
        c._event(Object.assign({ ev: 'hello', proto: 1, backend: 'id7', targets: 'map:1088x480,panel:1920x720,hud:480x240' }, this.flags));
    }
    /** The connection closed: what it had is gone, and its host first of all. */
    cut(c) {
        this.conns.delete(c);
        const sock = c.sock;
        if (sock) { const f = sock.closes; c.sock.closes = []; f.forEach((fn) => fn()); }
        this.look();
    }
    take(c, m) {
        const n = this.conns.get(c);
        if (!n) return;
        if (m.op === 'layer') n.layers.set(m.ref, { ref: m.ref, target: m.target, kind: m.kind, x: m.x, y: m.y, w: m.w, h: m.h, z: m.z || 0, visible: m.visible !== 0, state: '', fs: m.fs || '', u: {} });
        const no = this.refuse ? this.refuse(m) : null;
        if (no) {
            if (m.op === 'layer') n.layers.delete(m.ref);
            setImmediate(() => c._event({ ev: 'error', op: m.op === 'layer' ? m.kind : m.op, ref: m.ref || 0, reason: no, target: m.target, into: m.into }));
            this.log.push('no ' + m.op);
            return;
        }
        const l = n.layers.get(m.ref);
        if (m.op === 'layer') {
            if (l.fs === shaders.contour) this.log.push('layer');
            setTimeout(() => { const k = n.layers.get(m.ref); if (k && this.conns.get(c) === n) { k.state = 'shown'; this.look(); c._event({ ev: 'layer', ref: m.ref, state: 'shown', reason: '' }); this.look(); } }, DRAW_MS);
        } else if (m.op === 'set' && l) {
            ['x', 'y', 'w', 'h', 'z'].forEach((k) => { if (m[k] !== undefined) l[k] = m[k]; });
            if (m.visible !== undefined && l.visible !== (m.visible !== 0)) { l.visible = m.visible !== 0; if (this.over(n)) this.log.push(l.visible ? 'texts' : 'no texts'); }
        } else if (m.op === 'uniform' && l) l.u[m.name] = m.v.split(' ').map(Number);
        else if (m.op === 'drop') { if (l && l.fs === shaders.contour) this.log.push('drop'); n.layers.delete(m.ref); }
        else if (m.op === 'host' && m.into) {
            const can = this.flags.host_contour || 0;
            if (m.contour && !(can >= 1)) { this.broken('a contour sent to a service without host_contour'); m = Object.assign({}, m, { contour: '' }); }
            else if (m.contour_under && !(can >= 2)) { this.broken('a contour to lie under BMW\'s numbers sent to a service that knows no such one'); m = Object.assign({}, m, { contour_under: 0 }); }
            if (m.contour_filter !== undefined && this.flags.host_filter !== 1) this.broken('contour_filter sent to a service whose hello does not say host_filter 1');
            n.host = Object.assign({ live: n.host ? n.host.live : null }, { m });
            this.log.push('host ' + (!m.contour ? 'whole' : shown(m, MIDDLE[0], MIDDLE[1]) === 0 ? 'shut' : shown(m, PLATE[0][0], PLATE[0][1]) === 0 ? 'plate' : 'open'));
        } else if (m.op === 'unhost' && n.host) { n.host = null; this.log.push('unhost'); }
        this.look();
    }
    over(n) { return Array.from(n.layers.values()).some((l) => l.fs === shaders.contour); }
    /** After every message: the hosts' states, then the two rules. */
    look() {
        let into = '';
        this.conns.forEach((n, c) => {
            const m = n.host && n.host.m;
            if (!m) return;
            const live = Array.from(n.layers.values()).some((l) => l.target === m.into && l.visible && l.state === 'shown' && l.x < m.x + m.w && l.x + l.w > m.x && l.y < m.y + m.h && l.y + l.h > m.y);
            if (live) into = m.into;
            if (live !== n.host.live) { n.host.live = live; setImmediate(() => c._event({ ev: 'hosting', target: 'map', into: m.into, state: live ? 'live' : 'waiting', reason: live ? '' : 'no layer of the client is drawn over its rect', by: '' })); }
        });
        if (into !== this.last) { this.last = into; setImmediate(() => this.conns.forEach((n, c) => c._event({ ev: 'host', target: 'map', into, shown: into ? 1 : 0 }))); }
        const m = this.map();
        if (!m) return;
        if (!m.contour) { if (Array.from(this.conns.values()).some((n) => this.over(n))) this.broken('the map without its outline over BMW\'s own dials'); return; }
        if (this.edge === 'old') return;            // a layout of the user's own, made of an older theme
        const R = RULES[this.edge], most = (pts, k) => Math.max.apply(null, pts.map((p) => over(m, p[0], p[1])[k]));
        const edge = most(beside(0), 'cover'), tube = most(beside(TUBE), 'cover'), out = most(beside(SIDE), 'show');
        if (edge > R.edge || tube > R.tube) this.broken('the map on the glow (' + this.edge + ': at its edge ' + edge.toFixed(3) + ', in it ' + tube.toFixed(3) + ')');
        if (out > 0) this.broken('the map on BMW\'s scale (' + out.toFixed(3) + ')');
        if (R.faint) { const num = most([].concat.apply([], NUMBERS.map(corners)), 'show'); if (num > R.faint) this.broken('the map on BMW\'s numbers (' + num.toFixed(3) + ')'); return; }
        const least = (map) => Math.min.apply(null, NUMBERS.map((b) => { const p = inner(b); return reads(m, p[0], p[1], map); })), white = least(DAY), dark = least(DARK);
        if (white < R.white || dark < R.dark) this.broken('BMW\'s numbers can\'t be read (' + this.edge + ': ' + white.toFixed(1) + ' : 1 on a white map, ' + dark.toFixed(1) + ' : 1 on a dark one)');
    }
    /** The host drawn on the panel now, or null. */
    map() { let m = null; if (this.phone) this.conns.forEach((n) => { if (n.host && n.host.live && n.host.m.into === 'panel') m = n.host.m; }); return m; }
    layers(fn) { let out = []; this.conns.forEach((n) => { out = out.concat(Array.from(n.layers.values()).filter((l) => l.target === 'panel' && l.visible && l.state === 'shown' && (!fn || fn(l)))); }); return out; }
    at(x, y) { const m = this.map(); return m ? shown(m, x, y) : 0; }
    /** What the driver sees: is there a map, our texts, whether our see-through layer has anything to draw (its shader: the night's black by u_dim
     *  alone, the veil and the line only with u_on), the most of the map on the plate, how many layers of ours. */
    see() {
        const under = (l) => l.fs === shaders.contour, some = (l, k) => !!l.u[k] && l.u[k][0] > 0;
        return { map: this.at(MIDDLE[0], MIDDLE[1]) > 0.5, texts: this.layers((l) => !under(l)).length, ink: this.layers((l) => under(l) && (some(l, 'u_dim') || some(l, 'u_on'))).length,
            plate: Math.max.apply(null, PLATE.map((p) => this.at(p[0], p[1]))), layers: this.count() };
    }
    count() { let k = 0; this.conns.forEach((n) => n.layers.forEach((l) => { if (l.target === 'panel') k++; })); return k; }
}
let glass = null;
ClusterRender.prototype._open = function () {
    if (this.closed || this.sock) return;
    const sock = { closes: [], write() { return true; }, destroy() {}, end() {}, once() {}, removeAllListeners() {}, setNoDelay() {}, on() {} };
    this.sock = sock;
    this.connected = true;
    // what the client does when its socket closes (cluster_render_client.js _open)
    sock.closes.push(() => {
        const was = this.ready;
        this.sock = null; this.ready = false; this.connected = false;
        if (was) this.emit('disconnected');
        if (!this.closed) setTimeout(() => this._open(), 500);
    });
    const g = glass;
    setImmediate(() => { if (this.sock === sock) g.hello(this); });
};
ClusterRender.prototype._write = function (buf) {
    if (!this.connected || buf[4] !== 74) return;       // only the JSON messages
    glass.take(this, JSON.parse(buf.slice(5).toString('utf8')));
};

/* ---------------- a drive ---------------- */

/** The cluster's engine as main.js makes it, on a glass of its own. o: { flags, values, layout: a user's own stockmap.json }. */
async function drive(o) {
    o = o || {};
    const e = ENGINES.cluster, g = glass = new Glass(o);
    line = null;
    const store = new Store(APP_JSON.settings, Object.assign({ demo: 'off', holiday: 'off', c_hudLayout: 'stockmap', c_on: true, c_byMode: false, c_mapInTheme: true }, o.values || {}));
    const settings = new SettingsView(store, { prefix: 'c_', own: e.own, shared: SHARED_KEYS });
    const all = APP_JSON.config || {}, config = {};
    Object.keys(all).forEach((k) => { if (!ENGINES[k]) config[k] = all[k]; });
    Object.assign(config, all.cluster);
    const signals = fakeSignals(), logs = [], log = {};
    ['info', 'warn', 'error', 'debug'].forEach((l) => { log[l] = (...a) => logs.push(l + ' ' + a.join(' ')); });
    const dataDir = fs.mkdtempSync(path.join(TMP, 'data', 'e'));
    if (o.layout) { fs.mkdirSync(path.join(dataDir, 'layouts')); fs.writeFileSync(path.join(dataDir, 'layouts', 'stockmap.json'), J(o.layout)); }
    const h = new HudApp({ log, settings, signals, spec: Object.assign({}, APP_JSON, { id: e.hello, config }), dataDir, clock: null, runs: null });
    if (h.drive) h.drive.uptime = () => (now - NOON) / 1000 + 1000;
    const D = { h, g, store, signals, logs, kmh: null, line: true, plate: false, red: false, quiet: false, since: {} };
    const speed = () => { if (D.kmh === null) return; signals.feed(V2, 'statusCarSpeed2', { speedVehicleCentreOfGravity: Math.round(D.kmh / 0.015625) }); D.spokeAt = now; };
    const revs = () => { if (!D.quiet) signals.feed(CDS, 'statusEngineSpeed2', { actualValueRPMEngineCrankshaft: 1500 * 4 }); };
    let frames = 0, sayAt = -Infinity, feedAt = -Infinity;
    /** ms on, in steps of 20: the car's samples each 100 ms, the map engine's line each second; the rules after every step. */
    D.on = async (ms) => {
        for (let t = 0; t < ms; t += 20) {
            if (now - feedAt >= 100) { feedAt = now; revs(); speed(); }
            if (now - sayAt >= 1000 && D.line) { sayAt = now; D.say(); }
            await clock.tick(20);
            D.look();
        }
    };
    D.say = (over) => { line = { at: now, text: J(Object.assign({ app: 'waze-on-cluster', state: g.phone ? 'showing' : 'idle', target: 'map', cluster: 1, page: 'frame ' + (++frames) }, g.phone && g.map() ? { hosted: 1 } : null, over)) }; };
    D.look = () => {
        const s = g.see(), long = (k) => D[k] && now - D.since[k] > 150;
        if (h.activeName !== 'stockmap' && h.activeName !== 'off') return;
        // the phone's picture ending is told by a line of the map engine: 0.34 s; all else we know ourselves
        const going = !g.phone || !line;
        if (!going) D.wentAt = now;
        if (!s.map && !(going && now - D.wentAt <= 360)) {
            if (s.texts) g.broken('our texts on BMW\'s cluster without the map');
            if (s.ink) g.broken('our see-through layer darkens BMW\'s cluster without the map');
        }
        if (s.map && !(D.spokeAt !== undefined && now - D.spokeAt <= 1700)) g.broken('the map over BMW\'s speed, and no speed of ours known');
        if (s.map && long('red')) g.broken('the map stays under a collision warning');
        if (s.plate > 0.001 && (long('plate') || long('red'))) g.broken('the map on the place of BMW\'s message');
    };
    D.until = async (fn, max) => { const from = now; while (now - from < max && !fn()) await D.on(20); return fn() ? now - from : null; };
    D.cc = (n) => { if (!!n !== D.plate) { D.plate = !!n && n !== 275; D.since.plate = now; } signals.feed(KOMBI, 'statusMenuCCMessage', { numberCheckControlMessage1: n, numberCheckControlMessage2: 0, numberCheckControlMessage3: 0 }); };
    D.collision = (on) => { D.red = on; D.since.red = now; signals.feed(DDS, 'functionalLibraryData', { warnBrakeCoordinator: { modeWBK: on ? 2 : 0, symbolWBK: on ? 'COLLISION_WARNING_VEHICLE' : 'LDM_WBK_OFF' } }); };
    D.assist = (v) => { D.red = !!v; D.since.red = now; signals.feed(DDS, 'functionalLibraryData', Object.assign({ warnBrakeCoordinator: { modeWBK: 0, symbolWBK: 'LDM_WBK_OFF' } }, v)); };
    D.sun = (night) => { h._sunPlace = () => [44.8, 20.5]; h._sunNight = () => night; };
    D.own = () => g.layers((l) => l.fs === shaders.contour)[0];
    D.stop = () => { h.stop(); return g.bad; };
    D.shows = () => g.see().map;
    D.errors = () => logs.filter((l) => /^error /.test(l));
    h.start();
    await clock.tick(400);
    return D;
}
/** A drive with the map showing in the theme. */
async function showing(o) {
    const D = await drive(o);
    D.g.phone = true; D.kmh = 60;
    await D.until(D.shows, 12000);
    return D;
}
const whole = (s) => !s.map && !s.texts && !s.ink;                 // BMW's cluster as it is, over it an invisible layer at most
const nothing = (s) => whole(s) && s.layers === 0;       // not even that
const clean = (D) => !D.g.bad.length && !D.errors().length && !thrown.length;
const why = (D, more) => J([D.g.bad, D.errors().slice(0, 2), thrown.slice(0, 1), more]).slice(0, 700);

/**
 * Our words as they are now: { on: { id: { white, dark } }, at(x, y) }. at: how much of the map the veil of our own layer takes there (from its
 * uniforms, a second hand of shaders.js CONTOUR), black: the same of the night's black. on: each word's contrast (WCAG) on a map all white and
 * on a dark one: the pixels that were sent over that map with our layer on it, the lower of the two ways the cluster may lay us (lay()); the
 * middle of the ink against the ring 2 to 8 px round it, the tenth of the ring nearest to the ink's own light left out. By day the ink is dark.
 */
const VEIL = [28, 36, 48], PALE = [246, 248, 252];
function words(D) {
    const h = D.h, l = D.g.layers((q) => q.fs === shaders.contour)[0], u = l.u, s = u.u_shade || [], ex = (v) => Math.exp(-0.7 * v), m = D.g.map();
    const day = u.u_day[0] === 1, veil = day ? PALE : VEIL;
    const thin = (x, y) => over(m, x, y).cover;             // ours is as thin at the rim as the map is
    const at = (x, y) => {
        let light = 1;
        for (let i = 0; i + 3 < s.length; i += 4) if (s[i + 2] > 0) { const a = Math.pow((x - l.x - s[i]) * s[i + 2], 2), b = Math.pow((y - l.y - s[i + 1]) * s[i + 3], 2); light *= Math.pow(1 - ex(Math.hypot(a, b)), 2); }
        return u.u_dark[0] * (1 - light) * u.u_on[0] * thin(x, y);
    };
    const black = (x, y) => (u.u_dim ? u.u_dim[0] : 0) * thin(x, y);
    const put = (top, p) => ({ rgb: top.rgb.map((v, i) => v + (1 - top.a) * p.rgb[i]), a: top.a + (1 - top.a) * p.a });
    const on = {};
    h.widgets.forEach((x, id) => {
        const w = x.w, px = x.px;
        if (!w.shadow || !px) return;
        const room = 2 * w.shadow.r, W = w.type === 'nav' ? x.cv.w + 2 * room : w.w, H = px.length / 4 / W, ink = new Uint8Array(W * H), ring = [], inks = [];
        let top = day ? 255 : 0, n = 0;
        for (let i = 0; i < W * H; i++) if (px[i * 4 + 3] > 250) top = day ? Math.min(top, px[i * 4 + 1]) : Math.max(top, px[i * 4 + 1]);
        for (let i = 0; i < W * H; i++) if (px[i * 4 + 3] > 250 && (day ? px[i * 4 + 1] <= top + 4 : px[i * 4 + 1] >= top * 0.97)) { ink[i] = 1; n++; }
        if ((day ? top > 60 : top < 100) || n < 20) return;
        const near = (X, Y, r) => { for (let j = Math.max(0, Y - r); j <= Math.min(H - 1, Y + r); j++) for (let i = Math.max(0, X - r); i <= Math.min(W - 1, X + r); i++) if (ink[j * W + i]) return true; return false; };
        const seen = (i, map, straight) => {
            const X = i % W, Y = (i - X) / W, gx = w.x + (X + 0.5) * w.w / W, gy = w.y + (Y + 0.5) * w.h / H, a = px[i * 4 + 3] / 255, v = at(gx, gy), k = black(gx, gy);
            const p = put({ rgb: veil.map((c) => c * v), a: v }, put({ rgb: [0, 0, 0], a: k }, mapAt(m, gx, gy, map)));
            return lum(lay(put({ rgb: [0, 1, 2].map((c) => px[i * 4 + c] * a), a }, p), [0, 0, 0], straight));
        };
        for (let i = 0; i < W * H; i++) { const X = i % W, Y = (i - X) / W; if (ink[i]) inks.push(i); else if (near(X, Y, 8) && !near(X, Y, 2)) ring.push(i); }
        const got = (map) => Math.min.apply(null, [false, true].map((straight) => {
            const a = inks.map((i) => seen(i, map, straight)).sort((p, q) => p - q), b = ring.map((i) => seen(i, map, straight)).sort((p, q) => p - q);
            return day ? (b[Math.floor(b.length * 0.1)] + 0.05) / (a[a.length >> 1] + 0.05) : (a[a.length >> 1] + 0.05) / (b[Math.floor(b.length * 0.9)] + 0.05);
        }));
        on[id] = { white: got([255, 255, 255]), dark: got([60, 77, 99]) };
        // the halo ends inside its picture: no straight edge of it
        let rim = 0;
        for (let i = 0; i < W * H; i++) { const X = i % W, Y = (i - X) / W; if (X === 0 || Y === 0 || X === W - 1 || Y === H - 1) rim = Math.max(rim, px[i * 4 + 3]); }
        on[id].rim = rim;
    });
    return { on, at, black, day };
}

async function main() {
    /* ---------------- 1. an older cluster-render ---------------- */
    for (const f of [{ host_contour: undefined }, { host_contour: 0 }, { host_contour: 1 }, { host_contour: 2, host_layers: undefined }]) {
        const D = await showing({ flags: f }), s = D.g.see();
        ok(nothing(s) && D.h.activeName === 'off' && D.g.log.indexOf('layer') < 0 && !D.g.log.some((l) => /^host/.test(l)) && D.h.stock.trouble() === 'old' && clean(D),
            '1 a cluster-render whose hello says ' + J(f) + ': no layer, no host, BMW\'s own cluster; the page knows why', why(D, [s, D.g.log, D.h.activeName]));
        D.stop();
    }
    {
        // the client by itself: a host with a contour is kept, and sent only to a service that cuts it out
        const sent = [], c = new ClusterRender('x', 'none'), g = glass = new Glass({ flags: { host_contour: 0 } }), take = g.take;
        g.take = function (cl, m) { if (m.op === 'host') sent.push([this.flags.host_contour, !!m.contour, m.contour_holes]); return take.call(this, cl, m); };
        const o = { target: 'map', x: 100, y: 100, w: 400, h: 200, contour: '100,100 500,100 300,300', contour_feather: 20 };
        c.connect();
        await clock.tick(50);
        const kept = c.host('panel', o); await clock.tick(50);
        const old = sent.length;
        g.flags.host_contour = 1; g.cut(c); await clock.tick(1000);
        const now1 = sent.length;
        g.flags.host_contour = 0; g.cut(c); await clock.tick(1000);
        ok(kept && old === 0 && now1 === 1 && sent.length === 1 && J(sent[0]) === J([1, true, '']) && !g.bad.length, '1 the client: a contour never to a service without the flag, not on a reconnect either; with it, sent once connected', J([kept, old, now1, sent, g.bad]));
        // ... one that lies under the numbers only to a service that says 2
        const under = Object.assign({}, o, { contour_under: 100, contour_under_cover: 0.4, contour_under_light: 0.5 });
        g.flags.host_contour = 1; g.cut(c); await clock.tick(1000);
        c.host('panel', under); await clock.tick(50); const first = sent.length;
        g.flags.host_contour = 2; g.cut(c); await clock.tick(1000);
        ok(first === 2 && sent.length === 3 && sent[2][0] === 2 && !g.bad.length, '1 the client: a contour that lies under BMW\'s numbers only to a service that says 2; the plain one to one that says 1', J([first, sent, g.bad]));
        const band = c._hostMsg({ op: 'host', into: 'panel' }, under), none = c._hostMsg({ op: 'host', into: 'panel' }, o);
        ok(band.contour_under === 100 && band.contour_under_cover === 0.4 && band.contour_under_light === 0.5 && !Object.keys(none).some((k) => /under/.test(k)), '1 ... its three numbers go, and none of them without a band', J([band, none]));
        g.flags.host_contour = 0; g.cut(c); await clock.tick(1000);
        const plain = c._hostMsg({ op: 'host', into: 'panel' }, { target: 'map', x: 0, y: 0, w: 1920, h: 720 });
        const holes = c._hostMsg({ op: 'host', into: 'panel' }, { target: 'map', x: 0, y: 0, w: 1920, h: 720, contour_holes: '10,10,20,20' });
        ok(holes.contour_holes === '10,10,20,20' && c._mayHost(holes) === false && c._mayHost(plain) === true, '1 a host with holes alone: the same rule', J(holes));
        ok(!Object.keys(plain).some((k) => /contour/.test(k)), '1 a host without a contour goes as it did: no field more', J(plain));
        c.close();
    }

    /* ---------------- 2. nothing to show: no layer of ours at all (BMW's media block stays) ---------------- */
    {
        const D = await drive();
        await D.on(3000); const a = D.g.see();                       // no phone, no speed
        D.kmh = 50; await D.on(3000); const b = D.g.see();           // a speed, no phone
        const name = D.h.activeName; D.stop();
        const E = await drive(); E.g.phone = true; await E.on(4000); const c = E.g.see();      // a phone, no speed
        ok([a, b, c].every(nothing) && name === 'off' && E.h.activeName === 'off' && clean(D) && clean(E), '2 no phone, no speed, or neither: not one layer of ours on the panel', why(D, [a, b, c, name, E.h.activeName, E.g.bad, E.errors()]));
        E.kmh = 40; const t = await E.until(E.shows, 9000);
        ok(t !== null && t <= 5000 && clean(E), '2 the speed comes: the map up by itself', why(E, [t, E.g.see()]));
        // the map switched off in the themes
        E.store.set('c_mapInTheme', false); await E.on(400); const f = E.g.see();
        ok(nothing(f) && E.h.stock.trouble() === 'off' && clean(E), '2 «Карта в темах» off: BMW\'s own cluster, and the page knows why', why(E, f));
        E.stop();
        // the phone's map is there, but not for the cluster (Maps on cluster says so)
        const F = await drive(), say = F.say; F.g.phone = true; F.kmh = 40; F.say = () => say({ cluster: 0 });
        await F.on(5000); const s0 = F.g.see(); F.say = say; const t0 = await F.until(F.shows, 9000);
        ok(nothing(s0) && F.g.log.indexOf('layer') === F.g.log.lastIndexOf('layer') && t0 !== null && clean(F), '2 a map of the phone that is not meant for the cluster: no layer of ours; meant for it: the map', why(F, [s0, t0]));
        F.stop();
    }

    /* ---------------- 3. coming up and going: the order ---------------- */
    {
        const D = await showing(), g = D.g, texts = g.see().texts, up = g.log.slice();
        const first = (what) => up.indexOf(what);
        ok(up[0] === 'layer' && first('host shut') === 1 && up.indexOf('host open') > 1 && up.indexOf('texts') > up.indexOf('host open') && !up.some((l) => l === 'host whole') && clean(D),
            '3 up: our layer, then the host shut, open once the map is in it, our texts after it', why(D, up));
        ok(texts >= 1 && g.at(960, 380) === 1 && g.at(946, 540) > 0.95 && g.at(150, 200) === 0 && g.at(960, 60) === 0, '3 ... whole in the middle and round the phone\'s arrow, none outside', J([texts, g.at(960, 380), g.at(946, 540)]));
        const m = g.map(), k = m.w / m.src_w, arrow = [m.x + (PHONE.arrow[0] - m.src_x) * k, m.y + (PHONE.arrow[1] - m.src_y) * m.h / m.src_h];
        ok(Math.hypot(arrow[0] - PHONE.at[0], arrow[1] - PHONE.at[1]) < 2 && Math.abs(m.h / m.src_h / k - 1) < 0.003 && m.src_w * m.src_h <= 1088 * 336 * 1.08, '3 ... the phone\'s arrow where our words leave it room, the picture not stretched, and at most 8 % more of it sent than before 0.44.0', J([arrow, k, m.h / m.src_h, m.src_h]));
        g.log.length = 0;
        D.store.set('c_hudLayout', 'off'); await D.on(200);
        const down = g.log.slice();
        ok(down.indexOf('no texts') === 0 && down.indexOf('unhost') > 0 && down.indexOf('drop') > down.indexOf('unhost') && nothing(g.see()) && clean(D), '3 going: our texts, the host, then our layer; nothing of ours left', why(D, down));
        // the app stops: every connection ends, and nothing is sent on the way that would show the map
        const E = await showing(); E.h.stop(); E.g.look();
        ok(clean(E), '3 the app stops: no unmasked frame', why(E));
        D.stop();
    }

    /* ---------------- 4. the map lost ---------------- */
    {
        const D = await showing(), g = D.g, took = {}, back = {};
        const lose = async (what, off, on, max) => {
            if (!D.shows()) took['before ' + what] = 'no map';
            off(); took[what] = await D.until(() => whole(g.see()), 14000);
            await D.on(300); on(); back[what] = await D.until(D.shows, 12000);
            if (!(took[what] !== null && took[what] <= max)) took[what] = 'late ' + took[what];
        };
        await lose('the phone away (a line says so)', () => { g.phone = false; D.say(); }, () => { g.phone = true; D.say(); }, 340);
        await lose('the engine\'s file gone', () => { D.line = false; line = null; }, () => { D.line = true; }, 340);
        await lose('another app takes the map', () => { g.conns.forEach((n, c) => { if (n.host) c._event({ ev: 'hosting', target: 'map', into: 'panel', state: 'waiting', reason: 'another client', by: 'x' }); }); }, () => { g.conns.forEach((n, c) => { if (n.host) c._event({ ev: 'hosting', target: 'map', into: 'panel', state: 'live', reason: '', by: '' }); }); }, 40);
        ok(!J(took).match(/late|no map/) && Object.keys(back).every((k) => back[k] !== null) && clean(D), '4 the map lost: BMW\'s cluster whole within 0.34 s of the word, the map back by itself after', why(D, [took, back]));
        // for good: our layer goes too
        g.phone = false; D.say(); await D.on(9000); const held = g.count(); await D.on(2500);
        ok(held > 0 && nothing(g.see()) && D.h.activeName === 'off' && clean(D), '4 ... for 10 s: our layers gone as well', why(D, [held, g.see()]));
        g.phone = true; const t = await D.until(D.shows, 8000);
        ok(t !== null && clean(D), '4 ... and back with the phone', why(D, t));
        D.stop();
        // a map that is said to show and never comes into the theme: not tried without end
        const E = await drive(), G = E.g; G.phone = true; E.kmh = 30; E.say = () => { line = { at: now, text: J({ app: 'waze-on-cluster', state: 'showing', target: 'map', cluster: 1 }) }; };
        await E.on(75000);
        const tries = G.log.filter((l) => l === 'layer').length;
        ok(tries === 2 && clean(E) && whole(G.see()), '4 a map that never comes into the theme: given up after 10 s, tried again a minute later', why(E, [tries, G.log.slice(0, 12)]));
        E.stop();
    }

    /* ---------------- 5. the speed lost ---------------- */
    {
        const D = await showing(), g = D.g;
        const gone = async (what, quiet) => {
            const speed = D.kmh; D.kmh = null; D.quiet = quiet; const t = await D.until(() => whole(g.see()), 4000);
            await D.on(1000); D.kmh = speed; D.quiet = false; const from = now, b = await D.until(D.shows, 6000);
            ok(t !== null && t <= 1700 && b !== null && b >= 1400 && clean(D), '5 ' + what + ': the map gone with the last sample 1.7 s old, back 1.5 s after a new one', why(D, [t, b, now - from]));
        };
        await gone('the speed stops coming on the move, the revs come', false);
        await gone('nothing comes from the car any more, on the move', true);
        // standing, some cars send no speed: a map under a red light stays
        D.kmh = 0; await D.on(400); D.kmh = null; D.spokeAt = Infinity; await D.on(5000);
        ok(D.shows() && !D.g.bad.length, '5 standing, with no new sample: the map stays', why(D));
        // ... until the gear and the revs say that it drives
        D.spokeAt = now;
        D.signals.feed(VI, 'statusGearboxDrive', { statusActualGearDrive: 'G3', statusActualStageDrive: 'D' });
        const t = await D.until(() => whole(g.see()), 1000);
        ok(t !== null, '5 ... in third gear with a speed that stood at 0: it is no speed, no map', why(D, t));
        D.stop();
    }

    /* ---------------- 6. BMW's warnings ---------------- */
    {
        const D = await showing(), g = D.g;
        for (const alertsOn of [true, false]) {
            D.store.set('c_bmwAlerts', alertsOn); await D.until(D.shows, 8000);
            const tag = alertsOn ? '' : ' (the theme\'s own warnings switched off)';
            const rest = g.see().plate, layers = g.count(); g.log.length = 0;
            D.cc(40); const at0 = g.see();
            await D.on(4000); const during = g.see();
            D.cc(0); const from = now; await D.on(1300); const after = g.see(); const t = await D.until(() => g.see().plate > 0.05, 2000);
            ok(rest > 0.05 && at0.plate === 0 && at0.map && at0.texts && during.plate === 0 && during.map && after.plate === 0 && t !== null && now - from <= 1600 && g.count() === layers && g.log.indexOf('layer') < 0 && clean(D),
                '6 a Check Control message: its place clear in the same moment, the rest of the map stays, back 1.5 s after' + tag, why(D, [rest, at0, during, after, now - from]));
            D.collision(true); const c0 = g.see(); await D.on(1000); const c1 = g.see();
            D.collision(false); const f2 = now; await D.on(1300); const c2 = g.see(); const b = await D.until(D.shows, 2000);
            ok([c0, c1, c2].every(whole) && b !== null && now - f2 <= 1600 && g.log.indexOf('layer') < 0 && clean(D),
                '6 a collision warning: the map and our texts gone in the same moment, back 1.5 s after' + tag, why(D, [c0, c1, c2, now - f2]));
        }
        // every red warning of BMW's assistants, not a collision alone
        const kinds = { 'hands on the wheel': { trafficJamAssist: { steeringWheel: 8 } }, 'evading': { trafficJamAssist: { staESA: 'LDM_ESA_WARNING_ON' } }, 'take over': { ldmSymColor: 'LDM_CRITICAL' } }, seen = {};
        for (const k of Object.keys(kinds)) { D.assist(kinds[k]); const s = g.see(); await D.on(600); seen[k] = whole(s) && whole(g.see()); D.assist(null); seen[k] = seen[k] && (await D.until(D.shows, 3000)) !== null; }
        ok(Object.keys(kinds).every((k) => seen[k]) && clean(D), '6 a red warning of an assistant (' + Object.keys(kinds).join(', ') + '): the same', why(D, seen));
        // at night the map has our black on it (the setting's 60 %): it goes with the map, and it is cut out at the message as the map is
        D.sun(true); D.store.set('c_mapNight', 60); await D.until(D.shows, 8000); await D.on(62000);
        const dim = () => { const l = D.own(); return l.u.u_dim[0]; }, cut = () => { const l = D.own(), c = l.u.u_cut; return [0, 4].filter((i) => c[i + 2] > 0).map((i) => [c[i] + l.x, c[i + 1] + l.y, c[i + 2], c[i + 3]].join(',')).join(' ') + ' soft ' + l.u.u_soft[2]; };
        const holes = () => { const m = g.map(); return m.contour_holes + ' soft ' + m.contour_hole_feather; }, END = UNDER.foot.join(','), SOFT = ' soft ' + UNDER.holeFeather;
        const d0 = [dim(), cut(), holes()];
        D.cc(40); await D.on(200); const d1 = [dim(), cut(), holes()]; D.cc(0); await D.on(2000); const d2 = [dim(), cut(), holes()];
        D.collision(true); const d3 = [dim(), D.own().u.u_on[0]]; await D.on(400); D.collision(false); await D.until(D.shows, 3000);
        const kmh = D.kmh; D.kmh = null; await D.until(() => !D.shows(), 4000); const d4 = [dim(), D.own().u.u_on[0]]; D.kmh = kmh; await D.until(D.shows, 6000);
        ok([d0, d1, d2].every((d) => d[0] === 0.4 && d[1] === d[2]) && d0[1] === END + SOFT && d1[1] === END + ' ' + UNDER.plate.join(',') + SOFT && d2[1] === d0[1] && J([d3, d4]) === J([[0, 0], [0, 0]]) && dim() === 0.4 && clean(D),
            '6 at night, the map at 60 %: our black goes in the same moment as the map (a collision warning, the speed lost), and is cut out where the map is, at its end at the bottom and at a message', why(D, [d0, d1, d2, d3, d4, dim()]));
        D.store.set('c_mapNight', 100); await D.until(D.shows, 8000);
        // a message that stands for hours without a plate (the seat belt's 275) keeps the map; one more beside it does not
        D.cc(275); await D.on(400); const belt0 = g.see().plate, b2 = await D.until(() => g.see().plate > 0.05, 20000);
        ok(belt0 === 0 && b2 !== null && clean(D), '6 a lasting message (275): its place clear while BMW shows it, then the map as it was, with the message still listed', why(D, [belt0, b2]));
        // a message while the map is not up yet: it comes up with the place clear
        D.cc(40); D.store.set('c_stockMusic', false); await D.on(20); const b = await D.until(D.shows, 8000);
        ok(b !== null && g.see().plate === 0 && clean(D), '6 the theme made again under a message: up with its place clear', why(D, g.see()));
        D.stop();
    }

    /* ---------------- 7. refused, gone ---------------- */
    {
        const D = await drive(), g = D.g; g.refuse = (m) => (m.op === 'host' ? 'contour: not supported here' : null);
        g.phone = true; D.kmh = 60; await D.on(6000);
        const hosts = g.log.filter((l) => l === 'no host').length;
        ok(hosts === 1 && nothing(g.see()) && D.h.stock.trouble() === 'refused' && D.h.activeName === 'off' && clean(D), '7 the mask refused: asked once, no layer of ours, the page knows', why(D, [hosts, g.see(), D.h.stock.trouble()]));
        D.stop();
        // refused later, while the map shows (the plate's hole): the host in force would stay as it was, so it ends
        const E = await showing(); E.g.refuse = (m) => (m.op === 'host' && m.contour_holes ? 'contour_holes: bad' : null);
        E.collision(true); await E.on(200); const s = E.g.see();
        ok(whole(s) && E.g.log.indexOf('unhost') > 0 && clean(E), '7 ... while it shows (a hole refused): the host ended, BMW\'s cluster whole', why(E, [s, E.g.log.slice(-4)]));
        E.stop();
        for (const no of [['a message\'s place', (m) => m.contour_holes.indexOf(UNDER.plate.join(',')) >= 0], ['the open map', (m) => m.contour_holes === UNDER.foot.join(',')]]) {
            const R = no[0] === 'the open map' ? await drive() : await showing(), g2 = R.g; g2.refuse = (m) => (m.op === 'host' && no[1](m) ? 'contour_holes: bad' : null);
            g2.phone = true; R.kmh = 60; if (no[0] !== 'the open map') R.cc(40);
            await R.on(6000); const r = g2.see();
            ok(nothing(r) && g2.log.filter((l) => l === 'no host').length === 1 && g2.log.indexOf('unhost') > 0 && R.h.stock.trouble() === 'refused' && !R.errors().length && !thrown.length, '7 ... a later host refused, ' + no[0] + ': heard as the first one is, BMW\'s cluster whole, the page knows', why(R, [r, g2.log.slice(-6)]));
            R.stop();
        }
        const F = await drive(); F.g.refuse = (m) => (m.op === 'layer' && m.fs === shaders.contour ? 'the shader does not compile' : null);
        F.g.phone = true; F.kmh = 60; await F.on(4000);
        ok(whole(F.g.see()) && !F.g.log.some((l) => /^host/.test(l)) && !F.g.bad.length, '7 our layer refused: no host is sent, nothing shows', why(F, F.g.log));
        F.stop();
        // cluster-render restarts, also as an older one
        const G = await showing(), H = G.g; H.log.length = 0;
        Array.from(H.conns.keys()).forEach((c) => H.cut(c)); const at = H.see();
        const t = await G.until(G.shows, 12000);
        ok(whole(at) && t !== null && H.log.indexOf('host shut') > H.log.indexOf('layer') && H.log.indexOf('host whole') < 0 && clean(G), '7 cluster-render gone and back: the same order again', why(G, [at, t, H.log]));
        H.flags.host_contour = 1; Array.from(H.conns.keys()).forEach((c) => H.cut(c)); H.log.length = 0; await G.on(5000);
        ok(nothing(H.see()) && !H.log.some((l) => /^host/.test(l)) && clean(G), '7 ... back as an older one: BMW\'s own cluster, no host', why(G, [H.see(), H.log]));
        H.flags.host_contour = 2; Array.from(H.conns.keys()).forEach((c) => H.cut(c)); const u = await G.until(G.shows, 12000);
        ok(u !== null && clean(G), '7 ... updated: the map again', why(G, u));
        G.stop();
    }

    /* ---------------- 8. «Край карты» ---------------- */
    {
        const D = await showing(); D.sun(false); await D.on(62000);        // by day: the phone's map is white
        const g = D.g, at = {}, row = [172, 410], n = g.count(), EDGES = ['near', 'as', 'far', 'clear'], shapes = [];
        g.log.length = 0;
        // the uniforms of our own layer say the host's shape: the corners' radius and feather, the band
        const same = () => { const u = g.layers((l) => l.fs === shaders.contour)[0].u, m = g.map(); return u.u_soft[0] === m.contour_round && u.u_soft[1] === m.contour_feather && (m.contour_under ? u.u_band[0] === m.contour_under && u.u_band[1] === m.contour_under_cover : u.u_band[1] === 1); };
        for (const edge of ['near', 'as', 'far', 'clear', 'as']) {
            g.edge = null; D.store.set('c_stockEdge', edge); await D.on(60); g.edge = edge; g.look();
            at[edge] = [g.at(row[0], row[1]), D.shows(), same()]; shapes.push([edge, g.map()]);
        }
        ok(at.near[0] > at.as[0] && at.as[0] > at.far[0] && at.clear[0] === 0 && EDGES.every((k) => at[k][1] && at[k][2]) && g.log.filter((l) => l !== 'host open').length === 0 && g.count() === n && clean(D),
            '8 the edge by the setting: under the numbers, a little wider, a little narrower, up to the numbers; our own layer goes with it, none made, the map never gone', why(D, [at, g.log]));
        // the owner's word: nothing black round the map. NEAR px inside the glow all of the map's colour is there, on a white map no darker than on photos of such a car
        const NEAR = 8, GREY = 50, by = shapes[1][1], rim = beside(-NEAR), white = (p, straight) => lay(mapAt(by, p[0], p[1], DAY), [0, 0, 0], straight)[0];
        const there = Math.min.apply(null, rim.map((p) => shown(by, p[0], p[1]))), added = Math.min.apply(null, rim.map((p) => white(p, false))), once = Math.min.apply(null, rim.map((p) => white(p, true)));
        ok(there >= 0.95 && added >= 100 && once >= GREY, '8 no black between the map and the glow: ' + NEAR + ' px inside its edge the map is there (' + there.toFixed(2) + '), a white one ' + added.toFixed(0) + ' or ' + once.toFixed(0) + ' of 255', J([there, added, once]));
        // from there on it only gets brighter, and is all there where the band ends
        const down = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => k * 20).every((d) => [false, true].every((w) => beside(-NEAR - d).every((p, i) => white(beside(-NEAR - d - 20)[i], w) >= white(p, w) - 0.5)));
        ok(down && white(MIDDLE, false) === 255 && white(MIDDLE, true) === 255 && over(by, SIGN[0], SIGN[1]).cover <= 0.25, '8 ... and only brighter further in: no dark ring; the digits of BMW\'s road sign are not under it', J([down, over(by, SIGN[0], SIGN[1])]));
        D.stop();
        const shape = (k) => (k === 'clear' ? UNDER.clear : UNDER), pts = (k, out) => StockMap.grow(shape(k).outline, StockMap.EDGE[k] + (out || 0));
        ok(J(Object.keys(StockMap.EDGE).sort()) === J(EDGES.slice().sort()) && EDGES.every((k) => { const p = pts(k); return p.length === shape(k).outline.length && StockMap.convex(p) && p.every((q) => q.every(Number.isInteger) && q[0] >= UNDER.x - 4 && q[0] <= UNDER.x + UNDER.w + 4 && q[1] >= UNDER.y - 4 && q[1] <= (k === 'clear' ? UNDER.y + UNDER.h + 2 : 720)); }),
            '8 every edge: still convex, whole px, inside the picture that is sent but at the bottom, where a hole ends the map', J(EDGES.map((k) => pts(k))).slice(0, 400));
        // a car's picture of the dials so far elsewhere is the outline as far out: the glow keeps more than half of its light, the numbers can be told
        const elsewhere = (k) => Object.assign({}, shapes.find((q) => q[0] === k)[1], { x: 0, y: 0, w: 1920, h: 720, contour: pts(k, ELSEWHERE).map((p) => p.join(',')).join(' ') });
        const lit = {}, told = {}; EDGES.forEach((k) => { const m = elsewhere(k); lit[k] = Math.max.apply(null, beside(0).map((p) => over(m, p[0], p[1]).cover)); told[k] = Math.min.apply(null, NUMBERS.map((b) => { const p = inner(b); return reads(m, p[0], p[1], DAY); })); });
        ok(lit.as <= 0.5 && lit.far <= 0.45 && lit.clear <= 0.02 && told.as >= 2.4 && told.far >= 2.8 && told.clear >= 10, '8 the dials ' + ELSEWHERE + ' px elsewhere: of the glow\'s light at most ' + lit.as.toFixed(2) + ' taken, BMW\'s numbers ' + told.as.toFixed(1) + ' : 1 at least; "up to the numbers" touches neither', J([lit, told]));
        // the shape said twice (the message, our own module) is the same one
        let off = 0;
        [['as'], ['clear'], ['as', true], ['clear', true]].forEach((say) => {
            const k = say[0], rest = say[1], q = shape(k), thin = q.under ? q.cover[0] : undefined, c = { points: q.outline, round: q.round, feather: q.feather, under: q.under, cover: thin, light: q.light, holes: [UNDER.plate], holeFeather: UNDER.holeFeather };
            const m = { x: UNDER.x, y: UNDER.y, w: UNDER.w, h: UNDER.h, contour: q.outline.map((p) => p.join(',')).join(' '), contour_round: q.round, contour_feather: q.feather, contour_holes: UNDER.plate.join(','), contour_hole_feather: c.holeFeather };
            if (q.under) Object.assign(m, { contour_under: q.under, contour_under_cover: thin, contour_under_light: q.light });
            if (rest) { c.holes = [UNDER.foot]; m.contour_holes = UNDER.foot.join(','); }
            for (let x = 120; x < 1800; x += 23) for (let y = 78; y < UNDER.y + UNDER.h; y += 13) { const a = over(m, x, y), b = StockMap.laid(c, x, y); off = Math.max(off, Math.abs(a.show - b.show), Math.abs(a.cover - b.cover), a.show ? Math.abs(a.light - b.light) : 0); }
        });
        ok(off < 1e-6, '8 our module and the message say one shape', off);
    }

    /* ---------------- 9. from and to other themes ---------------- */
    {
        for (const other of ['bigmap', 'gt3', 'ribbon']) {
            const D = await showing({ values: { c_hudLayout: other } }), g = D.g;
            await D.on(3000);
            const had = !!g.map();
            g.log.length = 0;
            D.store.set('c_hudLayout', 'stockmap'); const t = await D.until(() => D.h.activeName === 'stockmap' && D.shows(), 12000), up = g.log.slice();
            await D.on(500);
            D.store.set('c_hudLayout', other); await D.on(4000);
            const m = g.map();
            ok(t !== null && had === (other !== 'ribbon') && (!had || up.indexOf('unhost') >= 0 && up.indexOf('unhost') < up.indexOf('layer')) && (!had || (m && !m.contour)) && !D.h.widgets.has('under') && clean(D),
                '9 ' + other + ' to BMW + map and back: the old window ended before our layer is made; ' + other + '\'s window as it was', why(D, [had, t, up, m]));
            D.stop();
        }
        // the same holiday and night give another theme with a map both of them: its light string and its black over the map
        const xmas = { c_nightDim: 'auto', c_mapNight: 60, holiday: 'xmas' }, extra = (D) => Array.from(D.h.widgets.keys()).filter((k) => /^(garland|map_dim)/.test(k)).map((k) => k.replace(/_\d+$/, '')).filter((k, i, l) => l.indexOf(k) === i).sort();
        const E = await drive({ values: Object.assign({ c_hudLayout: 'gt3' }, xmas) }); E.g.phone = true; E.kmh = 60; await E.on(5000); const has = extra(E); E.stop();
        const D = await showing({ values: xmas });
        ok(J(has) === J(['garland', 'map_dim']) && D.shows() && !extra(D).length && D.g.layers((l) => l.w >= 1900).length === 0 && clean(D), '9 no layer across BMW\'s dials: the night\'s black lies in the outline, no light string (GT3 has both)', why(D, [has, Array.from(D.h.widgets.keys())]));
        D.stop();
    }

    /* ---------------- 10. the layout ---------------- */
    {
        const py = spawnSync('python3', [path.join(HERE, 'design', 'make_stockmap.py'), '--check'], { encoding: 'utf8', env: Object.assign({}, process.env, { PYTHONDONTWRITEBYTECODE: '1' }) });
        if (py.error) console.log('skip 10 design/make_stockmap.py: no python3');
        else ok(py.status === 0, '10 stockmap.json is what design/make_stockmap.py makes, and its outline stays clear of BMW\'s own', (py.stdout + py.stderr).trim().slice(-300));
        const bad = {
            'an outline with a dent': (w) => { w.outline = [[200, 200], [900, 400], [1700, 200], [1700, 600], [200, 600]]; }, 'two corners': (w) => { w.outline = [[200, 200], [900, 400]]; },
            '17 corners': (w) => { w.outline = Array.from({ length: 17 }, (q, i) => [Math.round(960 + 600 * Math.cos(i * 0.3696)), Math.round(360 + 200 * Math.sin(i * 0.3696))]); }, 'a corner off the panel': (w) => { w.outline = [[-20, 200], [1700, 200], [900, 600]]; },
            'a feather of 300': (w) => { w.feather = 300; }, 'no feather': (w) => { delete w.feather; }, 'corners rounder than a side is long': (w) => { w.round = 160; }, 'a plate of three numbers': (w) => { w.plate = [1, 2, 3]; },
            'words on three sides': (w) => { w.shades = [[], [], []]; }, 'a shade over black': (w) => { w.shade = [1.2, 0.7]; }, 'a shade without its place': (w) => { w.shades = [[{ showWhen: 'media' }]]; },
            'a band of 300': (w) => { w.under = 300; }, 'a cover of 2': (w) => { w.cover = [0.4, 2]; }, 'one cover for day and night': (w) => { w.cover = 0.4; }, 'no light': (w) => { delete w.light; }, 'no other shape': (w) => { delete w.clear; },
            'an end at the bottom of three numbers': (w) => { w.foot = [260, 610, 1400]; }, 'one with no height': (w) => { w.foot[3] = 0; }, 'one half a pixel off': (w) => { w.foot[1] = 610.5; },
            'a dent in the other shape': (w) => { w.clear.outline = [[200, 200], [900, 400], [1700, 200], [1700, 600], [200, 600]]; },
        };
        const dir = fs.mkdtempSync(path.join(TMP, 'data', 'l')); fs.mkdirSync(path.join(dir, 'layouts'));
        const got = Object.keys(bad).filter((k) => {
            const l = JSON.parse(J(LAYOUT)); bad[k](l.widgets.find((w) => w.type === 'contour'));
            fs.writeFileSync(path.join(dir, 'layouts', 'stockmap.json'), J(l));
            const made = new Layouts(dir, { info() {}, warn() {}, error() {}, debug() {} }, 'panel');
            try { made.load('stockmap'); return true; } catch (e) { return !/outline|feather|plate|foot|shade|under|cover|light|clear/i.test(e.message); }
        });
        ok(!got.length, '10 a layout cluster-render would refuse is refused here, by name', J(got));
        // one a user made of the 0.41.0 to 0.43.0 theme: no hole that ends the map, the old outline, the old part of the phone's picture
        const old = JSON.parse(J(LAYOUT)), u = old.widgets.find((w) => w.type === 'contour');
        delete u.foot;
        Object.assign(u, { y: 125, h: 525, hole: [110, 125, 1700, 525], holePart: [0, 94, 1088, 336], round: 30, under: 120, light: 0.44, plate: [690, 599, 610, 121],
            outline: [[760, 129], [443, 156], [318, 191], [251, 233], [118, 363], [202, 491], [301, 607], [760, 631], [1160, 631], [1619, 607], [1718, 491], [1802, 363], [1669, 233], [1602, 191], [1477, 156], [1160, 129]] });
        const O = await showing({ layout: old }), t = O.shows(), m0 = O.g.map() || {}; O.cc(40); await O.on(100); const m1 = O.g.map() || {};
        ok(t && m0.contour_holes === '' && m1.contour_holes === '690,599,610,121' && m1.contour_hole_feather === 14 && m0.src_y === 94 && clean(O), '10 a layout of a user made of the old theme still loads and is drawn as it was, with nothing cut out but a message\'s place', why(O, [t, m0, m1.contour_holes]));
        O.stop();
        // the words stand on the map, clear of BMW's numbers, of the phone's arrow and of one another
        const box = (w) => { const p = w.shadow ? 2 * w.shadow.r : 0; return [w.x + p, w.y + p, w.x + w.w - p, w.y + w.h - p]; }, hit = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
        const words = LAYOUT.widgets.filter((w) => w.type !== 'contour' && w.type !== 'camglow'), arrow = [896, 478, 996, 568], c = { points: UNDER.clear.outline, round: UNDER.clear.round, feather: UNDER.clear.feather };      // the smaller of the two shapes
        const on = words.filter((w) => NUMBERS.concat([arrow]).some((b) => hit(box(w), b))).map((w) => w.id);
        const pairs = []; words.forEach((a, i) => words.slice(i + 1).forEach((b) => { if (hit(box(a), box(b))) pairs.push(a.id + '+' + b.id); }));
        const faint = words.filter((w) => { const b = box(w); return StockMap.shows(c, (b[0] + b[2]) / 2, (b[1] + b[3]) / 2) < (w.type === 'text' ? 0.9 : 0.6); }).map((w) => w.id);
        ok(!on.length && !pairs.length && !faint.length, '10 our words: none on BMW\'s numbers or the phone\'s arrow, none on another, each on the map', J([on, pairs, faint]));
    }

    /* ---------------- 11. white words, and a phone's map that is white by day ---------------- */
    for (const sky of ['by day', 'by night', 'with the time not known']) {
        const D = await drive(), night = sky === 'by night', day = sky === 'by day';
        D.h._sunPlace = () => (day || night ? [44.8, 20.5] : null);
        D.h._sunNight = () => night;
        D.g.phone = true; D.kmh = 88;
        const said = { turn: 'right', turn_exit_deg: 0, turn_dist: '400 m', turn_src: 'carplay', turn_age_ms: 300 }, say = D.say;
        D.say = () => say(said);
        const was = D.h._resolve;
        D.h._mediaOn = () => !!D.song;
        D.h._resolve = function (t) { return /mediaTitle/.test(t) ? D.song[0] : /mediaArtist/.test(t) ? D.song[1] : was.call(this, t); };
        await D.until(D.shows, 12000); await D.on(3000);
        const none = words(D);
        const seen = {};
        for (const t of [['Дорога на юг', 'Ночной экспресс'], ['Очень длинное название песни', 'Ансамбль песни и пляски'], ['Ї', 'Я']]) { D.song = t; await D.on(1500); seen[t[0].slice(0, 5)] = words(D); }
        const all = [none].concat(Object.keys(seen).map((k) => seen[k])), low = [];
        all.forEach((q) => Object.keys(q.on).forEach((id) => { const need = id === 'speed' ? 3 : 4.5, w = q.on[id]; if (!(w.white >= need && w.dark >= need && w.rim === 0)) low.push([id, w]); }));
        const ids = ['speed', 'speed_unit', 'nav'];
        ok(none.day === day && ids.every((id) => none.on[id]) && !none.on.song && ['song', 'artist'].every((id) => all.slice(1).every((q) => q.on[id])) && !low.length && clean(D),
            '11 ' + sky + ': ' + (day ? 'dark words, ' : 'white words, ') + 'every one at least 4.5 : 1 (the speed 3 : 1) on a white map and on a dark one, a tenth of what is round it left out, its halo whole: least '
            + Math.min.apply(null, [].concat.apply([], all.map((q) => Object.keys(q.on).filter((id) => id !== 'speed').map((id) => Math.min(q.on[id].white, q.on[id].dark))))).toFixed(1), why(D, [low, none]));
        // ... with nothing to see where there is no word: no shade on the right without a song, nowhere a step
        const left = none.at(456, 400), right = none.at(1470, 450), sung = seen['Дорог'].at(1470, 450);
        let step = 0; for (let x = 160; x < 1760; x += 4) for (let y = 150; y < 640; y += 4) step = Math.max(step, Math.abs(seen['Дорог'].at(x + 4, y) - seen['Дорог'].at(x, y)), Math.abs(seen['Дорог'].at(x, y + 4) - seen['Дорог'].at(x, y)));
        const rims = Math.max.apply(null, beside(-8).map((p) => seen['Дорог'].at(p[0], p[1])));
        ok((day ? left === 0 && sung === 0 : left > 0.4 && sung > 0.4) && right < 0.02 && step < 0.07 && none.at(960, 380) < 0.02 && none.at(960, 520) < 0.02 && rims < 0.2 && none.black(960, 380) === 0,
            '11 ... ' + (day ? 'no veil at all' : 'the veil is there with its words alone') + ', has no edge (4 px on: at most ' + (step * 100).toFixed(1) + ' % more of it), none in the middle and at the phone\'s arrow, little at the rim (' + rims.toFixed(2) + ')', J([left, right, sung, step, none.at(960, 380), rims]));
        if (day) {
            // the sun goes down on the move: the words turn white where they are, no layer is made anew, the map stays
            const band = () => { const u = D.own().u.u_band, m = D.g.map(); return u[0] === m.contour_under && u[1] === m.contour_under_cover ? u[1] : null; }, noon = band();
            D.g.log.length = 0; D.h._sunNight = () => true;
            await D.on(62000);
            const then = words(D), dusk = band();
            ok(then.day === false && Object.keys(then.on).length >= 5 && Object.keys(then.on).every((id) => then.on[id].white >= (id === 'speed' ? 3 : 4.5)) && J(D.g.log) === J(['host open']) && J([noon, dusk]) === J(UNDER.cover) && dusk < noon && clean(D),
                '11 ... sunset on the move: within a minute the words are white, the veil is there and the map takes less of BMW\'s numbers (' + noon + ', then ' + dusk + '), with no layer made anew and no gap in the map', why(D, [then, D.g.log, noon, dusk]));
        }
        D.stop();
    }

    /* ---------------- 12. what BMW draws under the map: its own map, the lettering at the top, the bottom row ---------------- */
    {
        const D = await showing(), g = D.g, through = (m, pts) => Math.max.apply(null, pts.map((p) => 1 - over(m, p[0], p[1]).cover)), seen = {}, ends = {}, reach = {};
        for (const night of [false, true]) {
            D.sun(night); await D.on(62000);
            for (const edge of ['near', 'as', 'far']) {
                g.edge = null; D.store.set('c_stockEdge', edge); await D.on(60); g.edge = edge; g.look();
                const rest = g.map(); D.cc(40); await D.on(100); const busy = g.map(); D.cc(0); await D.until(() => D.shows() && g.map().contour_holes === rest.contour_holes, 4000);
                seen[edge + (night ? ' night' : ' day')] = [through(rest, OWN.arrow), through(rest, OWN.streets)];
                const row = (LETTERS[1] + LETTERS[3]) / 2, xs = [LETTERS[0], (LETTERS[0] + LETTERS[2]) / 2, LETTERS[2]];
                ends[edge + (night ? ' night' : ' day')] = Math.min.apply(null, [].concat.apply([], [rest, busy].map((m) => [].concat.apply([], xs.map((x) => [reads(m, x, row, DAY), reads(m, x, row, DARK)])))));
                // how far down the map goes in the middle, and what is there of it on BMW's bottom row, also if the hole were not there: the picture itself ends above it
                let y = 560; while (y < 720 && shown(rest, 960, y) >= 0.5) y++;
                const low = []; for (let x = 300; x <= 1620; x += 40) low.push([x, OWN.line + StockMap.EDGE[edge]], [x, 640]);
                reach[edge] = [y, Math.max.apply(null, low.map((p) => shown(rest, p[0], p[1]))), rest.y + rest.h, JSON.stringify(rest.contour_holes.split(',').map(Number)) === J([UNDER.foot[0], UNDER.foot[1] + StockMap.EDGE[edge], UNDER.foot[2], UNDER.foot[3]])];
            }
        }
        const most = (k, i) => Math.max.apply(null, Object.keys(seen).filter((q) => q.split(' ')[0] === k).map((q) => seen[q][i]));
        ok(most('as', 0) <= 0.08 && most('as', 1) <= 0.3 && most('near', 0) <= 0.08 && most('near', 1) <= 0.3 && most('far', 0) <= 0.12 && most('far', 1) <= 0.4 && clean(D),
            '12 BMW\'s own map, where the cluster shows it under ours: of its arrow, beside the phone\'s, at most ' + (most('as', 0) * 100).toFixed(0) + ' % is seen, of its streets below ' + (most('as', 1) * 100).toFixed(0) + ' %', why(D, seen));
        const least = Math.min.apply(null, Object.keys(ends).map((k) => ends[k]));
        ok(least >= 3.5, '12 a car\'s lettering at the top stands on the map as BMW\'s numbers do: ' + least.toFixed(1) + ' : 1 at least, on a white map and a dark one, with a message up as well', J(ends));
        ok(reach.near[0] > reach.as[0] && reach.as[0] > reach.far[0] && reach.as[0] >= 600 && ['near', 'as', 'far'].every((k) => reach[k][1] === 0 && reach[k][2] <= 630 && reach[k][3]),
            '12 the map ends at y ' + reach.as[0] + ' in the middle, with the setting a little lower or higher; nothing of it on BMW\'s bottom row, and the picture that is sent ends above that by itself', J(reach));
        D.stop();
    }

    /* ---------------- 13. the map enlarged smoothly ---------------- */
    {
        const D = await showing(), g = D.g, sent = [], take = g.take;
        g.take = function (c, m) { if (m.op === 'host') sent.push(m); return take.call(this, c, m); };
        const first = g.map(), n = g.count(), but = (m) => { const o = Object.assign({}, m); delete o.contour_filter; return J(o); };
        g.log.length = 0;
        D.store.set('c_stockSmooth', false); const off = g.map(); await D.on(1000);
        D.store.set('c_stockSmooth', true); const on = g.map(); await D.on(1000);
        ok(first.contour_filter === 1 && !('contour_filter' in off) && on.contour_filter === 1 && sent.length === 2 && but(first) === but(off) && but(off) === but(on) && J(g.log) === J(['host open', 'host open']) && g.count() === n && clean(D),
            '13 «Сглаживать карту»: on by itself, off and on again in the same moment: one host each, all else in it the same, no layer made, the map never gone', why(D, [sent.length, first.contour_filter, off.contour_filter, on.contour_filter, g.log]));
        D.cc(40); await D.on(100); const plate = g.map().contour_filter; D.collision(true); await D.on(100); const shut = sent[sent.length - 1].contour_filter;
        ok(plate === 1 && shut === 1 && clean(D), '13 ... with a message and shut as well: the display changes its shaders for the switch alone', why(D, [plate, shut]));
        D.collision(false); D.cc(0); await D.until(D.shows, 4000);
        // the display does not take it (0), or the service knows nothing of it: the same host without the word, by itself after a reconnect as well
        for (const flag of [0, undefined, 1]) {
            g.flags.host_filter = flag; Array.from(g.conns.keys()).forEach((c) => g.cut(c)); sent.length = 0;
            const t = await D.until(D.shows, 12000), m = g.map() || {};
            ok(t !== null && sent.length > 0 && sent.every((q) => (flag === 1 ? q.contour_filter === 1 : !('contour_filter' in q))) && but(m) === but(first) && D.h.stock.fine === (flag === undefined ? null : flag === 1) && clean(D),
                '13 a hello with host_filter ' + flag + ': the map ' + (flag === 1 ? 'smooth' : 'as it was, the word not sent') + ', the page knows', why(D, [t, sent.length, m.contour_filter, D.h.stock.fine]));
        }
        D.stop();
        // the client by itself: the word is kept for a service that takes it, and says nothing without a contour
        const got = [], c = new ClusterRender('x', 'none'), G = glass = new Glass({ flags: { host_filter: undefined } }), was = G.take;
        G.take = function (cl, m) { if (m.op === 'host') got.push(m.contour_filter); return was.call(this, cl, m); };
        c.connect(); await clock.tick(50);
        c.host('panel', { target: 'map', x: 100, y: 100, w: 400, h: 200, contour: '100,100 500,100 300,300', contour_filter: 1 }); await clock.tick(50);
        G.flags.host_filter = 1; G.cut(c); await clock.tick(1000);
        G.flags.host_filter = 0; G.cut(c); await clock.tick(1000);
        const plain = c._hostMsg({ op: 'host', into: 'panel' }, { target: 'map', x: 0, y: 0, w: 1920, h: 720, contour_filter: 1 });
        ok(got.length === 3 && got[0] === undefined && got[1] === 1 && got[2] === undefined && !('contour_filter' in plain) && !G.bad.length, '13 the client: contour_filter to a service whose hello says host_filter 1 and to no other, the host itself to all', J([got, plain, G.bad]));
        c.close();
    }

    console.log(passed + ' ok, ' + failed + ' failed (' + (hr0()[0] - START) + ' s)');
    process.exit(failed ? 1 : 0);
}
if (require.main === module) main().catch((e) => { console.log('FAIL the check itself: ' + (e && e.stack || e)); process.exit(1); });
else module.exports = { drive, clock, clean, why, ok, words, contrast, lum, lay, mapAt, over, shaders, LAYOUT, UNDER, NUMBERS, SIGN, SHARED, KIT, APP, HERE, counts: () => ({ passed, failed }) };      // tools/cams_map_check.js

/* ---------------- --mutants: a safety rule broken on purpose, each in a copy ---------------- */

function mutants() {
    const S = 'shared/stock_map.js', C = 'shared/cluster_render_client.js', H = 'shared/hud.js', B = 'shared/bmw_alerts.js', L = 'apps/cat_clusters/panel/layouts/stockmap.json';
    // [what is broken, file, the text, what it becomes]
    const list = [
        ['the client sends a contour to any service', C, '_mayHost(m) { return m.contour === undefined || this.hostContour >= (m.contour_under === undefined ? 1 : 2); }', '_mayHost(m) { return true; }'],
        ['the client sends the band to a service that cuts out alone', C, '(m.contour_under === undefined ? 1 : 2)', '1'],
        ['the theme does not ask what the hello says', S, 'const able = c.hostLayers === true && c.hostContour >= 2;', 'const able = true;'],
        ['a cluster-render that cuts out alone is enough for the theme', S, 'c.hostContour >= 2;', 'c.hostContour >= 1;'],
        ['the host goes without its band', S, 'contour_under: s.under || 0, contour_under_cover: cover, contour_under_light: s.light,', ''],
        ['our own layer is as thick at the rim as inside', S, 's.under ? [s.under, this._cover(s)] : [0, 1]', '[0, 1]'],
        ['the map covers BMW\'s numbers', L, '"cover": [\n        0.42,\n        0.36', '"cover": [\n        0.8,\n        0.8'],
        ['a dark map takes as much of BMW\'s numbers as a white one', S, 's.cover[this.day ? 0 : 1]', 's.cover[0]'],
        ['the band stays as it was at sunset', S, "edge = this._edge() + ' ' + cover;", 'edge = this._edge();'],
        ['a white map as bright under BMW\'s numbers as elsewhere', L, '"light": 0.46', '"light": 1'],
        ['the map fades out before the glow: black round it', L, '"feather": 15,', '"feather": 60,'],
        ['a map darker at the rim than on the photos', L, '"light": 0.46', '"light": 0.2'],
        ['the map on the digits of the road sign', L, '"foot": [\n        260,\n        610,', '"foot": [\n        260,\n        624,'],
        ['the band lies along the bottom, over BMW\'s arrow', L, '760,\n          666\n        ],\n        [\n          1160,\n          666', '760,\n          642\n        ],\n        [\n          1160,\n          642'],
        ['a band so wide that BMW\'s own map is seen through it', L, '"under": 155', '"under": 200'],
        ['"up to the numbers" is the shape that lies under them', S, "return this._edge() === 'clear' ? this.w.clear : this.w;", 'return this.w;'],
        ['dark words by night too', S, '!h._sunNight() && this.w.day', 'this.w.day'],
        ['dark words while the time is not known', S, 'h._sunPlace() && !h._sunNight()', '!h._sunNight()'],
        ['dark words with their dark halo', H, 'this.camBlock.halo(day ? day.shadow : w.shadow, role) : day ? day.shadow : w.shadow)', 'this.camBlock.halo(w.shadow, role) : w.shadow)'],
        ['the words are not painted anew at sunset', H, "(day ? '|day' : '')", "''"],
        ['the halo of our words cut off', H, 'const haloRoom = (w) => (w.shadow ? 2 * w.shadow.r : 0);', 'const haloRoom = (w) => (w.shadow ? w.shadow.r : 0);'],
        ['our words without their halo', 'shared/hud_text.js', '(1 - Math.exp(-halo[i] / 12)) * o.a', '0'],
        ['the host goes without its outline', S, "contour: this._points().map((p) => p.join(',')).join(' '), ", ''],
        ['the host goes before our layer is drawn, open', S, 'const may = this.wanted && !this.no && this.up;', 'const may = this.wanted && !this.no; if (may && !this.up) { this._host(true, false); return; }'],
        ['the first host is open', S, 'holes = !open ? [[r.x, r.y, r.w, r.h]] : this._cuts(plate)', 'holes = !open && this.open ? [[r.x, r.y, r.w, r.h]] : this._cuts(plate)'],
        ['our texts stay when the map goes', S, 'if (why) this._show(false, why);', ''],
        ['our texts come before the map', S, "if (!why && this.sent) { this._shades(); this._show(true, ''); this.aliveAt = now; }", "if (this.wanted) { this._show(true, ''); this.aliveAt = now; }"],
        ['the map without a speed', S, ": !speed ? 'no speed'", ": false ? 'no speed'", [[S, 'bmw.red || (!speed && this.spoke)', 'bmw.red']]],
        ['a frozen speed counts as one', S, 'return !info || info.age < BLIND_MS ||', 'return true ||'],
        ['a collision warning is not looked at', B, 'red: !!this.assistOn', 'red: false'],
        ['a message of BMW is not looked at', B, 'plate: this.ccShow.length > 0 || this.listed.some((n) => LASTING.indexOf(n) < 0)', 'plate: false'],
        ['the messages follow the theme\'s own warnings setting', B, 'raised() { return {', 'raised() { if (!this.enabled()) return { plate: false, red: false }; return {'],
        ['the plate is cut beside its place', L, '"plate": [\n        690,\n        588,', '"plate": [\n        690,\n        630,'],
        ['the triangle beside BMW\'s message is under the map', L, '588,\n        610,', '588,\n        540,'],
        ['no pause after a warning', S, 'const BACK_MS = 1500;', 'const BACK_MS = 0;'],
        ['the host stays when the layers go', S, 'if (this.sent) this._unhost();\n        this._forget();', 'this._forget();'],
        ['a host kept from another theme stays', H, "if (this.hostKey !== StockMap.NAME) this._mapHost(null); this.stock.want(on); return;", 'this.stock.want(on); return;'],
        ['a refused mask is not heard', S, "if (op !== 'host' || !this.w || !this.x || ci !== this.x.ci || !this.sent) return;", 'return;'],
        ['after a lost connection the host is sent again by itself', S, "if (this.sent) this._unhost();\n        this.up = false; this.drawn = false;", ''],
        ['an outline over BMW\'s glow', L, '"outline": [\n        [\n          760,\n          79\n        ],\n        [\n          430,\n          107', '"outline": [\n        [\n          760,\n          66\n        ],\n        [\n          430,\n          94'],
        ['the words without the veil round them', S, "'u_dark', [dark]", "'u_dark', [0]"],
        ['the veil stays without its words', S, 'if (g.hug) {', 'if (false) {'],
        ['the edge "a little narrower" is a little wider', S, 'far: -12', 'far: 8'],
        ['our layers stay for good without a map', S, 'return this.w ? mono() - this.aliveAt < IDLE_MS : ', 'return this.w ? true : '],
        ['a map that is not meant for the cluster counts', S, ' && !(s.map && s.map.cluster === 0)', ''],
        ['the night\'s black stays on BMW\'s dials without the map', S, 'this.open ? this.h._mapNight() : 0', 'this.h._mapNight()'],
        ['the veil and the line stay on BMW\'s dials without the map', S, "'u_on', [on ? 1 : 0]", "'u_on', [1]"],
        ['the night\'s black lies on BMW\'s message', S, 'this._cut(plate);\n', 'this._cut(false);\n'],
        ['the night\'s black ends as with a knife where the map ends softly', S, '[s.round, s.feather, w.holeFeather || 0]', '[s.round, s.feather, 0]'],
        ['the map runs on over BMW\'s bottom row', S, 'EDGE[this._edge()], f[2], f[3]]] : [];', 'EDGE[this._edge()], f[2], f[3]]].slice(1) : [];'],
        ['the map runs on over BMW\'s bottom row while a message is up', S, 'holes.concat([w.plate])', '[w.plate]'],
        ['the map\'s end stays where it is when the setting moves the outline', S, 'f[1] + EDGE[this._edge()]', 'f[1]'],
        ['the phone\'s picture is taken 32 px too low', L, '"holePart": [\n        0,\n        62,', '"holePart": [\n        0,\n        94,'],
        ['the client sends contour_filter to any service', C, 'if (m.contour_filter === undefined || this.hostFilter) return m;', 'return m;'],
        ['the host waits for a service that enlarges smoothly', C, 'const plain = Object.assign({}, m);', 'return {};\n        const plain = Object.assign({}, m);'],
        ['the switch of the smooth map is not looked at', S, "this.h.setting('stockSmooth') !== false && ", ''],
        ['the switch of the smooth map is heard with the next change alone', S, "(fine ? ' smooth' : '')", "''"],
        ['the switch of the smooth map makes the theme anew', H, "key === 'stockEdge' || key === 'stockSmooth'", "key === 'stockEdge'"],
        ['only a collision shuts the map, no other red warning', B, 'red: !!this.assistOn };', "red: !!(this.assistOn && this.assistOn.kind === 'collision') };"],
        ['a refusal is heard for the first host alone', S, "ci !== this.x.ci || !this.sent) return;\n        this.no", "ci !== this.x.ci || !this.sent || !/^shut/.test(this.sent)) return;\n        this.no"],
        ['the light string across BMW\'s dials', H, 'if (this.ownUp || (this.stock && this.stock.w)) return null;', 'if (this.ownUp) return null;'],
        ['the night\'s black across the whole screen', H, "!(this.stock && this.stock.w) && this.setting('mapInTheme') === true && this._mapNightPct()", "this.setting('mapInTheme') === true && this._mapNightPct()"],
        ['the theme comes up without a map', S, "return !!s && s.state === 'showing' &&", 'return true || '],
    ];
    // a warning that waits for a slow tick: the alerts feed does not call us, and the tick comes each 400 ms
    list.push(['a warning is heard 400 ms late', H, 'const now = () => { if (this.stock) this.stock.sync(); };', 'const now = () => {};', [[S, '    sync() {\n        if (!this.w || !this.x) return;', '    sync() {\n        if (!this.w || !this.x) return;\n        if (this.open && mono() - (this.lateAt || 0) < 400) return;\n        this.lateAt = mono();']]]);
    const tmp = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'stock_map_mutants-'));     // the real path: modules are found by it
    const copy = (rel) => {
        const from = path.join(HERE, rel), to = path.join(tmp, rel);
        if (fs.statSync(from).isDirectory()) { fs.mkdirSync(to); fs.readdirSync(from).forEach((f) => copy(path.join(rel, f))); } else fs.writeFileSync(to, fs.readFileSync(from));
    };
    ['kit', 'apps'].forEach((d) => fs.mkdirSync(path.join(tmp, d)));
    ['shared', path.join('kit', 'runtime'), path.join('apps', 'cat_clusters')].forEach(copy);
    const run = (first) => spawnSync(process.execPath, [__filename], { encoding: 'utf8', env: Object.assign({}, process.env, { ROOT: tmp }, first ? { FIRST: '1' } : {}), maxBuffer: 1 << 26 });
    let bad = 0;
    const base = run();
    if (base.status !== 0) { console.log('FAIL the copy as it is does not pass:\n' + (base.stdout + base.stderr).split('\n').filter((l) => /FAIL|Error/.test(l)).slice(0, 5).join('\n')); process.exit(1); }
    list.forEach((m) => {
        const edits = [[m[1], m[2], m[3]]].concat(m[4] || []), was = edits.map((e) => fs.readFileSync(path.join(tmp, e[0]), 'utf8'));
        const there = edits.every((e, i) => was[i].split(e[1]).length === 2);
        if (!there) { bad++; console.log('FAIL ' + m[0] + ': its text is not in ' + m[1] + ' once (bring --mutants in step)'); return; }
        edits.forEach((e, i) => fs.writeFileSync(path.join(tmp, e[0]), was[i].split(e[1]).join(e[2])));
        const r = run(true), hit = r.stdout.split('\n').filter((l) => /^FAIL/.test(l) && !/^FAIL 10 stockmap\.json/.test(l));
        edits.forEach((e, i) => fs.writeFileSync(path.join(tmp, e[0]), was[i]));
        if (hit.length) console.log('ok   caught: ' + m[0] + ' (' + hit[0].slice(5, 105) + ')'); else { bad++; console.log('FAIL not caught: ' + m[0]); }
    });
    const rm = (p) => { if (fs.lstatSync(p).isDirectory()) { fs.readdirSync(p).forEach((f) => rm(path.join(p, f))); fs.rmdirSync(p); } else fs.unlinkSync(p); };
    rm(tmp);
    console.log((list.length - bad) + ' of ' + list.length + ' caught');
    process.exit(bad ? 1 : 0);
}
