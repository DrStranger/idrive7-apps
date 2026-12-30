'use strict';
/**
 * simple_check.js - the simple page (shared/page_simple.js, 0.47.0) driven by the controller alone: the real page over the real engines of the cluster
 * and the HUD (tools/dash_engine.js), the real guard (shared/theme_guard.js) and the kit's real display.js.
 *
 *   node tools/simple_check.js [--root=another tree] [--verbose]
 *
 *   1  the kit: a page names its place, hears of a move, takes a push; a list only a finger scrolls; nothing of it for a page that asks for none
 *   2  an image drawn after a quad reaches the renderer (kit/runtime/renderd.js nativeOps)
 *   3  looking writes nothing: every view opened and left, every row looked at
 *   4  every row is reached and left again by the controller, back on the row it came from; no text is cut, no word is without its Russian
 *   5  a press writes the keys it should and no other; the display is drawn anew once
 *   6  the safe path: refused on the road, the same question and trial in P as on the former page; the keys only once it is passed
 *   7  «Как раньше»: the former page and back
 *   8  no picture and no timer is left when it is hidden; fifty times
 * One line a check, exit 1 on any failure. Virtual clock; made-up values. Plain Node 8.
 */
const path = require('path');
const ARG = (process.argv.find((a) => /^--root=/.test(a)) || '').slice(7), VERBOSE = process.argv.indexOf('--verbose') >= 0;
const DE = require('./dash_engine')(ARG ? path.resolve(ARG) : undefined);
const { clock, engine, SHARED, ROOT } = DE, KIT = path.join(ROOT, 'kit', 'runtime'), J = JSON.stringify;
const Module = require('module'), fs = require('fs');
let failed = 0, passed = 0;
function ok(cond, what, why) { if (cond) { passed++; console.log('ok   ' + what + (VERBOSE && why ? ': ' + why : '')); } else { failed++; console.log('FAIL ' + what + (why !== undefined ? ': ' + String(why).slice(0, 700) : '')); } return !!cond; }
async function part(name, fn) { try { await fn(); } catch (e) { ok(false, name, e && e.stack || e); } }

