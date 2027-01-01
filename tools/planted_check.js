#!/usr/bin/env node
'use strict';
/**
 * planted_check.js - no file that another app of the car can make stops, stalls or redirects us (0.46.0; kit/runtime/plain_file.js).
 *
 * At every name that our code writes or reads in a folder open to other apps, the temporary names and the folders themselves included, this puts one after
 * another a named pipe, a link to a file, a link to a folder, a link to nothing, a folder, a folder with a file in it, a link to /dev/zero, a file without
 * rights and a file of 50 MB: before the part starts, and while it runs. It drives the real files, on a real disk, with the real clock:
 *   - every turn ends, and none holds the main thread for more than 100 ms (the best of ten, for the machine is shared: what we wait for takes its time every time);
 *   - nothing outside our folder changes, and nothing of it is read through a link;
 *   - Node's disk threads stay free;
 *   - once the thing is gone the state is there again at the next turn.
 * Then the whole app (apps/cat_clusters/main.js on a fake car) with one kind at all the names at once.
 *
 *   node tools/planted_check.js [--only=words] [--limit=10000 (ms for one case)] [--jobs=2]      ROOT=<tree>: another tree
 * Each case runs in a child process: one that blocks is killed and counted as failed. Node 20 and Node 8.16.2 (as root, too).
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');

const ROOT = path.resolve(process.env.ROOT || path.join(__dirname, '..')), SHARED = path.join(ROOT, 'shared'), KIT = path.join(ROOT, 'kit', 'runtime'), APP = path.join(ROOT, 'apps', 'cat_clusters');
const arg = (k, d) => { const a = process.argv.find((x) => x.indexOf('--' + k + '=') === 0); return a ? a.slice(k.length + 3) : d; };
const TURN_MS = 100, LIMIT = Number(arg('limit', 10000)), BIG = 50 * 1024 * 1024;
const KINDS = ['pipe', 'link to a file', 'link to a folder', 'dangling link', 'folder', 'full folder', 'link to /dev/zero', 'file without rights', '50 MB'];
const J = JSON.stringify;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const hr = () => { const t = process.hrtime(); return t[0] * 1000 + t[1] / 1e6; };

/** Gone, with all that is in it. A write of the file under test may still be on its way and put one more file there: then again, for up to 2 s. */
function rm(p) {
    for (let n = 0; ; n++) {
        try { rmOnce(p); return; } catch (e) { if (['ENOTEMPTY', 'EEXIST', 'ENOENT'].indexOf(e.code) < 0 || n >= 100) throw e; cp.spawnSync('sleep', ['0.02']); }
    }
}
function rmOnce(p) {
    let st;
    try { st = fs.lstatSync(p); } catch (e) { return; }
    if (st.isDirectory()) { fs.readdirSync(p).forEach((n) => rmOnce(path.join(p, n))); fs.rmdirSync(p); } else fs.unlinkSync(p);
}
function plant(kind, at, out) {
    rm(at);
    if (kind === 'pipe') { const r = cp.spawnSync('mkfifo', [at]); if (r.status !== 0) throw new Error('no mkfifo'); }
    else if (kind === 'link to a file') fs.symlinkSync(out.file, at);
    else if (kind === 'link to a folder') fs.symlinkSync(out.dir, at);
    else if (kind === 'dangling link') fs.symlinkSync(out.none, at);
    else if (kind === 'folder') fs.mkdirSync(at);
    else if (kind === 'full folder') { fs.mkdirSync(at); fs.writeFileSync(path.join(at, 'x'), 'x'); }
    else if (kind === 'link to /dev/zero') fs.symlinkSync('/dev/zero', at);
    else if (kind === 'file without rights') { fs.writeFileSync(at, 'x'); fs.chmodSync(at, 0); }
    else { const fd = fs.openSync(at, 'w'); fs.ftruncateSync(fd, BIG); fs.closeSync(fd); }
}
/** What lies outside: its names, bytes, modes and times. */
function shot(dir) {
    const o = [];
    const walk = (d) => fs.readdirSync(d).sort().forEach((n) => {
        const p = path.join(d, n), st = fs.lstatSync(p);
        o.push([p, st.mode, st.mtime.getTime(), st.isFile() ? fs.readFileSync(p, 'latin1') : '']);
        if (st.isDirectory()) walk(p);
    });
    const st = fs.lstatSync(dir);
    o.push([st.mode, st.mtime.getTime()]);
    walk(dir);
    return J(o);
}

