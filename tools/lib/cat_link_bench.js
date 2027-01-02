'use strict';
/**
 * cat_link_bench.js - two apps of the car as two processes on one made-up clock, for the checks of Cat Link: the whole apps/cat_clusters/main.js (or, for many lives,
 * only its link_desk.js with the real recorder) beside the whole apps/cat_link/main.js. They share a folder in place of /dev/shm, the car's words (cat_link_world.js)
 * and nothing else. The parent moves the clock on, 100 ms at a time, in both.
 *
 *   const b = new Bench({ root, linkRoot });       // linkRoot: the tree of apps/cat_link, a mutant's in the checks
 *   await b.start('cc' | 'desk' | 'link', { recOn });  await b.step({ k, press: { link: 'take' } }) -> { cc, link }: what each did in these 100 ms
 *   b.kill(name); b.freeze(name, on); b.sleep(ms); b.reboot(); b.end()
 * The server is played inside each process (srv: what it answers now), and tells the parent every request.
 * Node 8.16.2 and later.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');
const crypto = require('crypto');
const STEP = 100;

/* ---------------- one process ---------------- */
function child() {
    const E = JSON.parse(process.env.BENCH), Module = require('module'), EE = require('events'), zlib = require('zlib'), kind = E.kind;
    const SH = path.join(E.root, 'shared'), KIT = path.join(E.root, 'kit', 'runtime'), APP = kind === 'link' ? path.join(E.linkRoot, 'apps', 'cat_link') : path.join(E.root, 'apps', 'cat_clusters');
    const tell = process.send.bind(process), W = require('./cat_link_world');
    let slept = E.slept, clock, vnow;
    if (kind === 'cc') {
        const DE = require(path.join(E.root, 'tools', 'dash_engine.js'))(E.root);
        clock = DE.clock;
        clock.at(clock.NOON + E.t);
        vnow = () => clock.now() - clock.NOON;
    } else {
        // the clock of dash_engine.js in small: timers in order, everything else stands still
        const NOON = Date.UTC(2027, 1, 10, 11, 0), q = new Map(), im = global.setImmediate;
        let now = NOON + E.t, seq = 0;
        const add = (every) => (fn, ms, ...a) => { const id = ++seq, d = Math.max(1, Number(ms) || 0); q.set(id, { at: now + d, ms: d, fn: () => fn(...a), every }); return { id, ref() { return this; }, unref() { return this; } }; };
        global.setTimeout = add(false); global.setInterval = add(true);
        global.clearTimeout = global.clearInterval = (h) => { if (h) q.delete(h.id); };
        Date.now = () => now;
        process.hrtime = (p) => { const m = now - NOON + 1e8, s = Math.floor(m / 1000), n = Math.round((m - s * 1000) * 1e6); return p ? [s - p[0] - (n < p[1] ? 1 : 0), n - p[1] + (n < p[1] ? 1e9 : 0)] : [s, n]; };
        clock = { NOON, thrown: [], now: () => now, at(ms) { now = ms; },
            async tick(ms) {
                const end = now + ms;
                for (;;) {
                    let best = null, bid = 0;
                    q.forEach((t, id) => { if (t.at <= end && (!best || t.at < best.at)) { best = t; bid = id; } });
                    if (!best) break;
                    now = Math.max(now, best.at);
                    if (best.every) best.at = now + best.ms; else q.delete(bid);
                    try { best.fn(); } catch (e) { clock.thrown.push(String(e && e.stack || e)); }
                }
                now = end;
                await new Promise((r) => im(() => im(r)));
            } };
        vnow = () => now - NOON;
        const res = Module._resolveFilename;
        Module._resolveFilename = function (req, parent, a, b) {
            const m = /^\.\/kit\/(.+)$/.exec(req);
            return res.call(this, m && parent && path.dirname(parent.filename) === SH ? path.join(KIT, m[1]) : req, parent, a, b);
        };
    }
    const upMs = () => 1000000 + vnow() + slept;
    os.uptime = () => upMs() / 1000;
    let rs = 7 + E.starts * 13;
    crypto.randomBytes = (n) => { const b = Buffer.alloc(n); for (let i = 0; i < n; i++) { rs = (rs * 48271) % 2147483647; b[i] = rs & 255; } return b; };
    Object.assign(process.env, { CAT_LINK_SHM: E.shm, SCREEN_DIR: path.join(E.shm, 'bimmer-lab'), CAT_LINK_MEMINFO: path.join(E.dir, 'meminfo'), WAZE_STATUS: path.join(E.dir, 'waze.json') });
    // the car's own files, and a disk that answers at once and in order
    const map = (p) => (typeof p !== 'string' ? p : p.indexOf('/dev/shm') === 0 ? E.shm + p.slice(8) : p === '/etc/machine-id' ? path.join(E.dir, 'mid-' + E.name) : p === '/proc/sys/kernel/random/boot_id' ? path.join(E.dir, 'boot') : p);
    let left = 0;                        // so many renames to live
    // room on its flash for so many writes more, then ENOSPC (its log is the bench's own)
    let room = Infinity;
    const writes = (k, a) => typeof a[0] === 'string' && a[0].indexOf(E.data) === 0 && !/\.log$/.test(a[0]) && (/^(writeFile|appendFile|mkdir)/.test(k) || (/^open/.test(k) && /[wax+]/.test(String(a[1] || 'r'))));
    Object.keys(fs).forEach((k) => {
        if (typeof fs[k] !== 'function' || /^[A-Z_]/.test(k) || k === 'watch') return;
        const f = fs[k];
        fs[k] = function (...a) {
            if (a[0] === '/proc/uptime' && /^readFile/.test(k)) { const v = (upMs() / 1000).toFixed(2) + ' 1.00\n'; if (k === 'readFileSync') return v; return a[a.length - 1](null, v); }
            a[0] = map(a[0]);
            if (room !== Infinity && writes(k, a) && --room < 0) { room = -1; const e = Object.assign(new Error('ENOSPC: no space left on device, ' + k), { code: 'ENOSPC' }), cb = a[a.length - 1]; if (/Sync$/.test(k) || typeof cb !== 'function') throw e; cb(e); return undefined; }
            if (/^rename/.test(k)) { a[1] = map(a[1]); if (left > 0 && --left === 0) process.kill(process.pid, 'SIGKILL'); }
            return f.apply(this, a);
        };
    });
    Object.keys(fs).filter((k) => /Sync$/.test(k) && typeof fs[k.slice(0, -4)] === 'function' && !/^exists|^realpath/.test(k)).forEach((k) => {
        const f = fs[k];
        fs[k.slice(0, -4)] = (...a) => { const cb = a.pop(); let r, e = null; try { r = f.apply(fs, a); } catch (x) { e = x; } cb(e, r, a[1]); };
    });
    ['gzip', 'gunzip', 'deflateRaw', 'inflateRaw', 'deflate'].forEach((k) => { const f = zlib[k + 'Sync']; zlib[k] = (b, o, cb) => { if (typeof o === 'function') { cb = o; o = {}; } let r, e = null; try { r = f(b, o); } catch (x) { e = x; } setImmediate(() => cb(e, r)); }; });
    // the server
    let srv = E.srv;
    // the Store's list (Bench.store), when there is one
    if (kind === 'link') {
        const N = require('net'), old = N.connect, list = path.join(E.dir, 'store.json');
        N.connect = function (p) {
            if (typeof p !== 'string' || !/updater\.sock$/.test(p) || !fs.existsSync(list)) return old.apply(this, arguments);
            const s = new EE(); s.setEncoding = s.destroy = s.write = () => {};
            setImmediate(() => { s.emit('connect'); s.emit('data', JSON.stringify({ type: 'state', components: JSON.parse(fs.readFileSync(list, 'utf8')) }) + '\n'); });
            return s;
        };
    }
    const rowsOf = (b) => zlib.gunzipSync(b).toString().split('\n').filter((x) => x && x[0] !== '#').length - 1;
    const textOf = (b) => { try { return zlib.gunzipSync(b).toString(); } catch (e) { return ''; } };
    const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
    require('dns').Resolver = class { setServers() {} resolve4(h, o, cb) { cb = cb || o; if (srv.net === false) setImmediate(() => cb(Object.assign(new Error('x'), { code: 'ETIMEOUT' }))); else setImmediate(() => cb(null, ['192.0.2.9'])); } cancel() {} };
    // srv.port: a real receiver on 127.0.0.1 (cat_link_server_check.js); the made-up clock waits for its answer
    let flying = 0;
    const real = (q, ro, b) => {
        flying++;
        const done = () => { flying--; }, body = b === undefined ? null : Buffer.from(b);
        const rq = require('http').request({ host: '127.0.0.1', port: srv.port, method: ro.method, path: ro.path, headers: ro.headers, agent: false }, (a) => {
            const parts = [];
            a.on('data', (d) => parts.push(d));
            a.on('end', () => {
                const text = Buffer.concat(parts), s = new EE();
                tell({ ask: { app: E.name, path: ro.path, st: a.statusCode, ua: ro.headers['User-Agent'], car: ro.headers['X-Car-Id'] || null, sha: body && /segments/.test(ro.path) ? crypto.createHash('sha256').update(body).digest('hex') : null, pair: /\/pair$/.test(ro.path) ? JSON.parse(String(body)) : null } });
                s._secureEstablished = true; q.emit('socket', s);
                const r = new EE(); r.statusCode = a.statusCode; r.headers = a.headers; r.complete = true; q.emit('response', r);
                setImmediate(() => { r.emit('data', text); r.emit('end'); r.emit('close'); done(); });
            });
        });
        rq.on('error', (e) => { q.emit('error', e); done(); });
        if (body) rq.end(body); else rq.end();
    };
    const landed = () => (flying ? new Promise((r) => setImmediate(r)).then(landed) : null);
    require('https').request = (ro) => {
        const q = new EE();
        q.setTimeout = q.abort = q.destroy = () => {};
        q.end = (b) => {
            const h = ro.headers, key = sha(String(h.Authorization || '').slice(7)), p = ro.path, known = srv.keys.indexOf(key) >= 0;
            if (srv.port) { real(q, ro, b); return; }
            let st = 200, j = { ok: true };
            if (/\/pair$/.test(p)) j = { ok: true, code: '428913', ttl_s: 600 };
            else if (/\/healthz$/.test(p)) st = 200;
            else if (!known) { st = 403; j = { ok: false, error: 'pending' }; } else if (/\/segments$/.test(p)) { st = srv.seg || 201; j = st < 300 ? { ok: true } : { ok: false, error: 'x', retry: srv.retry }; } else if (!/\/(ping|logs)$/.test(p)) st = 304;
            // the camera base of the server (Bench.cameras), for a key it knows
            const c = known && /\/cams(\/|\?|$)/.test(p) ? srv.cams : null, index = /\/cams\/index$/.test(p), pack = c && !index ? fs.readFileSync(c.file) : null, head = {};
            if (c) {
                st = pack && h['If-None-Match'] === c.etag ? 304 : 200;
                if (index) j = { ok: true, format: 1, on: true, cc: { RS: ['warn', 0] }, sets: [{ set: 'europe', serial: 1, etag: c.etag, bytes: c.bytes, count: c.n, built: '2026-12-16T00:00:00.000Z' }] };
                else if (st === 200) Object.assign(head, { etag: c.etag, 'x-sha256': c.sha, 'x-cams-serial': '1', 'x-cams-count': String(c.n), 'content-length': String(c.bytes) });
            }
            let meta = null;
            if (/\/segments$/.test(p)) { try { meta = JSON.parse(zlib.gunzipSync(b).toString().split('\n')[0].replace(/^#\s*/, '')); } catch (e) { meta = null; } }
            tell({ ask: { app: E.name, path: p, st, ua: h['User-Agent'], car: h['X-Car-Id'] || null, log: h['X-Log-Name'] || null, text: h['X-Log-Name'] ? textOf(b) : null, key, trip: h['X-Trip-Id'] || (meta && meta.trip) || null, seq: h['X-Seq'] || (meta && meta.seq), rows: /\/segments$/.test(p) ? rowsOf(b) : null, pair: /\/pair$/.test(p) ? JSON.parse(String(b)) : null } });
            const s = new EE();
            s._secureEstablished = true;
            setImmediate(() => { q.emit('socket', s); const r = new EE(); r.statusCode = st; r.headers = head; r.complete = true; q.emit('response', r); setImmediate(() => { r.emit('data', pack ? (st === 200 ? pack : Buffer.alloc(0)) : Buffer.from(JSON.stringify(j))); r.emit('end'); r.emit('close'); }); });
        };
        return q;
    };
    // the kit
    const SJ = JSON.parse(fs.readFileSync(path.join(APP, 'app.json'), 'utf8')), file = path.join(E.data, 'settings.json');
    const settings = { v: SJ.settings.reduce((o, s) => { o[s.key] = s.default; return o; }, {}), fns: [], get(k) { return this.v[k]; }, onChange(f) { this.fns.push(f); }, item: (k) => SJ.settings.find((s) => s.key === k), display: String,
        set(k, x) { this.v[k] = x; fs.writeFileSync(file + '.tmp', JSON.stringify(this.v)); fs.renameSync(file + '.tmp', file); this.fns.forEach((f) => f(k, x)); } };
    try { Object.assign(settings.v, JSON.parse(fs.readFileSync(file, 'utf8'))); } catch (e) { Object.assign(settings.v, E.values || {}); }
    const lines = [], log = {};
    ['info', 'warn', 'error', 'debug'].forEach((l) => { log[l] = (...a) => { const s = l + ' ' + a.join(' '); lines.push(s); if (l !== 'debug') fs.appendFileSync(path.join(E.data, SJ.id + '.log'), vnow() + ' ' + s + '\n'); }; });
    const hs = {}, no = () => Promise.reject(new Error('none')), signals = {
        watch(i, inst, h) { const r = { iface: i, available: false, proxy: { getValue: () => Promise.reject(new Error('no getter')) }, error: null, shutdown: () => Promise.resolve() };
            if (!SJ.signals[i]) return Promise.resolve(Object.assign(r, { error: 'not in app.json' }));
            return Promise.resolve().then(() => { Object.keys(h).forEach((f) => { if (SJ.signals[i][f]) (hs[i + '|' + f] = hs[i + '|' + f] || []).push(h[f]); }); r.available = true; return r; }); },
        loadConfig: (i) => (SJ.signals[i] ? { fields: SJ.signals[i] } : null), hasNative: () => true, proxy: no, on: no, call: no, set: no, onAvailable: no };
    const spec = Object.assign({}, SJ), bg = { log, settings, signals, spec, dataDir: E.data };
    // what is looked at from outside: the recorder's rows, the desk, the grant
    const Rec = require(path.join(SH, 'recorder.js')), IF = require(path.join(SH, 'rec_signals.js')).IF, feed = W.maker(IF);
    let rows = [], rec = null, desk = null, grant = null, hooks = null, camsOut = null, diary = null;
    const target = (c) => { const g = c ? require(path.join(SH, 'cams_show.js')).targetOf(c.status()) : null; return g ? g.type + ' ' + g.lim : null; };
    const row = Rec.prototype._row;
    Rec.prototype._row = function (t, w) { rows.push(Math.floor(t)); return row.call(this, t, w); };
    const go = Rec.prototype.start;
    Rec.prototype.start = function () { rec = this; return go.call(this); };
    const main = (stubs, before) => {
        const rr = Module._resolveFilename;
        Module._resolveFilename = function (req, parent, a, b) {
            if (parent && path.dirname(parent.filename || '') === APP && req.indexOf('./') === 0) {
                if (stubs[req]) return stubs[req];
                if (req.indexOf('./kit/') === 0) return rr.call(this, path.join(KIT, req.slice(6)), parent, a, b);
                if (!fs.existsSync(path.join(APP, req.slice(2) + '.js'))) {
                    if (SJ.shared.indexOf(req.slice(2) + '.js') < 0) throw new Error(req + ' is not in app.json');
                    return rr.call(this, path.join(SH, req.slice(2)), parent, a, b);
                }
            }
            return rr.call(this, req, parent, a, b);
        };
        let opt = null;
        require.cache.MGU = new Module('MGU'); require.cache.MGU.exports = { run: (o) => { opt = o; } }; require.cache.MGU.loaded = true;
        if (before) before();
        require(path.join(APP, 'main.js'));
        return opt.background(bg);
    };
    if (kind === 'link') {
        main({ './kit/mgu': 'MGU' }, () => {
            const G = require(path.join(APP, 'grant.js')), s = G.prototype.start;
            G.prototype.start = function (p) { grant = this; return s.call(this, p); };
            const O = path.join(APP, 'cams_out.js');
            if (fs.existsSync(O)) { const C = require(O), open = C.prototype.open; C.prototype.open = function () { camsOut = this; return open.call(this); }; }
            const B = require(path.join(APP, 'diary.js')), look = B.prototype.step;
            B.prototype.step = function () { diary = this; return look.call(this); };
            // a small flash
            const up = Rec.uplink;
            if (E.cap) Rec.uplink = function (x) { const l = up.call(this, x); l.store.cap = l.store._capEff = E.cap; return l; };
        });
    } else {
        // (an older Cat Clusters has no desk)
        const D = fs.existsSync(path.join(SH, 'link_desk.js')) ? require(path.join(SH, 'link_desk.js')) : null, s = D && D.prototype.start;
        if (D) D.prototype.start = function (p) { desk = this; return s.call(this, p); };
        if (kind === 'cc') {
            const list = main({ './kit/mgu': 'MGU' });
            hooks = list[0].hud && list[0].hud.recHooks;
            list.forEach((e) => { if (e.hud && e.hud.drive) e.hud.drive.uptime = () => upMs() / 1000; });
        } else {
            // the desk and the recorder as main.js joins them, without the displays
            const Hub = require(path.join(SH, 'signal_hub.js')), hub = new Hub(signals, log), Up = require(path.join(SH, 'rec_upload.js'));
            const d = new D({ dataDir: E.data, version: SJ.version, log, settings }).open();
            const link = Rec.uplink({ dataDir: E.data, spec, log, Uploader: Up, tripOpen: () => !!(rec && rec.trip) });
            const clk = new (require(path.join(SH, 'car_clock.js')))({ hub, settings, dataDir: E.data, log });
            const r = new Rec({ hub, settings, log, dataDir: E.data, spec, Uploader: Up, clock: clk, store: link.store, uplink: link.up, given: () => d.given('rec') });
            hooks = d.hooks(r.hooks());
            // the cameras and the courier as main.js makes them
            let cams = null, show = null, job = null;
            if (E.values && E.values.camsOn !== false) {
                const Pos = require(path.join(SH, 'position.js')), Cams = require(path.join(SH, 'cams.js')), Show = require(path.join(SH, 'cams_show.js'));
                const position = new Pos({ hub, dataDir: E.data, version: SJ.version, log, LazyWatch: require(path.join(SH, 'lazy_watch.js')), RecSignals: require(path.join(SH, 'rec_signals.js')), parked: () => now.parked });
                cams = new Cams({ hub, settings, dataDir: E.data, version: SJ.version, log, position, given: () => d.given('cams'), uplink: link.up, countries: require(path.join(SH, 'cams_countries.js')), route: () => null });
                show = new Show({ cams, settings, given: () => d.given('cams'), log, extras: null, hooks: { stage: () => (now.parked ? 'P' : 'D'), demo: () => false, waze: () => null, hud: () => null } });
            }
            r.start();
            if (cams) { cams.start(); show.start(); }
            const courier = () => { const J = require(path.join(SH, 'faults_job.js')); return (job = new J({ up: link.up, dataDir: E.data, log })); };
            let was = false;
            if (show) setInterval(() => { const t = !!r.trip; if (was && !t) d.drive('end'); was = t; }, 500);
            d.start({ recorder: r, up: link.up, store: link.store, cams, show, faults: courier, trip: () => !!r.trip, moment: () => (now.parked ? null : 'moving'), running: () => true, fesAge: () => Infinity, speed: () => 0, logPath: link.up.logPath });
            process.on('exit', () => { r.stop(); if (job) job.stop(); });
        }
    }
    /** Who warns, and of what at this moment. cc: src, what the driver sees; own: its own service's word. link: how its service runs. */
    const sources = () => {
        if (kind === 'link') return camsOut ? { mode: camsOut.mode, tgt: target(camsOut.cams), why: camsOut.why(), low: camsOut.low, faults: grant.now.faults } : null;
        const p = desk && desk.p;
        return p && p.show ? { src: p.show.cams === desk.remote ? 'link' : 'own', shown: target(p.show.cams), own: desk.given('cams') ? null : target(p.cams), n: desk.shadow ? desk.shadow.n : desk.g.shadow, on: settings.get('camsOn') !== false, given: desk.given('cams') } : null;
    };
    /** What the page would say now; card: the row «Trips» with its card, and the line's own card. */
    let card = null;
    const saying = () => {
        if (kind !== 'link') { const v = desk.view(), PL = require(path.join(SH, 'page_link.js')), pg = { link: desk, kget: (k) => settings.get(k) }, x = v && PL.lines(pg, v), y = PL.recLine(pg); return x ? [x.text, x.note || '', y ? y.text : ''].join(' / ') : ''; }
        const u = { grant, recorder: rec, up: rec.up, store: rec.store, cams: camsOut, faults: null, diary, standing: null, clock: { offset: () => 60 } }, F = require(path.join(APP, 'facts.js')), w = F(u, settings, { sought: false, done: false }), l = require(path.join(APP, 'lines.js')).line(w);
        const R = require(path.join(APP, 'lines.js')).rows(w, 'main'), c = R.filter((x) => x.key === 'cams')[0], t = R.filter((x) => x.key === 'trips')[0];
        card = t.value + ' / ' + [t.look.name].concat(t.look.desc, t.look.steps, t.look.foot || []).join(' / ') + (l.look ? ' // ' + [l.look.name].concat(l.look.desc, l.look.steps || [], l.look.foot || []).join(' / ') : '');
        return l.text + ' / ' + (l.dim || '') + ' / cameras: ' + (c ? c.value : '');
    };
    const now = { parked: true }, asked = {};
    const say = (i, f, v) => (hs[i + '|' + f] || []).forEach((h) => { try { h(v); } catch (e) { clock.thrown.push(String(e && e.stack)); } });
    process.on('message', (m) => {
        if (m.exit) { process.emit('exit', 0); process.reallyExit(0); }
        srv = m.srv; slept = m.slept; left = m.die || 0; if (m.full !== undefined) room = m.full === null ? Infinity : m.full;
        if (clock.now() !== clock.NOON + m.t) clock.at(clock.NOON + m.t);         // it hung: its timers come late, once each
        rows = [];
        if (typeof m.k === 'number') { now.parked = W.speedAt(m.k / 10) === 0; feed(say, m.k, clock.now()); if (hooks) W.UDS.forEach((id) => { const p = hooks.want(id); if (p > 0 && !(vnow() - asked[id] < p)) { asked[id] = vnow(); hooks.put(id, W.uds(id, m.k / 10)); } }); }
        let press = null;
        if (m.set) Object.keys(m.set).forEach((s) => settings.set(s, m.set[s]));
        if (m.press) press = m.press === 'code' ? rec.pageOpen(true) || null : m.press === 'recOn' ? settings.set('recOn', true) || null : kind === 'link' ? (m.press === 'yes' || m.press === 'no' ? grant.answer(m.press === 'yes') : m.press === 'tell' ? rec.clearLost().then((y) => { if (y) diary.tell(); }) && null : grant[m.press]()) : desk[m.press]();
        clock.tick(m.ms).then(landed).then(() => tell({ did: { rows, trip: rec && rec.trip ? rec.trip.id : null, press, on: !!(rec && rec.on), view: grant ? grant.view() : desk ? desk.view() : null, given: desk ? ['rec', 'cams', 'faults'].filter((r) => desk.g[r]) : null,
            cams: sources(), say: m.say ? saying() : null, card: m.say ? card : null, stats: rec ? rec.store.stats() : null, up: rec ? rec.up.view() : null, car: rec ? rec.carId : null, unsent: rec ? rec.store.stats().unsentSegs : 0, lines: lines.splice(0), thrown: clock.thrown.splice(0) } }));
    });
    process.on('disconnect', () => process.reallyExit(0));
    setImmediate(() => setImmediate(() => tell({ up: true })));
}

/* ---------------- the parent ---------------- */
const rm = (p) => { let st; try { st = fs.lstatSync(p); } catch (e) { return; } if (st.isDirectory()) { fs.readdirSync(p).forEach((n) => rm(path.join(p, n))); fs.rmdirSync(p); } else fs.unlinkSync(p); };
const mk = (p) => { try { fs.mkdirSync(p); } catch (e) { /* there */ } };
const all = new Set();
process.on('exit', () => { all.forEach((b) => b.end()); });

class Bench {
    constructor(o) {
        this.root = o.root; this.linkRoot = o.linkRoot || o.root;
        this.dir = fs.mkdtempSync(path.join(os.tmpdir(), 'catlink-'));
        this.shm = path.join(this.dir, 'shm'); mk(this.shm);
        this.t = 0; this.slept = 0; this.boots = 0; this.starts = 0;
        this.srv = { net: true, seg: 201, retry: 'backoff', keys: [crypto.createHash('sha256').update('k'.repeat(43)).digest('hex')] };
        this.asks = []; this.lines = { cc: [], link: [] }; this.p = {}; this.fz = {}; this.room = {};
        this._boot();
        // two apps read one machine-id; the copies are apart so that a check can make them differ
        ['cc', 'link'].forEach((n) => { mk(this.data(n)); fs.writeFileSync(path.join(this.dir, 'mid-' + n), '3e5a1c0f9d8b4a6e8f7c6b5a4d3c2b1a\n'); fs.writeFileSync(path.join(this.data(n), 'uplink.json'), JSON.stringify({ ip: '192.0.2.7', dns: ['192.0.2.1'] })); });
        mk(path.join(this.data('cc'), 'rec'));
        fs.writeFileSync(path.join(this.data('cc'), 'rec', 'server.json'), JSON.stringify({ host: 'rec.example.test', port: 443, prefix: '', key: 'k'.repeat(43), paired: true }));
        this.memory(800);
        all.add(this);
    }
    data(name) { return path.join(this.dir, name); }
    /** What /proc/meminfo says to Cat Link, MB; null: there is none. */
    memory(mb) { const f = path.join(this.dir, 'meminfo'); try { fs.unlinkSync(f); } catch (e) { /* none */ } if (mb !== null) fs.writeFileSync(f, 'MemTotal:        3900000 kB\nMemFree:          100000 kB\nMemAvailable:   ' + mb * 1024 + ' kB\n'); }
    /** The server has a camera base: the made-up cameras of cat_link_world.js. */
    cameras() {
        const P = require(path.join(this.root, 'shared', 'cams_pack.js')), zlib = require('zlib'), recs = require('./cat_link_world').cameras();
        const gz = zlib.gzipSync(Buffer.from(JSON.stringify(P.encode(recs, { set: 'europe', serial: 1, built: '2026-12-16T00:00:00.000Z', attr: 'made up', lic: [['osm', 'ODbL-1.0', 'made up']], cc: { RS: ['warn', 0] } })))), sha = crypto.createHash('sha256').update(gz).digest('hex');
        const file = path.join(this.dir, 'cams.gz'); fs.writeFileSync(file, gz);
        this.srv.cams = { file, etag: '"1-' + sha.slice(0, 8) + '"', sha, n: recs.length, bytes: gz.length };
        return recs.length;
    }
    _boot() { fs.writeFileSync(path.join(this.dir, 'boot'), ('0000000' + (++this.boots)).slice(-8) + '-8d1e-4c33-9a43-1b2e3f4a5b6c\n'); }
    /** root: another tree for this one (an older Cat Clusters). */
    start(kind, values, root) {
        if (this.srv.port && kind !== 'link') { try { const f = path.join(this.data('cc'), 'rec', 'server.json'), j = JSON.parse(fs.readFileSync(f, 'utf8')); if (j.key === 'k'.repeat(43)) fs.writeFileSync(f, JSON.stringify(Object.assign(j, { paired: false }))); } catch (e) { /* none */ } }
        const name = kind === 'link' ? 'link' : 'cc';
        const env = { kind, name, root: root || this.root, linkRoot: this.linkRoot, dir: this.dir, shm: this.shm, data: this.data(name), t: this.t, slept: this.slept, srv: this.srv, starts: ++this.starts, values, cap: name === 'link' ? this.cap : null };
        const c = cp.fork(__filename, [], { env: Object.assign({}, process.env, { BENCH: JSON.stringify(env) }), execArgv: [], stdio: ['ignore', 'ignore', process.env.BENCH_ERR ? 'inherit' : 'ignore', 'ipc'] });
        const p = { c, wait: null, dead: false };
        this.p[name] = p; this.fz[name] = false; delete this.room[name];
        c.on('message', (m) => { if (m.ask) { this.asks.push(m.ask); return; } const w = p.wait; p.wait = null; if (w) w(m.did || m); });
        const gone = () => { p.dead = true; if (this.p[name] === p) delete this.p[name]; const w = p.wait; p.wait = null; if (w) w(null); };
        c.on('exit', gone); c.on('error', gone);
        return new Promise((r) => { p.wait = r; });
    }
    _to(name, m) { const p = this.p[name]; if (!p || p.dead || this.fz[name]) return Promise.resolve(null); return new Promise((r) => { p.wait = r; p.c.send(m, (e) => { if (e && p.wait) { p.wait = null; r(null); } }); }); }
    /** 100 ms (o.ms) in both; o: k (the drive's tick), press { cc | link: name }, set { cc | link: { setting: value } }, die { cc | link: n renames }, full { cc | link: room for n writes more, null: again }, first: who goes first (each its turn). */
    async step(o) {
        o = o || {};
        const msg = (n) => ({ say: o.say, t: this.t, slept: this.slept, srv: this.srv, k: o.k, ms: o.ms || STEP, press: o.press && o.press[n], set: o.set && o.set[n], die: o.die && o.die[n], full: this.room[n] }), out = {};
        // (one that hangs hears nothing: what its flash takes is told when it is awake)
        ['cc', 'link'].forEach((n) => { if (o.full && o.full[n] !== undefined) this.room[n] = o.full[n]; });
        for (const n of o.first === 'link' ? ['link', 'cc'] : ['cc', 'link']) { const m = msg(n); if (!this.fz[n]) delete this.room[n]; out[n] = await this._to(n, m); }
        this.t += o.ms || STEP;
        ['cc', 'link'].forEach((n) => { if (out[n]) this.lines[n].push(...out[n].lines); });
        return out;
    }
    kill(name) { const p = this.p[name]; if (!p) return Promise.resolve(); return new Promise((r) => { p.c.on('exit', () => r()); p.c.kill('SIGKILL'); }); }
    stop(name) { const p = this.p[name]; if (!p) return Promise.resolve(); return new Promise((r) => { p.c.on('exit', () => r()); p.c.send({ exit: true }); }); }
    /** What the updater lists as installed: [{ id, installed }]. */
    store(rows) { fs.writeFileSync(path.join(this.dir, 'store.json'), JSON.stringify(rows)); }
    /** Removed by the Store: its process, its data and what it had in /dev/shm; the updater's list knows it no more. */
    async remove(name) { await this.kill(name); rm(this.data(name)); rm(path.join(this.shm, name === 'cc' ? 'cat-clusters' : 'cat-link')); }
    /** The folder of an app installed anew: nothing of ours in it. */
    home(name) { mk(this.data(name)); fs.writeFileSync(path.join(this.data(name), 'uplink.json'), JSON.stringify({ ip: '192.0.2.7', dns: ['192.0.2.1'] })); }
    freeze(name, on) { this.fz[name] = on; }
    sleep(ms) { this.slept += ms; }
    async reboot() { await this.kill('cc'); await this.kill('link'); rm(this.shm); mk(this.shm); this.t += 30000; this._boot(); }
    /** The names of what waits: the queue's pieces and the refused ones. */
    files(name) { return [].concat(...['q', 'bad'].map((d) => { try { return fs.readdirSync(path.join(this.data(name), 'rec', d)).filter((f) => /\.gz$/.test(f)); } catch (e) { return []; } })); }
    /** The segments that an app's flash holds: { trip, seq, meta, rows: [{col: cell}] }, the queue's and the refused ones'. */
    segs(name) {
        const zlib = require('zlib'), out = [];
        ['q', 'bad'].forEach((d) => { const p = path.join(this.data(name), 'rec', d); (fs.existsSync(p) ? fs.readdirSync(p) : []).filter((f) => /\.gz$/.test(f)).sort().forEach((f) => {
            const l = zlib.gunzipSync(fs.readFileSync(path.join(p, f))).toString().split('\n').filter((x) => x), i = l.findIndex((x) => x[0] !== '#'), cols = l[i].split(',');
            const meta = JSON.parse(l[0].slice(l[0].indexOf('{')));
            out.push({ file: f, trip: meta.trip, seq: meta.seq, meta, cols, rows: l.slice(i + 1).map((x) => x.split(',')) });
        }); });
        return out.sort((a, b) => (a.trip < b.trip ? -1 : a.trip > b.trip ? 1 : a.seq - b.seq));
    }
    end() { Object.keys(this.p).forEach((n) => { try { this.p[n].c.kill('SIGKILL'); } catch (e) { /* gone */ } }); this.p = {}; all.delete(this); try { rm(this.dir); } catch (e) { /* best effort */ } }
}

if (process.env.BENCH) child(); else module.exports = Bench;
Bench.STEP = STEP;
