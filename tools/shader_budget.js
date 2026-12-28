'use strict';
/**
 * What an effect shader asks of the instrument cluster's GPU (the KOMBI), measured against shaders that ran or failed
 * on cars. Past some size the KOMBI restarts or drops our content about 2 s after the layer shows. The real limits
 * are unknown; these are the known points.
 *
 * From james10424's cars (idrive7-custom tools/shader_budget.js, ported, MIT notice below):
 *   38 texture reads (Custom HUD 0.1.15 Miku)                 restarted the KOMBI
 *   32 texture reads (Custom HUD 0.1.16 / 0.1.17)             holds
 *   8724 tokens, inlined (Custom Cluster M, one layer)         crashed the display (Nov 10 2026)
 *   7835 tokens, inlined (Custom Cluster Sport)                holds
 * Tokens are counted as the compiler sees them: comments and #ifdef'd-out code gone, every function inlined into
 * main (a function called 6 times counts 6 times), a loop's body once.
 *
 * Our own (bimmer-lab's 2020 X3, G01):
 *   8748 tokens, inlined (Cluster Themes M "mdash", one whole-panel layer)  holds (Nov 10 2026, cluster-render 0.5.3)
 * That is over the 8724 that crashed james10424's display, so tokens alone are no hard limit: past 8748 is only
 * "untested". Texture reads keep their crash mark (no conflicting data).
 *
 * Uniform vectors, two counts: "declared" (a float, vec or sampler 1, mat3 3, mat4 4, arrays by length: what a driver
 * that gives every uniform its own vec4 row uses, the worst case) and "packed" (GLSL ES 1.00 Appendix A.7's packing:
 * vec4 / mat rows whole, vec3s one row each with a float in the 4th column, vec2s two to a row, floats filling what is
 * left; samplers take texture units, not rows). About 70 with 80-step loops restarted a G21 (kit Redline README), ~22
 * ran fine; the HUD rule (Nov 13 2026): a HUD shader stays at 20 or fewer, declared, so it holds on any driver. Over
 * 20 on the HUD target is a warning ("!"); elsewhere uniform vectors are shown, not judged.
 * Loop load (shown, not judged): tokens with each constant-bound loop's body counted as often as it runs, times the
 * layer's share of the 1920 x 720 panel. Dyno 0.14.0's whole-panel "tiles" (load 8306) dropped the cluster, yet M's
 * mdash (8748) holds: static counts don't explain Dyno, so they stay numbers.
 *
 * The panel's own line (0.45.1). The theme Map as 0.45.0 drew it (one whole-panel shader, tools/fixtures/shaders/rimmap_0_45_0.glsl)
 * took the display of the owner's car (an F40) down both times it was shown there, one and two seconds after it went up. Every
 * other theme shown that day stayed up: Track for hours, Sport and BMW + map for some seconds, none longer. What in that shader
 * did it is not known: its compile time, the time of a pass or a fault of the driver, and no single figure tells it from those
 * that lived (Map of 0.44: 45 vectors, load 4632, up for a minute and a half; Sport: 6942 tokens, load 6364, up for nine seconds).
 * So there are two rules for a built-in theme, each a failure and no warning. One: nothing beyond the figures of what stayed up (RAN):
 *   uniform vectors of one shader  33    Track's "frame" (boxes), hours of driving. Map's line had 43 (45 in 0.44.0, up for two
 *                                        minutes), M view 68, Vector 63 (neither was ever shown there); about 70 is the G21 above
 *   loop load of one layer       3690    the same frame: 4025 tokens of work a pixel on 1920 x 660
 *   loop load of a whole theme   4497    Track with everything it can show at once while driving: frame 3690, frame_r 578, the
 *                                        G-ball 199, the bars and lights 30 (themeLoad: the worst moment, a warning's box included)
 *   tokens of a theme's shaders  7648    each shader once: Sport's, on the panel for eight seconds (Track's, for hours: 3597). A
 *                                        shader is compiled once, inside one pass of the display's render loop, when its layer
 *                                        comes, and a pass of 1.2 s restarts the display (cluster-render's README): eight
 *                                        seconds are enough to show that this got through, not that its load may stay for hours
 * No margin over them. They are static counts of a shader's text, blind to the values it is given, and not times measured on the
 * cluster: inside them is "no more by these counts than what has run", not "safe" and not "lighter". Dyno was inside them up to 0.45.1
 * with a frame that takes 29.1 ms in a processor (tools/shader_time.js), when Track takes 21.5 and the Map that failed 27.7: the loop over the
 * tiles is the same text in all, and Dyno's tiles cover the panel. So there is a second figure, the time: shader_time.js, by hand, for
 * a new theme and a changed one; none takes longer than Track (Dyno 3.1 now, the next one is Drag, 20.2). ON_TRIAL: built-in themes let past this line all the same; the app may show them only parked, on
 * trial, and they are listed ("T") and no failure. None now.
 * Two: no layer over a quarter of the panel (CONSTRUCT_AREA) has what that shader had and Track's whole-panel frame has not
 * (constructs()): sin, cos or atan inside a loop, and a loop that picks an element of a uniform array by an "if". That they are to
 * blame is a guess, and not the only one: Track's G-ball, a small layer, picks an element that way too. Doing without costs nothing
 * (shared/fx_parts.js writes the shape into the source).
 *
 *   node tools/shader_budget.js --themes   the built-in panel themes against that line, one row each
 *   node tools/shader_budget.js        every shader in shared/shaders.js: reads, tokens, uniform vectors, loop work
 *                                      (exits 1 if a shader reaches a crash mark, or doesn't compile)
 *   node tools/shader_time.js          how long each theme's frame takes, drawn by a processor: which one is heavier than which
 *   node tools/shader_budget.js --uniforms   also a table of every shader's uniform vectors, declared and packed
 *   require('./tools/shader_budget').layer(fs, w, h, target)   one effect layer: { level, text } (the bench uses it;
 *                                      target 'hud' applies the HUD's 20 uniform vector rule)
 * glslangValidator (brew install glslang), when installed, also compiles each shader as GLSL ES 1.00; without it the last
 * line says that nothing was compiled (0.39.0: it was easy to miss), and only names no shader declares are found (undeclared).
 *
 * ---
 * Ported from https://github.com/james10424/idrive7-custom (tools/shader_budget.js, f4fa569) under the MIT License:
 *
 * Copyright (c) 2026 bimmer-lab
 * Copyright (c) 2026 James Zhao
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
 * documentation files (the "Software"), to deal in the Software without restriction, including without limitation
 * the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and
 * to permit persons to whom the Software is furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all copies or substantial portions of
 * the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO
 * THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF
 * CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS
 * IN THE SOFTWARE.
 */