/* ---------------- the parts: { dir (all of it), out (ours: the folder is one of the names too), names, good: what a reader would take, make(d) } ----------------
 * make(d) -> { turn(), state(): is what this part is for there now?, later: its turn's work ends after the turn, end() }.
 * put(d): the good file that a reader reads; without it the part writes. */
const quiet = { info() {}, warn() {}, error() {}, debug() {} };
const S = (n) => require(path.join(SHARED, n + '.js'));
/** ... loaded anew: these take their folder from the environment when they are loaded. */
const anew = (f) => { [f, path.join(KIT, 'hud_claim.js')].forEach((x) => { delete require.cache[x]; }); return require(f); };
const pid = () => String(process.pid);
const isPlain = (f, re) => { try { const st = fs.lstatSync(f); return st.isFile() && re.test(fs.readFileSync(f, 'utf8')); } catch (e) { return false; } };
const box = (d, app, name, more) => { const { BoxOut } = S('shm_box'); return new BoxOut({ app, dir: path.join(d, app.replace('_', '-')), name, log: quiet }).put(Object.assign({}, more)); };
const faultsList = () => J({ v: 1, at: 1796000000000, scope: 'stored', units: [[18, '0A0B12', 'ok']], list: [[18, '140110', 8]], cleared: null });

const PARTS = [
    { id: 'shm_box.js writes', sub: 'cat-clusters', names: () => ['state.json', '.state.' + pid() + '.tmp'],
        make(d) { const { BoxOut } = S('shm_box'); let n = 0; const b = new BoxOut({ app: 'cat_clusters', dir: path.join(d, 'cat-clusters'), name: 'state', log: quiet });
            return { turn: () => { b.put({ n: ++n }); }, state: () => isPlain(b.file, new RegExp('"n":' + n + '}')) }; } },
    { id: 'shm_box.js reads', sub: 'cat-link', reads: true, names: () => ['state.json'], put: (d) => box(d, 'cat_link', 'state', { good: 1 }),
        make(d) { const { BoxIn } = S('shm_box'), b = new BoxIn({ app: 'cat_link', dir: path.join(d, 'cat-link'), name: 'state', ttl: 1e9 }); let r = null;
            return { turn: () => { r = b.read(); }, state: () => !!r && r.state === 'ok' && r.obj.good === 1 }; } },
    { id: 'rec_keep.js writes', sub: 'cat-clusters-open', names: () => ['t0123456789ab_0.open'],
        make(d) { const { OpenPieces } = S('rec_keep'), x = new OpenPieces({ fs, dirs: [path.join(d, 'cat-clusters-open')] }), rows = []; let n = 0;
            return { turn: () => { rows.push('1,' + (++n) + ',0,made-up-' + n); x.put('t0123456789ab_0', () => ({ v: 1 }), rows); }, state: () => isPlain(path.join(d, 'cat-clusters-open', 't0123456789ab_0.open'), new RegExp('made-up-' + n + '\\n$')) && (fs.statSync(path.join(d, 'cat-clusters-open')).mode & 0o077) === 0 }; } },
    { id: 'rec_keep.js reads', sub: 'cat-clusters-open', reads: true, names: () => ['t0123456789ab_0.open'],
        put: (d) => { const F = S('rec_format'); fs.writeFileSync(path.join(d, 'cat-clusters-open', 't0123456789ab_0.open'), '#open {"v":1}\n' + F.segmentBody(F.KEYS, ['1,2,0'])); },
        make(d) { const { OpenPieces } = S('rec_keep'), x = new OpenPieces({ fs, dirs: [path.join(d, 'cat-clusters-open')] }); let got = [];
            return { turn: () => { got = x.list(); }, state: () => got.length === 1 && got[0].rows === 1 }; } },
    { id: 'cams_remote.js reads', sub: 'cat-link', reads: true, names: () => ['cams.json'], put: (d) => box(d, 'cat_link', 'cams', { cam: null, sec: null, why: null, n: null }),
        make(d) { const R = S('cams_remote'), r = new R({ base: d, speed: () => 50 }); let ok = false;
            return { turn: () => { ok = r.ready(); r.status(); }, state: () => ok }; } },
    { id: 'hud_extras.js writes', sub: 'cat-clusters', names: () => ['hud_extras.json', '.' + pid() + '.tmp'],
        make(d) { const X = S('hud_extras'); let t = hr(), m = 100; const x = new X({ dir: path.join(d, 'cat-clusters'), log: quiet, mono: () => t });
            return { turn: () => { t += 1100; m += 10; x.put({ cam: 'point', cam_type: 'fixed', cam_lim: 50, cam_m: m }, t); }, state: () => isPlain(x.file, new RegExp('"cam_m":' + m + ',')) }; } },
    { id: 'screen.js writes', sub: 'bimmer-lab', open: true, names: () => ['cluster.json', 'cluster.json.' + pid() + '.tmp'],
        make(d) { process.env.SCREEN_DIR = path.join(d, 'bimmer-lab'); const X = S('screen'); const x = new X('cluster', null, quiet, () => true), f = path.join(x.dir, 'cluster.json'); let t = 0;
            return { turn: () => { x.claimAt = ++t; x.beat(); }, state: () => isPlain(f, new RegExp('"claim":' + t + ',')) }; } },
    { id: 'screen.js reads', sub: 'bimmer-lab', open: true, reads: true, names: () => ['hud.json'], put: (d) => fs.writeFileSync(path.join(d, 'bimmer-lab', 'hud.json'), J({ on: true, claim: 0, at: Date.now() })),
        make(d) { process.env.SCREEN_DIR = path.join(d, 'bimmer-lab'); const X = S('screen'), x = new X('cluster', null, quiet, () => true); return { turn: () => x.beat(), state: () => !!x.peer && x.peer.on }; } },
    { id: 'hud_claim.js writes', sub: 'mgu-hud', open: true, names: () => ['redline', 'redline.' + pid() + '.tmp', 'cat.standing', 'cat.standing.' + pid() + '.tmp'],
        make(d) { process.env.MGU_HUD_CLAIMS = path.join(d, 'mgu-hud'); const { HudClaim } = anew(path.join(KIT, 'hud_claim.js')), c = new HudClaim('redline', quiet), dir = path.join(d, 'mgu-hud'); let on = false;
            return { turn: () => { on = !on; c.hold(on); c.thisBoot(); HudClaim.standing('cat', on); }, end: () => c.hold(false),
                state: () => isPlain(path.join(dir, 'redline'), new RegExp('"held":' + on)) && isPlain(path.join(dir, 'cat.standing'), new RegExp('"on":' + on)) }; } },
    { id: 'hud_claim.js reads', sub: 'mgu-hud', open: true, reads: true, names: () => ['other', 'other.standing'],
        put: (d) => { fs.writeFileSync(path.join(d, 'mgu-hud', 'other'), J({ held: true, at: Date.now() })); fs.writeFileSync(path.join(d, 'mgu-hud', 'other.standing'), J({ on: true })); },
        make(d) { process.env.MGU_HUD_CLAIMS = path.join(d, 'mgu-hud'); const { HudClaim } = anew(path.join(KIT, 'hud_claim.js')); let a = [], b = false;
            return { turn: () => { a = HudClaim.others('cat'); b = HudClaim.standingOn('cat'); }, state: () => a.length === 1 && b }; } },
    { id: 'shift_score.js reads', sub: 'redline', reads: true, names: () => ['shift.json'], put: (d) => fs.writeFileSync(path.join(d, 'redline', 'shift.json'), J({ v: 1, t: Date.now(), rpm: 5900 })),
        make(d) { process.env.REDLINE_SHARE_DIR = path.join(d, 'redline'); const X0 = anew(path.join(SHARED, 'shift_score.js')), X = X0.ShiftScore || X0, x = new X({ live: {}, onSample() {} }, () => ({ redline: 6500, shiftBefore: 300 }), quiet); let v = null;
            return { turn: () => { x.shareRead = 0; v = x.redline(); }, state: () => !!v }; } },
    { id: 'faults_job.js writes', sub: 'cat-clusters-faults', names: () => ['in.json', 'in.json.tmp', 'pack.bin', 'pack.bin.tmp'],
        make(d) {
            const X = S('faults_job'), Pack = S('faults_pack'), data = path.join(d, 'data-' + (++seq)), inDir = path.join(d, 'cat-clusters-faults');
            fs.mkdirSync(data); try { fs.mkdirSync(path.join(d, 'cat-faults')); } catch (e) { /* there */ }
            fs.writeFileSync(path.join(d, 'cat-faults', 'pack.json'), J({ v: 1, tag: null }));
            const x = new X({ up: { view: () => ({ host: 'h', paired: true }), addJob: () => () => {}, nudge() {} }, dataDir: data, base: d, log: quiet });
            const bytes = madeUp, whole = Pack.whole(bytes);
            fs.writeFileSync(x.packFile, bytes);
            x.pack = whole.tag; x.held = whole.tag; x.told = true;
            x.back = { v: 1, at: 1796000000000, texts: {}, none: {}, refused: false };
            let first = true;
            return { turn: () => { if (first) { first = false; x._hand(); } x._look(); }, state: () => isPlain(path.join(inDir, 'in.json'), /"at":1796000000000/) && isPlain(path.join(inDir, 'pack.bin'), /[^]/) && fs.lstatSync(path.join(inDir, 'pack.bin')).size === bytes.length };
        } },
    { id: 'faults_job.js reads', sub: 'cat-faults', reads: true, names: () => ['out.json', 'pack.json'],
        put: (d) => { fs.writeFileSync(path.join(d, 'cat-faults', 'out.json'), faultsList()); fs.writeFileSync(path.join(d, 'cat-faults', 'pack.json'), J({ v: 1, tag: null })); },
        make(d) { const X = S('faults_job'), data = path.join(d, 'data-' + (++seq)); fs.mkdirSync(data); const x = new X({ up: { view: () => ({ host: 'h', paired: true }), addJob: () => () => {}, nudge() {} }, dataDir: data, base: d, log: quiet });
            return { turn: () => { x.out = null; x.stamp = null; x.theirs = undefined; x._look(); }, state: () => !!x.out && x.theirs === null }; } },
    { id: 'waze.js reads', root: 'its folder is in /run, where only a daemon makes one', sub: 'waze-on-cluster', reads: true, later: true, names: () => ['status.json'], put: (d) => fs.writeFileSync(path.join(d, 'waze-on-cluster', 'status.json'), J({ v: 1, state: 'idle', app: 'made-up' })),
        make(d) { process.env.WAZE_STATUS = path.join(d, 'waze-on-cluster', 'status.json'); const W = S('waze'), x = Object.create(W.prototype); let got = 0;
            Object.assign(x, { statusPath: process.env.WAZE_STATUS, log: quiet, turn: null, _update(s) { got = s ? 1 : 0; } });
            return { turn: () => { got = 0; x._poll(); }, state: () => got === 1 }; } },
    { id: 'woc_ctl.js reads', sub: 'waze-on-cluster', reads: true, later: true, names: () => ['activation-pending'], put: (d) => fs.writeFileSync(path.join(d, 'waze-on-cluster', 'activation-pending'), J({ action: 'apply', reason: 'made up' })),
        make(d) { const W = S('woc_ctl'), X = typeof W === 'function' ? W : W.WocCtl, x = Object.create(X.prototype);
            Object.assign(x, { files: { marker: null, installed: null, at: -1e12, reading: false }, closed: false, paths: { pending: path.join(d, 'waze-on-cluster', 'activation-pending'), patch: path.join(d, 'none'), boot: '/none' }, _changed() {} });
            return { turn: () => { x.files.at = -1e12; x.files.marker = null; x._files(); }, state: () => !!x.files.marker && x.files.marker.action === 'apply' }; } },
];
let seq = 0;
/** A small whole pack of texts for the tests, all of it made up. */
let madeUp = null;
async function makeUp() { const Pack = S('faults_pack'); madeUp = Pack.join('00000000000000a1', [{ unit: 18, type: '0A0B12', part: await Pack.part({ 140110: 'Проба' }) }]); }

