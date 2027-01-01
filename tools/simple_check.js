'use strict';
/**
 * simple_check.js - the simple page (shared/page_simple.js, 0.47.0) driven by the controller alone: the real page over the real engines of the cluster
 * and the HUD (tools/dash_engine.js), the real guard (shared/theme_guard.js) and the kit's real display.js.
 *
 *   node tools/simple_check.js [--root=another tree] [--verbose] [--only=15,20: these parts alone]
 *
 *   1  the kit: a page names its place, hears of a move, takes a push; a list only a finger scrolls; nothing of it for a page that asks for none
 *   2  an image drawn after a quad reaches the renderer (kit/runtime/renderd.js nativeOps)
 *   3  looking writes nothing: every view opened and left, every row looked at
 *   4  every row is reached and left again by the controller, back on the row it came from; no text is cut, no word is without its Russian
 *   5  a press writes the keys it should and no other; the display is drawn anew once
 *   6  the safe path: refused on the road, the same question and trial in P as on the former page; the keys only once it is passed
 *   7  «Как раньше»: the former page and back
 *   8  no picture and no timer is left when it is hidden; fifty times
 *   9  «HUD», «Карта телефона», «Камеры», «Тонкая настройка»: every row and choice by the controller, by a finger, what each press writes or sends
 *   10 the files of a made-up 0.45.2 install, byte for byte, after every view was opened and every place stood on (the kit's own Settings)
 *   11 what is hidden: app.json's flags against the views' rows and the pick, the values kept, every changed one listed with its words
 *   13 the presses of the first review: SPORT INDIVIDUAL, a trial over a display that is off, a knob pressed twice, the same setting of both displays, the
 *      chosen theme of a mode, a calibration left, a finger and then the knob, a lost map
 *   14 what the page says and shows: «now» only for what is drawn, the reason in the line of state, Track with its map, the words in Russian, small pictures
 *   15 what a row says it sets is what gets set, from every place that leads to a pick: the line of state (a theme on trial, taken off, not proved, a loss),
 *      «Темы сняты» and its three buttons, a trial broken off and tried again, «Приборы», a mode's own list, after «Как раньше», the HUD's list; the hidden
 *      setting of SPORT INDIVIDUAL is written only where it is named; a refusal is not closed unread; a mode set under the question is kept
 *   16 his own dashboards (a real user_dash.js): each has its row; the chosen one comes back after a loss, a new one through its trial, a refused one says why
 *   17 the cameras given to Cat Link and taken back: the card is true each time, nothing of them is set while they are given, nor by a row drawn before
 *   18 a pick for one drive mode while its display is switched off: the question (or the trial's) says that every mode comes on; for all of them none is asked
 *   19 the page's own pictures: nothing of the picture under them shows through, and their colours are the display's
 *   20 a question does what it said: each one with the drive mode, the themes' switch, another mode's theme, a trial, Cat Link's role or the car changed while it is up
 *   21 the language of the labels (0.46.0): its row, and each picture, large and small, in the words that the engines will draw (hud_words.js on)
 *   22 the phone's map: «So it is now», and a map in the picture, only where it is seen; else the former page's line of it (no window in the theme, no map from the
 *      phone, no route), on the card and in the list, in both languages
 *   12 the ceiling of the new page: 7 views, 19 settings and Maps on cluster's 2
 * One line a check, exit 1 on any failure. Virtual clock; made-up values. Plain Node 8.
 */
const path = require('path');
const ARG = (process.argv.find((a) => /^--root=/.test(a)) || '').slice(7), VERBOSE = process.argv.indexOf('--verbose') >= 0;
const DE = require('./dash_engine')(ARG ? path.resolve(ARG) : undefined);
const { clock, engine, SHARED, ROOT } = DE, KIT = path.join(ROOT, 'kit', 'runtime'), J = JSON.stringify;
const Module = require('module'), fs = require('fs');
let failed = 0, passed = 0;
function ok(cond, what, why) { if (cond) { passed++; console.log('ok   ' + what + (VERBOSE && why ? ': ' + why : '')); } else { failed++; console.log('FAIL ' + what + (why !== undefined ? ': ' + String(why).slice(0, 700) : '')); } return !!cond; }
const ONLY = (process.argv.find((a) => /^--only=/.test(a)) || '').slice(7).split(',').filter(Boolean);
// (the worlds of the part before stop ticking: with a hundred of them every step took ten times as long)
async function part(name, fn) { if (ONLY.length && ONLY.indexOf(name.split(/[ ,]/)[0]) < 0) return; clock.clearAll(); try { await fn(); } catch (e) { ok(false, name, e && e.stack || e); } }

const V2 = 'de.bmw.infotainment.vehicle.Vehicle2', CDS = 'de.bmw.infotainment.vehicle.CDS';
const kitReq = (f) => require(path.join(KIT, f));
const { Display } = kitReq('display'), { Recorder } = kitReq('record');
kitReq('i18n').forceLanguage('ru');
const PT = require(path.join(SHARED, 'page_text.js'));
require(path.join(SHARED, 'simple_text.js'));          // its words are there from here on

/** The kit's display with the screen its own (as with the car's renderer and touch), without a renderer. */
function screen() {
    const comps = {}, closed = [], ticks = [], ev = new (require('events'))();
    const ui = { rhmi: { getByName: (n) => comps[n] || (comps[n] = Object.assign(new (require('events'))(), { name: n })) }, onVisible() {}, onFocus() {}, isVisible: () => true, close: (n) => { closed.push(n); return Promise.resolve(); } };
    const errors = [], log = { info() {}, warn() {}, debug() {}, error(...a) { errors.push(a.map((x) => (x && x.stack) || x).join(' ')); } };
    const d = new Display(ui, log, { id: 't', title: 'T', screens: [{ name: 'MAIN', kind: 'canvas', buttons: [] }] }, { get: (k) => (k === 'renderer' ? 'software' : undefined), onChange() {} }, () => ({}));
    d.own = () => true; d.place = { full: true, scale: 1.165, ox: 70, oy: 51, x: 0, y: 0, w: 1920, h: 720, extra: 49 }; d._repaint = () => {};
    let k = 0;
    const send = (push, tilt) => d._ccu({ frontRotaryEncoderOperation: k & 0xffff, frontRotaryEncoderPushButton: push, frontRotaryEncoderDeflection: tilt });
    send(0, 0);
    // the deflection's numbers by what display.js makes of them
    const src = fs.readFileSync(path.join(KIT, 'display.js'), 'utf8'), m = /const TILT = (\{[^}]*\})/.exec(src), TILT = m ? new Function('return ' + m[1])() : {};
    const numOf = (dir) => Number(Object.keys(TILT).find((n) => TILT[n] === dir));
    return { d, closed, errors, ticks, ev, turn: (n) => { k += n; send(0, 0); }, press: () => { send(1, 0); send(0, 0); }, push: (dir) => { send(0, numOf(dir)); send(0, 0); } };
}

/** Engines, guard, page, controller. */
process.setMaxListeners(99);
async function world(o) {
    o = o || {};
    const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'simple_check-')), logs = [], log = {};
    ['info', 'warn', 'error', 'debug'].forEach((l) => { log[l] = (...a) => logs.push(l + ' ' + a.map((x) => (x && x.stack) || x).join(' ')); });
    process.on('exit', () => { const rm = (p) => { try { if (fs.lstatSync(p).isDirectory()) { fs.readdirSync(p).forEach((f) => rm(path.join(p, f))); fs.rmdirSync(p); } else fs.unlinkSync(p); } catch (e) { /* gone */ } }; rm(dir); });
    const Guard = require(path.join(SHARED, 'theme_guard.js')), T = require(path.join(SHARED, 'theme_load.js')), table = { panel: {}, hud: {} }, fresh = ['sport', 'rally'];
    ['panel', 'hud'].forEach((t) => Object.keys(T[t]).forEach((n) => { table[t][n] = [T[t][n][0], (t === 'panel' ? fresh : ['retro']).indexOf(n) >= 0 ? 0 : 1]; }));
    const g = new Guard({ dataDir: dir, version: '0.47.0', log, table, sig: () => 'r1' });
    g.open();
    const values = Object.assign({ c_hudLayout: 'track', c_byMode: true, c_inComfort: 'track', c_inSport: 'track', c_inEco: 'track', h_hudLayout: 'daily', h_byMode: false, uiLanguage: 'ru', tankLitres: 50, c_nightDim: 'off' }, o.values);
    const A = await engine({ values, guard: g, store: o.store, dash: o.dash }), B = await engine({ hud: true, store: A.store, guard: g }), E = [A, B];
    if (o.dash) o.dash.attach(A.h);
    const Page = require(path.join(SHARED, 'page.js')), S = screen(), W = { A, B, g, S, logs, dir, store: A.store, writes: [], builds: 0, cuts: [] };
    W.store.onChange((k) => W.writes.push(k));
    const rb = A.h._rebuild; A.h._rebuild = function () { W.builds++; return rb.apply(this, arguments); };
    const st = { panel: 'idle', hud: 'idle' };
    const step = () => E.forEach((e, i) => { const t = i ? 'hud' : 'panel', h = e.h, on = h._layerRefs().some((r) => r.c.ready), now = on ? (st[t] === 'idle' ? 'acquiring' : 'shown') : 'idle'; if (now !== st[t]) { st[t] = now; h.clients.forEach((c) => { if (c.ready) c._event({ ev: 'target', target: t, state: now, reason: '' }); }); } });
    W.lever = 'P'; W.kmh = 0; W.rpm = 800;
    W.wait = async (ms) => { for (let t = 0; t < ms; t += 250) { E.forEach((e) => { e.h.demo.real.live.stage = W.lever; e.signals.feed(V2, 'statusCarSpeed2', { speedVehicleCentreOfGravity: Math.round(W.kmh / 0.015625) }); e.signals.feed(CDS, 'statusEngineSpeed2', { actualValueRPMEngineCrankshaft: W.rpm }); }); step(); await clock.tick(250); W.draw(); } };
    W.mode = async (m) => { E.forEach((e) => { e.h.driveMode = m; if (e.h._layoutName() !== e.h.activeName) e.h._rebuild(); }); await W.wait(500); };
    let loop = () => {}, due = false, seen = [];
    const ctx = { settings: A.store, log, dataDir: dir, spec: { version: '0.47.0' }, signals: A.signals, display: S.d, theme: () => ({}),
        ui: { image: (n, cv) => { S.d.pageTargets = cv.targets; S.d.pageScroll = cv.scroll && typeof cv.scroll === 'object' ? cv.scroll : !!cv.scroll; W.cv = cv; return Promise.resolve(); }, onVisible: (fn) => seen.push(fn), isVisible: () => true },
        canvas: (w, h) => { const r = W.rec || (W.rec = new Recorder(w, h, { textScale: 1.165 })); r.reset(); r.chrome = { tabs: null }; r.own = true; r.extra = 49; r.place = S.d.place; return r; },
        loop: (n, f, fn) => { loop = fn; return { kick: () => { due = true; }, stop() {} }; }, hideButton() {}, openSettings() {}, onLayout() {},
        onTap: (fn) => { S.d.onTap = fn; }, onBack: (fn) => { S.d.onBack = fn; }, onScroll: (fn) => { S.d.onScroll = fn; }, onFocus: (fn) => { S.d.onFocus = fn; }, onPush: (fn) => { S.d.onPush = fn; } };
    if (S.d.nameFocus) ctx.focus = (k) => S.d.nameFocus(k);
    const p = W.p = new Page(ctx, [{ id: 'cluster', name: 'Cluster', hud: A.h, settings: A.h.ctx.settings }, { id: 'hud', name: 'HUD', hud: B.h, settings: B.h.ctx.settings }], { woc: o.woc || null });
    p.guard = g; p.simple = o.simple !== false; if (o.dash) p.dash = o.dash; if (o.link) { p.link = o.link(A.store); p.cams = o.link.cams(p.link, A.store); }
    W.draw = () => { due = false; loop(); if (due) { due = false; loop(); } if (p.cuts) W.cuts.push(p.top().v + ': ' + p.cutList.join(' | ')); };
    p.start();
    W.draw();
    S.d.tickHandlers.push(() => W.draw());
    W.at = () => S.d.focusKey && S.d.focusKey.slice(4);
    W.turn = (n) => { for (let i = 0; i < Math.abs(n); i++) { S.turn(n > 0 ? 1 : -1); W.draw(); } };
    W.press = async (ms) => { S.press(); await clock.tick(1); W.draw(); if (ms) await W.wait(ms); };
    W.push = (d) => { S.push(d); W.draw(); };
    /** Turn to row k, from wherever the controller is. */
    W.to = (k) => { W.turn(-60); for (let i = 0; i < 60 && W.at() !== k; i++) W.turn(1); if (W.at() !== k) throw new Error('no way to ' + k + ', at ' + W.at()); };
    W.vis = async (on) => { p.seen = on; seen.forEach((fn) => fn('MAIN', on)); W.draw(); await clock.tick(5); };
    /** A target run as it is drawn, wherever the controller is. */
    W.hit1 = async (k) => { const t = W.cv.targets.find((q) => q.key === k); if (!t) throw new Error('no target ' + k); t.run(); await clock.tick(1); W.draw(); };
    W.none = () => { W.writes.length = 0; W.builds = 0; };
    W.keys = () => W.writes.slice().sort().join(' ');
    await W.wait(1500);
    return W;
}

/** The kit's own Settings (its text, as kit/tools/test_settings.js takes it) on a file in dir. */
function diskStore(dir, schema) {
    const src = fs.readFileSync(path.join(KIT, 'mgu.js'), 'utf8'), at = src.indexOf('class Settings {'), text = src.slice(at, src.indexOf('\n}\n', at) + 3), log = { info() {}, warn() {}, error() {} };
    const S = new Function('fs', 'path', 'DATA_DIR', 'log', 'require', text + '\nreturn Settings;')(fs, path, dir, log, kitReq);
    return new S(schema);
}
/** Maps on cluster's link: the real woc_ctl.js rules and lines over a status of ours, no socket. st: { cluster, hud, when, why, lost, state, hosted, hudWhy, hudState } */
function fakeWoc(st) {
    const Woc = require(path.join(SHARED, 'woc_ctl.js')), w = Object.create((Woc.WocCtl || Woc).prototype);
    const status = () => (st.none ? null : { state: st.state || 'showing', hosted: st.hosted !== false, reason: st.lost ? 'stream lost' : '', map: { cluster: st.cluster, hud: st.hud, hud_why: st.lost ? 'stream_lost' : st.hudWhy || '', hud_map_when: st.when }, hud: { state: st.hudState || 'active' } });
    const own = { sent: [], wants: [], counts: { sent: [] }, log: { info() {}, warn() {} }, ps: null, rs: null, W: status, shown: (k) => { const m = status() && status().map, v = m ? m[k] : undefined; return v === undefined ? null : v; },
        can: () => (st.why ? { ok: false, why: st.why } : { ok: true }), _write: (which, l) => { l.forEach((x) => own.sent.push(which + ' ' + x.trim())); return true; }, _ask: (k, v) => { if (k === 'hud_map_when') st.when = v; else st[k] = v; },
        _setMsg() {}, _changed() {}, listen() {}, want: (x) => own.wants.push(x), peek() {}, marker: () => null, installed: () => !st.none };
    Object.keys(own).forEach((k) => Object.defineProperty(w, k, { value: own[k], writable: true }));
    return w;
}
const APP = JSON.parse(fs.readFileSync(path.join(ROOT, 'apps', 'cat_clusters', 'app.json'), 'utf8'));

