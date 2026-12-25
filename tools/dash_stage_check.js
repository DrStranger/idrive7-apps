'use strict';
/**
 * dash_stage_check.js - the picture on the owner's page is the car's own (Receiver 0.44.0: server/web/src/dash). The
 * same made-up drive is played twice, and every message the engine sends its renderer must be the same, byte for byte:
 *
 *   the car's side    this file again (--car): shared/hud.js and all it requires, read from the tree by Node as it is,
 *                     with Node's own Buffer, fs, path and zlib and the app's own data folder;
 *   the page's side   tools/dash_stage_page.mjs: the bundle that server/web/vite-car.js makes of the same files, built
 *                     here and minified as the site is, with the page's stand-ins for all of those, its font sheets
 *                     taken from the built files, and only the sheets the page would have fetched.
 *
 * Both run src/dash/car/rig.cjs (the signals and the switches) on a clock of their own, so nothing depends on the
 * machine or the hour. The steps differ on purpose: 50 ms in the car's, a screen's 16.7 ms on the page's.
 *
 *   node tools/dash_stage_check.js [--verbose] [theme ...]
 *
 * One line per check ("ok", "FAIL", "skip"), exit 1 on any failure. No browser and no network. The page's side needs
 * vite from server/web/node_modules (or the folder named by DASH_WEB_MODULES); without it that part is a skip line and
 * the car's side alone runs, on Node 8 too:
 *   docker run --rm --pull never --network none -v <tree>:/w:ro -w /w node:8.16.2-alpine node tools/dash_stage_check.js
 *   1. The stand-ins against the real thing: Buffer (base64, concat, copy, compare, slice), inflate on the kit's glyph
 *      sheets, path.
 *   2. Every theme of the cluster: the minute of the drive (demo_script.js), then a jump, the map on, a warning, a
 *      camera, the night, a setting, the switches of «Когда показывать», the same layout again, the map off. A dashboard
 *      file (shared/dash) too, once the format is there. Each theme draws, and says nothing at "error". Every condition
 *      a file can ask can be seen on the page, each by its own switch and no other.
 *   3. The bundle: the renderer's client (MPL-2.0) and the car's links to other apps are not in it, no eval, no
 *      new Function, no blob:; the font sheets are the tree's own bytes and their notice has the licence's text.
 * What the pictures look like is for the eyes: server/web/dev/stage.html.
 */
const cp = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');

const ROOT = path.resolve(__dirname, '..');
const WEB = path.join(ROOT, 'server', 'web');
const CAR = path.join(WEB, 'src', 'dash', 'car');
const PANEL = path.join(ROOT, 'apps', 'cat_clusters', 'panel');
const VERBOSE = process.argv.indexOf('--verbose') >= 0;
/** Calibration pictures: no dashboards. */
// (stockmap: BMW's own dials with the phone's map between them, nothing of ours to play without a car's cluster under it: stock_map_check.js)
const NOT_THEMES = ['grid', 'mapcal', 'wincal', 'bmwdials', 'stockmap'];
const START = Date.UTC(2026, 5, 15, 12, 8, 0);
const PART = 10000;                     // a hash for each ten seconds, so a difference has a place

/* ---------------- what both sides play ---------------- */

/** The layouts to play: every theme, and the dashboard files' blank one compiled. */
function games(only) {
    const list = fs.readdirSync(path.join(PANEL, 'layouts')).filter((f) => /^[a-z0-9_-]+\.json$/.test(f)).map((f) => f.slice(0, -5))
        .filter((n) => NOT_THEMES.indexOf(n) < 0)
        .map((n) => ({ name: n, layout: JSON.parse(fs.readFileSync(path.join(PANEL, 'layouts', n + '.json'), 'utf8')), theme: null }));
    if (fs.existsSync(path.join(ROOT, 'shared', 'dash', 'index.js'))) {
        const dash = require(path.join(ROOT, 'shared', 'dash', 'index.js'));
        [dash.blank('u_proba1')].concat(everything(dash), [conditions(dash)]).forEach((doc) => { const c = dash.compile(doc, {}); list.push({ name: doc.id, layout: c.layout, theme: c.theme }); });
    }
    return only.length ? list.filter((g) => only.indexOf(g.name) >= 0) : list;
}

