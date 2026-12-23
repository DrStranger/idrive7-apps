'use strict';
/**
 * mirror_helper_check.js - the root helper cat-clusters-mirror 0.5.0 (tools/carplay-mirror/probe.js, Cat Clusters 0.37):
 * one Wi-Fi scan asked of the Store's uplink, Maps on cluster's log handed to the app, nothing else.
 *
 *   node tools/mirror_helper_check.js [--verbose]
 *
 * One line per check ("ok", "FAIL"), exit 1 on any failure. Node 8 or later (the car's 8.16.2), core modules only.
 *   H1 component.json: version 0.5.0 (as probe.js says), only probe.js and LICENSE shipped; Cat Clusters requires it.
 *   H2 probe.js requires core modules only, starts no child process, and sends the uplink one fixed line.
 *   H3 Started on a temporary /run and /var/opt holding what 0.3.0 left: its files gone, others kept, a symlink removed
 *      as a link; status.json { tool, version }; it stays up; SIGTERM: exits 0 within 2 s, its socket gone.
 *   H4 {"op":"wifi"}: the settle time after the start and after a wake, the gap, the cap an hour, the uplink's words
 *      as codes, never its text; an uplink that is not there or says nothing.
 *   H5 other requests (the uplink's own ones too) are refused, broken and long lines dropped, a silent client let go.
 *      The socket is the app's alone once its user is known, the Store apps' group's before.
 *   H6 {"op":"maplog"}: new lines only, twice the same until maplog-done, over one rotation and two (the inode comes back); kept journals once; 0400;
 *      no app or two of them: nothing; a symlink or a FIFO in place of a log is not read.
 *   H7 scrub(): names, addresses, positions, keys, links gone; an ordinary line as it was; a very long line is quick.
 */
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const vm = require('vm');
const zlib = require('zlib');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const DIR = path.join(ROOT, 'tools', 'carplay-mirror');
const SRC = path.join(DIR, 'probe.js');
const VERBOSE = process.argv.indexOf('--verbose') >= 0;

let failed = 0, passed = 0;
function ok(cond, what, why) {
    if (cond) passed++; else failed++;
    console.log((cond ? 'ok   ' : 'FAIL ') + what + (cond && !VERBOSE ? '' : why ? ': ' + why : ''));
    return cond;
}
const J = (x) => JSON.stringify(x);
const read = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch (e) { return ''; } };
const there = (f) => { try { fs.lstatSync(f); return true; } catch (e) { return false; } };
function rmTree(p) {
    let st;
    try { st = fs.lstatSync(p); } catch (e) { return; }
    if (st.isDirectory()) { fs.readdirSync(p).forEach((f) => rmTree(path.join(p, f))); fs.rmdirSync(p); } else fs.unlinkSync(p);
}
const wait = (ms) => new Promise((res) => setTimeout(res, ms));
async function until(fn, ms) { const t = Date.now(); while (!fn()) { if (Date.now() - t > (ms || 3000)) return false; await wait(20); } return true; }
const TMPS = [], KIDS = [];