(async () => {
    await part('1 the kit', async () => {
        const S = screen(), d = S.d, heard = [], T = (key, y, h) => ({ key, x: 20, y, w: 700, h: h === undefined ? 60 : h, run: () => heard.push('run ' + key) });
        d.pageTargets = [T('a', 100), T('b', 170), T('c', 240, 0)]; d.pageScroll = { touch: true }; d.onScroll = () => true;
        ok(d._ring().map((x) => x.k).join() === 'tgt:a,tgt:b,tgt:c', '1 a list only a finger scrolls is no place for the knob; a row out of sight is one', d._ring().map((x) => x.k).join());
        d.pageScroll = { y: 90, bar: null };
        ok(d._ring().map((x) => x.k).join() === 'scroll,tgt:a,tgt:b,tgt:c', '1 a list as before has its place', d._ring().map((x) => x.k).join());
        d.pageScroll = false;
        S.turn(1); ok(d.focusKey === 'tgt:a', '1 a page that names no place: the first turn lands on the first', d.focusKey);
        d._focus(null); d.nameFocus('b'); ok(d.focusKey === null, '1 a named place shows nothing before the controller is used', d.focusKey);
        S.turn(1); ok(d.focusKey === 'tgt:b', '1 the first turn lands on the named place', d.focusKey);
        d.onFocus = (k) => heard.push('at ' + k); S.turn(1); S.turn(1); S.turn(-1);
        ok(heard.join() === 'at c,at b', '1 the page hears of each move once', heard.join());
        d.onBack = () => { d.nameFocus('a'); return true; }; S.push('W'); ok(d.focusKey === 'tgt:a', '1 a page that closed a layer names where to go on', d.focusKey);
        d.onBack = () => true; S.push('W'); ok(d.focusKey === null, '1 one that names nothing starts over, as before', d.focusKey);
        d.nameFocus('a'); S.turn(1); const got = []; d.onPush = (dir, k) => { got.push(dir + ' ' + k); return dir === 'E'; }; S.push('E'); S.push('S');
        ok(got.join() === 'E a,S a' && d.focusKey === 'tgt:b', '1 a push goes to the page first, the kit goes on with what it leaves', got.join() + ' / ' + d.focusKey);
    });
    await part('2 quad and image', async () => {
        const { nativeOps } = kitReq('renderd'), rec = kitReq('record'), r = new Recorder(100, 100, { textScale: 1 });
        rec.setImage(77, 1, 1, Buffer.alloc(4, 255)); r.quad([[0, 0], [9, 0], [9, 9], [0, 9]], '#ffffff'); r.image(77, 1, 2, 3, 4);
        const u = nativeOps(new Uint32Array(r.words())), f = new Float32Array(u.buffer, u.byteOffset, u.length), i = u.length - 6;
        ok(f[i] === 1 && f[i + 3] === 4 && u[i + 5] === 77, '2 an image after a quad goes in the renderer\'s own layout', Array.from(u.slice(-7)).join());
    });
    const ALL = ['c_hudLayout', 'c_inComfort', 'c_inEco', 'c_inSport'].join(' ');
    await part('3, 4 looking', async () => {
        const W = await world(), before = J(W.store.values), files = () => J(fs.readdirSync(W.dir).filter((f) => f !== 'panel').sort());
        const was = files();
        W.none();
        W.turn(1);
        ok(W.at() === 'simple:cluster', '4 it opens on «Приборы»', W.at());
        const main = ['simple:cluster', 'simple:hud', 'simple:map', 'simple:cams', 'simple:more', 'simple:old'];
        W.turn(-9); const got = [W.at()]; for (let i = 0; i < 12; i++) { W.turn(1); if (got[got.length - 1] !== W.at()) got.push(W.at()); }
        ok(J(got.filter((k) => k !== 'simple:state')) === J(main), '4 the knob goes through the six rows and stops at the end', got.join());
        for (const k of main) { W.to(k); await W.press(); const v = W.p.top().v; if (v === 'simple') { ok(false, '4 ' + k + ' opens something'); continue; } for (let i = 0; i < 6 && W.p.stack.length > 1; i++) W.push('W'); ok(W.p.stack.length === 1 && W.at() === k, '4 ' + k + ' opens ' + v + ', a push left leads back to the row', W.at()); }
        // every kind of the line of state, a long one too
        const real = W.p.status.phrase, room = [];
        for (const tone of ['fault', 'news', 'task', 'demo', 'wait', 'map', 'off', 'ok']) for (const text of ['Короткая', 'Очень длинная строка о том, что случилось на приборах и на HUD, целиком не войдёт']) {
            W.p.status.phrase = () => ({ tone, text: tone === 'ok' || tone === 'off' ? 'Короткая' : text, run: () => {} }); W.draw(); W.turn(-9);
            room.push(tone + (W.cv.targets.some((t) => t.key === 'simple:state') ? '+' : '-'));
        }
        W.p.status.phrase = real; W.draw();
        ok(room.filter((x, i) => i % 2).join() === 'fault+,news+,task+,demo+,wait+,map+,off-,ok-', '4 the line of state: a place of its own when there is something to say', room.join());
        // the cameras' card: at work, or why not (the former page's own line)
        const line = W.p.camsPage.cardLine, tx = W.p.tx, foot = [];
        for (const [tone, text] of [['green', 'on'], ['grey', 'on after pairing with the server'], ['amber', 'no camera base']]) {
            W.p.camsPage.cardLine = () => ({ tone, text }); const said = []; W.p.tx = function (cv, t) { said.push(t); return tx.apply(this, arguments); };
            W.to('simple:cams'); W.draw(); foot.push(said.indexOf('On ' + text.slice(3)) >= 0 || said.indexOf('No camera base') >= 0 ? 'why' : said.indexOf(PT.L('So it is now')) >= 0 ? 'now' : '?');
        }
        W.p.camsPage.cardLine = line; W.p.tx = tx;
        ok(foot.join() === 'now,why,why', '4 the cameras\' card says «now» only while they work, else why not', foot.join());
        W.to('simple:cluster'); W.push('E');
        ok(W.at() === 'simpleThemes:track' && W.p.top().v === 'simpleThemes', '4 a push right opens; «Приборы» opens on the chosen theme', W.at());
        W.turn(-40); ok(W.at() === 'simpleThemes:back', '4 its first place is «Назад»', W.at());
        const rows = []; for (let i = 0; i < 30; i++) { W.turn(1); const k = W.at(); if (rows.indexOf(k) < 0) { rows.push(k); const t = W.cv.targets.find((q) => q.key === k); if (!t || !(t.h > 50)) ok(false, '4 ' + k + ' is brought into view', J(t)); } }
        ok(rows.length === 17 && rows[0] === 'simpleThemes:modes', '4 «По режимам езды» and 16 themes', rows.length + ' ' + rows.join());
        W.push('W'); ok(W.at() === 'simple:cluster', '4 a push left closes it', W.at());
        await W.press(); W.to('simpleThemes:modes'); await W.press();
        ['byMode', 'inComfort', 'inSport', 'inEco', 'modeLook'].forEach((k) => W.to('simpleModes:' + k));
        W.to('simpleModes:inSport'); await W.press();
        ok(W.p.top().set === 'inSport' && W.at() === 'simpleThemes:inSport:track', '4 a mode\'s own list opens on its theme', W.at());
        W.turn(40); W.push('W'); ok(W.at() === 'simpleModes:inSport', '4 and leads back to the mode', W.at());
        W.push('W'); W.push('W');
        ok(W.at() === 'simple:cluster', '4 and to the main view', W.at());
        W.push('W'); ok(W.S.closed.join() === 'MAIN', '4 a push left there closes the app, as before', W.S.closed.join());
        ok(!W.writes.length && J(W.store.values) === before && files() === was, '3 nothing was written by looking', W.keys());
        ok(!W.cuts.length, '4 no text is cut', W.cuts.slice(0, 5).join(' // '));
        ok(!PT.missing().length, '4 every word has its Russian', PT.missing().join(' | '));
        ok(!W.S.errors.length && !W.logs.some((l) => /^error/.test(l)) && !clock.thrown.length, '4 no error', W.S.errors.concat(W.logs.filter((l) => /^error/.test(l)), clock.thrown).slice(0, 2).join(' // '));
    });
    await part('5 presses', async () => {
        const W = await world(), themes = async (k) => { W.to('simple:cluster'); await W.press(); W.to('simpleThemes:' + k); W.none(); await W.press(1000); }, home = () => { for (let i = 0; i < 6 && W.p.stack.length > 1; i++) W.push('W'); };
        W.turn(1); await W.mode('comfort');
        await themes('gt3');
        ok(W.keys() === ALL && ALL.split(' ').every((k) => W.store.get(k) === 'gt3'), '5 modes alike: a proved theme sets all of them', W.keys());
        ok(W.builds === 1 && W.A.h.activeName === 'gt3', '5 the cluster is drawn anew once for it', W.builds + ' ' + W.A.h.activeName);
        ok(W.at() === 'simpleThemes:gt3', '5 the controller stays on the row', W.at());
        W.none(); await W.press(500); ok(!W.writes.length, '5 the chosen one pressed again writes nothing', W.keys());
        home(); await themes('off');
        ok(W.keys() === 'c_on' && W.store.get('c_on') === false && W.store.get('c_hudLayout') === 'gt3', '5 «Как с завода» for all: c_on alone, the theme is kept', W.keys());
        W.none(); await W.press(500); ok(!W.writes.length, '5 pressed again: nothing', W.keys());
        W.to('simpleThemes:gt3'); W.none(); await W.press(1000);
        ok(W.keys() === 'c_on' && W.store.get('c_on') === true, '5 the kept theme pressed: c_on alone', W.keys());
        // one mode
        W.to('simpleThemes:modes'); await W.press(); W.to('simpleModes:inSport'); await W.press(); W.to('simpleThemes:inSport:off'); W.none(); await W.press(1000);
        ok(W.keys() === 'c_inSport' && W.store.get('c_inSport') === 'off' && W.store.get('c_on') === true, '5 «Как с завода» for SPORT: its key alone', W.keys());
        W.push('W'); W.push('W');
        W.to('simpleThemes:minimal'); W.none(); await W.press(1000);
        ok(W.keys() === 'c_inComfort' && W.store.get('c_inComfort') === 'minimal', '5 modes different: only the mode the car is in', W.keys());
        W.to('simpleThemes:off'); W.none(); await W.press(1000);
        ok(W.keys() === 'c_inComfort' && W.store.get('c_on') === true, '5 «Как с завода» then: that mode alone too', W.keys());
        W.to('simpleThemes:modes'); await W.press(); W.to('simpleModes:modeLook'); W.none(); await W.press(500);
        ok(W.keys() === 'c_modeLook', '5 the colour by mode: its key', W.keys());
        W.to('simpleModes:byMode'); W.none(); await W.press(500);
        ok(W.keys() === 'c_byMode' && W.store.get('c_byMode') === false, '5 a theme for each mode: its key', W.keys());
        W.to('simpleModes:inEco'); W.none(); await W.press(500);
        ok(!W.writes.length && W.p.top().v === 'simpleModes', '5 off, a mode\'s row does nothing', W.keys());
        W.push('W'); W.to('simpleThemes:cruise'); W.none(); await W.press(1000);
        ok(W.keys() === 'c_hudLayout', '5 one theme for all: c_hudLayout alone', W.keys());
    });
    await part('6 the safe path', async () => {
        const Q = (q) => q && J([q.title, q.lines, q.yes, q.no, !!q.one]);
        const W = await world(), O = await world({ simple: false });
        const oldAsk = async (name) => { O.p.confirm = null; O.p.stack = [{ v: 'main' }]; O.p.open({ v: 'gallery', eng: 'cluster', key: O.p.lookKey(O.p.E.cluster), from: 'main' }); O.draw(); O.cv.targets.find((t) => t.key === 'look:' + name).run(); O.draw(); const q = O.p.confirm; O.p.confirm = null; return Q(q); };
        for (const X of [W, O]) await X.mode('comfort');
        W.turn(1); await W.press();
        for (const [lever, kmh, what] of [['D', 60, 'on the road'], ['D', 0, 'standing, the lever in D']]) {
            for (const X of [W, O]) { X.lever = lever; X.kmh = kmh; await X.wait(1500); }
            W.to('simpleThemes:rally'); W.none(); await W.press(500);
            const now = Q(W.p.confirm), old = await oldAsk('rally');
            ok(!!W.p.confirm && W.p.confirm.one === true && now === old, '6 ' + what + ': refused in the former page\'s words', now + ' <> ' + old);
            ok(W.at() === 'confirm:yes', '6 the controller is on its button', W.at());
            await W.press(500);
            ok(!W.p.confirm && !W.writes.length && !W.g.trial && W.at() === 'simpleThemes:rally', '6 nothing was written, back on the row', W.keys() + ' ' + W.at());
        }
        for (const X of [W, O]) { X.lever = 'P'; X.kmh = 0; await X.wait(1500); }
        await W.press(500);
        const now = Q(W.p.confirm), old = await oldAsk('rally');
        ok(!!W.p.confirm && !W.p.confirm.one && now === old, '6 in P: the trial\'s question of the former page', now + ' <> ' + old);
        for (let i = 0; i < 4 && W.p.confirm; i++) W.push('W');
        ok(!W.p.confirm && W.p.top().v === 'simpleThemes' && W.at() === 'simpleThemes:rally' && !W.writes.length, '6 left: nothing written, back on the row', W.at() + ' ' + W.keys());
        await W.press(300); W.turn(1); await W.press(1000);
        ok(!!W.g.trial && W.g.trial.name === 'rally' && W.p.top().v === 'guardTrial' && !W.writes.length, '6 yes: the guard\'s trial runs, nothing is written yet', J([W.p.top(), W.keys()]));
        W.none(); W.g.putBack(); await W.wait(500);
        ok(!W.writes.length && W.A.h.activeName === 'track', '6 put back: nothing written, the theme from before', W.keys() + ' ' + W.A.h.activeName);
        W.push('W'); ok(W.at() === 'simpleThemes:rally', '6 back on the row', W.at());
        await W.press(300); W.turn(1); await W.press(1000); W.none(); await W.wait(75000);
        ok(!W.g.trial && W.keys() === ALL && ALL.split(' ').every((k) => W.store.get(k) === 'rally') && W.A.h.activeName === 'rally', '6 passed after its minute: all the modes have it', W.keys() + ' ' + W.A.h.activeName);
        ok(W.builds <= 1, '6 and nothing is drawn anew mode by mode', W.builds);
        ok(!W.cuts.length && !PT.missing().length, '6 no text is cut, no word missing', W.cuts.slice(0, 3).concat(PT.missing()).join(' // '));
    });
    await part('7 the former page', async () => {
        const W = await world(), O = await world({ simple: false });
        ok(O.p.top().v === 'main' && !O.cv.targets.some((t) => t.key === 'back'), '7 without the simple page the former one is the bottom, with no «Назад»', O.p.top().v);
        W.turn(1); W.to('simple:old'); await W.press();
        const keys = (X) => X.cv.targets.map((t) => t.key).filter((k) => k !== 'back').join();
        ok(W.p.top().v === 'main' && keys(W) === keys(O), '7 «Как раньше»: every place of the former page', keys(W) + ' <> ' + keys(O));
        W.cv.targets.find((t) => t.key === 'back').run(); W.draw();
        ok(W.p.top().v === 'simple' && W.at() === 'simple:old', '7 «Назад» leads back to its row', W.p.top().v + ' ' + W.at());
    });
    await part('8 nothing left', async () => {
        const W = await world();
        let most = 0, first = 0;
        W.turn(1);
        for (let i = 0; i < 50; i++) { W.to('simple:cluster'); await W.press(); W.turn(3); most = Math.max(most, W.p.pics.bytes()); await W.vis(false); if (i === 0 || i === 49) ok(W.p.pics.bytes() === 0 && !W.p.pics.timer, '8 hidden (' + (i + 1) + '): no picture, no timer', W.p.pics.bytes()); await W.vis(true); W.push('W');
            for (const k of ['hud', 'map', 'cams', 'more']) { W.to('simple:' + k); await W.press(); W.turn(2); W.push('W'); }
            await W.vis(false); await clock.tick(1000); if (!i) first = clock.pending(); if (i === 49) ok(clock.pending() <= first, '8 no timer more after fifty openings of all the views than after one', first + ' ' + clock.pending()); await W.vis(true); }
        ok(most > 0 && most < 4e6, '8 the pictures of the open list: under 4 MB', most);
        ok(W.p.pics.ids.size < 40, '8 the picture ids are used again', W.p.pics.ids.size);
        W.to('simple:old'); await W.press(); await clock.tick(5);
        ok(W.p.pics.bytes() === 0, '8 none is held under the former page', W.p.pics.bytes());
        // a finger: the list follows it and no row is pressed
        W.push('W'); W.to('simple:cluster'); await W.press(); W.none();
        const y0 = W.p.top().y || 0; W.S.d._touch(1, 400, 500); for (let y = 480; y > 200; y -= 20) W.S.d._touch(2, 400, y); W.S.d._touch(3, 400, 200); await clock.tick(5); W.draw();
        ok(W.p.top().v === 'simpleThemes' && W.p.top().y > y0 && !W.writes.length && !W.p.confirm, '8 a finger scrolls the list and presses nothing', W.p.top().y);
        const y1 = W.p.top().y, v1 = W.p.top(); await W.press(300);
        ok(!W.writes.length && !W.p.confirm && W.p.top() === v1 && v1.y !== y1, '8 a press on a row out of sight only brings it into view', J([W.keys(), v1.y]));
    });
    await part('9 the other views', async () => {
        const st = { cluster: 1, hud: 1, when: 'always' }, woc = fakeWoc(st), W = await world({ woc }), base = Object.assign({}, W.store.values);
        const open = async (k) => { W.push('W'); W.push('W'); W.push('W'); W.S.closed.length = 0; W.to('simple:' + k); await W.press(); }, hit = async (k, ms) => { W.to(k); W.none(); await W.press(ms || 500); };
        const V = { hud: 'simpleHud', map: 'simpleMap', cams: 'simpleCams', more: 'simpleMore' }, places = [];
        W.turn(1); await W.mode('comfort');
        // the HUD while the phone's map is not on its glass
        st.hud = 0; await open('hud');
        ok(W.at() === 'simpleHud:daily', '9 «HUD» opens on the layout that is on', W.at());
        W.turn(-40); for (let i = 0; i < 20; i++) { places.push(W.at()); W.turn(1); if (W.at() === places[places.length - 1]) break; }
        ok(places.length === 16 && places[0] === 'simpleHud:back' && places[1] === 'simpleHud:turns' && places[4] === 'simpleHud:off', '9 «Назад», «Повороты», 14 layouts', places.length + ' ' + places.join());
        await hit('simpleHud:boost', 1000); ok(W.keys() === 'h_hudLayout' && W.store.get('h_hudLayout') === 'boost', '9 a proved layout: h_hudLayout alone', W.keys());
        W.none(); await W.press(500); ok(!W.writes.length, '9 the chosen one again: nothing', W.keys());
        await hit('simpleHud:off'); ok(W.keys() === 'h_on' && W.store.get('h_on') === false && W.store.get('h_hudLayout') === 'boost', '9 «Как с завода»: h_on alone, the layout kept', W.keys());
        await hit('simpleHud:boost', 1000); ok(W.keys() === 'h_on' && W.store.get('h_on') === true, '9 the kept layout: h_on alone', W.keys());
        W.store.set('h_byMode', true); W.store.set('h_inComfort', 'daily'); await W.wait(1000);
        await hit('simpleHud:cruise', 1000); ok(W.keys() === 'h_inComfort' && W.store.get('h_inComfort') === 'cruise', '9 the HUD by drive mode: the mode it is in', W.keys());
        await hit('simpleHud:off'); ok(W.keys() === 'h_inComfort' && W.store.get('h_on') === true, '9 «Как с завода» then: that mode alone', W.keys());
        W.store.set('h_byMode', false); await W.wait(500);
        // a row with a value: the controller goes in, along, out
        W.to('simpleHud:turns'); W.none(); await W.press();
        ok(W.at() === 'simpleHud:opt:0' && !W.writes.length, '9 a press on «Повороты»: its choices have the controller, on the one that is set', W.at());
        W.turn(-9); const lo = W.at(); W.turn(9); ok(lo === 'simpleHud:opt:0' && W.at() === 'simpleHud:opt:2', '9 the ends stop, the rows are out of its reach', lo + ' ' + W.at());
        W.push('N'); ok(W.at() === 'simpleHud:opt:1', '9 a push up goes along them', W.at());
        W.push('W'); ok(W.at() === 'simpleHud:turns' && W.p.top().v === 'simpleHud' && !W.writes.length, '9 a push left gives it back to the row, nothing written', W.at() + ' ' + W.keys());
        W.push('E'); W.turn(1); W.none(); await W.press(); ok(W.keys() === 'h_navDirections' && W.store.get('h_navDirections') === 'near' && W.at() === 'simpleHud:turns', '9 a choice pressed: its key, back on the row', W.keys() + ' ' + W.at());
        // a finger takes a choice at any time, and a row while the choices are open
        const tap = async (x, y) => { W.S.d._touch(1, x, y); W.S.d._touch(3, x, y); await clock.tick(5); W.draw(); }, mid = (q) => [q.x + q.w / 2, q.y + q.h / 2];
        W.none(); await tap.apply(null, mid(W.p.top().hits[0])); ok(W.keys() === 'h_navDirections' && W.store.get('h_navDirections') === 'route', '9 a finger on a choice sets it at once', W.keys());
        W.push('E'); const row = W.p.top().hits.find((q) => q.y > 200); W.none(); await tap.apply(null, mid(row));
        ok(!W.p.top().side && W.p.top().f !== 'turns', '9 a finger on a row while the choices are open leaves them', W.p.top().f);
        // refused on the road, the trial in P
        W.p.confirm = null; W.lever = 'D'; W.kmh = 60; await W.wait(1500);
        await hit('simpleHud:retro'); ok(!!W.p.confirm && W.p.confirm.one === true && !W.writes.length && !W.g.trial, '9 an unproved HUD layout on the road: refused, nothing written', J(W.p.confirm) + W.keys());
        await W.press(300); W.lever = 'P'; W.kmh = 0; await W.wait(1500);
        W.none(); await W.press(500); ok(!!W.p.confirm && !W.p.confirm.one, '9 in P: the trial is offered', J(W.p.confirm));
        W.turn(1); await W.press(1000); ok(!!W.g.trial && W.g.trial.name === 'retro' && !W.writes.length, '9 yes: the trial runs, nothing written yet', J(W.g.trial && W.g.trial.name) + W.keys());
        W.g.putBack(); await W.wait(500);
        // the map
        st.hud = 1; await open('map'); await clock.tick(5);
        ok(W.at() === 'simpleMap:both' && woc.wants.length && woc.wants[woc.wants.length - 1].ctl === true, '9 «Карта телефона» opens on its place and holds the sockets', W.at() + J(woc.wants.slice(-1)));
        const send = async (k) => { woc.sent.length = 0; await hit('simpleMap:' + k); return woc.sent.length; };
        ok(await send('hud') === 4 && st.cluster === 0 && st.hud === 1 && !W.writes.length, '9 «Только HUD»: one command for both displays, our setting as it was', J(woc.sent) + W.keys());
        ok(await send('hud') === 0 && !W.writes.length, '9 the chosen place again: nothing sent', J(woc.sent));
        W.store.set('c_mapInTheme', false); ok(await send('cluster') === 4 && st.cluster === 1 && st.hud === 0 && W.keys() === 'c_mapInTheme' && W.store.get('c_mapInTheme') === true, '9 «Только приборы»: the engine\'s switch and c_mapInTheme', J(woc.sent) + W.keys());
        W.store.set('c_mapInTheme', false); W.none(); W.draw(); ok(!W.writes.length, '9 only with BMW\'s cluster: looked at, nothing written', W.keys());
        ok(await send('cluster') === 0 && W.keys() === 'c_mapInTheme', '9 pressed: into the themes too, nothing to send', J(woc.sent) + W.keys());
        ok(await send('none') === 4 && st.cluster === 0 && st.hud === 0 && !W.writes.length, '9 «Нигде»: sent, our setting kept', J(woc.sent) + W.keys());
        W.to('simpleMap:when'); await W.press(); W.turn(1); woc.sent.length = 0; W.none(); await W.press(); ok(woc.sent.length === 1 && st.when === 'route' && !W.writes.length, '9 «Карта на HUD»: one line to the map\'s engine', J(woc.sent));
        st.why = 'busy'; W.draw(); ok(await send('both') === 0 && st.cluster === 0 && W.p.top().v === 'simpleMap', '9 out of reach: nothing is sent', J(woc.sent));
        W.to('simpleMap:help'); await W.press(); ok(W.p.top().v === 'map', '9 and a row leads to the former view with the reason', W.p.top().v); W.push('W'); ok(W.at() === 'simpleMap:help', '9 back on it', W.at());
        st.why = null; st.hud = 1; st.lost = 1; W.draw(); W.to('simpleMap:help'); ok(true, '9 a lost map has the same row'); st.lost = 0; W.draw();
        W.push('W'); await clock.tick(5); ok(W.at() === 'simple:map' && woc.wants[woc.wants.length - 1].ctl === false, '9 left: back on the row, the sockets are let go', W.at() + J(woc.wants.slice(-1)));
        // the cameras
        await open('cams'); ok(W.at() === 'simpleCams:both', '9 «Камеры» opens on its place', W.at());
        await hit('simpleCams:hud'); ok(W.keys() === 'camsWhere' && W.store.get('camsWhere') === 'hud', '9 «Только HUD»: camsWhere', W.keys());
        await hit('simpleCams:none'); ok(W.keys() === 'camsOn' && W.store.get('camsOn') === false && W.store.get('camsWhere') === 'hud', '9 «Нигде»: camsOn off, the place kept', W.keys());
        await hit('simpleCams:hud'); ok(W.keys() === 'camsOn' && W.store.get('camsOn') === true, '9 the kept place: camsOn alone', W.keys());
        W.to('simpleCams:warn'); await W.press(); W.turn(2); W.none(); await W.press(); ok(W.keys() === 'camsWarn' && W.store.get('camsWarn') === 500, '9 «Предупреждать за»: camsWarn', W.keys() + W.store.get('camsWarn'));
        // the finer settings
        await open('more'); ok(W.at() === 'simpleMore:units', '9 «Тонкая настройка» opens on its first row', W.at());
        const side = async (row2, n) => { W.to('simpleMore:' + row2); await W.press(); W.turn(-9); W.turn(n); W.none(); await W.press(); return W.keys(); };
        ok(await side('units', 1) === 'units' && W.store.get('units') === 'us', '9 «Единицы»: units', W.store.get('units'));
        ok(await side('holiday', 1) === 'holiday' && W.store.get('holiday') === 'auto', '9 «Праздничные темы»: holiday', W.store.get('holiday'));
        ok(await side('language', 1) === 'uiLanguage' && W.store.get('uiLanguage') === 'ru' || W.store.get('uiLanguage') === 'ru', '9 «Язык»: uiLanguage', W.store.get('uiLanguage'));
        ok(await side('labels', 1) === 'labelLang' && W.store.get('labelLang') === 'ru' && await side('labels', 0) === 'labelLang' && W.store.get('labelLang') === 'auto', '9 «Надписи на приборах и HUD»: labelLang', W.store.get('labelLang'));
        ok(await side('badge', 1) === '' && W.p.top().v === 'badge', '9 «Другая модель»: the former view, nothing written', W.p.top().v); W.push('W'); ok(W.at() === 'simpleMore:badge', '9 back on its row', W.at());
        W.store.set('c_badge', 'M135i'); W.draw(); ok(await side('badge', 1) === 'c_badge' && W.store.get('c_badge') === 'none', '9 «Без шильдика»: c_badge', W.keys());
        ok(await side('badge', 0) === 'c_badge' && W.store.get('c_badge') === 'M135i', '9 and his model is still there to go back to', W.store.get('c_badge'));
        W.to('simpleMore:set:s:tankLitres'); await W.press(); ok(W.p.top().v === 'car', '9 a changed one opens the former view', W.p.top().v); W.push('W'); ok(W.at() === 'simpleMore:set:s:tankLitres', '9 and leads back', W.at());
        W.store.set('tankLitres', 65); W.draw(); W.turn(1); ok(/^simpleMore:/.test(W.at() || ''), '9 put back as it was: its row is gone, the controller has a place', W.at());
        const same = Object.keys(base).filter((k) => J(base[k]) !== J(W.store.values[k])).sort().join(' ');
        ok(same === 'c_badge camsWarn camsWhere h_hudLayout h_inComfort holiday tankLitres units', '9 nothing else has changed in the end', same);
        ok(!W.cuts.length && !PT.missing().length, '9 no text is cut, no word missing', W.cuts.slice(0, 6).concat(PT.missing()).join(' // '));
        ok(!W.S.errors.length && !W.logs.some((l) => /^error|page (open|leave|resume)/.test(l)) && !clock.thrown.length, '9 no error', W.S.errors.concat(W.logs.filter((l) => /^error|page (open|leave|resume)/.test(l)), clock.thrown).slice(0, 2).join(' // '));
        for (const none of [true, false]) { const X = await world({ woc: none ? null : fakeWoc({ none: true }) }); X.turn(1); X.to('simple:map'); await X.press(); X.to('simpleMap:none'); await X.press(); ok(X.p.top().v === 'simpleMap' && !X.S.errors.length && !X.cuts.length, '9 no map engine at all (' + none + '): the rows stand, a press does nothing', X.S.errors.concat(X.cuts).join().slice(0, 300)); }
    });
    await part('10 the files', async () => {
        const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'simple_check-')), file = path.join(dir, 'settings.json');
        // (what the app itself does with an older install's file at its start is not the page's: the bytes are taken after it)
        const was = J({ c_hudLayout: 'gt3', c_byMode: true, c_inComfort: 'gt3', c_inSport: 'track', c_inEco: 'minimal', c_nightDim: 'off', c_badge: 'M135i', h_hudLayout: 'boost', h_hudX: 12, h_hudScale: 90, h_showOil: false, units: 'metric', tempUnits: 'c', tankLitres: 50, engineNm: 450, engineKw: 225,
            redline: 6500, camsWhere: 'hud', camsTol: 10, holiday: 'newyear', uiLanguage: 'ru', timeZone: 60, recOn: true, _themeV: 2, someOldKey: 'kept' });
        fs.writeFileSync(file, was); fs.writeFileSync(file + '.bak', was);
        const W = await world({ store: diskStore(dir, APP.settings), woc: fakeWoc({ cluster: 1, hud: 1, when: 'route' }) }), before = J(W.store.values), text = fs.readFileSync(file, 'utf8'), bak = fs.readFileSync(file + '.bak', 'utf8');
        const cell = W.A.h.slotsOf('track')[0]; W.A.h.setSlot('track', cell.id, 'boost'); const sf = W.A.h.slotsFile, slots = fs.existsSync(sf) ? fs.readFileSync(sf, 'utf8') : null;
        ok(!!slots, '10 a made-up slots.json is there', sf);
        W.none(); W.turn(1);
        let views = 0, sides = 0;
        const walk = async (depth) => {
            const v = W.p.top(), all = []; W.turn(-60); for (let i = 0; i < 60; i++) { if (all.indexOf(W.at()) < 0) all.push(W.at()); W.turn(1); }
            views++;
            for (const k of all) {
                if (/:(back|state)$/.test(k) || !(v.right && 1)) continue;
                W.to(k); const name = v.f; if (!v.right[name]) continue;
                W.push('E');
                if (W.p.top() === v && v.side) { sides++; W.turn(9); W.turn(-9); W.push('W'); } else if (W.p.top() !== v) { if (depth < 3 && /^simple/.test(W.p.top().v)) await walk(depth + 1); else views++; while (W.p.top() !== v && W.p.back()); W.draw(); }
            }
        };
        await walk(0); await W.wait(2000); await W.vis(false); await W.vis(true);
        ok(views > 10 && sides >= 8, '10 every view was opened, every list of choices gone through', views + ' ' + sides);
        ok(!W.writes.length && J(W.store.values) === before, '10 nothing was set', W.keys());
        ok(fs.readFileSync(file, 'utf8') === text && fs.readFileSync(file + '.bak', 'utf8') === bak, '10 settings.json and its copy are the same bytes', fs.readFileSync(file, 'utf8').slice(0, 200));
        ok(fs.readFileSync(sf, 'utf8') === slots, '10 slots.json is the same bytes');
        ok(fs.readdirSync(dir).sort().join() === 'settings.json,settings.json.bak', '10 and no other file came', fs.readdirSync(dir).join());
        const old = JSON.parse(text); W.p.stack = [W.p.stack[0]]; W.to('simple:cams'); await W.press(); W.to('simpleCams:both'); await W.press(500);
        const now = JSON.parse(fs.readFileSync(file, 'utf8')), diff = Object.keys(now).filter((k) => J(now[k]) !== J(k in old ? old[k] : (APP.settings.find((s) => s.key === k) || {}).default));
        ok(diff.join() === 'camsWhere' && Object.keys(old).every((k) => k in now), '10 a press changes its key and keeps the rest, the unknown ones too', diff.join());
        ['settings.json', 'settings.json.bak'].forEach((f) => { try { fs.unlinkSync(path.join(dir, f)); } catch (e) { /* gone */ } }); try { fs.rmdirSync(dir); } catch (e) { /* not empty */ }
    });
    const VISIBLE = 'c_on c_hudLayout c_byMode c_inComfort c_inSport c_inEco c_modeLook h_on h_hudLayout h_navDirections c_mapInTheme camsOn camsWhere camsWarn units c_badge holiday uiLanguage labelLang'.split(' ').sort();
    await part('11 what is hidden', async () => {
        const shown = APP.settings.filter((s) => !s.hidden).map((s) => s.key).sort(), hidden = APP.settings.filter((s) => s.hidden).map((s) => s.key);
        ok(J(shown) === J(VISIBLE) && hidden.length === 54, '11 19 settings in the kit\'s list, 54 hidden', shown.length + ' ' + hidden.length);
        const pre = { c: 'c_', h: 'h_', s: '', k: '' }, H = require(path.join(SHARED, 'simple_views.js')).HIDDEN, mine = []; H.forEach((q) => q[1].forEach((k) => mine.push(pre[q[0]] + k)));
        ok(J(hidden.filter((k) => mine.indexOf(k) < 0).sort()) === J(['demo', 'recOn']) && mine.every((k) => hidden.indexOf(k) >= 0), '11 each has its row under «Вы меняли», but the recorder and the demo', hidden.filter((k) => mine.indexOf(k) < 0).join() + ' / ' + mine.filter((k) => hidden.indexOf(k) < 0).join());
        // each alone away from its default: one row, words that fit, the value it had; nothing for the two
        const plain = {}; APP.settings.forEach((s) => { plain[s.key] = s.default; }); plain.uiLanguage = 'ru';
        const W = await world({ values: plain }), rows = () => { W.draw(); return W.p.top().places.filter((k) => /^set:/.test(k)); }, bad = [], views = {};
        W.turn(1); W.to('simple:more'); await W.press();
        ok(!rows().length, '11 all at their defaults: no heading, its own rows alone', W.p.top().places.join());
        for (const s of APP.settings.filter((q) => q.hidden)) {
            const other = s.type === 'bool' ? !s.default : s.options ? (s.options.find((o) => o[0] !== s.default) || [])[0] : (s.steps || []).concat(s.default + 1).find((x) => x !== s.default);
            if (other === undefined) continue;
            W.store.set(s.key, other); await clock.tick(1);
            const l = rows(), want = s.key === 'recOn' || s.key === 'demo' ? 0 : 1;
            if (l.length !== want) bad.push(s.key + ' ' + l.join()); else if (want) { W.to('simpleMore:' + l[0]); W.draw(); if (W.p.top().right[l[0]]) { W.none(); W.push('E'); const v = W.p.top().v; if (v === 'simpleMore' ? !W.p.top().side : !W.cv.targets.length) bad.push(s.key + ' opens nothing'); views[v] = 1; W.push('W'); if (W.writes.length) bad.push(s.key + ' wrote ' + W.keys()); } else bad.push(s.key + ' dead'); }
            W.store.set(s.key, s.default); await clock.tick(1);
        }
        ok(!bad.length, '11 each changed one has one row that leads where it is set', bad.join(' | '));
        ok(Object.keys(views).length >= 9, '11 on the former views', Object.keys(views).join());
        const all = W.cuts.filter((c) => /^simple/.test(c));
        ok(!all.length && !PT.missing().length, '11 their words fit and are Russian', all.slice(0, 5).concat(PT.missing()).join(' // '));
    });
    // each in a world of its own: one that fails does not hide the next
    const first = (name, fn) => part('13 ' + name, async () => {
        const st = { cluster: 1, hud: 0, when: 'always' }, woc = fakeWoc(st), W = await world({ woc });
        const home = () => { W.p.confirm = null; for (let i = 0; i < 6 && W.p.stack.length > 1; i++) W.p.back(); W.S.closed.length = 0; W.draw(); }, open = async (k) => { home(); W.to('simple:' + k); await W.press(); };
        const hit = async (k, ms) => { W.to(k); W.none(); await W.press(ms || 500); };
        const alike = async (v) => { W.p.confirm = null; ['c_hudLayout', 'c_inComfort', 'c_inSport', 'c_inEco'].forEach((k) => W.store.set(k, v)); W.store.set('c_inSportInd', 'same'); W.store.set('c_byMode', true); W.store.set('c_on', true); await W.wait(1000); };
        const tap = async (k) => { const t = W.cv.targets.find((q) => q.key === k); W.S.d._touch(1, t.x + t.w / 2, t.y + t.h / 2); W.S.d._touch(3, t.x + t.w / 2, t.y + t.h / 2); await clock.tick(5); W.draw(); };
        W.turn(1); await W.mode('comfort');
        await fn({ W, st, woc, home, open, hit, alike, tap });
        ok(!W.cuts.length && !PT.missing().length, '13 no text is cut, no word missing', W.cuts.slice(0, 5).concat(PT.missing()).join(' // '));
        ok(!W.S.errors.length && !W.logs.some((l) => /^error|page (open|leave|resume)/.test(l)) && !clock.thrown.length, '13 no error', W.S.errors.concat(W.logs.filter((l) => /^error|page (open|leave|resume)/.test(l)), clock.thrown).slice(0, 2).join(' // '));
    });
    await first('SPORT INDIVIDUAL without a theme of its own', async ({ W, st, woc, home, open, hit, alike, tap }) => {
        W.A.h.sportIndSeen = true; W.A.h.driveVariant = 'individual'; await W.mode('sport');
        ok(W.p.lookKey(W.p.E.cluster) === 'inSportInd', '13 the car is in SPORT INDIVIDUAL', W.p.lookKey(W.p.E.cluster));
        await open('cluster'); await hit('simpleThemes:gt3', 1000);
        ok(W.keys() === ALL && W.store.get('c_inSportInd') === 'same' && W.A.h.activeName === 'gt3', '13 SPORT INDIVIDUAL, modes alike: the four keys, never its own', W.keys() + ' ' + W.store.get('c_inSportInd'));
        W.A.h.driveVariant = null; await W.mode('comfort'); await hit('simpleThemes:cruise', 1000);
        ok(W.keys() === ALL, '13 and the next pick sets all of them again', W.keys());
    });
    await first('a trial over a display that is switched off', async ({ W, st, woc, home, open, hit, alike, tap }) => {
        const yes = async () => { for (let i = 0; i < 4 && W.p.confirm && W.at() !== 'confirm:yes'; i++) W.turn(1); await W.press(1000); };
        await open('cluster'); await hit('simpleThemes:off'); await hit('simpleThemes:rally', 300); await yes();
        const tried = W.g.trial && W.g.trial.name; W.push('W'); W.none(); W.to('simpleThemes:off'); await W.press(1000); const ended = !W.g.trial; await W.wait(75000);
        ok(tried === 'rally' && ended && !W.writes.length && W.store.get('c_on') === false && W.A.h.activeName === 'off', '13 the cluster off, a trial running: «Как с завода» ends it, nothing is written', J([tried, ended, W.keys(), W.A.h.activeName]));
        W.g.putBack(); await alike('track'); await hit('simpleThemes:rally', 300); await yes(); W.push('W'); W.none(); W.to('simpleThemes:track'); await W.press(1000);
        ok(!W.g.trial && !W.writes.length && W.A.h.activeName === 'track', '13 the chosen theme pressed in a trial: it is back at once', J([!!W.g.trial, W.keys(), W.A.h.activeName]));
    });
    await first('the same on the HUD', async ({ W, open, hit }) => {
        const yes = async () => { for (let i = 0; i < 4 && W.p.confirm && W.at() !== 'confirm:yes'; i++) W.turn(1); await W.press(1000); };
        await open('hud'); await hit('simpleHud:off'); await hit('simpleHud:retro', 300); await yes(); const t2 = W.g.trial && W.g.trial.name; W.push('W'); W.none(); W.to('simpleHud:off'); await W.press(1000); const e2 = !W.g.trial; await W.wait(75000);
        ok(t2 === 'retro' && e2 && !W.writes.length && W.store.get('h_on') === false, '13 the HUD the same', J([t2, e2, W.keys()]));
    });
    await first('a mode\'s own list after a loss', async ({ W, open }) => {
        await open('cluster'); W.to('simpleThemes:modes'); await W.press(); W.to('simpleModes:inComfort'); await W.press(300); W.g.gone('panel'); await W.wait(1500);
        const held = W.g.held('panel'), at = W.at(); W.none(); await W.press(1000);
        ok(held && at === 'simpleThemes:inComfort:track' && !W.g.held('panel') && W.A.h.activeName === 'track' && !W.writes.length, '13 after a loss, in P: the chosen theme pressed in COMFORT\'s list comes back', J([held, at, W.g.held('panel'), W.A.h.activeName, W.keys()]));
    });
    await first('a knob pressed twice', async ({ W, st, woc, home, open, hit, alike, tap }) => {
        for (const gap of [0, 120, 250, 900]) { W.p.confirm = null; await open('cluster'); W.to('simpleThemes:rally'); W.none(); await W.press(gap); await W.press(1000); const trial = !!W.g.trial, q = !!W.p.confirm; W.g.putBack(); ok(!trial && !W.writes.length && (q || !gap), '13 the knob pressed twice, ' + gap + ' ms between: no trial, nothing written', J([trial, q, W.keys()])); }
        ok(!!W.p.confirm && W.at() !== 'confirm:yes', '13 the question waits'); W.turn(1); ok(W.at() === 'confirm:yes', '13 its first turn is on «Начать пробу»', W.at()); W.p.confirm = null; W.draw();
    });
    await first("the chosen theme of a mode's own list", async ({ W, st, woc, home, open, hit, alike, tap }) => {
        await alike('track'); W.store.set('c_inSport', 'rally'); await W.wait(500); W.g.putBack(); W.p.confirm = null; await open('cluster'); W.to('simpleThemes:modes'); await W.press(); W.to('simpleModes:inSport'); await W.press(300);
        ok(W.at() === 'simpleThemes:inSport:rally', '13 SPORT\'s list opens on its unproved theme', W.at()); W.none(); await W.press(500);
        ok(!!W.p.confirm && !W.p.confirm.one && !W.writes.length, '13 pressed there: its trial is offered', J(W.p.confirm && W.p.confirm.title)); W.p.confirm = null;
    });
    await first('out of a calibration', async ({ W, st, woc, home, open, hit, alike, tap }) => {
        await alike('track');
        W.p.status.mark('calPrev', { cluster: { hudLayout: 'track', byMode: true } }); W.store.set('c_byMode', false); W.store.set('c_hudLayout', 'grid'); await W.wait(500); await open('cluster'); await hit('simpleThemes:gt3', 1000);
        ok(ALL.split(' ').every((k) => W.store.get(k) === 'gt3') && W.store.get('c_byMode') === true, '13 a calibration left by a pick: all the modes that are alike have it', J(ALL.split(' ').map((k) => W.store.get(k))));
        await alike('track');
    });
    await first("both displays' own setting of one name", async ({ W, st, woc, home, open, hit, alike, tap }) => {
        const more = ['c_showBoost', 'h_showBoost', 'h_hudX', 'camsFixed', 'camsTol', 'autoStart'], was = more.map((k) => W.store.get(k)); more.forEach((k) => { const s = APP.settings.find((x) => x.key === k), v = W.store.get(k); W.store.set(k, s.type === 'bool' ? !s.default : (s.steps || []).concat(v + 1).find((x) => x !== s.default)); }); await clock.tick(5);
        await open('more'); ok(W.cv.targets.every((t) => !t.h || t.h >= 52), '13 every row in sight is 52 px high or more', Math.min.apply(null, W.cv.targets.filter((t) => t.h).map((t) => t.h))); const pl = W.p.top().places; W.turn(-60); const got = []; for (let i = 0; i < 60; i++) { if (got.indexOf(W.at()) < 0) got.push(W.at()); W.turn(1); }
        ok(new Set(pl).size === pl.length && pl.length >= 10 && got.length === pl.length, '13 one setting of both displays changed: every row has a place of its own and is reached', got.length + ' of ' + pl.length);
        const hb = pl.filter((k) => /showBoost$/.test(k)); await hit('simpleMore:' + hb[1]); ok(hb.length === 2 && W.p.top().v === 'hudLook', '13 the HUD\'s opens the HUD\'s view', hb.join() + ' ' + W.p.top().v); more.forEach((k, i) => W.store.set(k, was[i]));
    });
    await first('a finger, then the knob', async ({ W, st, woc, home, open, hit, alike, tap }) => {
        await open('cams'); W.to('simpleCams:none'); await tap('simpleCams:hud');
        ok(W.store.get('camsWhere') === 'hud' && W.at() === 'simpleCams:hud', '13 a finger on a row: the controller goes on from there', W.at()); W.none(); await W.press();
        ok(!W.writes.length && W.store.get('camsOn') !== false, '13 and its press is for that row', W.keys());
        await open('hud'); W.to('simpleHud:daily'); await tap('simpleHud:turns'); ok(W.at() === 'simpleHud:opt:0' && W.p.top().f === 'turns', '13 a finger opens the choices: they have the controller', W.at());
    });
    await first('the map is lost', async ({ W, st, woc, home, open, hit, alike, tap }) => {
        const ph = W.p.status.phrase; W.p.status.phrase = () => ({ tone: 'map', text: 'x' }); st.lost = 1; st.hud = 1; woc.ps = {}; home(); W.draw(); W.turn(-9); ok(W.at() === 'simple:state', '13 a lost map: the line of state is a place', W.at()); await W.press();
        ok(W.p.top().v === 'simpleMap' && W.at() === 'simpleMap:help', '13 it leads to «Вернуть карту»', W.p.top().v + ' ' + W.at());
        await W.press(300); ok(!!W.p.confirm && W.p.confirm.title === PT.L('Restart CarPlay?') && !woc.asked, '13 which asks to restart CarPlay, as the former page', J(W.p.confirm && W.p.confirm.title));
        woc.restart = () => { woc.asked = 1; return { ok: true }; }; await W.press(300); ok(!woc.asked, '13 a second press alone does not', woc.asked); W.turn(1); await W.press(300); ok(woc.asked === 1, '13 yes: it is asked of the engine', woc.asked);
        st.why = 'moving'; W.draw(); W.to('simpleMap:help'); await W.press(); ok(W.p.top().v === 'map' && !W.p.confirm, '13 where it can\'t be done now: the former view with the reason', W.p.top().v); st.why = null; st.lost = 0; st.hud = 0; W.p.status.phrase = ph; home();
    });
    await first('the engine refuses «Карта на HUD»', async ({ W, st, woc, home, open, hit, alike, tap }) => {
        await open('map'); woc.hudWhen = () => false; W.to('simpleMap:when'); await W.press(); W.turn(1); await W.press(300); ok(!!W.p.confirm && W.p.confirm.one === true, '13 «Карта на HUD» refused: said', J(W.p.confirm && W.p.confirm.lines)); await W.press();
    });
    await part('14 what it says and shows', async () => {
        const st = { cluster: 1, hud: 0, when: 'always' }, W = await world({ woc: fakeWoc(st), values: { c_mapInTheme: true } }), NOW = PT.L('On the dials now'), HNOW = PT.L('On the HUD now');
        const draw0 = W.p.tx, said = () => { const l = []; W.p.tx = function (cv, t) { l.push(String(t)); return draw0.apply(this, arguments); }; W.draw(); W.p.tx = draw0; return l; };
        W.turn(1); await W.wait(500); W.to('simple:cluster');
        ok(said().indexOf(NOW) >= 0, '14 the theme is up: «Сейчас на приборах»');
        const e = W.A.h, set = (o, k, v) => { const had = Object.getOwnPropertyDescriptor(o, k); Object.defineProperty(o, k, { value: v, configurable: true, writable: true, enumerable: true }); return () => { if (had) Object.defineProperty(o, k, had); else delete o[k]; }; };
        const bad = [], cases = [['no renderer', () => set(e.client, 'ready', false)], ['a bad layout', () => set(e, 'problem', 'x')], ['another in its place', () => { const a = set(e, 'activeName', 'gt3'), b = set(e, 'fallback', { from: 'track', to: 'gt3' }); return () => { a(); b(); }; }], ['taken', () => { const a = set(e, 'activeName', 'off'), b = set(e, 'claimBy', 'waze'); return () => { a(); b(); }; }],
            ['the car off', () => { const a = set(e, 'activeName', 'off'), b = set(e, 'vehHeld', true); return () => { a(); b(); }; }], ['nothing up', () => set(e, 'activeName', 'off')]];
        for (const [what, on] of cases) for (const list of [false, true]) { const undo = on(); if (list) await W.press(); const l = said(); if (l.indexOf(NOW) >= 0) bad.push(what + (list ? ' (list)' : '')); undo(); if (list) W.push('W'); W.draw(); }
        ok(!bad.length, '14 no green «now» while it is not drawn', bad.join());
        W.to('simple:hud'); const u = set(W.B.h.client, 'ready', false), hl = said(); u(); ok(hl.indexOf(HNOW) < 0, '14 nor on the HUD'); W.draw(); ok(said().indexOf(HNOW) >= 0, '14 and back once it is');
        // the line of state: the reason in the line itself; pressed with nowhere to lead: the words in the card
        const ph = W.p.status.phrase, F = ['Cluster renderer not found: install it from the Store and restart iDrive', 'HUD did not start: details in More › About', 'Error on the cluster: details in More › About', 'Part of the car\'s data is stuck: it comes back after an iDrive restart'], vague = PT.L('Something is wrong'); const poor = [];
        for (const k of F.map((x) => PT.L(x)).concat(PT.L('{0} instead of {1}: the theme did not open', 'Track', 'Rally'))) { W.p.status.phrase = () => ({ tone: 'fault', text: k }); W.to('simple:cluster'); const l = said(), line = l[0]; if (line === vague || /Опис|О приложении/.test(line)) poor.push(line); const t = W.cv.targets.find((q) => q.key === 'simple:state'); t.run(); W.draw(); if (W.p.top().v !== 'simple' || W.p.top().f !== 'state' || W.at() !== 'simple:state') poor.push('leads to ' + W.p.top().v + ' ' + W.at()); W.p.stack = [W.p.stack[0]]; }
        W.p.status.phrase = ph; W.draw(); ok(!poor.length, '14 a fault says itself, and pressed shows its words here', poor.join(' | '));
        // the pictures: Track has its map while it is there; Russian words; small ones drawn down pixel by pixel
        const Pics = W.p.pics, names = [], sm = Pics.small, bg = Pics.big; ['small', 'big'].forEach((k) => { const f = k === 'small' ? sm : bg; Pics[k] = function (t, n) { names.push(k + ' ' + n[0]); return f.apply(this, arguments); }; });
        const seen = (k) => { names.length = 0; W.to(k); W.draw(); return names.join(); }, last = () => names.filter((n) => /^big/.test(n)).pop();
        ok(/small simple\/track\+map\.ru/.test(seen('simple:cluster')) && /big simple\/track\+map\.ru/.test(names.join()), '14 the map on the dials: Track is shown with it', names.join());
        W.to('simple:map'); await W.press(); seen('simpleMap:both'); const w1 = last(); seen('simpleMap:none'); const w2 = last(); ok(/simple\/track\+map\.ru/.test(w1) && /simple\/track\.ru/.test(w2), '14 «Карта телефона»: his Track with the map, and without it', w1 + ' ' + w2); W.push('W');
        st.cluster = 0; ok(!/map/.test(seen('simple:cluster')) && /simple\/track\.ru/.test(names.join()), '14 no map on the dials: Track without it, in Russian', names.join()); st.cluster = 1;
        W.to('simple:more'); await W.press(); W.to('simpleMore:units'); await W.press(); names.length = 0; W.turn(1); W.draw(); ok(/big simple\/track\+us/.test(names.join()), '14 the units: the picture in miles', names.join()); W.push('W'); W.push('W');
        const T = require(path.join(SHARED, 'theme_load.js')), P2 = new (require(path.join(SHARED, 'simple_pics.js')))(() => {}), no = [], data = require(path.join(SHARED, 'hud_data.js')).of('panel');
        Object.keys(T.panel).filter((n) => ['bigmap', 'stockmap', 'off'].indexOf(n) < 0 && data.has('previews/' + n + '.json') && !/@|grid|cal$|dials|bmw/.test(n)).forEach((n) => { P2.drop(); const p = P2.big('panel', ['simple/' + n + '.ru'], {}); if (!p || p.w !== 888) no.push(n); });
        ['panel', 'hud'].forEach((d) => fs.readdirSync(path.join(ROOT, 'apps', 'cat_clusters', d, 'simple')).forEach((n) => { P2.drop(); const names = ['simple/' + n.replace(/\.json$/, '')], own = JSON.parse(fs.readFileSync(path.join(ROOT, 'apps', 'cat_clusters', d, names[0] + '.json'), 'utf8')); if (!P2.big(d, names, {}) || (own.small && !P2.small(d, names, {}))) no.push(d + '/' + n); }));
        ok(!no.length, '14 every theme with words has them in Russian', no.join());
        const q = P2.small('hud', ['previews/daily'], { glass: true, fit: [205.04, 88.5] }); ok(!!q && q.exact === true && (q.w === 205 || q.h === 89) && q.w <= 205 && q.h <= 89, '14 a small picture is drawn down to the pixels of its place', J(q)); P2.drop();
        ok(!W.S.errors.length && !clock.thrown.length && !W.cuts.length && !PT.missing().length, '14 no error, nothing cut, no word missing', W.S.errors.concat(clock.thrown, W.cuts.slice(0, 3), PT.missing()).slice(0, 4).join(' // '));
    });
    /* ---------------- 15 what is said is what is set ---------------- */
    const M5 = ['c_hudLayout', 'c_inComfort', 'c_inSport', 'c_inEco', 'c_inSportInd'], four = (v) => ({ c_hudLayout: v, c_inComfort: v, c_inSport: v, c_inEco: v });
    const walk = async (o) => {
        // his engine's figures are there: the page asks nothing of its own
        const W = await world(Object.assign({}, o, { values: Object.assign({ c_badge: 'M135i', engineNm: 450, engineKw: 225, redline: 6500, tankLitres: 50 }, o.values) }));
        W.turn(1); await W.mode('comfort'); W.five = () => M5.map((k) => W.store.get(k)).join();
        W.ind = async () => { W.A.h.sportIndSeen = true; W.A.h.driveVariant = 'individual'; await W.mode('sport'); };
        W.yes = async (ms) => { for (let i = 0; i < 4 && W.p.confirm && W.at() !== 'confirm:yes'; i++) W.turn(1); await W.press(ms || 1000); };
        W.hit = async (k, ms) => { const t = W.cv.targets.find((q) => q.key === k); if (!t) throw new Error('no target ' + k + ' among ' + W.cv.targets.map((q) => q.key).join(' ')); t.run(); await clock.tick(1); W.draw(); await W.wait(ms || 500); };
        W.line = async () => { W.p.confirm = null; W.p.stack.length = 1; W.p.top().f = 'cluster'; W.draw(); await W.hit('simple:state'); };
        return W;
    };
    /** After it: every mode has v, SPORT INDIVIDUAL goes with SPORT, and the next pick sets them all again. */
    const all = async (W, v, what) => {
        const five = W.five(); W.p.confirm = null; W.p.stack.length = 1; W.p.open({ v: 'simpleThemes' }); W.draw(); W.to('simpleThemes:cruise'); W.none(); await W.press(1000);
        ok(five === [v, v, v, v, 'same'].join() && W.five() === 'cruise,cruise,cruise,cruise,same', '15 ' + what, five + ' then ' + W.five());
    };
    const p15 = (name, fn) => part('15 ' + name, async () => { await fn(); ok(!clock.thrown.length && !PT.missing().length, '15 ' + name + ': no error, no word missing', clock.thrown.concat(PT.missing()).slice(0, 3).join(' // ')); });
    for (const ind of [false, true]) {
        const who = ind ? ' (SPORT INDIVIDUAL)' : ' (COMFORT)';
        await p15('the line' + who, async () => {
            let W = await walk({ values: four('rally') }); if (ind) await W.ind(); W.none();
            await W.line(); await W.yes(75000);
            ok(!W.writes.length && W.A.h.activeName === 'rally', '15 the line «нажмите, чтобы начать пробу»' + who + ': its trial writes nothing', W.keys() + ' ' + W.A.h.activeName);
            await all(W, 'rally', 'and all modes are alike as before' + who);
            W = await walk({ values: four('rally') }); if (ind) await W.ind(); W.g._refuse('panel', 'rally', W.g._load('panel', 'rally').fp, 'draw'); await W.wait(500);
            await W.line(); ok(W.p.top().v === 'simpleThemes', '15 «тема снята, выберите другую»' + who + ' opens «Приборы»', W.p.top().v); W.to('simpleThemes:gt3'); await W.press(1000); await all(W, 'gt3', 'and a pick there sets all' + who);
            for (const b of ['guard:cluster', 'guard:sure']) {
                W = await walk({ values: Object.assign({ h_on: false }, four('gt3')) }); if (ind) await W.ind(); W.g._car = () => null; W.g.gone('panel'); await W.wait(1500); await W.line(); await W.hit(b);
                if (b === 'guard:cluster') { ok(W.p.top().v === 'simpleThemes', '15 a loss' + who + ': «Темы приборов» is «Приборы»', W.p.top().v); W.to('simpleThemes:track'); await W.press(1000); }
                await all(W, 'track', 'a loss, ' + b + who + ': all modes');
            }
            W = await walk({}); if (ind) await W.ind(); W.p.open({ v: 'simpleThemes' }); W.draw(); W.to('simpleThemes:rally'); await W.press(300); await W.yes(3000); W.p.stack.length = 1; W.draw(); W.g.broke('panel', 'rally', 'draw'); W.A.h._rebuild(); await W.wait(500);
            await W.line(); ok(W.p.top().v === 'guardTrial', '15 a trial that broke' + who + ': the line tells of it', W.p.top().v); await W.hit('gtrial:again');
            if (!W.p.confirm) { ok(W.p.top().v === 'simpleThemes' && W.p.top().f === 'rally', '15 «Попробовать ещё раз»' + who + ' leads to its row', W.p.top().v + ' ' + W.p.top().f); await W.press(500); }
            await W.yes(75000); await all(W, 'rally', 'tried again and passed' + who + ': all modes');
        });
    }
    await p15('a mode of its own', async () => {
        const W = await walk({ values: { c_inSport: 'gt3', h_on: false } }); await W.ind(); await W.wait(65000); W.g._car = () => null; W.g.gone('panel'); await W.wait(1500); await W.line();
        const said = []; const tx = W.p.button; W.p.button = function (cv, x, y, w, h, t, r, k) { said.push(k + '=' + t); return tx.apply(this, arguments); }; W.draw(); W.p.button = tx;
        ok(said.some((s) => /^guard:sure=Track · SPORT INDIVIDUAL$/.test(s)), '15 the modes differ: the button «Track» names the mode it is for', said.join()); W.none(); await W.hit('guard:sure', 1000);
        ok(W.five() === 'track,track,gt3,track,track' && W.keys() === 'c_inSportInd', '15 and sets that one', W.five());
        const N = await walk({ values: { c_hudLayout: 'gt3', c_inSport: 'gt3', h_on: false } }); await N.mode(null); await N.wait(65000); N.g._car = () => null; N.g.gone('panel'); await N.wait(1500); await N.line();
        const no = []; const bt = N.p.button; N.p.button = function (cv, x, y, w, h, t, r, k) { no.push(k + '=' + t); return bt.apply(this, arguments); }; N.draw(); N.p.button = bt; N.none(); await N.hit('guard:sure', 1000);
        ok(no.indexOf('guard:sure=Track · ' + PT.L('until the drive mode is known')) >= 0 && N.keys() === 'c_hudLayout', '15 the mode not known yet: the button says so, and sets what holds until then', no.join() + ' ' + N.keys());
        // both displays off: three buttons, and the longest words of the first are whole
        for (const [m, mode] of [['ind', 'SPORT INDIVIDUAL'], [null, PT.L('until the drive mode is known')]]) {
            const T = await walk({ values: { c_hudLayout: 'gt3', c_inSport: 'gt3', h_on: true } }); if (m) await T.ind(); else await T.mode(null); await T.wait(65000); T.g._car = () => null; T.g.gone('panel'); T.g.gone('hud'); await T.wait(1500); await T.line();
            T.p.cuts = 0; T.p.cutList = []; T.draw(); const at = T.cv.targets.filter((t) => /^guard:/.test(t.key));
            ok(at.map((t) => t.key).join() === 'guard:sure,guard:cluster,guard:hud' && !T.p.cuts && at.every((t, k) => !k || t.x >= at[k - 1].x + at[k - 1].w) && at[2].x + at[2].w <= 1584.5, '15 «Track · ' + mode + '» beside two more buttons: whole', T.p.cutList.join() + ' ' + at.map((t) => [t.key, t.x, t.w]).join(' | '));
        }
    });
    await p15('after «Как раньше»', async () => {
        const W = await walk({}); await W.ind(); W.p.open({ v: 'main' }); W.draw(); W.p.chooseLayout(W.p.E.cluster, W.p.lookKey(W.p.E.cluster), 'gt3'); await W.wait(500);
        ok(W.five() === 'track,track,track,track,gt3', '15 the former page sets one mode, as ever', W.five()); W.p.back(); W.p.open({ v: 'simpleThemes' }); W.draw();
        const said = [], tx = W.p.tx; W.p.tx = function (cv, t) { said.push(String(t)); return tx.apply(this, arguments); }; W.draw(); W.p.tx = tx;
        ok(said.indexOf(PT.L('changes it for {0}', 'SPORT INDIVIDUAL')) >= 0, '15 back on «Приборы»: it says for which mode', said.slice(0, 8).join('|')); W.to('simpleThemes:cruise'); await W.press(1000); ok(W.five() === 'track,track,track,track,cruise', '15 and sets that one', W.five());
        W.p.stack.length = 1; W.p.open({ v: 'main' }); W.g.gone('panel'); await W.wait(1500); W.p.open({ v: 'guard' }); W.draw(); W.p.confirm = null; await W.hit('guard:cluster'); ok(W.p.top().v === 'gallery', '15 on the former page «Темы приборов» is its gallery', W.p.top().v);
    });
    await p15('out of a calibration', async () => {
        const W = await walk({ values: { c_inSport: 'gt3' } }); W.p.status.mark('calPrev', { cluster: { hudLayout: 'track', byMode: true } }); W.store.set('c_byMode', false); W.store.set('c_hudLayout', 'grid'); await W.wait(500); W.p.open({ v: 'simpleThemes' }); W.draw();
        const said = [], tx = W.p.tx; W.p.tx = function (cv, t) { said.push(String(t)); return tx.apply(this, arguments); }; W.draw(); W.p.tx = tx;
        ok(said.indexOf(PT.L('changes it for {0}', 'COMFORT')) >= 0, '15 in a calibration, the modes differ: the list says which one it is for', said.slice(0, 8).join('|')); W.to('simpleThemes:cruise'); await W.press(1000); ok(W.five() === 'track,cruise,gt3,track,same' && W.store.get('c_byMode') === true, '15 and sets that one', W.five());
    });
    await p15('the HUD', async () => {
        const W = await walk({ values: { h_byMode: true, h_inComfort: 'daily', h_inSport: 'daily', h_inEco: 'daily' } }); W.g.gone('hud'); await W.wait(1500); await W.line(); await W.hit('guard:hud'); ok(W.p.top().v === 'simpleHud', '15 the HUD after a loss: «Виды HUD» is the list «HUD»', W.p.top().v); W.to('simpleHud:cruise'); W.none(); await W.press(1000);
        ok(W.keys() === 'h_inComfort' && W.B.h.activeName === 'cruise', '15 which names COMFORT and sets it', W.keys() + ' ' + W.B.h.activeName);
    });
    await p15('a refusal, a question', async () => {
        let W = await walk({}); W.lever = 'D'; W.kmh = 60; await W.wait(1500); W.p.open({ v: 'simpleThemes' }); W.draw(); W.to('simpleThemes:rally'); W.none();
        for (const gap of [0, 100, 200, 350]) { W.p.confirm = null; W.draw(); await clock.tick(500); W.to('simpleThemes:rally'); await W.press(); if (gap) await clock.tick(gap); W.S.press(); await clock.tick(1); const q = W.p.confirm; ok(!!q && q.one === true, '15 a refusal on the road, the knob pressed twice within ' + gap + ' ms: it is still there', !!q); }
        await W.wait(500); ok(W.at() === 'confirm:yes', '15 then its button has the controller', W.at()); await W.press(); ok(!W.p.confirm && !W.writes.length, '15 and closes it', W.keys());
        W = await walk({}); W.p.open({ v: 'simpleThemes' }); W.draw(); W.to('simpleThemes:rally'); await W.press(300); W.store.set('c_inSport', 'gt3'); await W.wait(300); await W.yes(75000); await W.yes(75000); ok(W.five() === 'track,rally,gt3,track,same', '15 SPORT set under the question, yes to that and to the one asked anew: it is kept', W.five());
    });
    /* ---------------- 16 his own dashboards ---------------- */
    const UserDash = require(path.join(SHARED, 'user_dash.js')), DashCore = require(path.join(SHARED, 'dash')), crypto = require('crypto'), OWN = ['u_aaaaaa', 'u_bbbbbb', 'u_cccccc'];
    const own = async (o) => {
        const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'simple_check-own-')), ud = new UserDash({ dataDir: dir, version: '0.47.0', log: { info() {}, warn() {}, error() {}, debug() {} } }); ud.open();
        for (const id of OWN) { const d = DashCore.blank(id); d.rev = 1; d.name = 'Проба ' + (OWN.indexOf(id) + 1); const body = Buffer.from(J(d)); await ud.take({ id, rev: 1, sha: crypto.createHash('sha256').update(body).digest('hex'), bytes: body.length, name: d.name, need: [] }, body); }
        await ud.io;
        const W = await walk(Object.assign({ dash: ud }, o)); W.ud = ud;
        W.pass = async () => { if (!ud.trial) throw new Error('no trial'); ud.trial.up = UserDash.TRIAL_MS - 100; await W.wait(1500); await ud.io; };
        W.list = (set) => { W.p.confirm = null; W.p.stack.length = 1; W.p.open(set ? { v: 'simpleThemes', set } : { v: 'simpleThemes' }); W.draw(); };
        W.rmdir = () => { fs.readdirSync(dir).forEach((f) => { try { fs.unlinkSync(path.join(dir, f)); } catch (e) { try { fs.readdirSync(path.join(dir, f)).forEach((g) => fs.unlinkSync(path.join(dir, f, g))); fs.rmdirSync(path.join(dir, f)); } catch (x) { /* left */ } } }); try { fs.rmdirSync(dir); } catch (e) { /* left */ } };
        return W;
    };
    for (const by of [true, false]) await part('16 own dashboards, by mode ' + by, async () => {
        const who = by ? ' (modes alike)' : ' (one for all)', KEYS = by ? ALL : 'c_hudLayout', W = await own({ values: { c_byMode: by } });
        W.list(); W.none(); ok(OWN.every((id) => W.p.top().places.indexOf(id) >= 0), '16 every one has its row on «Приборы»' + who, W.p.top().places.join());
        W.to('simpleThemes:' + OWN[0]); await W.press(500); ok(!!W.ud.trial && W.ud.trial.id === OWN[0] && !W.writes.length && W.p.top().v === 'ownTrial', '16 a new one pressed: its trial, nothing written' + who, W.p.top().v + ' ' + W.keys()); await W.pass();
        ok(W.keys() === KEYS && W.A.h.activeName === OWN[0], '16 passed: it is set as a theme of ours would be' + who, W.keys() + ' ' + W.A.h.activeName);
        W.list(); W.to('simpleThemes:' + OWN[1]); await W.press(500); W.list(); W.to('simpleThemes:' + OWN[0]); W.none(); await W.press(1000); ok(!W.ud.trial && !W.writes.length && W.A.h.activeName === OWN[0], '16 the chosen one pressed in the trial of another: it is back at once' + who, J([!!W.ud.trial, W.keys(), W.A.h.activeName]));
        W.none(); await W.press(1000); ok(!W.writes.length && !W.builds, '16 the chosen one pressed as it stands: nothing' + who, W.keys() + ' ' + W.builds);
        W.g.gone('panel'); await W.wait(1500); const down = W.A.h.activeName; W.list(); W.to('simpleThemes:' + OWN[0]); await W.press(1000);
        ok(down === 'off' && W.A.h.activeName === OWN[0] && !W.g.held('panel'), '16 after a loss, in P: its row brings it back' + who, J([down, W.A.h.activeName, W.g.held('panel')]));
        W.to('simpleThemes:gt3'); await W.press(1000); W.none(); W.to('simpleThemes:' + OWN[0]); await W.press(1000); ok(W.A.h.activeName === OWN[0] && W.keys() === KEYS && !W.ud.trial, '16 a proved one that is not chosen: set at once' + who, W.keys() + ' ' + W.A.h.activeName);
        W.lever = 'D'; W.kmh = 60; await W.wait(1500); W.list(); W.none(); W.to('simpleThemes:' + OWN[2]); await W.press(300); ok(!!W.p.confirm && W.p.confirm.one === true && !W.ud.trial && !W.writes.length, '16 a new one on the road: why not, in words' + who, J(W.p.confirm && W.p.confirm.lines));
        W.lever = 'P'; W.kmh = 0; await W.wait(3000); const it = W.ud.items.get(OWN[2]); W.ud._bad(it, it.fresh, 'json'); await W.wait(500); W.list(); W.to('simpleThemes:' + OWN[2]); await W.press(300); ok(!!W.p.confirm && W.p.confirm.one === true && !W.writes.length, '16 a refused one: why, in words' + who, J(W.p.confirm && W.p.confirm.lines));
        if (by) { W.list('inSport'); ok(OWN.every((id) => W.p.top().places.indexOf(id) >= 0), '16 they are in a mode\'s own list too'); W.none(); W.to('simpleThemes:inSport:' + OWN[1]); await W.press(500); await W.pass(); ok(W.keys() === 'c_inSport' && W.store.get('c_inSport') === OWN[1], '16 passed there: for that mode alone', W.keys()); }
        ok(!W.cuts.length && !PT.missing().length && !W.S.errors.length && !clock.thrown.length, '16 nothing cut, no error, no word missing' + who, W.cuts.slice(0, 3).concat(PT.missing(), W.S.errors, clock.thrown).slice(0, 4).join(' // ')); W.ud.close && W.ud.close(); W.rmdir();
    });
    await part('16 the line', async () => {
        const W = await own({}); await W.line(); ok(W.p.top().v === 'simpleThemes' && OWN.indexOf(W.p.top().f) >= 0, '16 «Новые приборы» in the line: to its row on «Приборы»', W.p.top().v + ' ' + W.p.top().f); W.p.stack.length = 1; W.p.open({ v: 'main' }); W.draw(); W.p.openLooks(W.p.E.cluster, OWN[0], true); W.draw(); ok(W.p.top().v === 'gallery' && W.p.top().tab === 'own', '16 on the former page: its gallery'); W.ud.close && W.ud.close(); W.rmdir();
    });
    /* ---------------- 17 the cameras and Cat Link ---------------- */
    /** The texts of the page as it is drawn. */
    const said = (W) => { const l = [], tx = W.p.tx; W.p.tx = function (cv, t) { l.push(String(t)); return tx.apply(this, arguments); }; W.draw(); W.p.tx = tx; return l; };
    await part('17 the cameras given to Cat Link', async () => {
        const st = { role: 'here', why: '' }, desk = (store) => ({ given: (r) => r === 'cams' && st.role !== 'here', drawn: () => st.role !== 'here', view: () => Object.assign({ given: st.role === 'given' || st.role === 'silent' ? ['cams'] : [], home: st.role === 'back' ? ['cams'] : [], wait: st.role === 'back' ? { cams: 'letgo' } : {}, off: {}, holds: { rec: false, cams: st.role !== 'silent', faults: false }, here: st.role !== 'silent', silent: st.role === 'silent', back: st.role === 'back', starting: false }, st.more),
            // as link_desk.js: the owner's own switch goes on in another setting
            give() { st.role = 'given'; st.more = undefined; if (store.get('camsDraw') === undefined) store.set('camsDraw', store.get('camsOn') !== false); store.set('camsOn', false); }, take() { st.role = 'here'; st.more = undefined; store.set('camsOn', store.get('camsDraw') !== false); store.set('camsDraw', undefined); } });
        desk.cams = (link, store) => ({ cams: {}, cfg: () => ({ on: store.get(link.given('cams') ? 'camsDraw' : 'camsOn') !== false, where: store.get('camsWhere') || 'both', tol: 5 }), route: () => ({ r: 'line' }), view: () => ({ link: link.given('cams'), fresh: true, why: st.why, data: { src: 'server', built: '2026-12-20', ageDays: 1, checked: Date.now() }, dl: {}, pos: { state: 'ok', ageS: 1 } }) });
        const L = PT.L;
        for (const where of ['both', 'cluster', 'hud', 'none']) {
            const W = await world({ link: desk, values: { camsWhere: where === 'none' ? 'both' : where, camsOn: where !== 'none', camsWarn: 500, camsRed: false } }), words = { both: 'dials and HUD', cluster: 'the dials', hud: 'HUD', none: 'are off' }[where], bad = [], was = { on: W.store.get('camsOn'), where: W.store.get('camsWhere'), warn: W.store.get('camsWarn') };
            const main = (what) => { W.p.stack.length = 1; W.p.confirm = null; W.to('simple:cams'); const l = said(W); if (l.indexOf(where === 'hud' ? 'HUD' : L(words)) < 0) bad.push(what + ': the row says ' + l.filter((x) => /камер|прибор|HUD|выкл/i.test(x)).join('|')); return l; };
            W.turn(1); const l1 = main('here'); if (l1.indexOf(L('So it is now')) < 0) bad.push('here: no «so it is now»');
            W.to('simple:cams'); await W.press(); if (!W.p.top().places.some((k) => k === 'warn') || W.p.top().places.indexOf('link') >= 0) bad.push('here: ' + W.p.top().places.join());
            W.p.link.give(); W.none(); const l2 = main('given'); if (where !== 'none' && l2.indexOf(L('Cat Link decides on the cameras')) < 0) bad.push('given: not said on the card');
            if (l2.indexOf(L('{0} m', 500)) >= 0) bad.push('given: 500 m on the picture'); W.to('simple:cams'); await W.press(); const pl = W.p.top().places.slice(); if (pl.indexOf('warn') >= 0 || W.at() !== 'simpleCams:link') bad.push('given: ' + pl.join() + ' at ' + W.at());
            const got = said(W); if (got.indexOf(L('Warn from')) >= 0) bad.push('given: «Предупреждать за» shows');
            for (const k of ['both', 'cluster', 'hud', 'none']) { W.to('simpleCams:' + k); const l = said(W); if ((k === where) === (l.indexOf(L('Can\'t be changed now')) >= 0)) bad.push('given: ' + k + ' not true'); await W.press(300); W.push('E'); const t = W.cv.targets.find((q) => q.key === 'simpleCams:' + k); t.run(); W.draw(); }
            if (W.writes.length || W.p.confirm) bad.push('given: wrote ' + W.keys()); W.to('simpleCams:link'); await W.press(300); if (W.p.top().v !== 'cams') bad.push('given: leads to ' + W.p.top().v);
            if (where === 'both') { st.why = 'off'; main('off there'); if (said(W).indexOf(L('Switched off in Cat Link')) < 0) bad.push('off in Cat Link: not said'); st.why = ''; st.role = 'silent'; if (said(W).every((x) => x.indexOf(L('Cat Link is silent')) < 0)) bad.push('silent: not said'); st.role = 'back'; W.to('simple:cams'); await W.press(); if (W.p.top().places.indexOf('link') < 0) bad.push('letting go: its rows can be pressed'); st.role = 'given'; }
            W.p.stack.length = 1; W.p.open({ v: 'simpleMore' }); W.draw(); if (W.p.top().places.some((k) => /camsRed/.test(k))) bad.push('given: «Вы меняли» has which cameras');
            W.p.link.take(); if (W.store.get('camsOn') !== was.on || W.store.get('camsWhere') !== was.where || W.store.get('camsWarn') !== was.warn) bad.push('taken back: another state'); const l3 = main('back'); if (l3.indexOf(L('So it is now')) < 0) bad.push('back: no «so it is now»'); W.to('simple:cams'); await W.press();
            const next = where === 'hud' ? 'cluster' : 'hud'; W.none(); W.to('simpleCams:' + next); await W.press(300); if (W.store.get('camsWhere') !== next || W.store.get('camsOn') !== true || W.store.get('camsDraw') !== undefined) bad.push('back: a press sets ' + W.keys());
            ok(!bad.length, '17 here, given, taken back (' + where + '): the card is true, nothing is set meanwhile', bad.join(' // ')); ok(!W.cuts.length && !PT.missing().length && !W.S.errors.length, '17 nothing cut, no word missing (' + where + ')', W.cuts.slice(0, 3).concat(PT.missing(), W.S.errors).slice(0, 3).join(' // '));
        }
        // a row drawn before the grant, pressed after it and before the page has drawn again
        for (const [row, opt] of [['hud'], ['none'], ['cluster'], ['warn', 1], ['warn', 3]]) for (const role of ['given', 'back']) {
            st.role = 'here'; const W = await world({ link: desk, values: { camsWhere: 'both', camsOn: true, camsWarn: 500 } }); W.to('simple:cams'); await W.press(); W.to('simpleCams:' + row); if (opt !== undefined) { await W.press(); W.to('simpleCams:opt:' + opt); }
            W.p.link.give(); st.role = role; W.none(); W.S.press(); const own = W.writes.filter((k) => k !== 'camsOn' || W.store.get('camsOn') !== false), q = W.p.confirm; await clock.tick(1); W.draw();
            ok(!own.length && W.store.get('camsOn') === false && W.store.get('camsWhere') === 'both' && W.store.get('camsWarn') === 500 && !!q && q.one === true && q.lines[0] === L(role === 'given' ? 'Cat Link decides on the cameras' : 'The cameras will be here') + '.', '17 «' + row + (opt === undefined ? '' : ' ' + opt) + '» pressed right after the grant (' + role + '): nothing is written, and it is said', W.keys() + ' ' + J(q && q.lines));
            ok(!W.cuts.length && !PT.missing().length, '17 the words of it whole', W.cuts.concat(PT.missing()).join());
        }
        // what 0.46.0 says on its main screen and on its cameras' card, in each trouble: the simple page says the same, or leads there
        const T = require(path.join(SHARED, 'simple_text.js')), PL = require(path.join(SHARED, 'page_link.js')), cap = (t) => t.charAt(0).toUpperCase() + t.slice(1), plain = (t) => { const q = T.PLAIN.find((x) => L(x[0]).toLowerCase() === t.toLowerCase()); return q ? L(q[1]) : t; };
        for (const lang of ['ru', 'en']) {
            kitReq('i18n').forceLanguage(lang); const bad = [], lines = {};
            for (const [what, role, more, why, tone] of [['well', 'given', {}, '', 'green'], ['it warns of none', 'given', { dead: true }, '', 'amber'], ['switched off there', 'given', { off: { cams: true } }, 'off', 'grey'], ['the law', 'given', { dead: true }, 'law', 'grey'], ['silent', 'silent', {}, '', 'amber'],
                ['no memory', 'given', { mute: true, silent: true, holds: {} }, '', 'amber'], ['coming back', 'back', {}, '', 'grey'], ['coming back, it warns on', 'back', { warns: true }, '', 'green'], ['coming back, long', 'back', { long: true }, '', 'grey'], ['coming back, no room', 'back', { wait: { cams: 'flash' } }, '', 'amber'], ['coming back, no memory', 'back', { wait: { cams: 'shm' } }, '', 'amber'],
                ['the recording off there', 'given', { given: ['rec', 'cams'], off: { rec: true } }, '', 'green'], ['it has no room', 'given', { given: ['rec', 'cams'], trouble: 'flash' }, '', 'green'], ['it does not record', 'given', { given: ['rec', 'cams'], idle: true }, '', 'green'], ['it cannot send', 'given', { given: ['rec', 'cams'], holds: { rec: true, cams: true }, trouble: 'server' }, '', 'green'],
                ['all silent', 'silent', { given: ['rec', 'cams'] }, '', 'amber'], ['not known who', 'given', { lost: true }, '', 'green'], ['the recording waits', 'back', { home: ['rec', 'cams'], wait: { rec: 'flash', cams: 'flash' } }, '', 'amber']]) {
                st.role = 'here'; st.why = ''; st.more = undefined; const W = await world({ link: desk, values: { camsWhere: 'both', camsOn: true, recOn: false, uiLanguage: lang } }); W.p.link.give(); st.role = role; st.more = more; st.why = why;
                W.p.link.given = (r) => (r === 'cams' ? true : r === 'rec' ? W.p.link.view().given.concat(W.p.link.view().home).indexOf('rec') >= 0 : false); const card = W.p.camsPage.cardLine(W.p), main = PL.main(W.p), v = W.p.link.view();
                W.to('simple:cams'); const l = said(W), its = v.given.indexOf('cams') >= 0, who = L(its ? 'Cat Link decides on the cameras' : 'The cameras will be here'), foot = card.tone === 'green' ? who : cap(plain(card.text)); if (card.tone !== tone) bad.push(what + ': the card is ' + card.tone);
                if (l.indexOf(foot) < 0 || (card.tone !== 'green' && l.indexOf(who) >= 0)) bad.push(what + ': the card says ' + l.slice(-4).join('|') + ', not ' + foot);
                if (main ? l.indexOf(plain(main)) < 0 : l.some((t) => /Cat Link (молчит|не |is silent|does|cannot)/.test(t) && t !== foot)) bad.push(what + ': the line says ' + l[0] + ', not ' + main); lines[main || '-'] = 1;
                if (main) { await W.hit1('simple:state'); if (W.p.top().v !== 'server') bad.push(what + ': the line leads to ' + W.p.top().v); W.p.back(); W.draw(); }
                W.to('simple:cams'); await W.press(); W.to('simpleCams:link'); const m = said(W); if (m.indexOf(who) < 0 || m.indexOf(L(its ? 'The cameras will be here' : 'Cat Link decides on the cameras')) >= 0) bad.push(what + ': the list is headed ' + m.slice(0, 6).join('|'));
                if (card.tone !== 'green' && m.indexOf(foot) < 0) bad.push(what + ': the list does not say ' + foot); W.S.press(); await clock.tick(1); W.draw(); if (W.p.top().v !== 'cams') bad.push(what + ': the list leads to ' + W.p.top().v);
                if (W.writes.some((k) => /^cams/.test(k) && k !== 'camsOn' && k !== 'camsDraw') || W.cuts.length || W.S.errors.length) bad.push(what + ': ' + W.keys() + ' ' + W.cuts.concat(W.S.errors).slice(0, 2).join(' // '));
            }
            ok(!bad.length && Object.keys(lines).length >= 12, '17 what 0.46.0 says of the trips and the cameras that nobody has is said here too, and each line leads there (' + lang + ')', bad.join(' // ') + ' ' + Object.keys(lines).length);
        }
        kitReq('i18n').forceLanguage('ru'); st.more = undefined; st.why = ''; st.role = 'here';
        { const W = await world({}); W.p.rec = { view: () => ({ store: { lost: { room: { p: 2, t: 1 } } } }) }; W.draw(); const l = said(W); await W.hit1('simple:state'); ok(l.indexOf(L('A part of a trip is lost: press to read why')) >= 0 && W.p.top().v === 'rec', '17 a part of a trip is lost: the line says so, pressed it is the recorder\'s page', l[0] + ' ' + W.p.top().v); }
        { const W = await world({}); W.p.camsPage.cardLine = () => ({ tone: 'amber', text: L('no position from the car') }); const col = [], tx = W.p.tx; W.p.tx = function (cv, t, x, y, z, c) { col.push(t + '=' + c); return tx.apply(this, arguments); }; W.draw(); W.p.tx = tx; const C = require(path.join(SHARED, 'page_style.js')).C; ok(col.indexOf(L('dials and HUD') + '=' + C.amber) >= 0, '17 nobody warns of cameras and it is no choice of his: their row is amber, wherever the controller is', col.filter((x) => x.indexOf(L('dials and HUD')) === 0).join()); }
    });
    /* ---------------- 18 a pick for one mode while the display is switched off ---------------- */
    await part('18 switched off', async () => {
        const L = PT.L, diff = { c_on: false, c_inSport: 'gt3', h_on: false, h_byMode: true, h_inComfort: 'daily', h_inSport: 'sport', h_inEco: 'daily' };
        const at = async (o, list, row) => { const W = await walk({ values: Object.assign({}, diff, o) }); W.p.open(list); W.draw(); W.to(list.v + ':' + (list.set ? list.set + ':' : '') + row); W.none(); return W; }, says = (W, m) => W.p.confirm && W.p.confirm.lines.join(' ').indexOf(L('The themes are switched off now. They will come on in every drive mode, not in {0} alone.', m)) >= 0;
        for (const kmh of [0, 60]) for (const [list, row, key, mode] of [[{ v: 'simpleThemes', set: 'inSport' }, 'cruise', 'c_inSport', 'SPORT'], [{ v: 'simpleThemes' }, 'cruise', 'c_inComfort', 'COMFORT']]) {
            const W = await at({}, list, row), who = ' (' + (list.set || 'Приборы') + ', ' + kmh + ' km/h)'; W.lever = kmh ? 'D' : 'P'; W.kmh = kmh; await W.wait(1500); W.none(); await W.press(500);
            ok(says(W, mode) && !W.writes.length && W.store.get('c_on') === false && W.A.h.activeName === 'off', '18 one mode: the question says that all of them come on, nothing is written yet' + who, J(W.p.confirm && W.p.confirm.lines) + W.keys());
            W.p.back(); W.draw(); ok(!W.p.confirm && !W.writes.length, '18 «Отмена»: nothing' + who, W.keys());
            W.to(list.v + ':' + (list.set ? list.set + ':' : '') + row); await W.press(500); W.turn(1); await W.press(1000);
            ok(W.keys() === key + ' c_on' && W.store.get('c_on') === true && W.A.h.activeName === (list.set ? 'track' : 'cruise'), '18 «Включить»: that mode\'s theme, and the displays' + who, W.keys() + ' ' + W.A.h.activeName);
            ok(!W.cuts.length && !PT.missing().length && !W.S.errors.length, '18 the words whole' + who, W.cuts.concat(PT.missing(), W.S.errors).join(' // '));
        }
        let W = await at({}, { v: 'simpleThemes', set: 'inSport' }, 'rally'); await W.press(500); const one = says(W, 'SPORT') && W.p.confirm.yes === L('Start the trial'); await W.yes(75000);
        ok(one && W.keys() === 'c_inSport c_on' && W.store.get('c_inSport') === 'rally', '18 one that needs its trial: said in the question of the trial, one question', W.keys() + ' ' + J(W.p.confirm));
        W = await at({}, { v: 'simpleThemes', set: 'inSport' }, 'rally'); W.lever = 'D'; W.kmh = 60; await W.wait(1500); W.none(); await W.press(500); ok(!!W.p.confirm && W.p.confirm.one === true && !says(W, 'SPORT') && !W.writes.length, '18 and on the road: the guard\'s refusal alone', J(W.p.confirm && W.p.confirm.lines));
        W = await at({}, { v: 'simpleThemes', set: 'inSport' }, 'off'); await W.press(500); ok(!!W.p.confirm && W.p.confirm.lines[0] === L('The themes are switched off now. They will come on, and in {0} BMW\'s own dials stay.', 'SPORT'), '18 «Как с завода» for one mode', J(W.p.confirm && W.p.confirm.lines)); W.turn(1); await W.press(500); ok(W.keys() === 'c_inSport c_on', '18 and yes', W.keys());
        W = await at({}, { v: 'simpleHud' }, 'cruise'); await W.press(500); ok(!!W.p.confirm && W.p.confirm.lines[0] === L('The HUD is switched off now. It will come on in every drive mode, not in {0} alone.', 'COMFORT') && !W.writes.length, '18 the HUD by mode the same', J(W.p.confirm && W.p.confirm.lines)); W.turn(1); await W.press(1000); ok(W.keys() === 'h_inComfort h_on' && W.B.h.activeName === 'cruise', '18 and yes', W.keys() + ' ' + W.B.h.activeName);
        W = await at({ c_inSport: 'track' }, { v: 'simpleThemes' }, 'cruise'); await W.press(1000); ok(!W.p.confirm && W.keys() === ALL + ' c_on', '18 the modes alike, a pick for all: no question, as ever', W.keys() + J(W.p.confirm));
        W = await at({ c_byMode: false }, { v: 'simpleThemes' }, 'cruise'); await W.press(1000); ok(!W.p.confirm && W.keys() === 'c_hudLayout c_on', '18 one theme for all: no question', W.keys() + J(W.p.confirm));
        W = await at({ c_on: true }, { v: 'simpleThemes', set: 'inSport' }, 'cruise'); await W.press(1000); ok(!W.p.confirm && W.keys() === 'c_inSport', '18 the displays on: no question', W.keys() + J(W.p.confirm));
        ok(!clock.thrown.length && !PT.missing().length, '18 no error, no word missing', clock.thrown.concat(PT.missing()).slice(0, 3).join(' // '));
    });
    /* ---------------- 19 the pictures ---------------- */
    await part('19 the pictures', async () => {
        const rec = kitReq('record'), Pics = require(path.join(SHARED, 'simple_pics.js')), set = rec.setImage; let last = null;
        rec.setImage = function (id, w, h, px) { if (w > 1) last = { w, h, px: Buffer.from(px) }; return set.apply(this, arguments); };
        const big = (n) => { const P = new Pics(() => {}); last = null; P.big('panel', ['simple/' + n], {}); P.drop(); return last; }, px = (q, x, y) => Array.from(q.px.slice((y * q.w + x) * 4, (y * q.w + x) * 4 + 3));
        /** The most that a pixel of the box is off its first one. */
        const flat = (q, x0, y0, x1, y1) => { const a = px(q, x0, y0); let m = 0; for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) px(q, x, y).forEach((v, i) => { m = Math.max(m, Math.abs(v - a[i])); }); return m; };
        for (const [n, x] of [['track+map.ru', 366], ['track+map', 352]]) {
            const q = big(n), lake = px(q, 340, 100), m = flat(q, x, 73, 590, 84);
            ok(m <= 8, '19 ' + n + ': nothing of an older word after the map\'s heading', m);
            ok(lake[2] > lake[0] + 36, '19 ' + n + ': the lake is blue', lake.join());
        }
        const t = big('track+map.ru'), s = big('sport+sport'), r = px(s, 175, 260); ok(flat(t, 142, 195, 300, 206) <= 8, '19 track+map.ru: nor after «ЭТА ПОЕЗДКА»', flat(t, 142, 195, 300, 206));
        ok(r[0] > 150 && r[1] < 0.55 * r[0] && r[2] < 0.55 * r[0], '19 sport+sport: the lit part of the left scale is red', r.join());
        let blue = 0; for (let y = 308; y < 330; y++) for (let x = 60; x < 130; x++) { const c = px(s, x, y); if (c[2] > c[0] + 24) blue++; } ok(!blue, '19 sport+sport: no blue at the clock', blue);
        rec.setImage = set;
    });
    /* ---------------- 21 the language of the labels ---------------- */
    await part('21 the labels', async () => {
        const L = PT.L, rec = kitReq('record'), Pics = require(path.join(SHARED, 'simple_pics.js')), HW = require(path.join(SHARED, 'hud_words.js')), i18n = kitReq('i18n'), apps = path.join(ROOT, 'apps', 'cat_clusters'), seen = [], small = Pics.prototype.small, big = Pics.prototype.big;
        const mute = new Set(); const file = (t, n) => { const f = path.join(apps, t, n + '.json'); return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : {}; }, memo = {}, of = (t, n) => memo[t + n] || (memo[t + n] = file(t, n));
        /** The file a picture came from: the first of its names that has that size. */
        const from = (t, list, size) => list.find((n) => { const p = of(t, n)[size]; return p && (p.z || p.m); });
        Pics.prototype.small = function (t, n, o) { seen.push({ t, n, size: 'small' }); return small.call(this, t, n, o); }; Pics.prototype.big = function (t, n, o) { seen.push({ t, n, size: 'big' }); return big.call(this, t, n, o); };
        /** Whether a picture of that name and size has other words in Russian. */
        const ruOf = (t, n, size) => { const b = n.replace(/^(simple|previews)\//, '').replace(/\.ru$/, ''); return ['simple/' + b + '.ru', 'previews/' + b + '.ru'].some((x) => { const p = of(t, x)[size]; return p && (p.z || p.m); }); };
        try {
            for (const lang of ['ru', 'en']) for (const set of ['auto', 'ru', 'en']) {
                i18n.forceLanguage(lang); const who = ' (page ' + lang + ', labels ' + set + ')', bad = [], count = { panel: 0, hud: 0, ru: 0 };
                const W = await world({ woc: fakeWoc({ cluster: 1, hud: 0, when: 'always' }), values: { uiLanguage: lang, labelLang: set, c_modeLook: true, camsOn: true, camsWhere: 'both' } }), want = { panel: HW.on(W.A.h) === 'ru', hud: HW.on(W.B.h) === 'ru' };
                ok(want.panel === (set === 'auto' ? lang === 'ru' : set === 'ru') && want.hud === (set === 'ru'), '21 what the engines draw' + who, J(want));
                const look = (where) => { seen.splice(0).forEach((q) => { const n = from(q.t, q.n, q.size), map = /(bigmap|stockmap)/.test(n || ''), ru = /\.ru$/.test(n || ''), must = map ? lang === 'ru' : want[q.t]; count[q.t]++; if (ru) count.ru++; if (n && must && !ruOf(q.t, n, q.size)) mute.add(q.t + ' ' + q.size + ' ' + n); if (n && ru !== (must && ruOf(q.t, n, q.size))) bad.push(where + ' ' + q.t + ' ' + q.size + ' ' + n); }); };
                const metres = [], tx = Recorder.prototype.text; Recorder.prototype.text = function (t) { if (/^350 ./.test(t)) metres.push(t); return tx.apply(this, arguments); };
                const walk = async () => { for (let i = 0; i < 40; i++) { const was = W.at(); W.turn(1); await clock.tick(200); W.draw(); if (W.at() === was) break; } };
                seen.length = 0; W.turn(-9); await walk(); look('main');
                for (const v of [{ v: 'simpleThemes' }, { v: 'simpleThemes', set: 'inSport' }, { v: 'simpleThemes', set: 'inEco' }, { v: 'simpleModes' }, { v: 'simpleHud' }, { v: 'simpleMap' }, { v: 'simpleCams' }, { v: 'simpleMore' }]) { W.p.stack = [{ v: 'simple' }]; W.p.open(v); W.draw(); W.turn(-60); await walk(); look(v.v + (v.set || '')); }
                W.store.set('units', 'us'); W.p.stack = [{ v: 'simple' }]; W.p.open({ v: 'simpleThemes' }); W.draw(); await walk(); W.p.stack = [{ v: 'simple' }]; W.p.open({ v: 'simpleMore' }); W.draw(); W.to('simpleMore:units'); await W.press(); W.draw(); const miles = from('panel', seen[seen.length - 1].n, 'big'); look('us'); W.store.set('units', 'metric');
                Recorder.prototype.text = tx;
                ok(miles === 'simple/track+us' + (want.panel ? '.ru' : '') && !bad.length && count.panel > 40 && count.hud > 20 && (want.panel || set === 'ru' || lang === 'ru' ? count.ru > 0 : !count.ru), '21 every picture, large and small, has the words that will be drawn' + who, miles + ' ' + bad.slice(0, 6).join(' // ') + ' ' + J(count));
                const m = want.panel ? '350 м' : '350 m'; ok(metres.length > 3 && metres.every((t) => t === m), '21 the metres of a camera too' + who, Array.from(new Set(metres)).join());
                // the row
                W.p.stack = [{ v: 'simple' }]; W.p.open({ v: 'simpleMore' }); W.draw(); W.to('simpleMore:labels'); W.none(); const head = said(W); await W.press(); const lines = [];
                W.turn(-9); for (let i = 0; i < 3; i++) { seen.length = 0; await clock.tick(200); W.draw(); await clock.tick(200); W.draw(); const q = seen[seen.length - 1], n = q && from(q.t, q.n, q.size); lines.push((/\.ru$/.test(n || '') ? 'ru ' : 'en ') + said(W).find((t) => /(Dials|Words|Приборы:|Приборы и|Слова) ?/.test(t) && /(words|Words|слова|Слова)/.test(t))); W.turn(1); }
                const say = (k) => L(k), auto = lang === 'ru' ? 'ru ' + say('Dials: words in Russian, HUD: in English') : 'en ' + say('Words in English, some warnings in Russian');
                ok(J(lines) === J([auto, 'ru ' + say('Dials and HUD: words in Russian'), 'en ' + say('Dials and HUD: words in English')]), '21 each choice says what it does and shows it' + who, J(lines));
                ok(head.indexOf(L('Labels on the displays')) >= 0 && head.indexOf(set === 'auto' ? L('Same as the page') : set === 'ru' ? 'Русский' : 'English') >= 0 && !W.writes.length, '21 its row says what is set, looking writes nothing' + who, W.keys());
                W.turn(-9); W.turn(set === 'en' ? 1 : 2); await W.press(); ok(W.keys() === 'labelLang' && W.store.get('labelLang') === (set === 'en' ? 'ru' : 'en'), '21 a choice writes that setting alone' + who, W.keys()); seen.length = 0; W.draw(); await clock.tick(400); W.draw(); want.panel = HW.on(W.A.h) === 'ru'; look('after');
                ok(!bad.length && !W.cuts.length && !PT.missing().length && !W.S.errors.length && !clock.thrown.length, '21 and the pictures follow at once, no word cut or missing' + who, bad.concat(W.cuts, PT.missing(), W.S.errors, clock.thrown).slice(0, 4).join(' // '));
            }
        } finally { Pics.prototype.small = small; Pics.prototype.big = big; i18n.forceLanguage('ru'); }
        // the only ones with no Russian version: figures alone, or words that are the same in both; on the small maps nothing but the phone's names, too small to read
        {
            const none = ['auto', 'minimal', 'mview', 'shiftonly', 'sport'].map((n) => 'previews/' + n + '@480x240').concat('simple/daily@480x240').reduce((a, n) => a.concat('hud big ' + n, 'hud small ' + n), ['panel big previews/bmw_map', 'panel small previews/bmw_map', 'panel big simple/sport+sport', 'panel small simple/sport+sport', 'panel small previews/bigmap', 'panel small previews/stockmap']);
            const now = Array.from(mute); ok(now.length === none.length && now.every((n) => none.indexOf(n) >= 0), '21 no picture lacks its Russian words', now.filter((n) => none.indexOf(n) < 0).join() + ' ' + now.length + ' of ' + none.length);
        }
        // and what is put together is that picture: Russian words over the English one, nothing else
        const set = rec.setImage; let last = null; rec.setImage = function (id, w, h, px) { if (w > 1) last = { w, h, px: Buffer.from(px) }; return set.apply(this, arguments); };
        const one = (t, n, size) => { const P = new Pics(() => {}); last = null; P[size](t, [n], {}); P.drop(); return last; }, P0 = require(path.join(SHARED, 'previews.js')), off = [];
        for (const t of ['panel', 'hud']) for (const f of fs.readdirSync(path.join(apps, t, 'previews')).filter((x) => /\.ru\.json$/.test(x))) for (const size of ['big', 'small']) { const n = f.replace('.ru.json', ''), a = one(t, 'previews/' + n + '.ru', size); last = null; P0.get(n, size, t, 'ru'); const b = last, e = one(t, 'previews/' + n, size); if (!a || !b || !a.px.equals(b.px) || a.px.equals(e.px)) off.push(t + ' ' + n + ' ' + size); }
        rec.setImage = set; ok(!off.length, '21 the former page\'s Russian pictures are the same here', off.join());
    });
    /* ---------------- 20 a question does what it said, whatever changes while it is up ---------------- */
    await part('20 a question does what it said', async () => {
        const L = PT.L, diff = { c_inSport: 'gt3', h_byMode: true, h_inComfort: 'daily', h_inSport: 'sport', h_inEco: 'daily' }, LATE = L('Something has changed meanwhile, so once more.');
        const only = (m) => L('For {0} only: the other drive modes stay as they are.', m), off = (m) => L('The themes are switched off now. They will come on in every drive mode, not in {0} alone.', m), hoff = (m) => L('The HUD is switched off now. It will come on in every drive mode, not in {0} alone.', m);
        const CL = { v: 'simpleThemes' }, HU = { v: 'simpleHud' }, OWN3 = { v: 'simpleThemes', set: 'inSport' };
        /** In a world with values o: the row of a list pressed, the question up; what(W) changes, and he answers yes. */
        const ask = async (o, list, row, make) => {
            const W = make ? await make(Object.assign({}, diff, o)) : await walk({ values: Object.assign({}, diff, o) }); if (o.mode !== undefined) await W.mode(o.mode); if (o.rpm !== undefined) { W.rpm = o.rpm; await W.wait(6000); }
            W.p.open(Object.assign({}, list)); W.draw(); W.to(list.v + ':' + (list.set ? list.set + ':' : '') + row); W.none(); await W.press(500); W.lines = () => (W.p.confirm ? W.p.confirm.lines : []); W.says = (t) => W.lines().indexOf(t) >= 0; W.was = W.p.confirm; W.at0 = J(W.lines()); return W;
        };
        const unread = [];
        const then = async (W, what) => {
            await what(W); await W.wait(600); W.up = W.p.confirm === W.was; W.none(); for (let i = 0; i < 4 && W.p.confirm && W.at() !== 'confirm:yes'; i++) W.turn(1); await W.press();
            // a question in place of the one he answered: the knob pressed twice does not answer it unread, nor close it
            const q = W.p.confirm, n = W.writes.length; if (q) { await W.press(50); if (W.p.confirm !== q || W.writes.length !== n || W.g.trial && q === W.was) unread.push(W.at() + ' ' + J(q.lines)); } again += q ? 1 : 0; await W.wait(1000);
        };
        let again = 0;
        // the trial passes: its last moment alone is waited for
        const over = async (W) => { if (W.g.trial) W.g.trial.up = 59900; await W.wait(1500); };
        const set = (k, v) => (W) => W.store.set(k, v), mode = (m) => (W) => W.mode(m), SIX = ['c_on', 'c_byMode', 'c_hudLayout', 'c_inComfort', 'c_inSport', 'c_inEco', 'c_inSportInd'], look = (W, hud) => SIX.filter((k) => !hud || k !== 'c_inSportInd').map((k) => W.store.get(hud ? k.replace('c_', 'h_') : k)).join();
        const clean = (W, what) => ok(!W.cuts.length && !PT.missing().length && !W.S.errors.length && !clock.thrown.length, '20 ' + what + ': the words whole, no error', W.cuts.slice(0, 3).concat(PT.missing(), W.S.errors, clock.thrown).slice(0, 4).join(' // '));
        // one drive mode named, the display off: that mode, and the display on, whatever the mode is by then
        for (const [side, list, row, key, K, say, rest] of [['the dials', CL, 'cruise', 'c_', 'c_inComfort', off, 'true,true,track,cruise,gt3,track,same'], ['the HUD', HU, 'cruise', 'h_', 'h_inComfort', hoff, 'true,true,daily,cruise,sport,daily']]) {
            const o = { [key + 'on']: false }, hud = key === 'h_';
            for (const [what, fn, wrote, rpm] of [['the mode is SPORT by then', mode('sport'), 'on'], ['the mode is ECO PRO by then', mode('eco'), 'on'], ['the mode is not known by then', mode(null), 'on'], ['the engine stopped by then', (w) => { w.rpm = 0; }, 'on'], ['the engine started by then', (w) => { w.rpm = 900; }, 'on', 0], ['switched on elsewhere meanwhile', set(key + 'on', true), '']]) {
                const W = await ask(rpm === 0 ? Object.assign({ rpm }, o) : o, list, row), s0 = W.says(say('COMFORT')); await then(W, fn);
                ok(s0 && W.up && !W.p.confirm && look(W, hud) === rest && W.keys() === K + (wrote ? ' ' + key + 'on' : ''), '20 ' + side + ' off, «not in COMFORT alone», ' + what + ': COMFORT\'s theme and no other', W.at0 + ' ' + look(W, hud) + ' ' + W.keys() + J(W.lines())); clean(W, side + ', ' + what);
            }
            const B = await ask(o, list, row); await then(B, set(key + 'byMode', false));
            ok(!B.writes.length && B.says(LATE) && B.says(L('For every drive mode.')) && B.p.confirm.yes === L('Set it'), '20 ' + side + ' off, one theme for all set elsewhere meanwhile: asked anew, nothing is written', B.keys() + J(B.lines())); await B.yes(500);
            ok(B.keys() === key + 'hudLayout ' + key + 'on' && !B.p.confirm, '20 and yes to that sets it for all', B.keys()); clean(B, side + ', one for all');
            const U = await ask(Object.assign({ mode: null }, o), list, row), un = U.lines()[0] === L(hud ? 'The HUD is switched off now. It will come on in every drive mode.' : 'The themes are switched off now. They will come on in every drive mode.'); await then(U, mode('sport'));
            ok(un && !U.writes.length && U.says(LATE) && U.says(say('SPORT')), '20 ' + side + ', the mode not known at the question and known at the answer: asked anew for that mode', U.at0 + J(U.lines()) + U.keys()); await U.yes(1000); ok(U.keys() === key + 'inSport ' + key + 'on', '20 and yes sets that one', U.keys()); clean(U, side + ', not known');
        }
        // one drive mode named, a theme that needs its trial
        for (const [side, list, row, key, K, say] of [['the dials', CL, 'rally', 'c_', 'c_inComfort', off], ['the HUD', HU, 'retro', 'h_', 'h_inComfort', hoff]]) {
            const hud = key === 'h_', S3 = key + 'inSport', was3 = diff[S3];
            let W = await ask({}, list, row), s0 = W.says(only('COMFORT')); await then(W, mode('sport')); await over(W);
            ok(s0 && W.up && W.keys() === K && W.store.get(K) === row && W.store.get(S3) === was3, '20 ' + side + ', a trial «for COMFORT only», the mode is SPORT by then: COMFORT\'s theme and no other', W.at0 + W.keys() + ' ' + look(W, hud)); clean(W, side + ', a trial');
            for (const [what, rpm] of [['the engine started by then', 0], ['the engine stopped by then', 900]]) { W = await ask({ rpm }, list, row); await then(W, (w) => { w.rpm = rpm ? 0 : 900; }); await over(W); ok(W.up && W.keys() === K && W.store.get(K) === row, '20 ' + side + ', a trial, ' + what + ': what it said', W.keys() + J(W.lines())); clean(W, side + ', a trial, ' + what); }
            W = await ask({}, list, row); await then(W, set(key + 'on', false));
            ok(!W.g.trial && !W.writes.length && W.says(say('COMFORT')) && W.says(LATE), '20 ' + side + ' switched off elsewhere under the question of a trial: asked anew, with what comes on', J(W.lines())); await W.yes(500); await over(W); ok(W.keys() === K + ' ' + key + 'on', '20 and yes does it', W.keys()); clean(W, side + ', switched off');
            W = await ask({}, list, row); W.lever = 'D'; W.kmh = 40; await then(W, async () => {}); ok(!W.g.trial && !W.writes.length && !!W.p.confirm && W.p.confirm.one === true, '20 ' + side + ', he drives off under the question: why not, nothing is begun', J(W.lines())); clean(W, side + ', driving');
            W = await ask({}, list, row); await then(W, (x) => x.g.choose(hud ? 'panel' : 'hud', hud ? 'c_hudLayout' : 'h_hudLayout', hud ? 'sport' : 'retro')); const other = W.g.trial && W.g.trial.t;
            ok(other === (hud ? 'panel' : 'hud') && W.lines().some((l) => l.indexOf(L('The trial of {0} is still running: it breaks off and has to be begun again.', '#').split('#')[1]) >= 0) && W.says(LATE) && !W.writes.length, '20 ' + side + ', a trial began on the other display meanwhile: asked anew, and it is said that it breaks off', J([other, W.lines()])); await W.yes(1000); ok(!!W.g.trial && W.g.trial.name === row, '20 and yes begins this one', J(W.g.trial && W.g.trial.name)); clean(W, side + ', two trials');
            W = await ask({ mode: null }, list, row); s0 = W.says(L('Only until the drive mode is known: the drive modes stay as they are.')); await then(W, mode('eco')); ok(s0 && !W.g.trial && W.says(only('ECO PRO')), '20 ' + side + ', a trial before the mode is known: asked anew when it is', W.at0 + J(W.lines())); clean(W, side + ', a trial, not known');
        }
        // for all of them
        {
            const o = { c_inSport: 'track' };
            let W = await ask(o, CL, 'rally'); await then(W, mode('sport')); await over(W); ok(W.at0.indexOf(only('SPORT')) < 0 && look(W) === 'true,true,rally,rally,rally,rally,same', '20 a trial for all of them, the mode changes: all of them', look(W));
            W = await ask(o, CL, 'rally'); await then(W, set('c_inSport', 'gt3')); ok(!W.g.trial && !W.writes.length && W.says(LATE) && W.says(only('COMFORT')), '20 a trial for all, SPORT gets its own meanwhile: asked anew, for COMFORT alone', J(W.lines())); await W.yes(500); await over(W); ok(look(W) === 'true,true,track,rally,gt3,track,same', '20 and SPORT\'s is kept', look(W)); clean(W, 'for all');
            W = await ask(o, CL, 'rally'); await then(W, set('c_on', false)); await over(W); ok(look(W) === 'true,true,rally,rally,rally,rally,same', '20 a trial for all, switched off elsewhere meanwhile: the theme he asked for comes on, for all', look(W));
            W = await ask(o, CL, 'rally'); await then(W, async () => {}); await W.wait(20000); W.store.set('c_inSport', 'gt3'); await over(W); ok(W.store.get('c_inSport') === 'gt3' && W.store.get('c_inComfort') === 'track' && !W.g.trial, '20 SPORT gets its own in the trial itself: the trial is over, nothing of it is overwritten', look(W));
        }
        // a mode's own list: that mode, whatever happens
        for (const [what, fn, keys] of [['the mode', mode('eco'), 'c_inSport c_on'], ['switched on elsewhere', set('c_on', true), 'c_inSport'], ['ECO PRO set elsewhere', set('c_inEco', 'gt3'), 'c_inSport c_on']]) { const W = await ask({ c_on: false }, OWN3, 'cruise'); await then(W, fn); ok(W.up && W.keys() === keys && W.store.get('c_inSport') === 'cruise', '20 SPORT\'s own list, ' + what + ' changes: SPORT\'s theme alone', W.keys()); }
        { const W = await ask({}, OWN3, 'rally'), s0 = W.says(only('SPORT')); await then(W, set('c_on', false)); ok(s0 && !W.g.trial && W.says(off('SPORT')), '20 SPORT\'s own list, a trial, switched off elsewhere: asked anew', J(W.lines())); await W.yes(500); await over(W); ok(W.keys() === 'c_inSport c_on', '20 and yes', W.keys()); clean(W, 'SPORT\'s own list'); }
        // what the line of state asks: nothing is set by it, a theme set elsewhere meanwhile is not overwritten
        for (const [what, o, key] of [['the theme that waits', { c_inComfort: 'rally' }, 'c_inComfort'], ['another mode\'s theme that waits', { c_inSport: 'rally' }, 'c_inSport']]) {
            let W = await walk({ values: Object.assign({}, diff, o) }); await W.line(); const q = !!W.p.confirm && W.p.confirm.yes === L('Start the trial'); W.store.set(key, 'gt3'); await W.wait(600); W.none(); await W.yes(500); await over(W);
            ok(q && !W.writes.length && W.store.get(key) === 'gt3' && !W.g.trial, '20 the line of state, ' + what + ', another set for it meanwhile: nothing is begun, it is kept', W.keys() + ' ' + look(W));
            W = await walk({ values: Object.assign({}, diff, o) }); await W.line(); await W.mode('eco'); W.none(); await W.yes(500); await over(W); ok(W.store.get(key) === 'rally' && look(W) === 'true,true,track,' + (key === 'c_inComfort' ? 'rally,gt3' : 'track,rally') + ',track,same', '20 the same, the mode changes: its trial, no setting changes', look(W)); clean(W, 'the line of state, ' + what);
        }
        // «Попробовать ещё раз», the modes made different since the trial; the button of «Темы сняты», the mode changed before the page has drawn again
        {
            let W = await walk({}); W.p.open({ v: 'simpleThemes' }); W.draw(); W.to('simpleThemes:rally'); await W.press(300); await W.yes(3000); W.g.broke('panel', 'rally', 'draw'); W.A.h._rebuild(); await W.wait(500); const v = W.p.top().v; W.store.set('c_inSport', 'gt3'); await W.wait(500); W.none(); await W.hit('gtrial:again');
            ok(v === 'guardTrial' && !!W.p.confirm && W.p.confirm.lines.indexOf(only('COMFORT')) >= 0 && !W.writes.length, '20 «Попробовать ещё раз» after SPORT got its own: it says for which one', J(W.p.confirm && W.p.confirm.lines)); await W.yes(500); await over(W); ok(look(W) === 'true,true,track,rally,gt3,track,same', '20 and sets that one', look(W)); clean(W, '«Попробовать ещё раз»');
            W = await walk({}); W.p.open({ v: 'simpleThemes' }); W.draw(); W.to('simpleThemes:rally'); await W.press(300); await W.yes(3000); W.p.stack.length = 1; W.draw(); await W.hit('simple:state'); const v2 = W.p.top().v; W.g.broke('panel', 'rally', 'draw'); W.A.h._rebuild(); await W.wait(500); W.store.set('c_inSport', 'gt3'); await W.wait(500); W.none(); await W.hit('gtrial:again'); await W.yes(500); await over(W);
            ok(v2 === 'guardTrial' && look(W) === 'true,true,track,rally,gt3,track,same', '20 the same from the line of state', v2 + ' ' + look(W));
            W = await walk({ values: { c_inComfort: 'gt3', c_inSport: 'cruise', h_on: false } }); await W.wait(65000); W.g._car = () => null; W.g.gone('panel'); await W.wait(1500); await W.line(); const t = W.cv.targets.find((q) => q.key === 'guard:sure'); W.none(); W.A.h.driveMode = 'sport'; W.B.h.driveMode = 'sport'; t.run(); const none = !W.writes.length; W.draw();
            ok(none && W.p.top().v === 'guard', '20 «Track · COMFORT» pressed as the mode changes: nothing, the button names the new one', W.keys()); W.none(); await W.hit('guard:sure', 1000); ok(W.keys() === 'c_inSport' && W.store.get('c_inSport') === 'track', '20 and sets that', W.keys());
        }
        // a row pressed before the page has drawn again
        {
            const row = async (o, list, k) => { const W = await walk({ values: Object.assign({}, diff, o) }); W.p.open(list); W.draw(); W.to(list.v + ':' + k); W.none(); return W.cv.targets.find((q) => q.key === list.v + ':' + k) && W; }, run = (W, list, k) => W.cv.targets.find((q) => q.key === list.v + ':' + k).run();
            let W = await row({}, CL, 'cruise'); W.A.h.driveMode = 'sport'; run(W, CL, 'cruise'); await W.wait(500); ok(W.keys() === 'c_inComfort', '20 a row drawn «меняется для COMFORT», pressed as the mode changes: COMFORT\'s', W.keys());
            W = await row({}, HU, 'cruise'); W.B.h.driveMode = 'sport'; run(W, HU, 'cruise'); await W.wait(500); ok(W.keys() === 'h_inComfort', '20 the HUD\'s row the same', W.keys());
            W = await row({ c_inSport: 'track' }, CL, 'cruise'); W.store.set('c_inSport', 'gt3'); W.none(); run(W, CL, 'cruise'); const q = W.writes.length; W.draw(); ok(!q && !W.p.confirm, '20 a row drawn for all of them, pressed as SPORT gets its own: nothing, the list says so first', W.keys());
        }
        // his own dashboards
        {
            const fails = (W, id) => { const it = W.ud.items.get(id); W.ud._bad(it, it.fresh, 'draw'); }, done = (W) => { W.ud.close && W.ud.close(); W.rmdir(); }, mk = (o) => own({ values: o });
            let W = await ask({ c_on: false }, CL, OWN[2], async (o) => { const w = await mk(o); fails(w, OWN[2]); await w.wait(300); return w; }); const retry = !!W.was && W.was.yes === L('Try once more');
            ok(retry && W.says(off('COMFORT')), '20 his own dashboard that failed once, the themes off: its question says that they come on everywhere', J(W.was)); await then(W, mode('sport')); ok(!!W.ud.trial, '20 and yes begins its trial', J(W.lines())); await W.pass(); ok(W.keys() === 'c_inComfort c_on', '20 passed in another mode: COMFORT\'s, and no other', W.keys()); clean(W, 'his own'); done(W);
            W = await ask({ c_inSport: 'track' }, CL, OWN[2], async (o) => { const w = await mk(o); fails(w, OWN[2]); await w.wait(300); return w; }); await then(W, set('c_inSport', 'gt3')); ok(!W.ud.trial && W.says(LATE) && W.says(only('COMFORT')), '20 his own for all, SPORT gets its own meanwhile: asked anew', J(W.lines())); await W.yes(500); await W.pass(); ok(look(W) === 'true,true,track,' + OWN[2] + ',gt3,track,same', '20 and SPORT\'s is kept', look(W)); clean(W, 'his own for all'); done(W);
            W = await own({ values: diff }); W.g.choose('hud', 'h_inComfort', 'retro'); await W.wait(500); W.list(); W.to('simpleThemes:' + OWN[0]); W.none(); await W.press(500); W.was = W.p.confirm; W.lines = () => (W.p.confirm ? W.p.confirm.lines : []); W.says = (t) => W.lines().indexOf(t) >= 0; ok(!!W.was && W.says(only('COMFORT')), '20 a new one while the HUD\'s trial runs: its question names the mode', J(W.lines())); await then(W, mode('sport')); await W.pass(); ok(W.keys() === 'c_inComfort', '20 and yes: COMFORT\'s', W.keys()); done(W);
            // «Попробовать ещё раз» under his own one's trial, as the line of state opened it: what it was begun for, as that is now
            for (const [what, fn, all] of [['SPORT got its own since', set('c_inSport', 'gt3'), false], ['the mode is another', mode('sport'), true]]) {
                W = await own({ values: { c_inSport: 'track' } }); W.list(); W.to('simpleThemes:' + OWN[1]); await W.press(1000); if (W.p.confirm) await W.yes(1000); const ran = !!W.ud.trial && Array.isArray(W.ud.trial.key); W.p.stack.length = 1; W.draw(); await W.hit('simple:state'); const v = W.p.top().v;
                W.ud.broke(OWN[1], 'link'); await W.ud.io; await W.wait(500); await fn(W); await W.wait(500); W.none(); await W.hit('trial:again', 1000); const began = !!W.ud.trial, at = W.p.top().v;
                if (all) { await W.pass(); ok(ran && v === 'ownTrial' && began && look(W) === 'true,true,' + OWN[1] + ',' + OWN[1] + ',' + OWN[1] + ',' + OWN[1] + ',same', '20 his own once more, for all of them, ' + what + ': all of them', J([ran, v, began, look(W)])); } else ok(ran && v === 'ownTrial' && !began && !W.writes.length && at === 'simpleThemes', '20 his own once more, ' + what + ': nothing is begun, its row in the list says for which one', J([ran, v, began, at, W.keys()]));
                done(W);
            }
        }
        // Cat Link: what is handed over is what the question said
        {
            const PL = require(path.join(SHARED, 'page_link.js')), st = {}, sent = [], desk = () => ({ given: () => false, drawn: () => false, view: () => Object.assign({ given: [], holds: {}, off: {}, wait: {}, home: [], here: true, noshadow: false, warns: true }, st), give: () => { if (st.no) return st.no; sent.push(st.noshadow ? 'all' : 'some'); return null; }, back: () => { if (st.no) return st.no; sent.push('back'); return null; } });
            desk.cams = (link, store) => ({ cams: {}, cfg: () => ({ on: store.get('camsOn') !== false, where: 'both', tol: 5 }), route: () => ({ r: 'line' }), view: () => null });
            const block = async (o) => { Object.keys(st).forEach((k) => delete st[k]); Object.assign(st, o); sent.length = 0; const W = await world({ link: desk, values: { recOn: true } }); W.p.stack.length = 1; W.p.open({ v: 'simpleMore' }); W.draw(); const cv = W.p.ctx.canvas(1600, 600); cv.targets.length = 0; PL.block(W.p, cv, 800, 78, 400, true); const t = cv.targets.find((q) => q.key === 'srv:link'); t.run(); W.draw(); return W; }, q = (W) => (W.p.confirm ? W.p.confirm.lines.join(' ') : ''), yes = async (W) => { const c = W.p.confirm; W.S.d.focusKey = 'tgt:confirm:yes'; W.p.confirm = null; c.run(); W.draw(); await clock.tick(1); if (W.p.confirm && !W.p.confirm.one) { again++; if (W.at() === 'confirm:yes') unread.push('Cat Link ' + J(W.p.confirm.lines)); } };
            let W = await block({}), a = q(W); st.noshadow = true; await yes(W); ok(a.indexOf(L('It takes the trips and the faults; the cameras later, once both warn alike. One button here takes it all back.')) === 0 && !sent.length && q(W).indexOf(L('It takes the trips, the faults and the cameras. One button here takes it all back.')) === 0, '20 «Передать в Cat Link?», the cameras go at once by then: asked anew, nothing is handed over', a + ' // ' + q(W)); await yes(W); ok(sent.join() === 'all' && !W.p.confirm, '20 and yes', sent.join());
            W = await block({}); W.store.set('recOn', false); await yes(W); ok(!sent.length && q(W).indexOf(L('The recording is off here now. Cat Link will record the trips.')) > 0, '20 the recording switched off here meanwhile: asked anew, with that', q(W)); await yes(W); ok(sent.join() === 'some', '20 and yes', sent.join());
            for (const no of ['trip', 'moving', 'notP', 'gone', 'demo', 'trial']) { W = await block({}); st.no = no; await yes(W); ok(!sent.length && !!W.p.confirm && W.p.confirm.one === true && W.p.confirm.title === L('Nothing was handed over'), '20 handing over, by then «' + no + '»: why not', J(W.p.confirm && W.p.confirm.lines)); }
            W = await block({ given: ['rec'], holds: { rec: true } }); st.given = ['rec', 'cams', 'faults']; await yes(W); ok(sent.join() === 'back', '20 «Записывать снова здесь?», Cat Link took the cameras meanwhile: all of it comes back, as it said', sent.join()); W = await block({ given: ['rec'], holds: { rec: true } }); st.no = 'moving'; await yes(W); ok(!sent.length && W.p.confirm.title === L('Nothing was taken back'), '20 taking back on the road: why not', J(W.p.confirm && W.p.confirm.lines));
        }
        ok(!unread.length && again >= 15, '20 a question after a question: the knob pressed twice neither answers it unread nor closes it', again + ' ' + unread.slice(0, 4).join(' // '));
        // the restart of CarPlay: every rule again at the answer
        { const m = { cluster: 1, hud: 1, when: 'always', lost: 1 }, woc = fakeWoc(m), W = await world({ woc }); woc.ps = {}; W.p.open({ v: 'simpleMap' }); W.draw(); W.to('simpleMap:help'); await W.press(300); const q = W.p.confirm && W.p.confirm.title; woc.restart = () => (m.why ? { ok: false, why: m.why } : (m.asked = 1, { ok: true })); m.why = 'moving'; W.turn(1); await W.press(300); ok(q === L('Restart CarPlay?') && !m.asked && !W.p.confirm, '20 «Перезапустить CarPlay?», he drives off: nothing is sent', J([q, m.asked])); }
    });
    await part('22 the map as it is seen', async () => {
        const L = PT.L, C = require(path.join(SHARED, 'page_style.js')).C, scene = require(path.join(SHARED, 'simple_scene.js')), i18n = kitReq('i18n'), cap = (t) => t.charAt(0).toUpperCase() + t.slice(1), place = scene.place, drawn = [];
        scene.place = function (cv, x, y, w, h, o) { drawn.push(o); return place.apply(this, arguments); };
        try {
            for (const lang of ['ru', 'en']) {
                i18n.forceLanguage(lang); const who = ' (' + lang + ')', st = { cluster: 1, hud: 0, when: 'always' }, W = await world({ woc: fakeWoc(st), values: { uiLanguage: lang, c_byMode: false, c_mapInTheme: true } }), p = W.p, h = W.A.h, names = [], bg = p.pics.big;
                p.pics.big = function (t, n) { names.push(n[0]); return bg.apply(this, arguments); };
                const said = () => { const l = [], tx = p.tx; drawn.length = names.length = 0; p.tx = function (cv, t, x, y, z, c) { l.push([String(t), c]); return tx.apply(this, arguments); }; W.draw(); p.tx = tx; return l; };
                const up = () => !!h.activeName && h.activeName !== 'off', bad = [], count = { now: 0, not: 0 }, now = L('So it is now');
                /** The card and the list with the map's engine and the dials as they are: what stands in the foot, in which colour, and where the picture has a map. seen: [dials, HUD]; line: what is said instead of «now». */
                const look = async (what, seen, line) => {
                    const at = (where, l) => {
                        const foot = l.slice(-1)[0], text = l.map((x) => x[0]).join(' / '), o = drawn[drawn.length - 1] || {}, is = [!!o.cluster, !!o.hud], tell = (t) => bad.push(what + ', ' + where + ': ' + t + ': ' + text.slice(-160));
                        if (line === null) { count.now++; if (foot[0] !== now || foot[1] !== C.live) tell('not «now»'); } else { count.not++; if (l.some((x) => x[0] === now)) tell('a «now»'); if (foot[0].indexOf(cap(line)) !== 0 && text.replace(/ \/ /g, ' ').indexOf(cap(line)) < 0) tell('not «' + line + '»'); if (foot[1] === C.live) tell('green'); }
                        if (J(is) !== J(seen)) tell('the picture ' + J(is)); if (o.draw && names.length && /track\+map/.test(names[names.length - 1]) !== seen[0]) tell(names[names.length - 1]);
                        if (!seen[0] && l.some((x) => x[0] === L('The phone\'s map on both displays'))) tell('on both');
                    };
                    p.stack = [{ v: 'simple' }]; W.draw(); W.turn(1); W.to('simple:map'); at('the card', said());
                    const own = p.get(p.E.cluster, 'mapInTheme') === true || !st.cluster; await W.press(); W.to('simpleMap:' + (st.cluster ? (st.hud ? 'both' : 'cluster') : st.hud ? 'hud' : 'none')); if (own) at('the list', said()); W.push('W');
                };
                W.turn(1);
                // it is there
                await look('in the theme', [true, false], null); st.hud = 1; await look('on both', [true, true], null); st.cluster = 0; st.state = 'off'; await look('on the HUD', [false, true], null); st.hud = 0; await look('nowhere', [false, false], null);
                // the phone sends none
                for (const state of ['idle', 'starting']) for (const hud of [0, 1]) { Object.assign(st, { state, hosted: false, cluster: 1, hud, hudWhy: hud ? 'no_phone_stream' : '' }); await look('no map from the phone, ' + state + hud, [false, false], L('no map from the phone: start the navigation in CarPlay')); }
                W.to('simple:cluster'); const pic = () => { said(); return names.join(); }, idle = pic(); Object.assign(st, { state: 'showing', hosted: true, hud: 0, hudWhy: '' }); W.draw(); const there = pic();
                ok(!/track\+map/.test(idle) && /simple\/track/.test(idle) && /track\+map/.test(there), '22 Track on the dials has the map in its picture only while the phone sends it' + who, idle + ' | ' + there);
                // the HUD's: with a route alone, and what is in its way
                for (const why of ['no_route', 'route_wait', 'route_soon']) { Object.assign(st, { cluster: 0, hud: 1, state: 'off', when: 'route', hudWhy: why }); await look('HUD alone, ' + why, [false, false], L('on the HUD: {0}', PT.hudWhy(why))); Object.assign(st, { cluster: 1, state: 'showing' }); await look('both, ' + why, [true, false], L('{0} · on the HUD: {1}', L('in the {0} theme', 'Track'), PT.hudWhy(why))); }
                for (const why of ['slot_foreign', 'no_renderer']) { Object.assign(st, { cluster: 0, hud: 1, state: 'off', hudWhy: why }); await look('HUD alone, ' + why, [false, false], L('on the HUD: {0}', PT.hudWhy(why))); }
                Object.assign(st, { cluster: 0, hud: 1, state: 'off', hudWhy: '?' }); await look('HUD, not confirmed', [false, false], L('on the HUD, not confirmed')); Object.assign(st, { state: 'unsupported', hud: 0, hudWhy: '' }); await look('not supported', [false, false], L('not supported on this car'));
                // pressed just now: the map's engine still says that it is off
                { const sh = p.woc.shown; p.woc.shown = (k) => (k === 'cluster' ? 1 : sh.call(p.woc, k)); Object.assign(st, { cluster: 0, state: 'off' }); p.stack = [{ v: 'simple' }]; W.draw(); W.turn(1); W.to('simple:map'); const l = said(); if (l.slice(-1)[0][0] !== L('One moment') || drawn[drawn.length - 1].cluster) bad.push('pressed just now: ' + l.slice(-1)[0][0]); p.woc.shown = sh; }
                // set for BMW's own dials alone: none in the themes is how he set it; with his dials up and no map from the phone it is not
                Object.assign(st, { cluster: 1, hud: 0, state: 'showing', hosted: false, when: 'always' }); W.store.set('c_mapInTheme', false); await W.wait(500); await look('BMW\'s dials only, a theme is up', [false, false], null);
                W.store.set('c_on', false); await W.wait(500); await look('BMW\'s dials only, they are up', [true, false], null); st.state = 'idle'; await look('BMW\'s dials only, they are up, none from the phone', [false, false], L('no map from the phone: start the navigation in CarPlay'));
                W.store.set('c_on', true); W.store.set('c_mapInTheme', true); st.state = 'showing'; await W.wait(500);
                // every theme there is: one without a window for the map says so, and what a press would do says it before
                const T = require(path.join(SHARED, 'theme_load.js')), noWin = [], win = [];
                for (const n of p.looks(p.E.cluster).filter((x) => x !== 'off' && x !== 'stockmap' && T.panel[x] && !(p.guard.need('panel', x)))) {
                    W.store.set('c_hudLayout', n); await W.wait(750); if (!up() || h.activeName !== n) { bad.push(n + ' is not up: ' + h.activeName); continue; }
                    const line = L('the {0} theme has no window for the map', p.themeName(p.E.cluster, n)); (h.mapLayout ? win : noWin).push(n); if (h.mapLayout) continue;
                    Object.assign(st, { cluster: 1, hosted: false, hud: 0 }); await look(n, [false, false], line); if (n !== 'minimal') continue;
                    st.hud = 1; await look(n + ' and the HUD', [false, true], line); st.state = 'idle'; st.hud = 0; await look(n + ', none from the phone', [false, false], line); st.state = 'showing';
                    st.cluster = 0; p.stack = [{ v: 'simple' }]; p.open({ v: 'simpleMap' }); W.draw(); for (const k of ['cluster', 'both']) { W.to('simpleMap:' + k); const l = said().map((x) => x[0]), o = drawn[drawn.length - 1]; if (l.indexOf(cap(line)) < 0 || o.cluster || !!o.hud !== (k === 'both')) bad.push(n + ', before the press of ' + k + ': ' + l.slice(-3).join(' / ')); }
                }
                ok(noWin.length >= 5 && win.length >= 2 && ['minimal', 'dyno', 'ribbon', 'drag', 'retro80s'].every((n) => noWin.indexOf(n) >= 0), '22 the themes without a window for the map were all looked at' + who, noWin.join() + ' | ' + win.join());
                ok(!bad.length && count.now >= 10 && count.not >= 30, '22 the map\'s card and list say and show what is seen now' + who, bad.length + ' ' + J(count) + ' ' + bad.slice(0, 5).join(' // '));
                ok(!W.S.errors.length && !clock.thrown.length && !W.cuts.length && !PT.missing().length, '22 no error, nothing cut, no word missing' + who, W.S.errors.concat(clock.thrown, W.cuts.slice(0, 3), PT.missing()).slice(0, 4).join(' // '));
            }
        } finally { scene.place = place; i18n.forceLanguage('ru'); }
    });
    await part('12 the ceiling', async () => {
        const V = Object.keys(require(path.join(SHARED, 'page_simple.js')).VIEWS);
        ok(V.length === 7, '12 the simple page has 7 views', V.join());
        ok(VISIBLE.length + 2 === 21 && APP.settings.filter((s) => !s.hidden).length <= 19, '12 and 21 settings: 19 of app.json, 2 of Maps on cluster');
    });
    console.log((failed ? 'FAILED ' + failed + ', ' : '') + passed + ' passed');
    process.exit(failed ? 1 : 0);
})();