const CASES = [];
PARTS.forEach((p) => {
    const add = (name, dir) => KINDS.forEach((kind) => ['before the start', 'while it runs'].forEach((when) => CASES.push({ p, name, dir, kind, when })));
    p.names().forEach((n, i) => add(i, false));
    if (!p.root) add(null, true);                       // the folder itself
});
const nameOf = (c) => (c.dir ? c.p.sub + '/' : c.p.sub + '/' + c.p.names()[c.name].replace(pid(), '<pid>'));

/** A file read by the disk threads: they are four, and a pipe can hold one for ever. */
function threads(f) {
    return new Promise((resolve) => { const t = setTimeout(() => resolve(false), 3000); fs.readFile(f, () => { clearTimeout(t); resolve(true); }); });
}

async function oneCase(c, tmp) {
    const own = pid() + '-' + (++seq), d = path.join(tmp, 'c' + own), outer = path.join(tmp, 'o' + own), sub = path.join(d, c.p.sub), at = c.dir ? sub : path.join(sub, c.p.names()[c.name]);
    const out = { file: path.join(outer, 'file.json'), dir: path.join(outer, 'dir'), none: path.join(outer, 'nothing') };
    fs.mkdirSync(d); fs.mkdirSync(outer); fs.mkdirSync(out.dir);
    if (c.p.sub !== 'cat-clusters-faults' || !c.dir) { fs.mkdirSync(sub); fs.chmodSync(sub, 0o755); }
    fs.writeFileSync(out.file, 'the word of somebody else');
    if (c.p.reads) {
        c.p.put(d);
        // a link leads to good files: whoever follows it takes them
        fs.readdirSync(sub).forEach((n) => { fs.writeFileSync(path.join(out.dir, n), fs.readFileSync(path.join(sub, n))); });
        if (!c.dir) fs.writeFileSync(out.file, fs.readFileSync(at));
    }
    const was = shot(outer), bad = [];
    let worst = 0;
    const turn = async (x, why) => {
        const t = hr();
        try { x.turn(); } catch (e) { bad.push('throws ' + why + ': ' + (e && e.message)); }
        worst = Math.max(worst, hr() - t);
        if (c.p.later) for (let k = why === 'with it' ? 1 : 80; k > 0 && !(k > 1 && x.state()); k--) await wait(25);
    };
    let x;
    if (c.when === 'while it runs') { x = c.p.make(d); await turn(x, 'at first'); await turn(x, 'at first'); if (!x.state()) bad.push('the state is not there before anything is planted'); }
    plant(c.kind, at, out);
    if (!x) x = c.p.make(d);
    for (let i = 0; i < 6; i++) await turn(x, 'with it');
    if (c.p.reads && x.state() && /link/.test(c.kind) && c.kind !== 'dangling link') bad.push('it read through the link');
    if (c.p.later && !await threads(path.join(__dirname, 'planted_check.js'))) bad.push('the disk threads are held');
    if (shot(outer) !== was) bad.push('something outside was changed');
    if (worst > TURN_MS) bad.push('SLOW ' + Math.round(worst) + ' ms');
    // gone: the state again
    try { if (fs.lstatSync(at)) rm(at); } catch (e) { /* taken away already */ }
    if (c.dir) { fs.mkdirSync(sub); fs.chmodSync(sub, c.p.open ? 0o777 : 0o755); }
    if (c.p.reads) c.p.put(d);
    let back = false;
    for (let i = 0; i < 2 && !back; i++) { await turn(x, 'after it'); back = x.state(); }
    if (!back) bad.push('the state does not come back');
    if (x.end) x.end();
    rm(d); rm(outer);
    return bad;
}