/** The helper on folders of its own, with an uplink of the test's (up.answer: an object, a string, null: silence). */
async function helper(name, env, before) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mh-'));     // short: a socket's path has a limit
    TMPS.push(tmp);
    const h = { tmp, run: path.join(tmp, 'run'), var: path.join(tmp, 'var'), woc: path.join(tmp, 'woc'), oap: path.join(tmp, 'oap'), upt: path.join(tmp, 'uptime'), out: '', exit: null, asked: [], up: { answer: { ok: true } } };
    ['run', 'var', 'woc', 'oap'].forEach((k) => fs.mkdirSync(h[k]));
    ['log', 'journal'].forEach((k) => fs.mkdirSync(path.join(h.woc, k)));
    fs.writeFileSync(h.upt, '100000.00 1.00\n');
    if (before) before(h);
    h.upSock = path.join(tmp, 'up.sock');
    if (!(env && env.noUplink)) {
        h.srv = net.createServer((s) => {
            s.on('error', () => {});
            s.setEncoding('utf8');
            s.on('data', (d) => { h.asked.push(d); if (h.up.answer !== null) s.end(typeof h.up.answer === 'string' ? h.up.answer : J(h.up.answer) + '\n'); });
        });
        await new Promise((r) => h.srv.listen(h.upSock, r));
    }
    const e = Object.assign({}, process.env, { MIRROR_RUN: h.run, MIRROR_VAR: h.var, MIRROR_WOC: h.woc, MIRROR_OAP: h.oap, MIRROR_UPLINK: h.upSock, MIRROR_UPTIME: h.upt,
        MIRROR_SETTLE_MS: '0', MIRROR_GAP_MS: '0', MIRROR_MAP_GAP_MS: '0', MIRROR_ANSWER_MS: '300' }, env || {});
    h.child = cp.spawn(process.execPath, [SRC], { env: e, stdio: ['ignore', 'pipe', 'pipe'] });
    KIDS.push(h.child);
    h.child.stdout.on('data', (d) => { h.out += d; });
    h.child.stderr.on('data', (d) => { h.out += d; });
    h.child.on('exit', (code, sig) => { h.exit = [code, sig]; });
    h.sock = path.join(h.run, 'ctl.sock');
    h.status = () => { try { return JSON.parse(read(path.join(h.run, 'status.json'))); } catch (x) { return null; } };
    if (!await until(() => { const s = h.status(); return s && s.socket; })) ok(false, name + ': the helper came up', h.out.slice(0, 400));
    h.raw = (line, ms) => new Promise((resolve) => {
        const s = net.connect(h.sock);
        let b = '';
        const t = setTimeout(() => { s.destroy(); resolve('silent'); }, ms || 3000);
        const end = () => { clearTimeout(t); resolve(b); };
        s.setEncoding('utf8');
        s.on('error', end);
        s.on('close', end);
        s.on('data', (d) => { b += d; });
        s.on('connect', () => { if (line) s.write(line); });
    });
    h.ask = async (q) => { try { return JSON.parse(await h.raw(J(q) + '\n')); } catch (x) { return null; } };
    h.stop = async () => { const t = Date.now(); h.child.kill('SIGTERM'); await until(() => h.exit !== null, 3000); if (h.srv) h.srv.close(); return Date.now() - t; };
    return h;
}

