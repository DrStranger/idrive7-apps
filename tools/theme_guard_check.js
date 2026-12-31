'use strict';
/**
 * theme_guard_check.js - shared/theme_guard.js under the real engines of the cluster and the HUD (shared/hud.js), with a cluster that restarts.
 *
 *   node tools/theme_guard_check.js [--verbose]
 *
 * The stand-in cluster-render of tools/dash_engine.js gets a display here (Display below): it takes what is sent, says 'acquiring' and 'shown',
 * and when a theme named heavy has been up for so long, the cluster restarts: 'unavailable' on every connection, 8 s dark, back. It counts its
 * restarts, and that count is the measure: a theme of ours may cost the driver one. Virtual clock; a real folder on the disk.
 * One line a check ("ok", "FAIL"), exit 1 on any failure. The rows:
 *
 *   1  a good theme sees nothing of it: first start, on the road, another day, every theme of the table
 *   2  a restart at 1, 3, 9, 30 s and 5 min after the theme went up, parked and on the road, on the cluster, on the HUD, on both
 *   3  the way back: only a press in P; another theme; the same one on trial
 *   4  not proved on this car: the trial and all its ends; picked on the road, brought by a drive mode, a file of the data folder
 *   5  the car: ignition off and on, before and after the display goes; a car that says nothing
 *   6  whose fault: a mode's colours, the map, one engine or both, the theme before
 *   7  the renderer: gone alone, an update, the HUD's other size, shut out
 *   8  the app dies: at each moment, twice, in a trial; the power cut at every write
 *   9  the card: torn, garbage, no room, 400 random files
 *  10  the owner's own dashboards
 *  11  the table is the tree's (tools/theme_load.js --check)
 *  13  what joins a theme that was tried without it: the phone's map, the art of a holiday
 *  14  one trial at a time: both displays, an own dashboard and a built-in theme, a full card
 *  15  a trial's demo drive (0.45.2): a BMW message in it and at the pick, the map that joins late, a short lock of the HUD's slot, Stop, its last
 *      speed, the settings key of the car's own drive mode; a slot behind other content, a message that stays listed, a theme that fails as the drive begins
 *  12  two kinds of loss: a theme just put up on the road, the renderer gone seconds later and back after a while; one that was up for minutes as
 *      the head unit took everything down, the app too
 *  16  no false verdict (0.45.3), and beside each case the crash most like it, which still is one: a switch-on with the display service late
 *  17  the same: cluster-render lets the apps back one at a time after a loss that was excused; the display goes while
 *      one engine waits for the renderer
 *  18  the same: a night between two ends of the renderer
 *  19  a card that has room again: nothing is drawn anew that is up already
 *  20  a layer that cluster-render refuses ends a trial
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const realTimers = { now: Date.now };
const DE = require('./dash_engine')();
const { clock, engine, SHARED, APP } = DE;
const ThemeGuard = require(path.join(SHARED, 'theme_guard.js'));
const UserDash = require(path.join(SHARED, 'user_dash.js'));
const REAL = require(path.join(SHARED, 'theme_load.js'));
// the rows below need themes that are proved and some that are not, whatever ran on a car by now: the fingerprints are the tree's
const NEW = ['bigmap', 'm', 'mview', 'sport', 'vector'], TABLE = { panel: {}, hud: {} };
Object.keys(REAL.panel).forEach((n) => { TABLE.panel[n] = [REAL.panel[n][0], NEW.indexOf(n) < 0 ? 1 : 0]; });
Object.keys(REAL.hud).forEach((n) => { TABLE.hud[n] = [REAL.hud[n][0], 1]; });
const D = require(path.join(SHARED, 'dash'));

const VERBOSE = process.argv.indexOf('--verbose') >= 0, ONLY = (process.argv.find((a) => /^--only=/.test(a)) || '').slice(7), J = JSON.stringify;
let failed = 0, passed = 0;
function ok(cond, what, why) {
    if (cond) { passed++; console.log('ok   ' + what + (VERBOSE && why ? ': ' + why : '')); } else { failed++; console.log('FAIL ' + what + (why ? ': ' + String(why).slice(0, 900) : '')); }
    return !!cond;
}
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'theme_guard_check-'));
const rmTree = (p) => { let st; try { st = fs.lstatSync(p); } catch (e) { return; } if (st.isDirectory()) { fs.readdirSync(p).forEach((f) => rmTree(path.join(p, f))); fs.rmdirSync(p); } else fs.unlinkSync(p); };
process.on('exit', () => { try { rmTree(TMP); } catch (e) { /* gone */ } });
let folders = 0;
const folder = () => { const d = path.join(TMP, 'd' + (++folders)); fs.mkdirSync(d); return d; };
const VC = 'de.bmw.infrastructure.VehicleCondition', V2 = 'de.bmw.infotainment.vehicle.Vehicle2', CDS = 'de.bmw.infotainment.vehicle.CDS';

/* ---------------- a cluster that restarts ---------------- */
/** heavy: { name: ms on the glass until it restarts }. It outlives the app: the same one for every run of it. */
class Display {
    constructor(heavy) { this.heavy = heavy || {}; this.up = true; this.restarts = 0; this.fell = []; this.engines = {}; this.st = { panel: 'idle', hud: 'idle' }; this.t = { panel: null, hud: null }; this.backAt = 0; this.dark = 8000; this.strikes = []; this.status = ''; this.guarded = false; }
    tell(target, state, reason) { Object.keys(this.engines).forEach((k) => this.engines[k].clients.forEach((c) => { if (c.ready) c._event({ ev: 'target', target, state, reason }); })); }
    set(target, state, reason) { if (this.st[target] === state) return; this.st[target] = state; this.tell(target, state, reason); }
    fall(why) { this.up = false; this.restarts++; this.fell.push(why); this.backAt = Date.now() + this.dark; ['panel', 'hud'].forEach((t) => { this.t[t] = null; this.set(t, 'unavailable', 'display service not available'); }); }
    step() {
        const now = Date.now();
        if (!this.up) { if (now < this.backAt) return; this.up = true; }
        for (const t of ['panel', 'hud']) {
            const h = this.engines[t], on = !!h && h.client.ready && !h.client.quarantined && h._layerRefs().some((r) => r.c.ready);
            if (!on) { this.t[t] = null; this.set(t, 'idle'); continue; }
            const x = this.t[t];
            if (!x || x.name !== h.activeName) { this.t[t] = { name: h.activeName, at: now }; if (!x) this.set(t, 'acquiring'); continue; }
            this.set(t, 'shown');
            const v = this.heavy[x.name], ms = typeof v === 'function' ? v(h) : v;          // a function: heavy with the map in, say
            if (ms !== undefined && now - x.at >= ms) { this.fall(t + ' ' + x.name); return; }
        }
    }
}

/** The same, but it names a target as cluster-render does: one that nobody has content for is 'lingering' for 3 s and then 'idle', also while the
 *  display service is away; one that somebody has content for is 'unavailable' then, also when it is asked for only now. */
class Named extends Display {
    constructor(heavy) { super(heavy); this.since = { panel: 0, hud: 0 }; }
    wants(t) { const h = this.engines[t]; return !!h && h.client.ready && !h.client.quarantined && h._layerRefs().some((r) => r.c.ready); }
    dark1() { ['panel', 'hud'].map((t) => [t, this.wants(t)]).forEach((x) => { this.t[x[0]] = null; this.set(x[0], x[1] ? 'unavailable' : 'idle', x[1] ? 'display service not available' : ''); }); }
    fall(why) { this.up = false; this.restarts++; this.fell.push(why); this.backAt = Date.now() + this.dark; this.dark1(); }
    step() {
        const now = Date.now();
        if (!this.up && now >= this.backAt) this.up = true;
        if (!this.up) { this.dark1(); return; }
        for (const t of ['panel', 'hud']) {
            const h = this.engines[t], x = this.t[t];
            if (!this.wants(t)) {
                this.t[t] = null;
                if (this.st[t] === 'shown') { this.since[t] = now; this.set(t, 'lingering'); } else if (this.st[t] !== 'lingering' || now - this.since[t] >= 3000) this.set(t, 'idle');
                continue;
            }
            if (!x || x.name !== h.activeName) { this.t[t] = { name: h.activeName, at: now }; if (this.st[t] !== 'shown' && this.st[t] !== 'lingering') this.set(t, 'acquiring'); continue; }
            this.set(t, 'shown');
            if (this.heavy[x.name] !== undefined && now - x.at >= this.heavy[x.name]) { this.fall(t + ' ' + x.name); return; }
        }
    }
}

/* ---------------- a car ---------------- */
let cur = null;
const crc = require(path.join(SHARED, 'cluster_render_client.js'));
(crc.ClusterRender || crc).prototype.status = function () { setImmediate(() => { if (this.ready && !cur.mute) this._event({ ev: 'status', text: cur.status }); }); };
/** A run of the app: both engines over one guard. o: { dir, values, display, heavy, hud (false: no HUD's engine), version, fs, sig, own, lever, state, speed } */
async function car(o) {
    o = o || {};
    const dir = o.dir || folder(), logs = [], log = {};
    ['info', 'warn', 'error', 'debug'].forEach((l) => { log[l] = (t) => logs.push(l + ' ' + t); });
    const S = cur = o.display || new Display(o.heavy), sig = { v: o.sig || 'r1' };
    const g = new ThemeGuard({ dataDir: dir, version: o.version || '0.45.1', log, fs: o.fs, table: o.table || TABLE, sig: () => sig.v });
    g.open();
    let ud = null;
    if (o.own) { ud = new UserDash({ dataDir: dir, version: o.version || '0.45.1', log, fs: o.fs }); ud.open(); }
    const values = Object.assign({ c_hudLayout: 'track', h_hudLayout: 'sport', h_on: true, c_byMode: false, h_byMode: false }, o.values);
    const A = await engine({ values, guard: g, dash: ud }), B = o.hud === false ? null : await engine({ hud: true, store: A.store, guard: g });
    if (ud) ud.attach(A.h);
    S.engines = B ? { panel: A.h, hud: B.h } : { panel: A.h };
    S.st = { panel: 'idle', hud: 'idle' };
    const E = B ? [A, B] : [A], C = { dir, g, ud, S, A, B, sig, logs, store: A.store, h: A.h, hud: B && B.h, seen: [] };
    C.lever = (v) => E.forEach((e) => { e.h.demo.real.live.stage = v; });
    C.speed = (kmh) => E.forEach((e) => e.signals.feed(V2, 'statusCarSpeed2', { speedVehicleCentreOfGravity: Math.round(kmh / 0.015625) }));
    C.rpm = (n) => E.forEach((e) => e.signals.feed(CDS, 'statusEngineSpeed2', { actualValueRPMEngineCrankshaft: n }));
    C.state = (n) => E.forEach((e) => e.signals.feed(VC, 'VehicleCondition', { statusConditionVehicle: n }));
    C.kmh = 0; C.eng = o.rpm === undefined ? 800 : o.rpm;
    C.wait = async (ms) => {
        const end = Date.now() + ms;
        while (Date.now() < end) {
            if (C.g.fs.st && C.g.fs.st.dead) return;                 // the power is gone: this run is over
            if (C.kmh !== null && Date.now() % 500 < 250) C.speed(C.kmh);
            if (C.eng) C.rpm(C.eng);
            S.step();
            await clock.tick(Math.min(250, end - Date.now()));
            const v = [A.h.activeName, B ? B.h.activeName : 'off', C.kmh > 0];
            if (!C.seen.length || J(C.seen[C.seen.length - 1]) !== J(v)) C.seen.push(v);
        }
        if (ud) await ud.io;
    };
    C.drive = async (ms) => { C.lever('D'); C.kmh = 60; await C.wait(ms || 1000); };
    C.park = async (ms) => { C.kmh = 0; C.lever('P'); await C.wait(ms || 1000); };
    /** The phone sends its map, or not: Maps on cluster's word, and cluster-render hosts it for whoever wants it. */
    C.phone = async (on, ms) => { const w = A.h.waze; w._poll = () => {}; w.hostState = () => {}; w.hostMode = true; w.host = { state: 'live', reason: '' }; w.lineAt = Date.now() + 1e9; w._update(on ? { state: 'showing', target: 'panel', hosted: true, reason: '', hud: null, map: null } : null); await C.wait(ms || 500); };
    C.up = () => A.h.activeName; C.hup = () => (B ? B.h.activeName : 'off');
    C.set = async (k, v, ms) => { A.store.set(k, v); await C.wait(ms === undefined ? 500 : ms); };
    C.choose = async (t, name, ms) => { const r = g.choose(t, 'hudLayout', name); await C.wait(ms === undefined ? 500 : ms); return r; };
    C.mode = async (m, ms) => { E.forEach((e) => { e.h.driveMode = m; if (e.h._layoutName() !== e.h.activeName) e.h._rebuild(); else { e.h.modeLook = { of: m }; } }); await C.wait(ms || 500); };
    /** The renderer's process goes and comes: every connection closes. which: the engines (both by default) */
    C.render = async (ms, which, hello) => {
        const hs = which || E.map((e) => e.h), cs = [].concat.apply([], hs.map((h) => h.clients));
        cs.forEach((c) => { c.sock = null; c.ready = false; c.quarantined = false; c.connected = false; c.emit('disconnected'); });
        C.kept = A.h.widgets.size;
        S.t = { panel: null, hud: null }; S.st = { panel: 'idle', hud: 'idle' };
        await C.wait(ms);
        cs.forEach((c) => { c._open(); if (hello) { c.sock = { write: () => true, destroy() {}, end() {}, on() {}, once() {}, removeAllListeners() {}, setNoDelay() {} }; } });
        await C.wait(500);
    };
    /** The app is gone. code: 0 a clean end, undefined: killed. */
    C.stop = (code) => { C.dead = true; if (code !== undefined) { g.stop(code); if (ud) ud.stop(code); } else { clearInterval(g.timer); if (ud) { clearInterval(ud.timer); clearTimeout(ud.markT); } } E.forEach((e) => e.stop()); S.engines = {}; };
    C.errors = () => logs.filter((l) => /^error/.test(l)).concat(A.errors(), B ? B.errors() : []);
    C.state0 = () => { try { return JSON.parse(fs.readFileSync(path.join(dir, 'guard', 'state.json'), 'utf8')); } catch (e) { return null; } };
    C.files = () => { try { return fs.readdirSync(path.join(dir, 'guard')).filter((f) => f !== 'calm').sort(); } catch (e) { return []; } };
    C.lever(o.lever || 'P');
    if (o.kmh) { C.kmh = o.kmh; C.speed(o.kmh); }
    if (o.state !== null) { C.state(o.state || 7); E.forEach((e) => { e.h.ownHoldAt = -Infinity; }); }
    await C.wait(o.first === undefined ? 500 : o.first);
    return C;
}
/** The same card, settings and cluster, another run of the app. */
const again = (C, code, o) => { C.stop(code); return car(Object.assign({ dir: C.dir, values: Object.assign({}, C.store.values), display: C.S, hud: C.B ? undefined : false, own: !!C.ud, sig: C.sig.v }, o)); };
/** Never up on the road, but these. */
const road = (C, names) => C.seen.filter((x) => x[2] && x[0] !== 'off' && names.indexOf(x[0]) < 0);

/** An fs whose power goes at the n-th change of the disk (0: never); a write under way leaves half of it. */
function cutFs(n) {
    const f = Object.create(fs), st = { calls: 0, dead: false };
    ['mkdir', 'open', 'write', 'fsync', 'rename', 'unlink', 'close'].forEach((k) => {
        const sync = fs[k + 'Sync'];
        f[k + 'Sync'] = (...a) => {
            const reads = k === 'open' && /^r$|^undefined$/.test(String(a[1])), was = st.dead;
            if (!reads && !st.dead && ++st.calls === n) st.dead = true;
            if (!st.dead) return sync.apply(fs, a);
            if (k === 'close') { try { sync(a[0]); } catch (e) { /* gone */ } }
            if (k === 'write' && !was) { try { fs.writeSync(a[0], a[1], a[2] || 0, Math.floor((a[3] || a[1].length) / 2)); } catch (e) { /* gone */ } }
            throw Object.assign(new Error('the power is gone'), { code: 'EIO' });
        };
    });
    f.st = st;
    return f;
}

const T = {};

