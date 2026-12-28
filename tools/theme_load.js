'use strict';
/**
 * theme_load.js - which built-in themes stay inside the figures that ran on a car: writes shared/theme_load.js, the table the guard reads
 * (shared/theme_guard.js). A theme with a "no" there is shown for the first time on trial, in P.
 *
 *   node tools/theme_load.js            writes the table, prints a line a theme
 *   node tools/theme_load.js --check    writes nothing; exit 1 when the table is not what the tree gives now (run the tool again)
 *
 * It asks the engine and not the files: every theme is built by the real shared/hud.js with a stand-in cluster-render (tools/dash_engine.js),
 * without and with the phone's map, the HUD's at 480x240 and 800x480, and every effect layer that would be sent is measured by
 * tools/shader_budget.js. So a theme that gets a shader of its own, or one more layer, needs nothing here.
 *
 *   uniform vectors   of one layer, declared: panel 33, HUD 20
 *   loop load         of one layer
 *   sum               the loop loads of the layers visible together; the warnings' boxes are counted in (a warning comes at any moment)
 *
 * The figures are shader_budget.js's PROVED ({ uniforms, load, sum }) when it has them, else the ones below: Track, which ran for hours on an
 * F40 (33 vectors, 3690, 4557 in all). SUM_ROOM: how much more in all is taken for the same.
 *
 * A row: name: [fingerprint, 1 | 0, why not]. The fingerprint covers the theme's layout files and the sources and sizes of its shaders: a trial
 * passed on a car counts until it changes.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const B = require('./shader_budget');
const DE = require('./dash_engine')();

const SUM_ROOM = 1.1;
const P = B.PROVED || { uniforms: 33, load: 3690, sum: Math.round(4557 * SUM_ROOM) };
const FIG = { panel: { uniforms: P.uniforms, load: P.load, sum: P.sum }, hud: { uniforms: B.HUD_UNIFORMS, load: P.load, sum: P.sum } };
const FILE = path.join(DE.SHARED, 'theme_load.js');
const crc = require(path.join(DE.SHARED, 'cluster_render_client.js')), CR = crc.ClusterRender || crc;
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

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
        out.push({ name: w ? w.id : '?', uniforms: m.uniforms, load: m.load, shown, warn, src: sha(l.fs + '\0' + l.vs + '\0' + l.w + 'x' + l.h) });
    });
    return out;
}
/** Two boxes for a warning, amber and red: one of them at a time. */
function sum(ls) { const w = ls.filter((l) => l.shown && l.warn).map((l) => l.load); return ls.reduce((a, l) => a + (l.shown && !l.warn ? l.load : 0), 0) + (w.length ? Math.max.apply(null, w) : 0); }

async function measureAll() {
    const table = { panel: {}, hud: {} }, lines = [];
    for (const target of ['panel', 'hud']) {
        const dir = path.join(DE.APP, target, 'layouts'), files = fs.readdirSync(dir).filter((f) => /\.json$/.test(f)).sort();
        const E = await DE.engine({ hud: target === 'hud', values: { c_showBoost: true, h_showBoost: true, h_byMode: false } }), h = E.h, F = FIG[target];
        for (const name of files.filter((f) => f.indexOf('@') < 0).map((f) => f.slice(0, -5))) {
            const seen = [];
            const sizes = target === 'hud' ? [[480, 240], [800, 480]] : [null];
            for (const size of sizes) {
                if (size) { h._sizeFrom({ hud: size }, 1); await DE.clock.tick(50); }
                for (const map of target === 'panel' ? [false, true] : [false]) {
                    await E.map(map);
                    await E.pick('off'); up = new Map();
                    await E.pick(name, 300);
                    seen.push(look(h, target));
                }
            }
            await E.map(false);
            // a theme that would not be built says nothing of its weight
            const built = h.activeName === name || name === 'stockmap' || !!h.guardFree && h.guardFree(name);
            const all = [].concat.apply([], seen), most = (k) => all.reduce((a, l) => Math.max(a, l[k]), 0), tot = Math.max.apply(null, seen.map(sum));
            const own = files.filter((f) => f === name + '.json' || f.indexOf(name + '@') === 0).map((f) => JSON.stringify(JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))));
            const fp = sha(own.join('\0') + '\0' + Array.from(new Set(all.map((l) => l.src))).sort().join('\0')).slice(0, 16);
            const why = [];
            if (!built) why.push('not built');
            if (most('uniforms') > F.uniforms) why.push(most('uniforms') + ' uniform vectors');
            if (most('load') > F.load) why.push('loop load ' + most('load'));
            if (tot > F.sum) why.push('sum ' + tot);
            table[target][name] = why.length ? [fp, 0, why.join(', ')] : [fp, 1];
            lines.push((why.length ? '! ' : '  ') + (target + '/' + name).padEnd(20) + String(most('uniforms')).padStart(3) + ' vectors, load ' + String(most('load')).padStart(5) + ', sum ' + String(tot).padStart(5) + (why.length ? '  beyond: ' + why.join(', ') : ''));
        }
        E.stop();
    }
    return { table, lines };
}

function text(table) {
    const rows = (t) => Object.keys(table[t]).sort().map((n) => '        ' + n + ': ' + JSON.stringify(table[t][n]).replace(/"/g, "'").replace(/,(?=\S)/g, ', ') + ',').join('\n');
    return "'use strict';\n/** Made by tools/theme_load.js, do not edit: run it again after any change of a theme or a shader. A theme: [fingerprint, 1 inside the figures\n" +
        ' *  that ran on a car | 0 beyond them, why]. Read by theme_guard.js. */\nmodule.exports = {\n' +
        '    figures: { uniforms: ' + FIG.panel.uniforms + ', load: ' + FIG.panel.load + ', sum: ' + FIG.panel.sum + ', hudUniforms: ' + FIG.hud.uniforms + ' },\n' +
        '    panel: {\n' + rows('panel') + '\n    },\n    hud: {\n' + rows('hud') + '\n    },\n};\n';
}

module.exports = { measureAll, text, FILE };

if (require.main === module) {
    measureAll().then((r) => {
        const now = text(r.table), check = process.argv.indexOf('--check') >= 0;
        let was = '';
        try { was = fs.readFileSync(FILE, 'utf8'); } catch (e) { /* none yet */ }
        r.lines.forEach((l) => console.log(l));
        const n = r.lines.filter((l) => l[0] === '!').length;
        if (check) console.log((was === now ? 'ok   ' : 'FAIL ') + 'shared/theme_load.js is ' + (was === now ? 'what the tree gives' : 'not what the tree gives: node tools/theme_load.js'));
        else { if (was !== now) fs.writeFileSync(FILE, now); console.log((was === now ? 'the same table' : 'written') + ': ' + r.lines.length + ' themes, ' + n + ' beyond the figures'); }
        process.exit(check && was !== now ? 1 : 0);
    }).catch((e) => { console.error(e && e.stack || e); process.exit(1); });
}