function staticChecks() {
    let c = null, app = null;
    try { c = JSON.parse(read(path.join(DIR, 'component.json'))); } catch (e) { c = null; }
    try { app = JSON.parse(read(path.join(ROOT, 'apps', 'cat_clusters', 'app.json'))); } catch (e) { app = null; }
    const src = read(SRC);
    const m = /const VERSION = '([^']+)'/.exec(src);
    const files = c && Array.isArray(c.files) ? c.files.map((f) => f.from).sort() : [];
    const ru = c && c.texts && c.texts.ru ? c.texts.ru.description : '';
    ok(!!c && c.version === '0.5.0' && m && m[1] === c.version && J(files) === J(['LICENSE', 'probe.js']) && /Wi-Fi/.test(c.description) && /Wi-Fi/.test(ru) && /[а-я]/.test(ru),
        'H1 component.json: version 0.5.0 as probe.js says, only probe.js and LICENSE, what it does in en and ru', J([c && c.version, m && m[1], files]));
    ok(!!app && !!c && app.requires && app.requires['cat-clusters-mirror'] === c.version, 'H1 Cat Clusters requires it at this version', J(app && app.requires));
    const code = src.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:\\])\/\/.*$/gm, '$1');
    const req = [];
    const re = /\brequire\(\s*'([^']+)'\s*\)/g;
    let r;
    while ((r = re.exec(code))) req.push(r[1]);
    ok(J(req.sort()) === J(['fs', 'net', 'path', 'zlib']) && !/\b(fork|spawn|exec|execFile|eval|Function)\s*\(/.test(code.replace(/\.exec\(/g, '')),
        'H2 probe.js: fs, net, path and zlib only, no child process', J(req));
}

async function startStop() {
    let link = false;
    const old = [];
    const h = await helper('H3', null, (x) => {
        fs.mkdirSync(path.join(x.run, 'scratch'));
        old.push(path.join(x.var, 'probe-last.json'), path.join(x.var, 'bt-last.json'), path.join(x.run, 'scratch', 'frame.raw'), path.join(x.run, 'maps.log.gz'));
        old.forEach((f) => fs.writeFileSync(f, 'x'));
        fs.writeFileSync(path.join(x.run, 'ctl.sock'), 'x');
        fs.writeFileSync(path.join(x.run, 'status.json'), J({ schema: 1, tool: 'cat-clusters-mirror', version: '0.3.0' }));
        fs.writeFileSync(path.join(x.var, 'other.json'), 'keep');
        fs.writeFileSync(path.join(x.tmp, 'keep.txt'), 'keep');
        try { fs.symlinkSync(path.join(x.tmp, 'keep.txt'), path.join(x.run, 'scratch', 'link')); link = true; } catch (e) { link = false; }
    });
    const st = h.status();
    ok(st && st.tool === 'cat-clusters-mirror' && st.version === '0.5.0' && !old.some(there) && !there(path.join(h.run, 'scratch')) && read(path.join(h.var, 'other.json')) === 'keep' && read(path.join(h.tmp, 'keep.txt')) === 'keep',
        'H3 started over 0.3.0\'s files: they are gone, other files kept, a symlink removed as a link', J([st, old.filter(there), link]));
    const mode = fs.lstatSync(h.sock);
    ok(mode.isSocket() && (mode.mode & 0o007) === 0, 'H3 its socket is closed to others', (mode.mode & 0o777).toString(8));
    await wait(600);
    ok(h.exit === null, 'H3 it stays up');
    const ms = await h.stop();
    ok(h.exit && h.exit[0] === 0 && ms < 2000 && !there(h.sock), 'H3 SIGTERM: exits 0 within 2 s, its socket gone', J([h.exit, ms]));
}

async function wifi() {
    let h = await helper('H4');
    const r = await h.ask({ op: 'wifi', ssid: 'x', cmd: 'join' });
    ok(r && r.op === 'wifi' && r.code === 'ok' && J(h.asked) === J(['{"op":"wifi-scan"}\n']), 'H4 a scan: the uplink gets one fixed line, nothing of the app\'s', J([r, h.asked]));
    const bad = [];
    for (const c of [['Wi-Fi is off', 'off'], ['waiting for the car\'s Wi-Fi to start', 'starting'], ['Wi-Fi is starting', 'starting'], ['unknown op wifi-scan', 'nouplink'], ['Wi-Fi needs uplink = auto', 'nouplink'], ['the network "Garage 5G" is odd', 'refused']]) {
        h.up.answer = { ok: false, error: c[0] };
        const raw = await h.raw('{"op":"wifi"}\n');
        if (JSON.parse(raw).code !== c[1] || raw.indexOf('Garage') >= 0) bad.push(c[0] + ' -> ' + raw);
    }
    ok(!bad.length, 'H4 the uplink\'s refusals as codes, its words never passed on', bad.join(' | '));
    h.up.answer = 'garbage\n';
    const g = await h.ask({ op: 'wifi' });
    h.up.answer = null;
    const two = await Promise.all([h.ask({ op: 'wifi' }), wait(60).then(() => h.ask({ op: 'wifi' }))]);
    ok(g.code !== 'ok' && two[0].code === 'noanswer' && two[1].code === 'busy', 'H4 garbage: no ok; silence: noanswer; a second one meanwhile: busy', J([g, two]));
    ok(h.out.indexOf('Garage') < 0 && read(path.join(h.run, 'status.json')).indexOf('Garage') < 0, 'H4 no network name in its journal or status');
    // slept: the uptime ran on by 60 s more than the process's own clock
    await h.stop();
    h = await helper('H4 wake', { MIRROR_SETTLE_MS: '700' });
    const a = await h.ask({ op: 'wifi' });
    await wait(800);
    const b = await h.ask({ op: 'wifi' });
    fs.writeFileSync(h.upt, '100060.00 1.00\n');
    const c = await h.ask({ op: 'wifi' });
    ok(a.code === 'starting' && b.code === 'ok' && c.code === 'starting' && h.asked.length === 1, 'H4 not in the settle time after the start, nor after a wake', J([a, b, c]));
    await h.stop();
    h = await helper('H4 pace', { MIRROR_GAP_MS: '300', MIRROR_HOUR_MAX: '2' });
    const p = [];
    for (const ms of [0, 0, 350, 350]) { await wait(ms); p.push((await h.ask({ op: 'wifi' })).code); }
    ok(p.join() === 'ok,soon,ok,soon' && h.asked.length === 2, 'H4 the gap between scans, the cap an hour', p.join());
    await h.stop();
    h = await helper('H4 none', { noUplink: '1' });
    const n = await h.ask({ op: 'wifi' });
    ok(n.code === 'nouplink', 'H4 no uplink installed: nouplink', J(n));
    // the real numbers
    const src = read(SRC);
    ok(/MIRROR_SETTLE_MS, 150000\)/.test(src) && /MIRROR_GAP_MS, 8000\)/.test(src) && /MIRROR_HOUR_MAX, 120\)/.test(src), 'H4 in the car: 150 s after the start or a wake, 8 s apart, 120 an hour');
    await h.stop();
}