/**
 * Own dashboards with every kind of element in its default dress, as many as go together (check() says), the rest in
 * another: nobody drew them, they only have to draw the same on both sides.
 */
function everything(dash) {
    let left = Object.keys(dash.ELEMENTS), n = 2;
    const docs = [];
    while (left.length && docs.length < 6) {
        const doc = dash.blank('u_proba' + n++), next = [];
        // the speed out of the middle, where everything else lands by default
        Object.assign(doc.elements[0], { x: 20, y: 440, w: 380, h: 130, font: { face: 'calm', px: 150 } });
        left.forEach((type) => {
            const e = { id: 'x' + doc.elements.length, type }, keys = dash.ELEMENTS[type].keys, had = doc.need;
            Object.keys(keys).forEach((k) => { if (keys[k].def !== undefined) e[k] = keys[k].def; });
            if (type === 'shape') e.fill = '@track';           // needs one or the other, so neither is a default
            doc.elements.push(e);
            if (dash.ELEMENTS[type].need && had.indexOf(dash.ELEMENTS[type].need) < 0) doc.need = had.concat([dash.ELEMENTS[type].need]);
            if (!dash.check(doc).ok) { doc.elements.pop(); doc.need = had; next.push(type); }
        });
        if (next.length === left.length) break;
        docs.push(doc);
        left = next;
    }
    docs.left = left;
    return docs;
}

/** Something for each condition the format knows (the eight modes, the six events), called by it; and the model's name. */
function conditions(dash) {
    const doc = dash.blank('u_probaw'), put = (id, when, text) => { const n = doc.elements.length - 1; doc.elements.push({ id, type: 'text', text, font: { face: 'text', px: 30 }, x: 20 + 330 * (n % 5), y: 420 + 44 * Math.floor(n / 5), w: 320, h: 42, when }); };
    Object.assign(doc.elements[0], { y: 130 });
    dash.CONDITIONS.modes.forEach((m) => put('m_' + m.id, [{ mode: [m.id] }], 'A'));
    dash.CONDITIONS.is.forEach((c) => put('i_' + c.id.toLowerCase(), [{ is: c.id }], 'B'));
    put('model', undefined, '{badge}');
    return doc;
}
/** Which of them show after each switch. -> { '<the switch>': 'the ids' } */
function seen(r) {
    const out = {}, look = (what) => { r.step(700); out[what] = Array.from(r.hud.widgets.values()).map((x) => x.w).filter((w) => /^e_[mi]_/.test(w.id) && r.hud._shownNow(w)).map((w) => w.id.slice(2)).sort().join(' '); };
    r.setMap(false); r.seek(5000); r.play(true); r.step(50);
    look('comfort first'); r.seek(41000); look('sport later');
    const modes = r.hud.shown.filter((w) => /^e_m_/.test(w.id)).map((w) => w.id.slice(4));
    modes.forEach((mode) => { r.setState({ mode }); look('mode ' + mode); });
    [['media', false], ['cold', true], ['full', true], ['run', true]].forEach(([k, v]) => { r.setState({ mode: 'eco', [k]: v }); look(k); r.setState({ mode: 'eco' }); look('no ' + k); });
    r.setState({}); r.setMap(true); look('map'); r.setMap(false); r.setWarning('red'); look('warning'); r.setWarning(''); look('all off');
    out.badge = r.hud._resolve('{{badge}}');
    return out;
}