T[1] = async () => {
    let C = await car({ lever: 'D', kmh: 60 });
    ok(C.up() === 'track' && C.hup() === 'sport', '1 the first start, on the road: both themes at once', C.up() + ' ' + C.hup());
    ok(J(C.files()) === J(['state.json', 'up.json']), '1 what was just put up is on the card', J(C.files()));
    await C.wait(62000);
    ok(J(C.files()) === J(['state.json']) && C.g.need('panel', 'track') === null, '1 a minute later the mark is gone', J(C.files()));
    await C.set('c_hudLayout', 'gt3'); ok(C.up() === 'gt3', '1 another theme inside the figures, picked on the road: at once', C.up());
    await C.wait(62000);
    C = await again(C, 0, { lever: 'D', kmh: 60 });
    ok(C.up() === 'gt3' && C.hup() === 'sport' && !C.g.held('panel'), '1 the app started again on the road: the theme at once');
    const t0 = fs.statSync(path.join(C.dir, 'guard', 'state.json')).mtimeMs; await C.wait(70000);
    ok(fs.statSync(path.join(C.dir, 'guard', 'state.json')).mtimeMs === t0 && J(C.files()) === J(['state.json']), '1 one that lives here writes no state again');
    C = await again(C, undefined, { lever: 'D', kmh: 60 });
    ok(C.up() === 'gt3', '1 the app killed after a minute of it: the theme at once', C.up());
    const st = C.state0();
    ok(st && Object.keys(st.no).length === 0 && !C.errors().length, '1 nothing refused, no error in the log', J([st, C.errors()]));
    C.stop(0);
    // every theme of the settings is known to the table, and one inside the figures is drawn when picked on the road
    const items = DE.APP_JSON.settings, opts = (k) => (items.find((x) => x.key === k).options || []).map((x) => x[0]).filter((x) => x !== 'off' && x !== 'same');
    const lost = opts('c_hudLayout').filter((n) => !TABLE.panel[n]).concat(opts('h_hudLayout').filter((n) => !TABLE.hud[n]));
    ok(opts('c_hudLayout').length > 10 && !lost.length, '1 the table has every theme of the settings', J(lost));
    C = await car({ lever: 'D', kmh: 60 });
    const bad = [];
    for (const n of opts('c_hudLayout').filter((x) => x !== 'stockmap')) { await C.set('c_hudLayout', n); if ((C.up() === n) !== (TABLE.panel[n][1] === 1)) bad.push(n + ' ' + C.up()); }
    ok(REAL.panel.track[1] === 1, '1 the default theme of the cluster needs no trial: it ran on a car as it is', J(REAL.panel.track));
    for (const n of opts('h_hudLayout')) { await C.set('h_hudLayout', n); if ((C.hup() === n) !== (TABLE.hud[n][1] === 1)) bad.push('hud ' + n + ' ' + C.hup()); }
    ok(!bad.length && !C.errors().length, '1 every theme picked on the road: drawn when inside the figures, else not', J(bad) + C.errors()[0]);
    C.stop(0);
};

T[2] = async () => {
    for (const where of ['panel', 'hud']) for (const move of [false, true]) for (const ms of [1000, 3000, 9000, 30000, 300000]) {
        const name = where === 'panel' ? 'gt3' : 'track', key = where === 'panel' ? 'c_hudLayout' : 'h_hudLayout', heavy = {}; heavy[name] = ms;
        let C = await car({ heavy, values: where === 'hud' ? { c_hudLayout: 'minimal' } : {}, lever: move ? 'D' : 'P', kmh: move ? 60 : 0, first: 15000 });
        await C.set(key, name, ms + 15000);
        const what = '2 ' + where + ', ' + (move ? 'on the road' : 'parked') + ', ' + ms / 1000 + ' s: ', one = () => C.S.restarts === 1 && C.up() === 'off' && C.hup() === 'off';
        const line = C.logs.filter((l) => /went away/.test(l));
        const a = one(), st = C.state0(), refused = st && st.no[where + ':' + name] && st.hold.panel && st.hold.hud;
        const l1 = line.length === 1 && line[0].indexOf(name + ' (' + TABLE[where][name][0] + ')') > 0 && !/km|60 k|kmh/.test(line[0]) && (move ? /; moving,/ : /; parked,/).test(line[0]);
        C = await again(C, 0); await C.wait(11000); const b = one();
        C = await again(C, undefined, { version: '0.46.0', lever: 'D', kmh: 80 }); await C.wait(11000); const c = one();
        await C.set(key, name); await C.wait(2000); const d = one();                                  // the same pick on the road
        ok(a && refused && l1 && b && c && d && !C.errors().length, what + 'one restart, both displays BMW\'s own, refused on the card, one line; so after a restart of the app, an update, on the road', J([a, !!refused, l1, b, c, d, C.S.fell, C.up(), C.hup(), line, C.errors()[0]]));
        C.stop(0);
    }
    { // twice: every theme of ours is too heavy that day
        const heavy = {}; Object.keys(TABLE.panel).concat(Object.keys(TABLE.hud)).forEach((n) => { heavy[n] = 2000; });
        let C = await car({ heavy, lever: 'D', kmh: 50 }); await C.wait(120000);
        ok(C.S.restarts === 1 && C.up() === 'off', '2 everything too heavy, on the road: one restart', J(C.S.fell));
        for (let i = 0; i < 5; i++) { C = await again(C, i % 2 ? 0 : undefined, { lever: 'D', kmh: 50 }); await C.wait(30000); }
        ok(C.S.restarts === 1, '2 ... and none by itself over five more starts', J(C.S.fell));
        C.stop(0);
    }
};

T[3] = async () => {
    let C = await car({ heavy: { gt3: 2000 }, lever: 'D', kmh: 60, first: 15000 });
    await C.set('c_hudLayout', 'gt3', 30000);
    let r = await C.choose('panel', 'minimal');
    ok(r.why === 'moving' && C.up() === 'off', '3 another theme on the road: not now, and why', J(r));
    C.kmh = 0; await C.wait(4000); r = await C.choose('panel', 'minimal');
    ok(r.why === 'notP' && C.up() === 'off', '3 standing in D: only in P', J(r));
    await C.park(3000);
    ok(C.up() === 'off' && C.hup() === 'off', '3 parked, no press: BMW\'s own still');
    r = await C.choose('panel', 'minimal');
    ok(r.ok && !r.trial && C.up() === 'minimal' && C.store.get('c_hudLayout') === 'minimal' && C.hup() === 'off', '3 another theme in P: at once; the HUD waits for its own press', J([r, C.up(), C.hup()]));
    r = await C.choose('hud', 'sport'); ok(r.ok && !r.trial && C.hup() === 'sport', '3 the HUD\'s own press: at once, though it is the choice already', J([r, C.hup(), C.state0()]));
    await C.drive(20000); ok(C.up() === 'minimal' && C.hup() === 'sport', '3 and they stay on the road');
    C = await again(C, 0, { lever: 'D', kmh: 60 }); ok(C.up() === 'minimal' && C.hup() === 'sport', '3 and after a restart of the app');
    ok(C.g.need('panel', 'gt3') === 'refused' && C.g.need('hud', 'sport') === null, '3 what went down is refused still, the HUD\'s theme was not', J(C.state0()));
    await C.set('c_hudLayout', 'gt3'); ok(C.up() === 'minimal' && C.S.restarts === 1, '3 the refused one picked on the road: the theme that is up stays', C.up());
    await C.park(3000); C.S.heavy = {}; r = await C.choose('panel', 'gt3', 2000);
    ok(r.ok && r.trial && C.up() === 'gt3', '3 the refused one in P: on trial', J(r));
    await C.wait(62000); ok(C.g.need('panel', 'gt3') === null && C.up() === 'gt3' && C.store.get('c_hudLayout') === 'gt3' && C.g.view().last.code === null, '3 60 s on the glass: it is a theme like others again', J(C.g.view()));
    C.S.heavy = { gt3: 200000 }; await C.drive(300000);
    ok(C.S.restarts === 2 && C.up() === 'off' && C.g.need('panel', 'gt3') === 'refused', '3 ... until it goes down once more');
    ok(!C.errors().length, '3 no error in the log', C.errors()[0]);
    C.stop(0);
    // the switch «Включена» and "off" are no press for a theme
    C = await car({ heavy: { gt3: 2000 } }); await C.set('c_hudLayout', 'gt3', 30000); await C.set('c_on', false); await C.set('c_hudLayout', 'off');
    ok(C.g.held('panel') && C.up() === 'off', '3 switched off in P: nothing is let up by that'); C.stop(0);
};

T[4] = async () => {
    const heavyOnes = ['m', 'sport', 'mview', 'vector', 'bigmap'].filter((n) => TABLE.panel[n][1] === 0), one = heavyOnes[0] || 'gt3', two = heavyOnes[1] || 'cruise';
    const table = heavyOnes.length > 1 ? undefined : { panel: Object.assign({}, TABLE.panel, { gt3: [TABLE.panel.gt3[0], 0], cruise: [TABLE.panel.cruise[0], 0] }), hud: TABLE.hud };
    const mk = (o) => car(Object.assign({ table }, o));
    let C = await mk({ first: 3000 });
    let r = await C.choose('panel', one, 5000);
    ok(r.ok && r.trial && C.up() === one && C.store.get('c_hudLayout') === 'track' && C.g.view().trial.name === one && C.h.demoPlaying(), '4 in P a theme not proved here is on trial, with the demo drive; the choice is not written yet', J([r, C.up(), C.g.view()]));
    await C.wait(20000); const left = C.g.view().trial.left; ok(left > 30000 && left < 40000, '4 its seconds count', left);
    await C.wait(40000);
    ok(!C.g.view().trial && C.store.get('c_hudLayout') === one && C.up() === one && C.state0().ok['panel:' + one] && !C.h.demoPlaying(), '4 passed: chosen, the demo is over, the pass is on the card', J([C.g.view(), C.state0()]));
    C = await again(C, 0, { table, lever: 'D', kmh: 60 }); ok(C.up() === one, '4 on the road after a restart: drawn, it is proved here');
    C.stop(0);
    // the same name, another content (an update of the app)
    { const t2 = { panel: Object.assign({}, (table || TABLE).panel), hud: TABLE.hud }; t2.panel[one] = ['0123456789abcdef', 0]; const N = await car({ dir: C.dir, values: C.store.values, table: t2, lever: 'D', kmh: 60 });
        ok(N.up() === 'off' && N.g.need('panel', one) === 'new', '4 an update that changed it: not proved again, BMW\'s own on the road', N.up()); await N.park(5000); ok(N.up() === 'off' && N.g.view().panel.theme === one && N.g.view().panel.need === 'new', '4 ... and parked it waits for the press', J(N.g.view())); N.stop(0); }
    // the ends of a trial
    const ends = [
        ['«Вернуть»', async (X) => { X.g.putBack(); }], ['the lever leaves P', async (X) => { X.lever('D'); }], ['it drives off', async (X) => { X.lever('D'); X.kmh = 20; }],
        ['another theme is picked', async (X) => { await X.set('c_hudLayout', 'minimal'); }, 'minimal'], ['the theme from before is picked', async (X) => { await X.choose('panel', 'track'); }],
        ['the car switches off', async (X) => { X.state(3); }, 'off'],
    ];
    for (const [what, fn, then] of ends) {
        C = await mk({ first: 3000 }); await C.choose('panel', two, 20000); const was = C.up(); await fn(C); await C.wait(2500);
        const v = C.g.view();
        ok(was === two && !v.trial && C.up() === (then || 'track') && C.g.need('panel', two) === 'new' && !C.h.demoPlaying() && !C.g.held('panel') && C.files().indexOf('up.json') < 0 | 1, '4 a trial ends when ' + what + ': no verdict, ' + (then || 'the theme from before'), J([was, v, C.up(), C.g.need('panel', two), C.files()]));
        C.stop(0);
    }
    C = await mk({ heavy: { [two]: 40000 }, first: 3000 }); await C.choose('panel', two, 90000);
    ok(C.S.restarts === 1 && C.up() === 'off' && C.hup() === 'off' && C.g.need('panel', two) === 'refused' && C.g.need('hud', 'sport') === null && C.store.get('c_hudLayout') === 'track', '4 the cluster restarts in it: refused, both displays BMW\'s own, the HUD\'s theme is not to blame', J([C.S.fell, C.g.view(), C.state0()]));
    C = await again(C, 0, { table, lever: 'D', kmh: 60 }); await C.wait(5000); ok(C.up() === 'off' && C.hup() === 'off', '4 ... and so on the road after a restart of the app');
    C.stop(0);
    // a layer that can't be drawn
    C = await mk({ first: 3000 }); await C.choose('panel', two, 3000); { const ref = C.h._layerRefs()[0]; ref.c._event({ ev: 'layer', ref: ref.ref, state: 'error', reason: 'compile' }); } await C.wait(1000);
    ok(C.g.need('panel', two) === 'refused' && C.up() === 'track' && !C.g.held('panel') && C.g.view().last.code === 'draw', '4 a layer of it that can\'t be drawn: refused, the theme from before', J([C.g.view(), C.up()])); C.stop(0);
    // on the road
    C = await mk({ lever: 'D', kmh: 60, first: 3000 }); await C.set('c_hudLayout', one, 3000);
    ok(C.up() === 'track' && C.g.view().panel.need === 'new' && !C.g.view().trial, '4 picked on the road: the proved theme that is up stays, the page knows why', J([C.up(), C.g.view()]));
    await C.wait(180000); ok(C.up() === 'track', '4 ... for as long as it takes, the minute timer included'); await C.park(5000); ok(C.up() === 'track' && !C.g.view().trial, '4 parked: it does not begin by itself');
    C = await again(C, 0, { table, lever: 'D', kmh: 60 }); ok(C.up() === 'off', '4 ... and after a restart there is no proved one up: BMW\'s own', C.up());
    ok(!road(C, ['track']).length, '4 it was never up on the road', J(road(C, ['track'])));
    C.stop(0);
    C = await mk({ first: 3000 }); await C.set('c_hudLayout', one, 3000); ok(C.g.view().trial && C.g.view().trial.name === one && C.up() === one, '4 picked in P in the kit\'s own list: on trial too', J(C.g.view())); await C.drive(3000); ok(C.up() === 'off' && !road(C, ['track']).length, '4 ... and when it drives off, BMW\'s own: that choice is written already', C.up()); C.stop(0);
    // by drive mode
    C = await mk({ values: { c_byMode: true, c_hudLayout: 'track', c_inSport: one, c_inComfort: 'minimal' }, lever: 'D', kmh: 60, first: 2000 });
    await C.mode('comfort', 2000); const a = C.up(); await C.mode('sport', 5000); const b = C.up(); await C.mode('comfort', 2000); const c = C.up();
    ok(a === 'minimal' && b === 'minimal' && c === 'minimal' && !road(C, ['track', 'minimal']).length && !C.errors().length, '4 a drive mode\'s theme that is not proved: the proved one stays', J([a, b, c, C.seen, C.errors()[0]]));
    C.stop(0);
    // a theme that breaks, and the stand-ins need a trial themselves
    C = await car({ table: { panel: Object.assign({}, TABLE.panel, { track: [TABLE.panel.track[0], 0] }), hud: TABLE.hud }, values: { c_hudLayout: 'minimal' }, first: 3000 }); const mini = C.up(); C.h._layoutBroke('minimal', new Error('asked for')); C.h._rebuild(); await C.wait(1000);
    ok(mini === 'minimal' && C.up() !== 'track' && !C.h.widgets.size, '4 a theme that breaks: none stands in for it that needs a trial', J([mini, C.up()])); C.stop(0);
    // the data folder
    C = await mk({ first: 2000 }); fs.copyFileSync(path.join(APP, 'panel', 'layouts', 'minimal.json'), path.join(C.A.dir, 'layouts', 'minimal.json')); await C.wait(6000);
    await C.drive(1000); await C.set('c_hudLayout', 'minimal', 6000); ok(C.g.need('panel', 'minimal') === 'new' && C.up() === 'track', '4 a layout from the data folder is nobody\'s proved theme', J([C.g.need('panel', 'minimal'), C.up()])); C.stop(0);
    // no room for the mark: no trial
    { const full = Object.create(fs); let on = false; full.openSync = (...x) => { if (on && !/^r/.test(String(x[1]))) throw Object.assign(new Error('no space'), { code: 'ENOSPC' }); return fs.openSync(...x); };
        C = await mk({ fs: full, first: 65000 }); on = true; r = await C.choose('panel', one); ok(r.why === 'full' && C.up() === 'track', '4 no room on the card: no trial', J(r)); C.stop(0); }
};

