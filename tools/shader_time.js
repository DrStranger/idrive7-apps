'use strict';
/**
 * shader_time.js - how long a frame of each theme's shaders takes, drawn by a processor: the second figure beside tools/shader_budget.js.
 *
 *   node tools/shader_time.js [--tree DIR] [theme ...]     DIR: another checkout, to time a theme as it was
 *
 * shader_budget.js counts what the source says: vectors, and steps of loops at every pixel of a layer. It is blind to the values: a loop over
 * twelve tiles costs little where a pixel is in none and much where the tiles cover the panel. So up to 0.45.1 Dyno, by its counts lighter than Track, took
 * longer than the Map that restarted a cluster. Here every theme is built by the real shared/hud.js (tools/dash_engine.js) at 7400 rpm, without and
 * with the phone's map, and its visible effect layers are drawn with the values they were sent, at 1920x720, in a headless Chrome by SwiftShader,
 * which is a program and no graphics chip. The least of many frames counts, the heavier of the two states.
 *
 * It says which theme is heavier than which, on this Mac. It says nothing of the milliseconds in a car: its chip is another one, and the texts and
 * the pictures are not in it. Track is the measure: it ran on a car for hours.
 * Not one of the checks (the figures move with the Mac's load); wants Playwright's headless Chrome in ~/Library/Caches/ms-playwright or CHROME=path.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const args = process.argv.slice(2), ti = args.indexOf('--tree'), TREE = ti >= 0 ? path.resolve(args.splice(ti, 2)[1]) : path.join(__dirname, '..');
const DE = require('./dash_engine')(TREE);

function chrome() {
    if (process.env.CHROME) return process.env.CHROME;
    const base = path.join(os.homedir(), 'Library/Caches/ms-playwright'), ls = (d) => { try { return fs.readdirSync(d); } catch (e) { return []; } };
    for (const d of ls(base).filter((x) => /headless_shell/.test(x))) for (const s of ls(path.join(base, d))) for (const f of ls(path.join(base, d, s))) if (/^(chrome-)?headless[-_]shell$/.test(f)) return path.join(base, d, s, f);
    return null;
}

/* ---------------- what a theme sends ---------------- */
let world = new Map();                 // connection:ref -> { fs, x, y, w, h, on, u: { name: [type, values] } }
const cid = (c) => (c.shaderTimeId = c.shaderTimeId || ++cid.n) + ':';
cid.n = 0;
function sent(c, m) {
    if (m[4] !== 0x4a) return;
    const o = JSON.parse(m.toString('utf8', 5)), k = cid(c) + o.ref, l = world.get(k), op = o.op === 'layer' ? o.kind : o.op;
    if (op === 'effect' && o.fs) world.set(k, { fs: o.fs, x: o.x || 0, y: o.y || 0, w: o.w, h: o.h, z: o.z || 0, on: o.visible === undefined ? 1 : o.visible, u: {} });
    else if (op === 'drop') world.delete(k);
    else if (op === 'uniform' && l) l.u[o.name] = [o.type || '', String(o.v).split(/[ ,]+/).map(Number)];
    else if (op === 'set' && l) { if (o.visible !== undefined) l.on = o.visible; ['x', 'y', 'w', 'h'].forEach((n) => { if (o[n] !== undefined) l[n] = o[n]; }); }
}
async function record(names) {
    const E = await DE.engine({ sent, values: { c_showBoost: true } }), h = E.h, out = [];
    const data = h.car.data.bind(h.car);
    h.car.data = () => Object.assign({}, data(), { demo: false, rpm: 7400, speed: 120, oil: 95, coolant: 88, gear: 3, torque: 300, boost: 0.9 });
    for (const name of names) {
        await E.map(false); await E.pick('off'); world = new Map(); await E.pick(name, 1500);
        if (h.activeName !== name) continue;
        const snap = () => Array.from(world.values()).filter((l) => l.on).sort((a, b) => a.z - b.z).map((l) => Object.assign({}, l, { u: Object.assign({}, l.u) }));
        out.push([name, snap()]);
        await E.map(true); await DE.clock.tick(1500);
        if (h.mapLayout) out.push([name, snap()]);
    }
    E.stop();
    return out;
}