/** Plays one game: { parts: [{ n, sha }], trouble }. env: { world, Rig, ClusterRender, put(name, text), step }. */
function play(g, env) {
    const parts = [];
    let h = crypto.createHash('sha256'), n = 0, bytes = 0;
    const cut = (what) => { parts.push({ what, n, bytes, sha: h.digest('hex').slice(0, 16) }); h = crypto.createHash('sha256'); n = 0; bytes = 0; };
    const clock = new env.world.Clock(START);
    env.ClusterRender.tap = (no, name, args) => {
        n++;
        h.update(no + ' ' + name + '\n');
        args.forEach((a) => { if (ArrayBuffer.isView(a)) { h.update(a); bytes += a.length; } else h.update(JSON.stringify(a) || 'undefined'); });
    };
    try {
        return env.world.use(clock, () => {
            const r = new env.Rig({ clock, name: g.name, layout: g.layout, theme: g.theme, dataDir: env.dataDir, put: env.put });
            r.start(env.world);
            cut('start');
            for (let t = PART; t <= 60000; t += PART) {
                const until = START + 100 + t;                 // start() has played the first 100 ms
                while (clock.now < until - 1e-6) r.step(Math.min(env.step, until - clock.now));
                cut((t - PART) / 1000 + '..' + t / 1000 + ' s');
            }
            r.seek(41000); r.step(500); cut('seek');
            r.setMap(true); r.step(1500); cut('map');
            r.setWarning('red'); r.step(300); r.setWarning('amber'); r.step(300); r.setWarning(''); r.step(300); cut('warning');
            r.setCamera(true); r.step(300); r.setCamera('red'); r.step(300); r.setCamera(false); r.step(300); cut('camera');
            r.setNight(true); r.step(1000); r.setNight(false); cut('night');
            r.setting('units', 'imperial'); r.step(500); r.setting('units', 'metric'); cut('setting');
            r.setState({ mode: 'eco', cold: true, media: false }); r.step(1000); r.setState({ full: true, run: true }); r.step(1000); r.setState({}); r.step(500); cut('state');
            const saw = g.name === 'u_probaw' ? seen(r) : null;
            if (saw) cut('conditions');
            r.show(g.name, g.layout, g.theme); r.play(false); r.step(500); r.setMap(false); r.step(500); cut('again');
            const out = { name: g.name, parts, saw, trouble: r.problem(), errors: r.lines.filter((l) => /^error /.test(l)).slice(0, 3), layers: r.hud.clients.reduce((a, c) => a + c.layers.size, 0) };
            r.stop();
            return out;
        });
    } finally { env.ClusterRender.tap = null; }
}
module.exports = { games, play, START };
if (require.main === module) main();

/* ---------------- the car's side: the tree's own files in Node ---------------- */

