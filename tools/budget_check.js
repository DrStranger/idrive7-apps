'use strict';
/**
 * budget_check.js - the line of tools/shader_budget.js itself (0.45.1): node tools/budget_check.js [--verbose]
 *
 *   1. the Map theme's shader of 0.45.0, which took the display of a car down twice, fails on every count there is for it
 *   2. Track, hours on that car, passes; so does every other built-in theme, and none is on trial that need not be
 *   3. each rule by itself, on small shaders: a loop's trigonometry (also through a function), an element picked in a loop
 *   4. the parts of shared/fx_parts.js: whole px, inside their widget, two mirrored halves of one shader, every uniform declared
 * Plain Node 8 (the car's 8.16.2) or later; no network.
 */
const fs = require('fs');
const path = require('path');
const B = require('./shader_budget.js');
const FxParts = require('../shared/fx_parts.js');
const rim = require('../shared/dash/rim.js');
const VERBOSE = process.argv.indexOf('--verbose') >= 0;
let passed = 0, failed = 0;
const ok = (cond, what, why) => { if (cond) { passed++; if (VERBOSE) console.log('ok   ' + what); } else { failed++; console.log('FAIL ' + what + (why ? ': ' + why : '')); } };
const DIR = path.join(__dirname, '..', 'apps', 'cat_clusters', 'panel', 'layouts');
const names = fs.readdirSync(DIR).map((f) => f.replace('.json', '')).filter((n) => ['grid', 'mapcal', 'bmwdials'].indexOf(n) < 0);
const layout = (n) => JSON.parse(fs.readFileSync(path.join(DIR, n + '.json'), 'utf8'));

const old = fs.readFileSync(path.join(__dirname, 'fixtures', 'shaders', 'rimmap_0_45_0.glsl'), 'utf8'), was = B.layer(old, 1920, 660, 'panel'), has = B.constructs(old);
ok(has.length === 2, '1 Map of 0.45.0 has both constructs', has.join('; '));
ok(was.uniforms > B.RAN.uniforms && was.load > B.RAN.load, '1 Map of 0.45.0 is beyond the figures too (' + was.uniforms + ' vectors, load ' + was.load + ')');

names.forEach((n) => {
    const t = B.themeLoad(layout(n));
    ok(!t.has.length, '2 ' + n + ': none of the constructs', t.has.join('; '));
    ok(!t.over.length || B.ON_TRIAL.indexOf(n) >= 0, '2 ' + n + ': no more than what ran (' + [t.uniforms, t.load, t.theme, t.tokens].join(' / ') + ')', t.over.join());
});
const track = B.themeLoad(layout('track'));
ok(track.uniforms === B.RAN.uniforms && track.load === B.RAN.load && track.theme === B.RAN.theme, '2 Track is the line: its own figures', [track.uniforms, track.load, track.theme].join(' / '));

const sh = (body, more) => 'precision highp float;\nvarying vec2 v_uv;\nuniform vec4 u_a[8];\nuniform float u_v;\n' + (more || '') + 'void main() {\n    vec4 c = vec4(0.0);\n' + body + '\n    gl_FragColor = c;\n}\n';
[
    ['trigonometry outside a loop', sh('c.x = sin(v_uv.x);\nfor (int i = 0; i < 4; i++) c += u_a[i];'), 0],
    ['a sine in a loop', sh('for (int i = 0; i < 4; i++) { c.x += sin(float(i)); }'), 1],
    ['a loop without braces', sh('for (int i = 0; i < 4; i++) c.x += atan(v_uv.x, float(i));'), 1],
    ['a sine in a function a loop calls', sh('for (int i = 0; i < 4; i++) c.x += g(float(i));', 'float h(float x) { return cos(x); }\nfloat g(float x) { return h(x) * 2.0; }\n'), 1],
    ['the same function called once', sh('c.x = g(1.0);\nfor (int i = 0; i < 4; i++) c += u_a[i];', 'float g(float x) { return cos(x); }\n'), 0],
    ['an element picked by an "if" in a loop', sh('for (int i = 0; i < 4; i++) if (u_v > float(i)) { c = u_a[i]; }'), 1],
    ['a loop inside a branch', sh('if (u_v > 0.5) { for (int i = 0; i < 4; i++) { vec4 e = u_a[i]; c += e; } }'), 0],
    ['the same by a plain number', sh('if (u_v > 0.5) c = u_a[3];'), 0],
    ['a comment that says so', sh('// for (...) { sin(x) }\nc.x = 1.0;'), 0],
].forEach(([what, src, n]) => ok(B.constructs(src).length === n, '3 ' + what + ': ' + (n ? 'found' : 'none'), B.constructs(src).join('; ')));