async function requests() {
    const h = await helper('H5');
    const bad = [];
    for (const q of [{ op: 'wifi-scan' }, { op: 'wifi-join', ssid: 'x', psk: 'y' }, { op: 'wifi-forget' }, { op: 'restart' }, {}, [], 5, null, { op: ['wifi'] }, { op: 'maplog-done', id: 'nope' }]) {
        const r = await h.ask(q);
        if (!r || r.type !== 'error') bad.push(J(q) + ' -> ' + J(r));
    }
    ok(!bad.length && !h.asked.length, 'H5 any other request: an error, nothing goes to the uplink', J([bad, h.asked]));
    const odd = [await h.raw('{broken\n'), await h.raw('x'.repeat(5000))];
    ok(!h.asked.length && odd[1] === '' && h.exit === null, 'H5 a broken line and an endless one: harmless', J(odd.map((x) => x.slice(0, 60))));
    const r = await h.ask({ op: 'wifi' });
    ok(r && r.code === 'ok', 'H5 it still answers after them', J(r));
    await h.stop();
    // eight that trickle bytes hold every place, but not for long
    const t = await helper('H5 trickle', { MIRROR_LIFE_MS: '700' });
    const cs = [];
    for (let i = 0; i < 8; i++) cs.push(net.connect(t.sock));
    cs.forEach((c) => c.on('error', () => {}));
    const drip = setInterval(() => cs.forEach((c) => { try { if (!c.destroyed) c.write(' '); } catch (e) { /* gone */ } }), 100);
    await wait(300);
    const full = await t.ask({ op: 'wifi' });
    await wait(700);
    const after = await t.ask({ op: 'wifi' });
    clearInterval(drip);
    cs.forEach((c) => c.destroy());
    ok(full === null && after && after.code === 'ok', 'H5 connections that trickle bytes are let go: it answers again', J([full, after]));
    await t.stop();
}