const READS_GOOD = 32, READS_CRASH = 38;
const TOKENS_GOOD = 8748, TOKENS_THEIRS = 8724;   // ours holds (G01), theirs crashed (see the header)
const PANEL = 1920 * 720;
const HUD_UNIFORMS = 20;     // the HUD rule (see the header)
const NAME_COL = 10;
const RAN = { uniforms: 33, load: 3690, theme: 4497, tokens: 7648 };      // on the owner's car (see the header)
const ON_TRIAL = [];
const CONSTRUCT_AREA = PANEL / 4;

/** The source as the GPU compiles it: no comments, #define NAME / #ifdef / #ifndef / #else / #endif applied. */
function preprocess(src) {
    const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    const defs = new Set(), active = [], out = [];
    for (const line of code.split('\n')) {
        const t = line.trim();
        let m;
        if ((m = t.match(/^#ifdef\s+(\w+)/))) { active.push(defs.has(m[1])); continue; }
        if ((m = t.match(/^#ifndef\s+(\w+)/))) { active.push(!defs.has(m[1])); continue; }
        if (t.startsWith('#else')) { active.push(!active.pop()); continue; }
        if (t.startsWith('#endif')) { active.pop(); continue; }
        if (!active.every(Boolean)) continue;
        if ((m = t.match(/^#define\s+(\w+)/))) defs.add(m[1]);
        if (!t.startsWith('#')) out.push(line);
    }
    return out.join('\n');
}

const TOKEN = /[A-Za-z_]\w*|\d+\.?\d*(?:[eE][-+]?\d+)?|[-+*/<>=!&|]=?|[(){}[\];,.?:]/g;
const tokens = (s) => (s.match(TOKEN) || []).length;

/** The text from `open` (an index just past a "{") to its matching "}", and the index after it. */
function block(code, open) {
    let i = open, depth = 1;
    while (depth && i < code.length) {
        if (code[i] === '{') depth++;
        else if (code[i] === '}') depth--;
        i++;
    }
    return { body: code.slice(open, i - 1), end: i };
}

/** Work of a piece of code: its tokens, with each loop's body counted as many times as it runs (bound read from
 *  "< N" or "< NAME" with NAME a const int; unknown bounds count once) and called functions' work added per call. */
function work(code, consts, fnWork) {
    let total = 0, i = 0;
    const loop = /\bfor\s*\(([^)]*)\)\s*\{/g;
    let m;
    while ((m = loop.exec(code))) {
        total += tokens(code.slice(i, m.index)) + calls(code.slice(i, m.index), fnWork);
        const b = block(code, loop.lastIndex);
        const bound = m[1].match(/<=?\s*(\w+)/);
        let n = 1;
        if (bound) n = /^\d+$/.test(bound[1]) ? Number(bound[1]) : consts[bound[1]] || 1;
        total += tokens(m[0]) + n * work(b.body, consts, fnWork);
        i = b.end;
        loop.lastIndex = b.end;
    }
    return total + tokens(code.slice(i)) + calls(code.slice(i), fnWork);
}
function calls(code, fnWork) {
    let t = 0;
    Object.keys(fnWork).forEach((f) => { t += ((code.match(new RegExp('\\b' + f + '\\s*\\(', 'g')) || []).length) * fnWork[f]; });
    return t;
}

/** { reads, tokens, work, uniforms } of main with every function inlined; null without a main. */
function measure(src) {
    const code = preprocess(src);
    const bodies = {}, order = [];
    const head = /\b(?:void|bool|int|float|vec[234]|ivec[234]|bvec[234]|mat[234])\s+(\w+)\s*\([^)]*\)\s*\{/g;
    let m;
    while ((m = head.exec(code))) {
        const b = block(code, head.lastIndex);
        bodies[m[1]] = b.body; order.push(m[1]);
        head.lastIndex = b.end;
    }
    if (!bodies.main) return null;
    const consts = {};
    (code.match(/const\s+int\s+\w+\s*=\s*\d+/g) || []).forEach((d) => { const p = d.match(/(\w+)\s*=\s*(\d+)/); consts[p[1]] = Number(p[2]); });
    const memo = {};
    const cost = (name, seen) => {
        if (memo[name]) return memo[name];
        const body = bodies[name];
        const others = {}, fnWork = {};
        const total = { reads: (body.match(/\btexture2D\s*\(/g) || []).length, tokens: tokens(body), work: 0 };
        Object.keys(bodies).forEach((f) => {
            if (f === name || f === 'main' || seen.indexOf(f) >= 0) return;
            const n = (body.match(new RegExp('\\b' + f + '\\s*\\(', 'g')) || []).length;
            if (!n) return;
            const c = cost(f, seen.concat(name));
            total.reads += n * c.reads; total.tokens += n * c.tokens;
            others[f] = c; fnWork[f] = c.work;
        });
        total.work = work(body, consts, fnWork);
        return (memo[name] = total);
    };
    const r = cost('main', []);
    const u = uniformVectors(code);
    return { reads: r.reads, tokens: r.tokens, work: r.work, uniforms: u.declared, packed: u.packed };
}

/** The end of the statement or block that starts at i. */
function statement(code, i) {
    while (/\s/.test(code[i] || '')) i++;
    if (code[i] === '{') return block(code, i + 1).end;
    const nested = code.slice(i).match(/^(for|if)\s*\(/);
    if (nested) return statement(code, group(code, i + nested[0].length));
    const e = code.indexOf(';', i);
    return e < 0 ? code.length : e + 1;
}
/** The index after the ")" that closes the "(" just before i. */
function group(code, i) {
    for (let d = 1; d && i < code.length; i++) { if (code[i] === '(') d++; else if (code[i] === ')') d--; }
    return i;
}
/**
 * What a large panel layer must do without (the header): [text], [] when it has none. A function called in a loop counts with its body; an
 * index is a loop's when it is not a plain number.
 */
function constructs(src) {
    const code = preprocess(src), out = [], TRIG = /\b(sin|cos|tan|asin|acos|atan)\s*\(/, bodies = {};
    let m;
    const head = /\b(?:void|bool|int|float|vec[234]|mat[234])\s+(\w+)\s*\([^)]*\)\s*\{/g;
    while ((m = head.exec(code))) { const b = block(code, head.lastIndex); bodies[m[1]] = b.body; head.lastIndex = b.end; }
    const trig = (text, seen) => TRIG.test(text) || Object.keys(bodies).some((n) => seen.indexOf(n) < 0 && new RegExp('\\b' + n + '\\s*\\(').test(text) && trig(bodies[n], seen.concat(n)));
    const each = (text, word, fn) => { const re = new RegExp('\\b' + word + '\\s*\\(', 'g'); let q; while ((q = re.exec(text))) { const from = group(text, re.lastIndex); fn(text.slice(from, statement(text, from))); } };
    const arrays = (code.match(/uniform\s+(?:\w+\s+)+\w+\s*\[/g) || []).map((d) => d.match(/(\w+)\s*\[$/)[1]);
    each(code, 'for', (body) => {
        if (trig(body, [])) out.push('trigonometry in a loop');
        each(body, 'if', (then) => {
            if (arrays.some((n) => new RegExp('=[^=;]*\\b' + n + '\\s*\\[\\s*(?!\\d+\\s*\\])').test(then))) out.push('a uniform array\'s element picked by an "if" in a loop');
        });
    });
    return out.filter((t, i) => out.indexOf(t) === i);
}

/** { declared, packed } uniform vectors of preprocessed code (see the header). The packing follows GLSL ES 1.00
 *  Appendix A.7 in its counting: whole rows for vec4, mat2 (2), mat4 (4), mat3 (3) and vec3 (columns 0..2), then vec2s two to a
 *  row, then floats into the free 4th columns of the vec3 / mat3 rows, the half row a lone vec2 leaves, and new rows. */
function uniformVectors(code) {
    let declared = 0, rows = 0, col3 = 0, vec2s = 0, floats = 0;
    (code.match(/uniform\s+(?:(?:lowp|mediump|highp)\s+)?\w+\s+\w+\s*(\[\s*\d+\s*\])?/g) || []).forEach((d) => {
        const parts = d.split(/\s+/), t = /^(lowp|mediump|highp)$/.test(parts[1]) ? parts[2] : parts[1];
        const arr = d.match(/\[\s*(\d+)\s*\]/), n = arr ? Number(arr[1]) : 1;
        declared += (t === 'mat3' ? 3 : t === 'mat4' ? 4 : t === 'mat2' ? 2 : 1) * n;
        if (/^sampler/.test(t)) return;
        if (t === 'mat4') rows += 4 * n;
        else if (t === 'mat2') rows += 2 * n;
        else if (/vec4$/.test(t)) rows += n;
        else if (t === 'mat3') { rows += 3 * n; col3 += 3 * n; }
        else if (/vec3$/.test(t)) { rows += n; col3 += n; }
        else if (/vec2$/.test(t)) vec2s += n;
        else floats += n;
    });
    rows += Math.ceil(vec2s / 2);
    let free = col3 + (vec2s % 2 ? 2 : 0);
    const left = Math.max(0, floats - free);
    rows += Math.ceil(left / 4);
    return { declared, packed: rows };
}

/** One effect layer: { level 'ok' | 'warn' | 'crash', text, ... } for fragment shader `src` on a w x h layer
 *  (w, h default the whole panel). */
function layer(src, w, h, target) {
    const m = measure(src);
    if (!m) return { level: 'ok', text: 'no main', reads: 0, tokens: 0, work: 0, uniforms: 0, packed: 0, load: 0 };
    const share = ((w || 1920) * (h || 720)) / PANEL, load = Math.round(m.work * share);
    const sum = m.reads + ' reads, ' + m.tokens + ' tokens, ' + m.uniforms + ' uniform vectors (' + m.packed + ' packed), loop load ' + load;
    const out = Object.assign({ load }, m);
    if (m.reads >= READS_CRASH) return Object.assign(out, { level: 'crash', text: sum + ': ' + READS_CRASH + ' reads restarted a cluster; cut to ' + READS_GOOD + ' or fewer' });
    const over = [];
    if (m.reads > READS_GOOD) over.push('reads over the ' + READS_GOOD + ' known to hold');
    if (target === 'hud' && m.uniforms > HUD_UNIFORMS) over.push('uniform vectors over the HUD\'s ' + HUD_UNIFORMS + ' (~70 restarted a cluster)');
    if (m.tokens > TOKENS_GOOD) over.push('size over the ' + TOKENS_GOOD + ' tokens known to hold (M; ' + TOKENS_THEIRS + ' crashed another car)');
    if (over.length) return Object.assign(out, { level: 'warn', text: sum + ': ' + over.join(', ') + '; untested on the car' });
    return Object.assign(out, { level: 'ok', text: sum });
}

/** The layers an effect widget is drawn by: [{ x, y, w, h, fs }] (shared/fx_parts.js, else its type's own shader), [] for none. */
function layersOf(w, look) {
    const shaders = require('../shared/shaders'), list = require('../shared/fx_parts').parts(w, look), fs = shaders[w.type];
    return list || (typeof fs === 'string' ? [{ x: w.x, y: w.y, w: w.w, h: w.h, fs }] : []);
}
const DECO_LOOKS = [0, 1, 3, 4, 5];            // Ribbon's holidays (hud_themes.js "deco")
/** Whether a widget can show in a moment `st` { mapUp, alert, units }: what a moment says nothing of (a song, a G-ball) counts as shown. */
function shows(w, st) {
    const is = (c) => {
        const no = c.charAt(0) === '!', k = no ? c.slice(1) : c, v = { mapUp: st.map, mapWait: !st.map, alertUp: !!st.alert, alertAmber: st.alert === 'amber', alertRed: st.alert === 'red', 'units=us': false }[k];
        return v === undefined ? true : no ? !v : v;
    };
    return (w.toggle ? is(w.toggle) : true) && [].concat(w.showWhen || []).every(is);
}
/**
 * What a panel layout asks of the display: { uniforms, load, theme, tokens, layers, at: { figure: where }, over: [figures beyond RAN],
 * has: [constructs it must do without] }.
 * theme: the sum of the layers' loop loads at the worst moment (map or none, a warning's box or none), theme and tokens for
 * the worst holiday.
 */
function themeLoad(layout) {
    const out = { uniforms: 0, load: 0, theme: 0, tokens: 0, layers: 0, at: {}, over: [], has: [] }, memo = {};
    const cost = (p) => memo[p.fs + p.w + 'x' + p.h] || (memo[p.fs + p.w + 'x' + p.h] = layer(p.fs, p.w, p.h, 'panel'));
    const widgets = layout.widgets || [], looks = widgets.some((w) => w.type === 'deco') ? DECO_LOOKS : [0];
    const most = (k, v, at) => { if (v > out[k]) { out[k] = v; out.at[k] = at; } };
    looks.forEach((deco) => {
        const seen = {};
        let tokens = 0;
        widgets.forEach((w) => layersOf(w, { deco }).forEach((p) => {
            const m = cost(p);
            most('uniforms', m.uniforms, w.id); most('load', m.load, w.id);
            if (!seen[p.fs]) { seen[p.fs] = true; tokens += m.tokens; if (p.w * p.h > CONSTRUCT_AREA) constructs(p.fs).forEach((t) => { if (out.has.indexOf(w.id + ': ' + t) < 0) out.has.push(w.id + ': ' + t); }); }
        }));
        most('tokens', tokens, deco ? 'holiday ' + deco : 'all shaders');
        [false, true].forEach((map) => [null, 'amber', 'red'].forEach((alert) => {
            let sum = 0, n = 0;
            widgets.forEach((w) => { if (shows(w, { map, alert })) layersOf(w, { deco }).forEach((p) => { sum += cost(p).load; n++; }); });
            most('theme', sum, (map ? 'with the map' : 'no map') + (alert ? ', a warning' : ''));
            out.layers = Math.max(out.layers, n);
        }));
    });
    out.over = Object.keys(RAN).filter((k) => out[k] > RAN[k]);
    return out;
}

/** Compiles a fragment shader as GLSL ES 1.00 with glslangValidator: { ok, missing, errors }. */
function compile(src) {
    const run = require('child_process').spawnSync('glslangValidator', ['--stdin', '-S', 'frag'], { input: src, encoding: 'utf8' });
    if (run.error) return { ok: false, missing: true, errors: String(run.error.message) };
    const errors = (run.stdout + run.stderr).split('\n')
        .filter((l) => /^(ERROR|WARNING):/.test(l) && !/compilation (terminated|errors)/.test(l)).join('\n');
    return { ok: run.status === 0, errors };
}

const GLSL_TYPE = /^(float|int|bool|[bi]?vec[234]|mat[234]|sampler2D|samplerCube)$/;
const GLSL_WORDS = {};
('void const uniform varying attribute in out inout highp mediump lowp precision if else for while do return break continue discard true false struct invariant ' +
    'radians degrees sin cos tan asin acos atan pow exp log exp2 log2 sqrt inversesqrt abs sign floor ceil fract mod min max clamp mix step smoothstep length distance dot cross normalize ' +
    'faceforward reflect refract matrixCompMult lessThan lessThanEqual greaterThan greaterThanEqual equal notEqual any all not texture2D texture2DProj textureCube dFdx dFdy fwidth defined')
    .split(' ').forEach((k) => { GLSL_WORDS[k] = true; });
// words GLSL ES 1.00 keeps for itself (3.6): a variable of that name is refused by every compiler ("half", 0.45.0)
const GLSL_KEPT = {};
('asm class union enum typedef template this packed goto switch default inline noinline volatile public static extern external interface flat long short double half fixed unsigned superp ' +
    'input output hvec2 hvec3 hvec4 dvec2 dvec3 dvec4 fvec2 fvec3 fvec4 sampler1D sampler3D sampler1DShadow sampler2DShadow sampler2DRect sampler3DRect sampler2DRectShadow sizeof cast namespace using')
    .split(' ').forEach((k) => { GLSL_KEPT[k] = true; });
/**
 * The names a shader uses and declares nowhere (a compiler's most likely complaint; no scopes: one declared in another
 * function passes), and those the language keeps for itself. Not a compiler.
 */
function undeclared(src) {
    const defs = {}, code = String(src).replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/.*$/gm, ' ')
        .replace(/^[ \t]*#[ \t]*define[ \t]+(\w+)(\([^)]*\))?(.*)$/gm, (m, name, args, rest) => { defs[name] = true; return args ? ' ' : rest + ' '; }).replace(/^[ \t]*#.*$/gm, ' ');
    const t = code.match(/[A-Za-z_]\w*|\d[\w.]*|\.\d\w*|[^\s\w]/g) || [], word = (x) => /^[A-Za-z_]/.test(x || '');
    for (let i = 0; i < t.length; i++) {
        if (!GLSL_TYPE.test(t[i]) && t[i] !== 'void' || !word(t[i + 1])) continue;
        defs[t[i + 1]] = true;
        if (t[i + 2] === '(') continue;
        for (let j = i + 2, d = 0; j < t.length && d >= 0 && !(d === 0 && t[j] === ';'); j++) {
            if (t[j] === '(' || t[j] === '[') d++; else if (t[j] === ')' || t[j] === ']') d--;
            else if (d === 0 && t[j] === ',' && word(t[j + 1]) && !GLSL_TYPE.test(t[j + 1])) defs[t[j + 1]] = true;
        }
    }
    const bad = {};
    t.forEach((x, i) => { if (word(x) && t[i - 1] !== '.' && (!defs[x] || GLSL_KEPT[x]) && !GLSL_WORDS[x] && !GLSL_TYPE.test(x) && !/^gl_/.test(x)) bad[x] = true; });
    return Object.keys(bad);
}

module.exports = { RAN, ON_TRIAL, themeLoad, layersOf, constructs, measure, layer, compile, undeclared, uniformVectors, READS_GOOD, READS_CRASH, TOKENS_GOOD, HUD_UNIFORMS };

if (require.main === module) {
    // every effect layer of every built-in layout, at its real size (layouts are plain JSON). An app keeps one data
    // folder per target it draws on (cat_clusters: panel/ for the cluster engine, hud/ for the HUD engine), and the
    // folder's name is the target: that picks the HUD's uniform rule.
    const fs = require('fs'), path = require('path');
    const shaders = require('../shared/shaders');
    const root = path.join(__dirname, '..', 'apps');
    let worst = 'ok', found = 0;
    const compiled = {}, used = {}, themes = [], CALIBRATION = ['grid', 'mapcal', 'bmwdials'];
    let compiler = true, unknown = 0;
    Object.keys(shaders).forEach((k) => {
        const names = typeof shaders[k] === 'string' && /gl_FragColor/.test(shaders[k]) ? undeclared(shaders[k]) : [];
        if (names.length) { unknown++; worst = 'crash'; console.log('X ' + k + ': used and declared nowhere, or a word of the language: ' + names.join(', ')); }
    });
    fs.readdirSync(root).forEach((app) => ['panel', 'hud'].forEach((target) => {
        const dir = path.join(root, app, target, 'layouts');
        if (!fs.existsSync(dir)) return;
        fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort().forEach((f) => {
            let lay;
            found++;
            try { lay = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch (e) { console.log('X ' + target + '/' + f + ': ' + e.message); worst = 'crash'; return; }
            const looks = (w) => (w.type === 'deco' ? DECO_LOOKS : [0]);
            (lay.widgets || []).forEach((w) => looks(w).forEach((deco) => layersOf(w, { deco }).forEach((p, i, all) => {
                const src = p.fs;
                if (compiler && !(src in compiled)) {
                    const b = compile(src);
                    if (b.missing) { compiler = false; console.log('! glslangValidator not found (brew install glslang): shaders not compiled'); }
                    else compiled[src] = b;
                }
                const b = compiled[src], broken = b && !b.ok;
                const lost = undeclared(src);
                if (lost.length) { unknown++; worst = 'crash'; console.log('X ' + target + '/' + f + ' ' + w.id + ' part ' + (i + 1) + ': used and declared nowhere, or a word of the language: ' + lost.join(', ')); }
                const r = layer(src, p.w, p.h, target);
                (used[w.type] = used[w.type] || new Set()).add(target);
                if (broken || r.level === 'crash') worst = 'crash';
                if (r.level === 'ok' && !broken && !process.argv.includes('--all')) return;
                console.log((broken || r.level === 'crash' ? 'X ' : r.level === 'warn' ? '! ' : '  ') + (target + '/' + f.replace('.json', '') + ' ' + w.id + (all.length > 1 ? ' ' + (i + 1) : deco ? ' holiday ' + deco : '') + ' (' + w.type + ' ' + p.w + 'x' + p.h + ')').padEnd(44) + r.text + (broken ? ', does not compile' : ''));
                if (broken) console.log(b.errors.replace(/^/gm, '      '));
            })));
            if (target === 'panel' && CALIBRATION.indexOf(f.replace('.json', '')) < 0) themes.push(Object.assign({ name: f.replace('.json', '') }, themeLoad(lay)));
        });
    }));
    // the panel's themes against what ran on the owner's car
    const names = { uniforms: 'uniform vectors of one shader', load: 'loop load of one layer', theme: 'loop load of the theme', tokens: 'tokens of its shaders' };
    if (process.argv.includes('--themes')) {
        console.log('panel theme     layers  vectors (' + RAN.uniforms + ')  one layer (' + RAN.load + ')  whole theme (' + RAN.theme + ')  tokens (' + RAN.tokens + ')   (in brackets: what ran on the owner\'s car)');
        themes.sort((a, b) => b.theme - a.theme).forEach((t) => console.log('  ' + t.name.padEnd(14) + String(t.layers).padStart(5) + String(t.uniforms).padStart(11) + String(t.load).padStart(17) + String(t.theme).padStart(20) + String(t.tokens).padStart(15) +
            '   ' + (t.over.length ? 'BEYOND: ' + t.over.map((k) => names[k]).join(', ') : 'inside')));
    }
    let trial = 0;
    themes.forEach((t) => {
        const known = ON_TRIAL.indexOf(t.name) >= 0;
        if (t.has.length) { worst = 'crash'; console.log('X ' + ('panel/' + t.name).padEnd(16) + t.has.join('; ')); }
        if (!t.over.length) { if (known) { worst = 'crash'; console.log('X ' + t.name + ' is inside the line: take it off ON_TRIAL'); } return; }
        if (known) trial++; else worst = 'crash';
        console.log((known ? 'T ' : 'X ') + ('panel/' + t.name).padEnd(16) + 'beyond what ran on the owner\'s car: ' + t.over.map((k) => names[k] + ' ' + t[k] + ' (' + t.at[k] + '), ran: ' + RAN[k]).join('; ') + (known ? ': on trial, parked first' : ''));
    });
    if (themes.length && themes.length - trial > 0 && worst !== 'crash') console.log('panel: ' + (themes.length - trial) + ' of ' + themes.length + ' themes ask no more, by static counts, than what ran on the owner\'s car, and have nothing of the shader that failed there' + (trial ? ', ' + trial + ' on trial' : '') + '; the time of a frame is another figure: tools/shader_time.js');
    // no layouts at all means the folders moved again and the check passed on nothing
    if (!found) { console.log('X no built-in layouts under apps/*/panel/layouts or apps/*/hud/layouts'); worst = 'crash'; }
    if (process.argv.includes('--uniforms')) {
        console.log('uniform vectors per shader (declared / packed; HUD rule: ' + HUD_UNIFORMS + ' or fewer declared):');
        Object.keys(shaders).forEach((k) => {
            const m = measure(shaders[k]);
            if (!m) return;
            const where = used[k] ? Array.from(used[k]).sort().join(' + ') : 'no built-in layout';
            const flag = used[k] && used[k].has('hud') && m.uniforms > HUD_UNIFORMS ? '! ' : '  ';
            console.log(flag + k.padEnd(10) + String(m.uniforms).padStart(4) + ' / ' + String(m.packed).padEnd(4) + where);
        });
    }
    console.log(found + ' layouts. ' + (worst === 'crash' ? 'some layers reach a crash mark, are beyond what ran on the car or do not compile' : 'no layer reaches a crash mark' + (process.argv.includes('--all') ? '' : ' (--all lists every layer)')) +
        (compiler ? '; ' + Object.keys(compiled).length + ' shaders compiled' : '; SKIPPED: the shaders were not compiled (no glslangValidator), compile them on a real GL before a release'));
    process.exit(worst === 'crash' ? 1 : 0);
}
