'use strict';
/**
 * dash_check.js - the own dashboards' format (shared/dash, docs/DASH_FORMAT.md): node tools/dash_check.js [-v] [--write]
 *
 *   1  the format's tables against what they are taken from: the font sheets, the shaders, the visible places, the engine's icons,
 *      tokens, conditions and drive modes; --write writes the two generated ones (faces.js SHEETS, cost.js WEIGHTS)
 *   2  the engine's own reckoning beside the format's: a text's width, the planner's layers
 *   3  every rule with a file that breaks only it, and every code of check.js met by one
 *   4  hostile input: a refusal with a code, never a throw, never a long wait
 *   5  the example (tools/fixtures/dash) and the templates (server/web/src/dash/templates)
 *   6  2,000 spoiled files and 1,000 random ones: no throw; what passes compiles, twice to the same bytes, to a layout the engine takes,
 *      with the speed and the warning's plate in it
 *   7  a part of those in the real engine (tools/dash_engine.js): drawn, driven, warned; at most 8 layers a connection
 *   8  the engine's side: whose ids the settings take, conditions, drive modes, what stands in for a dashboard that is gone
 *
 * The site's bundle against this engine is tools/dash_stage_check.js. Plain Node 8 (the car's 8.16.2) or later; no network.
 */
const fs = require('fs');
const path = require('path');

const VERBOSE = process.argv.indexOf('-v') >= 0, WRITE = process.argv.indexOf('--write') >= 0;
const ROOT = path.resolve(__dirname, '..'), DASH = path.join(ROOT, 'shared', 'dash'), PANEL = path.join(ROOT, 'apps', 'cat_clusters', 'panel');
const J = JSON.stringify, copy = (v) => JSON.parse(J(v));
const read = (f) => fs.readFileSync(f, 'utf8');
let failed = 0, passed = 0;
function ok(cond, what, why) {
    if (cond) { passed++; console.log('ok   ' + what + (VERBOSE && why ? ': ' + why : '')); } else { failed++; console.log('FAIL ' + what + (why ? ': ' + String(why).slice(0, 900) : '')); }
    return !!cond;
}

/* ---------------- the two generated tables ---------------- */