/** Whose the socket is: the Store apps' group at first, the app's user's once the app has written a file. */
async function owner() {
    const root = process.getuid() === 0, uid = root ? 1000 : process.getuid();
    const h = await helper('H5 owner', { MIRROR_WATCH_MS: '100', MIRROR_GROUPS: path.join(os.tmpdir(), 'mh-no-such-file') }, (x) => {
        const d = path.join(x.oap, 'oap_7');
        fs.mkdirSync(d);
        fs.mkdirSync(path.join(d, 'source'));
        fs.mkdirSync(path.join(d, 'data'));
        fs.writeFileSync(path.join(d, 'source', 'package.json'), J({ name: 'cat_clusters' }));
    });
    const before = h.status().socket;
    const f = path.join(h.oap, 'oap_7', 'data', 'settings.json');
    fs.writeFileSync(f, '{}');
    if (root) fs.chownSync(f, uid, 1000);
    await until(() => h.status() && h.status().socket === 'app', 2000);
    const st = fs.lstatSync(h.sock);
    ok(before === 'root only' && h.status().socket === 'app' && (st.mode & 0o777) === 0o600 && st.uid === uid, 'H5 the app\'s user known: the socket is its alone (0600)', J([before, h.status().socket, (st.mode & 0o777).toString(8), st.uid]));
    // installed again under another user, the old folder left: the app manager's entry says which counts
    if (root) {
        const d2 = path.join(h.oap, 'oap_8'), reg = path.join(h.oap, 'oap_12201', 'data', 'apps');
        [d2, path.join(d2, 'source'), path.join(d2, 'data'), path.join(h.oap, 'oap_12201'), path.join(h.oap, 'oap_12201', 'data'), reg].forEach((x) => fs.mkdirSync(x));
        fs.writeFileSync(path.join(d2, 'source', 'package.json'), J({ name: 'cat_clusters' }));
        fs.writeFileSync(path.join(d2, 'data', 'settings.json'), '{}');
        fs.chownSync(path.join(d2, 'data', 'settings.json'), 1002, 1000);
        await wait(400);
        const two = fs.lstatSync(h.sock).uid;
        fs.writeFileSync(path.join(reg, 'cat_clusters.json'), J({ userId: 8 }));
        await until(() => fs.lstatSync(h.sock).uid === 1002, 2000);
        fs.writeFileSync(path.join(h.woc, 'log', 'waze-on-cluster.log'), '12:00:00.000 I render: one\n');
        const m = await h.ask({ op: 'maplog' });
        ok(two === uid && fs.lstatSync(h.sock).uid === 1002 && m && m.code === 'ok' && fs.lstatSync(path.join(h.run, 'maps.log.gz')).uid === 1002, 'H5 two folders of the app: the one the app manager names gets the socket and the log', J([two, fs.lstatSync(h.sock).uid, m]));
    }
    await h.stop();
    const g = await helper('H5 group', { MIRROR_GROUPS: (() => { const p = path.join(os.tmpdir(), 'mh-groups-' + process.pid); fs.writeFileSync(p, 'root:x:0:\ntm_oap_app:x:' + (root ? 1234 : process.getgid()) + ':a,b\n'); return p; })() });
    const s2 = fs.lstatSync(g.sock);
    ok(g.status().socket === 'tm_oap_app' && (s2.mode & 0o777) === 0o660 && (!root || (s2.uid === 0 && s2.gid === 1234)), 'H5 not known yet: the Store apps\' group (0660)', J([g.status().socket, (s2.mode & 0o777).toString(8), s2.uid, s2.gid]));
    try { fs.unlinkSync(path.join(os.tmpdir(), 'mh-groups-' + process.pid)); } catch (e) { /* gone */ }
    await g.stop();
}