const V2 = 'de.bmw.infotainment.vehicle.Vehicle2', CDS = 'de.bmw.infotainment.vehicle.CDS';
const kitReq = (f) => require(path.join(KIT, f));
const { Display } = kitReq('display'), { Recorder } = kitReq('record');
kitReq('i18n').forceLanguage('ru');
const PT = require(path.join(SHARED, 'page_text.js'));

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
async function world(o) {
    o = o || {};
    const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'simple_check-')), logs = [], log = {};
    ['info', 'warn', 'error', 'debug'].forEach((l) => { log[l] = (...a) => logs.push(l + ' ' + a.map((x) => (x && x.stack) || x).join(' ')); });
    process.on('exit', () => { const rm = (p) => { try { if (fs.lstatSync(p).isDirectory()) { fs.readdirSync(p).forEach((f) => rm(path.join(p, f))); fs.rmdirSync(p); } else fs.unlinkSync(p); } catch (e) { /* gone */ } }; rm(dir); });
    const Guard = require(path.join(SHARED, 'theme_guard.js')), T = require(path.join(SHARED, 'theme_load.js')), table = { panel: {}, hud: {} }, fresh = ['sport', 'rally'];
    ['panel', 'hud'].forEach((t) => Object.keys(T[t]).forEach((n) => { table[t][n] = [T[t][n][0], t === 'panel' && fresh.indexOf(n) >= 0 ? 0 : 1]; }));
    const g = new Guard({ dataDir: dir, version: '0.47.0', log, table, sig: () => 'r1' });
    g.open();
    const values = Object.assign({ c_hudLayout: 'track', c_byMode: true, c_inComfort: 'track', c_inSport: 'track', c_inEco: 'track', h_hudLayout: 'daily', h_byMode: false, uiLanguage: 'ru', tankLitres: 50, c_nightDim: 'off' }, o.values);
    const A = await engine({ values, guard: g }), B = await engine({ hud: true, store: A.store, guard: g }), E = [A, B];
    const Page = require(path.join(SHARED, 'page.js')), S = screen(), W = { A, B, g, S, logs, dir, store: A.store, writes: [], builds: 0, cuts: [] };
    W.store.onChange((k) => W.writes.push(k));
    const rb = A.h._rebuild; A.h._rebuild = function () { W.builds++; return rb.apply(this, arguments); };
    const st = { panel: 'idle', hud: 'idle' };
    const step = () => E.forEach((e, i) => { const t = i ? 'hud' : 'panel', h = e.h, on = h._layerRefs().some((r) => r.c.ready), now = on ? (st[t] === 'idle' ? 'acquiring' : 'shown') : 'idle'; if (now !== st[t]) { st[t] = now; h.clients.forEach((c) => { if (c.ready) c._event({ ev: 'target', target: t, state: now, reason: '' }); }); } });
    W.lever = 'P'; W.kmh = 0;
    W.wait = async (ms) => { for (let t = 0; t < ms; t += 250) { E.forEach((e) => { e.h.demo.real.live.stage = W.lever; e.signals.feed(V2, 'statusCarSpeed2', { speedVehicleCentreOfGravity: Math.round(W.kmh / 0.015625) }); e.signals.feed(CDS, 'statusEngineSpeed2', { actualValueRPMEngineCrankshaft: 800 }); }); step(); await clock.tick(250); W.draw(); } };
    W.mode = async (m) => { E.forEach((e) => { e.h.driveMode = m; if (e.h._layoutName() !== e.h.activeName) e.h._rebuild(); }); await W.wait(500); };
    let loop = () => {}, due = false, seen = [];
    const ctx = { settings: A.store, log, dataDir: dir, spec: { version: '0.47.0' }, signals: A.signals, display: S.d, theme: () => ({}),
        ui: { image: (n, cv) => { S.d.pageTargets = cv.targets; S.d.pageScroll = cv.scroll && typeof cv.scroll === 'object' ? cv.scroll : !!cv.scroll; W.cv = cv; return Promise.resolve(); }, onVisible: (fn) => seen.push(fn), isVisible: () => true },
        canvas: (w, h) => { const r = W.rec || (W.rec = new Recorder(w, h, { textScale: 1.165 })); r.reset(); r.chrome = { tabs: null }; r.own = true; r.extra = 49; r.place = S.d.place; return r; },
        loop: (n, f, fn) => { loop = fn; return { kick: () => { due = true; }, stop() {} }; }, hideButton() {}, openSettings() {}, onLayout() {},
        onBack: (fn) => { S.d.onBack = fn; }, onScroll: (fn) => { S.d.onScroll = fn; }, onFocus: (fn) => { S.d.onFocus = fn; }, onPush: (fn) => { S.d.onPush = fn; } };
    if (S.d.nameFocus) ctx.focus = (k) => S.d.nameFocus(k);
    const p = W.p = new Page(ctx, [{ id: 'cluster', name: 'Cluster', hud: A.h, settings: A.h.ctx.settings }, { id: 'hud', name: 'HUD', hud: B.h, settings: B.h.ctx.settings }], {});
    p.guard = g; p.simple = o.simple !== false;
    W.draw = () => { due = false; loop(); if (due) { due = false; loop(); } if (p.cuts) W.cuts.push(p.top().v + ': ' + p.cutList.join(' | ')); };
    p.start();
    W.draw();
    S.d.tickHandlers.push(() => W.draw());
    W.at = () => S.d.focusKey && S.d.focusKey.slice(4);
    W.turn = (n) => { for (let i = 0; i < Math.abs(n); i++) { S.turn(n > 0 ? 1 : -1); W.draw(); } };
    W.press = async (ms) => { S.press(); await clock.tick(1); W.draw(); if (ms) await W.wait(ms); };
    W.push = (d) => { S.push(d); W.draw(); };
    /** Turn to row k, from wherever the controller is. */
    W.to = (k) => { W.turn(-40); for (let i = 0; i < 40 && W.at() !== k; i++) W.turn(1); if (W.at() !== k) throw new Error('no way to ' + k + ', at ' + W.at()); };
    W.vis = async (on) => { p.seen = on; seen.forEach((fn) => fn('MAIN', on)); W.draw(); await clock.tick(5); };
    W.none = () => { W.writes.length = 0; W.builds = 0; };
    W.keys = () => W.writes.slice().sort().join(' ');
    await W.wait(1500);
    return W;
}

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
        await W.press(300); await W.press(1000);
        ok(!!W.g.trial && W.g.trial.name === 'rally' && W.p.top().v === 'guardTrial' && !W.writes.length, '6 yes: the guard\'s trial runs, nothing is written yet', J([W.p.top(), W.keys()]));
        W.none(); W.g.putBack(); await W.wait(500);
        ok(!W.writes.length && W.A.h.activeName === 'track', '6 put back: nothing written, the theme from before', W.keys() + ' ' + W.A.h.activeName);
        W.push('W'); ok(W.at() === 'simpleThemes:rally', '6 back on the row', W.at());
        await W.press(300); await W.press(1000); W.none(); await W.wait(75000);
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
        let most = 0;
        W.turn(1);
        for (let i = 0; i < 50; i++) { W.to('simple:cluster'); await W.press(); W.turn(3); most = Math.max(most, W.p.pics.bytes()); await W.vis(false); if (i === 0 || i === 49) ok(W.p.pics.bytes() === 0 && !W.p.pics.timer, '8 hidden (' + (i + 1) + '): no picture, no timer', W.p.pics.bytes()); await W.vis(true); W.push('W'); }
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
    console.log((failed ? 'FAILED ' + failed + ', ' : '') + passed + ' passed');
    process.exit(failed ? 1 : 0);
})();