const own = { type: 'rim', x: 0, y: 0, w: 1920, h: 660, line: rim.FRAME.line, zero: rim.FRAME.zero, top: rim.FRAME.top, glow: rim.FRAME.glow, gauges: rim.FRAME.gauges, melt: rim.FRAME.melt };
const all = [['an own dashboard\'s rim', own]];
names.forEach((n) => layout(n).widgets.forEach((w) => { if (FxParts.parts(w, {})) all.push([n + ' ' + w.id, w]); }));
all.forEach(([n, w]) => {
    const list = FxParts.parts(w, {}), bad = [];
    list.forEach((p, i) => {
        if (![p.x, p.y, p.w, p.h].every((v) => v === Math.floor(v)) || p.x < w.x || p.y < w.y || p.x + p.w > w.x + w.w || p.y + p.h > w.y + w.h || p.w < 1 || p.h < 1) bad.push('part ' + (i + 1) + ' at ' + [p.x, p.y, p.w, p.h]);
        const lost = B.undeclared(p.fs).concat(/NaN|undefined|Infinity/.test(p.fs) ? ['a figure that is none'] : []);
        if (lost.length) bad.push('part ' + (i + 1) + ': ' + lost);
        Object.keys(p.set || {}).concat(Object.keys(p.as || {}).map((k) => p.as[k])).forEach((u) => { if (!new RegExp('uniform \\w+ ' + u + ';').test(p.fs)) bad.push('part ' + (i + 1) + ' has no ' + u); });
        if (B.constructs(p.fs).length) bad.push('part ' + (i + 1) + ': ' + B.constructs(p.fs));
        const m = B.layer(p.fs, p.w, p.h, 'panel');
        if (m.uniforms > B.RAN.uniforms || m.load > B.RAN.load) bad.push('part ' + (i + 1) + ': ' + m.text);
    });
    ok(list.length === FxParts.count(w) && !bad.length, '4 ' + n + ': ' + list.length + ' part' + (list.length === 1 ? '' : 's') + ' in their place', bad.join('; '));
});
// Dyno's tiles without a loop, only where they are even; Track's frame stays the shader that ran on a car
{
    const w = layout('dyno').widgets.find((x) => x.id === 'frame'), with_ = (fn) => { const c = JSON.parse(JSON.stringify(w)); fn(c); return FxParts.parts(c, {}); };
    ok(FxParts.parts(w, {}).length === 1 && !/for \(/.test(FxParts.parts(w, {})[0].fs), '5 Dyno\'s tiles: one layer, no loop');
    [['one tile less', (c) => c.boxes.pop()], ['one tile elsewhere', (c) => { c.boxes[5].x += 1; }], ['one of another size', (c) => { c.boxes[2].w -= 2; }], ['one that can be switched off', (c) => { c.boxes[0].toggle = 'showBoost'; }],
        ['a map window', (c) => { c.hole = [10, 10, 50, 50]; }], ['not said to be even', (c) => { delete c.even; }]].forEach(([what, fn]) => ok(with_(fn) === null, '5 ... ' + what + ': by the type\'s own shader'));
    ok(layout('track').widgets.filter((x) => x.type === 'boxes').every((x) => FxParts.parts(x, {}) === null), '5 Track\'s frame: the shader that ran on a car');
}
console.log('budget_check: ' + passed + ' ok, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
