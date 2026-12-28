'use strict';
/**
 * theme_load.js - which built-in themes ran for long on a car as they are now: writes shared/theme_load.js, the table the guard reads
 * (shared/theme_guard.js). A theme with a "no" there is shown for the first time on trial, in P.
 *
 *   node tools/theme_load.js            writes the table, prints a line a theme
 *   node tools/theme_load.js --check    writes nothing; exit 1 when the table is not what the tree gives now (run the tool again)
 *   node tools/theme_load.js --srcs     prints what RAN below needs of each theme
 *
 * No single figure tells a shader that restarts the cluster from one that lives (28 Dec 2026: 0.45.0's Map did, with fewer uniform vectors
 * than 0.44.0's and a smaller loop load than Sport's, which both lived). So a "yes" is not a matter of figures alone: the theme has run for
 * minutes on a car (RAN), every shader in it is one of those that ran there (comments and blanks apart), and nothing in it weighs more than
 * then. A layout without any effect layer, pictures alone, asks nothing of a shader of ours: yes.
 * After a new theme has run on a car: its line of --srcs goes into RAN.
 *
 * It asks the engine and not the files: every theme is built by the real shared/hud.js with a stand-in cluster-render (tools/dash_engine.js),
 * without and with the phone's map, Ribbon with the art of each holiday, the HUD's at 480x240 and 800x480, and every effect layer that would be
 * sent is measured by tools/shader_budget.js: uniform vectors (declared) and loop load of one layer, and the sum of the loads of the layers
 * visible together, the warnings' boxes counted in (a warning comes at any moment).
 *
 * A row: name: [fingerprint, 1 | 0, why not]. The fingerprint covers the theme's layout files and the sources and sizes of its shaders: a trial
 * passed on a car counts until it changes. The calibration pictures are not in it: up only in P, always (hud.js guardFree).
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const B = require('./shader_budget');
const DE = require('./dash_engine')();
const HOLIDAYS = require(path.join(DE.SHARED, 'holidays.js')).KEYS;

/** What ran for minutes on a car (F40, 0.45.0: hours): the shaders in it and its figures then. */
const RAN = {
    panel: {
        track: { uniforms: 33, load: 3690, sum: 4328, srcs: ['1c98cec0d8aa', '1d1a8821bb0b', '25791d413acb', '7f5d816c7e9a', '94bd17338fea', '969300910a5c', '9b6d08ae2fe7'] },
    },
    hud: {},
};
const FILE = path.join(DE.SHARED, 'theme_load.js');
const crc = require(path.join(DE.SHARED, 'cluster_render_client.js')), CR = crc.ClusterRender || crc;
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

const bare = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '').replace(/\s+/g, ' ').trim();

let up = new Map();                   // the effect layers up now: client and ref -> { fs, w, h, on }
const key = (c, ref) => (c.themeLoadId = c.themeLoadId || ++key.n) + ':' + ref;
key.n = 0;
['effect', 'mesh', 'part'].forEach((k) => {
    const was = CR.prototype[k];
    if (typeof was !== 'function') return;
    CR.prototype[k] = function (a, b, c) {
        const ref = was.apply(this, arguments), o = k === 'part' ? c : a;
        if (o && o.fs) up.set(key(this, k === 'part' ? a + '.' + b : ref), { fs: String(o.fs), vs: o.vs ? String(o.vs) : '', w: o.w || 1920, h: o.h || 720 });
        return ref;
    };
});
const drop = CR.prototype.drop;
CR.prototype.drop = function (ref) { up.delete(key(this, ref)); Array.from(up.keys()).forEach((k) => { if (k.indexOf(key(this, ref) + '.') === 0) up.delete(k); }); return drop.apply(this, arguments); };

/** What `h` has up: { layers: [{ name, uniforms, load, shown }], srcs }. */
function look(h, target) {
    const names = new Map(), out = [];
    h.widgets.forEach((x) => { if (!x.sheet) names.set(key(x.c, x.ref), x.w); });
    up.forEach((l, k) => {
        const w = names.get(k), m = B.layer(l.fs, l.w, l.h, target);
        const warn = !!w && /^alert/.test(w.id), shown = !w || warn || w.showWhen === undefined || h._shownNow(w);
        out.push({ name: w ? w.id : '?', uniforms: m.uniforms, load: m.load, shown, warn, src: sha(l.fs + '\0' + l.vs + '\0' + l.w + 'x' + l.h), code: sha(bare(l.fs) + '\0' + bare(l.vs)).slice(0, 12) });
    });
    return out;
}
/** Two boxes for a warning, amber and red: one of them at a time. */
function sum(ls) { const w = ls.filter((l) => l.shown && l.warn).map((l) => l.load); return ls.reduce((a, l) => a + (l.shown && !l.warn ? l.load : 0), 0) + (w.length ? Math.max.apply(null, w) : 0); }