const shaders = require(path.join(ROOT, 'shared', 'shaders.js'));
const budget = require('./shader_budget.js');
const FxParts = require(path.join(ROOT, 'shared', 'fx_parts.js'));
const quote = (s) => "'" + s.replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'";
/** faces.js's lines of SHEETS, from the font files. */
function sheetLines(names) {
    return names.map((n) => {
        const d = JSON.parse(read(path.join(PANEL, 'fonts', n + '.json'))), ks = Object.keys(d.glyphs).sort();
        return '    ' + n + ': [' + [d.size, d.cellHeight, d.baseline, quote(ks.join('')), quote(ks.map((k) => d.glyphs[k].advance).join(' '))].join(', ') + '],';
    }).join('\n');
}
/** An own dashboard's rim as the compiler writes it: the engine draws it by the layers of shared/fx_parts.js. */
const rimParts = () => {
    const G = require(path.join(DASH, 'rim.js')).FRAME;
    return FxParts.parts({ type: 'rim', x: 0, y: 0, w: 1920, h: 660, line: G.line, zero: G.zero, top: G.top, glow: G.glow, gauges: G.gauges, melt: G.melt });
};
/** What one pixel of the element costs, over all its layers. */
const weightOf = (type) => (type === 'rim' ? Math.round(rimParts().reduce((a, p) => a + budget.measure(p.fs).work * p.w * p.h, 0) / (1920 * 660)) : budget.measure(shaders[type]).work);
function writeTables() {
    const f = path.join(DASH, 'faces.js'), src = read(f), names = [];
    src.replace(/sheets: \[([^\]]*)\]/g, (m, a) => { a.split(',').forEach((x) => names.push(x.trim().replace(/'/g, ''))); return m; });
    fs.writeFileSync(f, src.replace(/(const SHEETS = \{\n)[\s\S]*?(\n\};)/, (m, a, b) => a + sheetLines(names) + b));
    const c = path.join(DASH, 'cost.js'), cost = read(c);
    fs.writeFileSync(c, cost.replace(/(const WEIGHTS = \{\n)([\s\S]*?)(\n\};)/, (m, a, b, z) => a + b.replace(/(\w+): \d+/g, (x, t) => t + ': ' + weightOf(t)) + z));
    console.log('written: faces.js SHEETS (' + names.length + '), cost.js WEIGHTS');
}
if (WRITE) { writeTables(); process.exit(0); }

const D = require(DASH);
const F = require(path.join(DASH, 'faces.js')), C = require(path.join(DASH, 'cost.js')), S = require(path.join(DASH, 'sources.js')), R = require(path.join(DASH, 'rim.js'));
const X = require(path.join(DASH, 'compile.js'));
const { clock, engine, HudApp, SHARED } = require('./dash_engine')(ROOT);
const Layouts = require(path.join(SHARED, 'layouts.js'));
const text = require(path.join(SHARED, 'hud_text.js')).of('panel');

const EXAMPLE = JSON.parse(read(path.join(__dirname, 'fixtures', 'dash', 'example.json')));
const TPL = path.join(ROOT, 'server', 'web', 'src', 'dash', 'templates');
const TEMPLATES = fs.readdirSync(TPL).filter((f) => /^t_[a-z0-9_]+\.json$/.test(f)).sort().map((f) => ({ f, doc: JSON.parse(read(path.join(TPL, f))) }));
const codes = (r) => r.errors.map((e) => e.code);

/* a small random generator of its own: the same files in every run */
let seed = 20261225;
const rnd = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
const int = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const pick = (a) => a[int(0, a.length - 1)];

/* ---------------- 1. the tables ---------------- */
function tables() {
    const src = read(path.join(DASH, 'faces.js')), has = /const SHEETS = \{\n([\s\S]*?)\n\};/.exec(src)[1];
    ok(has === sheetLines(Object.keys(F.SHEETS)), '1 faces.js SHEETS: the ' + Object.keys(F.SHEETS).length + ' font sheets as baked (else: node tools/dash_check.js --write)');
    const off = Object.keys(C.WEIGHTS).filter((k) => C.WEIGHTS[k] !== weightOf(k)).map((k) => k + ' ' + C.WEIGHTS[k] + ', the shader ' + weightOf(k));
    ok(!off.length, '1 cost.js WEIGHTS: ' + J(C.WEIGHTS) + ' as tools/shader_budget.js counts the real shaders (else: --write)', off.join('; '));
    ok(D.LIMITS.shader < 6825, '1 the shader limit is under the heaviest theme that drives (6,825)');

    const vis = require(path.join(SHARED, 'visible.js')), P = D.PLACES, b = vis.BELT;
    ok(J(P.hood) === J(vis.HOOD) && J([P.belt.x, P.belt.y, P.belt.x + P.belt.w, P.belt.y + P.belt.h]) === J(b) && J([P.camera.x, P.camera.y, P.camera.x + P.camera.w, P.camera.y + P.camera.h]) === J(vis.CAMERA),
        '1 the hood, the belt lamp and the driver camera as in visible.js', J([P.belt, b, P.camera]));
    const icons = Object.keys(require(path.join(SHARED, 'icons.js')).ICONS).sort();
    ok(J(D.ICONS.slice().sort()) === J(icons) && D.ICONS.every((i) => D.ICON_NAMES[i]), '1 the icons: icons.js\'s, each with a Russian name', J([D.ICONS, icons]));

    // the frame: the Map theme's line, scales and gauges. Its look is an own dashboard's (the theme's up to 0.44): the theme has one of
    // its own since 0.45.0, and a dashboard that somebody made keeps the picture it was made with
    const big = JSON.parse(read(path.join(PANEL, 'layouts', 'bigmap.json'))), rim = big.widgets.find((w) => w.type === 'rim');
    const mine = X.compile(TEMPLATES.find((t) => t.f === 't_map.json').doc).layout, own = mine.widgets[0];
    const differs = ['x', 'y', 'w', 'h', 'line', 'zero', 'speed', 'rpmMax', 'rpmSteps', 'gauges', 'holeWhen', 'holeInset'].filter((k) => J(rim[k]) !== J(own[k]));
    const look = ['look', 'top', 'glow', 'digit', 'hole', 'holePart', 'melt'].map((k) => (own[k] === undefined ? null : own[k]));
    const places = (l, re) => l.widgets.filter((w) => re.test(w.id)).map((w) => [w.x, w.y, w.w, w.h, w.text, w.font, w.toggle || ''].join()).sort();
    const said = (l, re) => J(l.widgets.filter((w) => re.test(w.id)).map((w) => w.text + '|' + (w.toggle || '')).sort());
    const nums = places(big, /^(spd_(km|us)|rpm)\d/), ours = places(mine, /^sys_(km|mi|rpm)\d/);
    ok(!differs.length && nums.length > 20 && said(big, /^(spd_(km|us)|rpm)\d/) === said(mine, /^sys_(km|mi|rpm)\d/), '1 the element «Рамка» has the released theme\'s line, scales, gauges and ' + ours.length + ' numbers', differs.join() + ' ' + J([nums.length, ours.length]));
    ok(J(look) === J([null, 700, 58, 26, [144, 90, 1632, 546], [0, 62, 1088, 364], [50, 40, 22, 60]]) && ours[0] === '112,360,62,36,30,k_scale,units=us' && ours.every((n) => /,k_scale,/.test(n)),
        '1 ... and the look own dashboards were made with: the window, the black under the numbers, their places and font', J([look, ours[0]]));

    // names an editor shows: Russian, once each
    const words = [];
    D.SOURCES.forEach((s) => words.push(s.name)); D.FACES.forEach((f) => words.push(f.name)); D.SHAPES.forEach((s) => words.push(s.name));
    D.CONDITIONS.modes.concat(D.CONDITIONS.is).forEach((m) => words.push(m.name));
    Object.keys(D.ELEMENTS).forEach((t) => { words.push(D.ELEMENTS[t].name); Object.keys(D.ELEMENTS[t].keys).forEach((k) => words.push(D.ELEMENTS[t].keys[k].name)); });
    ok(words.every((w) => typeof w === 'string' && w.length > 0), '1 every source, face, shape, condition, element and setting has a name for the editor (' + words.length + ')');
    const kinds = {}, badKeys = [];
    Object.keys(D.ELEMENTS).forEach((t) => Object.keys(D.ELEMENTS[t].keys).forEach((k) => {
        const q = D.ELEMENTS[t].keys[k];
        kinds[q.kind] = true;
        if (['int', 'number', 'pos'].indexOf(q.kind) >= 0 && !(q.min < q.max)) badKeys.push(t + '.' + k);
        if (['enum', 'source'].indexOf(q.kind) >= 0 && !(Array.isArray(q.options) && q.options.length && q.options.every((o) => o.id && o.name))) badKeys.push(t + '.' + k);
    }));
    ok(!badKeys.length && Object.keys(kinds).every((k) => ['int', 'number', 'text', 'color', 'enum', 'bool', 'source', 'font', 'zones', 'pos'].indexOf(k) >= 0), '1 every setting has its kind and limits or options', J([badKeys, Object.keys(kinds)]));

    // the description names them all
    const book = read(path.join(ROOT, 'docs', 'DASH_FORMAT.md')), unsaid = [];
    const say = (list, what) => list.forEach((x) => { if (book.indexOf('`' + x + '`') < 0) unsaid.push(what + ' ' + x); });
    say(D.SOURCES.map((s) => s.id), 'source'); say(D.FACES.map((f) => f.id), 'face'); say(D.SHAPES.map((s) => s.id), 'window'); say(D.ICONS, 'icon');
    say(D.CONDITIONS.modes.concat(D.CONDITIONS.is).map((c) => c.id), 'condition'); say(Object.keys(D.ELEMENTS), 'element'); say(Object.keys(D.PALETTE), 'colour');
    Object.keys(D.ELEMENTS).forEach((t) => say(Object.keys(D.ELEMENTS[t].keys), t)); say(ruleCodes(true), 'code');
    ok(!unsaid.length, '1 docs/DASH_FORMAT.md names every element, setting, source, face, window, icon, condition and code', unsaid.join(', '));

    // pure files
    const impure = fs.readdirSync(DASH).filter((f) => {
        const code = read(path.join(DASH, f)).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
        return /\bDate\b|Math\.random|\bprocess\b|\bBuffer\b|\bglobal\b|\beval\b|\bnew Function\b/.test(code) || (code.match(/require\('([^']+)'\)/g) || []).some((r) => !/^require\('\.\/[a-z]+'\)$/.test(r));
    });
    ok(!impure.length, '1 shared/dash: no clock, no chance, no file, nothing required from outside its folder', impure.join());
}

/* ---------------- 2. the format's reckoning and the engine's ---------------- */
function reckoning() {
    const bad = [];
    let n = 0;
    F.FACES.forEach((f) => {
        [12, 19, 26, 40, 43, 61, 80, 111, 150, 201, 260, 299, 330].forEach((px) => f.sheets.forEach((sheet) => {
            const chars = F.SHEETS[sheet][3];
            for (let i = 0; i < 3; i++) {
                const s = Array.from({ length: int(1, 9) }, () => chars.charAt(int(0, chars.length - 1))).join(''), p = F.pick(f.id, px, s), sp = int(0, 4);
                if (p.missing) { bad.push(f.id + ' ' + px + ' misses ' + p.missing); continue; }
                if (p.grow > F.UGLY) continue;
                n++;
                const m = text.loadFont(p.font).metrics;
                if (text.measure(s, p.font, sp) !== F.measure(p, s, sp) || m.cellHeight !== F.cell(p) || m.baseline !== F.baseline(p)) bad.push(p.font + ' ' + J(s) + ' ' + [text.measure(s, p.font, sp), F.measure(p, s, sp), m.cellHeight, F.cell(p), m.baseline, F.baseline(p)]);
            }
        }));
    });
    ok(n > 500 && !bad.length, '2 the width, the height and the base line of ' + n + ' texts: as hud_text.js draws them', bad.slice(0, 4).join('; '));
    let over = null;
    try { text.loadFont('n_speed@' + (F.PX_MAX + 1)); } catch (e) { over = e.message; }
    ok(text.loadFont('n_speed@' + F.PX_MAX).metrics.size === F.PX_MAX && /330/.test(String(over)), '2 the largest letters are the engine\'s largest (' + F.PX_MAX + ')', over);

    const off = [];
    for (let i = 0; i < 400; i++) {
        const list = Array.from({ length: int(1, 40) }, (x, j) => {
            const type = pick(['text', 'text', 'text', 'icon', 'fill', 'box', 'meter', 'nav']);
            const w = { id: 'w' + j, type, x: int(0, 1500), y: int(0, 600), w: int(10, 420), h: int(10, 120), z: int(0, 2), conn: int(0, 3) };
            if (rnd() < 0.1) { w.stripRow = pick(['l', 'r']); w.z = 0; }
            if (rnd() < 0.1) w.class = 'overlay';
            return w;
        });
        const waste = pick([3, 6]), a = HudApp.planBudget(list, [1920, 720], waste), b = C.plan(list, waste);
        if (J(a.counts) !== J(b.counts) || a.waste !== b.waste || a.imageBytes !== b.pixels || a.plan.length !== b.layers.length) off.push(i + ' ' + J([a.counts, b.counts, a.waste, b.waste, a.imageBytes, b.pixels]));
    }
    ok(!off.length, '2 the layers of 400 random layouts: counted as the engine plans them (HudApp.planBudget)', off.slice(0, 3).join('; '));
}

/* ---------------- 3. every rule ---------------- */
/** Every code check.js refuses with, from its text; with `all` those it only warns with too. */
function ruleCodes(all) {
    const out = ['v', 'fonts', 'pixels', 'area', 'shader', 'moving', 'layers'].concat(all ? ['soft', 'ground'] : []);
    read(path.join(DASH, 'check.js')).replace(all ? /(?:\b(?:no|err|bad|warn)\(|\[|code: )'([a-z_]+)'(?=, )/g : /(?:\b(?:no|err|bad)\(|\[|code: )'([a-z_]+)'(?=, )/g, (m, k) => { out.push(k); return m; });
    return out.filter((k, i) => ['map', 'rim'].indexOf(k) < 0 && out.indexOf(k) === i);
}
const el = (d, id) => d.elements.find((e) => e.id === id);
const long = (n) => 'x'.repeat(n), texts = (d) => d.elements.filter((e) => e.type === 'text').length;
/** The start of a PNG of w x h, as a data: address. */
const thumb = (w, h) => 'data:image/png;base64,' + Buffer.concat([Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex'), Buffer.from([w >>> 24, w >> 16 & 255, w >> 8 & 255, w & 255, h >>> 24, h >> 16 & 255, h >> 8 & 255, h & 255, 8, 6, 0, 0, 0, 0])]).toString('base64');
const empty = (d) => { d.elements = D.blank('u_aaaaaa').elements; d.groups = []; };
const plain = (id, o) => Object.assign({ id, type: 'text', x: 20, y: 600, w: 60, h: 30, text: 'A', font: { face: 'label', px: 19 } }, o);
/** The speed alone, in the middle; o: keys over it. */
const speedAt = (o) => [Object.assign({ id: 'speed', type: 'text', x: 760, y: 200, w: 400, h: 200, text: '{speed}', font: { face: 'calm', px: 260 }, align: 'center' }, o)];
/** The same on a plate of its own. */
const onPlate = (fill, o) => [{ id: 'p', type: 'shape', x: 740, y: 180, w: 440, h: 240, fill }].concat(speedAt(o));
/** n small plates one beside and over the other, all under that speed. */
const plates = (n, fill) => Array.from({ length: n }, (x, i) => ({ id: 's' + i, type: 'shape', x: 765 + i % 8 * 45, y: 205 + Math.floor(i / 8) * 22, w: 90, h: 40, fill: fill(i) }));
const RULES = [
    ['another file', 'format', (d) => { d.format = 'other'; }], ['no version', 'format', (d) => { d.v = 'one'; }], ['a newer version', 'v', (d) => { d.v = 2; }],
    ['a feature this app has not', 'need', (d) => { d.need = ['needle']; }], ['"need" that is no list', 'type', (d) => { d.need = {}; }],
    ['an arc the file does not own up to', 'needs', (d) => { d.elements.push({ id: 'a', type: 'arc', x: 1500, y: 100, w: 200, h: 200, src: 'rpm', min: 0, max: 7000, start: 0, sweep: 270, band: 12 }); }],
    ['an unknown key', 'key', (d) => { d.author = 'me'; }], ['an unknown key of an element', 'key', (d) => { el(d, 'oil').blink = true; }], ['an unknown key of a font', 'key', (d) => { el(d, 'oil').font.bold = 1; }],
    ['an unknown key of the palette', 'key', (d) => { d.palette.hot = '#FF0000'; }], ['an unknown key of a condition', 'key', (d) => { el(d, 'nomap').when[0].or = 1; }], ['an unknown key of a group', 'key', (d) => { d.groups[0].color = 1; }],
    ['an unknown key of a colour step', 'key', (d) => { el(d, 'rev').zones[0].to = 1; }],
    ['a built-in theme\'s name as id', 'id', (d) => { d.id = 'track'; }], ['an id with a path', 'id', (d) => { d.id = '../../x'; }], ['no element id', 'id', (d) => { delete el(d, 'oil').id; }],
    ['two elements of one id', 'id', (d) => { el(d, 'oil').id = 'trip'; }], ['two groups of one id', 'id', (d) => { d.groups.push(copy(d.groups[0])); }],
    ['rev 0', 'range', (d) => { d.rev = 0; }], ['rev 1000', 'range', (d) => { d.rev = 1000; }], ['rev 1.5', 'range', (d) => { d.rev = 1.5; }],
    ['no name', 'name', (d) => { d.name = ' '; }], ['a name of 25', 'name', (d) => { d.name = long(25); }], ['a name with a tag', 'name', (d) => { d.name = '<b>x</b>'; }],
    ['a group without a name', 'name', (d) => { d.groups[0].name = ''; }],
    ['for the HUD', 'choice', (d) => { d.for = 'hud'; }], ['another size', 'choice', (d) => { d.size = [800, 480]; }], ['another strip', 'choice', (d) => { d.strip = 'bmw'; }],
    ['an unknown element', 'choice', (d) => { el(d, 'oil').type = 'needle'; }], ['an unknown face', 'choice', (d) => { el(d, 'oil').font.face = 'comic'; }], ['an unknown icon', 'choice', (d) => { d.elements.push({ id: 'i', type: 'icon', icon: 'cat', x: 20, y: 600, w: 30, h: 30 }); }],
    ['an unknown source', 'choice', (d) => { el(d, 'rev').src = 'torque'; }], ['a source that is no number', 'choice', (d) => { el(d, 'rev').src = 'gear'; }], ['an unknown map window', 'choice', (d) => { el(d, 'map').shape = 'round'; }],
    ['an unknown mode', 'choice', (d) => { d.groups[0].when[0].mode = ['track']; }], ['a mode twice', 'choice', (d) => { d.groups[0].when[0].mode = ['sport', 'sport']; }], ['an unknown event', 'choice', (d) => { el(d, 'nomap').when[0].is = 'rain'; }],
    ['a condition of two', 'choice', (d) => { el(d, 'nomap').when[0].mode = ['sport']; }], ['a group that is not there', 'choice', (d) => { el(d, 'boost').group = 'x'; }],
    ['a palette that is a list', 'type', (d) => { d.palette = []; }], ['elements that are no list', 'type', (d) => { d.elements = {}; }], ['an element that is a number', 'type', (d) => { d.elements.push(5); }],
    ['a text that is a number', 'type', (d) => { el(d, 'oil').text = 5; }], ['a font that is a string', 'type', (d) => { el(d, 'oil').font = 'label'; }], ['a yes that is a 1', 'type', (d) => { d.elements.push({ id: 'l', type: 'lights', x: 20, y: 600, w: 100, h: 20, round: 1 }); }],
    ['a condition that is a string', 'type', (d) => { el(d, 'nomap').when = 'mapUp'; }], ['a template with a path', 'type', (d) => { d.from = '../x'; }], ['a step without a number', 'type', (d) => { el(d, 'rev').zones[0].from = '5'; }],
    ['x by halves', 'range', (d) => { el(d, 'oil').x = 1.5; }], ['x under 0', 'range', (d) => { el(d, 'oil').x = -1; }], ['letters of 11 px', 'range', (d) => { el(d, 'oil').font.px = 11; }], ['letters of 331 px', 'range', (d) => { el(d, 'speed').font.px = 331; }],
    ['a text of 81', 'range', (d) => { el(d, 'oil').text = long(81); }], ['121 segments', 'range', (d) => { el(d, 'rev').segments = 121; }], ['a scale past the source\'s end', 'range', (d) => { el(d, 'rev').max = 20000; }],
    ['a scale before the source\'s start', 'range', (d) => { el(d, 'rev').min = -5; }], ['a colour step outside the scale', 'range', (d) => { el(d, 'rev').zones = [{ from: 7000, color: '@hot' }]; }], ['three colour steps', 'range', (d) => { el(d, 'rev').zones.push({ from: 6500, color: '@fg' }); }],
    ['nine groups', 'range', (d) => { d.groups = Array.from({ length: 9 }, (x, i) => ({ id: 'g' + i, name: 'A', when: [] })); el(d, 'boost').group = undefined; delete el(d, 'boost').group; }],
    ['a scale that runs backwards', 'order', (d) => { el(d, 'rev').max = 0; delete el(d, 'rev').zones; }], ['colour steps that fall', 'order', (d) => { el(d, 'rev').zones.reverse(); }],
    ['a colour by a word', 'color', (d) => { el(d, 'oil').color = 'red'; }], ['a role that is not there', 'color', (d) => { el(d, 'oil').color = '@bg'; }], ['a palette colour by a role', 'color', (d) => { d.palette.dim = '@fg'; }],
    ['no accent in the palette', 'missing', (d) => { delete d.palette.accent; }], ['no text in a text', 'missing', (d) => { delete el(d, 'oil').text; }], ['a plate of nothing', 'missing', (d) => { delete el(d, 'spd_bg').fill; delete el(d, 'spd_bg').line; }],
    ['past the right edge', 'place', (d) => { el(d, 'boost').x = 1800; }], ['on the strip', 'place', (d) => { el(d, 'oil').y = 640; }], ['on the belt lamp', 'place', (d) => { d.elements.push(plain('lamp', { x: 590, y: 640, w: 30, h: 30 })); }],
    ['a map past the edge', 'place', (d) => { el(d, 'map').x = 400; }], ['a map on the strip', 'place', (d) => { el(d, 'map').y = 200; }],
    ['a token that is not there', 'token', (d) => { el(d, 'oil').text = '{password}'; }], ['the engine\'s own token', 'token', (d) => { el(d, 'oil').text = '{{oil}}'; }], ['half a token', 'token', (d) => { el(d, 'oil').text = 'OIL {oil'; }], ['a unit that has none', 'token', (d) => { el(d, 'gear').text = '{gear.unit}'; }],
    ['letters outside the font', 'letters', (d) => { el(d, 'speed_u').text = 'км/ч'; }], ['letters in no font', 'letters', (d) => { el(d, 'oil').text = '\u4e2d'; }], ['spaces alone', 'letters', (d) => { el(d, 'oil').text = '   '; }], ['a line break', 'letters', (d) => { el(d, 'oil').text = 'A\nB'; }],
    ['letters blown up', 'large', (d) => { Object.assign(el(d, 'trip').font, { px: 90 }); }],
    ['segments under a pixel', 'thin', (d) => { Object.assign(el(d, 'rev'), { w: 100, segments: 70, gap: 2 }); }],
    ['a second map', 'second', (d) => { d.elements.push({ id: 'm2', type: 'map', shape: 'low', x: 100, y: 300 }); }], ['a map in a rim', 'second', (d) => { d.need = ['rim']; d.elements.push({ id: 'r', type: 'rim' }); }],
    ['no speed', 'speed', (d) => { d.elements = d.elements.filter((e) => e.id !== 'speed'); }], ['a speed only sometimes', 'speed_when', (d) => { el(d, 'speed').when = [{ is: 'media' }]; }], ['a speed in a group with a condition', 'speed_when', (d) => { el(d, 'speed').group = 'ind'; }],
    ['a speed of 79 px', 'speed_small', (d) => { el(d, 'speed').font.px = 79; }], ['a speed cut at the side', 'speed_cut', (d) => { el(d, 'speed').w = 200; }], ['a speed cut in height', 'speed_cut', (d) => { el(d, 'speed').h = 90; }],
    ['a speed under the hood', 'speed_hood', (d) => { d.elements = [Object.assign(el(d, 'speed'), { x: 20, y: 0 })]; }],
    ['a plate over the speed', 'speed_covered', (d) => { d.elements.push({ id: 'cover', type: 'shape', x: 200, y: 300, w: 200, h: 200, fill: '#00000010' }); }], ['a plate over the speed, only sometimes', 'speed_covered', (d) => { d.elements.push({ id: 'cover', type: 'shape', x: 200, y: 300, w: 200, h: 200, fill: '#000000', when: [{ is: 'cold' }] }); }],
    ['the speed as dark as its plate', 'speed_pale', (d) => { el(d, 'speed').color = '#303030'; }], ['a white plate under it', 'speed_pale', (d) => { el(d, 'spd_bg').fill = '#FFFFFF'; }], ['a speed on the bare map', 'speed_pale', (d) => { d.elements = d.elements.filter((e) => e.id !== 'spd_bg'); }],
    ['a plate that is there only sometimes', 'speed_pale', (d) => { el(d, 'spd_bg').when = [{ mode: ['sport'] }]; }], ['a speed on the shift lights', 'speed_pale', (d) => { empty(d); d.elements.unshift({ id: 'l', type: 'lights', x: 600, y: 260, w: 700, h: 60 }); }],
    ['a speed on a bar that ends white', 'speed_pale', (d) => { empty(d); d.elements.unshift({ id: 'b', type: 'bar', src: 'rpm', x: 600, y: 260, w: 700, h: 60, min: 0, max: 7000, color: '#101010', track: '#000000', zones: [{ from: 6000, color: '#FFFFFF' }] }); }],
    ['four frames that make one white block', 'speed_pale', (d) => { d.elements = [0, 1, 2, 3].map((i) => ({ id: 'l' + i, type: 'shape', x: 760, y: 200 + i * 48, w: 400, h: 48, line: '@fg', border: 24 })).concat(speedAt()); }],
    ['a bright frame through the digits', 'speed_pale', (d) => { d.elements = [{ id: 'l', type: 'shape', x: 900, y: 100, w: 600, h: 200, fill: '#000000', line: '#FFFFFF', border: 6 }].concat(speedAt()); }],
    ['a round plate whose corners leave the digits on the map', 'speed_pale', (d) => { d.elements = [{ id: 'm', type: 'map', shape: 'full', x: 0, y: 0 }, { id: 'p', type: 'shape', x: 846, y: 244, w: 228, h: 112, fill: '#000000', radius: 56 }].concat(speedAt({ font: { face: 'calm', px: 150 } })); }],
    ['a speed that reddens on a red plate', 'speed_red', (d) => { d.elements = [{ id: 'p', type: 'shape', x: 740, y: 180, w: 440, h: 240, fill: '#802018' }].concat(speedAt({ shift: 'red', color: '#FFFFFF' })); }],
    // by day each of these is over 4.5; the night takes 40 % of a white, a grey and the accent, and nothing of a strong colour
    ['a white speed on a blue plate', 'speed_pale', (d) => { d.elements = onPlate('#1E5BD8'); }], ['... on a red one', 'speed_pale', (d) => { d.elements = onPlate('#C00000'); }], ['... on a green one', 'speed_pale', (d) => { d.elements = onPlate('#007A33'); }],
    ['a dark red speed on a white plate', 'speed_pale', (d) => { d.elements = onPlate('#FFFFFF', { color: '#B00000' }); }], ['a grey speed on black', 'speed_pale', (d) => { d.elements = speedAt({ color: '#808080' }); }],
    ['a speed in the accent on a violet plate', 'speed_pale', (d) => { d.elements = onPlate('#8A1FC8', { color: '@accent' }); }], ['a speed that reddens on a white plate', 'speed_red', (d) => { d.elements = onPlate('#FFFFFF', { color: '#000000', shift: 'red' }); }],
    // a rim lays no dark ground under what has a plate, and this one lets the map through
    ['a half clear plate over the map of a rim', 'speed_pale', (d) => { d.need = ['rim']; d.elements = [{ id: 'r', type: 'rim' }].concat(onPlate('#00000080')); }],
    ['a speed on sixteen half clear plates', 'speed_busy', (d) => { d.groups = []; d.elements = plates(16, (i) => '#' + ('00000' + (i * 7919 % 0x404040).toString(16)).slice(-6) + '80').concat(speedAt()); }],
    ['a digit before the speed', 'speed_text', (d) => { d.elements = speedAt({ text: '1{speed}', x: 500, w: 900 }); }], ['another number before it', 'speed_text', (d) => { d.elements = speedAt({ text: '{rpm}{speed}', x: 300, w: 1300, font: { face: 'calm', px: 100 } }); }],
    ['a point after it', 'speed_text', (d) => { d.elements = speedAt({ text: '{speed}.', font: { face: 'cond', px: 100 } }); }],
    ['a speed on a number of the rim', 'speed_scale', (d) => { d.need = ['rim']; d.elements = [{ id: 'r', type: 'rim' }].concat(speedAt({ x: 90, y: 300, w: 140, h: 80, font: { face: 'calm', px: 80 } })); }],
    ['a speed on the rim\'s marks', 'speed_scale', (d) => { d.need = ['rim']; d.elements = [{ id: 'r', type: 'rim', map: false }].concat(speedAt({ x: 1590, y: 200, w: 160, h: 80, font: { face: 'calm', px: 80 } })); }],
    ['a speed behind the driver camera', 'speed_camera', (d) => { d.elements = speedAt({ y: 30, h: 70, font: { face: 'calm', px: 80 } }); }], ['a warning behind it', 'alert', (d) => { d.alert = { x: 710, y: 20, w: 500 }; }],
    ['numbers that change too much', 'flow', (d) => { d.elements = speedAt({ font: { face: 'cond', px: 330 }, x: 720, y: 150, w: 490, h: 250 }).concat([{ id: 'n', type: 'text', x: 40, y: 200, w: 640, h: 250, text: '{rpm}', font: { face: 'cond', px: 330 }, align: 'center' }]); d.groups = []; }],
    ['a speed seen through', 'speed_pale', (d) => { el(d, 'speed').color = '#FFFFFF40'; }],
    ['the warning over the speed', 'speed_alert', (d) => { d.alert = { x: 200, y: 400, w: 700, h: 160 }; }],
    ['a warning off the screen', 'alert', (d) => { d.alert.x = 1500; }], ['a warning under the hood', 'alert', (d) => { d.alert.y = 0; }], ['a warning on the belt lamp', 'alert', (d) => { d.alert = { x: 560, y: 560, w: 500, h: 160 }; }],
    ['a warning on BMW\'s gear', 'alert', (d) => { d.alert = { x: 1300, y: 560, w: 500, h: 160 }; }], ['a warning of 100 px', 'alert', (d) => { d.alert.w = 100; }], ['a flat warning', 'alert', (d) => { d.alert.h = 10; }], ['a warning switched off', 'alert', (d) => { d.alert.off = true; }], ['no warning', 'alert', (d) => { d.alert = null; }],
    ['65 elements', 'elements', (d) => { for (let i = d.elements.length; i < 65; i++) d.elements.push(plain('p' + i)); }],
    ['49 texts', 'texts', (d) => { for (let i = texts(d), n = 0; i < 49; i++, n++) d.elements.push(plain('p' + i, { x: 4 + (n % 6) * 22, y: 200 + Math.floor(n / 6) * 26, w: 20, h: 24 })); }],
    ['64 KB', 'bytes', (d) => { d.thumb = 'data:image/png;base64,' + 'A'.repeat(65000); }], ['an editor\'s part of 4 KB', 'bytes', (d) => { d.edit = { a: long(4096) }; }],
    ['a picture from the web', 'thumb', (d) => { d.thumb = 'https://example.org/x.png'; }], ['a picture of 49 KB', 'thumb', (d) => { d.thumb = thumb(280, 105) + 'A'.repeat(49500); }], ['a picture of 30,000 px', 'thumb', (d) => { d.thumb = thumb(30000, 30000); }], ['a JPEG', 'thumb', (d) => { d.thumb = thumb(280, 105).replace('png', 'jpeg'); }],
    ['nine fonts', 'fonts', (d) => { for (let i = 0; i < 9; i++) d.elements.push(plain('p' + i, { font: { face: 'label', px: 12 + i } })); }],
    ['two backgrounds', 'big', (d) => { empty(d); d.elements.unshift({ id: 'b', type: 'shape', x: 0, y: 0, w: 1920, h: 361, fill: '#101010' }); }],
    ['too much area', 'area', (d) => { for (let i = 0; i < 4; i++) d.elements.unshift({ id: 'b' + i, type: 'shape', x: 0, y: 60, w: 1000, h: 300, fill: '#101010' }); }],
    ['too heavy', 'shader', (d) => { d.need = ['rim']; d.elements = D.blank('u_aaaaaa').elements.concat([{ id: 'g1', type: 'gball', x: 20, y: 60, w: 620, h: 590 }, { id: 'g2', type: 'gball', x: 1250, y: 60, w: 620, h: 590 }]); d.elements[0].y = 130; d.elements.unshift({ id: 'r', type: 'rim', map: false }); d.groups = []; }],
    ['15 moving bars', 'moving', (d) => { empty(d); for (let i = 0; i < 15; i++) d.elements.push({ id: 'm' + i, type: 'bar', src: 'rpm', x: 20 + i * 60, y: 600, w: 50, h: 6, min: 0, max: 7000, segments: 5 }); }],
    ['pixels', 'pixels', (d) => { empty(d); Object.assign(d.elements[0], { x: 0, w: 1920 }); for (let i = 0; i < 9; i++) d.elements.push(plain('p' + i, { x: 0, y: i < 4 ? 8 + i * 48 : 410 + (i - 4) * 48, w: 1920, h: 48, text: 'A', font: { face: 'label', px: 38 } })); }],
    ['layers', 'layers', (d) => { for (let i = 0; i < 24; i++) d.elements.push({ id: 's' + i, type: 'shape', x: 700 + i * 5, y: 200 + i * 5, w: 40, h: 40, fill: '#202020' }); }],
];
function rules() {
    ok(D.check(EXAMPLE).ok && D.check(Object.assign(copy(EXAMPLE), { thumb: thumb(D.THUMB[0], D.THUMB[1]), edit: { guides: [1] } })).ok, '3 the file the rules are tried on passes, with a picture and an editor\'s part too', J(D.check(EXAMPLE).errors));
    const seen = {}, bad = [];
    RULES.forEach((r) => {
        const d = copy(EXAMPLE);
        r[2](d);
        const c = D.check(copy(d)), got = codes(c), first = c.errors[0] || {};
        got.forEach((k) => { seen[k] = true; });
        if (c.ok || !got.every((k) => k === r[1])) bad.push(r[0] + ': wanted ' + r[1] + ', got ' + (got.join() || 'nothing') + ' ' + (first.path || ''));
        else if (!/[а-яё]/i.test(first.text) || /undefined|NaN|\[object/.test(J(c)) || typeof first.path !== 'string') bad.push(r[0] + ': says ' + J(first));
    });
    ok(!bad.length, '3 ' + RULES.length + ' files that each break one rule: refused by that rule alone, with a word what to do', bad.join('; '));
    const all = ruleCodes(), missing = all.filter((k) => !seen[k] && ['depth', 'values', 'json', 'checker'].indexOf(k) < 0);
    ok(all.length > 35 && !missing.length, '3 every code of check.js (' + all.length + ') is met by one of them or by part 4', missing.join());

    // under the speed, in the speed's own colour: every colour an element has
    const slips = [];
    let tried = 0;
    Object.keys(D.ELEMENTS).filter((t) => t !== 'map' && t !== 'rim').forEach((t) => {
        const K = D.ELEMENTS[t].keys, keys = Object.keys(K).filter((k) => K[k].kind === 'color').concat(K.zones ? ['zones'] : [], K.peak ? ['peak'] : [], t === 'text' ? ['shift'] : []);
        ['#F4F7FC', '#2FD27A', '#FF2A2A'].forEach((fg) => keys.concat(t === 'lights' ? ['its own'] : []).forEach((k) => {
            const e = { id: 'x', type: t };
            Object.keys(K).forEach((q) => { if (K[q].kind === 'color' && q !== 'line') e[q] = '#000000'; else if (K[q].def !== undefined && q !== 'line') e[q] = copy(K[q].def); });
            Object.assign(e, { x: 740, y: 190, w: 440, h: t === 'lights' ? 120 : 220 }, t === 'text' ? { text: '88888', font: { face: 'calm', px: 150 } } : t === 'icon' ? { w: 400 } : t === 'arc' ? { band: 80 } : null);
            if (t === 'gball') e.line = '#000000';
            if (k === 'zones') e.zones = [{ from: 3000, color: fg }]; else if (k === 'peak') e.peak = 1000; else if (k === 'shift') e.shift = 'red'; else if (k !== 'its own') e[k] = fg;
            // the peak's mark is in the main colour, a text at the shift point and a lamp of the last third are red whatever the file says
            if ((k === 'peak' && fg !== '#F4F7FC') || (k === 'shift' && fg !== '#FF2A2A')) return;
            if (k === 'line' && t === 'shape') Object.assign(e, { border: 24, x: 860, y: 230, w: 200, h: 48 });
            const d = D.blank('u_abc123');
            d.need = ['arc']; d.elements = [e].concat(speedAt({ color: fg, font: { face: 'calm', px: 150 } }));
            tried++;
            if (codes(D.check(d)).indexOf('speed_pale') < 0) slips.push(t + '.' + k + ' ' + fg + ' ' + codes(D.check(d)));
        }));
    });
    ok(tried > 35 && !slips.length, '3 every colour of every element (' + tried + '), laid under the speed in the speed\'s own: refused', slips.join('; '));

    // a rim with a white map in it, a plate of every clearness and the speed in six colours: what is allowed can be read on what compile() really draws
    const rimmed = [], faint = [];
    ['@fg', '@dim', '@accent', '#9A9A9A', '#FFC21A', '@hot'].forEach((color) => {
        for (let a = 0; a <= 255; a += 3) {
            const d = D.blank('u_abc123'), fill = '#000000' + ('0' + a.toString(16)).slice(-2);
            d.need = ['rim']; d.elements = [{ id: 'r', type: 'rim' }].concat(onPlate(fill, { color }));
            if (!D.check(d).ok) continue;
            const l = X.compile(d, {}).layout, map = 255 * (1 - a / 255) * (l.widgets[0].shades ? 1 - 240 / 255 : 1), T = l.theme;
            rimmed.push(a);
            if (require(path.join(DASH, 'check.js')).contrast(color.charAt(0) === '@' ? T[color.slice(1)] : [1, 3, 5].map((i) => parseInt(color.substr(i, 2), 16)), [map, map, map]) < 4.5) faint.push(color + ' on ' + fill);
        }
    });
    ok(rimmed.length > 250 && rimmed.indexOf(0) >= 0 && rimmed.indexOf(255) >= 0 && !faint.length, '3 a plate of every clearness over a white map in a rim: ' + rimmed.length + ' allowed, the speed at 4.5 or more on each', faint.length + ': ' + faint.slice(0, 6).join('; '));

    // a rim: nowhere may the speed be let onto what the rim itself writes
    const onIt = [], S2 = [];
    for (let x = 0; x <= 1700; x += 20) for (let y = 20; y <= 570; y += 20) {
        const d = D.blank('u_abc123');
        d.need = ['rim']; d.elements = [{ id: 'r', type: 'rim' }].concat(speedAt({ x, y, w: 200, h: 80, font: { face: 'calm', px: 80 } }));
        if (D.check(d).ok) S2.push(X.inkOf(d.elements[1]).ink);
    }
    const written = X.compile(Object.assign(D.blank('u_abc123'), { need: ['rim'], elements: [{ id: 'r', type: 'rim' }].concat(D.blank('u_abc123').elements) })).layout.widgets.filter((w) => /^sys_(km|mi|rpm)\d/.test(w.id));
    S2.forEach((k) => { const w = written.find((q) => q.x + 4 < k.x + k.w && k.x < q.x + q.w - 4 && q.y + 4 < k.y + k.h && k.y < q.y + q.h - 4); if (w) onIt.push(k.x + ',' + k.y + ' on ' + w.id); });
    ok(S2.length > 100 && written.length > 20 && !onIt.length, '3 a speed of 80 px at 2,436 places in a rim: allowed at ' + S2.length + ', at none of them on one of its ' + written.length + ' numbers', onIt.slice(0, 4).join('; '));

    const warned = {
        camera: (d) => { d.elements.push(plain('t', { x: 900, y: 40 })); }, speed_text: (d) => { d.elements.push(plain('t', { x: 900, y: 600, w: 300, text: 'V 1{speed}' })); },
        on_scale: (d) => { d.need = ['rim']; d.groups = []; d.elements = [{ id: 'r', type: 'rim' }].concat(D.blank('u_aaaaaa').elements, [plain('t', { x: 250, y: 548 })]); },
        pale: (d) => { d.elements.push({ id: 'p', type: 'shape', x: 700, y: 590, w: 200, h: 50, fill: '#FFFFFF' }, plain('t', { x: 760, y: 600, color: '#F0F0F0' })); },
        pale_red: (d) => { d.elements.push({ id: 'p', type: 'shape', x: 700, y: 590, w: 200, h: 50, fill: '#D02020' }, plain('t', { x: 760, y: 600, shift: 'red' })); },
        soft: (d) => { el(d, 'gear').font.px = 150; el(d, 'gear').h = 120; el(d, 'gear').y = 420; }, hood: (d) => { d.elements.push(plain('t', { x: 100, y: 0 })); }, tall: (d) => { el(d, 'oil').h = 12; }, wide: (d) => { el(d, 'oil').w = 40; },
        long: (d) => { d.elements.push(plain('t', { text: '{title}', w: 400, font: { face: 'text', px: 26 } })); }, latin: (d) => { d.elements.push(plain('t', { text: '{title}', w: 400, fit: 'ellipsis' })); },
        on_map: (d) => { d.elements.push(plain('t', { x: 900, y: 200, w: 100 })); }, dark: (d) => { d.palette.fg = '#202020'; el(d, 'speed').color = '#FFFFFF'; },
        ground: (d) => { d.need = ['rim']; d.groups = []; d.elements = [{ id: 'r', type: 'rim' }].concat(D.blank('u_aaaaaa').elements, [0, 1, 2, 3, 4, 5, 6].map((i) => plain('p' + i, { x: 420 + (i % 2) * 900, y: 150 + i * 60, w: 60 }))); },
    };
    const quiet = Object.keys(warned).filter((k) => { const d = copy(EXAMPLE); warned[k](d); const c = D.check(d); return !c.ok || !c.warnings.some((w) => w.code === k && /[а-яё]/i.test(w.text)); });
    ok(!quiet.length, '3 what is allowed and will not look as meant is told: ' + Object.keys(warned).join(', '), quiet.map((k) => { const d = copy(EXAMPLE); warned[k](d); return k + ' ' + J(D.check(d)).slice(0, 300); }).join('; '));
}

/* ---------------- 4. hostile input ---------------- */
function hostile() {
    const slow = [], thrown = [], wrong = [];
    const t = (what, fn, want) => {
        const at = clock.realNow();
        let r = null;
        try { r = fn(); } catch (e) { thrown.push(what + ': ' + (e && e.message)); return; }
        const ms = clock.realNow() - at;
        if (ms > 400) slow.push(what + ' ' + ms + ' ms');
        const got = r.errors ? codes(r)[0] : r.bad ? r.bad.code : 'ok';
        if (want.indexOf(got) < 0) wrong.push(what + ': ' + got);
    };
    const nest = (n, a, b) => a.repeat(n) + '1' + b.repeat(n);
    t('30,000 lists in one another', () => D.parse(nest(30000, '[', ']')), ['type', 'depth', 'json']);        // Node 8's own reader gives up first
    t('10,000 objects in one another', () => D.parse('{"edit":' + nest(10000, '{"a":', '}') + '}'), ['depth', 'json']);
    t('a tree of lists', () => D.parse('{"edit":[' + Array(9000).fill('[]').join() + ']}'), ['values']);
    t('10 MB', () => D.parse('{"a":"' + 'x'.repeat(1e7) + '"}'), ['bytes']);
    t('10 MB of emoji', () => D.parse('\ud83d\ude00'.repeat(2500000)), ['bytes']);
    t('20,000 keys', () => D.parse('{' + Array.from({ length: 5400 }, (x, i) => '"k' + i + '":1').join() + '}'), ['values', 'bytes', 'ok', 'format']);
    t('no JSON', () => D.parse('{"format":'), ['json']);
    t('nothing', () => D.parse(''), ['json']);
    ['null', '5', '"x"', '[]', 'true'].forEach((s) => t('JSON ' + s, () => D.parse(s), ['type']));
    t('1e999', () => D.parse(J(EXAMPLE).replace('"rev":1', '"rev":1e999')), ['type']);
    ['__proto__', 'constructor', 'prototype'].forEach((k) => ['{"' + k + '":{"x":1},"format":"catdash"}', J(EXAMPLE).replace('"palette":{', '"palette":{"' + k + '":{"fg":1},'), J(EXAMPLE).replace('"type":"map"', '"' + k + '":1,"type":"map"')]
        .forEach((s, i) => t(k + ' ' + i, () => D.parse(s), ['key'])));
    const loop = copy(EXAMPLE); loop.edit = loop;
    t('a circle', () => D.check(loop), ['depth', 'values']);
    [undefined, null, 5, 'x', [], () => 1, NaN, true, Symbol && null].forEach((v) => t('check(' + String(v) + ')', () => D.check(v), ['type']));
    const odd = copy(EXAMPLE); odd.edit = { f: () => 1 };
    // what stands behind the speed was once counted with a list that every plate doubled: 24 took all the memory of the process
    [24, 62].forEach((n) => {
        const under = (fill) => { const d = D.blank('u_abc123'); d.elements = plates(n, fill).concat(speedAt()); return () => D.check(d); };
        const grey = (i) => ('0' + (i * 37 % 200).toString(16)).slice(-2).repeat(3);
        t(n + ' equal plates under the speed', under(() => '#101010'), ['layers']);
        t(n + ' different ones', under((i) => '#' + grey(i)), ['speed_pale', 'speed_busy', 'layers']);
        t(n + ' half clear ones', under((i) => '#' + grey(i) + '80'), ['speed_pale', 'speed_busy']);
        t(n + ' equal half clear ones', under(() => '#10101080'), ['layers']);
    });
    t('a function in it', () => D.check(odd), ['type']);
    const trap = copy(EXAMPLE); Object.defineProperty(trap, 'name', { enumerable: true, get() { throw new Error('trap'); } });
    t('a key that throws', () => D.check(trap), ['checker']);
    ok(!thrown.length && !slow.length && !wrong.length, '4 hostile input: a refusal with its code, no throw, none over 0.4 s', J([thrown, slow, wrong]));
    ok(({}).x === undefined && ({}).fg === undefined, '4 nothing leaked into Object.prototype');
    // what a refusal says of a stranger's words is short and plain
    const say = copy(EXAMPLE); say['<img src=x onerror=1>'] = 1;
    const line = D.check(say).errors[0];
    ok(line.code === 'key' && !/[<>=]/.test(line.text) && line.text.length < 80, '4 a refusal repeats no markup of the file', J(line));
}

/* ---------------- 5, 6: files that pass ---------------- */
const byId = (l, id) => l.widgets.find((w) => w.id === id);
const TOKENS = {};
S.SOURCES.forEach((s) => { TOKENS['{{' + s.token + '}}'] = true; if (s.unitText) (s.unitText.match(/\{\{[^}]*\}\}/g) || []).forEach((u) => { TOKENS[u] = true; }); });
['{{time}}', '{{ampm}}', '{{range}}', '{{u:distLc}}', '{{ambientN}}', '{{u:temp}}', '{{alertHead}}', '{{alertTitle}}', '{{alertSub}}'].forEach((t) => { TOKENS[t] = true; });
const checker = new Layouts(path.join(__dirname, 'nowhere'), { info() {}, warn() {}, error() {} }, [1920, 720], 'panel');
/** Null, or what is wrong with the layout of a document that passed. */
function wrongWith(doc) {
    const before = J(doc), a = D.compile(doc, {}), l = a.layout;
    if (J(doc) !== before) return 'the document was changed';
    if (J(a) !== J(D.compile(JSON.parse(before)))) return 'two runs, two layouts';
    if (l.theme !== a.theme || l.name !== doc.id || l.own !== true) return 'theme, name or own';
    try { checker._validate(l, doc.id); } catch (e) { return 'the engine refuses it: ' + e.message; }
    const plate = l.widgets.filter((w) => /^sys_alert_/.test(w.id)), rest = l.widgets.filter((w) => plate.indexOf(w) < 0), at = Object.assign({ x: 610, y: 496, w: 700, h: 160 }, doc.alert);
    if (plate.length !== 5 || !plate.every((w) => w.conn === 3 && w.class === 'overlay' && w.z >= 90 && /^alert(Up|Red|Amber)$/.test(w.showWhen))) return 'the plate';
    if (!['sys_alert_red', 'sys_alert_amber'].every((id) => { const w = byId(l, id); return w && w.x === at.x && w.y === at.y && w.w === at.w && w.h === at.h; })) return 'the plate\'s place';
    if (rest.some((w) => w.conn === 3 || w.class || !(w.z >= 0 && w.z < 90))) return 'something beside or over the plate';
    if (!rest.some((w) => w.type === 'text' && w.text.indexOf('{{speed}}') >= 0 && !w.showWhen && /@(\d+)$|^c_speed$|^n_speed$|_|^[a-z]+$/.test(w.font))) return 'no speed that always shows';
    const token = rest.concat(plate).filter((w) => w.type === 'text').map((w) => (w.text.match(/\{\{[^}]*\}\}|[{}]/g) || []).find((t) => !TOKENS[t])).find((t) => t);
    if (token) return 'token ' + token;
    const colour = l.widgets.map((w) => ['color', 'fill', 'line', 'dot', 'trackColor', 'lineColor', 'glowColor'].concat(w.colors || []).map((k) => (w.colors && w.colors.indexOf(k) >= 0 ? k : w.type === 'rim' && k === 'line' ? null : w[k])).find((c) => typeof c === 'string' && !Array.isArray(a.theme[c]))).find((c) => c);
    if (colour) return 'a colour the theme has not: ' + colour;
    if (l.widgets.some((w) => w.y + w.h > 660 && !w.stripRow && plate.indexOf(w) < 0)) return 'something on the strip';
    if (l.widgets.some((w) => w.stripRow && w.x < 1460 && w.x + w.w > 1380)) return 'the strip over BMW\'s gear';
    for (const list of C.variants(l.widgets)) {
        const mine = C.plan(list, l.packWaste), its = HudApp.planBudget(list, [1920, 720], l.packWaste);
        if (J(mine.counts) !== J(its.counts) || mine.pixels !== its.imageBytes) return 'layers counted as ' + mine.counts + ', the engine has ' + its.counts;
        if (its.counts.some((n) => n > 8)) return 'over 8 layers: ' + its.counts;
    }
    return null;
}
function goodOnes() {
    const bad = [];
    [{ f: 'example.json', doc: EXAMPLE }].concat(TEMPLATES, [{ f: 'blank()', doc: D.blank('u_abc123') }]).forEach((t) => {
        const c = D.check(t.doc), w = c.ok ? wrongWith(t.doc) : J(c.errors);
        if (w) bad.push(t.f + ': ' + w);
        else if (t.f !== 'example.json' && c.warnings.length) bad.push(t.f + ' warns: ' + J(c.warnings));
        else console.log('     ' + t.f + ': ' + t.doc.elements.length + ' elements, layers ' + c.cost.conns.join('+') + ', shader ' + c.cost.shader + ', ' + (c.cost.pixels / 1048576).toFixed(1) + ' MiB, share ' + c.cost.share + ' (' + c.cost.tight + ')');
    });
    ok(TEMPLATES.length >= 5 && !bad.length, '5 the example, the ' + TEMPLATES.length + ' templates and the empty one pass, without a warning', bad.join('; '));
    // what an editor puts down when an element is added: the table's own beginnings
    const poor = Object.keys(D.ELEMENTS).filter((type) => {
        const d = D.blank('u_abc123'), e = { id: 'new', type }, K = D.ELEMENTS[type].keys;
        Object.keys(K).forEach((k) => { if (K[k].def !== undefined) e[k] = copy(K[k].def); });
        if (type === 'shape') e.fill = '@track';
        if (type !== 'rim') Object.assign(d.elements[0], { x: 20, y: 470, w: 240, h: 90, font: { face: 'calm', px: 100 } });
        d.elements.push(e); d.need = D.needOf(d.elements);
        const c = D.check(d), w = c.ok ? wrongWith(d) : J(c.errors);
        if (w || c.warnings.length) bad.push(type + ': ' + (w || J(c.warnings)));
        return !!w || c.warnings.length > 0;
    });
    ok(!poor.length && J(D.needOf(TEMPLATES.find((t) => t.f === 't_map.json').doc.elements.concat([null, { type: 'constructor' }]))) === '["rim"]', '5 every element as the table begins it is good; needOf() says what a file needs', bad.join('; '));
    const map = compiledRoles();
    ok(!map, '5 the warning\'s own colours do not come from the file\'s palette', map);
}
function compiledRoles() {
    const d = D.blank('u_abc123');
    Object.assign(d.palette, { fg: '#FFFFFF', dim: '#000000', accent: '#000000', track: '#000000' });
    const a = D.compile(d), used = a.layout.widgets.filter((w) => /^sys_alert_/.test(w.id)).map((w) => w.color || w.fill);
    return used.every((c) => ['bg', 'ink', 'plate', 'plate2'].indexOf(c) >= 0) && D.compile(D.blank('u_abc123')).theme.plate.join() === a.theme.plate.join() ? '' : J(used);
}

/** Every value of a document as [holder, key]. */
function values(doc) {
    const out = [], todo = [doc];
    while (todo.length) { const v = todo.pop(); Object.keys(v).forEach((k) => { out.push([v, k]); if (v[k] && typeof v[k] === 'object') todo.push(v[k]); }); }
    return out;
}
const JUNK = [null, true, false, -1, 0, 1.5, 1e308, 65535, '', 'x', '@hot', '#FFFFFF', '{speed}', [], {}, [[]], long(400), '\u0000', { mode: ['sport'] }, [1, 2, 3, 4]];
/** One spoiled copy of a good file. */
function spoiled(doc) {
    const d = copy(doc);
    for (let n = int(1, 3); n > 0; n--) {
        const all = values(d), at = pick(all), how = int(0, 9);
        if (how < 6) at[0][at[1]] = copy(pick(JUNK));
        else if (how < 7) { if (Array.isArray(at[0])) at[0].splice(Number(at[1]), 1); else delete at[0][at[1]]; } else if (how < 8) at[0][pick(['x', 'when', 'group', 'zz', 'type'])] = copy(pick(JUNK));
        else { const other = pick(all); at[0][at[1]] = copy(other[0][other[1]]); }
        if (J(d).length > 60000) break;
    }
    return d;
}
/** A random file made by the tables: most are good, some break a rule. */
function random(i) {
    const col = () => pick(D.ROLES.map((r) => '@' + r.id).concat(['#FFFFFF', '#40E0D0', '#80FF00C0', '#101418', '#FF8000']));
    const value = (k, q) => {
        if (q.kind === 'int' || q.kind === 'pos') return int(q.min, Math.min(q.max, q.min + (rnd() < 0.7 ? 60 : 1e6)));
        if (q.kind === 'number') return Math.round((q.min + rnd() * (q.max - q.min)) * 10) / 10;
        if (q.kind === 'bool') return rnd() < 0.5;
        if (q.kind === 'color') return col();
        if (q.kind === 'enum' || q.kind === 'source') return pick(q.options).id;
        return undefined;
    };
    const d = D.blank('u_' + ('00000' + i.toString(36)).slice(-6));
    d.strip = pick(['own', 'none']); d.need = ['arc', 'rim'];
    if (rnd() < 0.3) d.alert = { x: int(0, 1220), y: int(120, 500), w: int(500, 700), h: 160 };
    ['fg', 'dim', 'accent', 'track', 'line', 'cold', 'warm'].forEach((k) => { if (rnd() < 0.4) d.palette[k] = pick(['#FFFFFF', '#C0D0E0', '#FFB000', '#30D0FF', '#80808080']); });
    const cond = () => (rnd() < 0.5 ? { mode: [pick(D.CONDITIONS.modes).id] } : { is: pick(D.CONDITIONS.is).id });
    if (rnd() < 0.5) d.groups = [{ id: 'g', name: 'Группа', when: [cond()] }];
    const s = d.elements[0], face = pick(['calm', 'cond', 'wide', 'seg', 'label', 'calmgear']);
    Object.assign(s, { x: int(0, 1300), y: int(100, 420), w: int(300, 620), h: int(100, 230), font: { face, px: int(80, face === 'label' ? 60 : 200) }, align: pick(['left', 'center', 'right']) });
    if (face === 'label') s.font = { face: 'calm', px: int(80, 150) };
    if (rnd() < 0.9) {                      // most speeds fit their box and stand clear of the warning
        const k = X.inkOf(s); s.w = Math.max(s.w, k.ink.w); s.h = Math.max(s.h, F.cell(k.f)); s.x = Math.min(s.x, 1920 - s.w);
        if (d.alert) d.alert.y = int(480, 500);
        s.y = Math.max(100, Math.min(s.y, (d.alert ? d.alert.y : 496) - s.h));
    }
    for (let n = int(0, rnd() < 0.8 ? 14 : 50), j = 0; j < n; j++) {
        const type = pick(['text', 'text', 'text', 'text', 'bar', 'bar', 'shape', 'icon', 'arc', 'lights', 'turn'].concat(rnd() < 0.2 ? ['gball', 'map', 'rim'] : [])), T = D.ELEMENTS[type], e = { id: 'e' + j, type };
        Object.keys(T.keys).forEach((k) => { if (T.keys[k].required || rnd() < 0.4) { const v = value(k, T.keys[k]); if (v !== undefined) e[k] = v; } });
        if (type !== 'rim' && type !== 'map') { e.w = int(20, 360); e.h = int(12, 90); e.x = int(0, 1920 - e.w); e.y = int(90, 660 - e.h); }
        if (type === 'map') { const w = D.SHAPES.find((q) => q.id === e.shape); e.x = int(0, 1920 - w.w); e.y = int(0, 660 - w.h); }
        if (type === 'text') {
            const src = pick(D.SOURCES), label = rnd() < 0.5;
            e.text = label ? pick(['OIL ', 'A', 'Trip: ', 'МАСЛО ']) + '{' + src.id + '}' : '{' + src.id + '}' + (src.unitText !== null && rnd() < 0.5 ? ' {' + src.id + '.unit}' : '');
            const f = F.withLetters(X.template(e.text).letters);
            if (!f.length) { e.text = 'OK'; f.push('label'); }
            const id = pick(f); e.font = { face: id, px: int(14, Math.min(40, D.FACES.find((q) => q.id === id).max)) };
        }
        if (type === 'bar' || type === 'arc') {
            const src = pick(D.SOURCES.filter((q) => q.max > q.min && T.keys.src.options.some((o) => o.id === q.id))); e.src = src.id; e.min = src.min; e.max = src.max; delete e.zones;
            if (type === 'bar' && rnd() < 0.5) e.zones = [{ from: (src.min + src.max) / 2, color: col() }];
            if (type === 'arc') { e.band = int(2, 6); e.start = int(0, 359); }
            else { e.segments = int(1, 12); e.gap = int(0, 1); if (e.dir === 'up') { e.w = 20; e.h = 90; } }
        }
        if (type === 'shape' && !e.fill) e.fill = col();
        if (rnd() < 0.2 && d.groups.length) e.group = 'g';
        if (rnd() < 0.2) e.when = [cond()].concat(rnd() < 0.3 ? [Object.assign(cond(), { not: true })] : []);
        if (rnd() < 0.5) d.elements.unshift(e); else d.elements.push(e);
    }
    if (rnd() < 0.7) { const box = D.compile ? X.inkOf(s).ink : s; d.elements = d.elements.filter((e) => e === s || e.type === 'map' || e.type === 'rim' || !(e.x < box.x + box.w && box.x < e.x + e.w && e.y < box.y + box.h && box.y < e.y + e.h)); }
    return d;
}
const PASSED = [];
function crowd() {
    const bad = [], why = {};
    let slow = 0, good = 0, worst = 0;
    const tryOne = (d, what) => {
        const at = clock.realNow();
        let c = null;
        try { c = D.check(d); } catch (e) { bad.push(what + ' threw ' + e.message); return false; }
        const ms = clock.realNow() - at;
        worst = Math.max(worst, ms); if (ms > 1500) slow++;
        if (codes(c).indexOf('checker') >= 0) { bad.push(what + ': the checker itself failed: ' + J(d).slice(0, 200)); return false; }
        codes(c).forEach((k) => { why[k] = (why[k] || 0) + 1; });
        if (!c.ok) return false;
        let w = null;
        try { w = wrongWith(d); } catch (e) { w = 'threw ' + (e && e.stack || e); }
        if (w) bad.push(what + ': ' + w);
        return true;
    };
    const from = [EXAMPLE, D.blank('u_abc123')].concat(TEMPLATES.map((t) => t.doc));
    let left = 0;
    for (let i = 0; i < 2000; i++) if (tryOne(spoiled(from[i % from.length]), 'spoiled ' + i)) left++;
    ok(!bad.length && left > 50 && left < 1900, '6 2,000 spoiled files: no throw; ' + left + ' still pass, and what they compile to is sound', bad.slice(0, 5).join('; '));
    bad.length = 0;
    for (let i = 0; i < 1000; i++) { const d = random(i); if (tryOne(d, 'random ' + i)) { good++; PASSED.push(d); } }
    ok(!bad.length && good > 250, '6 1,000 random files: no throw; ' + good + ' pass, and what they compile to is sound', good + '; ' + bad.slice(0, 5).join('; '));
    if (VERBOSE) console.log('     refused for: ' + J(why));
    ok(!slow, '6 none took over 1.5 s to check (the longest ' + worst + ' ms)');
}

/* ---------------- 7. in the real engine ---------------- */
const upOf = (h) => h.clients.map((c) => Array.from(c.layers.values()).filter((l) => l.kind !== 'asset').length);
async function driven() {
    const docs = {}, wrong = [];
    TEMPLATES.concat([{ doc: EXAMPLE }]).forEach((t) => { docs[t.doc.id] = t.doc; });
    PASSED.sort((a, b) => b.elements.length - a.elements.length).filter((d, i) => i < 25 || i % 12 === 0).slice(0, 60).forEach((d) => { docs[d.id] = d; });
    const E = await engine({ dash: { has: (id) => !!docs[id], load: (id) => D.compile(docs[id]) }, values: { c_mapNight: '60' } }), h = E.h;
    h._sunNight = () => true;           // the night's colours and the map's dark layer, the most the engine adds
    let n = 0, dimmed = 0;
    for (const id of Object.keys(docs)) {
        await E.pick(id, 200);
        const say = (w) => wrong.push(id + ': ' + w);
        if (h.activeName !== id || h.fallback || h.problem) { say('not drawn: ' + J([h.activeName, h.fallback, h.problem])); continue; }
        if (h.themeName !== id || !h.nightOn) say('its own colours, dimmed: ' + h.themeName);
        // the checker's night is the engine's: every colour of the file and of the palette
        const N = X.colours(docs[id]), off = Object.keys(h.theme).filter((k) => /^c_/.test(k) || k === 'hot' || D.PALETTE[k]).filter((k) => J(h.theme[k]) !== J(N.night(/^c_/.test(k) ? '#' + k.slice(2) : '@' + k)));
        dimmed += Object.keys(h.theme).filter((k) => /^c_/.test(k) && J(h.theme[k]) !== J(D.compile(docs[id]).theme[k])).length;
        if (off.length) say('another night than the checker\'s: ' + off.map((k) => k + ' ' + h.theme[k]).join());
        h.demo.start(0);
        let most = upOf(h);
        for (const s of [{ map: true }, { mode: ['sport', 'individual'] }, { warn: { head: 'CHECK CONTROL', title: 'Давление в шине', sub: 'Проверьте', red: false } }, { warn: { head: 'STOP', title: 'Oil', sub: '', red: true } }, { map: false }, { mode: ['comfort', null] }]) {
            if (s.map !== undefined) await E.map(s.map);
            if (s.mode) { h.driveMode = s.mode[0]; h.driveVariant = s.mode[1]; }
            if (s.warn) await E.warn(s.warn, 200);
            await clock.tick(n < 6 ? 6000 : 700);
            if (h.activeName !== id) { say('left while driving: ' + J([s, h.activeName, h.fallback])); break; }
            upOf(h).forEach((k, i) => { most[i] = Math.max(most[i], k); });
            const up = h.widgets.get('sys_alert_' + (s.warn && s.warn.red ? 'red' : 'amber')), title = h.widgets.get('sys_alert_title');
            if (s.warn && !(up && up.vis === true && title && /^(Давление в шине|Oil)\|plate/.test(String(title.last)))) say('the warning does not show: ' + J([up && up.vis, title && title.last]));
        }
        await E.warn(null);
        if (most.some((k) => k > HudApp.LAYER_BUDGET)) say('layers ' + most.join('+'));
        const sp = Array.from(h.widgets.values()).find((x) => x.w.type === 'text' && /\{\{speed\}\}/.test(x.w.text) && !x.w.showWhen);
        if (!sp || !/^\D*\d+/.test(String(sp.last))) say('the speed: ' + (sp && sp.last));
        h.demo.stop('next');
        n++;
    }
    ok(!wrong.length && n > 30 && dimmed > 5 && !E.errors().length && !clock.thrown.length, '7 ' + n + ' dashboards drawn and driven by the engine at night, with a map, a mode and two warnings: the speed and the warning there, at most 8 layers a connection',
        wrong.slice(0, 5).concat(E.errors().slice(0, 2), clock.thrown.slice(0, 2)).join('; '));
    const named = E.logs.filter((l) => /Группа|Минимум|Ретро|Карта|e_[a-z]/.test(l));
    ok(!named.length, '7 the log has no name and no part of a dashboard, only its id', named[0]);
    E.stop();
}

/** What texts send, in the busiest five seconds of the demo drive, KB/s: the renderer's queue against cost.js FLOW and the limit. */
async function flowing() {
    const docs = {};
    let on = false, sum = 0;
    const E = await engine({ dash: { has: (id) => !!docs[id], load: (id) => D.compile(docs[id]) }, sent: (c, m) => { if (on) sum += Buffer.isBuffer(m) ? m.length : Buffer.byteLength(String(m)); } });
    const run = async (id) => {
        const per = [];
        await E.pick(id, 2500);
        E.h.demo.start(0);
        await clock.tick(500);
        on = true;
        for (let i = 0; i < 55; i++) { sum = 0; await clock.tick(1000); per.push(sum / 1024); }
        on = false;
        const up = E.h.activeName === id;
        E.h.demo.stop('next'); await clock.tick(100);
        const five = per.map((x, i) => per.slice(i, i + 5)).filter((l) => l.length === 5).map((l) => l.reduce((a, x) => a + x, 0) / 5);
        return { up, most: Math.max.apply(null, five), mean: per.reduce((a, x) => a + x, 0) / per.length };
    };
    const one = (id, els) => { const d = Object.assign(D.blank(id), { strip: 'none', elements: els }); docs[id] = d; return d; };
    const off = [], said = [];
    // the ones that change all the time by their busiest five seconds, the slow ones (the demo's oil jumps, a car's does not) by the mean
    const list = [['speed', 'most'], ['rpm', 'most'], ['boost', 'most'], ['oil', 'mean'], ['coolant', 'mean'], ['gear', 'most']];
    for (let i = 0; i < list.length; i++) {
        const s = list[i][0], d = one('u_flow0' + i, [{ id: 'a', type: 'text', x: 400, y: 200, w: 900, h: 200, text: '{' + s + '}', font: s === 'gear' ? { face: 'calmgear', px: 110 } : { face: 'cond', px: 92 }, align: 'center' }]);
        const k = X.inkOf(d.elements[0]), r = await run(d.id), rate = r[list[i][1]] / (k.ink.w * k.ink.h * 4 / 1024);
        said.push(s + ' ' + rate.toFixed(2));
        if (!r.up || rate > C.FLOW[s] * 1.05 || (list[i][1] === 'most' && s !== 'gear' && rate < C.FLOW[s] * 0.9)) off.push(s + ': ' + rate.toFixed(2) + ', the table ' + C.FLOW[s]);
    }
    ok(!off.length, '7 how often the numbers change: cost.js FLOW as the engine sends them (' + said.join(', ') + ' a second)', off.join('; '));
    const track = await run('track'), low = [];
    for (const t of TEMPLATES.concat([{ f: 'blank()', doc: D.blank('u_flow99') }, { f: 'red', doc: Object.assign(D.blank('u_flow98'), { elements: speedAt({ shift: 'red' }).concat([{ id: 'g', type: 'text', x: 1300, y: 200, w: 168, h: 86, text: '{gear}', font: { face: 'calmgear', px: 110 }, shift: 'red' }]) }) }])) {
        docs[t.doc.id] = t.doc;
        const r = await run(t.doc.id), c = D.check(t.doc).cost.flow;
        if (!r.up || r.most > c * 1.1) low.push(t.f + ': counted ' + c + ', sent ' + r.most.toFixed(0));
    }
    ok(!low.length, '7 ... and no template sends more than its cost says', low.join('; '));
    ok(track.up && D.LIMITS.flow > track.most && D.LIMITS.flow < track.most * 1.15 && D.LIMITS.flow <= 2000, '7 the limit (' + D.LIMITS.flow + ' KB/s) is what the heaviest built-in theme sends (Track: ' + track.most.toFixed(0) + ') and under what the renderer takes at worst (2000)', J(track));
    E.stop();
}

/* ---------------- 8. the engine's side ---------------- */
async function engineSide() {
    const good = D.blank('u_good01'), icon = Object.assign(D.blank('u_icon01'), {});
    icon.elements.push({ id: 'i', type: 'icon', icon: 'fuel', x: 300, y: 300, w: 40, h: 40, when: [{ mode: ['sport'] }] }, plain('t', { when: [{ mode: ['sport', 'comfortplus'] }] }), plain('n', { x: 200, when: [{ mode: ['sport'], not: true }] }));
    const docs = { u_good01: good, u_icon01: icon, b_ours: Object.assign(D.blank('b_ours'), {}) };
    let gone = {}, broken = {};
    const dash = { has: (id) => { if (id === 'u_trap01') throw new Error('x'); return !!docs[id] && !gone[id]; }, load: (id) => { if (broken[id]) throw new Error('disk'); return D.compile(docs[id]); }, title: (id) => docs[id].name };
    const E = await engine({ dash }), h = E.h;
    await E.pick('gt3');
    const drawn = [];
    for (const id of ['u_good01', 'b_ours', 'u_nofile', 'u_trap01', 'u_GOOD01', '../x', 'gt3']) { await E.pick(id); drawn.push(h.activeName); }
    const def = E.store.item('c_hudLayout').default;
    ok(J(drawn) === J(['u_good01', 'b_ours', def, def, def, def, 'gt3']), '8 the theme setting takes an own dashboard while its file is good; else its default', J(drawn));
    E.store.set('c_byMode', true); E.store.set('c_inSport', 'u_good01'); E.store.set('c_inSportInd', 'b_ours'); E.store.set('c_inComfort', 'gt3');
    const by = [['sport', null], ['sport', 'individual'], ['comfort', null]].map((m) => { h.driveMode = m[0]; h.driveVariant = m[1]; return h._chosenName(); });
    ok(J(by) === J(['u_good01', 'b_ours', 'gt3']), '8 by drive mode too, SPORT INDIVIDUAL\'s own setting with it', J(by));
    E.store.set('c_byMode', false); h.driveMode = 'comfort'; h.driveVariant = null;

    await E.pick('gt3'); await E.pick('u_good01');
    ok(h.lastGood === 'gt3', '8 an own dashboard never becomes the stand-in for a broken theme', h.lastGood);
    broken.u_good01 = true; await E.pick('u_icon01'); await E.pick('u_good01');
    ok(h.activeName === 'gt3' && h.fallback && h.fallback.from === 'u_good01' && !h.problem, '8 one that will not load: the last built-in theme is drawn in its place', J([h.activeName, h.fallback, h.problem]));
    broken = {}; gone = { u_good01: true }; await E.pick('gt3'); await E.pick('u_good01');
    ok(h.activeName === def, '8 one whose file is gone: the default theme', h.activeName);
    gone = {}; await E.pick('gt3'); await E.pick('u_good01');
    ok(h.activeName === 'u_good01' && /Мои приборы/.test(h.statusText()), '8 the file back: drawn again; the page is told its name', h.statusText());

    // conditions
    const know = D.CONDITIONS.is.reduce((a, c) => a.concat([c.when, c.not]), []), odd = ['later', '!later', 'oil>120', 'mode:', 'mode:SPORT', ''];
    const now = (sw) => h._shownNow({ showWhen: sw });
    h.ownUp = true;
    const garbage = odd.filter((s) => now(s) !== false), pairs = D.CONDITIONS.is.filter((c) => c.not === '!' + c.when).filter((c) => now(c.when) === now(c.not));
    ok(!garbage.length && !pairs.length && now(undefined) === true && know.length === 12, '8 a condition the app does not know hides; the ' + know.length + ' it knows answer yes or no', J([garbage, pairs, know]));
    h.ownUp = false;
    ok(odd.every((s) => now(s) === true), '8 ... and in a built-in theme shows, as always');
    h.ownUp = true;
    const ids = [], many = [];
    ['comfort', 'sport', 'eco'].forEach((m) => [null, 'plus', 'individual', 'adaptive'].forEach((v) => {
        h.driveMode = m; h.driveVariant = v;
        const hold = D.CONDITIONS.modes.filter((x) => now('mode:' + x.id)), not = D.CONDITIONS.modes.filter((x) => !now('!mode:' + x.id));
        if (hold.length !== 1 || J(hold) !== J(not)) many.push(m + ' ' + v); else if (ids.indexOf(hold[0].id) < 0) ids.push(hold[0].id);
    }));
    h.driveMode = null; h.driveVariant = null;
    ok(!many.length && ids.length === D.CONDITIONS.modes.length && !D.CONDITIONS.modes.some((x) => now('mode:' + x.id)), '8 every drive mode of the car is one of the ' + ids.length + ' names, none before the car has said', J([many, ids]));
    const wider = [];
    /** The names a source can write, against the letters and the widest text the format has for it. */
    const said = (id, list) => list.forEach((t) => F.withLetters(S.BY_ID[id].letters).forEach((f) => {
        const p = F.pick(f, 24, S.BY_ID[id].letters);
        if (t.split('').some((c) => S.BY_ID[id].letters.indexOf(c) < 0) || F.measure(p, t, 0) > F.measure(p, S.BY_ID[id].wide, 0)) wider.push(id + ' ' + J(t) + ' ' + f);
    }));
    const allText = [];
    ['comfort', 'sport', 'eco'].forEach((m) => [null, 'plus', 'individual', 'adaptive'].forEach((v) => allText.push(HudApp.modeText(m, v, true) || '')));
    const badge = require(path.join(SHARED, 'badges.js')), models = badge.SERIES.reduce((a, x) => a.concat(x[1]), []);
    said('mode', allText); said('badge', models.map((m) => badge.text(m, true)).concat(models));
    ok(models.length > 50 && !wider.length, '8 every mode\'s and model\'s name: its letters known to the format, none wider than it reckons', wider.slice(0, 6).join('; '));

    // an icon inside a shared picture obeys its condition, as a text does
    h.driveMode = 'comfort';
    await E.pick('u_icon01', 1500);
    const at = (id) => h.widgets.get('e_' + id), state = () => [!!at('i').gone, String(at('t').last).split('|')[0], String(at('n').last).split('|')[0]].join();
    const a = state(); h.driveMode = 'sport'; await clock.tick(1500); const b = state(); h.driveMode = 'comfort'; h.driveVariant = 'plus'; await clock.tick(1500); const c = state();
    ok(!!at('i').sheet && a === 'true,,A' && b === 'false,A,' && c === 'true,A,A', '8 an icon and texts with a mode come and go with it, without a rebuild', J([a, b, c]));

    // each source is one the engine knows
    h.demo.start(20000); await clock.tick(500);
    const lost = S.SOURCES.filter((s) => { const v = h._resolve('{{' + s.token + '}}'); return typeof v !== 'string' || /[{}]/.test(v) || (s.wide !== null && s.id !== 'ampm' && s.id !== 'badge' && !v.length); }).map((s) => s.id);
    const units = S.SOURCES.filter((s) => s.unitText && /[{}]/.test(h._resolve(s.unitText))).map((s) => s.id);
    const wide = [];
    ['metric', 'us'].forEach((u) => { E.store.set('units', u); S.SOURCES.forEach((s) => { const v = h._resolve('{{' + s.token + '}}') + (s.unitText ? h._resolve(s.unitText) : ''); if (s.wide !== null) v.split('').forEach((ch) => { if ((s.letters + (S.UNIT_LETTERS[s.unitText] || s.unitText || '')).indexOf(ch) < 0) wide.push(s.id + ' ' + J(v)); }); }); });
    ok(!lost.length && !units.length && !wide.length, '8 the engine knows every source and unit, and writes them with the letters the format says', J([lost, units, wide.slice(0, 5)]));
    const sig = S.SOURCES.filter((s) => s.signal).filter((s) => { const v = h._raw(s.signal); return !(v === null || v === undefined || (typeof v === 'number' && isFinite(v))); }).map((s) => s.id);
    ok(!sig.length, '8 every scale\'s signal is one the engine reads', sig.join());
    ok(!E.errors().length && !clock.thrown.length, '8 no error in the log', E.errors().concat(clock.thrown)[0]);
    E.stop();

    const same = ['u_abc123', 'u_abc12', 'u_ABC123', 'b_x', 'b_', 'b_' + long(22), 'b_' + long(23), 'track', 'u_abc123\n', '../u_abc123', ''].filter((s) => Layouts.isOwn(s) !== D.DASH_ID.test(s));
    ok(!same.length && !Layouts.isOwn(5), '8 layouts.js and the format agree on what an id is', J(same));
    const H = await engine({ hud: true, dash, values: { h_hudLayout: 'u_good01' } });
    ok(H.h.activeName !== 'u_good01' && !!H.h.activeName && !H.h.problem, '8 the HUD\'s engine has none of them', H.h.activeName);
    H.stop();
}

(async () => {
    tables();
    reckoning();
    rules();
    hostile();
    goodOnes();
    crowd();
    await driven();
    await flowing();
    await engineSide();
    console.log('\n' + passed + ' passed, ' + failed + ' failed');
    process.exit(failed ? 1 : 0);
})().catch((e) => { console.log('FAIL the check itself: ' + (e && e.stack || e)); process.exit(1); });