/* ---------------- the whole app ---------------- */
async function whole(kind, when, tmp) {
    const Module = require('module'), resolve = Module._resolveFilename, load = Module._load;
    const d = path.join(tmp, 'w' + process.pid), shm = path.join(d, 'shm'), outer = path.join(d, 'outer'), data = path.join(d, 'data');
    [d, shm, outer, data, path.join(outer, 'dir')].forEach((x) => fs.mkdirSync(x));
    const out = { file: path.join(outer, 'file.json'), dir: path.join(outer, 'dir'), none: path.join(outer, 'nothing') }, was0 = () => shot(outer);
    fs.writeFileSync(out.file, 'the word of somebody else');
    const dirs = { 'cat-clusters': ['state.json', '.state.' + pid() + '.tmp', 'values.json', '.values.' + pid() + '.tmp', 'handover.json', '.handover.' + pid() + '.tmp', 'log.gz', 'maps.gz', 'hud_extras.json', '.' + pid() + '.tmp'],
        'cat-link': ['state.json', 'cams.json'], 'bimmer-lab': ['cluster.json', 'cluster.json.' + pid() + '.tmp', 'hud.json', 'hud.json.' + pid() + '.tmp'], redline: ['shift.json'],
        'mgu-hud': ['idrive_hud_widgets.standing', 'idrive_hud_widgets.standing.' + pid() + '.tmp', 'idrive_hud_widgets', 'idrive_hud_widgets.' + pid() + '.tmp', 'redline', 'redline.standing'],
        'waze-on-cluster': ['status.json', 'activation-pending'], 'cat-faults': ['out.json', 'pack.json'] };
    Object.keys(dirs).forEach((n) => { fs.mkdirSync(path.join(shm, n)); fs.chmodSync(path.join(shm, n), 0o755); });
    Object.assign(process.env, { CAT_LINK_SHM: shm, CAT_FAULTS_SHM: shm, CAT_HUD_EXTRAS_DIR: path.join(shm, 'cat-clusters'), SCREEN_DIR: path.join(shm, 'bimmer-lab'), REDLINE_SHARE_DIR: path.join(shm, 'redline'), MGU_HUD_CLAIMS: path.join(shm, 'mgu-hud'),
        WAZE_STATUS: path.join(shm, 'waze-on-cluster', 'status.json'), WOC_PENDING: path.join(shm, 'waze-on-cluster', 'activation-pending'), WAZE_CTL: path.join(d, 'no-ctl'), HUD_CLUSTER_SOCKET: path.join(d, 'no-render'), MGU_RENDERD_SOCKET: path.join(d, 'no-renderd'),
        MIRROR_STATUS: path.join(d, 'no-mirror'), MIRROR_CTL: path.join(d, 'no-mirror-ctl') });
    let impl = null;
    Module._load = function (r, parent, m) { return r === './kit/mgu' ? { run: (x) => { impl = x; } } : load.call(this, r, parent, m); };
    Module._resolveFilename = function (r, parent, a, b) {
        const k = /^\.\/kit\/(.+)$/.exec(r), s = /^\.\/([a-z0-9_]+)$/.exec(r), dir = parent && parent.filename ? path.dirname(parent.filename) : '';
        if (k && (dir === APP || dir === SHARED)) return resolve.call(this, path.join(KIT, k[1]), parent, a, b);
        if (s && dir === APP && !fs.existsSync(path.join(APP, s[1] + '.js'))) return resolve.call(this, path.join(SHARED, s[1]), parent, a, b);
        return resolve.call(this, r, parent, a, b);
    };
    require(path.join(APP, 'main.js'));
    const spec = JSON.parse(fs.readFileSync(path.join(APP, 'app.json'), 'utf8')), v = {}, fns = [];
    spec.settings.forEach((s) => { if (!(s.key in v)) v[s.key] = s.default; });
    const settings = { get: (k) => v[k], set(k, x) { v[k] = x; fns.forEach((f) => f(k, x)); }, onChange: (f) => { fns.push(f); return () => {}; }, item: () => undefined, display: (k) => String(v[k]) };
    const none = () => Promise.reject(new Error('none')), errs = [];
    const signals = { watch: (iface) => Promise.resolve({ iface, available: false, proxy: null, error: null, shutdown: () => Promise.resolve() }), loadConfig: (i) => (spec.signals[i] ? { fields: spec.signals[i] } : null), hasNative: () => true, proxy: none, on: none, call: none, onAvailable: none };
    const log = Object.assign({}, quiet, { error: (...a) => errs.push(a.join(' ').split('\n')[0]) });
    const all = () => Object.keys(dirs).forEach((n) => dirs[n].forEach((f) => plant(kind, path.join(shm, n, f), out)));
    const was = was0(), bad = [];
    const need = () => ['cat-clusters/state.json', 'bimmer-lab/cluster.json', 'mgu-hud/idrive_hud_widgets.standing'].filter((f) => !isPlain(path.join(shm, f), /^{/));
    if (when === 'before the start') all();
    impl.background({ log, settings, signals, spec, dataDir: data });
    await wait(1500);
    if (when !== 'before the start') { if (need().length) bad.push('not there before anything is planted: ' + need()); all(); }
    // the longest time in which nothing else could run, less what the machine takes from an idle process
    let last = hr(), gap = 0, on = true;
    const beat = () => { const t = hr(); gap = Math.max(gap, t - last); last = t; if (on) setTimeout(beat, 5); };
    const gaps = [];
    beat();
    for (let i = 0; i < 3; i++) { last = hr(); gap = 0; await wait(2200); gaps.push(gap); }
    if (Math.min.apply(null, gaps) > TURN_MS) bad.push('the main thread stood still for ' + gaps.map(Math.round) + ' ms');
    if (!await threads(path.join(__dirname, 'planted_check.js'))) bad.push('the disk threads are held');
    if (was0() !== was) bad.push('something outside was changed');
    Object.keys(dirs).forEach((n) => dirs[n].forEach((f) => { const p = path.join(shm, n, f); if (!isPlain(p, /^{/)) rm(p); }));
    on = false;
    for (let i = 0; i < 14 && need().length; i++) await wait(500);
    if (need().length) bad.push('does not come back: ' + need());
    if (errs.length) bad.push('errors in the log: ' + errs.slice(0, 3).join(' | '));
    return bad;
}

/* ---------------- the child ---------------- */
async function child() {
    const tell = (o) => fs.writeSync(1, J(o) + '\n'), tmp = arg('tmp');
    if (arg('whole')) { const k = KINDS[Number(arg('whole'))]; let bad; try { bad = await whole(k, arg('when'), tmp); } catch (e) { bad = ['throws: ' + (e && e.stack || e)]; } tell({ bad }); process.exit(0); }
    await makeUp();
    for (const i of arg('list').split(',').map(Number)) {
        tell({ begin: i });
        let bad = [];
        for (let n = 0; n < 10; n++) {
            try { bad = await oneCase(CASES[i], tmp); } catch (e) { bad = ['throws: ' + (e && e.stack || e)]; }
            if (!bad.length || bad.some((b) => !/^SLOW/.test(b))) break;
        }
        tell({ end: i, bad });
    }
    process.exit(0);
}

/* ---------------- the parent ---------------- */
let good = 0, failed = 0;
const ok = (t, bad) => { if (bad.length) { failed++; console.log('FAIL ' + t + ': ' + bad.join('; ')); } else good++; };
function run(args, onLine, limit) {
    return new Promise((resolve) => {
        const p = cp.spawn(process.execPath, [__filename].concat(args), { stdio: ['ignore', 'pipe', 'pipe'], env: process.env });
        let buf = '', err = '', timer = null;
        const arm = () => { clearTimeout(timer); timer = setTimeout(() => p.kill('SIGKILL'), limit); };
        arm();
        p.stdout.on('data', (b) => { buf += b; let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); arm(); let o = null; try { o = JSON.parse(l); } catch (e) { /* not ours */ } if (o) onLine(o); } });
        p.stderr.on('data', (b) => { err = (err + b).slice(-600); });
        p.on('close', (code, sig) => { clearTimeout(timer); resolve({ code, sig, err }); });
    });
}
async function main() {
    const t0 = Date.now(), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'planted-')), only = arg('only', ''), jobs = Number(arg('jobs', 2));
    const list = CASES.map((c, i) => i).filter((i) => (CASES[i].p.id + ' ' + nameOf(CASES[i])).indexOf(only) >= 0);
    const label = (i) => { const c = CASES[i]; return c.p.id + ' ' + nameOf(c) + ', ' + c.kind + ' ' + c.when; };
    const lane = async (todo) => {
        while (todo.length) {
            let now = null;
            const r = await run(['--list=' + todo.join(','), '--tmp=' + tmp], (o) => {
                if (o.begin !== undefined) now = o.begin;
                if (o.end !== undefined) { ok(label(o.end), o.bad); todo.splice(todo.indexOf(o.end), 1); now = null; }
            }, LIMIT);
            if (!todo.length) break;
            if (now === null) now = todo[0];
            ok(label(now), [r.sig ? 'BLOCKED: did not end in ' + LIMIT / 1000 + ' s' : 'died: ' + r.err.split('\n').slice(0, 6).join(' ')]);
            todo.splice(todo.indexOf(now), 1);
        }
    };
    const lanes = [];
    for (let j = 0; j < jobs; j++) lanes.push(lane(list.filter((x, k) => k % jobs === j)));
    await Promise.all(lanes);
    PARTS.forEach((p) => { const n = list.filter((i) => CASES[i].p === p).length; if (n) console.log(p.id + ': ' + p.names().length + (p.root ? ' name, ' : ' names and the folder, ') + n + ' cases'); });
    if (!only || only === 'whole') {
        const w = [];
        KINDS.forEach((k, i) => ['before the start', 'while it runs'].forEach((when) => w.push([i, when])));
        const each = async () => { while (w.length) {
            const [i, when] = w.shift();
            let bad = null;
            const r = await run(['--whole=' + i, '--when=' + when, '--tmp=' + tmp], (o) => { if (o.bad) bad = o.bad; }, LIMIT + 40000);
            ok('the whole app, ' + KINDS[i] + ' at every name ' + when, bad || [r.sig ? 'BLOCKED: did not end in ' + (LIMIT / 1000 + 40) + ' s' : 'died: ' + r.err]);
        } };
        await Promise.all(Array.from({ length: jobs }, each));
        console.log('the whole app: 18 runs');
    }
    rm(tmp);
    console.log(good + ' ok, ' + failed + ' failed (' + Math.round((Date.now() - t0) / 1000) + ' s)');
    process.exit(failed ? 1 : 0);
}
if (arg('list') !== undefined || arg('whole') !== undefined) child(); else main();