async function measureAll() {
    const table = { panel: {}, hud: {} }, lines = [], srcs = [];
    for (const target of ['panel', 'hud']) {
        const dir = path.join(DE.APP, target, 'layouts'), files = fs.readdirSync(dir).filter((f) => /\.json$/.test(f)).sort();
        const E = await DE.engine({ hud: target === 'hud', values: { c_showBoost: true, h_showBoost: true, h_byMode: false } }), h = E.h;
        for (const name of files.filter((f) => f.indexOf('@') < 0).map((f) => f.slice(0, -5)).filter((n) => !h.guardFree(n))) {
            const seen = [];
            const sizes = target === 'hud' ? [[480, 240], [800, 480]] : [null];
            for (const size of sizes) {
                if (size) { h._sizeFrom({ hud: size }, 1); await DE.clock.tick(50); }
                await E.map(false);
                await E.pick('off'); up = new Map();
                await E.pick(name, 300);
                seen.push(look(h, target));
                if (target !== 'panel') continue;
                // the map comes in under the theme, as on the road: at a pick it is always out for a moment
                await E.map(true); await DE.clock.tick(300);
                if (h.mapLayout) seen.push(look(h, target));
                await E.map(false);
                if (!h.theme || !h.theme.holidays) continue;
                for (const k of HOLIDAYS) { E.store.set('holiday', k); await DE.clock.tick(300); seen.push(look(h, target)); }
                E.store.set('holiday', 'off'); await DE.clock.tick(300);
            }
            // a theme that would not be built says nothing of its weight ("BMW + map" wants the phone's map and a cluster-render that cuts)
            const built = h.activeName === name;
            const all = [].concat.apply([], seen), most = (k) => all.reduce((a, l) => Math.max(a, l[k]), 0), tot = Math.max.apply(null, seen.map(sum));
            const own = files.filter((f) => f === name + '.json' || f.indexOf(name + '@') === 0).map((f) => JSON.stringify(JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))));
            const codes = Array.from(new Set(all.map((l) => l.code))).sort(), F = RAN[target][name];
            // one that is not built here (no map to cut out): any shader may be its
            if (!built) all.push({ uniforms: 0, load: 0, src: sha(fs.readFileSync(path.join(DE.SHARED, 'shaders.js'))) });
            const fp = sha(own.join('\0') + '\0' + Array.from(new Set(all.map((l) => l.src))).sort().join('\0')).slice(0, 16);
            const why = [];
            const uni = most('uniforms'), load = most('load');
            if (!built) why.push('not built here');
            else if (codes.length && !F) why.push('did not run for long on a car');
            else if (codes.length) {
                const other = codes.filter((c) => F.srcs.indexOf(c) < 0).length;
                if (other) why.push(other + ' of its ' + codes.length + ' shaders changed since it ran');
                if (uni > F.uniforms) why.push(uni + ' uniform vectors, ' + F.uniforms + ' ran');
                if (load > F.load) why.push('loop load ' + load + ', ' + F.load + ' ran');
                if (tot > F.sum) why.push('sum ' + tot + ', ' + F.sum + ' ran');
            }
            table[target][name] = why.length ? [fp, 0, why.join('; ')] : [fp, 1];
            lines.push((why.length ? '! ' : '  ') + (target + '/' + name).padEnd(20) + String(uni).padStart(3) + ' vectors, load ' + String(load).padStart(5) + ', sum ' + String(tot).padStart(5) + (why.length ? '  ' + why.join('; ') : ''));
            srcs.push(target + '/' + name + ': { uniforms: ' + uni + ', load: ' + load + ', sum: ' + tot + ", srcs: [" + codes.map((c) => "'" + c + "'").join(', ') + "] },");
        }
        E.stop();
    }
    return { table, lines, srcs };
}

function text(table) {
    const rows = (t) => Object.keys(table[t]).sort().map((n) => '        ' + n + ': ' + JSON.stringify(table[t][n]).replace(/"/g, "'").replace(/','/g, "', '").replace(/',(\d)/g, "', $1").replace(/(\d),'/g, "$1, '") + ',').join('\n');
    return "'use strict';\n/** Made by tools/theme_load.js, do not edit: run it again after any change of a theme or a shader. A theme: [fingerprint, 1 it ran\n" +
        ' *  for long on a car as it is | 0 it did not: a trial in P first, why]. Read by theme_guard.js. */\nmodule.exports = {\n' +
        '    panel: {\n' + rows('panel') + '\n    },\n    hud: {\n' + rows('hud') + '\n    },\n};\n';
}

module.exports = { measureAll, text, FILE };

if (require.main === module) {
    measureAll().then((r) => {
        const now = text(r.table), check = process.argv.indexOf('--check') >= 0;
        let was = '';
        try { was = fs.readFileSync(FILE, 'utf8'); } catch (e) { /* none yet */ }
        if (process.argv.indexOf('--srcs') >= 0) { r.srcs.forEach((l) => console.log(l)); process.exit(0); }
        r.lines.forEach((l) => console.log(l));
        const n = r.lines.filter((l) => l[0] === '!').length;
        if (check) console.log((was === now ? 'ok   ' : 'FAIL ') + 'shared/theme_load.js is ' + (was === now ? 'what the tree gives' : 'not what the tree gives: node tools/theme_load.js'));
        else { if (was !== now) fs.writeFileSync(FILE, now); console.log((was === now ? 'the same table' : 'written') + ': ' + r.lines.length + ' themes, ' + n + ' need a trial'); }
        process.exit(check && was !== now ? 1 : 0);
    }).catch((e) => { console.error(e && e.stack || e); process.exit(1); });
}