/** One trial at a time, on whichever display. */
T[14] = async () => {
    const K = { minimal: 'panel', boost: 'hud' }, tab = { panel: Object.assign({}, TABLE.panel, { minimal: [TABLE.panel.minimal[0], 0] }), hud: Object.assign({}, TABLE.hud, { boost: [TABLE.hud.boost[0], 0] }) };
    for (const [a, b] of [['minimal', 'boost'], ['boost', 'minimal']]) {
        const C = await car({ table: tab, first: 65000 }), r1 = await C.choose(K[a], a, 5000), r2 = await C.choose(K[b], b, 5000), now = [C.up(), C.hup()], tr = C.g.view().trial; await C.drive(90000);
        ok(r1.trial && r2.trial && tr && tr.name === b && now.indexOf(a) < 0 && now.indexOf(b) >= 0 && C.up() === 'track' && C.hup() === 'sport' && C.g.need(K[a], a) === 'new' && C.g.need(K[b], b) === 'new' && !road(C, ['track']).length, '14 ' + a + ' on trial, then ' + b + ' on the other display: the first one leaves; neither goes on the road, neither is proved by driving', J([r1, r2, now, tr, C.up(), C.hup(), C.g.need(K[a], a)])); ok(!C.errors().length, '14 ... no error in the log', C.errors()[0]); C.stop(0);
    }
    // an own dashboard's trial and a built-in one's
    const crypto = require('crypto'), take = async (C, id, rev) => { const d = D.blank(id); d.rev = rev || 1; d.name = 'Проба'; const b = Buffer.from(J(d)); await C.ud.take({ id, rev: d.rev, sha: crypto.createHash('sha256').update(b).digest('hex'), bytes: b.length, name: d.name, need: [] }, b); await C.ud.io; };
    for (const [first, t, name] of [['own', 'hud', 'boost'], ['own', 'panel', 'minimal'], ['guard', 'hud', 'boost'], ['guard', 'panel', 'minimal']]) {
        const C = await car({ own: true, table: tab, first: 65000 }); await take(C, 'u_aaaaaa'); let r;
        if (first === 'own') { C.ud.choose('hudLayout', 'u_aaaaaa'); await C.wait(5000); r = await C.choose(t, name, 3000); } else { r = await C.choose(t, name, 5000); C.ud.choose('hudLayout', 'u_aaaaaa'); await C.wait(3000); }
        const on = [C.ud.trialId(), C.g.view().trial && C.g.view().trial.name], up = [C.up(), C.hup()], good = first === 'own' ? on[0] === null && on[1] === name && up[t === 'hud' ? 1 : 0] === name && up[0] !== 'u_aaaaaa' : on[0] === 'u_aaaaaa' && on[1] === null && J(up) === J(['u_aaaaaa', 'sport']); await C.drive(5000);
        ok(r.ok && r.trial && good && C.up() === 'track' && C.hup() === 'sport', '14 ' + (first === 'own' ? 'an own dashboard on trial, then ' + name : name + ' on trial, then an own dashboard') + ' (' + t + '): the second alone is on trial, and on the road neither', J([r, on, up, C.up(), C.hup()])); ok(!C.errors().length, '14 ... no error in the log', C.errors()[0]); C.stop(0);
    }
    // a newer version of the own dashboard he has waits: it does not take a trial he began away
    { const C = await car({ own: true, table: tab, first: 3000 }); await take(C, 'u_aaaaaa'); C.ud.choose('hudLayout', 'u_aaaaaa'); await C.wait(63000); await C.drive(2000); await take(C, 'u_aaaaaa', 2); await C.park(200); const r = await C.choose('panel', 'minimal', 30000); ok(r.trial && C.up() === 'minimal' && C.g.view().trial && !C.ud.trialId(), '14 a newer version of his own dashboard waits its turn while he tries a theme', J([r, C.up(), C.g.view().trial, C.ud.trialId()])); C.stop(0); }
    // the card is full at the second press on the same display: the first one is not left up without a trial
    { const full = Object.create(fs); let on = false; full.openSync = (...x) => { if (on && !/^r/.test(String(x[1]))) throw Object.assign(new Error('no space'), { code: 'ENOSPC' }); return fs.openSync(...x); };
        const C = await car({ table: Object.assign({}, tab, { panel: Object.assign({}, tab.panel, { drag: [tab.panel.drag[0], 0] }) }), fs: full, first: 65000 }); await C.choose('panel', 'minimal', 5000); on = true; const r = await C.choose('panel', 'drag', 3000); ok(r.why === 'full' && C.up() === 'track' && !C.g.view().trial, '14 no room on the card for the second one\'s mark: neither is up', J([r, C.up(), C.g.view()])); C.stop(0); }
    // the same, the second press on an own dashboard: this one's mark does not get onto the card, and the first one leaves all the same
    { const full = Object.create(fs); let on = false; full.openSync = (...x) => { if (on && !/^r/.test(String(x[1]))) throw Object.assign(new Error('no space'), { code: 'ENOSPC' }); return fs.openSync(...x); };
        const C = await car({ own: true, table: tab, fs: full, first: 65000 }); await take(C, 'u_aaaaaa'); await C.choose('panel', 'minimal', 5000); on = true; const r = C.ud.choose('hudLayout', 'u_aaaaaa'); await C.wait(3000); const p = [C.up(), C.g.view().trial, C.ud.trialId(), C.g.need('panel', 'minimal')]; await C.drive(90000);
        ok(r.why === 'full' && J(p) === J(['track', null, null, 'new']) && C.up() === 'track' && C.g.need('panel', 'minimal') === 'new' && !road(C, ['track']).length, '14 no room on the card for the mark of an own dashboard pressed during a built-in theme\'s trial: neither is up, in P and on the road', J([r, p, C.up()])); C.stop(0); }
};

T[5] = async () => {
    const live = async (o) => { const C = await car(Object.assign({ first: 65000 }, o)); return C; };
    // the display goes with the car
    let C = await live(); C.eng = 0; await C.wait(6000); C.state(3); await C.wait(300); C.S.fall('off'); await C.wait(60000);
    ok(C.up() === 'off' && !C.g.held('panel') && !Object.keys(C.state0().no).length, '5 the car switches off, then the display goes: nothing');
    C.state(7); C.eng = 800; await C.wait(15000); ok(C.up() === 'track' && C.hup() === 'sport', '5 switched on: both themes', C.up() + C.hup()); C.stop(0);
    for (const ms of [500, 5000, 18000]) {
        C = await live(); C.eng = 0; await C.wait(6000); C.S.dark = 60000; C.S.fall('off'); await C.wait(ms); const mid = C.up(); C.state(3); await C.wait(70000); const off = [!!C.g.view().panel.held, Object.keys(C.state0().no).length];
        C.state(7); C.eng = 800; await C.wait(20000);
        ok(mid === 'off' && !off[0] && !off[1] && C.up() === 'track' && C.hup() === 'sport', '5 the display goes ' + ms / 1000 + ' s before the car says that it switches off: taken back, both themes at the next start', J([mid, off, C.up(), C.g.view(), C.logs.slice(-6)])); C.stop(0);
    }
    { C = await live(); C.eng = 0; await C.wait(6000); C.S.dark = 60000; C.S.fall('off'); await C.wait(500); C = await again(C, undefined, { state: 3, rpm: 0 }); await C.wait(5000); const off = C.up(); C.state(7); C.eng = 800; await C.wait(65000);
        ok(off === 'off' && C.up() === 'track' && !Object.keys(C.g.no).length, '5 the app killed with the display, before the car said that it switches off: no verdict, the theme at the next start', J([off, C.up(), C.g.view()])); C.stop(0); }
    C = await live({ lever: 'D', kmh: 60 }); C.S.fall('x'); await C.wait(3000); C.state(3); await C.wait(30000);
    ok(C.g.held('panel') && C.g.need('panel', 'track') === 'refused', '5 on the road, the engine on: the car switching a moment later takes nothing back'); C.stop(0);
    // on: a blip as it comes on, under themes that had been up for a minute (the state 8 keeps what is up)
    C = await live({ values: { h_on: false } }); C.state(3); await C.wait(20000); C.state(7); await C.wait(70000); C.state(8); await C.wait(1000); C.state(10); await C.wait(2000); C.S.dark = 3000; C.S.fall('on'); await C.wait(5000); const mid = C.up(); await C.wait(15000);
    ok(mid === 'off' && C.up() === 'track' && C.S.restarts === 1 && !Object.keys(C.state0().doubt).length, '5 the display blinks as the car comes on, the theme up for a minute: 10 s of BMW\'s own, then the theme', J([mid, C.up(), C.hup()])); C.stop(0);
    // ... just put up: nobody can tell. Never again by itself, lived here or not; once without a refusal
    C = await live(); C.state(3); await C.wait(20000); C.state(7); await C.wait(2000); C.S.dark = 3000; C.S.fall('on'); await C.wait(30000); await C.drive(30000);
    ok(C.S.restarts === 1 && C.up() === 'off' && C.hup() === 'off' && C.g.view().panel.held.code === 'car' && C.g.need('panel', 'track') === null, '5 the display goes 2 s after the themes went up as the car comes on: BMW\'s own until a press, none refused', J(C.g.view()));
    C = await again(C, 0, { lever: 'D', kmh: 60 }); await C.wait(5000); ok(C.up() === 'off' && C.g.view().panel.held.code === 'car', '5 ... also after a restart of the app', J(C.g.view()));
    { await C.park(2000); const r = await C.choose('panel', 'track'); ok(r.ok && !r.trial && C.up() === 'track', '5 ... a press in P: at once, without a trial', J(r)); }
    await C.wait(70000); C.state(3); await C.wait(20000); C.state(7); await C.wait(2000); C.S.fall('on'); await C.wait(5000); ok(C.g.need('panel', 'track') === 'refused' && C.g.need('hud', 'sport') === null, '5 ... the same at the next switching on, it lived a minute or not: refused', J([C.g.view(), C.state0()])); C.stop(0);
    // a theme that does it, first seen as the car comes on
    C = await live({ values: { c_hudLayout: 'track' } }); C.state(3); await C.wait(5000); await C.set('c_hudLayout', 'gt3'); C.S.heavy = { gt3: 2000 }; C.lever('D'); C.state(7); await C.wait(90000);
    ok(C.S.restarts === 1 && C.up() === 'off' && C.g.view().panel.held.code === 'car', '5 a theme that never lived here goes down as the car comes on: BMW\'s own', J([C.S.fell, C.g.view()]));
    C.lever('P'); await C.wait(60000); ok(C.S.restarts === 1 && C.up() === 'off', '5 ... nor in P by itself', J(C.S.fell));
    await C.choose('panel', 'gt3', 5000); ok(C.S.restarts === 2 && C.g.need('panel', 'gt3') === 'refused', '5 ... his press, and it goes down again: refused', J(C.g.view())); C.stop(0);
    // an earlier loss holds the HUD: a later one that is taken back does not let it go
    for (const how of ['the app dies 2 s after it', 'the car says off 3 s after it']) {
        C = await car({ first: 1300, rpm: 0, state: 8, hud: true }); C.S.fall('on'); await C.wait(30000); C.state(10); await C.wait(20000); const a = [C.g.held('panel'), C.g.held('hud')]; C.g.doubt = {}; await C.choose('panel', 'track', 120000); const b = [C.up(), C.g.held('hud')]; C.S.dark = 20000; C.S.fall('head unit');
        if (/dies/.test(how)) { await C.wait(2000); C = await again(C, undefined, { first: 30000, rpm: 0 }); } else { await C.wait(3000); C.state(12); await C.wait(200); C.state(5); await C.wait(60000); C.state(8); await C.wait(500); C.state(10); await C.wait(30000); }
        ok(a[0] && a[1] && b[0] === 'track' && b[1] && C.up() === 'track' && C.g.held('hud') && C.hup() === 'off', '5 the HUD is held since an earlier loss, a later one is taken back (' + how + '): the cluster is back, the HUD still held', J([a, b, C.up(), C.hup(), C.g.view()])); C.stop(0);
    }
    // the doubt is had once in seven days
    { const g = new ThemeGuard({ dataDir: folder(), table: TABLE, sig: () => '' }), day = 86400000, k = 'panel:gt3'; const a = [g._grace(k), g._grace(k)]; g.doubt[k] = Date.now() - 6 * day; a.push(g._grace(k)); g.doubt[k] = Date.now() - 8 * day; a.push(g._grace(k)); g.doubt[k] = 86400000; a.push(g._grace(k)); g.doubt[k] = Date.now() + day; a.push(g._grace(k));
        ok(J(a) === J([true, false, false, true, false, false]), '5 the benefit of the doubt: once in seven days, and none by a clock that was not set', J(a)); }
    // a trial begun as the engine came on: no excuse
    C = await car({ heavy: { bigmap: 1500 }, first: 3000 }); C.state(8); await C.wait(300); C.state(10); await C.wait(3000); await C.choose('panel', 'bigmap', 15000);
    ok(C.S.restarts === 1 && C.g.need('panel', 'bigmap') === 'refused' && C.g.last.code === 'lost' && C.g.need('panel', 'track') === null && C.up() === 'off', '5 the display goes in a trial 3 s after the engine came on: refused, and the page is told', J([C.g.last, C.g.view()])); C.stop(0);
    // standing, the engine off: a theme changed a moment ago is not taken back as he switches off
    C = await live({ values: { c_hudLayout: 'gt3' } }); await C.set('c_hudLayout', 'track', 15000); C.eng = 0; await C.wait(6000); C.S.heavy = { gt3: 1500 }; await C.set('c_hudLayout', 'gt3', 6000); C.state(12); await C.wait(500); C.state(2); await C.wait(30000); C.state(8); await C.wait(300); C.state(10); C.eng = 800; await C.drive(60000);
    ok(C.S.restarts === 1 && C.up() === 'off' && C.g.need('panel', 'gt3') === 'refused', '5 it goes down 2 s after a pick, the engine off, and he switches off 6 s later: the refusal stands on the next drive', J([C.S.fell, C.g.view()])); C.stop(0);
    // a car that never says its state
    C = await live({ state: null, rpm: 0, lever: 'P' }); C.kmh = 0; C.S.fall('asleep'); await C.wait(30000);
    ok(!Object.keys((C.state0() || { no: {} }).no).length && C.up() === 'track', '5 a car that never says its state, no sign that it is on: no verdict, the theme again', J([C.up(), C.g.view()])); C.stop(0);
    C = await live({ state: null, lever: 'D', kmh: 60 }); C.S.heavy = { track: 1 }; await C.wait(60000); ok(C.S.restarts === 1 && C.up() === 'off', '5 ... the engine on: a verdict like in any car', J(C.S.fell)); C.stop(0);
    // the service late at our start
    C = await car({ first: 0 }); C.S.up = false; C.S.backAt = Date.now() + 9000; C.S.set('panel', 'unavailable'); C.S.set('hud', 'unavailable'); await C.wait(20000);
    ok(C.up() === 'track' && !C.g.held('panel') && !C.logs.some((l) => /went away/.test(l)), '5 the display service comes later than we: no loss', J(C.logs.slice(-4))); C.stop(0);
};

T[6] = async () => {
    const at = async (fn, o) => { const C = await car(Object.assign({ first: 90000, lever: 'D', kmh: 60 }, o)); await fn(C); C.S.fall('test'); await C.wait(30000); const s = C.state0(); C.no = Object.keys(s.no).sort().join(' '); C.held = Object.keys(s.hold).sort().join(' '); C.line = C.logs.filter((l) => /went away/.test(l))[0] || ''; return C; };
    let C = await at(async (X) => { await X.set('c_hudLayout', 'gt3', 5000); }); ok(C.no === 'panel:gt3' && C.held === 'hud panel' && C.up() + C.hup() === 'offoff', '6 the cluster\'s theme changed 5 s before, the HUD\'s long ago: the cluster\'s is refused, both displays held', J([C.no, C.held])); C.stop(0);
    C = await at(async (X) => { await X.set('h_hudLayout', 'track', 5000); }); ok(C.no === 'hud:track' && C.held === 'hud panel', '6 the HUD\'s changed: the HUD\'s', J([C.no, C.held]));
    await C.park(2000); let r = await C.choose('panel', 'track'); ok(r.ok && !r.trial && C.up() === 'track', '6 ... the cluster\'s theme needs a press and no trial', J(r)); C.stop(0);
    C = await at(async (X) => { await X.set('h_hudLayout', 'track', 1000); await X.set('c_hudLayout', 'gt3', 4000); }); ok(C.no === 'hud:track panel:gt3', '6 both changed: both', C.no); C.stop(0);
    C = await at(async () => {}); ok(C.no === 'hud:sport panel:track', '6 neither changed: both, it can\'t be told', C.no); C.stop(0);
    C = await at(async (X) => { X.h.modeLook = { of: 'sport' }; X.h.driveMode = 'sport'; await X.wait(4000); }); ok(C.no === 'panel:track' && /recoloured [45] s/.test(C.line) && /mode change [45] s ago/.test(C.line), '6 the mode\'s colours on the cluster 4 s before: the cluster\'s, and the line says so', J([C.no, C.line])); C.stop(0);
    C = await at(async (X) => { await X.A.map(true); await X.wait(3000); }); ok(C.no === 'panel:track' && /map in [34] s/.test(C.line), '6 the phone\'s map came in 3 s before: the cluster\'s, and the line says so', J([C.no, C.line])); C.stop(0);
    C = await at(async (X) => { await X.set('c_hudLayout', 'gt3', 1000); await X.set('c_hudLayout', 'minimal', 1200); }); ok(C.no === 'panel:gt3 panel:minimal', '6 one up for a second and taken down a second before is asked too', C.no); C.stop(0);
    C = await at(async (X) => { await X.set('c_hudLayout', 'gt3', 1200); }); ok(C.no === 'panel:gt3', '6 the theme before it, up for a minute and more, is not', C.no); C.stop(0);
    C = await at(async (X) => { await X.park(1000); await X.choose('panel', 'bigmap', 1500); await X.drive(700); }); ok(C.no === 'panel:bigmap' && C.g.last.code === 'lost' && C.g.last.name === 'bigmap', '6 a trial left by the lever, the loss a moment later: the one on trial alone, and the page is told', J([C.no, C.g.last])); C.stop(0);
    C = await at(async (X) => { await X.set('c_hudLayout', 'off', 9000); }); ok(C.no === 'hud:sport' && C.held === 'hud panel', '6 the cluster off: the HUD\'s', J([C.no, C.held])); C.stop(0);
    C = await car({ values: { c_hudLayout: 'off', h_hudLayout: 'off' }, first: 9000 }); C.S.st.panel = 'shown'; C.h.displayUp = true; C.S.fall('BMW'); await C.wait(20000); ok(!C.g.held('panel') && !C.g.held('hud') && !Object.keys(C.state0().no).length, '6 nothing of ours up: not our loss', J(C.g.view())); C.stop(0);
};