async function maps() {
    // as root (a container) the app is user 1000, as on the car: the file must become that user's
    const root = process.getuid() === 0, uid = root ? 1000 : process.getuid();
    const mkApp = (h, n, name) => { const d = path.join(h.oap, 'oap_' + n); fs.mkdirSync(d); fs.mkdirSync(path.join(d, 'source')); fs.mkdirSync(path.join(d, 'data')); fs.writeFileSync(path.join(d, 'source', 'package.json'), J({ name })); const own = path.join(d, 'data', 'settings.json'); fs.writeFileSync(own, '{}'); if (root) fs.chownSync(own, name === 'cat_clusters' ? uid : 1001, 1000); };
    const h = await helper('H6', null, (x) => { mkApp(x, 1, 'other'); mkApp(x, 2, 'cat_clusters'); fs.writeFileSync(path.join(x.oap, 'odd'), 'x'); });
    const log = path.join(h.woc, 'log', 'waze-on-cluster.log'), gz = path.join(h.run, 'maps.log.gz');
    const text = () => { try { return zlib.gunzipSync(fs.readFileSync(gz)).toString('utf8'); } catch (e) { return ''; } };
    ok(J(await h.ask({ op: 'maplog' })) === J({ type: 'ok', op: 'maplog', code: 'none' }), 'H6 no log yet: none');
    fs.writeFileSync(log, '12:00:00.000 I render: one\n');
    fs.writeFileSync(path.join(h.woc, 'journal', 'journal-20261213T161511Z-after.log'),
        '2026-12-13T16:15:11.1Z cluster-render.service cluster-render[7]: I kept line\n2026-12-13T16:15:11.2Z kernel: Connecting with aa:bb:cc:dd:ee:ff ssid "Garage 5G"\n2026-12-13T16:15:11.3Z kernel: Out of memory: killed process 5\n');
    fs.writeFileSync(path.join(h.woc, 'journal', 'notes.txt'), 'private notes\n');
    const a = await h.ask({ op: 'maplog' }), ta = text(), st = fs.lstatSync(gz);
    ok(a && a.code === 'ok' && /^[a-z0-9]+$/.test(a.id) && /render: one/.test(ta) && /I kept line/.test(ta) && /Out of memory/.test(ta), 'H6 the render\'s log and the kept journal, one gzipped file', J([a, ta]));
    ok(ta.indexOf('Garage') < 0 && ta.indexOf('Connecting') < 0 && ta.indexOf('private') < 0, 'H6 the kernel\'s Wi-Fi lines and other files stay', ta);
    ok((st.mode & 0o777) === 0o400 && st.uid === uid, 'H6 the file: 0400, the app\'s user\'s', J([(st.mode & 0o777).toString(8), st.uid, uid]));
    const b = await h.ask({ op: 'maplog' }), tb = text();
    ok(b.code === 'ok' && b.id !== a.id && tb === ta && (await h.ask({ op: 'maplog-done', id: a.id })).type === 'error' && there(gz), 'H6 not kept yet: the same lines again; an old id finishes nothing', J([a, b]));
    const d = await h.ask({ op: 'maplog-done', id: b.id });
    ok(d.type === 'ok' && !there(gz) && (await h.ask({ op: 'maplog' })).code === 'none', 'H6 done: the file goes, nothing new after it', J(d));
    fs.appendFileSync(log, '12:00:01.000 I render: two\n');
    const c = await h.ask({ op: 'maplog' }), tc = text();
    ok(c.code === 'ok' && /render: two/.test(tc) && !/render: one|kept line/.test(tc), 'H6 only what is new', tc);
    await h.ask({ op: 'maplog-done', id: c.id });
    fs.appendFileSync(log, '12:00:02.000 I render: three\n');
    fs.renameSync(log, log + '.1');
    fs.writeFileSync(log, '12:00:03.000 I render: four\n');
    const e = await h.ask({ op: 'maplog' }), te = text();
    ok(e.code === 'ok' && /three[\s\S]*four/.test(te) && !/render: (one|two)/.test(te), 'H6 over a rotation: the old file\'s rest, then the new one', te);
    await h.ask({ op: 'maplog-done', id: e.id });
    // two rotations between two sends: the new log is on the marked inode again (ext4 gives the freed one back), and longer
    const ino = fs.lstatSync(log).ino;
    fs.unlinkSync(log + '.1');
    const line = (n, t) => '13:' + (10 + n) + ':00.' + (100 + t) + ' I render: r' + n + '-' + t + '\n';
    const many = (n) => { let x = ''; for (let i = 0; i < 40; i++) x += line(n, i); return x; };
    fs.writeFileSync(log + '.1', many(1));
    fs.writeFileSync(log, many(2));      // the same inode, another file's content
    const two = await h.ask({ op: 'maplog' }), tt = text();
    ok(two.code === 'ok' && fs.lstatSync(log).ino === ino && (tt.match(/ r1-/g) || []).length === 40 && (tt.match(/ r2-/g) || []).length === 40, 'H6 two rotations, the inode back: every line of both files', J([(tt.match(/ r1-/g) || []).length, (tt.match(/ r2-/g) || []).length]));
    await h.ask({ op: 'maplog-done', id: two.id });
    fs.appendFileSync(log, line(3, 0));
    const go = await h.ask({ op: 'maplog' }), tg = text();
    ok(go.code === 'ok' && / r3-0/.test(tg) && !/ r[12]-/.test(tg), 'H6 ... then only the new line', tg);
    await h.ask({ op: 'maplog-done', id: go.id });
    // the part's file goes after a while, its mark stays: sent later, it still counts
    const k = await helper('H6 keep', { MIRROR_MAP_KEEP_MS: '150' }, (x) => mkApp(x, 2, 'cat_clusters'));
    const klog = path.join(k.woc, 'log', 'waze-on-cluster.log'), kgz = path.join(k.run, 'maps.log.gz');
    fs.writeFileSync(klog, '12:00:00.000 I render: early\n');
    const k1 = await k.ask({ op: 'maplog' });
    await until(() => !there(kgz), 2000);
    const gone = !there(kgz), kd = await k.ask({ op: 'maplog-done', id: k1.id });
    fs.appendFileSync(klog, '12:00:01.000 I render: late\n');
    const k2 = await k.ask({ op: 'maplog' });
    const kt = there(kgz) ? zlib.gunzipSync(fs.readFileSync(kgz)).toString('utf8') : '';
    ok(gone && kd.type === 'ok' && k2.code === 'ok' && /late/.test(kt) && !/early/.test(kt), 'H6 a part sent after its file went: counted, not sent again', J([gone, kd, kt]));
    await k.stop();
    // things in place of a log that root must not follow
    const secret = path.join(h.tmp, 'secret.txt');
    fs.writeFileSync(secret, 'a secret line\n');
    fs.unlinkSync(log);
    fs.unlinkSync(log + '.1');
    fs.symlinkSync(secret, log);
    fs.symlinkSync(secret, path.join(h.woc, 'journal', 'journal-20261214T161511Z-stop.log'));
    let fifo = false;
    try { cp.execFileSync('mkfifo', [path.join(h.woc, 'journal', 'journal-20261215T161511Z-stop.log')]); fifo = true; } catch (x) { fifo = false; }
    const s = await h.ask({ op: 'maplog' });
    ok(s && s.code === 'none' && h.exit === null, 'H6 a symlink' + (fifo ? ' and a FIFO' : '') + ' in place of a log: not read', J([s, text()]));
    fs.unlinkSync(log);
    fs.writeFileSync(log, ('12:00:04.000 I render: many lines of a long log, number 0\n').repeat(60000));
    const big = await h.ask({ op: 'maplog' });
    ok(big.code === 'ok' && text().length < 1700000 && fs.lstatSync(gz).size < 1048576, 'H6 a big log: the newest 1.5 MB', String(text().length));
    // two folders that say they are the app, with one user: fine; the app gone: nothing handed out
    mkApp(h, 3, 'cat_clusters');
    const same = await h.ask({ op: 'maplog' });
    [2, 3].forEach((n) => fs.writeFileSync(path.join(h.oap, 'oap_' + n, 'source', 'package.json'), '{'));
    const none = await h.ask({ op: 'maplog' });
    ok(same.code === 'ok' && none.code === 'noapp', 'H6 the app\'s user not found: nothing handed out', J([same, none]));
    const left = await h.stop();
    ok(!there(gz) && left < 2000, 'H6 stopped: the file does not stay');
}