/* ---------------- drawn ---------------- */
/** Runs in the page, all of it before the page counts as loaded. */
function page(frames) {
    const gl = document.getElementById('c').getContext('webgl', { alpha: true, preserveDrawingBuffer: true, antialias: false });
    const VS = 'attribute vec2 p;varying vec2 v_uv;uniform vec4 R;void main(){v_uv=p;vec2 q=(R.xy+p*R.zw)/vec2(1920.0,720.0);gl_Position=vec4(q.x*2.0-1.0,1.0-q.y*2.0,0.0,1.0);}';
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([200, 200, 200, 255])); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    const made = {}, px = new Uint8Array(4), bad = [];
    const prog = (fs) => {
        if (made[fs]) return made[fs];
        const mk = (t, s) => { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); return x; }, p = gl.createProgram(), f = mk(gl.FRAGMENT_SHADER, fs);
        gl.attachShader(p, mk(gl.VERTEX_SHADER, VS)); gl.attachShader(p, f); gl.bindAttribLocation(p, 0, 'p'); gl.linkProgram(p);
        if (!gl.getProgramParameter(p, gl.LINK_STATUS)) bad.push(gl.getShaderInfoLog(f));
        return (made[fs] = p);
    };
    const W = { float: 1, vec2: 2, vec3: 3, vec4: 4 };
    const frame = (ls) => {
        gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
        ls.forEach((l) => {
            const p = prog(l.fs); gl.useProgram(p); gl.uniform4f(gl.getUniformLocation(p, 'R'), l.x, l.y, l.w, l.h);
            Object.keys(l.u).forEach((n) => { const at = gl.getUniformLocation(p, n), t = l.u[n][0], v = l.u[n][1]; if (at) gl['uniform' + (W[t] || v.length) + 'fv'](at, new Float32Array(v)); });
            gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        });
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    };
    const best = frames.map(() => 1e9);
    for (let round = 0; round < 4; round++) frames.forEach((ls, i) => { frame(ls); for (let k = 0; k < 8; k++) { const t = performance.now(); frame(ls); best[i] = Math.min(best[i], performance.now() - t); } });
    const e = gl.getExtension('WEBGL_debug_renderer_info');
    document.getElementById('out').textContent = JSON.stringify({ best, bad, gpu: e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : '', err: gl.getError() });
}

(async () => {
    const dir = path.join(DE.APP, 'panel', 'layouts'), all = fs.readdirSync(dir).filter((f) => /^[a-z0-9_]+\.json$/.test(f)).map((f) => f.slice(0, -5)).filter((n) => ['grid', 'gridlabels', 'mapcal', 'wincal', 'bmwdials', 'stockmap'].indexOf(n) < 0);
    const names = args.length ? all.filter((n) => n === 'track' || args.indexOf(n) >= 0) : all, bin = chrome();
    if (!bin) { console.log('no headless Chrome found: CHROME=path'); process.exit(2); }
    const rec = await record(names), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'shader_time-')), file = path.join(tmp, 'p.html');
    fs.writeFileSync(file, '<!doctype html><canvas id=c width=1920 height=720></canvas><pre id=out></pre><script>(' + page + ')(' + JSON.stringify(rec.map((r) => r[1])).replace(/</g, '\\u003c') + ')</script>');
    const r = require('child_process').spawnSync(bin, ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu-watchdog', '--user-data-dir=' + path.join(tmp, 'u'), '--window-size=1920,800', '--dump-dom', 'file://' + file], { maxBuffer: 1 << 26, timeout: 300000 });
    require('child_process').spawnSync('rm', ['-rf', tmp]);
    const m = /<pre id="out">([^<]*)<\/pre>/.exec(String(r.stdout));
    if (!m || !m[1]) { console.log('nothing drawn: ' + String(r.stderr).split('\n').slice(-4).join(' ')); process.exit(1); }
    const o = JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')), ms = {};
    rec.forEach((x, i) => { ms[x[0]] = Math.max(ms[x[0]] || 0, o.best[i]); });
    console.log(o.gpu + (o.bad.length ? '\n' + o.bad.join('\n') : ''));
    Object.keys(ms).sort((a, b) => ms[b] - ms[a]).forEach((n) => console.log((ms.track && ms[n] > ms.track ? '! ' : '  ') + n.padEnd(12) + ms[n].toFixed(1).padStart(6) + ' ms' + (ms.track ? ', ' + (ms[n] / ms.track).toFixed(2) + ' of Track' : '')));
    process.exit(o.bad.length ? 1 : 0);
})().catch((e) => { console.error(e && e.stack || e); process.exit(1); });