function car(only) {
    const Module = require('module');
    const SHARED = path.join(ROOT, 'shared'), KIT = path.join(ROOT, 'kit', 'runtime');
    // what the page swaps because the car is not there (vite-car.js STAND_INS), but for the data folder: that is the real one
    const IN = { './waze': 'waze.cjs', './screen': 'screen.cjs', './cluster_render_client.js': 'client.cjs', './kit/hud_claim': 'none.cjs', './kit/readonly-diag': 'none.cjs', './kit/dids': 'none.cjs' };
    const real = Module._resolveFilename;
    Module._resolveFilename = function (req, parent, isMain, opts) {
        if (parent && parent.filename && path.dirname(parent.filename) === SHARED) {
            if (IN[req]) return path.join(CAR, IN[req]);
            if (/^\.\/kit\//.test(req)) return real.call(this, path.join(KIT, req.slice(6)), parent, isMain, opts);
        }
        return real.call(this, req, parent, isMain, opts);
    };
    const pack = require(path.join(KIT, 'pack.js')), open = pack.open;
    pack.open = (dir) => open(path.dirname(dir) === SHARED ? path.join(ROOT, 'apps', 'cat_clusters', path.basename(dir)) : dir);
    const world = require(path.join(CAR, 'world.cjs'));
    const list = games(only), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dash_stage_'));
    fs.mkdirSync(path.join(dir, 'layouts'));
    // the clock in place of Node's, before the engine is read
    ['Date', 'setTimeout', 'setInterval', 'setImmediate', 'clearTimeout', 'clearInterval', 'clearImmediate'].forEach((k) => { global[k] = world[k]; });
    process.hrtime = world.process.hrtime;
    const Rig = require(path.join(CAR, 'rig.cjs')), ClusterRender = require(path.join(CAR, 'client.cjs')).ClusterRender;
    const put = (name, text) => fs.writeFileSync(path.join(dir, 'layouts', name + '.json'), text);
    const out = list.map((g) => play(g, { world, Rig, ClusterRender, put, dataDir: dir, step: 50 }));
    ['layouts'].forEach((d) => { fs.readdirSync(path.join(dir, d)).forEach((f) => fs.unlinkSync(path.join(dir, d, f))); fs.rmdirSync(path.join(dir, d)); });
    fs.readdirSync(dir).forEach((f) => fs.unlinkSync(path.join(dir, f)));
    fs.rmdirSync(dir);
    fs.writeSync(1, JSON.stringify(out));
}

/* ---------------- the check ---------------- */

function main() {
    const only = process.argv.slice(2).filter((a) => a[0] !== '-');
    if (process.argv.indexOf('--car') >= 0) { car(only); return; }
    let failed = 0, passed = 0;
    const ok = (cond, what, why) => {
        if (cond) passed++; else failed++;
        console.log((cond ? 'ok   ' : 'FAIL ') + what + (cond && !VERBOSE ? '' : why ? ': ' + why : ''));
        return cond;
    };

    /* 1. the stand-ins */
    const world = require(path.join(CAR, 'world.cjs')), B = world.Buffer;
    const files = require(path.join(CAR, 'files.cjs')), Z = require(path.join(CAR, 'zlib.cjs'));
    let seed = 7;
    const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
    const bytes = (n) => { const b = Buffer.alloc(n); for (let i = 0; i < n; i++) b[i] = rnd(256); return b; };
    const bad = [];
    for (let i = 0; i < 300; i++) {
        const a = bytes(rnd(90)), b = bytes(rnd(90)), ea = B.from(a), eb = B.from(b), x = rnd(100), y = rnd(100), z = rnd(100);
        const s = a.toString('base64');
        if (Buffer.compare(Buffer.from(B.from(s, 'base64')), a) || Buffer.compare(Buffer.from(B.from(s.replace(/=/g, ''), 'base64')), a)) bad.push('base64');
        if (Buffer.compare(Buffer.from(B.concat([ea, eb])), Buffer.concat([a, b]))) bad.push('concat');
        const t = Buffer.alloc(120, 1), u = B.alloc(120, 1);
        if (x < t.length && y <= a.length) { if (a.copy(t, x, y, z) !== ea.copy(u, x, y, z) || Buffer.compare(Buffer.from(u), t)) bad.push('copy ' + [x, y, z]); }
        if (Buffer.compare(Buffer.from(ea.slice(x, z)), a.slice(x, z))) bad.push('slice');
        const lim = (v, l) => Math.min(v, l);
        const c = [lim(x, b.length), b.length, lim(y, a.length), a.length];
        if (a.compare(b, c[0], c[1], c[2], c[3]) !== ea.compare(eb, c[0], c[1], c[2], c[3]) || a.compare(b) !== ea.compare(eb)) bad.push('compare');
    }
    const view = B.from([1, 2, 3, 4]);
    view.slice(1, 3)[0] = 9;
    if (view[1] !== 9 || !B.isBuffer(view.slice(1)) || B.alloc(3, 7)[2] !== 7) bad.push('slice is no view');
    ok(!bad.length, '1 Buffer on the page as Node\'s: base64, concat, copy, compare, slice (300 rounds)', bad.slice(0, 5).join('; '));
    const inf = [];
    ['bold', 'label'].forEach((n) => JSON.parse(fs.readFileSync(path.join(ROOT, 'kit', 'runtime', 'fonts', n + '.json'), 'utf8')).sizes.forEach((s) => {
        const z = Buffer.from(s.alpha, 'base64');
        if (Buffer.compare(Buffer.from(Z.inflateSync(z)), zlib.inflateSync(z))) inf.push(n + ' ' + s.size);
    }));
    [0, 1, 6, 9].forEach((level) => [0, 5, 70000].forEach((n) => {
        const raw = Buffer.concat([bytes(n), Buffer.from('аб аб аб '.repeat(n / 50 + 1))]), z = zlib.deflateSync(raw, { level });
        if (Buffer.compare(Buffer.from(Z.inflateSync(z)), raw)) inf.push('level ' + level + ', ' + n);
    }));
    let threw = false;
    try { Z.inflateSync(zlib.deflateSync(bytes(500)).slice(0, 60)); } catch (e) { threw = true; }
    ok(!inf.length && threw, '1 inflate on the page as zlib\'s: the kit\'s glyph sheets, every kind of block, a cut one refused', inf.join('; '));
    const P = files.path, paths = [['/data', 'layouts', 'a.json'], ['/a/b', '..', 'c'], ['.', 'x.json'], ['/shared', 'panel/']];
    ok(paths.every((a) => P.join.apply(null, a).replace(/\/$/, '') === path.posix.join.apply(null, a).replace(/\/$/, '')) && P.basename('/a/b.json', '.json') === 'b' && P.dirname('/a/b.json') === '/a', '1 path on the page as Node\'s');

    /* 2 and 3. both sides, at the same time */
    const NM = process.env.DASH_WEB_MODULES || path.join(WEB, 'node_modules');
    const vite = fs.existsSync(path.join(NM, 'vite', 'package.json')) && Number(process.version.slice(1).split('.')[0]) >= 20;
    const run = (args, env) => new Promise((done) => {
        const p = cp.spawn(process.execPath, args, { stdio: ['ignore', 'pipe', 'pipe'], env: Object.assign({}, process.env, env) });
        let out = '', err = '';
        p.stdout.on('data', (d) => { out += d; });
        p.stderr.on('data', (d) => { err += d; });
        p.on('close', (code) => {
            let v = null;
            try { v = JSON.parse(out); } catch (e) { /* said below */ }
            done({ v, why: 'exit ' + code + ' ' + (err || out).slice(-1500) });
        });
    });
    Promise.all([
        run([__filename, '--car'].concat(only)),
        vite ? run([path.join(__dirname, 'dash_stage_page.mjs')].concat(only), { DASH_WEB_MODULES: NM }) : null,
    ]).then((r) => {
        const a = r[0].v, p = r[1] && r[1].v;
        if (!ok(!!a && a.length > 0, '2 the car\'s side plays', r[0].why)) return;
        a.forEach((g) => ok(!g.trouble && !g.errors.length && g.layers > 3, '2 ' + g.name + ' draws in Node: ' + g.layers + ' layers, ' + g.parts.reduce((x, q) => x + q.n, 0) + ' messages',
            [g.trouble].concat(g.errors).join('; ')));
        // «Когда показывать»: the switches under the picture against the format's conditions
        const w = (a.find((g) => g.saw) || {}).saw;
        if (w) {
            const D = require(path.join(ROOT, 'shared', 'dash', 'index.js')), was = D.CONDITIONS.modes.filter((m) => w['mode ' + m.id] !== 'i_media m_' + m.id).map((m) => m.id + ': ' + w['mode ' + m.id]);
            ok(D.CONDITIONS.modes.length === 8 && !was.length, '2 each of the eight drive modes can be looked at, alone', was.join('; '));
            const want = { 'comfort first': 'i_media m_comfort', 'sport later': 'i_media m_sport', media: 'm_eco', cold: 'i_cold i_media m_eco', full: 'i_fullload i_media m_eco', run: 'i_alert i_media i_run m_eco', map: 'i_map i_media m_sport', warning: 'i_alert i_media m_sport', 'all off': 'i_media m_sport' };
            ['media', 'cold', 'full', 'run'].forEach((k) => { want['no ' + k] = 'i_media m_eco'; });
            const off = Object.keys(want).filter((k) => w[k] !== want[k]).map((k) => k + ': ' + w[k]);
            ok(D.CONDITIONS.is.length === 6 && !off.length, '2 each of the six events comes with its switch and goes with it', off.join('; '));
            ok(w.badge === 'BMW M135i', '2 «Модель машины» has a sample on an own dashboard: the car has none until one is chosen', w.badge);
        }
        if (VERBOSE) a.forEach((g) => console.log('     ' + g.name + ' ' + g.parts.map((q) => q.sha).join(' ')));
        console.log('     the car\'s side in one: ' + crypto.createHash('sha256').update(JSON.stringify(a.map((g) => g.parts))).digest('hex').slice(0, 16) + ' (Node ' + process.version + ')');
        if (!r[1]) { console.log('skip the page\'s side: no vite in server/web/node_modules (or Node under 20)'); return; }
        if (!ok(!!p, '2 the page\'s side builds and plays', r[1].why)) return;
        a.forEach((g, i) => {
            const q = p.games[i], diff = q ? g.parts.filter((x, k) => !q.parts[k] || q.parts[k].sha !== x.sha) : g.parts;
            ok(!!q && q.name === g.name && !diff.length, '2 ' + g.name + ' on the page: the same ' + g.parts.reduce((x, y) => x + y.n, 0) + ' messages, ' +
                Math.round(g.parts.reduce((x, y) => x + y.bytes, 0) / 1024) + ' KB of pixels', 'differs in ' + diff.map((x) => x.what).join(', ') + (q ? ' ' + q.errors.join('; ') : ''));
        });
        ok(!p.missed.length, '2 the page fetches every font sheet the themes ask for', p.missed.join(', '));
        ok(p.strangers.length === 0 && p.modules > 25, '3 the bundle has the engine\'s ' + p.modules + ' files and none of the car\'s own ends (the MPL client, Maps on cluster, the diagnostics)', p.strangers.join(', '));
        ok(p.refuses, '3 the renderer\'s client is refused by the build, whoever asks for it');
        // the image builds the page from what its stage «web» copies: a new require in the engine must not stop a server's update
        const df = fs.readFileSync(path.join(ROOT, 'server', 'Dockerfile'), 'utf8').split(/^FROM /m)[1] || '', from = [];
        (df.match(/^COPY .*$/gm) || []).forEach((l) => { from.push(...l.split(/\s+/).slice(1, -1)); });
        const out = p.read.filter((f) => !from.some((c) => (c.endsWith('/') ? f.startsWith(c) : f === c)));
        ok(!out.length && p.read.length > 80 && from.indexOf('server/web/vite-car.js') >= 0, '3 the image\'s build has all ' + p.read.length + ' files the live picture is made of (server/Dockerfile)', out.join(' '));
        ok(!p.words.length, '3 no eval, no new Function, no blob: in the bundle', p.words.join(', '));
        ok(!p.sheets.length && p.sheetCount > 40, '3 the ' + p.sheetCount + ' font sheets are the tree\'s own bytes, each a file of its own', p.sheets.join(', '));
        ok(p.notice, '3 their notice is there, with the typefaces\' names and the licence\'s text');
        console.log('     the engine\'s bundle: ' + Math.round(p.size / 1024) + ' KB, ' + Math.round(p.gz / 1024) + ' KB packed');
    }).then(() => {
        console.log((failed ? 'FAILED ' + failed + ' of ' : 'all ') + (passed + failed) + ' checks' + (failed ? '' : ' passed'));
        process.exit(failed ? 1 : 0);
    });
}