function scrubs() {
    const src = read(SRC), i = src.indexOf('function scrub(line)'), j = src.indexOf('\n}\n', i) + 3;
    const box = { LINE_CUT: 2000 };
    vm.runInNewContext(src.slice(i, j) + '\nthis.scrub = scrub;', box);
    const cut = [['joining ssid "Garage 5G" now', 'Garage'], ['ssid=Garage5G, ok', 'Garage'], ['{"ssid":"Garage 5G","n":1}', 'Garage'], ['{"title":"Some \\"song\\" name","n":1}', 'song'], ['phone "Ann" up', 'Ann'], ['Ann\u2019s iPhone joined', 'Ann'], ['iPhone (Ann) joined', 'Ann'],
        ['next street: Main', 'Main'], ['destination "Main 5"', 'Main'], ['lat 10.12 lon 20.34', '10.12'], ['{"lat":10.1,"lon":20.3}', '10.1'], ['at 10.12345,20.54321', '10.12345'], ['aa:bb:cc:dd:ee:ff joined', 'aa:bb'], ['from 172.20.10.7:80', '172.20'],
        ['peer 2001:db8:1:2:3:4:5:6 up', 'db8'], ['WBA1234567890ABCD', 'WBA'], ['mail a.b@example.com', 'example'], ['GET http://host/x?token=1', 'token'], ['key 0123456789abcdef0123', '0123456789'], ['psk hunter2x', 'hunter'], ['call +381 60 123 4567', '123'],
        ['{"deviceName":"Pixel of Sam","n":1}', 'Sam'], ['{"ssid":"Garage 5', 'Garage'], ['joining ssid "Garage 5', 'Garage'], ['core context_WBA0A0A00A0A00000.txt', 'WBA0'], ['passphrase="hunter2x"', 'hunter'],
        ['Authorization: Bearer abc.def-ghi', 'abc'], ['jwt eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0In0.sig', 'eyJ']];
    const bad = cut.filter((c) => box.scrub(c[0]).indexOf(c[1]) >= 0).map((c) => c[0] + ' -> ' + box.scrub(c[0]));
    ok(!bad.length, 'H7 names, positions, addresses, keys and links are cut', bad.join(' | '));
    vm.runInNewContext(src.slice(src.indexOf('function goes(line)'), src.indexOf('\n}\n', src.indexOf('function goes(line)')) + 3) + '\nthis.goes = goes;', box);
    const T = '2026-12-13T16:15:11.123456Z ';
    const yes = ['cluster-render.service cluster-render[12]: I x', 'waze-on-cluster-journal.service journal-keep[3]: x', 'journal-keep: x', 'waze-on-cluster-patchd.service node[4]: x', 'kernel: Out of memory: killed process 5', 'carplay.service systemd[1]: Started x', 'carplay.service wocpatch: x', 'carplay.service carplay[9]: wocpatch: x'];
    const no = ['kernel: Connecting with x', 'carplay.service carplay[9]: device name: Ann', 'aapd.service aapd[3]: Pixel of Sam', 'recmgr.service recmgr[1]: x', '', 'x'];
    ok(yes.every((l) => box.goes(T + l)) && !no.some((l) => box.goes(T + l)), 'H7 a kept journal: Maps on cluster\'s and the render\'s lines; others\' only from systemd or its patch', J([yes.filter((l) => !box.goes(T + l)), no.filter((l) => box.goes(T + l))]));
    const keep = ['2026-12-13 16:15:11.123 I dcsm: slot 0x104 status 1 content 0x1000300 class 0 map 0', '2026-12-13T16:15:11.123456Z cluster-render.service cluster-render[12]: I render: 59.9 frames/s (12.3 MB, 1200 frames)', 'I status {"ev":"status","state":"showing","target":"map","n":5}',
        'I status {"state":"frozen","reason":"the phone\'s cluster stream froze","cluster":1,"hud":1}', 'I status {"source":"phone","mirror":"off","n":5}', 'I guidance: listening for the phone\'s own guidance on /run/x.sock'];
    const lost = keep.filter((l) => box.scrub(l) !== l).map((l) => box.scrub(l));
    ok(!lost.length, 'H7 an ordinary line stays as it is', lost.join(' | '));
    const t = Date.now();
    ['a', '1.', 'a:', '"title":"\\', 'x@', '+1 ', 'eyJ', 'eyJa.', 'bearer ', 'name', '"namename'].forEach((x) => box.scrub(x.repeat(200000)));
    ok(Date.now() - t < 1500, 'H7 very long lines: quick', (Date.now() - t) + ' ms');
}

async function main() {
    const t0 = Date.now();
    staticChecks();
    scrubs();
    try { await Promise.all([startStop(), wifi(), requests(), owner(), maps()]); } finally {
        KIDS.forEach((k) => { try { k.kill('SIGKILL'); } catch (e) { /* gone */ } });
        TMPS.forEach((d) => { try { rmTree(d); } catch (e) { /* left */ } });
    }
    console.log('\n' + passed + ' ok, ' + failed + ' failed (' + ((Date.now() - t0) / 1000).toFixed(1) + ' s)');
    process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.log('FAIL the check itself: ' + (e && e.stack || e)); process.exit(1); });