T[7] = async () => {
    const go = async (o) => car(Object.assign({ first: 5000, lever: 'D', kmh: 60 }, o));
    let C = await go(); await C.render(2000); ok(C.kept === 0 && C.g.need('panel', 'track') === 'refused' && C.up() === 'off' && C.hup() === 'off', '7 the renderer goes 5 s after the themes went up: nothing left to be sent again, both refused', J([C.kept, C.g.view()]));
    C = await again(C, 0, { lever: 'D', kmh: 60 }); await C.wait(4000); ok(C.up() === 'off', '7 ... also after a restart'); C.stop(0);
    C = await go({ first: 90000 }); await C.render(2000); ok(C.up() === 'track' && C.hup() === 'sport' && !C.g.held('panel'), '7 it goes under themes that lived for 90 s: they are back with it', J(C.g.view()));
    await C.wait(200000); await C.render(2000); ok(C.up() === 'off' && C.g.need('panel', 'track') === 'refused', '7 ... the second time in ten minutes is a verdict', J(C.g.view())); C.stop(0);
    C = await go({ first: 90000 }); await C.render(2000); await C.wait(700000); await C.render(2000); ok(C.up() === 'track', '7 ... eleven minutes later it is not', J(C.g.view())); C.stop(0);
    C = await go(); C.sig.v = 'r2'; await C.render(3000); await C.wait(1000); ok(C.up() === 'track' && C.hup() === 'sport' && !Object.keys(C.g.no).length, '7 an update of the renderer: no verdict, the themes are back', J([C.g.view(), C.logs.slice(-4)])); C.stop(0);
    C = await go(); await C.render(1000, [C.hud]); ok(C.up() === 'track' && C.hup() === 'sport' && !Object.keys(C.g.no).length, '7 it closes the HUD\'s connections alone, once: no verdict', J([C.g.view(), C.hup()]));
    for (let i = 0; i < 3; i++) { await C.wait(20000); await C.render(1000, [C.hud]); } ok(C.hup() === 'sport' && C.up() === 'track' && !Object.keys(C.g.no).length, '7 ... three times more within two minutes: a restart of the cluster closes them all, so it was none', J([C.g.view(), C.up(), C.hup()])); C.stop(0);
    { C = await go(); C.hud._sizeFrom({ hud: [480, 240] }, 1); const h = C.hud; h.clients.forEach((c) => { c.sock = null; c.ready = false; c.connected = false; c.emit('disconnected'); }); await C.wait(500); h._sizeFrom({ hud: [800, 480] }, 1); h.clients.forEach((c) => c._open()); C.g.side.hud.lost && (C.g.side.hud.lost.size = 'other'); await C.wait(500); ok(C.hup() === 'sport' && !C.g.side.hud.hits.length, '7 the HUD has another size since: no verdict', J([C.g.view(), C.hup()])); C.stop(0); }
    // shut out
    C = await go({ first: 90000 }); C.h.client._event({ ev: 'quarantine', reason: 'x' }); C.h.client.emit('quarantine', 'x'); await C.wait(1000); ok(C.g.view().panel.held && C.g.view().hud.held && C.up() === 'off' && C.hup() === 'off', '7 shut out while we saw no loss: held, both', J(C.g.view())); C.stop(0);
    C = await go(); C.S.fall('x'); await C.wait(500); const n = J(C.state0()); C.h.client.emit('quarantine', 'x'); await C.wait(500); ok(J(C.state0()) === n && C.logs.filter((l) => /went away|shut the app out/.test(l)).length === 1, '7 shut out after a loss we know: not a second verdict'); C.stop(0);
    // the cluster takes the renderer along
    C = await go({ first: 90000 }); C.S.up = false; C.S.backAt = Date.now() + 30000; C.S.restarts++; await C.render(3000); C.S.tell('panel', 'unavailable', 'display service not available'); C.S.tell('hud', 'unavailable'); await C.wait(40000); ok(C.g.view().panel.held && C.up() === 'off' && C.g.need('panel', 'track') === 'refused', '7 the renderer comes back and the display does not: that was the cluster', J([C.g.view(), C.logs.slice(-4)])); C.stop(0);
    // it never comes back in a trial
    C = await car({ first: 65000 }); await C.set('c_hudLayout', 'gt3', 0); C.g.no['panel:minimal'] = { fp: 'x', app: '', at: 1, code: 'lost' }; await C.choose('panel', 'minimal', 5000); const tr = !!C.g.view().trial; await C.render(1500); ok(tr && !C.g.view().trial && C.g.need('panel', 'minimal') === 'refused' && C.up() === 'off', '7 the renderer goes in a trial: refused', J(C.g.view())); ok(!C.errors().length, '7 no error in the log', C.errors()[0]); C.stop(0);
};

T[8] = async () => {
    // killed ms after the theme went up; the renderer knows of a strike or not
    for (const ms of [0, 1000, 3000, 30000]) {
        let C = await car({ first: 65000 }); await C.set('c_hudLayout', 'gt3', ms || 1); C = await again(C, undefined, { lever: 'D', kmh: 60 }); await C.wait(6000);
        const a = C.up(), w = C.g.view().panel; await C.park(3000); const b = C.up(); C = await again(C, undefined, { lever: 'D', kmh: 60 }); await C.wait(6000); const c = C.up(); await C.park(3000);
        ok(a === 'off' && !w.held && w.waits && b === 'gt3' && c === 'off' && C.up() === 'off' && C.g.need('panel', 'gt3') === 'refused' && C.hup() === 'sport', '8 killed ' + ms / 1000 + ' s after gt3 went up: not on the road, in P again; killed so twice: refused; the HUD\'s theme stays', J([a, w, b, c, C.g.view(), C.hup()])); C.stop(0);
        C = await car({ first: 65000 }); await C.set('c_hudLayout', 'gt3', ms || 1); C.S.status = 'x\nloss guard: cat_clusters: 1 strike(s) of 2, the last 1200 ms after a change'; C = await again(C, undefined, { lever: 'P' }); await C.wait(6000);
        ok(C.up() === 'off' && C.g.view().panel.held && C.g.need('panel', 'gt3') === 'refused' && C.hup() === 'off', '8 ... and the renderer saw the display go: refused at once, both held', J(C.g.view())); C.stop(0);
    }
    { let C = await car({ first: 65000 }); await C.set('c_hudLayout', 'gt3', 1000); C.S.status = 'loss guard: cat_clusters_hud: 1 strike(s) of 2'; C = await again(C, undefined, {}); await C.wait(6000); ok(!C.g.view().panel.held && C.up() === 'gt3', '8 a strike against the other engine is not the cluster\'s', J(C.g.view())); C.stop(0); }
    { let C = await car({ first: 65000 }); for (let i = 0; i < 4; i++) { C = await again(C, undefined, {}); await C.wait(6000); } ok(C.up() === 'track' && !C.g.held('panel'), '8 a theme that lived here is not refused for the app\'s deaths', J(C.g.view())); C.stop(0); }
    { let C = await car({ first: 65000, table: { panel: Object.assign({}, TABLE.panel, { gt3: ['abc', 0] }), hud: TABLE.hud } }); await C.choose('panel', 'gt3', 5000); C = await again(C, undefined, { lever: 'D', kmh: 60 }); await C.wait(6000);
        ok(C.up() === 'track' && C.g.need('panel', 'gt3') === 'refused' && C.g.view().last.code === 'died', '8 killed in a trial: refused, the theme from before', J([C.up(), C.g.view()])); C.stop(0); }
    // ... and does not wait for P either, when the renderer knows of no loss; twice in a row it does
    for (const ms of [14000, 45000]) {
        let C = await car({ first: 65000 }); C = await again(C, undefined, { lever: 'D', kmh: 60, first: ms }); C = await again(C, undefined, { lever: 'D', kmh: 60 }); await C.wait(6000); const a = [C.up(), C.hup()]; C = await again(C, undefined, { lever: 'D', kmh: 60 }); await C.wait(6000); const b = [C.up(), C.hup()], w = C.g.view().panel.waits; await C.park(3000);
        ok(J(a) === J(['track', 'sport']) && J(b) === J(['off', 'off']) && w && C.up() === 'track' && C.hup() === 'sport' && !Object.keys(C.g.no).length, '8 the app dies ' + ms / 1000 + ' s after its start on the road: what lived here is up again at once; the second death in a row waits for P', J([a, b, w, C.up(), C.g.view()])); C.stop(0);
    }
    { let C = await car({ first: 65000 }); C = await again(C, undefined, { lever: 'D', kmh: 60, first: 14000 }); C.S.mute = true; C = await again(C, undefined, { lever: 'D', kmh: 60 }); await C.wait(30000); const a = C.up(); await C.park(6000); ok(a === 'off' && C.up() === 'track', '8 ... a renderer that does not answer: P', J([a, C.up()])); C.stop(0); }
    // the power goes between the two writes of a passed trial
    { let C = await car({ table: { panel: Object.assign({}, TABLE.panel, { gt3: ['abc', 0] }), hud: TABLE.hud }, first: 65000 }); await C.choose('panel', 'gt3', 50000); const f = path.join(C.dir, 'guard', 'up.json'), mark = fs.readFileSync(f); await C.wait(15000); const done = !C.g.trial && !fs.existsSync(f); C.stop(); fs.writeFileSync(f, mark);
        C = await again(C, undefined, { table: { panel: Object.assign({}, TABLE.panel, { gt3: ['abc', 0] }), hud: TABLE.hud }, lever: 'D', kmh: 60 }); await C.wait(6000); ok(done && C.up() === 'gt3' && !Object.keys(C.g.no).length, '8 the power cut as a trial is passed, its mark still on the card: passed is passed', J([done, C.up(), C.g.view()])); C.stop(0); }
    // waiting for P after the app died: a second restart of the app on the road does not end that
    { let C = await car({ first: 65000 }); await C.set('c_hudLayout', 'gt3', 1000); C = await again(C, undefined, { lever: 'D', kmh: 60 }); await C.wait(6000); C = await again(C, 0, { lever: 'D', kmh: 60 }); await C.wait(6000); const a = C.up(); await C.park(3000);
        ok(a === 'off' && C.up() === 'gt3' && !Object.keys(C.state0().hold).length, '8 the wait for P outlives a restart of the app', J([a, C.up(), C.state0().hold])); C.stop(0); }
    // the display and the app together, again and again, under a theme up for 90 s: taken back once
    { let C = await car({ lever: 'D', kmh: 60, heavy: { gt3: 90000 }, values: { c_hudLayout: 'gt3', h_on: false } });
        for (let i = 0; i < 4; i++) { for (let k = 0; k < 100 && C.S.restarts === i && C.up() === 'gt3'; k++) await C.wait(1000); await C.wait(3000); C = await again(C, undefined, { lever: 'D', kmh: 60 }); await C.wait(12000); }
        ok(C.S.restarts === 2 && C.up() === 'off' && C.g.need('panel', 'gt3') === 'refused', '8 the app dies 3 s after each loss, the theme up for 90 s: taken back once in seven days, not every time', J([C.S.fell, C.g.view()])); C.stop(0); }
    // while the app restarts: the display goes between two runs
    { let C = await car({ first: 5000, lever: 'D', kmh: 60, heavy: {} }); C.stop(undefined); C.S.fall('between'); C.S.status = 'loss guard: cat_clusters: 1 strike(s) of 2'; const N = await car({ dir: C.dir, values: C.store.values, display: C.S, lever: 'D', kmh: 60 }); await N.wait(30000); ok(N.up() === 'off' && N.S.restarts === 1 && N.g.view().panel.held, '8 the display goes while the app starts again: nothing comes back', J([N.up(), N.S.fell, N.g.view()])); N.stop(0); }
    // the power cut at every write around a loss
    let n = 1, bad = [], max = 0;
    for (; n < 60; n++) {
        const f = cutFs(0), dir = folder(); let C = await car({ dir, fs: f, first: 12000, lever: 'D', kmh: 60 }); f.st.calls = 0; const cut = cutFs(n); C.g.fs = cut; C.S.heavy = { gt3: 3000 };
        await C.set('c_hudLayout', 'gt3', 12000); const calls = cut.st.calls, died = cut.st.dead; C.S.heavy = { gt3: 3000 };
        C = await again(C, undefined, { lever: 'D', kmh: 60 }); await C.wait(20000); if (C.S.restarts > 1) bad.push(n + ': ' + C.S.restarts + ' ' + J(C.g.view().panel)); if (C.errors().length) bad.push(n + ': ' + C.errors()[0]); C.stop(0); max = Math.max(max, calls);
        if (!died) break;
    }
    ok(!bad.length && n > 8, '8 the power cut at each of the ' + (n - 1) + ' writes around a loss: one restart in all, on the road', J(bad));
};

T[9] = async () => {
    const start = async (text, o) => { const dir = folder(); fs.mkdirSync(path.join(dir, 'guard')); if (text !== null) fs.writeFileSync(path.join(dir, 'guard', 'state.json'), text); return car(Object.assign({ dir, lever: 'D', kmh: 60, first: 3000 }, o)); };
    for (const [what, text] of [['empty', ''], ['cut in the middle', '{"v":1,"hold":{"pan'], ['zeros', '\0\0\0\0\0\0\0\0'], ['another format', '{"v":2}'], ['a list', '[1,2]']]) {
        let C = await start(text); const a = C.up() === 'off' && C.hup() === 'off' && C.g.held('panel'); C = await again(C, 0, { lever: 'P' }); await C.wait(2000); const b = C.up() === 'off'; await C.set('c_hudLayout', 'minimal');
        ok(a && b && C.up() === 'minimal' && !C.errors().filter((l) => !/can't be used/.test(l)).length, '9 state.json ' + what + ': BMW\'s own until a press in P', J([a, b, C.up(), C.errors()])); C.stop(0);
    }
    { const C = await start(null); ok(C.up() === 'track', '9 no state.json: a first start'); C.stop(0); }
    { const C = await start('{"v":1,"hold":{"panel":{}},"no":{"panel:gt3":null,"x":1,"hud:sport":{"fp":5,"at":"q","code":7}},"ok":{"panel:mview":true},"doubt":{"panel:minimal":99}}'); ok(C.up() === 'off' && C.hup() === 'off' && C.g.need('panel', 'gt3') === 'refused' && C.g.need('hud', 'sport') === 'refused' && C.g.need('panel', 'mview') !== null || TABLE.panel.mview[1], '9 wrong things inside: a refusal is a refusal, a pass without a fingerprint is none', J(C.g.view())); C.stop(0); }
    { const dir = folder(); fs.mkdirSync(path.join(dir, 'guard')); fs.writeFileSync(path.join(dir, 'guard', 'up.json'), '{"v":1,"pan'); let C = await car({ dir, first: 3000 }); ok(C.up() === 'track' && C.files().indexOf('up.json') >= 0, '9 up.json torn: nobody knows whose, the theme shows', J([C.up(), C.files()])); C.stop(0); }
    { const dir = folder(); fs.writeFileSync(path.join(dir, 'guard'), 'a file'); const C = await car({ dir, first: 3000 }); await C.wait(9000); ok(C.up() === 'off' && C.g.held('panel') && !C.errors().filter((l) => !/can't be used/.test(l)).length, '9 a file in the folder\'s place: held, no crash', J([C.up(), C.errors()])); C.stop(0); }
    { const no = Object.create(fs); let on = true; no.openSync = (...x) => { if (on && !/^r/.test(String(x[1]))) throw Object.assign(new Error('read only'), { code: 'EROFS' }); return fs.openSync(...x); };
        const C = await car({ fs: no, first: 3000, heavy: { track: 1, sport: 1 } }); await C.wait(30000); ok(C.up() === 'off' && C.hup() === 'off' && C.S.restarts === 0 && C.g.need('panel', 'track') === 'full', '9 a card that takes nothing: what never lived here is not drawn, for nobody could tell afterwards what it did', J([C.up(), C.S.fell]));
        on = false; C.S.heavy = {}; await C.wait(32000); ok(C.up() === 'track' && C.hup() === 'sport', '9 ... and is, once the card takes it', J([C.up(), C.g.view()])); C.stop(0); }
    { // a full card at the loss, room later
        const full = Object.create(fs); let on = false; full.openSync = (...x) => { if (on && !/^r/.test(String(x[1]))) throw Object.assign(new Error('no space'), { code: 'ENOSPC' }); return fs.openSync(...x); };
        let C = await car({ fs: full, first: 65000, lever: 'D', kmh: 60 }); await C.set('c_hudLayout', 'gt3', 200); on = true; C.S.fall('x'); await C.wait(20000); const a = C.up() === 'off', f = C.files(); on = false; await C.wait(35000);
        ok(a && f.indexOf('up.json') >= 0 && C.state0().no['panel:gt3'] && C.files().indexOf('up.json') < 0, '9 no room at the loss: held in memory, the mark stays, written when there is room', J([a, f, C.state0(), C.files()])); C.stop(0);
        on = false; C = await car({ fs: full, first: 65000, lever: 'D', kmh: 60 }); await C.set('c_hudLayout', 'gt3', 200); on = true; C.S.fall('x'); await C.wait(5000); C = await again(C, undefined, { lever: 'D', kmh: 60 }); await C.wait(8000); ok(C.up() === 'off', '9 ... and killed before: the mark holds it back on the road', J([C.up(), C.g.view()])); C.stop(0);
    }
    { // random files: no throw, a boolean answer for every theme
        let seed = 7; const rnd = (k) => { seed = (seed * 48271) % 2147483647; return seed % k; }, bits = ['{', '}', '"v":1', ',', ':', '"hold"', '"no"', '"ok"', 'null', '[]', '"panel:track"', '"fp"', '1e999', '"', '\\u0000', '-1', '"at"', 'true'], bad = [];
        const good = J({ v: 1, hold: { panel: { name: 'track', code: 'lost', at: 1, other: false } }, no: { 'panel:track': { fp: 'a', app: 'b', at: 1, code: 'lost' } }, ok: {}, doubt: {} });
        for (let i = 0; i < 400; i++) {
            let t = good; for (let k = 0; k <= rnd(4); k++) { const p = rnd(t.length); t = i % 2 ? t.slice(0, p) + bits[rnd(bits.length)] + t.slice(p + rnd(6)) : Array.from({ length: rnd(12) }, () => bits[rnd(bits.length)]).join(''); }
            const dir = path.join(TMP, 'fuzz'); try { fs.mkdirSync(dir); fs.mkdirSync(path.join(dir, 'guard')); } catch (e) { /* there */ }
            fs.writeFileSync(path.join(dir, 'guard', rnd(5) ? 'state.json' : 'up.json'), t);
            const l = [], g = new ThemeGuard({ dataDir: dir, log: { info() {}, warn() {}, error: (x) => l.push(x) }, sig: () => '' });
            try { g.open(); g.attach('panel', { vstate: { hold: () => false }, guardFree: () => false, guardFile: () => null, ownHoldAt: 0 }); const x = g.gate('panel', 'track'); if (['track', 'off'].indexOf(x) < 0 || typeof g.held('hud') !== 'boolean') bad.push(t); g._save(); } catch (e) { bad.push(e.stack + ' ' + t); }
            clearInterval(g.timer);
            if (l.some((x) => !/can't be used/.test(x))) bad.push(l.join());
        }
        ok(!bad.length, '9 400 random files: no throw, always an answer', bad[0]);
    }
    // full at the loss: nothing can be written down, but a file can be taken away
    { const full = Object.create(fs); let on = false; ['open', 'write', 'mkdir'].forEach((k) => { full[k + 'Sync'] = (...a) => { if (on && (k !== 'open' || !/^r$|^undefined$/.test(String(a[1])))) throw Object.assign(new Error('no space'), { code: 'ENOSPC' }); return fs[k + 'Sync'](...a); }; });
        const calm = (C) => fs.existsSync(path.join(C.dir, 'guard', 'calm'));
        let C = await car({ fs: full, values: { c_hudLayout: 'gt3', h_on: false } }); const a = calm(C); await C.wait(65000); await C.set('c_hudLayout', 'track', 65000); on = true; C.S.heavy = { gt3: 1500 }; await C.drive(2000); await C.set('c_hudLayout', 'gt3', 20000);
        const b = calm(C), no = Object.keys(C.state0().no).length; C = await again(C, undefined, { lever: 'D', kmh: 60, fs: full }); await C.wait(40000);
        ok(a && !b && !no && C.S.restarts === 1 && C.up() === 'off' && C.g.view().panel.held.code === 'file', '9 no room at the loss, then the app starts anew on the road: held, though nothing could be written', J([a, b, no, C.S.fell, C.g.view()]));
        on = false; await C.wait(35000); C = await again(C, undefined, { lever: 'D', kmh: 60, fs: full }); await C.wait(3000); ok(C.up() === 'off' && calm(C), '9 ... room again: written, and it stays so'); C.S.heavy = {}; await C.park(2000); await C.choose('panel', 'track'); C = await again(C, 0, { lever: 'D', kmh: 60, fs: full }); ok(C.up() === 'track' && !C.errors().length, '9 ... until a press in P', J([C.up(), C.errors()[0]])); C.stop(0); }
};

T[10] = async () => {
    const crypto = require('crypto'), doc = (id, rev) => { const d = D.blank(id); d.rev = rev || 1; d.name = 'Проба'; return d; };
    const take = async (C, id, rev) => { const b = Buffer.from(J(doc(id, rev))), x = { id, rev: rev || 1, sha: crypto.createHash('sha256').update(b).digest('hex'), bytes: b.length, name: 'Проба', need: [] }; const r = await C.ud.take(x, b); await C.ud.io; return r; };
    const st = (C, id) => (C.ud.view().items.find((i) => i.id === id) || {}).state;
    let C = await car({ own: true, first: 3000 }); await take(C, 'u_aaaaaa'); C.ud.choose('hudLayout', 'u_aaaaaa'); await C.wait(1000); ok(C.up() === 'u_aaaaaa' && C.ud.trialId() === 'u_aaaaaa', '10 its trial begins with the guard there', C.up());
    await C.wait(62000); ok(!C.ud.trialId() && C.up() === 'u_aaaaaa' && C.store.get('c_hudLayout') === 'u_aaaaaa' && st(C, 'u_aaaaaa') !== 'refused', '10 ... and passes', J(C.ud.view()));
    await C.drive(90000); C.S.fall('x'); await C.wait(30000); ok(C.S.restarts === 1 && C.up() === 'off' && C.hup() === 'off' && st(C, 'u_aaaaaa') === 'refused' && C.g.held('panel'), '10 the cluster goes under it on the road: refused, both displays held', J([C.up(), C.ud.view(), C.g.view()]));
    C = await again(C, 0, { lever: 'D', kmh: 60 }); await C.wait(5000); ok(C.up() === 'off', '10 ... and no other theme in its place after a restart', C.up());
    await C.park(3000); await take(C, 'u_aaaaaa', 2); await take(C, 'u_bbbbbb'); await C.wait(5000); ok(C.up() === 'off' && !C.ud.trialId(), '10 parked, nothing begins by itself, not a newer version of the one chosen either', J([C.up(), C.ud.view()])); C.ud.choose('hudLayout', 'u_bbbbbb'); await C.wait(2000); ok(C.up() === 'u_bbbbbb', '10 his press on another one is its trial, though the cluster is held', J([C.up(), C.g.view()]));
    C.S.fall('x'); await C.wait(30000); ok(C.up() === 'off' && st(C, 'u_bbbbbb') === 'refused' && !C.ud.trialId() && C.S.restarts === 2, '10 the cluster goes in that trial: refused at once, held', J([C.up(), C.ud.view()])); ok(!C.errors().length, '10 no error in the log', C.errors()[0]); C.stop(0);
    // he drives off in the middle: like a built-in theme's trial
    C = await car({ own: true, first: 65000 }); await take(C, 'u_aaaaaa'); C.ud.choose('hudLayout', 'u_aaaaaa'); await C.wait(30000); const was = C.up(); C.lever('D'); await C.wait(500); const now = C.up(); await C.drive(90000); ok(was === 'u_aaaaaa' && now === 'track' && C.up() === 'track' && !C.ud.trialId() && st(C, 'u_aaaaaa') === 'new' && !road(C, ['track']).length && C.store.get('c_hudLayout') === 'track', '10 the lever leaves P in the middle of its trial: the theme from before at once, it is not proved by driving', J([was, now, C.up(), C.ud.view()])); C.stop(0);
    // the map's frame is drawn otherwise since 0.45.1: one that passed under the app before it is tried again, in P
    { const d = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'server', 'web', 'src', 'dash', 'templates', 't_map.json'), 'utf8')), sums = (dir, fn) => { const f = path.join(dir, 'dash', 'state.json'), o = JSON.parse(fs.readFileSync(f, 'utf8')); Object.keys(o.items).forEach((k) => { o.items[k].sums = o.items[k].sums.map(fn); }); fs.writeFileSync(f, J(o)); }; d.id = 'u_aaaaaa'; const b = Buffer.from(J(d));
        const has = async (fn) => { let N = await car({ own: true, first: 3000 }); await N.ud.take({ id: d.id, rev: d.rev, sha: crypto.createHash('sha256').update(b).digest('hex'), bytes: b.length, name: d.name, need: d.need || [] }, b); await N.ud.io; N.ud.choose('hudLayout', d.id); await N.wait(63000); const good = !N.ud.trialId() && N.up() === d.id; N.stop(0); if (fn) sums(N.dir, fn); N = await again(N, undefined, { lever: 'D', kmh: 60, first: 20000 }); N.good = good; return N; };
        C = await has(null); ok(C.good && C.up() === 'u_aaaaaa', '10 an own dashboard with the map\'s frame that passed under this app: on the road at once', J([C.good, C.up()])); C.stop(0);
        for (const [what, fn] of [['0.45.0', (x) => x.slice(0, 3).concat('0.45.0')], ['an app that drew it otherwise', (x) => x.slice(0, 4).concat('aaaaaaaaaaaa')]]) {
            C = await has(fn); const road1 = C.up(); await C.park(3000); const tr = C.ud.trialId(), p = C.up(); await C.wait(62000); await C.drive(3000);
            ok(C.good && road1 === 'track' && tr === 'u_aaaaaa' && p === 'u_aaaaaa' && !C.ud.trialId() && C.up() === 'u_aaaaaa' && !C.S.restarts, '10 ... that passed under ' + what + ': not on the road; its trial by itself in P, then it is there', J([C.good, road1, tr, p, C.up(), C.ud.view()])); C.stop(0);
        } }
    C = await car({ own: true, first: 3000 }); await take(C, 'u_cccccc'); C.ud.choose('hudLayout', 'u_cccccc'); await C.wait(63000); await C.drive(90000); await C.render(2000); ok(C.up() === 'off' && C.kept === 0 && st(C, 'u_cccccc') === 'refused', '10 the renderer alone goes under an own one: refused at the first loss, as before', J([C.up(), C.kept, C.ud.view()])); C.stop(0);
    C = await car({ own: true, first: 3000 }); await take(C, 'u_dddddd'); C.ud.choose('hudLayout', 'u_dddddd'); await C.wait(63000); C.eng = 0; await C.wait(6000); C.S.dark = 40000; C.S.fall('x'); await C.wait(2000); const a = [C.up(), st(C, 'u_dddddd')]; C.state(3); await C.wait(60000); C.state(7); C.eng = 800; await C.wait(20000);
    ok(a[0] === 'off' && C.up() === 'u_dddddd' && st(C, 'u_dddddd') !== 'refused', '10 the car switching off takes the display 2 s earlier: the own one is there at the next start', J([a, C.up(), C.ud.view()])); C.stop(0);
};

T[11] = async () => {
    let out = '', good = true;
    try { out = String(require('child_process').execFileSync(process.execPath, [path.join(__dirname, 'theme_load.js'), '--check'])); } catch (e) { good = false; out = String(e.stdout || e.message); }
    ok(good, '11 shared/theme_load.js is what the tree gives', out.split('\n').slice(-2).join(' '));
};

T[12] = async () => {
    const yes = { panel: Object.assign({}, TABLE.panel, { bigmap: [TABLE.panel.bigmap[0], 1] }), hud: TABLE.hud };
    // the renderer is taken along: gone 4 s after the display, back 18 s later; the display with it
    const fell = async (C) => { C.S.dark = 20000; const n = C.S.restarts; for (let i = 0; i < 40 && C.S.restarts === n; i++) await C.wait(250); const at = C.up(); await C.wait(3750); await C.render(18000); await C.wait(3000); return at; };
    for (const hud of ['off', 'sport']) {
        let C = await car({ table: yes, heavy: { bigmap: 1000 }, values: { c_hudLayout: 'stockmap', h_hudLayout: hud }, lever: 'D', kmh: 60, first: 65000 });
        await C.A.map(true); C.store.set('c_hudLayout', 'bigmap'); const at = await fell(C); await C.wait(60000);
        ok(C.S.restarts === 1 && at === 'off' && C.kept === 0 && C.up() === 'off' && C.hup() === 'off' && C.g.need('panel', 'bigmap') === 'refused' && C.g.need('hud', 'sport') === null, '12 Map on the road, HUD ' + hud + ': one restart and not two; it stays down when the renderer is back, and it alone is refused', J([C.S.fell, at, C.kept, C.up(), C.g.view(), C.errors()[0]]));
        C = await again(C, 0, { table: yes, lever: 'D', kmh: 60 }); await C.wait(30000); ok(C.S.restarts === 1 && C.up() === 'off', '12 ... nor after a restart of the app', J(C.S.fell));
        await C.park(3000); const r = await C.choose('panel', 'track'); await C.wait(3000); ok(r.ok && !r.trial && C.up() === 'track', '12 ... Track in P: at once', J(r)); C.stop(0);
    }
    // Track, 234 s old: the head unit takes the picture, then the display, then the app; a minute later the app starts
    const ago = async (taken, then) => { const C = await car({ lever: 'D', kmh: 30, first: 234000 }); if (taken) { C.S.tell('panel', 'waiting', 'taken: by another'); await clock.tick(160); } C.S.dark = 60000; C.S.fall('head unit'); await clock.tick(50); return then(C); };
    await ago(true, async (C) => { const N = await again(C, undefined, { lever: 'D', kmh: 30 }); await N.wait(66000); ok(N.up() === 'track' && N.hup() === 'sport' && !Object.keys(N.g.no).length && !N.g.held('panel'), '12 Track, 234 s old, as the head unit started anew: not refused, up again on the road', J([N.up(), N.g.view(), N.logs.slice(0, 4)])); N.stop(0); });
    await ago(true, async (C) => { await C.wait(80000); ok(C.up() === 'track' && !Object.keys(C.g.no).length, '12 ... and when the app lives on', J([C.up(), C.g.view()])); C.stop(0); });
    await ago(false, async (C) => { await C.wait(2000); const held = C.g.held('panel'); let N = await again(C, undefined, { lever: 'D', kmh: 30 }); await N.wait(66000); ok(held && N.up() === 'track' && !Object.keys(N.g.no).length, '12 ... and without a word that the picture was taken, the app dead 2 s later: taken back at the start', J([held, N.up(), N.g.view(), N.state0(), N.logs.slice(0, 4)]));
        await N.wait(61000); N.S.fall('head unit'); await clock.tick(50); await N.wait(2000); N = await again(N, undefined, { lever: 'D', kmh: 30 }); await N.wait(20000); ok(N.up() === 'off' && N.g.need('panel', 'track') === 'refused', '12 ... once: the same two minutes later is a verdict', J([N.up(), N.g.view()])); N.stop(0); });
    await ago(false, async (C) => { await C.wait(12000); const N = await again(C, undefined, { lever: 'D', kmh: 30 }); await N.wait(66000); ok(N.up() === 'off' && N.g.need('panel', 'track') === 'refused', '12 ... the app dead 12 s later: the cluster went alone, the verdict stands', J([N.up(), N.g.view()])); N.stop(0); });
    await ago(false, async (C) => { await C.wait(500); let N = await again(C, undefined, { lever: 'D', kmh: 30, first: 100 }); N.S.up = true; await N.wait(20000); await N.g.gone; N.S.fall('again'); await N.wait(500); const y = N.g.need('panel', 'track'); N = await again(N, undefined, { lever: 'D', kmh: 30 }); await N.wait(30000); ok(y === 'refused' && N.up() === 'off' && N.g.need('panel', 'track') === 'refused', '12 ... so twice in a row: refused', J([y, N.up(), N.g.view()])); N.stop(0); });
    // at the very moment of the loss: nothing of ours is left with cluster-render's client, which sends again whatever it holds
    { const C = await car({ first: 65000, lever: 'D', kmh: 60 }); const n = [C.h.widgets.size, C.A.h.widgets.size]; C.S.fall('x'); ok(n[0] > 0 && C.h.widgets.size === 0, '12 the layers are gone in the same breath as the display', J([n, C.h.widgets.size])); C.stop(0); }
    // young, and the picture taken first: one that is not proved has no excuse; one that is comes back, once in seven days
    const cut = async (C, dies) => { C.S.tell('panel', 'waiting', 'taken: fetch removed'); C.S.tell('hud', 'waiting', 'taken: fetch removed'); await clock.tick(150); C.S.dark = 40000; C.S.fall('head unit'); await clock.tick(dies); return again(C, undefined, { lever: 'D', kmh: 60, first: 60000 }); };
    { const C = await car({ first: 65000 }); await C.choose('panel', 'bigmap', 2000); const N = await cut(C, 300); ok(N.g.need('panel', 'bigmap') === 'refused' && N.up() === 'off', '12 one on trial for 2 s is refused, whoever took the picture first', J(N.g.view())); N.stop(0); }
    for (const [what, act] of [['put up 2 s before', (C) => C.set('c_hudLayout', 'gt3', 2000)], ['put up 45 s before', (C) => C.set('c_hudLayout', 'gt3', 45000)], ['its colours changed 5 s before', (C) => C.mode('sport', 5000)]]) {
        let C = await car({ first: 65000, lever: 'D', kmh: 60 }); await act(C); const name = C.up(); C = await cut(C, 300);
        ok(C.up() === name && C.hup() === 'sport' && !Object.keys(C.g.no).length && !C.g.held('panel'), '12 iDrive starts anew, the picture taken first, a proved theme ' + what + ': up again on the road, nothing asked', J([name, C.up(), C.g.view(), C.logs.slice(0, 5)]));
        await C.set('c_hudLayout', name === 'gt3' ? 'track' : 'gt3', 3000); await C.set('c_hudLayout', name, 3000); C = await cut(C, 300); ok(C.up() === 'off' && C.g.need('panel', name) === 'refused', '12 ... the same again within seven days: refused', J([C.up(), C.g.view()])); C.stop(0);
    }
    // iDrive dies: the phone's map leaves first, that is no change of the theme
    for (const [ms, dies] of [[2000, 300], [12000, 3000], [30000, 300], [59000, 3000]]) {
        let C = await car({ first: 175000, lever: 'D', kmh: 60, values: { c_mapInTheme: true } }); await C.phone(true, 60000); const had = C.h.mapShown; await C.phone(false, ms); C = await cut(C, dies);
        ok(had && C.up() === 'track' && C.hup() === 'sport' && !Object.keys(C.g.no).length, '12 the phone\'s map left ' + ms / 1000 + ' s before iDrive started anew: Track is up again on the road, nothing asked', J([had, C.up(), C.g.view(), C.logs.slice(0, 5)])); C.stop(0);
    }
};

T[13] = async () => {
    const shaders = (C) => { const o = new Set(); C.h.clients.forEach((c) => c.layers.forEach((l) => { if (l.kind === 'effect') o.add(l.opts.fs); })); return o; }, fresh = (C, was) => Array.from(shaders(C)).filter((x) => !was.has(x)).length;
    const MAP = { c_mapInTheme: true, h_on: false };
    // no phone in the trial: no map on the road, and the page knows
    for (const n of ['bigmap', 'm']) {
        let C = await car({ values: MAP, heavy: { [n]: (h) => (h.mapShown ? 1500 : undefined) }, first: 3000 }); await C.choose('panel', n, 70000); const was = shaders(C); await C.drive(5000); const none = C.g.view().panel.bare; await C.phone(true); await C.wait(60000);
        ok(C.S.restarts === 0 && C.up() === n && !C.h.mapShown && !C.h.waze.wanted && !fresh(C, was) && !none && C.g.view().panel.bare, '13 ' + n + ' passed its trial without the phone: on the road without its map, no shader it was not tried with', J([C.S.fell, C.h.mapShown, fresh(C, was), C.g.view()]));
        C = await again(C, 0, { lever: 'D', kmh: 60 }); await C.phone(true); await C.wait(20000); ok(C.up() === n && !C.h.mapShown, '13 ... also after a restart');
        await C.park(15000); const at15 = C.h.mapShown; await C.wait(15000); ok(!at15 && C.S.restarts === 1 && C.g.need('panel', n) === 'refused' && C.up() === 'off', '13 ... in P it comes in after 20 s; what is too much with it goes down there, and is refused', J([at15, C.S.fell, C.g.view()])); C.stop(0);
    }
    // a good one: 60 s with it in P, then on the road too; the lever before that takes it out
    let C = await car({ values: MAP, first: 3000 }); await C.choose('panel', 'bigmap', 70000); await C.phone(true); await C.wait(20000); const inP = C.h.mapShown; await C.drive(3000); const out = C.h.mapShown; await C.park(15000); const again15 = C.h.mapShown; await C.wait(70000); await C.drive(5000);
    ok(inP && !out && !again15 && C.h.mapShown && C.state0().parts['panel:bigmap'].map === true && C.files().join() === 'state.json', '13 the map joins in P, goes with the lever, and stays once it was in for a minute', J([inP, out, again15, C.h.mapShown, C.state0().parts, C.files()]));
    C = await again(C, 0, { lever: 'D', kmh: 60 }); await C.phone(true); await C.wait(3000); ok(C.up() === 'bigmap' && C.h.mapShown, '13 ... on the next drive at once'); C.stop(0);
    // three short stops: the seconds in P add up, and the page knows how many are left
    C = await car({ values: MAP, first: 3000 }); await C.choose('panel', 'bigmap', 70000); await C.drive(3000); await C.phone(true); const none = C.g.view().panel.stand, left = []; for (const ms of [45000, 45000]) { await C.park(1000); left.push(C.g.view().panel.stand); await C.wait(ms - 1000); left.push(C.g.view().panel.stand); await C.drive(5000); left.push(C.h.mapShown); } await C.park(36000); await C.drive(3000);
    const near = (a, b) => Math.abs(a - b) <= 2000; ok(near(none, 80000) && near(left[0], 79000) && near(left[1], 35000) && !left[2] && near(left[3], 54000) && near(left[4], 10000) && !left[5] && C.h.mapShown && C.g.view().panel.stand === null, '13 three stops of 45 s, 45 s and 36 s are enough for the phone\'s map: the seconds with it add up, and the page has what is left', J([none, left, C.h.mapShown, C.g.view()])); C.stop(0);
    // the phone in the trial: 20 s without the map, then with it, one minute in all
    C = await car({ values: MAP, first: 3000 }); await C.phone(true); await C.choose('panel', 'm', 15000); const wait = C.g.view().trial.mapIn; ok(wait >= 4000 && wait <= 6000, '13 a trial with the phone: the page knows in how many seconds the map comes', wait); const bare = [C.h.mapShown, C.g.view().trial.left]; await C.wait(15000); const joined = [C.h.mapShown, C.g.view().trial.left]; await C.wait(25000); const mid = !!C.g.view().trial; await C.wait(9000);
    ok(!bare[0] && joined[0] && joined[1] <= 31000 && joined[1] >= 29000 && mid && !C.g.view().trial && C.g.need('panel', 'm') === null && C.state0().parts['panel:m'].map === true, '13 a trial with the phone: 20 s without the map, the rest with it, 60 s in all', J([bare, joined, mid, C.g.view(), C.state0().parts])); await C.drive(5000); ok(C.h.mapShown && !C.g.view().panel.bare, '13 ... and the map is there on the road'); C.stop(0);
    C = await car({ values: MAP, first: 3000 }); await C.choose('panel', 'bigmap', 50000); await C.phone(true); await C.wait(15000); const late = C.g.view().trial; await C.wait(20000); ok(late && late.left > 10000 && !C.g.view().trial && C.state0().parts['panel:bigmap'].map === true, '13 the phone comes 50 s into it: 30 s with the map all the same', J([late, C.g.view()])); C.stop(0);
    // Track ran on a car with it
    C = await car({ values: MAP, lever: 'D', kmh: 60, first: 3000 }); await C.phone(true); await C.wait(3000); ok(C.up() === 'track' && C.h.mapShown && !C.g.view().panel.bare, '13 a theme that ran on a car has the map at once'); C.S.fall('x'); await C.wait(20000); await C.park(1000); await C.choose('panel', 'track', 45000); await C.phone(false); await C.wait(20000); await C.drive(2000); await C.phone(true); await C.wait(3000);
    ok(C.up() === 'track' && !C.h.mapShown, '13 ... not after it went down here: by what its new trial had', J([C.up(), C.h.mapShown, C.state0().parts])); C.stop(0);
    // no room for the mark: it does not come in
    { const full = Object.create(fs); let on = false; full.openSync = (...x) => { if (on && !/^r/.test(String(x[1]))) throw Object.assign(new Error('no space'), { code: 'ENOSPC' }); return fs.openSync(...x); };
        C = await car({ values: MAP, fs: full, first: 3000 }); await C.choose('panel', 'bigmap', 65000); await C.drive(1000); on = true; C.g._save(); await C.park(2000); await C.phone(true); await C.wait(40000); ok(C.up() === 'bigmap' && !C.h.mapShown, '13 a card that takes nothing: no map joins'); C.stop(0); }
    // Ribbon's holiday art
    C = await car({ table: { panel: Object.assign({}, TABLE.panel, { ribbon: [TABLE.panel.ribbon[0], 0] }), hud: TABLE.hud }, values: { h_on: false, holiday: 'off' }, first: 3000 }); await C.choose('panel', 'ribbon', 65000); const plain = shaders(C); await C.drive(2000); await C.set('holiday', 'newyear', 3000);
    ok(C.up() === 'ribbon' && !fresh(C, plain) && C.h.themeName === 'ribbon', '13 Ribbon passed its trial plain: the New Year\'s art does not come on the road', J([C.up(), C.h.themeName, fresh(C, plain)]));
    await C.park(25000); const art = C.h.themeName; await C.wait(62000); await C.drive(3000); ok(art === 'ribbon_newyear' && C.h.themeName === 'ribbon_newyear' && fresh(C, plain) === 1 && C.state0().parts['panel:ribbon'].newyear === true && !C.errors().length, '13 ... in P it does, and stays after a minute', J([art, C.h.themeName, C.state0().parts, C.errors()[0]])); await C.set('holiday', 'xmas', 3000); ok(C.h.themeName === 'ribbon', '13 ... another holiday\'s is another one'); C.stop(0);
    // an own dashboard with a map window, the same
    { const crypto = require('crypto'), d = D.blank('u_aaaaaa'); d.rev = 1; d.name = 'Проба'; d.elements.push({ id: 'm1', type: 'map', shape: 'low', x: 20, y: 200 }); const b = Buffer.from(J(d));
        C = await car({ own: true, values: MAP, first: 3000 }); const r = await C.ud.take({ id: 'u_aaaaaa', rev: 1, sha: crypto.createHash('sha256').update(b).digest('hex'), bytes: b.length, name: 'Проба', need: [] }, b); await C.ud.io; C.ud.choose('hudLayout', 'u_aaaaaa'); await C.wait(63000); const has = C.h.mapLayout; await C.drive(2000); await C.phone(true); await C.wait(3000); const road1 = C.h.mapShown; await C.park(90000); await C.drive(3000);
        if (has) ok(C.up() === 'u_aaaaaa' && !road1 && C.h.mapShown, '13 an own dashboard tried without the phone: its map only after a minute in P', J([r, has, C.up(), road1, C.h.mapShown, C.state0().parts])); else ok(false, '13 the own dashboard has no map window', J(Object.keys(d))); C.stop(0); }
};

/** The demo drive of a trial breaks off for a BMW message only, and goes on after it: it ends with the trial, at a standstill. */
T[15] = async () => {
    const tab = { panel: Object.assign({}, TABLE.panel, { gt3: [TABLE.panel.gt3[0], 0] }), hud: Object.assign({}, TABLE.hud, { boost: [TABLE.hud.boost[0], 0] }) };
    const mk = async (o) => { const C = await car(Object.assign({ table: tab, first: 3000 }, o)); C.h.demoPeers = [C.hud]; return C; };      // main.js does that
    const cc = (C, n) => C.h.alerts.cc({ numberCheckControlMessage1: n, numberCheckControlMessage2: 0, numberCheckControlMessage3: 0 });
    /** To the end of the trial: { s: how long, off: ms of it without a drive, v: the last speed in it, on: a drive ran at its end, at: the seconds of a start or a stop }. */
    const follow = async (C, h) => {
        const r = { s: 0, off: 0, v: null, on: false, at: [] }; let was = h.demoPlaying();
        while (C.g.trial && r.s < 200) { r.on = h.demoPlaying(); r.v = Math.round(h.car.data().speed || 0); if (r.on !== was) r.at.push(r.s); was = r.on; if (!r.on) r.off += 250; await C.wait(250); r.s += 0.25; }
        return r;
    };
    const logged = (C, re) => C.logs.some((l) => re.test(l));
    for (const [t, name] of [['panel', 'gt3'], ['hud', 'boost']]) {
        const C = await mk(), h = t === 'panel' ? C.h : C.hud; await C.choose(t, name, 10000); const a = h.demoPlaying(); cc(C, 14); await C.wait(1000); const b = h.demoPlaying(), said = C.g.view().trial; await C.wait(4000); cc(C, 0); await C.wait(1000);
        const c = h.demoPlaying(), left = [Math.round(h.demo.left() / 1000), Math.round(C.g.view().trial.left / 1000)], r = await follow(C, h);
        ok(a && !b && said.demo === false && !said.over && c && Math.abs(left[0] - left[1]) <= 1, '15 ' + name + ' (' + t + '): a BMW message for 5 s at second 10: the drive gives way, then goes on where the trial is', J([a, b, said, c, left]));
        ok(r.on && r.v === 0 && !r.at.length && C.g.view().last.code === null, '15 ' + name + ' (' + t + '): ... and ends with the trial: no other start, its last speed is 0', J(r));
        ok(logged(C, /trial: the demo drive is over at 10 s, 50 s left: a real BMW warning.*, message 14$/) && logged(C, /trial: the demo drive goes on at 1[56] s, from 1[56] s/) && logged(C, new RegExp('a trial begins: ' + name + ' .*, for hudLayout')) && !C.errors().length, '15 ' + name + ' (' + t + '): the log has the second, the message\'s number, the setting', C.logs.filter((l) => /trial|demo show/.test(l)).join(' | '));
        C.stop(0);
    }
    { const C = await mk(); cc(C, 14); await C.wait(500); await C.choose('panel', 'gt3', 8000); const a = C.h.demoPlaying(), v = C.g.view().trial; cc(C, 0); await C.wait(1000); const b = C.h.demoPlaying(), r = await follow(C, C.h);
        ok(!a && v.demo === false && b && r.on && r.v === 0 && !r.at.length && logged(C, /trial: no demo drive at 0 s: real/), '15 a message up at the pick: no drive under it, and it begins as the message goes', J([a, v, b, r])); C.stop(0); }
    { const C = await mk({ values: { c_mapInTheme: true } }); await C.choose('panel', 'gt3', 45000); await C.phone(true); const r = await follow(C, C.h);
        ok(C.h.mapShown && r.s > 25 && r.off <= 1000 && r.on && r.v === 0, '15 the phone\'s map joins at second 45: the drive plays to the end of the longer trial', J(r)); C.stop(0); }
    { const C = await mk(), ev = (state, holder) => C.hud.clients.forEach((c) => { if (c.ready) c._event({ ev: 'target', target: 'hud', state, holder, reason: 'slot locked' }); });
        await C.choose('hud', 'boost', 15000); ev('waiting', 'none'); await C.wait(700); ev('acquiring', 'none'); await C.wait(35); ev('shown', 'us'); await C.wait(1000); const a = C.g.view().trial, up = C.hup(), on = C.hud.demoPlaying(); ev('waiting', 'foreign'); await C.wait(500);
        ok(a && a.name === 'boost' && up === 'boost' && on && !C.g.trial, '15 BMW locks the HUD\'s slot for 0.7 s, holder "none": the trial goes on; another app there ends it as ever', J([a, up, on, C.g.view()])); C.stop(0); }
    { const C = await mk(); await C.choose('panel', 'gt3', 10000); C.h.stopDemo(); await C.wait(1000); const v = C.g.view().trial; cc(C, 14); await C.wait(5000); cc(C, 0); const r = await follow(C, C.h);
        ok(v.demo === false && v.over === true && !r.on && !r.at.length && r.s > 40 && C.g.view().last.code === null, '15 Stop pressed: it stays stopped, after a BMW message too; the page is told that it is over', J([v, r])); C.stop(0); }
    { const C = await mk(); await C.choose('panel', 'gt3', 54000); const r = await follow(C, C.h), v = C.g.view().last; ok(!r.on && r.v === 0 && r.at.length === 1 && v.drive === true && logged(C, /trial: the demo drive is over at 5[67] s, [34] s left: the end/), '15 nothing comes between: over 3 s before the trial, at a standstill, no other start', J([r, v])); C.stop(0); }
    { const C = await mk(); await C.choose('panel', 'gt3', 48000); cc(C, 14); await C.wait(6000); cc(C, 0); const v = C.g.view().trial, r = await follow(C, C.h); ok(v.demo === false && !r.on && !r.at.length && r.s > 4 && C.g.view().last.code === null, '15 a message that goes with 6 s left: no drive for so little, and the page does not speak of one', J([v, r])); C.stop(0); }
    { const Page = require(path.join(SHARED, 'page.js')), P = Page.prototype ? Page : Page.Page, C = await mk({ values: { c_byMode: true, c_inComfort: 'track', c_inSport: 'track' } }), st = C.h.ctx.settings, pg = Object.create(P.prototype); await C.mode('comfort');
        pg.item = (e, k) => st.item(k); pg.get = (e, k) => st.get(k); await C.choose('panel', 'gt3', 32000); const own = C.h.driveMode, key = pg.nowKey({ id: 'cluster', hud: C.h });
        ok(own === 'sport' && key === 'inComfort', '15 32 s into a drive, which is in SPORT by then: the settings key is that of the car\'s own COMFORT', J([own, key])); C.stop(0); }
    const tell = (C, t, state, holder) => (t === 'hud' ? C.hud : C.h).clients.forEach((c) => { if (c.ready) c._event({ ev: 'target', target: t, state, holder, reason: '' }); });
    { const got = [];                                                              // the other display is on trial: a pick that can't begin leaves it alone
        for (const st of ['parked', 'loading', 'loaded', 'a later one', 'waiting', 'idle', 'acquiring']) { const C = await mk(); await C.choose('panel', 'gt3', 2000); tell(C, 'hud', st, 'none'); const r = C.g.choose('hud', 'hudLayout', 'boost'); got.push([st, r.why || 'begins', C.g.trial && C.g.trial.t]); C.stop(0); }
        ok(got.every((x) => (/^(idle|acquiring)$/.test(x[0]) ? x[1] === 'begins' && x[2] === 'hud' : x[1] === 'notready' && x[2] === 'panel')), '15 a pick for a HUD behind content nobody has named yet, or in a state not known: no trial begins, the cluster\'s goes on; on BMW\'s own it begins', J(got)); }
    for (const [t, name] of [['panel', 'gt3'], ['hud', 'boost']]) {
        const C = await mk(), h = t === 'panel' ? C.h : C.hud; await C.choose(t, name, 10000); cc(C, 14); await C.wait(1000); h.stopDemo(); await C.wait(1000); const v = C.g.view().trial; cc(C, 0); const r = await follow(C, h);
        ok(v && !v.demo && v.over && !r.on && !r.at.length && C.g.view().last.code === null, '15 ' + name + ' (' + t + '): Stop pressed while a BMW message has the drive stopped: it does not go on', J([v, r])); C.stop(0);
    }
    for (const [t, name] of [['panel', 'gt3'], ['hud', 'boost']]) {
        const C = await mk(), h = t === 'panel' ? C.h : C.hud; await C.choose(t, name, 5000); cc(C, 14); let ran = 0; for (let i = 0; i < 144; i++) { await C.wait(250); if (h.demoPlaying()) ran += 250; } const box = C.h.alerts.realNow(); cc(C, 0); await C.wait(1000); const c = h.demoPlaying(), r = await follow(C, h);
        ok(box === null && ran === 0 && c && r.on && r.v === 0, '15 ' + name + ' (' + t + '): a message the car lists for 36 s, 6 s longer than our box has it: no drive beside BMW\'s plate, it goes on once the message is gone', J([box, ran, c, r])); C.stop(0);
    }
    { const C = await mk(), two = (a, b) => C.h.alerts.cc({ numberCheckControlMessage1: a, numberCheckControlMessage2: b, numberCheckControlMessage3: 0 }); two(21, 0); await C.wait(32000); await C.choose('panel', 'gt3', 5000); const a = C.h.demoPlaying(); two(21, 14); await C.wait(3000); const b = C.h.demoPlaying(); two(21, 0); await C.wait(1000);
        const c = C.h.demoPlaying(); two(0, 0); await C.wait(1000); two(21, 0); await C.wait(14000); const d = C.h.demoPlaying(), e = C.h.alerts.realNow(); two(0, 0); await C.wait(1000);
        ok(a && !b && c && !d && e === null && C.h.demoPlaying(), '15 a message that stood there before the pick does not keep the drive away; one that comes anew does, until it is gone', J([a, b, c, d, e])); C.stop(0); }
    for (const [t, name] of [['panel', 'gt3'], ['hud', 'boost']]) {
        const C = await mk(), h = t === 'panel' ? C.h : C.hud; cc(C, 21); await C.wait(32000); await C.choose(t, name, 5000); const a = h.demoPlaying(); tell(C, t, 'waiting', 'none'); await C.wait(500); cc(C, 0); await C.wait(500); cc(C, 21); await C.wait(14000);
        tell(C, t, 'shown', 'us'); let ran = 0; for (let i = 0; i < 80; i++) { await C.wait(250); if (h.demoPlaying()) ran += 250; } const box = C.h.alerts.realNow(), on = !!C.g.trial; cc(C, 0); await C.wait(1000); const c = h.demoPlaying(), r = await follow(C, h);
        ok(a && box === null && on && ran === 0 && c && r.on && r.v === 0, '15 ' + name + ' (' + t + '): a message that stood there before the pick goes and comes back while the slot is locked: no drive beside it, it goes on once the message is gone', J([a, box, on, ran, c, r])); C.stop(0);
    }
    { const C = await mk(); await C.choose('hud', 'boost', 10000); const a = C.g.view().trial.dark; tell(C, 'hud', 'waiting', 'none'); await C.wait(700); const b = C.g.view().trial.dark; await C.wait(1300); const c = C.g.view().trial; await C.wait(5000); const d = C.g.view().trial; tell(C, 'hud', 'shown', 'us'); await C.wait(500); const e = C.g.view().trial;
        ok(a === false && b === false && c.dark === true && d.dark === true && c.left === d.left && e.dark === false && e.left < d.left, '15 a lock of the HUD\'s slot that stays: the page is told that nothing shows, the seconds stand', J([a, b, c, d, e])); C.stop(0); }
    for (const begun of [false, true]) {
        const C = await mk(); if (begun) { await C.choose('panel', 'gt3', 5000); cc(C, 14); await C.wait(1000); }
        const k = C.h.demo.hooks, o = k.drive; let once = false; k.drive = (m, f) => { if (!once) { once = true; C.g.broke('panel', 'gt3', 'throw'); } return o(m, f); };
        if (begun) cc(C, 0); else await C.choose('panel', 'gt3', 0); await C.wait(1000); const d = C.h.demoPlaying(); let fed = 0; C.h.demo.listeners.push({ fn: () => { fed++; } }); await C.wait(2000);
        ok(once && !C.g.trial && !d && fed === 0 && C.g.need('panel', 'gt3') === 'refused' && !C.errors().length, '15 a theme that fails as its drive ' + (begun ? 'goes on' : 'begins') + ': refused, no drive left without a trial, no error', J([once, !!C.g.trial, d, fed, C.errors()])); C.stop(0);
    }
};

/** What is no crash of a theme, and the crash that looks most like it. */
T[16] = async () => {
    const both = (C) => C.up() === 'track' && C.hup() === 'sport' && !Object.keys(C.g.no).length && !C.g.held('panel') && !C.g.held('hud');
    // he leaves, the car sleeps, the cluster with it: our layers are down by then, and nobody tells us that the display service went
    const sleep = async (C) => { C.eng = 0; C.state(12); await C.wait(2000); C.state(3); await C.wait(8000); C.S.dark = 1e12; C.S.fall('the car sleeps'); await C.wait(60000); };
    for (const [how, late] of [['7', 0], ['7', 1000], ['7', 4000], ['8, 10', 500], ['8, 10', 3000], ['10', 1500]]) {
        const C = await car({ display: new Named(), first: 90000 }), got = [];
        for (let day = 0; day < 2; day++) {
            await sleep(C);
            if (how === '7') C.state(7); else { if (how !== '10') { C.state(8); await C.wait(1500); } C.eng = 800; C.state(10); }
            await C.wait(late); C.S.backAt = 0; C.eng = 800; await C.wait(3000);
            if (how === '7') { C.state(8); await C.wait(500); C.state(10); }
            await C.drive(30000); got.push([C.up(), C.hup()]); await C.park(1000);
        }
        ok(both(C) && got.every((x) => J(x) === J(['track', 'sport'])) && !Object.keys(C.g.doubt).length && !C.errors().length, '16 two mornings, the display service ' + late / 1000 + ' s after the car says ' + how + ': both themes are there, nothing held or refused', J([got, C.g.view(), C.logs.filter((l) => /went away/.test(l))]));
        C.stop(0);
    }
    { // the same morning, the display service late, and a theme that takes the cluster down 1.5 s after it is seen
        const C = await car({ display: new Named(), first: 90000 }); await C.set('c_hudLayout', 'gt3', 70000); await sleep(C); C.S.heavy = { gt3: 1500 }; C.S.restarts = 0; C.S.dark = 8000;
        C.state(7); await C.wait(1000); C.S.backAt = 0; C.eng = 800; await C.wait(30000); const a = [C.S.restarts, C.up(), C.hup(), C.g.held('panel')]; await C.drive(60000);
        ok(J(a) === J([1, 'off', 'off', true]) && C.S.restarts === 1 && C.up() === 'off', '16 ... a theme that takes the cluster down as it is first seen that morning: one restart, BMW\'s own until a press', J([a, C.S.fell, C.g.view()]));
        await C.park(1000); await C.choose('panel', 'gt3', 5000); ok(C.S.restarts === 2 && C.g.need('panel', 'gt3') === 'refused', '16 ... and after his press, again: refused', J([C.S.fell, C.g.view()])); C.stop(0);
    }
    { // it takes it down before it was ever said to be shown
        const C = await car({ display: new Named(), first: 90000 }); await sleep(C); C.S.backAt = 0; await C.wait(500); C.state(7); C.eng = 800; await C.wait(250); const st = C.S.st.panel; C.S.dark = 8000; C.S.fall('at once'); await C.wait(30000);
        ok(st === 'acquiring' && C.up() === 'off' && C.g.held('panel') && C.g.held('hud'), '16 ... the display goes while our picture is only on its way: a loss', J([st, C.up(), C.g.view()])); C.stop(0);
    }
    { // nothing of ours on the HUD since he switched it off on the road; the car sleeps; in the morning it is due again before the service is there
        const C = await car({ display: new Named(), first: 90000 }); await C.set('h_hudLayout', 'off', 10000); const st = C.S.st.hud; await sleep(C); C.state(7); await C.set('h_hudLayout', 'sport', 1000); const dark = C.S.st.hud; C.S.backAt = 0; C.eng = 800; await C.wait(3000); await C.drive(30000);
        ok(st === 'idle' && dark === 'unavailable' && both(C), '16 a display that was empty before the car slept, asked for in the morning with the service late: nothing held or refused', J([st, dark, C.up(), C.hup(), C.g.view()])); C.stop(0);
    }
    // the cluster alone: a theme up for a moment and switched off, the display goes after that (no word of it: nobody has content there), and he picks it again in the dark
    for (const [on, after] of [[2000, 1000], [2000, 2500], [2000, 2900], [1000, 1500]]) {
        const C = await car({ display: new Named(), first: 90000, values: { h_on: false, h_hudLayout: 'off' } }); await C.set('c_hudLayout', 'gt3', on); await C.set('c_hudLayout', 'off', after); C.S.fall('late'); await C.wait(1500); await C.set('c_hudLayout', 'gt3', 30000);
        ok(C.up() === 'off' && C.g.need('panel', 'gt3') === 'refused' && C.S.restarts === 1, '16 a theme up for ' + on / 1000 + ' s, switched off, the cluster goes ' + after / 1000 + ' s later: refused as it is picked again', J([C.up(), C.g.view()])); C.stop(0);
    }
};

/** After a loss cluster-render closes all connections but the first app's as the display is back, and lets the apps in one at a time. */
T[17] = async () => {
    const shut = (hs) => [].concat.apply([], hs.map((h) => h.clients)).forEach((c) => { c.sock = null; c.ready = false; c.connected = false; c.emit('disconnected'); }), open = (h) => h.clients.forEach((c) => c._open());
    const turns = async (C, a, b) => { shut([C.h, C.hud]); await C.wait(a); open(C.h); await C.wait(b); open(C.hud); await C.wait(1000); };
    // the start of the engine takes the display for `dark`, the themes up for minutes: excused. It returns as the display does (left: so many ms before), which is
    // when cluster-render closes the connections
    const start = async (dark, o, left) => { const C = await car(Object.assign({ display: new Named(), first: 300000, rpm: 0 }, o)); C.S.dark = dark; C.state(8); await C.wait(1000); C.S.fall('the engine starts'); C.eng = 800; await C.wait(500); C.state(10); await C.wait(dark - (left || 0)); return C; };
    const fine = (C) => C.up() === 'track' && C.hup() === 'sport' && !Object.keys(C.g.no).length && !C.g.held('panel') && !C.g.held('hud'), look = (C) => J([C.up(), C.hup(), C.g.view(), C.logs.filter((l) => /went away/.test(l)).map((l) => l.slice(-220))]);
    for (const [dark, a, b] of [[8000, 12000, 12000], [20000, 12000, 12000], [20000, 200, 30000], [90000, 30000, 30000]]) {
        const C = await start(dark); await turns(C, a, b); await C.drive(60000);
        ok(fine(C) && !C.errors().length, '17 the engine\'s start takes the display for ' + dark / 1000 + ' s, then our connections are closed for their turn, ' + (a + b) / 1000 + ' s: both themes are back, nothing refused', look(C)); C.stop(0);
    }
    { // the car says a moment later that it had switched off
        const C = await car({ display: new Named(), first: 65000 }); C.eng = 0; await C.wait(6000); C.S.dark = 30000; C.S.fall('off'); await C.wait(3000); C.state(3); await C.wait(5000); C.state(7); C.eng = 800; while (!C.S.up) await C.wait(250); await turns(C, 5000, 5000); await C.wait(5000);
        ok(fine(C), '17 ... the same after a loss that the car explained 3 s later', look(C)); C.stop(0);
    }
    // the crash most like it: the themes back on the glass after the excused loss, and one of them takes the cluster and the renderer's process down
    for (const [back, dark] of [[500, 4000], [2000, 8000], [4000, 8000], [7000, 20000]]) {
        const C = await start(8000); await C.wait(12000); const a = fine(C), n = C.S.restarts; let first = true; C.S.heavy = { track: 1500 }; C.S.dark = dark;
        C.S.fall = function () { if (!first) return Named.prototype.fall.call(this, 'again'); first = false; this.up = false; this.backAt = Date.now() + dark; this.restarts++; shut([C.h, C.hud]); this.t = { panel: null, hud: null }; this.st = { panel: 'idle', hud: 'idle' }; setTimeout(() => { open(C.h); open(C.hud); }, back); };
        C.S.fall(); await C.wait(120000);
        ok(a && C.S.restarts - n === 1 && C.up() === 'off' && C.g.need('panel', 'track') === 'refused', '17 cluster and renderer go together within the two minutes, the renderer back after ' + back / 1000 + ' s, the display after ' + dark / 1000 + ' s: refused at once, no second restart', J([a, C.S.restarts - n, look(C)])); C.stop(0);
    }
    { // a doubt is a verdict too: held, he presses in the dark, and the connections close as the display is back
        const C = await car({ display: new Named(), first: 90000 }); await C.set('c_hudLayout', 'gt3', 20000); C.S.dark = 30000; C.state(8); await C.wait(1000); C.S.fall('x'); C.state(10); await C.wait(15000); const h = C.g.side.panel.hold; await C.choose('panel', 'gt3', 14500); const up = C.up(); await turns(C, 3000, 100);
        ok(h && h.why === 'lost' && h.code === 'car' && up === 'gt3' && C.up() === 'off' && C.g.need('panel', 'gt3') === 'refused', '17 a loss that left a doubt excuses nothing either, the same theme pressed again', J([h, up, look(C)])); C.stop(0); }
    { // the crash like it: the renderer goes under the theme that has just come back, and goes again
        const C = await start(20000); await turns(C, 3000, 100); await C.wait(5000); const a = fine(C); await C.render(2000); ok(a && C.up() === 'off' && C.hup() === 'off' && C.g.need('panel', 'track') === 'refused' && C.g.need('hud', 'sport') === 'refused', '17 the renderer goes once more within the two minutes: that is no turn, refused', look(C)); C.stop(0);
    }
    { const C = await start(20000); C.S.heavy = { track: 1500 }; C.S.dark = 8000; await turns(C, 3000, 100); await C.wait(60000); ok(C.S.restarts === 2 && C.up() === 'off' && C.hup() === 'off' && C.g.need('panel', 'track') === 'refused', '17 the cluster goes under the theme as it is back from its turn: refused', J([C.S.fell, look(C)])); C.stop(0); }
    { const C = await start(20000, { lever: 'P' }, 3000); await C.set('c_hudLayout', 'gt3', 3000); await turns(C, 3000, 100); ok(C.up() === 'off' && C.g.need('panel', 'gt3') === 'refused' && C.g.need('hud', 'sport') === null && C.hup() === 'sport', '17 another theme picked since the loss, the connections close 3 s later: that one is refused, the one from before is not', look(C)); C.stop(0); }
    { const C = await start(20000, { lever: 'P' }); await C.choose('panel', 'mview', 3000); const tr = C.g.trialName('panel'); await turns(C, 3000, 100); ok(tr === 'mview' && C.g.need('panel', 'mview') === 'refused' && C.up() === 'off', '17 one on trial has no excuse here either', look(C)); C.stop(0); }
    { const C = await start(20000); await C.wait(101000); await C.set('h_hudLayout', 'daily', 0); await C.set('h_hudLayout', 'sport', 0); await C.set('c_hudLayout', 'gt3', 0); await C.set('c_hudLayout', 'track', 2000); await turns(C, 3000, 100); ok(C.g.need('panel', 'track') === 'refused' && C.g.need('hud', 'sport') === 'refused', '17 over two minutes after the loss the renderer going is what it was before', look(C)); C.stop(0); }
    { // a loss with a verdict excuses nothing
        const C = await car({ display: new Named(), first: 90000, lever: 'D', kmh: 60 }); C.S.fall('x'); await C.wait(10000); await C.park(2000); await C.set('c_hudLayout', 'gt3', 3000); const up = C.up(); await turns(C, 3000, 100); ok(up === 'gt3' && C.up() === 'off' && C.g.need('panel', 'gt3') === 'refused', '17 after a loss with a verdict nothing is excused', J([up, look(C)])); C.stop(0); }
    // one engine's connections closed alone under a theme 20 s old, and in those seconds the head unit takes the picture and the display
    for (const [side, taken, away] of [['hud', true, 12000], ['panel', true, 12000], ['hud', true, 2000], ['hud', false, 12000]]) {
        const C = await car({ display: new Named(), first: 90000 }), h = side === 'hud' ? C.hud : C.h, far = side === 'hud' ? 'panel' : 'hud', key = side === 'hud' ? 'h_hudLayout' : 'c_hudLayout', due = side === 'hud' ? 'sport' : 'track', up = () => (side === 'hud' ? C.hup() : C.up());
        await C.set(key, side === 'hud' ? 'daily' : 'gt3', 70000); await C.set(key, due, 20000); shut([h]); C.S.st[side] = 'idle'; await C.wait(3000);
        if (taken) { C.S.st[far] = 'waiting'; C.S.tell(far, 'waiting', 'taken: by another'); await C.wait(250); } C.S.fall('head unit'); await C.wait(away); const early = (open(h), await C.wait(250), up()); await C.wait(60000);
        const what = '17 the ' + (side === 'hud' ? 'HUD' : 'cluster') + '\'s connections closed alone, and the display goes meanwhile, ';
        if (taken) ok(fine(C) && (away > 10000 || early === 'off'), what + 'the picture taken first, back after ' + away / 1000 + ' s: both themes are up again by themselves, not before ten seconds', J([early, look(C)]));
        else { const a = up(), no = C.g.need(side, due), far1 = C.g.need(far, far === 'hud' ? 'sport' : 'track'); await C.park(1000); C.S.heavy = {}; await C.choose(side, due, 65000); ok(a === 'off' && no === 'refused' && up() === due && C.g.need(side, due) === null, what + 'nothing taken before: refused, and a trial in P brings it back', J([a, no, far1, look(C)])); }
        C.stop(0);
    }
};

/** The head unit asleep: its steady clock stands, /proc/uptime goes on. */
T[18] = async () => {
    const H = 3600000, t0 = process.hrtime()[0];
    const slept = async (o) => { const f = Object.create(fs), z = { ms: 0 }; f.readFileSync = (p, ...a) => (p === '/proc/uptime' ? (process.hrtime()[0] - t0 + 500 + z.ms / 1000).toFixed(2) + ' 0.00\n' : fs.readFileSync(p, ...a)); const C = await car(Object.assign({ fs: f, display: new Named(), first: 90000 }, o)); C.z = z; return C; };
    const night = async (C, ms) => { C.eng = 0; C.state(12); await C.wait(2000); C.state(3); await C.wait(8000); C.z.ms += ms; await C.wait(1000); C.state(7); C.eng = 800; await C.wait(2000); };
    for (const [ms, awake, bad] of [[9 * H, 180000, false], [600000, 70000, false], [180000, 180000, true], [9 * H, 5000, true]]) {
        const C = await slept(); await C.render(2000); const a = C.up(); await C.wait(60000); await night(C, ms); const b = C.up(); await C.wait(awake); await C.render(2000);
        ok(a === 'track' && b === 'track' && (bad ? C.up() === 'off' && C.g.need('panel', 'track') === 'refused' && C.g.need('hud', 'sport') === 'refused' : C.up() === 'track' && C.hup() === 'sport' && !Object.keys(C.g.no).length) && !C.errors().length,
            '18 the renderer goes once, the head unit sleeps for ' + ms / 60000 + ' min, it goes again ' + awake / 1000 + ' s after the switch-on: ' + (!bad ? 'not twice in ten minutes' : awake < 60000 ? 'under a theme just put up, refused' : 'twice in ten minutes, refused'), J([a, b, C.up(), C.g.view(), C.logs.filter((l) => /went away/.test(l)).map((l) => l.slice(-160))])); C.stop(0);
    }
    { const C = await slept(), now = Date.now; await C.render(2000); await C.wait(60000); Date.now = () => now() + 9 * H; await C.wait(120000); await C.render(2000); Date.now = now; ok(C.up() === 'off' && C.g.need('panel', 'track') === 'refused', '18 the clock set nine hours on is no sleep: twice in ten minutes, refused', J([C.up(), C.g.view()])); C.stop(0); }
    { // the display goes as he switches off, which is excused; the renderer goes in the morning, two minutes of the steady clock not over
        const C = await slept(); C.eng = 0; await C.wait(6000); C.S.fall('off'); await C.wait(500); await night(C, 9 * H); const a = C.up(); await C.wait(5000); await C.render(2000); ok(a === 'track' && C.up() === 'off' && C.g.need('panel', 'track') === 'refused', '18 a loss excused last night does not excuse the renderer that goes in the morning', J([a, C.up(), C.g.view(), C.logs.filter((l) => /went away|a moment/.test(l)).map((l) => l.slice(-160))])); C.stop(0); }
};

T[19] = async () => {
    const mk = () => { const f = Object.create(fs), st = { on: false }; ['open', 'write', 'mkdir'].forEach((k) => { f[k + 'Sync'] = (...a) => { if (st.on && (k !== 'open' || !/^r$|^undefined$/.test(String(a[1])))) throw Object.assign(new Error('no space'), { code: 'ENOSPC' }); return fs[k + 'Sync'](...a); }; }); f.full = st; return f; };
    const watch = (C) => { const out = []; [C.h, C.hud].forEach((h) => { const d = h._takeDown; h._takeDown = function () { if (this.widgets.size) out.push(this.target + ' ' + this.activeName); return d.call(this); }; }); return out; };
    { const f = mk(), C = await car({ fs: f, display: new Named(), first: 20000, values: { c_hudLayout: 'gt3' } }), downs = watch(C); await C.drive(20000); f.full.on = true; await C.wait(45000); const un = C.g.unsaved; f.full.on = false; await C.wait(60000);
        ok(un && !C.g.unsaved && C.up() === 'gt3' && C.hup() === 'sport' && !downs.length && C.state0().ok['panel:gt3'] && !C.errors().length, '19 room on the card again, at 60 km/h: written, and neither display is taken down for it', J([un, C.g.unsaved, downs, C.state0()])); C.stop(0); }
    { // the HUD waits for room, the cluster does not
        const f = mk(); let C = await car({ fs: f, display: new Named(), first: 65000 }); f.full.on = true; await C.set('h_hudLayout', 'daily', 3000); await C.drive(1000); const downs = watch(C), a = [C.up(), C.hup(), C.g.need('hud', 'daily')]; f.full.on = false; await C.wait(35000);
        ok(a[0] === 'track' && a[1] !== 'daily' && a[2] === 'full' && C.up() === 'track' && C.hup() === 'daily' && downs.indexOf('panel track') < 0, '19 ... a HUD theme that had to wait for room is up then, the cluster is left alone', J([a, C.up(), C.hup(), downs])); C.stop(0); }
    { // the display goes while the card is full
        const f = mk(), C = await car({ fs: f, display: new Named(), first: 65000, lever: 'D', kmh: 60 }); await C.set('c_hudLayout', 'gt3', 200); f.full.on = true; C.S.fall('x'); await C.wait(20000); const a = C.up(); f.full.on = false; await C.wait(60000);
        ok(a === 'off' && C.up() === 'off' && C.hup() === 'off' && C.S.restarts === 1 && C.state0().no['panel:gt3'] && C.files().join() === 'state.json', '19 ... the display went under a theme while the card was full: refused still, and written down', J([a, C.up(), C.state0(), C.files()])); C.stop(0); }
    { // up since the card was full, without its mark: the mark is made up for, and the app that dies with the display under it says so
        const f = mk(); let C = await car({ fs: f, display: new Named(), first: 65000, lever: 'D', kmh: 60 }); f.full.on = true; C = await again(C, 0, { fs: f, lever: 'D', kmh: 60, first: 8000 }); C.g._save(); const a = [C.up(), C.files().join()]; f.full.on = false; await C.wait(34000); const b = C.files().join();
        C.S.status = 'loss guard: cat_clusters: 1 strike(s) of 2'; C = await again(C, undefined, { lever: 'D', kmh: 60 }); await C.wait(20000);
        ok(a[0] === 'track' && a[1] === 'state.json' && b === 'state.json,up.json' && C.up() === 'off' && C.g.need('panel', 'track') === 'refused', '19 ... a theme put up while the card was full has its mark once there is room: the app dies with the display, refused at the start', J([a, b, C.up(), C.g.view()])); C.stop(0); }
};

T[20] = async () => {
    const refs = (C, t) => (t === 'hud' ? C.hud : C.h)._layerRefs(), refuse = (x) => x.c._event({ ev: 'error', op: 'layer', ref: x.ref, reason: 'too many layers' });
    const tab = { panel: TABLE.panel, hud: Object.assign({}, TABLE.hud, { boost: [TABLE.hud.boost[0], 0] }) };
    for (const [t, name, how] of [['panel', 'mview', 'all'], ['panel', 'mview', 'one'], ['panel', 'mview', 'the last, at second 40'], ['hud', 'boost', 'one']]) {
        const C = await car({ table: tab, display: new Named(), first: 3000 }), key = t === 'hud' ? 'h_hudLayout' : 'c_hudLayout', was = C.store.get(key); await C.choose(t, name, /40/.test(how) ? 40000 : 0); const all = refs(C, t);
        (how === 'all' ? all : how === 'one' ? all.slice(0, 1) : all.slice(-1)).forEach(refuse); await C.wait(1000); const tr = C.g.trial, last = C.g.last; await C.wait(130000);
        ok(all.length > 1 && !tr && last.code === 'draw' && C.g.need(t, name) === 'refused' && C.store.get(key) === was && C.up() === 'track' && C.hup() === 'sport' && !C.g.held(t) && !C.logs.some((l) => /is passed/.test(l)), '20 ' + name + ' on trial (' + t + '), refused by cluster-render: ' + how + ' of its layers: not passed, the theme from before is up', J([all.length, last, C.up(), C.hup(), C.g.view()])); ok(!C.errors().filter((l) => !/ broke: /.test(l)).length, '20 ... no other error in the log', J(C.errors())); C.stop(0);
    }
    { const C = await car({ table: tab, display: new Named(), first: 65000, lever: 'D', kmh: 60 }); refuse(refs(C, 'panel').slice(-1)[0]); await C.wait(5000); ok(C.up() === 'track' && C.g.need('panel', 'track') === null && !C.g.held('panel'), '20 a small layer of a theme that is no trial: it stays, as before', J([C.up(), C.g.view()])); C.stop(0); }
    { const C = await car({ table: tab, display: new Named(), first: 65000 }); await C.choose('panel', 'mview', 1500); refuse(refs(C, 'panel')[0]); await C.wait(1000); const a = C.up(); C.S.fall('mview'); await C.wait(30000);
        ok(a === 'track' && C.up() === 'off' && C.hup() === 'off' && C.g.held('panel') && C.g.held('hud') && C.g.need('panel', 'mview') === 'refused' && C.g.need('panel', 'track') === null && C.logs.some((l) => /went away.*; refused: panel mview$/.test(l)), '20 a layer refused, and the display goes a second after that trial came down: a loss, by the theme that was tried', J([a, C.up(), C.g.view(), C.logs.filter((l) => /went away/.test(l))])); C.stop(0); }
};

/** Every row in a process of its own, four at a time. */
function all() {
    const left = Object.keys(T), t0 = realTimers.now(); let bad = 0, n = 0, on = 0;
    const next = () => {
        while (on < 4 && left.length) {
            const row = left.shift(); on++;
            require('child_process').execFile(process.execPath, [__filename, '--only=' + row].concat(VERBOSE ? ['--verbose'] : []), { maxBuffer: 1 << 24 }, (e, so, se) => {
                const m = /^(?:FAILED|passed) (\d+) of (\d+)/m.exec(so);
                on--; if (e || !m) bad++; if (m) { passed += +m[1]; n += +m[2]; }
                console.log(String(so).replace(/^ok   nothing thrown in a timer\n/m, '').replace(/^(FAILED|passed) .*\n/m, '').trim() + (e && se ? '\n' + se : ''));
                next();
            });
        }
        if (!on && !left.length) { console.log((bad ? 'FAILED ' : 'passed ') + passed + ' of ' + n + ', ' + ((realTimers.now() - t0) / 1000).toFixed(1) + ' s'); process.exit(bad ? 1 : 0); }
    };
    next();
}

if (!ONLY) all(); else (async () => {
    const rows = Object.keys(T).filter((n) => !ONLY || ONLY.split(',').indexOf(n) >= 0), t0 = clock.realNow();
    for (const n of rows) { const t = clock.realNow(); try { await T[n](); } catch (e) { ok(false, n + ' threw', e && e.stack); } if (VERBOSE) console.log('     row ' + n + ': ' + (clock.realNow() - t) + ' ms'); }
    ok(!clock.thrown.length, 'nothing thrown in a timer', clock.thrown[0]);
    console.log((failed ? 'FAILED ' : 'passed ') + passed + ' of ' + (passed + failed) + ', ' + ((clock.realNow() - t0) / 1000).toFixed(1) + ' s');
    process.exit(failed ? 1 : 0);
})();
