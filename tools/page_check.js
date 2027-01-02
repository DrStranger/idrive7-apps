'use strict';
/**
 * page_check.js - checks Cat Clusters' centre-screen page (shared/page.js and the views beside it) the way the car
 * draws it, in English and in Russian:
 *
 *   node tools/page_check.js [--verbose] [--png DIR] [--keep] [--shared DIR]
 *
 * One line per check ("ok", "FAIL", "skip", "info"), exit 1 on any failure. --png DIR writes a picture of every view
 * and state it drew (software playback of the page's recording); --keep leaves its temporary folder; --shared DIR checks
 * another copy of shared/ (the app's data and the kit stay this repo's).
 *
 * What it drives: the real shared/page.js with the two real engines (shared/hud.js, one per display, as main.js makes
 * them, never started: no socket, no timer of their own) on the real SettingsView, Recorder, gauges, fonts and atlases,
 * previews and the kit's Russian catalog. cluster-render is a stand-in inside this process: every ClusterRender client
 * (the engines', and any other the page opens) gets its hello from here and its messages are read here, so a test can
 * say which HUD size the car has (G-series 800x480, F-series 480x240), and whether its hello offers HUD slot probes
 * (0.36: the page asks none any more). The clock is virtual (setTimeout, setInterval, Date.now): a test moves it.
 * The page's ctx is a stand-in for the kit's (kit/runtime/mgu.js): the GPU path (the kit runs the screen: header chrome,
 * touch targets, 49 px more below the page, text at x1.165) or the software path (a picture for the HMI, no touch).
 *
 * The checks (the simple page's spec, section 5.3):
 *   1. No text under 20 px (18 on «Разработчик», the developer mode's view).
 *   2. Every character of every text is in the atlas of its family and size (no "?").
 *   3. Russian: no Latin words but the allowed names (themes, drive modes, HUD, BMW, CarPlay, units...), except on the
 *      developer's lines.
 *   4. Nothing cut: no text past the page's edges or wider than its button, no "…" cut.
 *   5. Targets inside the view, at least 52 px high (56 but chips), at most 30 on a view, keys unique; the main screen
 *      11 (12 with a task or the line «Обновлено до …»; 10 / 11 without page_cams.js; 0.38: one more, last, with the
 *      hint of BMW's own cluster), "More" 14 (12 tiles since
 *      0.29.0, Back, «Что нового» last since 0.34; 13 without page_news.js), the recorder 5.
 *   6. Every view but the main one has "‹ Back" as its first target, and onBack() returns to its parent; on the main
 *      screen onBack() is false.
 *   7. ‹ › write lookKey() and go round without the calibrations, the HUD's without off (0.38: the cluster's off is BMW's
 *      own cluster, before the first theme); the switches write c_on / h_on; a pick in the gallery sets on.
 *   8. English: no Cyrillic.
 *   9. The software path: the main screen only, no arrows or switches, the "Change: ..." line.
 *  10. where() translates every "where" of every layout; RU has every L() key of the sources.
 *  11. The one-time "on" migration of the HUD (byMode off and "off"; 0.38: the cluster's "off" is kept as chosen).
 *   2 also finds atlas entries that are only an empty box (the original bake's ← ↑ → ↓ ✕ │ are), drawn or not: every
 *   value of page_text RU and of the kit's ru.json is looked at in label and bold at each size; 4 also takes the page's
 *   own count of texts it cut (page.js tx(): page.cuts / page.cutList) and numbers broken over two lines.
 * And: calibration gives the theme keys back (Remove, and leaving it with the arrows, the gallery, the switch); the
 * task T4 opens its question; the page language switches on the fly; looking through every view changes no
 * setting and no readout cell; every text is drawn literal; no library call newer than Node 8 in the page's files; the
 * kit's settings list (app.json labels and options) has Russian for everything; app.json has c_on, h_on, uiLanguage,
 * only BTN_SETTINGS and lists the new files. 0.29.0, More > Recorder (page_recorder.js, on a stand-in recorder whose
 * view() is design 5.6's, deep-frozen): the tile's line in each case, every state and upload line, the pairing code,
 * "Отправить сейчас" / "Подключить заново", "Стереть всё" and "Отключить от сервера" asked first, parked only for the
 * server's address, each answer of the head unit's keyboard (a scripted ctx.spell), rec.pageOpen as the view opens,
 * leaves, hides and shows, nothing written on open or leave, never the key or a position drawn or logged, and a
 * page_recorder.js that does not load (its tile says so; the page goes on). 0.29.1: every map code waze.js gives has its
 * own word; the real waze.js fed a status whose reason is "Stream lost" says «карта телефона потеряна — переподключите
 * телефон» on the main screen, and the developer details add "· HUD map: <hud_state> <hud_why> (<hud_reason>)". 0.30.0 (settingsGone): every
 * key main.js gives the engines is in app.json; the removed ones (timeZone, config.utcOffsetMinutes) named nowhere in
 * shared/ (but car_clock.js and tz.js, which read the old zone) or a layout; the seven hidden ones hidden (the unit
 * overrides among them: an old mixed choice, km/h with °F, psi, hp, still shown so; "speed" follows «Единицы»); a saved
 * demo "on" / "auto" off once on the update ("reset"); no throw, and the kit's own settings store (kit/runtime/mgu.js
 * Settings) keeps the old zone in settings.json after a set(); «Демо» without «Демо-данные»; «Машина и единицы» with two
 * rows on the right («Единицы»: what shows now, its list naming each whole set; clock) and the clock's line in its two
 * states, «взять их» pressed; the tile without a zone. Each view is drawn in its key states too (en and ru, GPU and software
 * path, 800x480 and 480x240): on / off, by drive mode, an engine missing, cluster-render missing or connecting, the
 * screen or the HUD taken, the car off, a fault, the demo and BMW's warnings demo (playing, its step, each reason it
 * can't start, stopped by a real warning; one demo at a time through the two buttons), the tasks, every map code, the PHEV modes, every sensor
 * group, Dyno's 13 cells, a moved HUD.
 * 0.31.0 (sigDetails): the developer details (0.36: «О приложении › Разработчик») in tabs, «Общее» and «Сигналы» (the signal probe,
 * shared/sig_probe.js, on a stand-in): the chips, the rows with their counts, last values and states, «Проверить снова»
 * only when skipped or hung, the 18 px rows in two columns, the Signals / Runs / Settings lines of «Общее» (Runs: the
 * process's run timer, shared/runs.js, as main.js hands both engines ctx.runs), the version above the bottom; I2 (0.31.0
 * integration): the kit's own settings store (kit/runtime/mgu.js Settings) over a torn settings.json and a good
 * settings.json.bak: its values from the copy, and «Общее» says "Settings: restored from settings.json.bak ...".
 * 0.33.0 (camsViews): the speed cameras' card «Камеры» between «Карта» and «Ещё» (the main screen 11 targets, 12 with a
 * task; without page_cams.js 10), every row of its line (CONTRACT-CAMS §V.6) in its colour; «Камеры» in every state of
 * «Позиция» and «Обновление», «Проверить снова» (retryPos), «Обновить базу сейчас» (checkNow; none unpaired, off on
 * 'wait' and 'busy'), the base's line, the HUD's line, the show's reasons and the show itself on the real cluster engine;
 * «Камеры: страны» on the sets of §V.6 in both HUD sizes (names and notes may go to 18 px there; the sources as the pack
 * names them, folded: page_cams.js raw()); «Подробности»: «Cams: …». The world's cameras: a real shared/cams_show.js on a
 * stand-in service (camsWorld), as main.js gives it to the engines and the page.
 * 0.34.0 (gBallViews; 0.36.0 the four chips): «Ещё › G-метр» starts with «Шар перегрузок» (the cluster's c_gBall: «SPORT и
 * SPORT+», the default, «любой SPORT», «всегда», «никогда»; a chip writes it alone) and its note in each of its states
 * (0.36.0: with the car in SPORT INDIVIDUAL, by that mode's own theme, c_inSportInd), two lines at most, the view
 * above 512 px; «Шкала» and «След» as two lists side by side; no row without the cluster engine; the tile «шар в SPORT
 * и SPORT+ · шкала 1,2 g»; app.json c_gBall after c_badgeBMW ("reset": 1), "gBall" the cluster's own in main.js, the
 * kit's catalog in Russian (and the cameras' still).
 * 0.34 (newsChecks, «Что нового», shared/page_news.js): the notes newest first, the newest of app.json's version, 3
 * kept (0.47.0: 0.47, 0.46, 0.45.3), 1-5 lines and 0-2 to do each in en and ru, every menu name in them a name the page
 * draws; the Russian words of the review (the layout «Авто», no «огни»); the notes for the driver only (no menu path
 * into a developer's view in any version's notes); only page.js loads the file; a new data folder shows no line; an update shows «Обновлено до <v> · Что нового» first (12
 * places, the controller's order with «Камеры»), it opens the view and goes, also at the next start; a visit counts
 * once, 10 min apart, 5 at most; More's «Что нового» (last, a dot while the line is on); news.json older, this one,
 * done, newer (left as it is), torn, a list, null, another shape, a folder; the write through news.json.tmp, fsync,
 * rename, a failing one keeping the old file; versions as numbers; every version's notes whole in the view (en, ru,
 * both HUD sizes); the line gives way to the software path, a demo playing (the cameras' show too) and a fault, and
 * comes before the tasks; a page_news.js that does not load. A world that brings an earlier checks.json has read this
 * version's notes (makeWorld), unless it asks for the line (newsArmed).
 * 0.36 B1 (aboutViews, devDoor, calParked, devDump, checksGone): the developer's checks gone (no «Проверки», no mirror
 * test, HUD slot probe or Bluetooth tab, no tasks T1-T3 even with a hello offering probes, no dot on «Ещё»; More's tiles
 * 11 and 12 «Сервер» and «О приложении»); «О приложении» (page_about.js) in each state: the displays and Cluster
 * renderer in plain words, a fault in amber with its reason in a few words (never the raw message), the car's data stuck
 * (also the main screen's amber line, after the faults; skipped is not stuck), where the log goes; the faults point to
 * «Ещё» › «О приложении»; the developer mode's door (page_dev.js: five presses of the version row within 4 s, never four,
 * never 1.2 s apart; «Включить» writes checks.json "dev" of this version; off at the door, by «Выключить режим
 * разработчика», and for a "dev" of another version), «Разработчик» behind it (views of the mode are opened with it on:
 * needDev), the «подогнано» tag only in the mode; «Калибровка» only parked (no chip in D, a chip drawn in P and pressed
 * in D changes nothing); «Записать в журнал» (every line once as "dev dump: …", not twice in 5 s, never the key, the
 * server or a position).
 * 0.36.0 (sportIndViews): «Темы по режимам» › SPORT INDIVIDUAL (the cluster's c_inSportInd, hidden, «Как в SPORT»): the
 * cell after SPORT only once the car has said SPORT INDIVIDUAL (hud.js sportIndSeen; SI7: kept over restarts in
 * panel/modes_seen.json, and until then a note under the cells) or it has a theme of its own, never
 * on the HUD; «сейчас» on it in SPORT INDIVIDUAL (SI6: the main screen's arrows write c_inSportInd, SPORT and SPORT+
 * keep theirs); its gallery «Как в SPORT», «Штатный BMW», then the themes, a pick writing c_inSportInd alone; the main
 * card «для режима SPORT INDIVIDUAL»; with a plug-in hybrid six cells; app.json c_inSportInd after c_inElectric,
 * main.js's own list, the kit's catalog; c_gBall's "reset": a saved «всегда» is «SPORT и SPORT+» once after the update
 * (the kit's store), set again it stays.
 * 0.36.0 (packageLists, the last look): PK1 the calibrations in no hudLayout option yet taken by the engine; PK2 app.json
 * texts.ru for the Store; PK3 the package's notes; PK4 no RHMI component of a hidden setting (mgu.js; build.py with
 * python3); PK6 the package made here is under its limit (python3); PK5 the CHANGELOG entry of this version gives this suite's count (Node 8's skips included).
 * 0.38 (bmwLook, oneAppLines, hudFaults, camsNowhere, oneAppCards, mapRows): BMW's own cluster as the cluster's first look: ‹ › over it and back,
 * 15 cards in the gallery (16 for a mode with «the same»), «BMW с картой» with its picture only while the phone's map is
 * known to be on for the cluster, the hint and «Вижу карту» (bmwMapSeen), a pick that turns the switch on, the choice
 * kept over a checks.json that is gone or torn. The line of a theme drawn instead of a broken one, the red line of BMW's
 * warnings off in the themes (on the road before all that may stay up), the map engine and BMW's last warning in «О
 * приложении». The HUD map's fault on the map's card, the cameras with nowhere to show. The two one-time cards: the old
 * map app spoken of only when all four conditions are known and so, each unknown a silence, own settings first, COMFORT
 * once. «Карта»'s two rows: every value of both displays and each link, the exact lines sent, neither changing the
 * other's display; an engine that is not ours never told green about its HUD map.
 *
 * 0.40 (ownDash): the owner's own dashboards (page_dash.js) over a real shared/user_dash.js in the world's folder (makeWorld o.dash): without one
 * the gallery has nothing new but a quiet «Свои приборы ›» and the view behind it; with some, the tabs «Готовые» | «Свои», up to twelve
 * cards with what is with each, every answer of the server under them, every «why not» of a press, the trial's view in each state, the
 * main screen's lines; from every own dashboard the arrows, the gallery and the switch lead out. --own runs this part alone.
 *
 * 0.45.1 (guardPages): what the guard over the themes did (page_guard.js) over a real shared/theme_guard.js (makeWorld o.guard: a table of its
 * own, or true): the display went down, a theme that needs its trial, the trial and its ends. --guard runs this part alone.
 *
 * It loads shared/ as the car does ("./kit/<x>" from shared/ is kit/runtime/<x>.js; shared/panel and shared/hud are
 * apps/cat_clusters/panel and hud), like tools/hud_fit_check.js. Data goes to a temporary folder; nothing of the repo
 * is written. Node 8 or later.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const childProcess = require('child_process');
const Module = require('module');

const ROOT = path.resolve(__dirname, '..');
const SHARED_ARG = process.argv.indexOf('--shared');
// --shared DIR: check another copy of shared/ (a work in progress); the app's data and the kit stay the repo's
const SHARED = SHARED_ARG >= 0 ? path.resolve(process.argv[SHARED_ARG + 1]) : path.join(ROOT, 'shared');
const APP = path.join(ROOT, 'apps', 'cat_clusters');
const KIT = path.join(ROOT, 'kit', 'runtime');
const ARGS = process.argv.slice(2);
const VERBOSE = ARGS.indexOf('--verbose') >= 0;
const KEEP = ARGS.indexOf('--keep') >= 0;
const PNG_DIR = ARGS.indexOf('--png') >= 0 ? path.resolve(ARGS[ARGS.indexOf('--png') + 1] || 'page_check_png') : null;

const SCALE = 1.165;        // on the car's screen a page px is 1.165 screen px (display.js place.scale)
const EXTRA = 49;           // the GPU path's room below the page (G.pageBottom 512 + 49)

/* ---------------- a virtual clock (before anything else loads) ---------------- */

const REAL = { setTimeout: global.setTimeout, clearTimeout: global.clearTimeout, setInterval: global.setInterval, clearInterval: global.clearInterval, now: Date.now, hrtime: process.hrtime };
let CURRENT = null;          // the world being tested (its timers go with it)
const clock = (() => {
    let now = REAL.now(), seq = 0, wall = 0;          // wall: Date.now()'s offset from the steady clock (a time fix, setWall)
    const START = now;
    const q = new Map();
    class Handle {
        constructor(id) { this.id = id; }
        ref() { return this; }
        unref() { return this; }
        hasRef() { return false; }
        refresh() { const t = q.get(this.id); if (t) t.at = now + t.ms; return this; }
        [Symbol.toPrimitive]() { return this.id; }
    }
    function add(fn, ms, args, every) {
        if (typeof fn !== 'function') return new Handle(0);
        const id = ++seq, d = Math.max(1, Number(ms) || 0);
        q.set(id, { at: now + d, ms: d, fn, args, every, world: CURRENT });
        return new Handle(id);
    }
    function clear(h) { if (h !== null && h !== undefined) q.delete(typeof h === 'object' ? h.id : Number(h)); }
    global.setTimeout = (fn, ms, ...a) => add(fn, ms, a, false);
    global.setInterval = (fn, ms, ...a) => add(fn, ms, a, true);
    global.clearTimeout = clear;
    global.clearInterval = clear;
    Date.now = () => now + wall;
    // the steady clock (car.js, alerts_demo.js): it moves with the timers, never with the wall clock
    process.hrtime = (prev) => {
        const ms = now - START + 1e6, s = Math.floor(ms / 1000), ns = Math.round((ms - s * 1000) * 1e6);
        if (!prev) return [s, ns];
        let ds = s - prev[0], dns = ns - prev[1];
        if (dns < 0) { ds--; dns += 1e9; }
        return [ds, dns];
    };
    process.hrtime.bigint = REAL.hrtime.bigint;
    return {
        now: () => now,
        /** The head unit's time set (GPS, the network): Date.now() jumps by ms, the steady clock and the timers don't. */
        setWall(ms) { wall = ms; },
        /** Move the clock ms on, running what falls due in order (the promises they start settle in between). */
        async tick(ms) {
            const end = now + (ms || 0);
            for (let guard = 0; guard < 100000; guard++) {
                let best = null, bestId = 0;
                q.forEach((t, id) => { if (t.at <= end && (!best || t.at < best.at || (t.at === best.at && id < bestId))) { best = t; bestId = id; } });
                if (!best) break;
                now = Math.max(now, best.at);
                if (best.every) best.at = now + best.ms; else q.delete(bestId);
                try { best.fn.apply(null, best.args); } catch (e) { problem('timer', (e && e.stack) || String(e)); }
                await flush();
            }
            now = end;
            await flush();
        },
        dropWorld(w) { q.forEach((t, id) => { if (t.world === w) q.delete(id); }); },
    };
})();
function flush() { return new Promise((res) => setImmediate(() => setImmediate(res))); }

/* ---------------- the car's module layout, and a temporary data folder ---------------- */

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'page_check-'));
['claims', 'screen', 'share', 'data'].forEach((d) => fs.mkdirSync(path.join(TMP, d)));
fs.writeFileSync(path.join(TMP, 'render.sock'), '');      // "there": the status says connecting, not "not installed"
Object.assign(process.env, {
    HUD_CLUSTER_SOCKET: path.join(TMP, 'render.sock'), MGU_RENDERD_SOCKET: path.join(TMP, 'no-renderd.sock'),
    WAZE_STATUS: path.join(TMP, 'waze.json'), WAZE_CTL: path.join(TMP, 'waze.sock'),
    WOC_PATCH: path.join(TMP, 'patch.sock'), WOC_PENDING: path.join(TMP, 'activation-pending'), WOC_BOOT_ID: path.join(TMP, 'boot_id'),
    MGU_HUD_CLAIMS: path.join(TMP, 'claims'), SCREEN_DIR: path.join(TMP, 'screen'), REDLINE_SHARE_DIR: path.join(TMP, 'share'),
    MGU_RENDERER: 'software',
});
process.on('exit', () => { if (!KEEP) try { rmTree(TMP); } catch (e) { /* gone */ } });
function rmTree(p) {
    let st;
    try { st = fs.lstatSync(p); } catch (e) { return; }
    if (st.isDirectory()) { fs.readdirSync(p).forEach((f) => rmTree(path.join(p, f))); fs.rmdirSync(p); } else fs.unlinkSync(p);
}

const realResolve = Module._resolveFilename;
Module._resolveFilename = function (req, parent, isMain, opts) {
    const m = /^\.\/kit\/(.+)$/.exec(req);
    if (m && parent && parent.filename && path.dirname(parent.filename) === SHARED) {
        return realResolve.call(this, path.join(KIT, m[1]), parent, isMain, opts);
    }
    return realResolve.call(this, req, parent, isMain, opts);
};
const pack = require(path.join(KIT, 'pack.js'));
const packOpen = pack.open;
pack.open = (dir) => packOpen(path.dirname(dir) === SHARED ? path.join(APP, path.basename(dir)) : dir);

/* ---------------- output ---------------- */

let failed = 0, passed = 0, skipped = 0;
function line(kind, what, why) { console.log(kind + ' ' + what + (why ? ': ' + why : '')); }
function ok(cond, what, why) {
    if (cond) { passed++; line('ok  ', what, VERBOSE ? why : ''); } else { failed++; line('FAIL', what, why); }
    return !!cond;
}
function fail(what, why) { return ok(false, what, why); }
function skip(what, why) { skipped++; line('skip', what, why); }
function info(what, why) { line('info', what, why); }
// the same finding on many views and states: one line with the count (issue(), report())
const issues = new Map();
function issue(check, where, msg) {
    const k = check + '\u0000' + msg;
    const it = issues.get(k);
    if (it) { it.n++; if (it.where.length < 3 && it.where.indexOf(where) < 0) it.where.push(where); } else issues.set(k, { check, msg, where: [where], n: 1 });
}
function issuesOf(check) { return Array.from(issues.values()).filter((x) => x.check === check); }
function report(check, title, counted) {
    const list = issuesOf(check);
    if (!list.length) { ok(true, title, counted); return; }
    list.slice(0, VERBOSE ? 1000 : 25).forEach((x) => fail(title, x.msg + '  [' + x.where.join('; ') + (x.n > x.where.length ? '; ' + (x.n - x.where.length) + ' more' : '') + ']'));
    if (!VERBOSE && list.length > 25) info(title, (list.length - 25) + ' more findings (--verbose)');
}
// errors the engines or the page log, and exceptions from their timers
const problems = [];
function problem(who, text) { if (problems.length < 200) problems.push(who + ': ' + String(text).split('\n').slice(0, 4).join(' | ')); }

/* ---------------- what the car runs ---------------- */

const i18n = require(path.join(KIT, 'i18n.js'));
const fonts = require(path.join(KIT, 'fonts.js'));
const rec = require(path.join(KIT, 'record.js'));
const G = require(path.join(KIT, 'gauges.js'));
const themes = require(path.join(KIT, 'themes.js'));
const hmiLanguage = require(path.join(KIT, 'hmi-language.js'));
const sheetMod = require(path.join(KIT, 'sheet.js'));
const crc = require(path.join(SHARED, 'cluster_render_client.js'));
const ClusterRender = crc.ClusterRender || crc;
// texts G.frame draws (the kit's own bar on the software path) are the kit's, not the page's
const frame0 = G.frame;
G.frame = function (cv) {
    cv.frameDepth = (cv.frameDepth || 0) + 1;
    try { return frame0.apply(this, arguments); } finally { cv.frameDepth--; }
};

/** A file of shared/ when it is there, else null (the page's own modules come and go while they are written). */
function optional(name) {
    const f = path.join(SHARED, name);
    if (!fs.existsSync(f)) return null;
    try { return require(f); } catch (e) { fail('load shared/' + name, (e && e.stack || String(e)).split('\n').slice(0, 3).join(' | ')); return null; }
}

/** The constants of apps/cat_clusters/main.js (ENGINES, ORDER, SHARED, CFG), read from its source. */
function fromMain(name) {
    const src = fs.readFileSync(path.join(APP, 'main.js'), 'utf8');
    const at = src.indexOf('const ' + name + ' =');
    if (at < 0) return undefined;
    let j = src.indexOf('=', at) + 1;
    while (/\s/.test(src[j])) j++;
    const open = src[j], close = open === '{' ? '}' : open === '[' ? ']' : null;
    if (!close) return undefined;
    let depth = 0, k = j, str = null;
    for (; k < src.length; k++) {
        const ch = src[k];
        if (str) { if (ch === '\\') k++; else if (ch === str) str = null; continue; }
        if (ch === '"' || ch === "'" || ch === '`') { str = ch; continue; }
        if (ch === '/' && src[k + 1] === '/') { k = src.indexOf('\n', k); continue; }
        if (ch === '/' && src[k + 1] === '*') { k = src.indexOf('*/', k) + 1; continue; }
        if (ch === open) depth++;
        else if (ch === close && --depth === 0) break;
    }
    try { return vm.runInNewContext('(' + src.slice(j, k + 1) + ')'); } catch (e) { return undefined; }
}
const ENGINES = fromMain('ENGINES');
const ORDER = fromMain('ORDER') || ['cluster', 'hud'];
const SHARED_KEYS = fromMain('SHARED');
const CFG = fromMain('CFG') || {};
const APP_JSON = JSON.parse(fs.readFileSync(path.join(APP, 'app.json'), 'utf8'));

/* ---------------- the stand-in cluster-render ---------------- */

/** One JSON message of a client's write (u32 length, type, body), or null for a binary one. */
function decode(m) {
    try {
        if (!Buffer.isBuffer(m) || m.length < 5 || m[4] !== 0x4A) return null;
        return JSON.parse(m.slice(5, 4 + m.readUInt32LE(0)).toString('utf8'));
    } catch (e) { return null; }
}
const fakeSock = { write() { return true; }, destroy() {}, end() {}, on() {}, once() {}, removeAllListeners() {}, setNoDelay() {} };
ClusterRender.prototype._open = function () {
    if (this.closed || this.sock) return;
    const w = CURRENT;
    this.sock = fakeSock;
    this.connected = true;
    if (w) w.clients.push(this);
    setImmediate(() => { if (!this.closed && this.sock === fakeSock && w && w === CURRENT && !w.noRender) this._event(w.hello(this)); });
};
const close0 = ClusterRender.prototype.close;
ClusterRender.prototype.close = function () {
    if (this.sock === fakeSock) this.sock = null;
    return close0.apply(this, arguments);
};
ClusterRender.prototype._write = function (m) {
    const w = CURRENT, msg = decode(m);
    if (!w || !msg) return;
    w.sent.push({ c: this, m: msg, t: clock.now() });
    if (msg.op === 'status') setImmediate(() => { if (CURRENT === w) this._event({ ev: 'status', text: w.statusText || '' }); });
};
/** A cluster-render event to client c, as its socket would bring it (the client's own _event). */
function toClient(c, ev) { c._event(Object.assign({}, ev)); }

/* ---------------- the stand-in kit: settings store, signals, ctx ---------------- */

/** As the kit's Settings (kit/runtime/mgu.js), without its file. */
class Store {
    constructor(schema, values) {
        this.schema = schema;
        this.byKey = new Map();
        schema.forEach((s) => { if (!this.byKey.has(s.key)) this.byKey.set(s.key, s); });
        this.values = {};
        schema.forEach((s) => { this.values[s.key] = s.default; });
        Object.assign(this.values, values || {});
        this.listeners = [];
        this.writes = [];
    }
    get(k) { return this.values[k]; }
    set(k, v) {
        this.values[k] = v;
        this.writes.push([k, v]);
        this.listeners.forEach((fn) => { try { fn(k, v); } catch (e) { problem('settings listener', e && e.stack || e); } });
    }
    onChange(fn) { this.listeners.push(fn); }
    item(k) { return this.byKey.get(k); }
    display(k) {
        const s = this.item(k), v = this.values[k];
        if (!s) return String(v);
        if (s.type === 'choice') { const o = (s.options || []).find((x) => x[0] === v); return o ? o[1] : String(v); }
        if (s.type === 'number') return s.labels && s.labels[String(v)] !== undefined ? s.labels[String(v)] : String(v) + (s.unit ? ' ' + s.unit : '');
        if (s.type === 'bool') return v ? 'On' : 'Off';
        return String(v);
    }
    cycle(k) {
        const s = this.item(k);
        if (!s) return;
        if (s.type === 'bool') { this.set(k, !this.values[k]); return; }
        const list = s.type === 'choice' ? s.options.map((o) => o[0]) : (s.steps || []);
        if (list.length) this.set(k, list[(list.indexOf(this.values[k]) + 1) % list.length]);
    }
}

function fakeSignals() {
    const watches = [];
    const no = () => Promise.reject(new Error('no head unit here'));
    return {
        watches,
        watch(iface, inst, handlers) { watches.push({ iface, inst, handlers }); return Promise.resolve({ shutdown() {} }); },
        /** a value of field to every watch of it */
        feed(field, v) { watches.forEach((x) => { const fn = x.handlers && x.handlers[field]; if (typeof fn === 'function') try { fn(v); } catch (e) { problem('signal ' + field, e && e.stack || e); } }); },
        call: no, proxy: no, set: no, on: () => Promise.resolve(), onAvailable: () => Promise.resolve(), loadConfig: () => null, hasNative: () => false, forget() {},
    };
}

function logger(w, who) {
    const out = {};
    ['error', 'warn', 'info', 'debug'].forEach((lvl) => {
        out[lvl] = function () {
            const text = Array.prototype.map.call(arguments, (x) => (x && x.stack) || (typeof x === 'object' ? JSON.stringify(x) : String(x))).join(' ');
            if (lvl === 'error') problem(who + (w ? ' [' + w.name + ']' : ''), text);
            if (w) w.logLines.push(lvl[0].toUpperCase() + ' ' + who + ' ' + text);
        };
    });
    return out;
}

/** The surface the page draws on: the kit's Recorder, keeping every text it is asked to draw. */
class CheckRec extends rec.Recorder {
    constructor(w, h, scale) { super(w, h, { textScale: scale }); this.texts = []; this.frameDepth = 0; this.firstTarget = -1; }
    target() { if (this.firstTarget < 0) this.firstTarget = this.texts.length; return super.target.apply(this, arguments); }
    /** a fill over (nearly) the whole page after some text: a list or a question dims the view under it */
    fillRect(x, y, w, h, c) { if (w >= this.w * 0.9 && h >= 300 && this.texts.length) this.dimAt = this.texts.length; return super.fillRect(x, y, w, h, c); }
    text(str, x, y, size, c, opts) {
        const o = opts || {};
        const s = o.literal ? String(str) : i18n.t(str);
        const width = super.text(str, x, y, size, c, opts);
        this.texts.push({ s, x, y, size, font: o.font || 'label', align: o.align || 'left', w: width, color: c, literal: !!o.literal,
            frame: this.frameDepth > 0, scale: this.textScale, spacing: o.spacing || 0 });
        return width;
    }
}

let worldSeq = 0;
/**
 * A world: fresh data, a settings store, the two engines (as main.js makes them), the page on a stand-in ctx.
 * o: { name, lang 'en'|'ru', hud '800x480'|'480x240', probe 1|0|undefined (the hello says nothing), noCluster, noHud,
 *      path 'gpu'|'soft', values {store key: value}, files {data-relative path: content}, dir (reuse a data folder),
 *      noRender (cluster-render never answers), uiLanguage (follow the setting as the kit does), lever (the car's own
 *      selector, 'P' by default as a parked car says it: alerts_demo.js starts only in P; null: never said),
 *      pageEngines (the ids the page is given, e.g. ['hud']: an app without a cluster engine),
 *      recorder (null: none, as when it failed to start; else a stand-in, fakeRecorder), rec (fn(view): that stand-in's
 *      view set up, design 5.6), clock (the car's clock, shared/car_clock.js, as main.js hands it to the engines and the
 *      page: { car: minutes the cluster shows, or null for nothing yet }; by default the cluster shows UTC+3, as the old
 *      default zone did; null: no clock at all, as when it failed to start), sig (0.36: a signal probe for the page, as
 *      main.js hands it: fakeSigProbe's) }
 */
async function makeWorld(o) {
    o = o || {};
    if (CURRENT) dispose(CURRENT);
    const w = {
        name: o.name || ('world ' + (++worldSeq)), lang: o.lang || 'en', hudSize: o.hud || '800x480', probe: o.probe, path: o.path || 'gpu',
        noRender: !!o.noRender, clients: [], sent: [], logLines: [], kicks: 0, layoutFns: [], visFns: [], clicks: {},
        hidden: [], sheets: [], openSettings: 0, uiText: [], backFn: null, loopFn: null, last: null, statusText: '',
        spells: [], spellAnswer: null,
    };
    CURRENT = w;
    w.dir = o.dir || fs.mkdtempSync(path.join(TMP, 'data', 'w'));
    Object.keys(o.files || {}).forEach((rel) => {
        const f = path.join(w.dir, rel);
        try { fs.mkdirSync(path.dirname(f)); } catch (e) { /* there */ }
        fs.writeFileSync(f, typeof o.files[rel] === 'string' ? o.files[rel] : JSON.stringify(o.files[rel]));
    });
    // 0.34: a world that brings an earlier page's checks.json has read this version's notes («Что нового»), unless it
    // brings its own news.json or asks for the line (newsArmed)
    const NW = newsMod();
    if (NW && o.files && o.files['panel/checks.json'] && !o.files['panel/news.json'] && !o.newsArmed) {
        fs.writeFileSync(path.join(w.dir, 'panel', 'news.json'), JSON.stringify({ v: 1, seen: NW.NEWS[0].v, shown: 0, done: true }));
    }
    w.hello = (c) => {
        const ev = { ev: 'hello', proto: 1, backend: 'id7', targets: 'map:1088x480,panel:1920x720,hud:' + w.hudSize, repeat: 1, always_packed: 1, host_edge: 1,
            preload: 1, others_fps: 1, render_state: 1, samplers: 1, host_layers: 1, host_hide: 1, fresh_ms: 1, canvas: 1, curves: 1, nodes: 1, draw: 1,
            instances: 1, cube: 1, values: 1, text: 1, over_order: 1, cutout: 1 };
        if (o.filter !== undefined) ev.host_filter = o.filter;         // 0.44.0: ... and enlarges it smoothly (0: not on this display now)
        if (o.contour !== undefined) ev.host_contour = o.contour;      // 0.41.0: a cluster-render that cuts a map out along a line of ours
        if (w.probe !== undefined) { ev.hud_probe = w.probe; ev.hud_probe_range = w.probe ? (w.hudSize === '480x240' ? '0x350-0x37f' : '0x300-0x33f') : ''; }
        return ev;
    };
    // o.store: a store of the world's own (I2: the kit's Settings over a data folder), else the stand-in
    w.store = o.store || new Store(APP_JSON.settings, o.values);
    w.signals = fakeSignals();
    w.clock = o.clock === null ? null : carClock(w.store, w.dir, o.clock && 'car' in o.clock ? o.clock.car : 180);
    w.spec = Object.assign({}, APP_JSON);
    const HudApp = require(path.join(SHARED, 'hud.js'));
    const SettingsView = require(path.join(SHARED, 'settings_view.js'));
    try { fs.mkdirSync(path.join(w.dir)); } catch (e) { /* there */ }
    w.dash = o.dash ? await dashWorld(w, o.dash) : null;
    if (o.guard) { const G = require(path.join(SHARED, 'theme_guard.js')); w.guard = new G({ dataDir: w.dir, version: APP_JSON.version, log: logger(w, 'guard'), table: o.guard === true ? undefined : o.guard, sig: () => '' }); w.guard.open(); }
    w.engines = ORDER.map((id) => {
        const e = ENGINES[id];
        const settings = new SettingsView(w.store, { prefix: e.prefix, own: e.own, shared: SHARED_KEYS });
        let hud = null;
        if (!o['no' + id.charAt(0).toUpperCase() + id.slice(1)]) {
            const all = APP_JSON.config || {}, config = {};
            Object.keys(all).forEach((k) => { if (!ENGINES[k]) config[k] = all[k]; });
            Object.assign(config, all[id]);
            const dataDir = path.join(w.dir, e.dir);
            try { fs.mkdirSync(dataDir); } catch (x) { /* there */ }
            hud = new HudApp({ log: logger(w, e.tag || id), settings, signals: w.signals, spec: Object.assign({}, APP_JSON, { id: e.hello, config }), dataDir, clock: w.clock, ownDash: id === 'cluster' && w.dash ? w.dash.ud : null, guard: w.guard || null });
            if (w.guard) w.guard.attach(id === 'cluster' ? 'panel' : 'hud', hud);
            if (id === 'cluster' && w.dash) w.dash.ud.attach(hud);
        }
        return { id, name: e.name, hud, settings, cfg: Object.assign({ title: APP_JSON.title }, CFG[id] || {}) };
    });
    // as main.js: a real BMW warning stops the drive demo on both displays (the cluster's engine sees it)
    const clE = w.engines.find((e) => e.id === 'cluster'), hudE = w.engines.find((e) => e.id === 'hud');
    if (clE && clE.hud && hudE && hudE.hud) clE.hud.demoPeers = [hudE.hud];
    // the car's own lever, as its gearbox says it (kit car.js live.stage), without making the car "present" (that would
    // end the demo data): a parked car in P unless the world says otherwise
    const lever = o.lever === undefined ? 'P' : o.lever;
    w.engines.forEach((e) => { if (e.hud && e.hud.demo && e.hud.demo.real && lever) e.hud.demo.real.live.stage = lever; });
    // as hud.start() would, without its timers: connection 0 of each engine, hello and ready from the stand-in; the
    // connections a layout asks for later ("conn" 1-3) connect as they are made, as on a started engine (hud.js _clientAt)
    w.engines.forEach((e) => {
        if (!e.hud) return;
        const at = e.hud._clientAt.bind(e.hud);
        e.hud._clientAt = (i) => {
            const n = e.hud.clients.length, c = at(i);
            e.hud.clients.slice(Math.max(1, n)).forEach((x) => { if (!x.sock && !w.noRender) { x.closed = false; x._open(); } });
            return c;
        };
        e.hud.client.closed = false; e.hud.client._open();
    });
    await flush();
    w.ctx = fakeCtx(w, o);
    i18n.forceLanguage(w.lang);
    if (o.uiLanguage) hmiLanguage.followUiLanguage(w.store, w.ctx.ui, logger(w, 'kit'));
    const Page = pageClass();
    try {
        w.rec = o.recorder === null ? null : o.recorder || fakeRecorder(o.rec);
        // 0.32: Maps on cluster's link (shared/woc_ctl.js) as main.js makes it; its sockets and files are not there (the
        // views say "no link") unless a test puts its state in (mapState); o.woc null: none (page_map.js says so)
        w.woc = o.woc === null ? null : makeWoc(w);
        // 0.36 (B4): the Store's updater link (shared/store_link.js) as main.js makes it; no updater socket here (the
        // view says «нет связи со Store») unless a test puts its state in (storeState); o.updater null: none
        w.upd = o.updater === null ? null : makeUpdater(w);
        // 0.33.0: the speed cameras' display (a real shared/cams_show.js on a stand-in service, camsWorld), as main.js
        // gives it to both engines and the page; o.cams null: none (the card says «не запустились»), a function: set up
        w.cams = o.cams === null ? null : camsWorld(w, o.cams);
        w.engines.forEach((e) => { if (e.hud) e.hud.cams = w.cams ? w.cams.show : null; });
        w.page = new Page(w.ctx, o.pageEngines ? w.engines.filter((e) => o.pageEngines.indexOf(e.id) >= 0) : w.engines, { recorder: w.rec, clock: w.clock, woc: w.woc, cams: w.cams ? w.cams.show : null, sig: o.sig || null, updater: w.upd });
        if (w.dash) { w.page.dash = w.dash.ud; w.page.dashJob = w.dash.job; }
        if (w.guard) w.page.guard = w.guard;
        await Promise.resolve(w.page.start());
    } catch (e) { problem('page start [' + w.name + ']', e && e.stack || e); w.page = null; }
    await flush();
    return w;
}
/**
 * The car's clock (shared/car_clock.js) on a stand-in hub, over the world's store (the raw kit store main.js gives it:
 * an old "timeZone" there is the zone set by hand) and data folder; car: the minutes east of UTC the cluster shows now
 * (fed once, a few seconds behind, as on the F40), null: nothing yet. clock.show(minutes) feeds it again.
 */
function carClock(store, dir, car) {
    const CarClock = require(path.join(SHARED, 'car_clock.js'));
    const h = {};
    const hub = { watch: (iface, inst, handlers) => { if (iface === 'de.bmw.infotainment.KombiIF') Object.assign(h, handlers); return Promise.resolve({ iface, available: true }); } };
    const c = new CarClock({ hub, settings: store, dataDir: dir, log: logger(null, 'clock') });
    c.show = (m) => {
        const d = new Date(Date.now() - 4000 + m * 60000);
        h.statusShowTimeDate({ displayHour: d.getUTCHours(), displayMinute: d.getUTCMinutes(), displaySecond: d.getUTCSeconds(), displayDateDay: d.getUTCDate(),
            displayDateWeekDay: 'MITTWOCH', displayDateMonth: d.getUTCMonth() + 1, displayDateYear: d.getUTCFullYear(), statusDisplayClockTimeDate: 1 });
    };
    if (typeof car === 'number') c.show(car);
    return c;
}
/** Maps on cluster's link for a world, as main.js makes it (the cluster's waze.js, the hub, the real car's lever). */
function makeWoc(w) {
    let WocCtl;
    try { WocCtl = require(path.join(SHARED, 'woc_ctl.js')); } catch (e) { problem('woc_ctl.js', e && e.stack || e); return null; }
    const eng = () => { const e = w.engines.find((x) => x.id === 'cluster' && x.hud) || w.engines.find((x) => x.hud); return e ? e.hud : null; };
    const real = () => { const h = eng(); return h && h.demo && h.demo.real ? h.demo.real.live : null; };
    return new WocCtl({ log: logger(w, 'map'), hub: w.signals, waze: () => { const h = eng(); return h && h.waze ? h.waze : null; },
        motion: { demo: () => { const h = eng(); const d = h && h.car && h.car.data ? h.car.data() : null; return !!(d && d.demo); },
            stage: () => { const r = real(); return r ? r.stage : undefined; }, gear: () => { const r = real(); return r ? r.gear : undefined; } } });
}
/** 0.36 (B4): the Store's updater link for a world, as main.js makes it (parked by the map link's rule); its socket a path that is not there. */
function makeUpdater(w) {
    let StoreLink;
    try { StoreLink = require(path.join(SHARED, 'store_link.js')); } catch (e) { return null; }       // an older shared/ (--shared): none
    return new StoreLink({ log: logger(w, 'store'), parked: () => (w.woc ? w.woc.parked() : { ok: false, why: 'noSpeed' }), app: { id: 'cat_clusters', version: APP_JSON.version },
        path: path.join(TMP, 'no-updater.sock') });
}
function dispose(w) {
    if (w.woc) { try { w.woc.close(); } catch (e) { /* gone */ } }
    if (w.upd) { try { w.upd.close(); } catch (e) { /* gone */ } }
    clock.dropWorld(w);
    w.clients.forEach((c) => { try { c.closed = true; c.sock = null; c.ready = false; } catch (e) { /* gone */ } });
    if (CURRENT === w) CURRENT = null;
}
function pageClass() {
    const m = require(path.join(SHARED, 'page.js'));
    return typeof m === 'function' ? m : m.Page;
}

function fakeCtx(w, o) {
    const missing = new Set();
    w.missing = missing;
    const ui = {
        image: (name, cv) => { w.last = cv; return Promise.resolve(); },
        text: (n, t) => { w.uiText.push([n, t]); return Promise.resolve(); },
        visible: (n, on) => { w.uiText.push([n, on ? 'visible' : 'hidden']); return Promise.resolve(); },
        cells: () => Promise.resolve(),
        onClick: (n, fn) => { w.clicks[n] = fn; },
        onAction: (n, fn) => { w.clicks[n] = fn; },
        onVisible: (fn) => w.visFns.push(fn),
        isVisible: () => true,
        comp: () => null,
        refreshLanguage: () => { w.layoutFns.forEach((fn) => fn()); return Promise.resolve(); },
        trackText() {},
    };
    const gpu = () => w.path === 'gpu';
    const display = {
        own: gpu, active: gpu, layout: () => (gpu() ? 'full' : 'standard'),
        get place() { return gpu() ? { full: true, scale: SCALE, extra: EXTRA } : null; },
        get gpu() { return gpu() ? { ready: true, native: true, touch: true } : null; },
        sheet: null,
    };
    const ctx = {
        app: {}, ui, settings: w.store, log: logger(w, 'page'), spec: w.spec, dataDir: w.dir, signals: w.signals, display, background: null,
        theme: () => themes.theme('m_tricolour'),
        controller: { grab() {}, onInput() {} },
        canvas: (cw, ch) => {
            const r = new CheckRec(cw, ch, gpu() ? SCALE : 1);
            r.chrome = gpu() ? { tabs: null } : null;
            r.place = gpu() ? display.place : null;
            r.own = gpu();
            r.extra = gpu() ? EXTRA : 0;
            return r;
        },
        loop: (name, fps, fn) => { w.loopFn = fn; return { kick: () => { w.kicks++; }, stop() {} }; },
        onLayout: (fn) => w.layoutFns.push(fn),
        onTab: (fn) => { w.tabFn = fn; },
        onTap: (fn) => { w.tapFn = fn; },
        onScroll: (fn) => { w.scrollFn = fn; },
        onBack: (fn) => { w.backFn = fn; },
        openSettings: () => { w.openSettings++; },
        hideButton: (id) => { w.hidden.push(id); },
        sheet: (sh) => { w.sheets.push(sh); return gpu(); },
        // the head unit's keyboard (kit/runtime/mgu.js ctx.spell): w.spellAnswer is its text, null (left without OK), or
        // an Error (it did not open)
        spell: (title) => {
            w.spells.push(title);
            const a = w.spellAnswer;
            return a instanceof Error ? Promise.reject(a) : Promise.resolve(a);
        },
    };
    // what the page asks of the kit that this stand-in has not got (reported: the kit may not have it either)
    const watch = (obj, label) => new Proxy(obj, { get(t, k) {
        if (typeof k === 'string' && !(k in t) && k !== 'then' && k !== 'toJSON' && k !== 'inspect') missing.add(label + '.' + k);
        return t[k];
    } });
    ctx.ui = watch(ui, 'ctx.ui');
    ctx.display = watch(display, 'ctx.display');
    return watch(ctx, 'ctx');
}

/* ---------------- a stand-in trip recorder (shared/recorder.js, design 5.6) ---------------- */

// canaries: the car's key and a position must never be drawn or logged by the page, even when a view carries them
const REC_KEY = 'cK9vQ2xW7mZ4pL8sR3tY6uB1nD5fG0hJ2aE7iO9wX4k';
const REC_LAT = 55.7539123, REC_LON = 37.6208456;
const REC_HOST = 'rec.example.ru';
const MIB = 1048576;
function deepFreeze(o) { Object.keys(o).forEach((k) => { if (o[k] && typeof o[k] === 'object') deepFreeze(o[k]); }); return Object.freeze(o); }
/**
 * The recorder as the page sees it: view() (a fresh deep-frozen copy each time: the page must never change it), the
 * calls it gets (r.calls, without view), onChange. set(v): the view set up for a test. Its setHost is a small stand-in
 * for the uploader's (design 6.6: latin, https, format), a found address then pairs.
 */
function fakeRecorder(set) {
    const r = {
        calls: [], views: 0, listeners: [], carId: 'car-3f9a2c', key: REC_KEY,
        v: {
            started: true, on: false, autoStart: true, rec: 'off', why: null, full: false, trip: null, gps: 'ok',
            store: { bytes: 4404019, cap: 32 * MIB, trips: 3, segs: 9, unsentSegs: 2, unsentBytes: 61440, lostSegs: 0, lastSentAt: Date.now() - 26 * 3600000 },
            up: { state: 'sending', host: REC_HOST, code: null, sent: 1, total: 3, http: 201, lastAt: Date.now() - 26 * 3600000, nextMs: null, paired: true },
            // 0.37: the search for a known Wi-Fi (shared/wifi_seek.js view())
            wifi: { state: 'idle', saved: 2, can: true, enabled: true },
            // what a careless view might carry: never drawn
            pos: { lat: REC_LAT, lon: REC_LON }, key: REC_KEY,
        },
        view() { r.views++; return deepFreeze(JSON.parse(JSON.stringify(r.v))); },
        setHost(text) {
            r.calls.push(['setHost', text]);
            const t = String(text).trim();
            if (/[^\x20-\x7e]/.test(t)) return Promise.resolve({ ok: false, why: 'latin' });
            let h = t.toLowerCase();
            if (/^http:\/\//.test(h)) return Promise.resolve({ ok: false, why: 'https' });
            h = h.replace(/^https:\/\//, '').replace(/\/$/, '');
            if (!/^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(h)) return Promise.resolve({ ok: false, why: 'format' });
            Object.assign(r.v.up, { host: h, state: 'pairing', code: null, paired: false });
            return Promise.resolve({ ok: true });
        },
        forget() { r.calls.push(['forget']); Object.assign(r.v.up, { host: null, state: 'noserver', code: null, paired: false }); },
        sendNow() { r.calls.push(['sendNow']); },
        wifiNow() { r.calls.push(['wifiNow']); Object.assign(r.v.wifi, { state: 'seeking', can: false }); return true; },
        reconnect() { r.calls.push(['reconnect']); Object.assign(r.v.up, { state: 'pairing', code: null, paired: false }); return Promise.resolve(); },
        wipe() { r.calls.push(['wipe']); Object.assign(r.v.store, { bytes: 0, trips: 0, segs: 0, unsentSegs: 0, unsentBytes: 0, lostSegs: 0 }); return Promise.resolve({ ok: true, error: null }); },
        clearLost() { r.calls.push(['clearLost']); r.v.store.lost = null; return Promise.resolve(true); },
        pageOpen(on) { r.calls.push(['pageOpen', on]); },
        onChange(fn) { r.listeners.push(fn); return () => { r.listeners = r.listeners.filter((x) => x !== fn); }; },
    };
    if (set) set(r.v, r);
    return r;
}
/** The calls a recorder got, as text ("pageOpen true, sendNow"). */
function recCalls(w, from) { return w.rec ? w.rec.calls.slice(from || 0).map((c) => c.join(' ')).join(', ') : '(no recorder)'; }

/* ---------------- 0.33.0: the speed cameras' service, a stand-in (shared/cams.js view() as CONTRACT-CAMS §3.1) ---------------- */

// rows per country of a pack like the server's europe one (the few under 100 as OSM has them, 18.12; none: no data)
const CAMS_FEW = { ME: 13, AL: 24, BG: 81, IE: 27, MT: 21, AD: 11, DK: 25, IS: 19, EE: 88, MD: 82 };
const CAMS_NONE = { XK: 1, VA: 1, SM: 1, MC: 1 };
// the nine sources' attribution as the server joins them (with © and letters the page's atlases lack: folded)
const CAMS_ATTR = '© OpenStreetMap contributors, ODbL; Ministère de l\'Intérieur, data.gouv.fr (Licence Ouverte 2.0); Statens vegvesen, NVDB (NLOD); ' +
    'Väylävirasto (CC BY 4.0); Trafikverket (CC0); Rijkswaterstaat (CC0); Bruxelles Mobilité (CC BY 4.0); Provincia autonoma di Bolzano (CC0); ' +
    'Ministério da Administração Interna (CC BY 4.0)';
/**
 * The cameras for a world: { show (a real cams_show.js), svc (the stand-in service: view() a fresh deep-frozen copy of
 * svc.v, its calls), v }. set(v, svc, w): the view set up for a test. The countries: all 56 in their default modes, a
 * pack's rows (CAMS_FEW, CAMS_NONE, else 500; off: 0).
 */
function camsWorld(w, set) {
    const CC = require(path.join(SHARED, 'cams_countries.js'));
    const CamsShow = require(path.join(SHARED, 'cams_show.js'));
    const now = Date.now();
    const svc = {
        calls: [], views: 0, listeners: [], checkAnswer: 'ok',
        st: { v: 1, seq: 1, on: false, cam: null, sec: null, speed: null },
        v: {
            on: true, started: true, broken: false,
            pos: { state: 'ok', src: 'nav', hz: { nav: 3.1, gnss: 1 }, q: 'map', ageS: 0, hdg: 'nav', retried: false, joined: false, still: false },
            data: { src: 'server', set: 'europe', serial: 57, built: new Date(now - 26 * 3600000).toISOString(), got: now - 3600000, checked: now - 3600000, ageDays: 0,
                rows: 43159, countries: 38, attr: CAMS_ATTR, lic: [], note: null, loadMB: 3.9 },
            dl: { state: 'ok', why: null, up: 'idle', checked: now - 3600000, nextMs: 82800000, canCheck: true },
            countries: CC.ROWS.map((r) => ({ cc: r[0], mode: r[1], dflt: r[1], mobile: r[2], legal: r[3],
                rows: r[1] === 'off' ? 0 : CAMS_NONE[r[0]] ? 0 : CAMS_FEW[r[0]] !== undefined ? CAMS_FEW[r[0]] : 500 })),
            counts: { warned: 0, kinds: { fixed: 0, red: 0, section: 0, zone: 0, mobile: 0 }, passed: 0, lost: 0, parallel: 0, sections: 0 },
            // what a careless view might carry: never drawn
            pos_: { lat: REC_LAT, lon: REC_LON }, key: REC_KEY,
        },
        status() { return Object.assign({}, svc.st); },
        view() { svc.views++; return deepFreeze(JSON.parse(JSON.stringify(svc.v))); },
        checkNow() { svc.calls.push('checkNow'); return svc.checkAnswer; },
        retryPos() { svc.calls.push('retryPos'); Object.assign(svc.v.pos, { state: 'waiting', retried: true }); return true; },
        onView(fn) { svc.listeners.push(fn); return () => {}; },
        onStatus() { return () => {}; },
    };
    const eng = (id) => { const e = w.engines.find((x) => x.id === id); return e ? e.hud : null; };
    const show = new CamsShow({ cams: svc, settings: w.store, log: logger(w, '[cams]'), extras: null, hooks: {
        stage: () => { const h = eng('cluster') || eng('hud'); return h && h.demo && h.demo.real ? h.demo.real.live.stage : undefined; },
        demo: () => false,
        waze: () => { const h = eng('cluster'); return h && h.waze ? h.waze : null; },
        hud: () => { const h = eng('hud'); return h && typeof h.camsCanShow === 'function' ? h.camsCanShow() : null; },
    } });
    const out = { show, svc, v: svc.v };
    if (typeof set === 'function') set(svc.v, svc, out);
    return out;
}

/**
 * 0.40: the owner's own dashboards for a world: a real shared/user_dash.js on its folder, files as the job would bring them, and a stand-in job.
 * o: { items: [{ id, name, is: 'good' | 'new' | 'refused', code, newer: 'new' | 'refused', thumb: a theme's name }], job: over its view(),
 * full, set(ud, job) }.
 */
async function dashWorld(w, o) {
    const UserDash = require(path.join(SHARED, 'user_dash.js')), D = require(path.join(SHARED, 'dash'));
    const ud = new UserDash({ dataDir: w.dir, version: APP_JSON.version, log: logger(w, 'dash') });
    ud.open();
    const take = async (it, rev) => {
        const d = D.blank(it.id); d.rev = rev; d.name = it.name;
        d.elements.push({ id: 'rev', type: 'bar', src: 'rpm', x: 480, y: 440, w: 960, h: 12, min: 0, max: 7000 });
        if (it.thumb) d.thumb = 'data:image/png;base64,' + themePng(it.thumb).toString('base64');
        const body = Buffer.from(JSON.stringify(d));
        const r = await ud.take({ id: it.id, rev, sha: require('crypto').createHash('sha256').update(body).digest('hex'), bytes: body.length, name: it.name, need: [] }, body);
        if (r) problem('own dashboard ' + it.id, r);
        return ud.items.get(it.id);
    };
    for (const it of o.items || []) {
        const x = await take(it, 1);
        if (it.is === 'good') { x.good = x.fresh; x.fresh = null; if (it.newer) await take(it, 2); }
        if (it.is === 'refused' || it.newer === 'refused') { x.seen = x.fresh.sha; ud._bad(x, x.fresh, it.code || 'throw'); }
    }
    ud.full = o.full === true;
    const job = { kicks: [], v: Object.assign({ ready: true, host: true, busy: false, why: null, at: Date.now() - 5 * 60000 }, o.job), view() { return Object.assign({}, job.v); }, kick(x) { job.kicks.push(x); }, onChange() { return () => {}; } };
    await ud.io;
    return { ud, job };
}
/** An 8-bit PNG of RGB rows (what a browser's canvas gives), from a theme's own little picture. */
const PNGS_OF = {};
function themePng(name) {
    if (PNGS_OF[name]) return PNGS_OF[name];
    const zlib = require('zlib'), p = JSON.parse(fs.readFileSync(path.join(ROOT, 'apps', 'cat_clusters', 'panel', 'previews', name + '.json'), 'utf8')).small, px = require(path.join(SHARED, 'preview_px.js'))(p);
    const raw = Buffer.alloc((p.w * 3 + 1) * p.h);
    for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) px.copy(raw, y * (p.w * 3 + 1) + 1 + x * 3, (y * p.w + x) * 4, (y * p.w + x) * 4 + 3);
    const part = (t, d) => { const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length, 0); b.write(t, 4, 'latin1'); d.copy(b, 8); return b; };       // no sum: our reader does not ask for it
    const head = Buffer.alloc(13); head.writeUInt32BE(p.w, 0); head.writeUInt32BE(p.h, 4); head[8] = 8; head[9] = 2;
    return (PNGS_OF[name] = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), part('IHDR', head), part('IDAT', zlib.deflateSync(raw)), part('IEND', Buffer.alloc(0))]));
}

/* ---------------- drawing a frame, reading it ---------------- */

/** Draw one frame (the page's loop function, as the kit calls it) and read it: texts, targets, images. */
async function frame(w) {
    w.last = null;
    if (!w.loopFn) throw new Error('the page made no loop (ctx.loop)');
    let done = false, err = null;
    Promise.resolve().then(() => w.loopFn()).then(() => { done = true; }, (e) => { done = true; err = e; });
    for (let i = 0; i < 40 && !done; i++) { await flush(); if (!done) await clock.tick(5); }
    if (err) throw err;
    const cv = w.last;
    if (!cv) throw new Error('the page drew nothing (ctx.ui.image)');
    const s = snapshot(w, cv);
    // the page's own count of texts it had to cut to fit (page.js tx(): this.cuts, this.cutList)
    if (w.page && typeof w.page.cuts === 'number') { s.cuts = w.page.cuts; s.cutList = (w.page.cutList || []).slice(); }
    return s;
}
function snapshot(w, cv) {
    const targets = (cv.targets || []).slice();
    const texts = cv.texts.slice();
    const s = { w, cv, texts, targets, images: Array.from(cv.images || []), tabs: cv.chrome && cv.chrome.tabs, bottom: G.pageBottom(cv), width: cv.w,
        words: cv.words().slice(), path: w.path, lang: w.lang };
    // the texts in each target: a text belongs to the smallest target its middle is in
    s.inTarget = targets.map(() => []);
    // a list or a question over the view: the view's texts under it belong to none of its targets
    const overlay = targets.some((g) => /^(pick|confirm):close$/.test(g.key));
    texts.forEach((t, idx) => {
        const split = cv.dimAt !== undefined ? cv.dimAt : cv.firstTarget;
        t.under = overlay && split >= 0 && idx < split;
        if (t.frame || t.under) { t.target = -1; return; }
        const b = box(t), cx = b.x + b.w / 2, cy = b.y + b.h / 2;
        let best = -1;
        targets.forEach((g, i) => {
            if (cx >= g.x && cx <= g.x + g.w && cy >= g.y && cy <= g.y + g.h && (best < 0 || g.w * g.h < targets[best].w * targets[best].h)) best = i;
        });
        t.target = best;
        if (best >= 0) s.inTarget[best].push(t);
    });
    s.label = (i) => s.inTarget[i].map((t) => t.s).join(' ');
    s.keys = targets.map((t) => t.key);
    s.sig = s.keys.join('|');
    s.all = texts.filter((t) => !t.frame).map((t) => t.s);
    s.joined = s.all.join(' ');
    s.has = (re) => s.all.some((x) => (typeof re === 'string' ? x.indexOf(re) >= 0 : re.test(x))) || (typeof re === 'string' ? s.joined.indexOf(re) >= 0 : re.test(s.joined));
    return s;
}
/** Where text t lies (its baseline at y): x, y (top), w, h. */
function box(t) {
    const x = t.align === 'center' ? t.x - t.w / 2 : t.align === 'right' ? t.x - t.w : t.x;
    return { x, y: t.y - t.size * 0.78, w: t.w, h: t.size };
}
/** The target whose texts match re (the smallest when several do), else the one whose key does; -1 if none. */
function find(s, re, opt) {
    const test = (x) => (typeof re === 'string' ? x.indexOf(re) >= 0 : re.test(x));
    let best = -1;
    s.targets.forEach((g, i) => {
        if (opt && opt.not && opt.not.indexOf(i) >= 0) return;
        if (test(s.label(i)) && (best < 0 || g.w * g.h < s.targets[best].w * s.targets[best].h)) best = i;
    });
    if (best < 0 && (!opt || opt.keys !== false)) s.targets.forEach((g, i) => { if (best < 0 && typeof re !== 'string' && re.test(String(g.key))) best = i; });
    return best;
}
/** Press target i (a tap, or the controller's press: its run()), then draw the next frame. */
async function pressAt(w, s, i) {
    const g = s.targets[i];
    if (!g) throw new Error('no target ' + i);
    await Promise.resolve(g.run());
    await flush();
    return frame(w);
}
async function pressKey(w, s, key) {
    const i = s.keys.indexOf(key);
    if (i < 0) throw new Error('no target with key ' + key + ' (has ' + s.keys.join(', ') + ')');
    return pressAt(w, s, i);
}
async function press(w, s, re, what) {
    const i = find(s, re);
    if (i < 0) throw new Error('no target for ' + (what || re) + ' (targets: ' + s.targets.map((g, j) => g.key + ' "' + s.label(j) + '"').join(', ') + ')');
    return pressAt(w, s, i);
}
/** The controller pushed left with nothing left of it (ctx.onBack), then the next frame. */
async function back(w) {
    let r;
    if (!w.backFn) r = undefined; else r = w.backFn();
    await flush();
    return { closed: r, s: await frame(w) };
}

/* ---------------- the checks every frame gets (1-5, 8) ---------------- */

const PNGS = [];
/** Every view and state drawn is checked: meta { view, state, dev } */
function checkFrame(s, meta) {
    const where = s.lang + ' ' + meta.view + ' [' + s.path + ' ' + s.w.hudSize + (meta.state ? ' ' + meta.state : '') + ']';
    seenViews.add(s.lang + ' ' + meta.view);
    // 0.32: the reasons «Карта» shows as they came from Maps on cluster (English, under our words: page_map.js raw())
    const mapRaw = (s.w && s.w.page && s.w.page._mapRaw) || [];
    // 0.33.0: the sources of the cameras' base as the pack names them (Latin, folded to the page's letters: page_cams.js raw())
    const camsRaw = meta.view === 'camsCountries' ? (s.w && s.w.page && s.w.page._camsRaw) || [] : [];
    // 0.40: the names the owner gave his dashboards: his words, in any letters
    const dashRaw = (s.w && s.w.dash && s.w.dash.ud.view().items.map((x) => x.name).filter(Boolean)) || [];
    const isDev = (t) => meta.dev || mapRaw.indexOf(t.s) >= 0 || camsRaw.indexOf(t.s) >= 0;
    s.texts.forEach((t, idx) => {
        if (t.frame) return;
        counts.texts++;
        // 1. size (0.33.0: «Камеры: страны» may take its names and notes down to 18 px to fit, CONTRACT-CAMS §V.6)
        const min = isDev(t) || meta.view === 'camsCountries' ? 18 : 20;
        if (t.size < min) issue('size', where, '"' + clip(t.s) + '" is ' + t.size + ' px (at least ' + min + ')');
        // 2. glyphs of its family at the size drawn
        const f = fonts.get(t.font, t.size * t.scale, t.s);
        if (!f) issue('glyph', where, 'no font ' + t.font + ' for "' + clip(t.s) + '"');
        else {
            const miss = [];
            const box = [];
            for (const ch of t.s) {
                const cp = ch.codePointAt(0);
                if (!f.glyphs[cp]) { if (miss.indexOf(ch) < 0) miss.push(ch); } else if (cp > 127 && tofu(f, cp) && box.indexOf(ch) < 0) box.push(ch);
            }
            const u = (c) => '"' + c + '" U+' + c.codePointAt(0).toString(16).toUpperCase();
            if (miss.length) issue('glyph', where, '"' + clip(t.s) + '" (' + t.font + ' ' + t.size + '): no ' + miss.map(u).join(', ') + ' -> "?"');
            if (box.length) issue('glyph', where, '"' + clip(t.s) + '" (' + t.font + ' ' + t.size + '): ' + box.map(u).join(', ') + ' is an empty box in the atlas (drawn as a box)');
        }
        // L5: the page draws its own words, literal (the kit's t() swaps phrases: the theme "Redline" would turn Russian)
        if (!t.literal && !meta.sheet && /[A-Za-z]/.test(t.s)) issue('literal', where, '"' + clip(t.s) + '" drawn through the kit\'s t() (literal: false)');
        // 3. / 8. the language
        if (s.lang === 'ru' && !isDev(t)) {
            // («Cluster renderer» broken over two lines is that name still)
            const nx = s.texts[idx + 1], pv = s.texts[idx - 1], own = nx && /Cluster$/.test(t.s) && /^renderer/.test(nx.s) ? t.s.slice(0, -7) : pv && /^renderer/.test(t.s) && /Cluster$/.test(pv.s) ? t.s.slice(8) : t.s;
            const left = latinLeft(dashRaw.reduce((a, n) => a.split(n).join(' '), own));
            if (left) issue('latin', where, '"' + clip(t.s) + '": Latin "' + left + '"');
        }
        if (s.lang === 'en') {
            const cyr = dashRaw.reduce((a, n) => a.split(n).join(' '), t.s.replace(/Русский/g, ''));
            if (/[Ѐ-ӿ]/.test(cyr)) issue('cyrillic', where, '"' + clip(t.s) + '"');
        }
        // 4. cut: past the page's sides, wider than its button, or ended with "…" that is no phrase of the dictionary
        const b = box(t);
        if (b.x < -1 || b.x + b.w > s.width + 1) issue('cut', where, '"' + clip(t.s) + '" runs past the page (' + Math.round(b.x) + '..' + Math.round(b.x + b.w) + ')');
        if (t.target >= 0) {
            const g = s.targets[t.target];
            if (b.x < g.x - 2 || b.x + b.w > g.x + g.w + 2) issue('cut', where, '"' + clip(t.s) + '" is wider than its button ' + g.key + ' (' + Math.round(b.w) + ' px in ' + Math.round(g.w) + ')');
        }
        if (s.cuts === undefined && /(…|\.\.\.)$/.test(t.s) && !wholePhrase(t.s)) issue(meta.cutsOk ? 'cutinfo' : 'cut', where, '"' + clip(t.s) + '" looks cut short');
    });
    if (s.cuts) (s.cutList && s.cutList.length ? s.cutList : ['(' + s.cuts + ' texts)']).forEach((x) => issue('cut', where, 'cut to fit by the page: "' + clip(x, 90) + '"'));
    // a number broken over two lines by wrapping ("7" / "000": a plain space between its thousands)
    const tx = s.texts.filter((t) => !t.frame);
    for (let i = 1; i < tx.length; i++) {
        const a = tx[i - 1], b = tx[i];
        if (Math.abs(a.x - b.x) <= 1 && b.y > a.y && b.y - a.y <= a.size * 1.8 && /\d$/.test(a.s) && /^\d{3}\b/.test(b.s)) issue('cut', where, 'a number broken over two lines: "' + clip(a.s, 50) + '" / "' + clip(b.s, 30) + '" (a no-break space in it, or no wrap there)');
    }
    // the header's chips (GPU: the kit draws them in its header)
    if (s.tabs && s.tabs.badges) s.tabs.badges.forEach((b) => {
        const t = String(b.text || '');
        if (s.lang === 'ru' && latinLeft(t)) issue('latin', where, 'header chip "' + t + '"');
        if (s.lang === 'en' && /[Ѐ-ӿ]/.test(t)) issue('cyrillic', where, 'header chip "' + t + '"');
        if (/^(CLUSTER|HUD|ПРИБОРЫ)\b.*\b(ON|OFF|ВКЛ|ВЫКЛ)/i.test(t)) issue('chips', where, 'header chip "' + t + '" (only DEMO / DEMO DATA stay)');
    });
    if (s.tabs && s.tabs.tabs && s.tabs.tabs.length) issue('chips', where, 'header tabs ' + JSON.stringify(s.tabs.tabs) + ' (none on the simple page)');
    // 5. targets (a kit sheet's rows are the kit's: clipped where the list scrolls)
    const keys = new Set();
    if (meta.sheet) { if (PNG_DIR) PNGS.push({ s, name: (s.lang + '_' + meta.view + '_' + s.path + '_' + s.w.hudSize).replace(/[^\w.@-]+/g, '_') }); return; }
    s.targets.forEach((g, i) => {
        counts.targets++;
        const name = g.key + ' "' + clip(s.label(i)) + '"';
        if (g.x < -1 || g.y < -1 || g.x + g.w > s.width + 1 || g.y + g.h > s.bottom + 1) issue('target', where, name + ' outside the view (' + [g.x, g.y, g.w, g.h].map(Math.round).join(',') + ', page bottom ' + s.bottom + ')');
        if (g.h < 52) issue('target', where, name + ' is ' + Math.round(g.h) + ' px high (at least 56, chips 52)');
        else if (g.h < 56) issue('target52', where, name + ' is ' + Math.round(g.h) + ' px high (chips and Back only)');
        if (keys.has(g.key)) issue('target', where, 'two targets with the key ' + g.key + ' (the controller keeps its place by key)');
        keys.add(g.key);
    });
    if (s.targets.length > 30) issue('target', where, s.targets.length + ' targets (at most 30)');
    if (meta.fits508) {
        s.targets.forEach((g, i) => { if (g.y < 50 - 8 || g.y + g.h > 508 + 8) issue('target', where, g.key + ' "' + clip(s.label(i)) + '" outside y 50-508 (the main screen and More fit the software path)'); });
        s.texts.forEach((t) => { if (t.frame) return; const b = box(t); if (b.y < 50 - 2 || b.y + b.h > 508 + 2) issue('target', where, 'text "' + clip(t.s) + '" outside y 50-508 (the main screen and More fit the software path)'); });
    }
    if (PNG_DIR) PNGS.push({ s, name: (s.lang + '_' + meta.view + (meta.state ? '_' + meta.state : '') + '_' + s.path + '_' + s.w.hudSize).replace(/[^\w.@-]+/g, '_') });
}
const counts = { texts: 0, targets: 0 };
/**
 * An atlas entry that is only a box (the font the atlas was baked from had no such glyph: the original bake put its
 * empty-glyph box in for the arrows ← ↑ → ↓, so "in the atlas" is not "drawn"): its ink a rectangle outline, all four
 * sides lit and nothing inside.
 */
const tofuSeen = new Map();
function tofu(f, cp) {
    const key = f.family + f.size + ':' + cp;
    if (tofuSeen.has(key)) return tofuSeen.get(key);
    const g = f.glyphs[cp];
    let out = false;
    if (g && g[2] && g[3] && f.alpha) {
        const a = f.alpha, W = f.atlasW, lit = (x, y) => a[(g[1] + y) * W + g[0] + x] > 96;
        let x0 = 1e9, x1 = -1, y0 = 1e9, y1 = -1;
        for (let y = 0; y < g[3]; y++) for (let x = 0; x < g[2]; x++) if (lit(x, y)) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
        if (x1 - x0 >= 5 && y1 - y0 >= 5) {
            const side = (n, fn) => { let k = 0; for (let j = 0; j < n; j++) if (fn(j)) k++; return k / n; };
            const w = x1 - x0 + 1, h = y1 - y0 + 1;
            const sides = [side(w, (j) => lit(x0 + j, y0)), side(w, (j) => lit(x0 + j, y1)), side(h, (j) => lit(x0, y0 + j)), side(h, (j) => lit(x1, y0 + j))];
            let ink = 0, n = 0;
            for (let y = y0 + 2; y < y1 - 1; y++) for (let x = x0 + 2; x < x1 - 1; x++) { n++; if (lit(x, y)) ink++; }
            out = sides.every((v) => v > 0.8) && n > 0 && ink / n < 0.05;
        }
    }
    tofuSeen.set(key, out);
    return out;
}
const seenViews = new Set();
function clip(x, n) { n = n || 70; x = String(x); return x.length > n ? x.slice(0, n - 3) + '...' : x; }

/* ---------------- the words allowed to stay Latin on the Russian page (spec 2.2, 5.3) ---------------- */

function optionLabels(key) { const s = APP_JSON.settings.find((x) => x.key === key); return s ? (s.options || []).map((o) => String(o[1])) : []; }
// 0.34.0: the HUD's Auto layout is a word on the Russian page («Авто», themeName), not a Latin name: no 'Auto' here
const THEME_NAMES = optionLabels('c_hudLayout').concat(optionLabels('h_hudLayout')).filter((n) => !/[()]/.test(n) && !/calibration/i.test(n)).filter((n) => n !== 'Auto');
const LATIN_OK = THEME_NAMES.concat(optionLabels('c_badge'), [
    'Cluster renderer', 'Cat Clusters CarPlay mirror', 'Cat Clusters', 'Cat', 'Clusters', 'mirror', 'CarPlay', 'CARPLAY', 'STORE', 'Apple', 'Google', 'G', 'Waze', 'Store', 'iDrive', 'Live Cockpit',
    'Android Auto',
    // 0.36.0: every drive mode by the name the page gives it (hud.js modeText: the G-ball's note, SPORT INDIVIDUAL's cell)
    'SPORT INDIVIDUAL', 'COMFORT INDIVIDUAL', 'ECO PRO INDIVIDUAL', 'COMFORT PLUS', 'ECO PRO PLUS', 'ADAPTIVE',
    'COMFORT', 'SPORT PLUS', 'SPORT+', 'SPORT', 'ECO PRO', 'HYBRID', 'ELECTRIC', 'HUD', 'BMW', 'ALPINA', 'PHEV', 'English', 'DEMO',
    // the recorder (0.29.0): its server's address as typed (the test's), the phone's hotspot path, GPS, https
    // (and the example in «Проверьте адрес: только имя сайта, например rec.example.com»)
    'GPS', 'Wi-Fi', 'https', 'rec.example.ru', 'rec.example.ru:8443/cc', 'rec.example.com',
    'M135i', 'F40', 'M8', 'M3', 'M5', 'M235i', 'X3 M40i', 'B48', 'B58', 'xDrive', 'Retro 80s', '80s', 'UTC', 'psi', 'dpi', 'mph', 'lb-ft', 'hp', 'g', 'X', 'Z', 'i', 'M', 'P', 'D', 'S',
    // 0.33.0, the speed cameras: the data's source and licence, the server's README, «· N — камер в базе меньше 100»
    'OpenStreetMap', 'ODbL', 'README', 'N',
    // 0.34, «Что нового»: BMW's own name of the button (the owner knows it so)
    'Auto Hold',
    // 0.35, the helper's Bluetooth probe (Developer details' third tab): the standard's name, as BMW's menu writes it;
    // the lap timer's name in «Что нового» 0.35
    'Bluetooth', 'RaceBox',
    // 0.37, the search for a known Wi-Fi: the phone, the Store component's own title, the label in capitals
    'iPhone', 'Internet uplink', 'WI-FI',
    // 0.46, the app that takes the recording over (page_link.js): its name
    'Cat Link', 'CAT LINK',
    // 0.38, the map engine: the tool's own name, as the Store lists it under «Системные утилиты»
    'Maps on cluster',
]).sort((a, b) => b.length - a.length);
/** The Latin left in s once the allowed names, units (°C, °F) and hex numbers (0x351) are taken out; '' when none. */
function latinLeft(s) {
    let x = ' ' + s + ' ';
    x = x.replace(/0x[0-9a-fA-F]+/g, ' ').replace(/°[CF]\b/g, ' ');
    LATIN_OK.forEach((w) => {
        const re = new RegExp('(^|[^A-Za-z0-9])' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?=$|[^A-Za-z0-9])', 'g');
        x = x.replace(re, '$1 ');
    });
    const m = x.match(/[A-Za-z][A-Za-z0-9'’-]*/g);
    return m ? m.join(' ') : '';
}
let FULL = new Set();      // phrases that end in "…" on purpose (the dictionary's)
function wholePhrase(s) { return FULL.has(s) || FULL.has(s.replace(/\.\.\.$/, '…')); }


/* ---------------- the views, found by the spec's Russian words (spec 3.1-3.6) ---------------- */

// Each view: how to get there from its parent (a target found by its Russian text, or by where it is on the main
// screen), its parent, and whether it is an overlay (a picker or a question: no Back of its own). The Russian run
// keeps each target's key, and the English one presses the same keys (the keys don't change with the language).
const TILES = [
    ['p1', /Темы по режимам/], ['p2', /Датчики в темах/], ['p3', /Вид приборов/], ['p4', /Вид HUD/], ['p5', /HUD: положение/],
    ['p6', /Предупреждения и лампы/], ['p7', /G-метр/], ['p8', /Машина и единицы/], ['p9', /(^| )Демо( |$)/], ['p11', /Самописец/],
    // 0.36: «О приложении» where «Проверки» was (its «Разработчик ›» only in the developer mode: needDev)
    ['about', /^О приложении/],
];
const VIEWS = [
    { name: 'gallery_cluster', parent: 'main', by: 'pic:c' },
    { name: 'gallery_hud', parent: 'main', by: 'pic:h' },
    { name: 'more', parent: 'main', by: /^Ещё/ },
    // 0.32: the map's card opens «Карта», its «Ещё ›» opens «Карта › Ещё»
    { name: 'map', parent: 'main', by: /^Карта( |$)/ },
    { name: 'mapMore', parent: 'map', by: /^Ещё$/ },
    // 0.36 (B4): «Карта › Ещё» › «Подробнее»: the reasons as they came
    { name: 'mapRaw', parent: 'mapMore', by: /^Подробнее$/ },
    // 0.33.0: the cameras' card opens «Камеры», its «Страны» opens «Камеры: страны»
    { name: 'cams', parent: 'main', by: /^Камеры( |$)/ },
    { name: 'camsCountries', parent: 'cams', by: /^Страны/ },
    // 0.34: «Что нового» from More's header
    { name: 'news', parent: 'more', by: /^Что нового$/ },
].concat(TILES.map((t) => ({ name: t[0], parent: 'more', by: t[1] })), [
    { name: 'badge', parent: 'p3', by: /Шильдик/ },
    { name: 'gallery_mode', parent: 'p1', by: /COMFORT|Всегда/ },
    // 0.36: «Разработчик» (page_dev.js) behind «О приложении», in the developer mode only (open() turns it on first);
    // its tabs «Сигналы» and «Калибровка» are drawn in traverse
    { name: 'details', parent: 'about', by: /^Разработчик/, dev: true, needDev: true },
    { name: 'pick_units', parent: 'p8', by: /^Единицы /, overlay: true },
    { name: 'pick_colours', parent: 'p4', by: /Цвета/, overlay: true },
    { name: 'confirm_reset', parent: 'p2', by: /Вернуть как было/, overlay: true },
    // the recorder (0.29.0): "Стереть всё" asks first
    { name: 'confirm_wipe', parent: 'p11', by: /Стереть всё/, overlay: true },
    // B3 (0.36): «Сервер» (page_server.js), opened by «Самописец»'s row (B1's tile in More opens the same view);
    // «Отключить» asks first
    { name: 'server', parent: 'more', by: /^Сервер/ },   // More's tile (0.36); «Самописец»'s row opens it too
    { name: 'confirm_disconnect', parent: 'server', by: /^Отключить$/, overlay: true },
]);
const VIEW = {};
VIEWS.forEach((v) => { VIEW[v.name] = v; });
const NAVKEY = {};          // view name -> the key pressed to open it from its parent (the Russian run's)

/** The main screen's targets by role (spec 3.1): task, the two cards' switch, ‹, picture, ›, «Карта», «Камеры» (0.33.0), «Ещё», and 0.38 the hint's «Вижу карту». */
function classifyMain(s, w) {
    const both = w.engines.filter((e) => e.hud).length === 2, only = w.engines.filter((e) => e.hud).map((e) => e.id)[0];
    const out = { task: -1, c: { arrows: [] }, h: { arrows: [] }, map: -1, cams: -1, more: -1, hint: -1, other: [], order: [] };
    s.targets.forEach((g, i) => {
        const cx = g.x + g.w / 2, cy = g.y + g.h / 2;
        let role;
        // 0.38: «Вижу карту» of the hint under the cards (BMW's own cluster chosen, the phone's map on)
        if (g.key === 'bmwMapSeen') { out.hint = i; role = 'hint'; } else if (cy < 100) { out.task = i; role = 'task'; } else if (cy > 424) {
            // the bottom row: «Карта» 16/852, «Камеры» 884/492, «Ещё» 1392/192 (without page_cams.js: «Ещё» 884/700)
            const camsRow = !!(w.page && w.page.camsPage);
            if (cx < 876) { out.map = i; role = 'map'; } else if (camsRow && cx < 1384) { out.cams = i; role = 'cams'; } else { out.more = i; role = 'more'; }
        } else {
            const card = both ? (cx < 876 ? 'c' : 'h') : (only === 'cluster' ? 'c' : 'h');
            if (g.h >= 120 && g.w <= 140) { out[card].arrows.push(i); role = card + '.arrow'; } else if (g.h >= 120) { out[card].pic = i; role = card + '.pic'; } else if (cy < 175) { out[card].toggle = i; role = card + '.toggle'; } else { out.other.push(i); role = 'other'; }
        }
        out.order.push(role);
    });
    ['c', 'h'].forEach((k) => {
        const a = out[k].arrows.slice().sort((p, q) => s.targets[p].x - s.targets[q].x);
        out[k].prev = a.length === 2 ? a[0] : undefined;
        out[k].next = a.length === 2 ? a[1] : undefined;
    });
    out.order = out.order.map((r, i) => (r === 'c.arrow' || r === 'h.arrow' ? r.charAt(0) + (i === out[r.charAt(0)].prev ? '.prev' : '.next') : r));
    return out;
}

/** Back to the main screen: onBack() until it says no layer is left (at most 8), then a frame. */
async function goMain(w) {
    for (let i = 0; i < 8 && w.backFn; i++) { const r = w.backFn(); await flush(); if (r !== true) break; }
    return frame(w);
}

/** Open view name from the main screen (through its parents); the frame of it, or throws. */
async function open(w, name) {
    const v = VIEW[name];
    // 0.36: a view of the developer mode: the mode on first (page_dev.js setDev, as «Включить» at the door does)
    if (v.needDev && w.page && w.page.devPage && !w.page.devPage.devOn(w.page)) w.page.devPage.setDev(w.page, true);
    const s0 = v.parent === 'main' ? await goMain(w) : await open(w, v.parent);
    let i = -1;
    if (w.lang === 'ru' || !NAVKEY[name]) {
        if (typeof v.by === 'string') {
            const m = classifyMain(s0, w), card = v.by.split(':')[1];
            i = m[card] ? m[card].pic : -1;
            if (i === undefined) i = -1;
        } else i = find(s0, v.by);
        if (i >= 0 && w.lang === 'ru') NAVKEY[name] = s0.keys[i];
    } else i = s0.keys.indexOf(NAVKEY[name]);
    if (i < 0) throw new Error('cannot open ' + name + ' from ' + v.parent + (w.lang === 'ru' ? ' (no target for ' + v.by + ')' : ' (no target ' + NAVKEY[name] + ': opened from Russian keys)') +
        '; targets: ' + clip(s0.targets.map((g, j) => g.key + ' "' + s0.label(j) + '"').join(', '), 300));
    const s = await pressAt(w, s0, i);
    s.parentSig = s0.sig;
    return s;
}

/** Check 6 on a view just opened: Back first (not on an overlay), onBack() closes it to its parent. */
async function backCheck(w, s, name) {
    const v = VIEW[name], where = w.lang + ' ' + name + ' [' + w.path + ' ' + w.hudSize + ']';
    if (!v.overlay) {
        const first = s.targets[0];
        if (!first) issue('back', where, 'no targets');
        else if (w.lang === 'ru' && !/Назад/.test(s.label(0))) issue('back', where, 'the first target is ' + first.key + ' "' + clip(s.label(0)) + '", not "‹ Назад"');
        else if (w.lang === 'en' && NAVKEY['back:' + name] && first.key !== NAVKEY['back:' + name]) issue('back', where, 'the first target is ' + first.key + ', not Back (' + NAVKEY['back:' + name] + ')');
        if (w.lang === 'ru' && first) NAVKEY['back:' + name] = first.key;
        if (first && first.h < 52) issue('back', where, 'Back is ' + first.h + ' px high');
    }
    if (!w.backFn) { issue('back', where, 'the page gives the kit no ctx.onBack'); return; }
    const r = await back(w);
    if (r.closed !== true) issue('back', where, 'onBack() returned ' + r.closed + ' (true: a layer closed)');
    else if (r.s.sig !== s.parentSig) issue('back', where, 'onBack() did not go back to ' + v.parent + ' (targets ' + clip(r.s.keys.join(',')) + ' / ' + clip(s.parentSig.replace(/\|/g, ',')) + ')');
    // the "‹ Back" button does the same
    if (!v.overlay && s.targets[0] && (w.lang !== 'ru' || /Назад/.test(s.label(0)))) {
        const s2 = await open(w, name);
        const s3 = await pressAt(w, s2, 0);
        if (s3.sig !== s2.parentSig) issue('back', where, '"‹ Back" did not go back to ' + v.parent);
    }
}

/* ---------------- one language, one HUD size: every view ---------------- */

async function traverse(lang, hud) {
    const w = await makeWorld({ name: lang + ' views ' + hud, lang, hud });
    if (!w.page) { fail('page starts (' + lang + ', ' + hud + ')', 'no page'); return; }
    const before = JSON.stringify(w.store.values);
    const slotsFile = path.join(w.dir, 'panel', 'slots.json'), slots0 = fs.existsSync(slotsFile) ? fs.readFileSync(slotsFile, 'utf8') : null;
    const main = await frame(w);
    checkFrame(main, { view: 'main', fits508: true });
    mainChecks(w, main);
    if (w.backFn) {
        const r = await back(w);
        ok(r.closed !== true && r.s.sig === main.sig, lang + ' ' + hud + ': onBack() on the main screen is false (the kit leaves the app)', 'returned ' + r.closed);
    } else fail(lang + ' ' + hud + ': ctx.onBack', 'the page never calls ctx.onBack (spec 3.0 K4)');
    for (const v of VIEWS) {
        let s;
        try { s = await open(w, v.name); } catch (e) { issue('views', lang + ' ' + hud, e.message.split('\n')[0]); continue; }
        checkFrame(s, { view: v.name, dev: v.dev, fits508: v.name === 'more' });
        viewChecks(w, s, v.name);
        try { await backCheck(w, s, v.name); } catch (e) { issue('back', lang + ' ' + v.name, e.message); }
    }
    // "All settings as a list": the kit's settings (ctx.openSettings, K5); 0.36: a row of «О приложении»
    try {
        const more = await open(w, 'about');
        const i = lang === 'ru' ? find(more, /Все настройки списком/) : more.keys.indexOf(NAVKEY.allSettings);
        if (lang === 'ru' && i >= 0) NAVKEY.allSettings = more.keys[i];
        const n = w.openSettings;
        if (i < 0) issue('views', lang + ' ' + hud, 'no "Все настройки списком" in «О приложении»');
        else { await pressAt(w, more, i); ok(w.openSettings === n + 1, lang + ' ' + hud + ': "Все настройки списком" opens the kit\'s settings (ctx.openSettings)', 'openSettings calls ' + (w.openSettings - n)); }
    } catch (e) { issue('views', lang + ' ' + hud, e.message); }
    // 0.36: «Разработчик»'s other two tabs: «Сигналы» (no probe in this world: it says so) and «Калибровка» (parked)
    try {
        let s = await open(w, 'details');
        s = await pressKey(w, s, 'details:tab:sig');
        checkFrame(s, { view: 'details', state: 'signals', dev: true });
        s = await pressKey(w, s, 'details:tab:cal');
        checkFrame(s, { view: 'details', state: 'calibration' });
        if (lang === 'ru') ['Сетка на приборах', 'Окно карты на приборах', 'Сетка на HUD', 'Окно HUD', 'Убрать калибровку'].forEach((x) => { if (!s.has(x)) issue('words', lang + ' details calibration [' + hud + ']', 'no ' + x); });
    } catch (e) { issue('views', lang + ' ' + hud, e.message); }
    // the tank: the kit's sheet (pick_sheet.js), drawn here as the kit would (0.30.0: no time zone row, the time is the car's)
    try {
        const p8 = await open(w, 'p8');
        const i = p8.keys.indexOf('set:tankLitres');
        const n = w.sheets.length;
        if (i >= 0) {
            await pressAt(w, p8, i);
            if (ok(w.sheets.length === n + 1, lang + ' ' + hud + ': the tank opens a kit sheet (ctx.sheet)', 'sheets opened ' + (w.sheets.length - n))) sheetCheck(w, w.sheets[w.sheets.length - 1], 'sheet_tank');
        } else issue('views', lang + ' ' + hud, 'no tank row on Машина и единицы');
        if (lang === 'ru' && p8.has(/Часовой пояс/)) issue('views', lang + ' ' + hud, 'a time zone row on Машина и единицы (0.30.0: the time is the car\'s)');
    } catch (e) { issue('views', lang + ' ' + hud, e.message); }
    // looking at every view changed no setting (spec 5.4: the saved values stay)
    const after = JSON.stringify(w.store.values);
    const changed = Object.keys(w.store.values).filter((k) => JSON.stringify(w.store.values[k]) !== JSON.stringify(JSON.parse(before)[k]));
    ok(before === after, lang + ' ' + hud + ': opening and closing every view changes no setting', 'changed: ' + changed.map((k) => k + ' ' + JSON.stringify(JSON.parse(before)[k]) + ' -> ' + JSON.stringify(w.store.values[k])).join(', '));
    const slots1 = fs.existsSync(slotsFile) ? fs.readFileSync(slotsFile, 'utf8') : null;
    ok(slots0 === slots1, lang + ' ' + hud + ': the readout cells (slots.json) unchanged by looking', String(slots1).slice(0, 120));
    if (w.missing.size) info(lang + ' ' + hud + ': the page asked the kit\'s ctx for what this stand-in lacks', Array.from(w.missing).join(', '));
}

/** A kit sheet the page opened (pick_sheet.js): drawn on a 1600 x 520 surface as display.js would, then checked. */
function sheetCheck(w, sh, name) {
    if (!sh || typeof sh.draw !== 'function') { issue('views', w.lang + ' ' + name, 'the sheet has no draw()'); return; }
    const r = w.ctx.canvas(1600, 520);
    let tg = [];
    try { tg = sh.draw(r, w.ctx.theme()) || []; } catch (e) { issue('views', w.lang + ' ' + name, 'draw: ' + e.message); return; }
    r.targets = tg.map((t, i) => ({ x: t.x, y: t.y, w: t.w, h: t.h, key: 'sheet:' + i, run: t.act }));
    const s = snapshot(w, r);
    checkFrame(s, { view: name, cutsOk: true, sheet: true });
    if (w.lang === 'ru' && name === 'sheet_tank' && !s.has(/Бак/)) issue('views', 'ru ' + name, 'no "Бак" over the tank list');
}

/** Spec 3.1, checks 5 and 7 (order) on the main screen. */
function mainChecks(w, s, state) {
    const where = w.lang + ' main [' + w.path + ' ' + w.hudSize + (state ? ' ' + state : '') + ']';
    const m = classifyMain(s, w);
    const liveIds = w.engines.filter((e) => e.hud).map((e) => e.id), both = liveIds.length === 2;
    // per card: the switch, ‹ (while on), the picture, › (while on); the map (with the cluster), More
    const want = m.task >= 0 ? ['task'] : [];
    liveIds.forEach((id) => {
        const k = id === 'cluster' ? 'c' : 'h', on = w.store.get(k + '_on') !== false;
        want.push(k + '.toggle'); if (on) want.push(k + '.prev'); want.push(k + '.pic'); if (on) want.push(k + '.next');
    });
    if (liveIds.indexOf('cluster') >= 0) want.push('map');
    // 0.33.0: «Камеры» between «Карта» and «Ещё» (page_cams.js loaded; without it 0.32's row)
    const camsRow = !!(w.page && w.page.camsPage);
    if (camsRow) want.push('cams');
    want.push('more');
    if (m.hint >= 0) want.push('hint');
    const allOn = both && w.store.get('c_on') !== false && w.store.get('h_on') !== false;
    if (w.path === 'gpu') {
        const n = camsRow ? 11 : 10;
        if (allOn && s.targets.length !== n + (m.task >= 0 ? 1 : 0) + (m.hint >= 0 ? 1 : 0)) issue('main', where, s.targets.length + ' targets (' + n + ', ' + (n + 1) + ' with a task): ' + clip(s.targets.map((g, i) => g.key + ' "' + s.label(i) + '"').join(', '), 240));
        if (JSON.stringify(m.order) !== JSON.stringify(want)) issue('main', where, 'the controller\'s order ' + m.order.join(' ') + ' (spec: ' + want.join(' ') + ')');
    }
    if (w.lang === 'ru') {
        [/ПРИБОРЫ/, /^HUD$/, /^Карта$/, /^Ещё$/].concat(camsRow ? [/^Камеры$/] : []).forEach((re) => { if (both && !s.has(re)) issue('main', where, 'no ' + re + ' on the main screen'); });
    }
    const phrase = s.texts.filter((t) => !t.frame && t.y > 50 && t.y <= 100 && t.size >= 28);
    if (!phrase.length) issue('main', where, 'no status phrase (28 bold) at y 50-94');
}

/** What the spec says a view shows (Russian words, checked on the Russian run). */
const EXPECT = {
    // 0.47.0: the newest notes: the new first page, what a pick sets, where the former page and the changed settings are
    news: [/^ЧТО ДЕЛАТЬ$/, /^Один список и одна большая картинка/, /^Пока во всех режимах одна тема, выбор ставит её во все$/, /^Прежняя страница цела/, /^«Как раньше»$/, /^Ваши настройки на месте/, /^«Тонкая настройка»$/, /^Настраивать ничего не нужно$/],
    more: [/^Что нового$/, /Темы по режимам/, /Датчики в темах/, /Вид приборов/, /Вид HUD/, /HUD: положение/, /Предупреждения и лампы/, /G-метр/, /Машина и единицы/, /(^| )Демо( |$)/, /Самописец/, /^Сервер$/, /^О приложении$/],
    p1: [/Менять тему с режимом езды/, /COMFORT/, /SPORT/, /ECO PRO/],
    p3: [/Шильдик/, /Сама карта — в карточке «Карта» на главном экране\./, /Ночью темнее/, /Показывать наддув/, /Предупреждения BMW внутри темы/, /Не закрывать нижнюю полосу BMW/, /Праздничное оформление/],
    // 0.28.0: the directions' note names both sources (BMW's guidance, else Maps on cluster's own turn)
    p4: [/Цвета/, /Часы/, /Температура масла/, /Температура охлаждающей жидкости/, /Наддув/, /Подсказки поворотов/, /Сначала от навигации BMW, иначе от движка карты/],
    p5: [/Размер/, /По центру/],
    p6: [/МИГАТЬ КРАСНЫМ, ЕСЛИ ВЫШЕ/i, /ЛАМПЫ ПЕРЕКЛЮЧЕНИЯ/i, /Отсечка/, /Беречь холодный мотор/, /Проверить лампы/],
    p7: [/Шкала/, /След/, /Поменять лево и право/, /Торможение сверху/, /Сбросить/],
    p8: [/МАШИНА/i, /Бак/, /Запускать вместе с машиной/, /Язык страницы/, /^Единицы$/, /Часы/],
    p9: [/ПОЕЗДКА/, /Показать демо/, /УВЕДОМЛЕНИЯ BMW/, /Показать уведомления BMW/, /^КАМЕРЫ$/, /^Показать на приборке$/, /^Пять шагов, около 30 секунд\. Только на приборах, стоя\.$/],
    // 0.36: «О приложении» (page_about.js) with the mode off: no «Разработчик ›»
    // (0.38: the map engine, a row of its own, and the last warning of BMW's)
    about: [/^Cat Clusters \d+\.\d+\.\d+$/, /^ЧТО РАБОТАЕТ$/, /^Приборы: /, /^HUD: /, /^Cluster renderer: /, /^Движок карты: /, /^Предупреждени[ея] BMW/, /^Все настройки списком$/, /^ЖУРНАЛ$/, /^ДАННЫЕ$/,
        /^Камеры: участники OpenStreetMap, лицензия ODbL\./],
    p11: [/ЗАПИСЬ/, /ОТПРАВКА/, /Записывать поездки/, /^Сервер$/, /^привязан$/, /Отправить сейчас/, /Стереть всё/, /На флеше: 4,2 МБ · 3 поездки/,
        /Пишет датчики и GPS каждой поездки/],
    confirm_wipe: [/^Стереть все поездки на флеше\?$/, /4,2 МБ, 3 поездки\. Что уже на сервере, там и останется\./, /^Стереть$/, /^Отмена$/],
    // B3 (0.36): «Сервер»
    server: [/^АДРЕС$/, /^Сервер$/, /^rec\.example\.ru$/, /Наберите один раз латиницей — только имя сайта, без паролей\./, /^Привязан$/, /^ЧТО ДАЁТ$/,
        /База камер \(только привязанной машине\), журналы приложения и карты после поездки/, /^Подключить заново$/, /^Отключить$/, /Ваш сервер: база камер/],
    confirm_disconnect: [/^Отключить от сервера rec\.example\.ru\?$/, /Поездки останутся на флеше\. Камеры и отправка вернутся/, /^Отключить$/, /^Отмена$/],
    badge: [/СЕРИЯ/i, /МОДЕЛЬ/i, /Буквы BMW перед моделью/, /Без шильдика/],
    gallery_cluster: [/ТЕМА ПРИБОРОВ/, /Штатные BMW/],
    gallery_hud: [/РАСКЛАДКА HUD/],
    gallery_mode: [/Штатные BMW/],
    // 0.38: two rows for where the map is («Показывать на» and «Карта в теме» are gone)
    map: [/^Показывать на приборах$/, /^Показывать на HUD$/, /^Ещё$/],
    // 0.36 (B4): the logs, «Подробнее ›»; «Обновить состояние» in the developer mode only (mapB4)
    // (the logs' button and «Android Auto…» only with Maps on cluster there: mapB4's «logs: parked»; this world has none)
    mapMore: [/^CarPlay: /, /Перезапуск CarPlay/, /^Подробнее$/],
    mapRaw: [/^КАРТА И CARPLAY$/, /^STORE$/],
    // 0.33.0: «Камеры» (the stand-in's view: the server's base, the position from navigation) and «Камеры: страны» (defaults)
    cams: [/^Предупреждаю$/, /^на приборке и на HUD$/, /Предупреждать о камерах/, /Показывать на/, /Предупреждать за/, /Красный при превышении на/, /^КАКИЕ$/,
        /^Обычные и зоны$/, /^Светофоры$/, /^Участки$/, /^Мобильные$/, /^Позиция от машины: есть$/,
        /^База: с вашего сервера от \d\d\.\d\d/, /^43 159 камер в 38 странах · проверена (сегодня|вчера)/, /^Страны/, /вкл\. 42 \(с камерами 38\) · выкл\. 14/, /^Обновить базу сейчас$/,
        /^На HUD: /, /^Данные: участники OpenStreetMap, лицензия ODbL; открытые данные стран$/],
    camsCountries: [/^ПРЕДУПРЕЖДАЮ \(37\)$/, /^ВЫКЛЮЧЕНО \(14\)$/, /^ТОЛЬКО ЗОНЫ$/, /^БЕЗ МОБИЛЬНЫХ$/, /^НЕТ ДАННЫХ$/, /^ИСТОЧНИКИ$/, /Германия: водителю нельзя — 75 евро и балл/,
        /Лихтенштейн — считаем так же/, /^КАК ВКЛЮЧИТЬ$/, /\(c\) OpenStreetMap contributors, ODbL; Ministere de l'Interieur/, /смотрите на знаки/],
    details: [/UI language/, /px on the 480 x 240 HUD|px on the 800 x 480 HUD/, /Cat Clusters \d+\.\d+\.\d+ · developer mode/, /^Recorder: car-3f9a2c · off · rec off · up sending · q 2 sent - bad 7 lost 0 · 4\.2 of 32\.0 MiB · HTTP 201 · GPS ok$/],
};
function viewChecks(w, s, name) {
    const where = w.lang + ' ' + name + ' [' + w.path + ' ' + w.hudSize + ']';
    if (w.lang === 'ru') (EXPECT[name] || []).forEach((re) => { if (!s.has(re)) issue('words', where, 'no ' + re); });
    const moreN = 13 + (newsMod() ? 1 : 0);
    if (name === 'more' && s.targets.length !== moreN) issue('main', where, s.targets.length + ' targets (12 tiles, Back' + (moreN > 13 ? ' and «Что нового»' : '') + ': ' + moreN + ')');
    if (name === 'more' && newsMod() && (s.keys[0] !== 'back' || s.keys[s.keys.length - 1] !== 'news' || s.keys.slice(1, 13).some((k) => !/^tile:/.test(k))))
        issue('main', where, 'the controller\'s order in More: Back, the 12 tiles, «Что нового» last (' + s.keys.join(' ') + ')');
    // the recorder: Back and four places (design 8.3: the switch, the server, "Отправить сейчас", "Стереть всё")
    if (name === 'p11' && s.targets.length !== 5) issue('main', where, s.targets.length + ' targets (Back and 4): ' + s.keys.join(' '));
    // 0.36: «О приложении» with the mode off: Back, the version row (the door), «Все настройки списком»; nothing of the mode
    if (name === 'about' && s.sig !== 'back|about:version|about:all') issue('main', where, 'targets ' + s.keys.join(' ') + ' (Back, about:version, about:all)');
    // B3 (0.36): «Сервер»: Back, the address row, «Найти сеть сейчас» (0.37), «Подключить заново», «Отключить» (parked, a server set)
    if (name === 'server' && s.keys.join(' ') !== 'back srv:host srv:wifi srv:reconnect srv:forget') issue('main', where, 'targets ' + s.keys.join(' ') + ' (back srv:host srv:wifi srv:reconnect srv:forget)');
    // B3: the cameras' show is «Демо»'s (moved from «Камеры»): its button there, none in «Камеры»
    if (name === 'p9' && s.keys.indexOf('camsDemo') < 0) issue('views', where, 'no target camsDemo (the cameras\' show)');
    if (name === 'cams' && s.keys.indexOf('camsDemo') >= 0) issue('views', where, 'the cameras\' show still in «Камеры»');
    // (0.38: the first card is BMW's own cluster)
    if (name === 'gallery_cluster' && s.targets.length !== 16) issue('main', where, s.targets.length + ' targets (BMW\'s own, 14 themes and Back: 16)');
    if (name === 'gallery_hud' && s.targets.length !== 14) issue('main', where, s.targets.length + ' targets (13 layouts and Back: 14)');
    if (name === 'p3' && w.lang === 'ru') {
        const notch = s.has(/Место для камеры водителя/);
        if (w.hudSize === '480x240' && notch) issue('words', where, '"Место для камеры водителя" shows with a 480x240 HUD (spec 3.5 П3: hidden)');
        if (w.hudSize === '800x480' && !notch) issue('words', where, 'no "Место для камеры водителя" with an 800x480 HUD');
        const mm = /Окно для карты есть в темах: ([^.]*)\./.exec(s.joined);
        const list = mm ? mm[1].split(',').map((x) => x.trim()).sort().join(',') : '';
        if (list !== ['Карта', 'Cruise', 'GT3', 'M', 'M view', 'Sport', 'Track', 'Vector'].sort().join(',')) issue('words', where, 'no "Окно для карты есть в темах: Карта, Cruise, GT3, M, M view, Sport, Track, Vector." (the themes with mapUp): ' + (mm ? mm[0] : 'none'));
    }
    if (name === 'p6' && w.lang === 'ru') {
        const note = s.has(/Отсечку сверьте со штатным тахометром/);
        if (w.hudSize === '480x240' && !note) issue('words', where, 'no "Отсечку сверьте со штатным тахометром." with a 480x240 HUD');
        if (w.hudSize === '800x480' && note) issue('words', where, '"Отсечку сверьте..." with an 800x480 HUD');
    }
    if (name === 'p5' && w.lang === 'ru' && s.has(/px on the 480|px of the/)) issue('words', where, 'the pixel line shows (spec: only in the developer details)');
    if (name === 'gallery_hud' && w.lang === 'ru') {
        const fitted = s.all.filter((x) => /подогнано/.test(x)).length;
        if (w.hudSize === '800x480' && fitted) issue('words', where, '"подогнано" at 800x480');
    }
    if (name.indexOf('gallery') === 0 && s.images.length < s.targets.length - 2) issue('words', where, 'only ' + s.images.length + ' pictures for ' + (s.targets.length - 1) + ' cards');
    if (name === 'gallery_cluster' || name === 'gallery_hud') {
        const key = name === 'gallery_cluster' ? 'c_hudLayout' : 'h_hudLayout';
        // 0.34.0: the HUD's Auto layout by its word, literally «Авто» on the Russian page and «Auto» on the English one;
        // 0.39.0: the cluster's Map the same way («Карта»)
        const names = APP_JSON.settings.find((x) => x.key === key).options.filter((o) => o[0] !== 'off' && o[0] !== 'stockmap')      // (stockmap: stockLook)
            .map((o) => cardName(key, o, w.lang));
        const gone = names.filter((n) => !s.texts.some((t) => t.s === n));
        if (gone.length) issue('words', where, 'no card named ' + gone.join(', ') + ' (theme names stay Latin)');
    }
}

/** A look's name on its card: app.json's, but for the two that are words (the HUD's Auto, 0.39.0 the cluster's Map). */
function cardName(key, o, lang) {
    if (lang === 'ru' && key === 'h_hudLayout' && o[0] === 'auto') return 'Авто';
    if (lang === 'ru' && key === 'c_hudLayout' && o[0] === 'bigmap') return 'Карта';
    if (lang === 'ru' && key === 'c_hudLayout' && o[0] === 'stockmap') return 'BMW + карта';
    return o[1];
}

/* ---------------- the views in their other states (the generic checks on each) ---------------- */

async function viewStates(lang) {
    const L = lang === 'ru';
    const S = [
        { view: 'p1', state: 'HUD', press: [/^HUD$/], keys: ['eng:hud'] },
        { view: 'p1', state: 'one theme for all', o: { values: { c_byMode: false } }, expect: L && [/Всегда/] },
        { view: 'p1', state: 'plug-in hybrid', set: (w) => { eng(w, 'cluster').phevSeen = true; }, expect: L && [/HYBRID/, /ELECTRIC/] },
        // 0.36.0: SPORT INDIVIDUAL's cell (sportIndViews checks its rules): said by the car, «Как в SPORT»; its own theme, «сейчас» on
        // it; with the plug-in hybrid's two (six cells, the narrowest)
        { view: 'p1', state: 'SPORT INDIVIDUAL said', set: (w) => { eng(w, 'cluster')._driveMode('sport', 'individual', 3); }, expect: L && [/SPORT INDIVIDUAL/, /Как в SPORT/] },
        { view: 'p1', state: 'SPORT INDIVIDUAL, its own theme', o: { values: { c_inSportInd: 'cruise' } }, set: (w) => { eng(w, 'cluster')._driveMode('sport', 'individual', 3); },
            expect: L && [/SPORT INDIVIDUAL/, /Cruise/, /сейчас/] },
        { view: 'p1', state: 'SPORT INDIVIDUAL and a plug-in hybrid', o: { values: { c_inSportInd: 'cruise' } },
            set: (w) => { const c = eng(w, 'cluster'); c.phevSeen = true; c._driveMode('sport', 'individual', 3); }, expect: L && [/SPORT INDIVIDUAL/, /HYBRID/, /ELECTRIC/] },
        { view: 'p2', state: 'Dyno (13 cells)', press: [/^Dyno$/], keys: ['slots:dyno'] },
        { view: 'p2', state: 'a theme without cells', o: { values: { c_hudLayout: 'minimal', c_byMode: false } }, expect: L && [/В этой теме нет ячеек для датчиков/] },
    ].concat(['Engine', 'Temps', 'Chassis', 'Fuel', 'Tyres', 'Drive'].map((c) => ({ view: 'p2', state: 'sensor group ' + c, keys: ['cat:' + c] })),
        // the theme with the most cells and the longest group (GT3, Tyres: 8 sensors)
        ['gt3', 'm'].map((t) => ({ view: 'p2', state: t + ', Tyres', keys: ['slots:' + t, 'cat:Tyres'] })), [
        // a group longer than the rows (Engine 13, Temps 9 since 0.27.0): pages, the last row turns them
        { view: 'p2', state: 'Engine, page 2', keys: ['cat:Engine', 'sensors:more'] },
        { view: 'p2', state: 'Engine, page 3', keys: ['cat:Engine', 'sensors:more', 'sensors:more'] },
        { view: 'p2', state: 'Temps, page 2', keys: ['cat:Temps', 'sensors:more'] },
        { view: 'p2', state: 'gt3, Engine', keys: ['slots:gt3', 'cat:Engine'] },
        { view: 'p2', state: 'Track, cell 5', keys: ['slots:track', 'slot:5'] },
        { view: 'p8', state: 'engine pick', keys: ['set:engine'], expect: L && [/M135i, M235i \(B48\) · 450 Н·м · 225 кВт/, /X3 M40i \(B58\) · 500 Н·м · 285 кВт/] },
        { view: 'p5', state: 'moved', o: { hud: '480x240', values: { h_hudX: 30, h_hudY: -20, h_hudScale: 90 }, files: { 'hud/hud_size.json': { seen: ['800x480', '480x240'], last: '480x240', reset: null } } }, expect: L && [/Сдвиг: 3 вправо, 2 вверх|Сдвиг: 3 вправо, 2 вниз/, /90 %/] },
        { view: 'p5', state: 'G-series', o: { hud: '800x480' } },
        { view: 'p8', state: 'F40 not answered', o: { hud: '480x240' }, expect: L && [/BMW M135i \(F40\)/] },
        { view: 'p8', state: 'US units', o: { values: { units: 'us', clock: '12h' } } },
        // the clock's one line (0.30.0): the car has not said its time; the zone set by hand before differs from the car's
        { view: 'p8', state: 'clock not known', o: { clock: { car: null } }, expect: L && [/^Часы: ждём машину$/] },
        { view: 'p8', state: 'clock: the hand-set zone differs', o: { values: { timeZone: 180 }, clock: { car: 60 } }, expect: L && [/^Часы машины \d\d:\d\d · взять их$/], keysHave: ['clock:adopt'] },
        { view: 'p8', state: 'clock: no clock at all', o: { clock: null }, expect: L && [/^Часы: ждём машину$/] },
        { view: 'p9', state: 'moving', set: (w) => w.engines.forEach((e) => { if (e.hud) e.hud.demoBlocked = () => 'moving'; }), expect: L && [/Остановитесь, чтобы показать демо/] },
        { view: 'p9', state: 'a real BMW warning up (the drive demo)', set: (w) => w.engines.forEach((e) => { if (e.hud) e.hud.demoBlocked = () => (e.id === 'cluster' ? 'real' : null); }), expect: L && [/Сейчас на приборах настоящее сообщение BMW/] },
        { view: 'p9', state: 'playing', set: (w) => w.engines.forEach((e) => { if (e.hud) { e.hud.demoPlaying = () => true; e.hud.demoLeft = () => 42000; } }), expect: L && [/Остановить демо/, /осталось 42 с/] },
        { view: 'p9', state: 'both off', o: { values: { c_on: false, h_on: false } }, expect: L && [/Сначала включите тему на приборах или HUD/, /^Сначала включите тему на приборах$/], noPlay: true, noAlerts: true },
    ], ['800x480', '480x240'].reduce((out, hud) => out.concat([
        // the BMW warnings demo (alerts_demo.js) on the cluster: its states, in both HUD sizes (stand-ins on the engine)
        { view: 'p9', state: 'warnings playing ' + hud, o: { hud }, set: (w) => { const c = eng(w, 'cluster'); c.alertsDemoPlaying = () => true; c.alertsDemoLeft = () => 42000; c.alertsDemoStep = () => ({ i: 2, n: 10, id: 'person' }); },
            expect: L && [/Остановить показ/, /^Идёт на приборах · осталось 42 с$/, /^3 из 10: Пешеход впереди$/] },
        { view: 'p9', state: 'warnings, the longest step ' + hud, o: { hud }, set: (w) => { const c = eng(w, 'cluster'); c.alertsDemoPlaying = () => true; c.alertsDemoLeft = () => 9000; c.alertsDemoStep = () => ({ i: 9, n: 10, id: 'car' }); },
            expect: L && [/^10 из 10: Машина впереди: опасность столкновения$/] },
        { view: 'p9', state: 'warnings while moving ' + hud, o: { hud }, set: (w) => { eng(w, 'cluster').alertsDemoBlocked = () => 'moving'; }, expect: L && [/Остановитесь, чтобы показать демо/], noAlerts: true },
        { view: 'p9', state: 'BMW warnings off ' + hud, o: { hud, values: { c_bmwAlerts: false } }, expect: L && [/Включите «Предупреждения BMW внутри темы»/], noAlerts: true },
        { view: 'p9', state: 'a theme without warnings ' + hud, o: { hud }, set: (w) => { eng(w, 'cluster').alertsDemoBlocked = () => 'noWidgets'; }, expect: L && [/Тема Track не рисует уведомления BMW — выберите другую/], noAlerts: true },
        { view: 'p9', state: 'a real BMW message ' + hud, o: { hud }, set: (w) => { eng(w, 'cluster').alertsDemoBlocked = () => 'real'; }, expect: L && [/Сейчас на приборах настоящее сообщение BMW/], noAlerts: true },
        { view: 'p9', state: 'stopped by a real one ' + hud, o: { hud }, set: (w) => { eng(w, 'cluster').alertsDemoEnded = () => ({ why: 'a real BMW warning', at: clock.now() }); }, expect: L && [/Показ остановлен: пришло настоящее сообщение BMW/] },
        { view: 'p9', state: 'stopped as the car moved ' + hud, o: { hud }, set: (w) => { eng(w, 'cluster').alertsDemoEnded = () => ({ why: 'the car moved', at: clock.now() }); }, expect: L && [/Показ остановлен: машина поехала/] },
        { view: 'p9', state: 'cluster theme off ' + hud, o: { hud, values: { c_on: false } }, expect: L && [/^Сначала включите тему на приборах$/], noAlerts: true },
        { view: 'p9', state: 'no cluster engine ' + hud, o: { hud, noCluster: true }, expect: L && [/Приборы не запустились — подробности: «Ещё» › «О приложении»/], noAlerts: true },
        // why it can't start (hud.js alertsDemoBlocked), each in the page's words (2 lines at most, nothing cut)
        { view: 'p9', state: 'warnings, the lever not in P ' + hud, o: { hud, lever: 'D' }, expect: L && [/^Поставьте рычаг в P и остановитесь$/], noAlerts: true },
        { view: 'p9', state: 'warnings, no lever from the car ' + hud, o: { hud, lever: null }, expect: L && [/^Поставьте рычаг в P и остановитесь$/], noAlerts: true },
        { view: 'p9', state: 'warnings, the cluster taken ' + hud, o: { hud }, set: (w) => { toClient(eng(w, 'cluster').client, { ev: 'target', target: 'panel', state: 'parked', holder: 'foreign', reason: 'parked behind foreign' }); },
            expect: L && [/Приборы заняты: движок карты, другое приложение или BMW/], noAlerts: true },
        { view: 'p9', state: 'warnings, not drawing yet ' + hud, o: { hud }, set: (w) => { eng(w, 'cluster').alertsDemoBlocked = () => 'notready'; }, expect: L && [/^Приборы ещё не рисуют$/], noAlerts: true },
        { view: 'p9', state: 'warnings, no DEMO tag ' + hud, o: { hud }, set: (w) => { eng(w, 'cluster').alertsDemoBlocked = () => 'notag'; }, expect: L && [/^Приборы сейчас не могут показать метку DEMO$/], noAlerts: true },
        { view: 'p9', state: 'warnings, no cluster at all ' + hud, o: { hud, pageEngines: ['hud'] }, expect: L && [/^Уведомления BMW показываются только на приборах$/], noAlerts: true },
    ]).concat([
        // why it stopped by itself (alerts_demo.js ended().key), in the page's words
        ['notP', /Показ остановлен: рычаг вышел из P/], ['off', /Показ остановлен: тема на приборах выключилась/],
        ['held', /Показ остановлен: приборы заняло другое приложение или BMW/], ['notready', /Показ остановлен: приборы перестали рисовать/],
        ['noWidgets', /Показ остановлен: эта тема не рисует уведомления BMW/], ['notag', /Показ остановлен: метка DEMO пропала с приборов/],
        ['alertsOff', /Показ остановлен: «Предупреждения BMW внутри темы» выключены/], ['rebuild', /Показ остановлен: тема сменилась — запустите снова/],
    ].map((k) => ({ view: 'p9', state: 'stopped: ' + k[0] + ' ' + hud, o: { hud }, set: (w) => { eng(w, 'cluster').alertsDemoEnded = () => ({ why: k[0], key: k[0], at: Date.now(), ago: 1000 }); }, expect: L && [k[1]] }))), []), [
        { view: 'badge', state: 'series X', press: [/^X$/], keys: ['series:X'] },
        { view: 'badge', state: 'M135i set', o: { values: { c_badge: 'M135i' } } },
        { view: 'details', state: 'byMode, F-series', o: { hud: '480x240' }, dev: true },
    ], recStates(L), serverStates(L));
    for (const st of S) {
        let w;
        try {
            if (st.pre) st.pre();
            w = await makeWorld(Object.assign({ name: lang + ' ' + st.view + ' ' + st.state, lang }, st.o));
            if (!w.page) continue;
            if (st.set) st.set(w);
            await clock.tick(1100);
            let s = await open(w, st.view);
            const where = lang + ' ' + st.view + ' [' + st.state + ']';
            for (let k = 0; k < (st.keys || []).length; k++) {
                let i = s.keys.indexOf(st.keys[k]);
                if (i < 0 && st.press && L) i = find(s, st.press[k]);
                if (i < 0) { issue('views', where, 'no target ' + st.keys[k]); break; }
                s = await pressAt(w, s, i);
            }
            checkFrame(s, { view: st.view, state: st.state, dev: st.dev });
            (st.expect || []).forEach((re) => { if (!s.has(re)) issue('words', where, 'no ' + re); });
            if (st.never && s.has(st.never)) issue('words', where, 'there is ' + st.never);
            (st.keysHave || []).forEach((k) => { if (s.keys.indexOf(k) < 0) issue('views', where, 'no target ' + k); });
            if (st.noPlay && s.keys.indexOf('demo:play') >= 0) issue('words', where, '"Показать демо" can be pressed with both displays off (hud.js demoBlocked / _demoModes ignore on = false)');
            if (st.noAlerts && s.keys.indexOf('demo:alerts') >= 0) issue('words', where, '"Показать уведомления BMW" can be pressed though it can\'t start (hud.js alertsDemoBlocked)');
            if (st.view === 'p9' && !st.noAlerts && !/no cluster/.test(st.state) && s.keys.indexOf('demo:alerts') < 0) issue('views', where, 'no target demo:alerts');
            if (st.view === 'p2' && /Dyno/.test(st.state) && w.lang === 'ru') {
                const cells = s.keys.filter((k) => /^slot:/.test(k)).length;
                if (cells !== 13) issue('words', where, cells + ' cells (Dyno has 13)');
            }
            if (st.view === 'p2' && /^Track/.test(st.state) && w.lang === 'ru') {
                const cells = s.keys.filter((k) => /^slot:/.test(k)).length;
                if (cells !== 6) issue('words', where, cells + ' cells (Track has 6 since 0.27.0)');
                if (!s.has(/правый блок, в середине справа/)) issue('words', where, 'no "правый блок, в середине справа" (cell 5)');
            }
            if (st.view === 'p2' && /, page \d/.test(st.state)) {
                // every sensor of the group on some page, none twice: the page shows its share and the turn row
                const n = +/page (\d)/.exec(st.state)[1], sens = s.keys.filter((k) => /^sensor:/.test(k));
                if (!sens.length || s.keys.indexOf('sensors:more') < 0) issue('views', where, 'page ' + n + ': ' + sens.length + ' sensors, turn row ' + (s.keys.indexOf('sensors:more') >= 0));
                if (L && /Engine, page 3/.test(st.state) && !s.has(/В начало списка/)) issue('words', where, 'the last page has no "В начало списка"');
                if (L && /page 2/.test(st.state) && /Engine/.test(st.state) && !s.has(/Ещё датчики/)) issue('words', where, 'page 2 of 3 has no "Ещё датчики"');
            }
        } catch (e) { issue('views', lang + ' ' + st.view + ' [' + st.state + ']', e.message.split('\n')[0]); }
        if (st.after) st.after(w);
    }
}

/**
 * More > Recorder in each state (design 8.3, R6), for viewStates: the generic checks on each, and its Russian words.
 * up: the upload's states, each with its line; amber where the design says so (checked in recorderPage).
 */
const REC_UP = [
    ['none', /^Отправка недоступна$/], ['noserver', /^Сервер не задан — поездки ждут на флеше$/], ['offline', /^Нет интернета — отправлю, когда появится$/],
    ['hotspot', /^Хотспот не найден: Store › Wi-Fi › Поиск$/], ['notrouted', /^Интернет есть, но не для Cat Clusters — обновите его в Store$/],
    ['clock', /^Жду точное время$/], ['dns', /^Не нахожу rec\.example\.ru$/], ['tls', /^Сертификат сервера не подошёл$/],
    ['refused', /^Сервер не принял машину$/], ['full', /^На сервере нет места$/], ['pairing', /^Ждёт подтверждения на сервере$/],
    ['sending', /^Отправляю… 1 из 3$/], ['retry', /^Ошибка сервера 502 — повторю позже$/], ['idle', /^Всё отправлено · (сегодня|вчера) в \d\d:\d\d$|^Всё отправлено · \d\d\.\d\d в \d\d:\d\d$/],
];
function recStates(L) {
    const on = { recOn: true };
    const st = (state, rec, values, expect, extra) => Object.assign({ view: 'p11', state: 'recorder ' + state, o: { values: values || on, rec }, expect: L && expect }, extra);
    return [
        st('off', null, {}, [/^Не пишет$/]),
        st('waiting for the car', (v) => { v.rec = 'wait'; }, on, [/^Ждёт машину$/]),
        st('recording', (v) => { v.rec = 'rec'; v.trip = { id: '20261215-083012-3f9a', startUtc: Date.now() - 754000, secs: 754 }; }, on, [/^Пишет · 12:34$/]),
        st('recording an hour', (v) => { v.rec = 'rec'; v.trip = { id: 't0123456789ab', startUtc: null, secs: 3729 }; }, on, [/^Пишет · 1:02:09$/]),
        st('no space', (v) => { v.rec = 'error'; v.why = 'no_space'; }, on, [/^Не могу записать: нет места$/]),
        st('flash error', (v) => { v.rec = 'error'; v.why = 'write'; }, on, [/^Не могу записать: ошибка флеша$/]),
        st('the ring full', (v) => { v.rec = 'rec'; v.full = true; v.trip = { id: 't0123456789ab', secs: 5 }; }, on, [/^Флеш заполнен — стираю старые неотправленные поездки$/]),
        // round 6.1: this app's own room (finding 10), and what waits in memory for the flash (finding 11)
        st('the room for trips used up', (v) => { v.rec = 'rec'; v.full = true; v.tight = 'cap'; v.trip = { id: 't0123456789ab', secs: 5 }; Object.assign(v.store, { cap: 38 * 1048576, used: 38 * 1048576 }); Object.assign(v.up, { state: 'noserver', host: null, paired: false }); }, on, [/^Место для поездок кончилось: стираю старые/, /сотрутся старые\.$/]),
        st('little room for trips', (v) => { v.rec = 'wait'; Object.assign(v.store, { cap: 38 * 1048576, used: 31 * 1048576 }); Object.assign(v.up, { state: 'offline', paired: true }); }, on, [/^Для поездок осталось 7,0 МБ\. Отправьте их, иначе сотрутся старые\.$/]),
        st('little room, all of it refused', (v) => { v.rec = 'wait'; Object.assign(v.store, { cap: 38 * 1048576, used: 31 * 1048576, unsentSegs: 0, badSegs: 600 }); v.up.state = 'idle'; }, on, [/^Для поездок осталось 7,0 МБ\. Место освободит «Стереть всё»\.$/, /^Сервер не принял 600 частей/]),
        st('ten pieces wait for room', (v) => { v.rec = 'error'; v.why = 'no_space'; Object.assign(v.store, { bytes: 0, trips: 0, segs: 0, unsentSegs: 0, pending: 10 }); v.up.state = 'idle'; }, on, [/^Не могу записать: нет места$/, /^10 частей ещё не на флеше$/, /^10 частей ждут места\. Удалите в Store ненужное приложение\.$/]),
        st('one piece not written', (v) => { v.rec = 'error'; v.why = 'write'; Object.assign(v.store, { pending: 1 }); v.up.state = 'idle'; }, on, [/^Не могу записать: ошибка флеша$/, /^1 часть ещё не на флеше$/, /^1 часть ещё не записана: пробую снова\.$/]),
        // round 6.2: the same with the recording switched off: nothing of it is sent, and none of it lies on the flash
        st('off, four pieces wait for room', (v) => { v.rec = 'off'; Object.assign(v.store, { bytes: 0, trips: 0, segs: 0, unsentSegs: 0, pending: 4, err: 'no_space' }); v.up.state = 'idle'; }, {}, [/^Не пишет$/, /^4 части ещё не на флеше$/, /^4 части ждут места\. Удалите в Store ненужное приложение\.$/]),
        st('off, one piece not written', (v) => { v.rec = 'off'; Object.assign(v.store, { pending: 1, err: 'write' }); v.up.state = 'idle'; }, {}, [/^Не пишет$/, /^1 часть ещё не на флеше$/, /^1 часть ещё не записана: пробую снова\.$/]),
        st('off, no server, four pieces wait for room', (v) => { v.rec = 'off'; Object.assign(v.store, { bytes: 0, trips: 0, segs: 0, unsentSegs: 0, pending: 4, err: 'no_space' }); Object.assign(v.up, { state: 'noserver', host: null, paired: false }); }, {}, [/^Не пишет$/, /^4 части ещё не на флеше$/, /^4 части ждут места\./]),
        st('erased unsent', (v) => { v.rec = 'wait'; lose(v, { room: { p: 7, t: 2 } }); }, on, [/^Стёрто без отправки, не было места: 7 частей, поездок: 2$/]),
        st('lost for the other reasons', (v) => { v.rec = 'wait'; v.store.badSegs = 2; lose(v, { full: { p: 1, t: 1 }, write: { p: 2, t: 1 } }); }, on, [/^Не записано, не было места: 1 часть, поездок: 1\. /, /ошибка флешки: 2( |$)/, /^Сервер не принял 2 части: они остаются здесь$/]),
        st('cut off', (v) => { v.rec = 'wait'; lose(v, { end: { p: 0, t: 1 }, gap: { p: 0, t: 2 } }); v.store.lost.ends = [Date.now() - 3600000]; }, on, [/^Запись оборвалась: нет конца поездки, начало/, /нескольких секунд,( поездок: 2)?$/, /поездок: 2$/]),
        st('lost before this was counted', (v) => { v.rec = 'wait'; Object.assign(v.store, { bytes: 0, trips: 0, segs: 0 }); lose(v, { old: { p: 1, t: 0 } }); }, on, [/^Потеряно раньше: 1 часть$/]),
        st('lost in every way', (v) => { v.rec = 'rec'; v.full = true; v.gps = 'none'; v.autoStart = false; v.store.badSegs = 21; v.trip = { id: 't0123456789ab', secs: 61 }; lose(v, { room: { p: 1234, t: 567 }, full: { p: 89, t: 12 }, write: { p: 21, t: 11 }, end: { p: 0, t: 13 }, gap: { p: 0, t: 14 }, old: { p: 321, t: 0 } }); v.store.lost.ends = [Date.now() - 30 * 86400000]; }, on, [/^Стёрто без отправки/, /321 часть$/]),
        st('autoStart off', (v) => { v.rec = 'wait'; v.autoStart = false; }, { recOn: true, autoStart: false }, [/Пишет, только пока Cat Clusters открыт: включите «Запускать вместе с машиной»/]),
        st('no GPS', (v) => { v.rec = 'wait'; v.gps = 'none'; }, on, [/^GPS от машины не приходит — пишу без него$/]),
        st('everything at once', (v) => { v.rec = 'rec'; v.full = true; v.gps = 'none'; v.autoStart = false; v.trip = { id: 't0123456789ab', secs: 61 }; Object.assign(v.store, { trips: 1, segs: 1, erasedTrips: 21, erasedSegs: 345 }); Object.assign(v.up, { state: 'pairing', code: '482193', paired: false }); },
            { recOn: true, autoStart: false }, [/^Пишет · 1:01$/, /Флеш заполнен/, /Пишет, только пока Cat Clusters открыт/, /GPS от машины не приходит/, /^ждёт подтверждения · код 482 193$/, /· 1 поездка$/]),
        st('the flash empty', (v) => { Object.assign(v.store, { bytes: 0, trips: 0, segs: 0, unsentSegs: 0, lastSentAt: null }); v.up.state = 'idle'; v.up.lastAt = null; }, on, [/На флеше: 0,0 МБ · 0 поездок/, /^Нечего отправлять$/]),
        st('retry, no answer', (v) => { Object.assign(v.up, { state: 'retry', http: null }); }, on, [/^Сервер не отвечает — повторю позже$/]),
        st('refused', (v) => { v.up.state = 'refused'; v.up.http = 401; }, on, [/^Сервер не принял машину$/, /^не принял машину$/]),
        st('no recorder', null, on, [/^Самописец не запустился$/, /^Отправка недоступна$/, /^недоступен$/], { o: { values: on, recorder: null } }),
    ].concat(REC_UP.map((u) => st('up ' + u[0], (v) => {
        v.up.state = u[0];
        if (u[0] === 'noserver') { v.up.host = null; v.up.paired = false; }
        if (u[0] === 'retry') v.up.http = 502;
        if (u[0] === 'idle') v.store.unsentSegs = 0;
    }, on, [u[1]])));
}

/** B3 (0.36): «Сервер» (page_server.js) in each state, for viewStates: the generic checks on each, and its Russian words. */
function serverStates(L) {
    const on = { recOn: true };
    const st = (state, rec, values, expect, extra) => Object.assign({ view: 'server', state: 'server ' + state, o: { values: values || on, rec }, expect: L && expect }, extra);
    return [
        st('paired', null, on, [/^rec\.example\.ru$/, /^Привязан$/]),
        st('no server', (v) => { Object.assign(v.up, { state: 'noserver', host: null, paired: false }); }, on, [/^не задан$/, /^Сервер не задан$/]),
        st('pairing, the code', (v) => { Object.assign(v.up, { state: 'pairing', code: '482193', paired: false }); }, on,
            [/^КОД ДЛЯ СЕРВЕРА$/, /^482 193$/, /Откройте rec\.example\.ru на телефоне и нажмите «Принять» рядом с этим кодом/]),
        st('pairing, the code, moving', (v) => { Object.assign(v.up, { state: 'pairing', code: '482193', paired: false }); }, on,
            [/^482 193$/, /Откройте страницу вашего сервера на телефоне и нажмите «Принять» рядом с этим кодом/, /^видно на стоянке$/, /^Только на стоянке$/],
            { set: (w) => { eng(w, 'cluster')._moving = () => true; } }),
        st('pairing, no code yet', (v) => { Object.assign(v.up, { state: 'pairing', code: null, paired: false }); }, on, [/Откройте rec\.example\.ru на телефоне и нажмите «Открыть сопряжение» — код появится здесь/]),
        st('pairing, the window closed, a path', (v) => { Object.assign(v.up, { state: 'pairing', code: null, paired: false, why: 'closed', url: 'rec.example.ru:8443/cc' }); }, on,
            [/Откройте rec\.example\.ru:8443\/cc на телефоне и нажмите «Открыть сопряжение» — код появится здесь/]),
        st('pairing off on the server', (v) => { Object.assign(v.up, { state: 'pairing', code: null, paired: false, why: 'off' }); }, on, [/^Сервер не принимает новые машины$/]),
        st('pairing, the server errs', (v) => { Object.assign(v.up, { state: 'pairing', code: null, paired: false, why: 'error', http: 404 }); }, on,
            [/^Ошибка сервера 404 — повторю позже$/, /Проверьте адрес: только имя сайта, например rec\.example\.com/]),
        st('pairing, no answer', (v) => { Object.assign(v.up, { state: 'pairing', code: null, paired: false, why: 'error', http: null }); }, on, [/^Сервер не отвечает — повторю позже$/, /Проверьте адрес/]),
        st('pairing, too many waiting', (v) => { Object.assign(v.up, { state: 'pairing', code: null, paired: false, why: 'busy', http: 429 }); }, on,
            [/^На сервере слишком много запросов$/, /Отклоните лишние на странице «Машины и сопряжение»/]),
        st('offline, not paired', (v) => { Object.assign(v.up, { state: 'offline', paired: false }); }, on, [/Код появится, когда у iDrive будет интернет/]),
        st('dns', (v) => { Object.assign(v.up, { state: 'dns' }); }, on, [/^Не нахожу сервер$/]),
        st('refused: connect again', (v) => { v.up.state = 'refused'; v.up.http = 401; }, on, [/^Сервер не принял машину$/, /^Подключить заново$/]),
        st('refused by the cameras, the uploader paired', (v) => { Object.assign(v.up, { state: 'idle', paired: true }); }, on, [/^Сервер не принял машину$/, /^Подключить заново$/], {
            o: { values: on, rec: (v) => { Object.assign(v.up, { state: 'idle', paired: true }); }, cams: (cv) => { cv.data.src = 'nokey'; Object.assign(cv.dl, { state: 'refused', why: 'refused', canCheck: false }); cv.pos.state = 'off'; } },
        }),
        // 0.37: the search for a known Wi-Fi: each state's line, its note, the button
        ...[['unknown', 0, /^Проверяю…$/], ['nouplink', 0, /^Internet uplink не установлен$/, /Поставьте его в Store/], ['off', 0, /^Wi-Fi выключен$/, /Включите: Store › Wi-Fi/],
            ['nosaved', 0, /^Нет сохранённых сетей$/, /Подключитесь к своей сети один раз: Store › Wi-Fi\. Дальше машина подключится сама\./], ['nohelper', 2, /^Поиск недоступен$/, /Обновите в Store «Помощник Cat Clusters»/],
            ['starting', 2, /^Wi-Fi машины занят или ещё запускается$/, /Попробуйте через пару минут\./], ['seeking', 2, /^Ищу ваши сети…$/, /На iPhone держите открытым экран «Режим модема»\./],
            ['joining', 2, /^Подключаюсь…$/], ['online', 2, /^Сеть есть$/, /После поездки, на стоянке, машина сама ищет ваши сохранённые сети\./],
            ['notfound', 2, /^Знакомых сетей рядом нет$/, /На iPhone откройте «Режим модема» и включите «Максимальная совместимость»\./], ['joinfail', 2, /^Сеть рядом, но не подключилась$/, /Проверьте её пароль: Store › Wi-Fi/], ['noscan', 2, /^Поиск не запустился$/, /Попробуйте ещё раз\./],
            ['idle', 2, /^Сохранено сетей: 2$/, /После поездки, на стоянке/]]
            .map((c) => st('wifi ' + c[0], (v) => { v.on = true; v.wifi = { state: c[0], saved: c[1], can: ['idle', 'notfound', 'joinfail', 'noscan', 'nohelper', 'starting'].indexOf(c[0]) >= 0, enabled: c[0] !== 'off' }; }, on, [/^WI-FI$/, /^Найти сеть сейчас$/].concat(c.slice(2)))),
        st('wifi, the recorder off', (v) => { v.on = false; }, on, [/^Сохранено сетей: 2$/, /С включённым «Самописцем» машина сама ищет ваши сети после поездки\./]),
        st('wifi, not paired yet', (v) => { v.on = true; Object.assign(v.up, { state: 'offline', paired: false }); }, on, [/^Сохранено сетей: 2$/], { never: /машина сама ищет/ }),
        st('wifi off, online over the cable', (v) => { v.on = true; v.wifi = { state: 'online', saved: 0, can: false, enabled: false }; }, on, [/^Сеть есть$/, /Wi-Fi выключен\. Включите: Store › Wi-Fi/]),
        st('no recorder', null, on, [/^Отправка недоступна$/, /^не задан$/], { o: { values: on, recorder: null } }),
    ];
}

/* ---------------- check 7: ‹ ›, the switches, the gallery ---------------- */

async function arrowsAndSwitches(lang) {
    const w = await makeWorld({ name: lang + ' arrows', lang, hud: '480x240' });
    if (!w.page) return;
    const cycleOf = (key, out) => optionLabels(key).length && APP_JSON.settings.find((x) => x.key === key).options.map((o) => o[0]).filter((v) => out.indexOf(v) < 0);
    // 0.38: the cluster's ring has BMW's own cluster ('off') before the themes; the HUD's has not; 0.41.0: "BMW + map" only
    // with a cluster-render that can (stockLook)
    const CYC = { c: cycleOf('c_hudLayout', ['grid', 'mapcal', 'stockmap']), h: cycleOf('h_hudLayout', ['off', 'grid', 'wincal']) };
    for (const card of ['c', 'h']) {
        const key = card + '_hudLayout', list = CYC[card], what = lang + ' ' + (card === 'c' ? 'cluster' : 'HUD') + ' card';
        let s = await goMain(w), m = classifyMain(s, w);
        if (m[card].next === undefined || m[card].prev === undefined) { fail(what + ': ‹ ›', 'no two arrow targets on the card (' + m.order.join(' ') + ')'); continue; }
        const start = w.store.get(key), seen = [];
        for (let i = 0; i < list.length; i++) {
            s = await pressAt(w, s, m[card].next); m = classifyMain(s, w);
            seen.push(w.store.get(key));
            if (m[card].next === undefined) break;
        }
        const exp = list.map((_, i) => list[(list.indexOf(start) + 1 + i) % list.length]);
        ok(JSON.stringify(seen) === JSON.stringify(exp) && list.length === (card === 'c' ? 15 : 13) && (card === 'c' ? list[0] === 'off' && list[1] === 'bigmap' : true) && (card === 'c') === (seen.indexOf('off') >= 0),
            what + ': › goes round the ' + (card === 'c' ? '14 themes and BMW\'s own cluster (before the first, Map)' : list.length + ' layouts, without off') + ' in order, without calibrations', 'got ' + seen.join(' '));
        s = await pressAt(w, s, m[card].prev);
        ok(w.store.get(key) === list[(list.indexOf(start) - 1 + list.length) % list.length], what + ': ‹ goes back one (and round)', w.store.get(key));
        // from a calibration (set elsewhere): › gives a theme, not BMW's own
        w.store.set(key, card === 'c' ? 'grid' : 'wincal');
        s = await frame(w); m = classifyMain(s, w);
        if (m[card].next !== undefined) { s = await pressAt(w, s, m[card].next); ok(list.indexOf(w.store.get(key)) >= 0 && w.store.get(key) !== 'off', what + ': › from a calibration gives a theme', w.store.get(key)); }
        w.store.set(key, start);
        // the drive mode's key while it changes with the drive mode (lookKey)
        const eng = w.engines.find((e) => e.id === (card === 'c' ? 'cluster' : 'hud')).hud;
        w.store.set(card + '_byMode', true);
        eng.driveMode = 'sport';
        s = await frame(w); m = classifyMain(s, w);
        const sport0 = w.store.get(card + '_inSport'), plain0 = w.store.get(key);
        if (m[card].next !== undefined) {
            s = await pressAt(w, s, m[card].next);
            ok(w.store.get(card + '_inSport') !== sport0 && w.store.get(key) === plain0, what + ': with "change with the drive mode" in SPORT, › writes ' + card + '_inSport (lookKey)',
                card + '_inSport ' + sport0 + ' -> ' + w.store.get(card + '_inSport') + ', ' + key + ' ' + plain0 + ' -> ' + w.store.get(key));
        }
        eng.driveMode = null;
        w.store.set(card + '_byMode', card === 'c');
        w.store.set(card + '_inSport', sport0);
        w.store.set(key, start);
        // the switch: c_on / h_on
        const onKey = card + '_on';
        if (!w.store.item(onKey)) { fail(what + ': switch', 'app.json has no ' + onKey); continue; }
        s = await frame(w); m = classifyMain(s, w);
        if (m[card].toggle === undefined) { fail(what + ': switch', 'no switch target on the card'); continue; }
        const on0 = w.store.get(onKey);
        s = await pressAt(w, s, m[card].toggle); m = classifyMain(s, w);
        ok(w.store.get(onKey) === !on0, what + ': the switch writes ' + onKey, on0 + ' -> ' + w.store.get(onKey));
        ok(m[card].prev === undefined && m[card].next === undefined, what + ': off, ‹ › are gone (not in the controller\'s ring)', m.order.join(' '));
        if (lang === 'ru') ok(s.has(card === 'c' ? /Штатные приборы BMW/ : /Штатный HUD BMW/) && s.has(/Включите, чтобы показать (тему|раскладку)/), what + ': off shows BMW\'s own and "Включите, чтобы показать тему"');
        // a pick in the gallery turns it on: the picture opens it (or, when the picture is no target while off, opened while on)
        let g;
        if (m[card].pic !== undefined) g = await pressAt(w, s, m[card].pic);
        else {
            w.store.set(onKey, true); s = await frame(w); m = classifyMain(s, w);
            g = await pressAt(w, s, m[card].pic);
            w.store.set(onKey, false); g = await frame(w);
        }
        const pick = list[(list.indexOf(start) + 3) % list.length];
        const name = cardName(key, APP_JSON.settings.find((x) => x.key === key).options.find((o) => o[0] === pick) || [], lang);
        const ci = find(g, new RegExp('^' + String(name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![\\wа-яё])', 'i'), { keys: false });
        if (ci < 0) { fail(what + ': gallery pick', 'no card "' + name + '" in the gallery'); continue; }
        const after = await pressAt(w, g, ci);
        ok(w.store.get(onKey) === true && w.store.get(key) === pick, what + ': a pick in the gallery sets ' + key + ' and turns ' + onKey + ' on', key + ' ' + w.store.get(key) + ', ' + onKey + ' ' + w.store.get(onKey));
        ok(classifyMain(after, w).more >= 0, what + ': the pick closes the gallery (back on the main screen)');
        w.store.set(key, start);
    }
}

/**
 * Calibration keeps the display's own theme keys and gives them back: "Убрать калибровку", and leaving it on the page
 * another way (› on the main screen, a pick in the gallery, the switch) puts the drive-mode switch back as it was and
 * forgets them, so a later "Убрать калибровку" never takes back a theme chosen since.
 */
async function calibrationKeys() {
    const T = 'calibration';
    const w = await makeWorld({ name: 'calibration keys', lang: 'ru', hud: '480x240', values: { c_byMode: true, c_hudLayout: 'track', c_on: true } });
    if (!w.page) return;
    const st = () => 'byMode ' + w.store.get('c_byMode') + ', hudLayout ' + w.store.get('c_hudLayout') + ', on ' + w.store.get('c_on') + ', calPrev ' + JSON.stringify(w.page.status.get('calPrev'));
    // 0.36: «Калибровка» is a tab of «Разработчик» (page_dev.js)
    const calTab = async () => { const s = await open(w, 'details'); return pressKey(w, s, 'details:tab:cal'); };
    const cal = async (key) => { let s = await calTab(); s = await pressKey(w, s, key); return s; };
    await cal('cal:cluster:grid');
    ok(w.store.get('c_byMode') === false && w.store.get('c_hudLayout') === 'grid' && w.store.get('c_on') === true, T + ': "Сетка на приборах": the grid alone (byMode off for it)', st());
    let s = await goMain(w);
    s = await pressKey(w, s, 'next:cluster');
    ok(w.store.get('c_byMode') === true && w.store.get('c_hudLayout') === 'track' && !w.page.status.get('calPrev'), T + ': › on the main screen from a calibration: the theme and "change with the drive mode" from before it, nothing kept', st());
    s = await pressKey(w, s, 'gallery:cluster');
    s = await pressKey(w, s, 'look:gt3');
    await cal('cal:cluster:mapcal');
    s = await calTab();
    s = await pressKey(w, s, 'cal:off');
    ok(w.store.get('c_hudLayout') === 'gt3' && w.store.get('c_byMode') === true, T + ': GT3 picked after a calibration left by ›; calibrate again and "Убрать калибровку": GT3 and byMode as before it', st());
    // a pick in the gallery from a calibration: byMode back, the pick where the arrows write now
    await cal('cal:cluster:grid');
    s = await goMain(w);
    s = await pressKey(w, s, 'gallery:cluster');
    s = await pressKey(w, s, 'look:m');
    ok(w.store.get('c_byMode') === true && w.store.get('c_hudLayout') === 'm' && !w.page.status.get('calPrev'), T + ': a pick in the gallery from a calibration: byMode back, the pick set, nothing kept', st());
    // two displays: one left by its switch, "Убрать калибровку" puts back only the other
    await cal('cal:cluster:grid');
    await cal('cal:hud:wincal');
    const h0 = 'h_hudLayout';
    s = await goMain(w);
    s = await pressKey(w, s, 'on:cluster');
    ok(w.store.get('c_on') === false && w.store.get('c_hudLayout') === 'm' && w.store.get('c_byMode') === true, T + ': the cluster switch off in a calibration: its own theme back (it shows when on again)', st());
    s = await calTab();
    s = await pressKey(w, s, 'cal:off');
    ok(w.store.get('c_on') === false && w.store.get('c_hudLayout') === 'm' && w.store.get(h0) !== 'wincal' && !w.page.status.get('calPrev'),
        T + ': "Убрать калибровку" then: the HUD back, the cluster as the driver left it', st() + ', ' + h0 + ' ' + w.store.get(h0));
}

/* ---------------- states of the main screen (spec 3.1, 3.2) ---------------- */

const WAZE_CODES = ['off', 'notRunning', 'unsupported', 'wazeOff', 'waitCluster', 'update', 'updateWaze', 'busy', 'noLink', 'moving', 'showing', 'other', 'waitTheme', 'waitDraw', 'waiting', 'waitMap', 'streamLost', 'frozen', 'error'];
function eng(w, id) { const e = w.engines.find((x) => x.id === id); return e && e.hud; }

async function states(lang) {
    const L = lang === 'ru';
    const S = [
        { state: 'default', o: {}, expect: L && [/Всё работает/] },
        { state: 'cluster off', o: { values: { c_on: false } }, expect: L && [/Штатные приборы BMW/] },
        { state: 'HUD off', o: { values: { h_on: false } }, expect: L && [/Штатный HUD BMW/] },
        { state: 'both off', o: { values: { c_on: false, h_on: false } }, expect: L && [/Показываются штатные приборы и HUD BMW/] },
        { state: 'by mode, SPORT differs', o: { values: { c_inSport: 'gt3' } }, set: (w) => { eng(w, 'cluster').driveMode = 'sport'; eng(w, 'cluster')._rebuild(); }, expect: L && [/для режима SPORT/] },
        // (0.38: 'off' is a choice like a theme: the card says for which mode, no more why nothing of ours is drawn)
        { state: 'by mode, off in SPORT', o: { values: { c_inSport: 'off' } }, set: (w) => { eng(w, 'cluster').driveMode = 'sport'; eng(w, 'cluster')._rebuild(); }, expect: L && [/^Штатные приборы BMW$/, /для режима SPORT/] },
        { state: 'no cluster engine', o: { noCluster: true }, expect: L && [/Приборы не запустились/] },
        { state: 'no HUD engine', o: { noHud: true }, expect: L && [/HUD не запустился/] },
        { state: 'connecting', o: { noRender: true }, expect: L && [/Подключаюсь к приборам/] },
        { state: 'no cluster-render', o: { noRender: true }, pre: () => { try { fs.unlinkSync(process.env.HUD_CLUSTER_SOCKET); } catch (e) { /* gone */ } }, after: () => fs.writeFileSync(process.env.HUD_CLUSTER_SOCKET, ''), expect: L && [/Не найден Cluster renderer/] },
        { state: 'cluster yielded', o: {}, set: (w) => { eng(w, 'cluster').screen.yielded = true; }, expect: L && [/Экран занят HUD/] },
        { state: 'HUD claimed by Redline', o: {}, set: (w) => { const h = eng(w, 'hud'); h.claimBy = 'redline'; h._rebuild(); }, expect: L && [/HUD занят приложением Redline/] },
        { state: 'car off', o: {}, set: (w) => { w.engines.forEach((e) => { if (e.hud) { e.hud.vehHeld = true; e.hud.activeName = 'off'; e.hud.vstate.hold = () => true; } }); }, expect: L && [/Машина выключена/] },
        { state: 'HUD problem', o: {}, set: (w) => { const h = eng(w, 'hud'); h.problem = 'layout "daily": bad'; h._status(); }, expect: L && [/Ошибка на HUD/] },
        { state: 'demo plays', o: {}, set: (w) => { w.engines.forEach((e) => { if (e.hud) { e.hud.demoPlaying = () => true; e.hud.demoLeft = () => 42000; const d = e.hud.car.data.bind(e.hud.car); e.hud.car.data = () => Object.assign(d(), { demo: true, demoShow: true }); } }); }, expect: L && [/Идёт демо · осталось 42 с/], chip: L ? 'ДЕМО' : 'DEMO' },
        { state: 'demo data', o: {}, set: (w) => { w.engines.forEach((e) => { if (e.hud) { const d = e.hud.car.data.bind(e.hud.car); e.hud.car.data = () => Object.assign(d(), { demo: true }); } }); }, chip: L ? 'ДЕМО-ДАННЫЕ' : 'DEMO DATA' },
        // the BMW warnings demo (alerts_demo.js) runs on the car's own data: the chip says DEMO all the same
        { state: 'BMW warnings demo plays', o: {}, set: (w) => { const c = eng(w, 'cluster'); c.alertsDemoPlaying = () => true; c.alertsDemoLeft = () => 42000; }, expect: L && [/Показ уведомлений · осталось 42 с/], chip: L ? 'ДЕМО' : 'DEMO' },
        { state: 'BMW warnings demo plays, F-series', o: { hud: '480x240', values: { tankLitres: 50, engineNm: 450, engineKw: 225, c_badge: 'M135i' }, files: { 'panel/checks.json': { onMigrated: '2026-12-01T00:00:00.000Z', f40Asked: '2026-12-13T00:00:00.000Z', f40EngineAsked: '2026-12-13T00:00:00.000Z' } } },
            set: (w) => { const c = eng(w, 'cluster'); c.alertsDemoPlaying = () => true; c.alertsDemoLeft = () => 42000; }, expect: L && [/Показ уведомлений · осталось 42 с/], chip: L ? 'ДЕМО' : 'DEMO' },
        // 0.36: a cluster-render whose hello offers HUD slot probes brings no task any more (T2 nagged forever): T4 alone
        { state: 'F-series, hud_probe 1 in the hello', o: { hud: '480x240', probe: 1 }, expect: L && [/Это BMW M135i \(F40\)\?/], absent: /Опыт с HUD|ещё 1|· 1 more/, task: true },
        { state: 'T4 alone', o: { hud: '480x240' }, expect: L && [/Это BMW M135i \(F40\)\? Подставить бак, шильдик, мотор и отсечку/], task: true, press: L && /Поставлю бак 50 л/ },
        // answered before 0.27.0 (tank and badge only): asked once more while the engine is still the B58's
        { state: 'T4 again for the engine', o: { hud: '480x240', values: { tankLitres: 50, c_badge: 'M135i' }, files: { 'panel/checks.json': { onMigrated: '2026-12-01T00:00:00.000Z', f40Asked: '2026-12-13T00:00:00.000Z' } } }, expect: L && [/Подставить бак, шильдик, мотор и отсечку/], task: true, press: L && /мотор 450 Н·м и 225 кВт и отсечку 6 500 об\/мин/ },
        { state: 'T4 answered with the engine', o: { hud: '480x240', values: { tankLitres: 50, c_badge: 'M135i', engineNm: 450, engineKw: 225 }, files: { 'panel/checks.json': { onMigrated: '2026-12-01T00:00:00.000Z', f40Asked: '2026-12-13T00:00:00.000Z' } } }, expect: L && [/Всё работает/] },
        // 0.36: the HUD put back in the centre (0.25.0) is no task any more (T3 gone); the old checks.json keys stay unread
        { state: 'HUD put back in the middle', o: { files: { 'hud/hud_size.json': { seen: ['800x480', '480x240'], last: '480x240', reset: '2026-12-13T10:00:00.000Z' },
            'panel/checks.json': { onMigrated: '2026-12-01T00:00:00.000Z', f40Asked: '2026-12-13T00:00:00.000Z', f40EngineAsked: '2026-12-13T00:00:00.000Z', mirrorAskedAt: '2026-12-14T00:00:00.000Z' } },
            hud: '480x240', values: { tankLitres: 50, engineNm: 450, engineKw: 225, c_badge: 'M135i' } }, expect: L && [/Всё работает/], absent: /Проверьте, где HUD|Нужна одна проверка|Опыт с HUD/ },
        // 0.36: a fault points to «О приложении»; Light or VSM hung: the car's data stuck (amber, after the faults)
        { state: 'HUD problem, the words', o: {}, set: (w) => { const h = eng(w, 'hud'); h.problem = 'layouts/daily.json is not valid JSON (x)'; h._status(); }, expect: L && [/^Ошибка на HUD — подробности: «Ещё» › «О приложении»$/] },
        { state: 'car data stuck', o: { sig: fakeSigProbe({ ns: { Light: 'hung', VSM: 'ok' } }).sig }, expect: L && [/^Часть данных машины зависла — вернётся после перезапуска iDrive$/], tone: '#f0a830' },
        // 0.45.3: the flash full, the kit's store could not write (mgu.js unsaved): said, and gone once it could
        { state: 'settings not saved', o: {}, set: (w) => { w.store.unsaved = true; }, expect: [L ? /^Настройки не сохранились: после перезапуска вернутся прежние$/ : /^The settings were not saved: the old ones come back after a restart$/], tone: '#f0a830' },
        { state: 'settings saved again', o: {}, set: (w) => { w.store.unsaved = false; }, expect: L && [/Всё работает/], absent: /не сохранились|not saved/ },
        { state: 'car data skipped, not stuck', o: { sig: fakeSigProbe({ ns: { Light: 'skipped', VSM: 'ok' } }).sig }, expect: L && [/Всё работает/], absent: /зависла|stuck/ },
        // 0.38: a theme without a window is no fault (the map in the themes is the default now): the line of state stays well,
        // the map's card says it in grey
        { state: 'map in Minimal', o: { values: { c_mapInTheme: true, c_hudLayout: 'minimal', c_byMode: false } }, set: (w) => { mapState(w, { W: MW({ hosted: 0, hud: 0, hud_why: 'off' }), ps: MPS() }); },
            expect: L && [/^Всё работает · приборы: Minimal/, /^в теме Minimal нет окна для карты$/], absent: /кроме карты/, grey: 'в теме Minimal нет окна для карты' },
        // ... nor is a car the engine does not support: nothing to repair there
        { state: 'map on a car not supported', o: { values: { c_mapInTheme: true, c_hudLayout: 'track', c_byMode: false } }, set: (w) => { mapState(w, { W: MW({ state: 'unsupported', hosted: 0, hud: 0, hud_why: 'off' }), ps: MPS() }); },
            expect: L && [/^Всё работает · приборы: Track/, /^эта машина не поддерживается$/], absent: /кроме карты/, grey: 'эта машина не поддерживается' },
    ].concat(WAZE_CODES.map((code) => ({ state: 'map ' + code, o: { values: { c_mapInTheme: true } },
        set: (w) => { const c = eng(w, 'cluster'); c.waze.info = () => ({ text: 'Waze says ' + code, up: code === 'showing', ok: ['off', 'moving', 'showing', 'waitCluster', 'waitTheme', 'waitDraw', 'waiting', 'waitMap'].indexOf(code) >= 0, code }); c._status(); } })));
    for (const st of S) {
        let w;
        try {
            if (st.pre) st.pre();
            w = await makeWorld(Object.assign({ name: lang + ' ' + st.state, lang }, st.o));
            if (!w.page) continue;
            if (st.set) st.set(w);
            await clock.tick(1100);
            const s = await frame(w);
            checkFrame(s, { view: 'main', state: st.state, fits508: true });
            mainChecks(w, s, st.state);
            const where = lang + ' main [' + st.state + ']';
            (st.expect || []).forEach((re) => { if (!s.has(re)) issue('words', where, 'no ' + re + ' (status: ' + clip(statusOf(s)) + ')'); });
            if (st.chip && !(s.tabs && s.tabs.badges || []).some((b) => b.text === st.chip)) issue('words', where, 'no header chip ' + st.chip + ' (' + JSON.stringify(s.tabs && s.tabs.badges) + ')');
            if (st.absent && s.has(st.absent)) issue('words', where, st.absent + ' shows (status: ' + clip(statusOf(s)) + ')');
            if (st.tone) { const t = s.texts.find((x) => !x.frame && x.y > 50 && x.y <= 100 && x.size >= 28); if (!t || String(t.color).toLowerCase() !== st.tone) issue('words', where, 'the phrase not in ' + st.tone + ': ' + (t && t.color)); }
            if (st.grey && L) { const t = s.texts.find((x) => !x.frame && x.s === st.grey), dim = String(require(path.join(SHARED, 'page_style.js')).C.dim).toLowerCase(); if (!t || String(t.color).toLowerCase() !== dim) issue('words', where, '«' + st.grey + '» not in grey: ' + (t ? t.color : 'not drawn')); }
            if (st.task && classifyMain(s, w).task < 0) issue('main', where, 'the task is no target');
            if (st.task && st.press && classifyMain(s, w).task >= 0) {
                const s2 = await pressAt(w, s, classifyMain(s, w).task);
                if (!s2.has(st.press)) issue('words', where, 'pressing the task shows no ' + st.press + ' (shows: ' + clip(s2.all.slice(0, 6).join(' / '), 160) + ')');
                if (st.gone) {
                    const s3 = await goMain(w);
                    if (s3.has(st.gone)) issue('words', where, 'the task stays after its view was opened');
                }
            }
            if (st.state === 'default' && classifyMain(s, w).task >= 0) info(where, 'a task shows by default: ' + clip(statusOf(s)));
            if (/^map /.test(st.state) && L && !s.has(/^Карта$/)) issue('words', where, 'no «Карта» (0.32: the map\'s card where «Карта в теме» was)');
        } catch (e) { issue('views', lang + ' ' + st.state, e.message.split('\n')[0]); }
        if (st.after) st.after(w);
    }
    // T4: the F40 question sets the tank, the badge, the engine's peaks and (from the default 7,000 only) the cut-off
    if (lang === 'ru') {
        const w = await makeWorld({ name: 'ru T4', lang, hud: '480x240' });
        try {
            let s = await frame(w);
            const t = classifyMain(s, w).task;
            if (t < 0 || !/M135i/.test(s.label(t))) fail('ru T4 "Это BMW M135i (F40)?"', 'no such task on a 480x240 HUD with a 65 L tank and no badge (status: ' + clip(statusOf(s)) + ')');
            else {
                s = await pressAt(w, s, t);
                if (!s.has(/Поставлю бак 50 л, шильдик M135i, мотор 450 Н·м и 225 кВт и отсечку 6 500 об\/мин/)) issue('words', 'ru T4 question', 'no "Поставлю бак 50 л, шильдик M135i, мотор 450 Н·м и 225 кВт и отсечку 6 500 об/мин..."');
                s = await press(w, s, /Да, подставить/);
                const got = () => 'tank ' + w.store.get('tankLitres') + ', badge ' + w.store.get('c_badge') + ', engine ' + w.store.get('engineNm') + ' Nm / ' + w.store.get('engineKw') + ' kW, redline ' + w.store.get('redline');
                ok(w.store.get('tankLitres') === 50 && w.store.get('c_badge') === 'M135i' && w.store.get('engineNm') === 450 && w.store.get('engineKw') === 225 && w.store.get('redline') === 6500,
                    'ru T4 "Да, подставить": tank 50 L, badge M135i, engine 450 Nm / 225 kW, cut-off 6,500 (from the default 7,000)', got());
                s = await frame(w);
                ok(!/M135i/.test(statusOf(s)), 'ru T4 gone once answered', statusOf(s));
                // the P8 row shows the engine now: "Двигатель 450 Н·м · 225 кВт"
                s = await open(w, 'p8');
                ok(s.has(/450 Н·м · 225 кВт/), 'ru P8 "Двигатель": 450 Н·м · 225 кВт after the F40 question', clip(s.all.join(' / '), 200));
            }
        } catch (e) { fail('ru T4', e.message); }
        // a cut-off the driver picked stays (only the default 7,000 becomes 6,500)
        const w2 = await makeWorld({ name: 'ru T4 own cut-off', lang, hud: '480x240', values: { redline: 7500 } });
        try {
            let s = await frame(w2);
            const t = classifyMain(s, w2).task;
            if (t < 0) fail('ru T4 own cut-off', 'no task (status: ' + clip(statusOf(s)) + ')');
            else {
                s = await pressAt(w2, s, t);
                if (!s.has(/Отсечка остаётся 7 500 об\/мин/)) issue('words', 'ru T4 own cut-off', 'no "Отсечка остаётся 7 500 об/мин"');
                s = await press(w2, s, /Да, подставить/);
                ok(w2.store.get('redline') === 7500 && w2.store.get('engineNm') === 450, 'ru T4 with a cut-off of its own: the cut-off stays 7,500, the engine 450 Nm', 'redline ' + w2.store.get('redline') + ', engine ' + w2.store.get('engineNm'));
            }
        } catch (e) { fail('ru T4', e.message); }
        // 0.27.0: Track's three cells became six (1-3 the old rows): a pick stays in its cell, a new cell that would show
        // it twice gets what the pick had replaced (cell 3 intake: cell 4, intake by default, shows boost), once
        try {
            const w3 = await makeWorld({ name: 'ru track6', lang, files: { 'panel/slots.json': { track: { 3: 'intake' } } } });
            const h = eng(w3, 'cluster'), sl = h.slotsOf('track'), at = (id) => (h.slotSensor('track', id, sl, true) || {}).id;
            const got = sl.map((x) => x.id + ' ' + at(x.id)).join(', ');
            ok(sl.length === 6 && at('3') === 'intake' && at('4') === 'boost' && at('5') === 'gearboxOil' && at('6') === 'rearAxleTemp',
                'Track six cells: a pick of before 0.27.0 stays (cell 3 intake), new cell 4 shows boost, not intake twice', got);
            const w4 = await makeWorld({ name: 'ru track6 again', lang, dir: w3.dir });
            const h4 = eng(w4, 'cluster');
            h4.setSlot('track', '4', null);
            const w5 = await makeWorld({ name: 'ru track6 third', lang, dir: w3.dir });
            const h5 = eng(w5, 'cluster'), at5 = (h5.slotSensor('track', '4', h5.slotsOf('track'), true) || {}).id;
            ok(at5 === 'intake', 'Track six cells: the move runs once (cell 4 put back stays intake at the next start)', 'cell 4 ' + at5);
        } catch (e) { fail('Track six cells', e.message); }
    }
}
function statusOf(s) { return s.texts.filter((t) => !t.frame && t.y > 50 && t.y <= 100).map((t) => t.s).join(' '); }

/* ---------------- check 9: the software path ---------------- */

async function softwarePath(lang) {
    const w = await makeWorld({ name: lang + ' software', lang, path: 'soft' });
    if (!w.page) return;
    let s = await frame(w);
    checkFrame(s, { view: 'main', state: 'software path', fits508: true });
    const m = classifyMain(s, w);
    ok(m.c.toggle === undefined && m.h.toggle === undefined && !m.c.arrows.length && !m.h.arrows.length, lang + ' software path: no arrows or switches as targets', m.order.join(' '));
    ok(lang === 'ru' ? s.has(/^Изменить: /) : s.has(/All settings/), lang + ' software path: the line about the "All settings" button', s.all.filter((x) => /Изменить|settings/i.test(x)).join(' / ') || 'none');
    if (lang === 'ru') ok(!s.has(/^Ещё$/) && !s.has(/Нужна одна проверка|Опыт с HUD/), 'ru software path: no "Ещё" and no tasks');
    // a view open on the GPU, then the renderer goes: the main screen
    w.path = 'gpu';
    try {
        await open(w, 'more');
        w.path = 'soft';
        s = await frame(w);
        ok(!s.has(lang === 'ru' ? /Темы по режимам/ : /^$/) && classifyMain(s, w).order.indexOf('more') < 0 || lang !== 'ru', lang + ' software path: only the main screen, also when "More" was open');
    } catch (e) { issue('views', lang + ' software path', e.message); }
    ok(w.hidden.indexOf('BTN_SETTINGS') >= 0, lang + ': the kit\'s Settings tab hidden on the page (ctx.hideButton BTN_SETTINGS, K3)', 'hidden: ' + w.hidden.join(','));
    ok(!w.clicks.BTN_PAGE, lang + ': no BTN_PAGE handler (the button is gone)');
}

/* ---------------- check 11: the one-time "on" migration (spec 3.8) ---------------- */

async function migration() {
    const cases = [
        // 0.38: 'off' is BMW's own cluster, a look of its own: kept as chosen, the switch left on
        { name: 'cluster byMode off + off', values: { c_byMode: false, c_hudLayout: 'off' }, want: { c_on: true, c_hudLayout: 'off' } },
        { name: 'HUD byMode off + off', values: { h_byMode: false, h_hudLayout: 'off' }, want: { h_on: false, h_hudLayout: 'daily' } },
        { name: 'cluster byMode on + off', values: { c_byMode: true, c_hudLayout: 'off' }, want: { c_on: true, c_hudLayout: 'off' } },
        { name: 'the defaults (Track, Daily)', values: {}, want: { c_on: true, h_on: true, c_hudLayout: 'track', h_hudLayout: 'daily' } },
    ];
    for (const c of cases) {
        const w = await makeWorld({ name: 'migration ' + c.name, lang: 'en', values: c.values });
        if (!w.page) continue;
        const got = {};
        Object.keys(c.want).forEach((k) => { got[k] = w.store.get(k); });
        ok(JSON.stringify(got) === JSON.stringify(c.want), 'migration: ' + c.name, 'got ' + JSON.stringify(got) + ', want ' + JSON.stringify(c.want));
        const other = Object.keys(w.store.values).filter((k) => !(k in c.want) && JSON.stringify(w.store.values[k]) !== JSON.stringify(k in c.values ? c.values[k] : (APP_JSON.settings.find((x) => x.key === k) || {}).default));
        ok(!other.length, 'migration: ' + c.name + ': nothing else changes', other.join(', '));
        // once only: the same data again, the value set back by hand, stays
        if (c.name === 'HUD byMode off + off') {
            const w2 = await makeWorld({ name: 'migration again', lang: 'en', dir: w.dir, values: { h_byMode: false, h_hudLayout: 'off', h_on: true } });
            ok(w2.store.get('h_on') === true && w2.store.get('h_hudLayout') === 'off', 'migration: once only (marked in the data folder)', 'h_on ' + w2.store.get('h_on') + ', h_hudLayout ' + w2.store.get('h_hudLayout'));
        }
    }
}

/* ---------------- the page language on the fly (L2, spec 5.4) ---------------- */

async function languageSwitch() {
    if (!APP_JSON.settings.find((x) => x.key === 'uiLanguage')) { fail('the page language', 'app.json has no uiLanguage (spec 2.2 L2)'); return; }
    i18n.forceLanguage(null);
    const w = await makeWorld({ name: 'language', lang: 'en', uiLanguage: true });
    i18n.forceLanguage(null);
    if (!w.page) return;
    let s = await frame(w);
    const k0 = w.kicks;
    w.store.set('uiLanguage', 'ru');
    await flush();
    s = await frame(w);
    ok(i18n.getLanguage() === 'ru' && s.has(/ПРИБОРЫ|Ещё/) && w.kicks > k0, '"Язык страницы" = Русский: the page in Russian at once', 'language ' + i18n.getLanguage() + ', kicks ' + (w.kicks - k0));
    w.store.set('uiLanguage', 'en');
    await flush();
    s = await frame(w);
    ok(i18n.getLanguage() === 'en' && !s.all.some((x) => /[\u0400-\u04ff]/.test(x.replace(/Русский/g, ''))), '"Язык страницы" = English: back to English at once', 'language ' + i18n.getLanguage());
    i18n.forceLanguage(null);
}

/* ---------------- 0.46.0: the language of the words on the displays ---------------- */

async function labelSwitch() {
    for (const q of [{ lang: 'ru', row: 'Надписи на приборах и HUD', same: 'Как у страницы', note: /слова сейчас русские, на HUD английские/, fixed: /остаются на языке машины/ },
        { lang: 'en', row: 'Labels on the displays', same: 'Same as the page', note: /words are English; warnings and some notes/, fixed: /stay in the car's language/ }]) {
        i18n.forceLanguage(null);
        const w = await makeWorld({ name: 'labels', lang: q.lang });
        if (!w.page) return;
        let s = await open(w, 'p8');
        const say = (x) => clip(x.texts.map((t) => t.s).join(' / ')), all = (x) => x.texts.map((t) => t.s).join(' ');
        const i = s.keys.indexOf('set:labelLang');
        ok(i > 0 && s.keys[i - 1] === 'set:uiLanguage' && s.texts.some((t) => t.s === q.row) && s.texts.some((t) => t.s === q.same) && q.note.test(all(s)),
            q.lang + ' the labels: the row right under the page\'s language, "' + q.same + '" at first, and what that means', s.keys.join(' ') + ' | ' + say(s));
        if (i < 0) continue;
        s = await pressKey(w, s, 'set:labelLang');
        ok([q.same, 'Русский', 'English'].every((x) => s.texts.some((t) => t.s === x)), q.lang + ' the labels: the list has its three choices', say(s));
        checkFrame(s, { view: 'p8', state: 'labels pick' });
        const other = q.lang === 'ru' ? 'English' : 'Русский', k0 = i18n.getLanguage();
        s = await press(w, s, other);
        s = await open(w, 'p8');
        ok(w.store.get('labelLang') === (q.lang === 'ru' ? 'en' : 'ru') && i18n.getLanguage() === k0 && s.texts.some((t) => t.s === other) && q.fixed.test(all(s)) && !q.note.test(all(s)),
            q.lang + ' the labels: a press on ' + other + ' is kept and shown, the page stays in its language', w.store.get('labelLang') + ' ' + i18n.getLanguage() + ' ' + say(s));
        checkFrame(s, { view: 'p8', state: 'labels ' + other });
        const f = await open(await makeWorld({ name: 'labels F40', lang: q.lang, hud: '480x240' }), 'p8'), at = (x) => f.texts.filter((t) => x.test(t.s)).map((t) => t.y);
        const line = f.texts.map((t) => t.s).join(' ').match(q.note), low = Math.max.apply(null, f.texts.map((t) => t.y));
        ok(at(/F40/).length && line && low <= 556, q.lang + ' the labels: with the F40\'s question open the sentence is whole on the page too', 'lowest text at ' + low + ', F40 ' + at(/F40/).length + ', ' + !!line);
    }
    // the themes' pictures have the words that will be drawn: Russian ones only when chosen, else the same picture as before
    const previews = require(path.join(SHARED, 'previews.js')), miss = [], same = [];
    ['panel', 'hud'].forEach((t) => fs.readdirSync(path.join(APP, t, 'previews')).filter((f) => !/\.ru\.json$/.test(f) && !/^(bmw_map|stockmap)/.test(f)).forEach((f) => {
        const n = f.slice(0, -5), size = t === 'hud' ? 'full' : 'big', a = previews.get(n, size, t), b = previews.get(n, size, t, 'en'), c = previews.get(n, size, t, 'ru');
        // a picture of figures alone has no word of ours: nothing to put into Russian (tools/previews.py labels wrote none)
        const bare = t === 'hud' ? /^(daily|auto|sport|minimal|shiftonly|mview)(@|$)/.test(n) : n === 'bigmap';
        if (fs.existsSync(path.join(APP, t, 'previews', n + '.ru.json')) === bare) miss.push(t + '/' + n);
        if (!a || a.id !== b.id || a.id === c.id || a.w !== c.w || a.h !== c.h) same.push(t + '/' + n);
    }));
    ok(!miss.length && !same.length, 'the labels: every theme\'s picture has one with Russian words, and no other choice changes the picture', miss.concat(same).join(' '));
    i18n.forceLanguage(null);
}

/* ---------------- check 10: the dictionary ---------------- */

function dictionary(PT) {
    if (!PT) { fail('shared/page_text.js', 'missing (spec 5.1 TEXT)'); return; }
    // where(): every "where" of every layout (cluster and HUD, every size)
    const wheres = new Set();
    ['panel', 'hud'].forEach((d) => {
        const dir = path.join(APP, d, 'layouts');
        fs.readdirSync(dir).filter((f) => f.endsWith('.json')).forEach((f) => {
            try { (JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')).slots || []).forEach((x) => { if (x.where) wheres.add(x.where); }); } catch (e) { fail('layout ' + d + '/' + f, e.message); }
        });
    });
    if (typeof PT.where !== 'function') fail('page_text.where()', 'not exported');
    else {
        i18n.forceLanguage('ru');
        const bad = [];
        wheres.forEach((x) => { let r; try { r = String(PT.where(x)); } catch (e) { r = 'throws ' + e.message; } if (r === x || latinLeft(r) || /throws/.test(r)) bad.push(x + ' -> ' + r); });
        ok(!bad.length, 'check 10: where() puts all ' + wheres.size + ' "where" texts of the layouts into Russian', bad.join('; '));
        i18n.forceLanguage('en');
        const enBad = [];
        wheres.forEach((x) => { let r; try { r = String(PT.where(x)); } catch (e) { r = 'throws'; } if (/[\u0400-\u04ff]/.test(r)) enBad.push(x + ' -> ' + r); });
        ok(!enBad.length, 'check 10: where() leaves English as it is', enBad.join('; '));
    }
    // RU has every L() key of the page's sources (a static look)
    const RU = PT.RU || PT.ru;
    if (!RU || typeof RU !== 'object') { fail('page_text.RU', 'not exported'); return; }
    Object.keys(RU).forEach((k) => { if (/…$/.test(RU[k])) FULL.add(RU[k]); if (/…$/.test(k)) FULL.add(k); });
    const files = fs.readdirSync(SHARED).filter((f) => /^(page.*|pick_sheet)\.js$/.test(f));
    const keys = new Map(), dyn = [];
    files.forEach((f) => {
        const src = fs.readFileSync(path.join(SHARED, f), 'utf8');
        const re = /\bL\(\s*(?:'((?:\\.|[^'\\])*)'|"((?:\\.|[^"\\])*)"|(`(?:\\.|[^`\\])*`)|([^'"`\s)][^,)]*))/g;
        let m;
        while ((m = re.exec(src))) {
            if (m[1] !== undefined || m[2] !== undefined) {
                const k = (m[1] !== undefined ? m[1] : m[2]).replace(/\\(['"\\])/g, '$1').replace(/\\n/g, '\n');
                if (!keys.has(k)) keys.set(k, f);
            } else dyn.push(f + ': L(' + clip((m[3] || m[4]).trim()) + ')');
        }
    });
    const missing = Array.from(keys.keys()).filter((k) => !Object.prototype.hasOwnProperty.call(RU, k));
    ok(keys.size > 0 && !missing.length, 'check 10: RU has every L() key of ' + files.join(', ') + ' (' + keys.size + ' keys)', missing.map((k) => '"' + clip(k) + '" (' + keys.get(k) + ')').join(', ') || 'no L() calls found');
    if (dyn.length) info('check 10: L() with a computed key (not checked statically; the Russian run checks what they draw)', dyn.length + ': ' + dyn.slice(0, 12).join('; '));
    const unused = Object.keys(RU).filter((k) => !keys.has(k));
    if (unused.length && VERBOSE) info('RU keys no L() names literally', unused.length + ': ' + unused.slice(0, 30).map((k) => '"' + clip(k) + '"').join(', '));
    // values: Russian, no Latin left but the allowed names
    const latin = Object.keys(RU).filter((k) => latinLeft(String(RU[k])));
    ok(!latin.length, 'check 10: every RU value is Russian (or an allowed name)', latin.slice(0, 15).map((k) => '"' + clip(k) + '" -> "' + clip(RU[k]) + '"').join(', '));
    // the spec's dictionaries (3.9) through page_text's own functions: themes, sensors and groups, the map, the zones
    i18n.forceLanguage('ru');
    const fn = (name) => (typeof PT[name] === 'function' ? PT[name] : null);
    const call = (f, args) => { try { return String(f.apply(null, args)); } catch (e) { return 'throws ' + e.message; } };
    const sm = require(path.join(SHARED, 'sensors.js'));
    if (fn('sensorName')) {
        const bad = (sm.LIST || []).filter((x) => { const r = call(PT.sensorName, [x]); return r === x.name || latinLeft(r) || /throws/.test(r); }).map((x) => x.name + ' -> ' + call(PT.sensorName, [x]));
        ok(!bad.length, 'check 10: sensorName() has Russian for all ' + (sm.LIST || []).length + ' sensors', bad.join(', '));
    } else fail('page_text.sensorName()', 'not exported');
    if (fn('catName')) {
        const bad = (sm.CATS || []).filter((c) => { const r = call(PT.catName, [c]); return r === c || latinLeft(r); });
        ok(!bad.length, 'check 10: catName() has Russian for the ' + (sm.CATS || []).length + ' sensor groups', bad.join(', '));
    }
    if (fn('themeName') && fn('themeTag')) {
        const bad = [];
        [['cluster', 'c_hudLayout', ['grid', 'mapcal']], ['hud', 'h_hudLayout', ['grid', 'wincal']]].forEach((t) => {
            APP_JSON.settings.find((x) => x.key === t[1]).options.forEach((o) => {
                if (t[2].indexOf(o[0]) >= 0) return;
                const name = call(PT.themeName, [t[0], o[0]]), tag = call(PT.themeTag, [t[0], o[0]]);
                // 'off', the HUD's 'auto' (0.34.0, «Авто») and the cluster's 'bigmap' (0.39.0, «Карта»): words in Russian, not
                // the option's label
                const word = o[0] === 'off' || (t[0] === 'hud' && o[0] === 'auto') || (t[0] === 'cluster' && (o[0] === 'bigmap' || o[0] === 'stockmap'));      // 0.41.0: and «BMW + карта»
                if (word ? latinLeft(name) || name === o[1] : name !== o[1]) bad.push(t[0] + ' ' + o[0] + ' name "' + name + '"');
                if (!tag || tag === 'undefined' || latinLeft(tag)) bad.push(t[0] + ' ' + o[0] + ' tag "' + tag + '"');
            });
        });
        ok(!bad.length, 'check 10: themeName() keeps the Latin names, themeTag() has a Russian line for every theme and layout (3.9)', bad.join(', '));
    } else fail('page_text.themeName() / themeTag()', 'not exported');
    if (fn('wazeText')) {
        const bad = WAZE_CODES.filter((c) => { const r = call(PT.wazeText, [c]); return !r || latinLeft(r) || /throws/.test(r); }).map((c) => c + ' -> ' + call(PT.wazeText, [c]));
        const nw = call(PT.wazeText, ['noWindow', 'Minimal']);
        ok(!bad.length && /Minimal/.test(nw) && !latinLeft(nw), 'check 10: wazeText() has Russian for all ' + WAZE_CODES.length + ' map codes and "no window"', bad.concat(['noWindow -> ' + nw]).join(', '));
        // every code waze.js can give (its source's "code: '...'") is in that list and has a word of its own, not the fallback
        let src = '';
        try { src = fs.readFileSync(path.join(SHARED, 'waze.js'), 'utf8'); } catch (e) { src = ''; }
        const codes = Array.from(new Set((src.match(/\bcode: '[A-Za-z]+'/g) || []).map((x) => x.slice(7, -1))));
        const W = PT.WAZE || {};
        const lost = codes.filter((c) => WAZE_CODES.indexOf(c) < 0 || !Object.prototype.hasOwnProperty.call(W, c));
        ok(codes.length >= 10 && !lost.length, 'check 10: every map code waze.js gives (' + codes.length + ') has its own word in page_text WAZE and a main-screen state here', lost.join(', ') || codes.join(' '));
        const sl = call(PT.wazeText, ['streamLost']);
        ok(sl === 'пропала карта телефона: переподключите телефон', 'check 10: streamLost in Russian: «пропала карта телефона: переподключите телефон» (0.32: our own words, C.7)', sl);
    }
    ok(!fn('zoneName') && !fn('zoneOrder'), 'check 10: no time zone names any more (0.30.0: the time is the car\'s, no zone to pick)');
    i18n.forceLanguage('en');
}

/** L6: the kit's settings list (П11) and BMW's own list: every app.json label and option in Russian (kit t()). */
function kitCatalog() {
    i18n.forceLanguage('ru');
    const bad = [];
    APP_JSON.settings.forEach((s) => {
        if (s.hidden) return;
        const l = i18n.t(s.label);
        if (latinLeft(l)) bad.push(s.key + ' "' + l + '"');
        (s.options || []).forEach((o) => { const v = i18n.t(String(o[1])); if (latinLeft(v)) bad.push(s.key + '=' + o[0] + ' "' + v + '"'); });
        if (s.labels) Object.keys(s.labels).forEach((k) => { const v = i18n.t(String(s.labels[k])); if (latinLeft(v) && !/^UTC/.test(v)) bad.push(s.key + '=' + k + ' "' + v + '"'); });
    });
    ok(!bad.length, 'L6: every app.json label and option has Russian in the kit catalog (All settings, BMW\'s list)', bad.slice(0, 20).join(', ') + (bad.length > 20 ? ' and ' + (bad.length - 20) + ' more' : ''));
    i18n.forceLanguage('en');
}

/**
 * Check 2 before anything draws: no character of the page's Russian (page_text RU) or of the kit's ru catalog is an
 * empty box in the label or bold atlas at any size (their arrows U+2190-2193, the cross U+2715 and U+2502 are the
 * font's .notdef: drawn they show as a box, though the atlas "has" them).
 */
function atlasBoxes(PT) {
    const texts = [];
    if (PT && PT.RU) Object.keys(PT.RU).forEach((k) => texts.push(['page_text', k, PT.RU[k]]));
    try {
        const cat = JSON.parse(fs.readFileSync(path.join(KIT, 'locales', 'ru.json'), 'utf8'));
        Object.keys(cat).forEach((k) => texts.push(['ru.json', k, cat[k]]));
    } catch (e) { fail('check 2: the kit\'s ru catalog', e.message); }
    const bad = [];
    ['label', 'bold'].forEach((fam) => {
        let sizes = [];
        try { sizes = JSON.parse(fs.readFileSync(path.join(KIT, 'fonts', fam + '.json'), 'utf8')).sizes.map((z) => z.size); } catch (e) { sizes = []; }
        sizes.forEach((size) => {
            const f = fonts.get(fam, size, 'а');
            if (!f || f.size !== size) return;
            texts.forEach((t) => {
                for (const ch of String(t[2])) {
                    const cp = ch.codePointAt(0);
                    if (cp > 127 && f.glyphs[cp] && tofu(f, cp)) { bad.push(t[0] + ' "' + clip(t[1], 40) + '": "' + ch + '" U+' + cp.toString(16).toUpperCase() + ' (' + fam + ' ' + size + ')'); break; }
                }
            });
        });
    });
    const uniq = Array.from(new Set(bad));
    ok(!uniq.length, 'check 2: no character of the Russian texts is an empty box in the label / bold atlases (arrows, ✕, │: use › or words)', uniq.slice(0, 12).join('; '));
}

/**
 * The car runs Node 8.16.2: the ES2017 parse check (scratch es2017check) catches syntax, not library calls. A look for
 * the calls Node 8 lacks, in the page's files (comments and strings left out, roughly).
 */
function node8Apis() {
    const files = fs.readdirSync(SHARED).filter((f) => /^(page.*|pick_sheet|settings_view|waze|cluster_render_client|alerts_demo|bmw_alerts)\.js$/.test(f)).map((f) => path.join(SHARED, f))
        .concat([path.join(KIT, 'speller.js')].filter((f) => fs.existsSync(f)));
    const NEW = [[/\.flat(Map)?\(/, 'Array flat / flatMap (Node 11)'], [/Object\.fromEntries/, 'Object.fromEntries (Node 12)'], [/\.finally\(/, 'Promise finally (Node 10)'],
        [/\.trim(Start|End)\(/, 'trimStart / trimEnd (Node 10)'], [/\.matchAll\(/, 'matchAll (Node 12)'], [/\.replaceAll\(/, 'replaceAll (Node 15)'],
        [/\bglobalThis\b/, 'globalThis (Node 12)'], [/Promise\.(allSettled|any)\b/, 'Promise.allSettled / any (Node 12.9 / 15)'], [/\.at\(-?\d/, 'Array / String at() (Node 16.6)'],
        [/recursive\s*:\s*true/, 'recursive mkdir / rm (Node 10.12)'], [/fs\.promises|require\(['"]fs\/promises/, 'fs.promises (Node 10)'], [/\bstructuredClone\(/, 'structuredClone (Node 17)'],
        [/\bIntl\./, 'Intl (the car\'s Node 8: no time zones, no full ICU)'], [/\bString\.prototype\.at\b|\bObject\.hasOwn\(/, 'Object.hasOwn (Node 16.9)'],
        // 0.29.0 (the recorder's review, R2.6): more of what Node 8.16.2 lacks
        [/\.toLocale(Date|Time)?String\(\s*[^)\s]/, 'toLocale*String with locales or a time zone (no ICU on the car: tz.js and getUTC*)'],
        [/\bnew URL\(|\bURLSearchParams\b/, 'URL / URLSearchParams as globals (Node 10: require(\'url\'))'], [/\\p\{/, 'RegExp \\p{...} (Node 10)'],
        [/process\.hrtime\.bigint/, 'process.hrtime.bigint (Node 10.7)'], [/\bfs\.rm(Sync)?\(/, 'fs.rm / rmSync (Node 14.14)'], [/withFileTypes/, 'readdir withFileTypes (Node 10.10)'],
        [/\bdns\.promises\b/, 'dns.promises (Node 10.6)'], [/\bstream\.pipeline\b/, 'stream.pipeline (Node 10)'], [/\bevents\.once\(|\bEventEmitter\.once\(/, 'events.once (Node 11.13)'],
        [/\bhttps?\.(request|get)\(\s*(''|`)/, 'http.request(url, ...) (Node 10.9)'], [/\brandomUUID\(/, 'crypto.randomUUID (Node 14.17)'], [/\bAbortController\b/, 'AbortController (Node 15)'],
        [/\bnew Text(En|De)coder\b/, 'TextEncoder / TextDecoder as globals (Node 11)'], [/\bqueueMicrotask\(/, 'queueMicrotask (Node 11)'], [/\bSymbol\b[^;\n]*\.description\b/, 'Symbol description (Node 11)']];
    // in the strings themselves
    const RAW = [[/require\(\s*['"]node:/, 'require(\'node:...\') (Node 14.18)'], [/['"]base64url['"]/, '\'base64url\' (Node 15.7: base64 and two replaces)']];
    const bad = [];
    files.forEach((file) => {
        const f = path.relative(ROOT, file);
        const raw = fs.readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:\\])\/\/.*$/gm, '$1');
        const src = raw.replace(/'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"/g, "''");
        src.split('\n').forEach((ln, i) => NEW.forEach((n) => { if (n[0].test(ln)) bad.push(f + ':' + (i + 1) + ' ' + n[1]); }));
        raw.split('\n').forEach((ln, i) => RAW.forEach((n) => { if (n[0].test(ln)) bad.push(f + ':' + (i + 1) + ' ' + n[1]); }));
    });
    ok(!bad.length, 'Node 8 (the car): no library calls newer than Node 8 in ' + files.length + ' page and keyboard files', bad.join(', '));
}

/** app.json (spec 3.0, 3.8, 5.1 PAGE). */
function appJson() {
    const by = (k) => APP_JSON.settings.find((x) => x.key === k);
    const con = by('c_on'), hon = by('h_on'), ul = by('uiLanguage');
    ok(con && con.type === 'bool' && con.default === true, 'app.json: c_on (bool, on)', JSON.stringify(con));
    ok(hon && hon.type === 'bool' && hon.default === true, 'app.json: h_on (bool, on)', JSON.stringify(hon));
    ok(ul && ul.type === 'choice' && ul.default === 'auto' && JSON.stringify((ul.options || []).map((o) => o[0])) === '["auto","ru","en"]', 'app.json: uiLanguage (auto, ru, en; auto)', JSON.stringify(ul));
    const main = (APP_JSON.screens || []).find((x) => x.name === 'MAIN');
    ok(main && JSON.stringify(main.buttons) === JSON.stringify([['BTN_SETTINGS', 'All settings']]), 'app.json: the MAIN screen has only BTN_SETTINGS "All settings"', JSON.stringify(main && main.buttons));
    ok(APP_JSON.version === '0.47.0', 'app.json: version 0.47.0', APP_JSON.version);
    const shared = APP_JSON.shared || [];
    const want = ['page_text.js', 'page_status.js', 'page_views.js', 'pick_sheet.js', 'alerts_demo.js', 'page_recorder.js',
        'rec_format.js', 'rec_store.js', 'rec_signals.js', 'recorder.js', 'rec_upload.js', 'rec_roots.js', 'woc_ctl.js', 'page_map.js',
        'cams_show.js', 'cam_draw.js', 'hud_extras.js', 'page_cams.js', 'g_ball.js', 'hud_auto.js', 'page_news.js'].filter((f) => fs.existsSync(path.join(SHARED, f)));
    const notListed = want.filter((f) => shared.indexOf(f) < 0);
    ok(!notListed.length, 'app.json "shared" lists the page\'s and the recorder\'s new files (else the build leaves them out)', notListed.join(', '));
    // 0.36: the developer's checks went (page_checks.js, the HUD slot probe, the mirror helper's app side): neither listed nor there
    const goneFiles = ['page_checks.js', 'hud_probe.js', 'mirror_probe.js'];
    ok(!goneFiles.some((f) => shared.indexOf(f) >= 0 || fs.existsSync(path.join(SHARED, f))), 'app.json "shared" and shared/: no page_checks.js, hud_probe.js, mirror_probe.js (0.36)',
        goneFiles.filter((f) => shared.indexOf(f) >= 0 || fs.existsSync(path.join(SHARED, f))).join(', '));
    // 0.29.0, the trip recorder «Самописец»: off by default (GPS privacy), its folder, the upload, the two GPS interfaces
    const ro = by('recOn');
    ok(ro && ro.type === 'bool' && ro.default === false && ro.label === 'Recorder: record trips', 'app.json: recOn (bool, off by default: GPS privacy), "Recorder: record trips"', JSON.stringify(ro));
    ok(APP_JSON.internet === true && APP_JSON.maxDiskUsage === 67108864, 'app.json: "internet": true (mguInternet) and maxDiskUsage 64 MiB (the trips\' room is worked out from it at the build: pack_room_check.py)',
        JSON.stringify([APP_JSON.internet, APP_JSON.maxDiskUsage]));
    const rc = (APP_JSON.config || {}).recorder || {};
    ok(rc.capBytes === 33554432 && rc.segmentMs === 60000 && rc.idleEndMs === 120000 && rc.upBytesPerMin === 8388608 && rc.upBurstBytes === 8388608 && rc.publicDns === true,
        'app.json: config.recorder (at least 32 MiB for what is not sent, 60 s segments, 120 s idle end, 8 MiB/min upload with an 8 MiB burst, public DNS fallback on)', JSON.stringify(rc));
    const sig = APP_JSON.signals || {};
    const pos = sig['de.bmw.infotainment.navigation.positioning.Positioning'], gps = sig['de.bmw.infotainment.GPSData'];
    ok(pos && pos._optional && pos._instances === 'Main_Instance' && pos.currentLocation === 'rs' && gps && gps._optional && gps.GPSPositionCAN === 'rs' &&
        gps.GPSPositionExtendedCAN === 'rs' && !Object.keys(sig).some((k) => /AcceleratorPedal/.test(k)),
        'app.json: Positioning (Main_Instance) and GPSData, both _optional; no AcceleratorPedal in 0.29.0', JSON.stringify([pos, gps]));
    const keysBefore = ['c_hudLayout', 'c_byMode', 'h_hudLayout', 'h_hudX', 'tankLitres', 'redline', 'demo'];
    const lost = keysBefore.filter((k) => !by(k));
    ok(!lost.length, 'app.json: the saved keys are all still there', lost.join(', '));
}

/**
 * 0.30.0, settings that went: the time zone (the time is the car's, shared/car_clock.js); hidden (no row, a value saved
 * before still read): the plug-in hybrid's two modes, the driver camera's room, the demo data (back to off once, "reset"),
 * the temperature, pressure and power units (one «Единицы» row for all; a mixed choice saved before is kept: the review's O-1).
 */
const REMOVED_KEYS = ['timeZone'];
const HIDDEN_KEYS = ['c_inHybrid', 'c_inElectric', 'c_cameraNotch', 'demo', 'tempUnits', 'pressureUnits', 'powerUnits'];
/** The kit's own settings store (kit/runtime/mgu.js class Settings, read from its source: the module itself needs the
 *  built app) over a settings.json in dir. */
function kitSettings(dir) {
    const src = fs.readFileSync(path.join(KIT, 'mgu.js'), 'utf8');
    const at = src.indexOf('class Settings {');
    let depth = 0, k = src.indexOf('{', at), str = null;
    for (; k < src.length; k++) {
        const ch = src[k];
        if (str) { if (ch === '\\') k++; else if (ch === str) str = null; continue; }
        if (ch === '"' || ch === "'" || ch === '`') { str = ch; continue; }
        if (ch === '/' && src[k + 1] === '/') { k = src.indexOf('\n', k); continue; }
        if (ch === '/' && src[k + 1] === '*') { k = src.indexOf('*/', k) + 1; continue; }
        if (ch === '{') depth++;
        else if (ch === '}' && --depth === 0) break;
    }
    const sandbox = { fs, path, DATA_DIR: dir, log: { warn() {}, error() {}, info() {} }, JSON, Object, Map };
    return vm.runInNewContext(src.slice(at, k + 1) + '\nSettings', sandbox);
}
async function settingsGone() {
    const T = '0.30.0 settings';
    const keys = APP_JSON.settings.map((x) => x.key);
    // every key main.js hands the engines is in app.json (a key left in SHARED would show an old saved value)
    const lost = [];
    Object.keys(ENGINES || {}).forEach((id) => (ENGINES[id].own || []).forEach((k) => { if (keys.indexOf(ENGINES[id].prefix + k) < 0) lost.push(ENGINES[id].prefix + k); }));
    (SHARED_KEYS || []).forEach((k) => { if (keys.indexOf(k) < 0) lost.push(k); });
    ok(!lost.length && (SHARED_KEYS || []).length > 10, T + ': every key main.js gives the engines (own, SHARED) is in app.json', lost.join(', '));
    // the removed ones: nowhere in app.json, main.js's lists, shared/ (but car_clock.js and tz.js) or a layout
    const named = [];
    REMOVED_KEYS.forEach((k) => { if (keys.indexOf(k) >= 0 || (SHARED_KEYS || []).indexOf(k) >= 0) named.push('app.json / SHARED ' + k); });
    if ('utcOffsetMinutes' in (APP_JSON.config || {}) || /utcOffsetMinutes/.test(String((APP_JSON.config || {})._comment))) named.push('app.json config utcOffsetMinutes');
    const re = new RegExp('\\b(' + REMOVED_KEYS.concat(['utcOffsetMinutes']).join('|') + ')\\b');
    fs.readdirSync(SHARED).filter((f) => f.endsWith('.js') && f !== 'car_clock.js' && f !== 'tz.js').forEach((f) => {
        const m = re.exec(fs.readFileSync(path.join(SHARED, f), 'utf8'));
        if (m) named.push('shared/' + f + ' ' + m[1]);
    });
    ['panel', 'hud'].forEach((d) => fs.readdirSync(path.join(APP, d, 'layouts')).filter((f) => f.endsWith('.json')).forEach((f) => {
        const m = re.exec(fs.readFileSync(path.join(APP, d, 'layouts', f), 'utf8'));
        if (m) named.push(d + '/layouts/' + f + ' ' + m[1]);
    }));
    ok(!named.length, T + ': ' + REMOVED_KEYS.join(', ') + ' and config.utcOffsetMinutes are gone: not in app.json, main.js, shared/ (but car_clock.js and tz.js) or a layout', named.join(', '));
    const shown = HIDDEN_KEYS.filter((k) => { const it = APP_JSON.settings.find((x) => x.key === k); return !it || it.hidden !== true; });
    const demo = APP_JSON.settings.find((x) => x.key === 'demo');
    ok(!shown.length && demo && demo.default === 'off' && (SHARED_KEYS || []).indexOf('demo') >= 0,
        T + ': ' + HIDDEN_KEYS.join(', ') + ' hidden ("hidden": true; demo still off by default and shared: car.js reads a missing one as auto)', shown.join(', '));
    // demo off by default reaches the engines: no made-up data with no car (a missing "demo" would be auto: car.js)
    const w0 = await makeWorld({ name: 'demo off', lang: 'en' });
    await clock.tick(8000);
    const dd = w0.engines.filter((e) => e.hud).map((e) => e.settings.get('demo') + ' ' + !!e.hud.car.data().demo);
    ok(dd.length === 2 && dd.every((x) => x === 'off false'), T + ': no car for 8 s: the engines see demo "off" and show no made-up data', dd.join(' | '));
    // old values in the store: a mixed choice kept (km/h with °F, psi, hp), no throw; the kit keeps the old zone in
    // settings.json after a set() (a step back finds it)
    const OLD = { timeZone: 10014, tempUnits: 'f', pressureUnits: 'psi', powerUnits: 'hp', units: 'metric' };
    const w = await makeWorld({ name: 'old settings', lang: 'ru', values: OLD });
    await clock.tick(1100);
    const units = w.engines.filter((e) => e.hud).map((e) => [e.hud._token('u:temp'), e.hud._token('u:pressure'), e.hud._us('power') ? 'hp' : 'kW', e.hud._token('u:speedLc')].join(' '));
    ok(units.length === 2 && units.every((u) => u === '°F psi hp km/h') && !problems.some((x) => /old settings/.test(x)),
        T + ': old tempUnits f, pressureUnits psi, powerUnits hp with km/h, timeZone 10014 in the store: both engines keep the mixed choice (°F psi hp km/h), no throw', units.join(' | '));
    const sm = require(path.join(SHARED, 'sensors.js')), got = (o) => (k) => o[k];
    const imp = ['temp', 'pressure', 'power', 'speed'].map((k) => [sm.imperial(got(OLD), k), sm.imperial(got({ units: 'us', tempUnits: 'c', pressureUnits: 'bar', powerUnits: 'kw' }), k),
        sm.imperial(got({ units: 'us', tempUnits: 'speed', pressureUnits: 'speed', powerUnits: 'speed' }), k), sm.imperial(got({ units: 'metric' }), k)].join('/'));
    ok(imp.join(' ') === 'true/false/true/false true/false/true/false true/false/true/false false/true/true/false',
        T + ': sensors.imperial(): a saved °F, psi, hp (or °C, bar, kW) still counts (the UK\'s mph with °C, issues #24 / #32 / #37); "speed" or none follows «Единицы»', imp.join(' '));
    const dir = fs.mkdtempSync(path.join(TMP, 'data', 'kit'));
    let kept = null, err = null;
    try {
        fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify(OLD));
        const Settings = kitSettings(dir);
        const st = new Settings(APP_JSON.settings);
        st.set('units', 'us');
        kept = JSON.parse(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8'));
    } catch (e) { err = e.message; }
    ok(!err && kept && REMOVED_KEYS.every((k) => kept[k] === OLD[k]) && kept.units === 'us' && kept.tempUnits === 'f',
        T + ': the kit\'s store keeps the old keys in settings.json after a set() (back to 0.29.1, the old zone is there)', err || JSON.stringify(kept && REMOVED_KEYS.map((k) => kept[k])));
    // the demo data hidden: a saved "on" (or "auto") goes back to off once on the update (no row to turn it off: the
    // review's O-2), the mark kept; set again by hand later, it stays
    const ddir = fs.mkdtempSync(path.join(TMP, 'data', 'kit'));
    let demoSeen = null, demoErr = null;
    try {
        fs.writeFileSync(path.join(ddir, 'settings.json'), JSON.stringify({ demo: 'on', units: 'metric' }));
        const Settings = kitSettings(ddir);
        const a = new Settings(APP_JSON.settings), first = a.get('demo'), file1 = JSON.parse(fs.readFileSync(path.join(ddir, 'settings.json'), 'utf8'));
        a.set('demo', 'on');
        const b = new Settings(APP_JSON.settings);
        fs.writeFileSync(path.join(ddir, 'settings.json'), JSON.stringify({ demo: 'auto' }));
        const c = new Settings(APP_JSON.settings);
        demoSeen = [first, file1.demo, file1._reset_demo, b.get('demo'), c.get('demo')].join(' ');
    } catch (e) { demoErr = e.message; }
    ok(!demoErr && demoSeen === 'off off 1 on off', T + ': a saved demo "on" or "auto" is off after the update (once, "reset": 1, written back); set by hand afterwards it stays',
        demoErr || demoSeen);
    // «Демо»: no «Демо-данные»; «Машина и единицы»: speed and clock on the right, the clock's line
    const p9 = await open(w, 'p9');
    ok(!p9.has(/Демо-данные/) && p9.keys.indexOf('set:demo') < 0, T + ': «Демо» has no «Демо-данные» row', p9.keys.join(' '));
    const p8 = await open(w, 'p8');
    const right = p8.keys.filter((k) => /^set:(units|clock|tempUnits|pressureUnits|powerUnits|timeZone)$/.test(k));
    ok(right.join(' ') === 'set:units set:clock' && !p8.has(/Часы: ждём машину|взять их/) && !p8.has(/Температура|Давление|Часовой пояс|^Скорость$/) &&
        p8.has(/^Единицы$/) && p8.has(/^км\/ч, °F, psi, л\. с\.$/),
        T + ': «Машина и единицы» on the right: Единицы (what shows now: км/ч, °F, psi, л. с. with the old mixed choice) and Часы only; the car\'s time known and no zone set by hand: no clock line', right.join(' '));
    const iu = p8.keys.indexOf('set:units');
    const pu = iu >= 0 ? await pressAt(w, p8, iu) : null;
    ok(iu >= 0 && pu.has(/^км\/ч, °C, бар, кВт$/) && pu.has(/^mph, °F, psi, л\. с\.$/), T + ': the «Единицы» list names each whole set: «км/ч, °C, бар, кВт», «mph, °F, psi, л. с.» (the review\'s O-4)',
        pu ? clip(pu.texts.map((t) => t.s).join(' / ')) : 'no units row');
    await back(w);
    const wm = await makeWorld({ name: 'units plain', lang: 'ru' });
    const m8 = await open(wm, 'p8');
    ok(m8.has(/^км\/ч, °C, бар, кВт$/), T + ': no old choice: «Единицы» says «км/ч, °C, бар, кВт»', clip(m8.texts.map((t) => t.s).join(' / ')));
    const more = await open(w, 'more');
    const tile = more.texts.find((t) => /^км\/ч · бак \d+ л$/.test(t.s));
    ok(!!tile, T + ': the tile «Машина и единицы» says «км/ч · бак 65 л» (no zone)', clip(more.texts.map((t) => t.s).filter((x) => /бак/.test(x)).join(' / ')));
    // the zone set by hand (UTC+3) against the car's UTC+1: the button; pressed: the car's, the line gone
    const w2 = await makeWorld({ name: 'clock adopt', lang: 'ru', values: { timeZone: 180 }, clock: { car: 60 } });
    await clock.tick(1100);
    const c = w2.clock, was = [c.source(), c.offset()].join(' ');
    const q8 = await open(w2, 'p8');
    const hm = (() => { const d = new Date(Date.now() + 60 * 60000); return ('0' + d.getUTCHours()).slice(-2) + ':' + ('0' + d.getUTCMinutes()).slice(-2); })();
    const i = q8.keys.indexOf('clock:adopt');
    const before = q8.has(new RegExp('^Часы машины ' + hm + ' · взять их$'));
    if (i >= 0) await pressAt(w2, q8, i);
    const after = await open(w2, 'p8');
    let file = null;
    try { file = JSON.parse(fs.readFileSync(path.join(w2.dir, 'clock.json'), 'utf8')); } catch (e) { file = null; }
    ok(was === 'manual 180' && before && i >= 0 && c.source() === 'car' && c.offset() === 60 && after.keys.indexOf('clock:adopt') < 0 && !after.has(/взять их/) && file && file.legacyDone === true,
        T + ': a zone set by hand (UTC+3), the car\'s UTC+1: «Часы машины ' + hm + ' · взять их»; pressed: the car\'s time, the line gone, kept', [was, before, i, c.source(), c.offset(), JSON.stringify(file)].join(' '));
    const en = await makeWorld({ name: 'clock waiting en', lang: 'en', clock: { car: null } });
    const e8 = await open(en, 'p8');
    ok(e8.has(/^Clock: waiting for the car$/) && e8.keys.indexOf('clock:adopt') < 0, T + ': nothing from the car yet: «Clock: waiting for the car», no button', e8.keys.join(' '));
}

/* ---------------- More > Recorder (0.29.0, page_recorder.js; design 8, R3, R4, R6) ---------------- */

const AMBER = '#f0a830';
/** The drawn text that is exactly t (or matches re), or null. */
function textOf(s, re) { return s.texts.find((t) => !t.frame && !t.under && (typeof re === 'string' ? t.s === re : re.test(t.s))) || null; }
/** The button of key drawn primary (page.js button(): filled with C.blue): an RRECT of that colour at its target in the frame's recording. */
function primaryAt(s, key) {
    const k = s.keys.indexOf(key);
    if (k < 0) return false;
    const g = s.targets[k], u = s.words, fl = new Float32Array(u.buffer, u.byteOffset, u.length);
    const blue = rec.pack(require(path.join(SHARED, 'page_style.js')).C.blue), near = (a, b) => Math.abs(a - b) < 0.5;
    for (let j = 0; j + 7 <= u.length; j++) {
        if (u[j] === rec.OP.RRECT && u[j + 6] === blue && near(fl[j + 1], g.x) && near(fl[j + 2], g.y) && near(fl[j + 3], g.w) && near(fl[j + 4], g.h)) return true;
    }
    return false;
}
/** Every file under dir with its size and time (what "nothing written" compares). */
function treeOf(dir) {
    const out = [];
    (function walk(d) {
        let names = [];
        try { names = fs.readdirSync(d).sort(); } catch (e) { return; }
        names.forEach((n) => {
            const f = path.join(d, n), st = fs.statSync(f);
            if (st.isDirectory()) walk(f); else out.push(path.relative(dir, f) + ' ' + st.size + ' ' + st.mtimeMs);
        });
    })(dir);
    return out.join('\n');
}
/** The tile's value line in More: { text, warn } (null: no tile). */
async function recTile(w) {
    const s = await open(w, 'more'), i = s.keys.indexOf('tile:rec');
    if (i < 0) return null;
    const value = s.inTarget[i].filter((t) => t.size === 22);
    return { text: value.map((t) => t.s).join(' '), warn: value.length > 0 && value.every((t) => t.color === AMBER), s };
}

async function recorderPage() {
    const T = 'Самописец';
    // the wall clock at 2026-12-15 11:30 UTC (14:30 in Moscow, the default zone): "today", "yesterday", "12.12"
    const NOW = Date.UTC(2026, 11, 15, 11, 30);
    const setNow = () => clock.setWall(NOW - clock.now());
    const at = (d, h, m) => Date.UTC(2026, 11, d, h, m);
    const on = { recOn: true };
    const mk = async (name, rec, o) => { setNow(); const w = await makeWorld(Object.assign({ name: 'recorder ' + name, lang: 'ru', values: on, rec }, o)); await clock.tick(50); return w; };
    try {
        // ---- the tile (design 8.2: the first case that applies; amber where it says so) ----
        const tileCases = [
            ['no recorder', null, {}, 'не запустился', true, { recorder: null }],
            ['the recorder broken', (v) => { v.started = false; }, on, 'не запустился', true],
            ['off', null, {}, 'выкл.', false],
            ['cannot write', (v) => { v.rec = 'error'; v.why = 'write'; Object.assign(v.up, { state: 'refused' }); }, on, 'не может писать', true],
            // B3 (0.36): the recording's state only; the server's problems are «Сервер»'s (its tile, page_server.js)
            ['refused', (v) => { v.rec = 'rec'; v.up.state = 'refused'; }, on, 'пишет · 4,2 МБ', false],
            ['tls', (v) => { v.up.state = 'tls'; }, on, 'ждёт машину · 4,2 МБ', false],
            ['full', (v) => { v.up.state = 'full'; }, on, 'ждёт машину · 4,2 МБ', false],
            ['recording', (v) => { v.rec = 'rec'; v.up.state = 'noserver'; }, on, 'пишет · 4,2 МБ', false],
            ['no server', (v) => { v.rec = 'wait'; v.up.state = 'noserver'; v.up.host = null; }, on, 'нет сервера · 4,2 МБ', false],
            ['all sent today', (v) => { v.rec = 'wait'; v.store.unsentSegs = 0; v.store.lastSentAt = at(15, 11, 5); v.up.state = 'idle'; }, on, 'отправлено · сегодня в 14:05', false],
            ['all sent yesterday', (v) => { v.store.unsentSegs = 0; v.store.lastSentAt = at(14, 11, 5); v.up.state = 'idle'; }, on, 'отправлено · вчера в 14:05', false],
            ['all sent before', (v) => { v.store.unsentSegs = 0; v.store.lastSentAt = at(12, 11, 5); v.up.state = 'idle'; }, on, 'отправлено · 12.12 в 14:05', false],
            ['all sent, UTC+12 the next day', (v) => { v.store.unsentSegs = 0; v.store.lastSentAt = at(15, 11, 5); v.up.state = 'idle'; }, { recOn: true }, 'отправлено · сегодня в 23:05', false, { clock: { car: 720 } }],
            ['all sent, by a zone set by hand (UTC+12), the car silent', (v) => { v.store.unsentSegs = 0; v.store.lastSentAt = at(15, 11, 5); v.up.state = 'idle'; }, { recOn: true, timeZone: 10024 }, 'отправлено · сегодня в 23:05', false, { clock: { car: null } }],
            ['all sent, the car\'s time not known', (v) => { v.store.unsentSegs = 0; v.store.lastSentAt = at(15, 11, 5); v.up.state = 'idle'; }, { recOn: true }, 'отправлено · сегодня', false, { clock: { car: null } }],
            ['waiting', (v) => { v.rec = 'wait'; v.up.state = 'offline'; }, on, 'ждёт машину · 4,2 МБ', false],
        ];
        for (const c of tileCases) {
            const w = await mk('tile ' + c[0], c[1], Object.assign({ values: c[2] }, c[5]));
            const t = await recTile(w);
            ok(t && t.text === c[3] && t.warn === c[4], T + ' tile (' + c[0] + '): «' + c[3] + '»' + (c[4] ? ', amber' : ''), t ? J({ text: t.text, warn: t.warn }) : 'no tile:rec');
            if (t) checkFrame(t.s, { view: 'more', state: 'recorder tile ' + c[0] });
        }
        {
            const w = await mk('tile en', (v) => { v.rec = 'rec'; }, { lang: 'en' });
            const t = await recTile(w);
            ok(t && t.text === 'recording · 4.2 MB', T + ' tile in English: "recording · 4.2 MB"', t && t.text);
            const w2 = await mk('tile en sent', (v) => { v.store.unsentSegs = 0; v.store.lastSentAt = at(12, 11, 5); v.up.state = 'idle'; }, { lang: 'en' });
            const t2 = await recTile(w2);
            ok(t2 && t2.text === 'sent · Dec 12 at 14:05', T + ' tile in English: "sent · Dec 12 at 14:05"', t2 && t2.text);
        }
        // ---- the view's lines and their colours ----
        const lineCases = [
            ['the trip time', (v) => { v.rec = 'rec'; v.trip = { id: 'x', secs: 754 }; }, on, 'Пишет · 12:34', false],
            ['no space', (v) => { v.rec = 'error'; v.why = 'no_space'; }, on, 'Не могу записать: нет места', true],
            ['flash error', (v) => { v.rec = 'error'; v.why = 'write'; }, on, 'Не могу записать: ошибка флеша', true],
            ['off', (v) => { v.rec = 'wait'; }, {}, 'Не пишет', false],
            ['one trip', (v) => { v.store.trips = 1; }, on, 'На флеше: 4,2 МБ · 1 поездка', false],
            ['five trips', (v) => { v.store.trips = 5; }, on, 'На флеше: 4,2 МБ · 5 поездок', false],
            ['the ring full', (v) => { v.full = true; }, on, 'Флеш заполнен — стираю старые неотправленные поездки', true],
            ['autoStart off', null, { recOn: true, autoStart: false }, /^Пишет, только пока Cat Clusters открыт:/, true],
            ['autoStart off, recording off', null, { autoStart: false }, null, false, /Пишет, только пока/],
            ['no GPS', (v) => { v.gps = 'none'; }, on, 'GPS от машины не приходит — пишу без него', false],
            ['GPS unknown', (v) => { v.gps = 'unknown'; }, on, null, false, /GPS от машины/],
        ].concat(REC_UP.map((u) => ['up ' + u[0], (v) => { v.up.state = u[0]; if (u[0] === 'retry') v.up.http = 502; if (u[0] === 'noserver') v.up.host = null; if (u[0] === 'idle') v.store.lastSentAt = at(15, 11, 5); },
            on, u[1], ['hotspot', 'notrouted', 'dns', 'tls', 'refused', 'full', 'retry'].indexOf(u[0]) >= 0]), [
            ['idle, never sent', (v) => { v.up.state = 'idle'; v.up.lastAt = null; v.store.lastSentAt = null; v.store.unsentSegs = 0; }, on, 'Нечего отправлять', false],
            // round 6.1, finding 11: nothing is "all sent" while pieces wait in memory for room
            ['idle, and ten pieces wait for room', (v) => { v.rec = 'error'; v.why = 'no_space'; v.up.state = 'idle'; v.store.pending = 10; v.store.lastSentAt = at(15, 11, 5); }, on, '10 частей ещё не на флеше', true, /Всё отправлено|Нечего отправлять/],
            ['off, and four pieces wait for room', (v) => { v.rec = 'off'; v.up.state = 'idle'; v.store.pending = 4; v.store.err = 'no_space'; v.store.lastSentAt = at(15, 11, 5); }, {}, '4 части ещё не на флеше', true, /Всё отправлено|Нечего отправлять/],
            ['off, and what waits is being written', (v) => { v.rec = 'off'; v.up.state = 'idle'; v.store.pending = 1; v.store.err = null; v.store.lastSentAt = at(15, 11, 5); }, {}, 'Всё отправлено · сегодня в 14:05', false, /ещё не на флеше/],
            ['four fifths of the room', (v) => { Object.assign(v.store, { cap: 1000 * 1048576, used: 800 * 1048576 }); v.up.state = 'offline'; }, on, /^Для поездок осталось 200,0 МБ\./, true],
            ['under four fifths of it', (v) => { Object.assign(v.store, { cap: 1000 * 1048576, used: 799 * 1048576 }); v.up.state = 'offline'; }, on, null, false, /Для поездок осталось/],
            ['idle, today', (v) => { v.up.state = 'idle'; v.store.lastSentAt = at(15, 11, 5); }, on, 'Всё отправлено · сегодня в 14:05', false],
            ['retry without a status', (v) => { v.up.state = 'retry'; v.up.http = null; }, on, 'Сервер не отвечает — повторю позже', true],
            ['pairing off on the server', (v) => { Object.assign(v.up, { state: 'pairing', code: null, why: 'off' }); }, on, 'Сервер не принимает новые машины', true, null, 'server'],
            // UI1: /pair failed (a wrong address, the server down): the reason, never "open pairing"
            ['pairing, the server errs', (v) => { Object.assign(v.up, { state: 'pairing', code: null, why: 'error', http: 404 }); }, on, 'Ошибка сервера 404 — повторю позже', true, /Открыть сопряжение|Ждёт подтверждения/],
            ['pairing, the server errs: the address', (v) => { Object.assign(v.up, { state: 'pairing', code: null, why: 'error', http: 502 }); }, on,
                'Проверьте адрес: только имя сайта, например rec.example.com', false, /Открыть сопряжение/, 'server'],
            ['pairing, no answer', (v) => { Object.assign(v.up, { state: 'pairing', code: null, why: 'error', http: null }); }, on, 'Сервер не отвечает — повторю позже', true, /Открыть сопряжение/],
            ['pairing, too many waiting', (v) => { Object.assign(v.up, { state: 'pairing', code: null, why: 'busy', http: 429 }); }, on,
                'На сервере слишком много запросов', true, /Открыть сопряжение|Проверьте адрес/],
            ['pairing, too many waiting: what to do', (v) => { Object.assign(v.up, { state: 'pairing', code: null, why: 'busy', http: 429 }); }, on,
                'Отклоните лишние на странице «Машины и сопряжение»', false, /Ждёт подтверждения/, 'server'],
            ['pairing, the window closed', (v) => { Object.assign(v.up, { state: 'pairing', code: null, why: 'closed', http: 403 }); }, on, 'Ждёт подтверждения на сервере', false, /Проверьте адрес|повторю/],
            ['offline, never paired', (v) => { Object.assign(v.up, { state: 'offline', paired: false }); }, on, 'Код появится, когда у iDrive будет интернет', false, null, 'server'],
            ['offline, paired', (v) => { Object.assign(v.up, { state: 'offline', paired: true }); }, on, null, false, /Код появится/, 'server'],
        ]);
        for (const c of lineCases) {
            const w = await mk('line ' + c[0], c[1], { values: c[2] });
            const s = await open(w, c[6] || 'p11');
            checkFrame(s, { view: c[6] || 'p11', state: 'line ' + c[0] });
            if (c[3]) {
                const t = textOf(s, c[3]);
                ok(t && (t.color === AMBER) === c[4], (c[6] ? 'Сервер' : T) + ' (' + c[0] + '): «' + String(c[3]).replace(/^\/\^?|\$?\/$/g, '') + '»' + (c[4] ? ' amber' : ''), t ? t.color : 'not drawn: ' + clip(s.all.join(' / '), 300));
            }
            if (c[5]) ok(!s.has(c[5]), (c[6] ? 'Сервер' : T) + ' (' + c[0] + '): no ' + c[5], clip(s.all.join(' / '), 200));
        }
        // OWN-3 (0.36.0): a paired car without internet (parked off the phone's hotspot) is still «Привязан» in «Сервер»
        // (the 0.36 todo sends the owner there to read it), what sending waits for under it in the recorder's words
        {
            const bad = [];
            for (const c of [['offline', 'Нет интернета — отправлю, когда появится', false], ['hotspot', 'Хотспот не найден: Store › Wi-Fi › Поиск', true],
                ['notrouted', 'Интернет есть, но не для Cat Clusters — обновите его в Store', true], ['dns', 'Не нахожу сервер', true], ['clock', 'Жду точное время', false]]) {
                const w = await mk('paired, ' + c[0], (v) => { Object.assign(v.up, { state: c[0], paired: true }); });
                const s = await open(w, 'server');
                checkFrame(s, { view: 'server', state: 'paired, ' + c[0] });
                const pd = textOf(s, 'Привязан'), t = textOf(s, c[1]);
                if (!pd || pd.color === AMBER || !t || (t.color === AMBER) !== c[2] || !(t.y > pd.y)) bad.push(c[0] + ': ' + clip(s.all.join(' / '), 200));
            }
            ok(!bad.length, 'Сервер (OWN-3): paired and offline, the hotspot not found, not routed, the name not found, waiting for the time: «Привязан», the state under it (amber where it asks for something)', bad.join(' | '));
        }
        // ---- the pairing code (B3, 0.36: «Сервер»'s; «Самописец» shows «Сервер»'s line) ----
        {
            const w = await mk('pairing', (v) => { Object.assign(v.up, { state: 'pairing', code: '482193', paired: false }); });
            const s = await open(w, 'server');
            const code = textOf(s, '482 193');
            ok(code && code.size >= 44 && s.has(/^КОД ДЛЯ СЕРВЕРА$/) && s.has(/Откройте rec\.example\.ru на телефоне и нажмите «Принять» рядом с этим кодом/),
                'Сервер: pairing: «КОД ДЛЯ СЕРВЕРА», the code large as «482 193», «Откройте rec.example.ru на телефоне…»', code ? code.size + ' px' : clip(s.all.join(' / '), 300));
            const r = await open(w, 'p11');
            ok(r.keys.indexOf('rec:send') < 0 && r.has(/^ждёт подтверждения · код 482 193$/) && !textOf(r, '482 193'), T + ': pairing: «Отправить сейчас» can\'t be pressed; the row «Сервер» says «ждёт подтверждения · код 482 193», no code block', r.keys.join(' '));
            const r2 = await pressKey(w, r, 'rec:server');
            ok(r2.has(/^АДРЕС$/) && r2.has(/^КОД ДЛЯ СЕРВЕРА$/), T + ': the row «Сервер» opens «Сервер»', clip(r2.all.join(' / '), 200));
        }
        // ---- «Отправить сейчас» ----
        {
            const w = await mk('send', (v) => { v.up.state = 'sending'; });
            let s = await open(w, 'p11');
            const n = w.rec.calls.length;
            s = await pressKey(w, s, 'rec:send');
            ok(recCalls(w, n) === 'sendNow', T + ': «Отправить сейчас» calls rec.sendNow()', recCalls(w, n));
            const off = [];
            for (const st of ['none', 'noserver', 'offline', 'hotspot', 'notrouted', 'clock', 'pairing', 'refused']) {
                const w2 = await mk('send ' + st, (v) => { v.up.state = st; });
                const s2 = await open(w2, 'p11');
                if (s2.keys.indexOf('rec:send') >= 0 || !s2.has(/^Отправить сейчас$/)) off.push(st);
            }
            ok(!off.length, T + ': «Отправить сейчас» drawn but not pressable while none, noserver, offline, hotspot, notrouted, clock, pairing, refused', off.join(', '));
            const w3 = await mk('send nothing', (v) => { v.up.state = 'retry'; v.store.unsentSegs = 0; v.trip = null; });
            const s3 = await open(w3, 'p11');
            const w4 = await mk('send a trip', (v) => { v.up.state = 'idle'; v.store.unsentSegs = 0; v.rec = 'rec'; v.trip = { id: 'x', secs: 5 }; });
            const s4 = await open(w4, 'p11');
            ok(s3.keys.indexOf('rec:send') < 0 && s4.keys.indexOf('rec:send') >= 0, T + ': nothing unsent and no trip: not pressable; a trip open: pressable', s3.keys.join(' ') + ' / ' + s4.keys.join(' '));
        }
        // ---- refused: «Подключить заново» at once (R6: a new key, the same server, no typing); paired: asked first ----
        {
            const w = await mk('refused', (v) => { v.up.state = 'refused'; v.up.http = 401; });
            let s = await open(w, 'server');
            const i = s.keys.indexOf('srv:reconnect'), n = w.rec.calls.length;
            ok(i >= 0 && s.label(i) === 'Подключить заново' && primaryAt(s, 'srv:reconnect') && s.has(/^Сервер не принял машину$/) && !s.has(/задайте сервер заново/),
                'Сервер: refused: «Подключить заново» (primary), never «задайте сервер заново»', i >= 0 ? s.label(i) + (primaryAt(s, 'srv:reconnect') ? ' primary' : ' not primary') : s.keys.join(' '));
            if (i >= 0) s = await pressAt(w, s, i);
            await flush();
            ok(recCalls(w, n) === 'reconnect' && w.spells.length === 0 && !w.page.confirm, 'Сервер: refused: «Подключить заново» calls rec.reconnect() at once, no keyboard, no question', recCalls(w, n));
            const w2 = await mk('reconnect paired', (v) => { v.up.state = 'idle'; });
            let s2 = await open(w2, 'server');
            const n2 = w2.rec.calls.length, prim2 = primaryAt(s2, 'srv:reconnect');
            s2 = await pressKey(w2, s2, 'srv:reconnect');
            await flush();
            const asked = !!w2.page.confirm && s2.has(/^Подключить к серверу заново\?$/) && s2.has(/Машина получит новый ключ — подтвердите его код на сервере ещё раз\. До тех пор камер не будет\./);
            let none = recCalls(w2, n2);
            if (asked) {
                s2 = await pressKey(w2, s2, 'confirm:no');
                none = recCalls(w2, n2);
                s2 = await pressKey(w2, s2, 'srv:reconnect');
                s2 = await pressKey(w2, s2, 'confirm:yes');
                await flush();
            }
            ok(asked && !prim2 && none === '' && recCalls(w2, n2) === 'reconnect', 'Сервер: paired: «Подключить заново» (not primary) asks first («Подключить к серверу заново?»); «Отмена» nothing, the answer rec.reconnect()',
                none + ' | ' + recCalls(w2, n2) + (prim2 ? ' | primary' : ''));
        }
        // ---- the cameras hold a refusal (data/cams/refused, kept over restarts), the uploader idle and paired (its own
        // refusal only in memory, a while): «Сервер» says so in amber, «Подключить заново» primary and at once ----
        {
            const camsRefused = (cv) => {
                Object.assign(cv.data, { src: 'nokey', set: '', serial: null, built: '', rows: 0, countries: 0, ageDays: null });
                Object.assign(cv.dl, { state: 'refused', why: 'refused', canCheck: false });
                cv.pos.state = 'off';
            };
            const w = await mk('refused by the cameras', (v) => { Object.assign(v.up, { state: 'idle', paired: true }); v.store.unsentSegs = 0; }, { cams: camsRefused });
            const r = await open(w, 'p11');
            const row = r.keys.indexOf('rec:server'), rowT = row < 0 ? null : r.inTarget[row].find((t) => /^не принял машину$/.test(t.s));
            let s = await open(w, 'server');
            const link = textOf(s, /^Сервер не принял машину$/), prim = primaryAt(s, 'srv:reconnect');
            const i = s.keys.indexOf('srv:reconnect'), n = w.rec.calls.length;
            ok(rowT && rowT.color === AMBER && link && link.color === AMBER && !s.has(/^Привязан$/) && prim,
                'Сервер: the cameras hold a refusal, the uploader idle and paired: «не принял машину» in amber (Самописец\'s row «Сервер»), «Сервер не принял машину» in amber, «Подключить заново» primary',
                J({ row: rowT ? rowT.color : null, link: link ? link.color : null, paired: s.has(/^Привязан$/), prim }));
            if (i >= 0) s = await pressAt(w, s, i);
            await flush();
            ok(recCalls(w, n) === 'reconnect' && w.spells.length === 0 && !w.page.confirm, 'Сервер: the cameras\' refusal: «Подключить заново» calls rec.reconnect() at once, no question', recCalls(w, n));
        }
        // ---- «Стереть всё», asked first ----
        {
            const w = await mk('wipe');
            let s = await open(w, 'p11');
            const n = w.rec.calls.length;
            s = await pressKey(w, s, 'rec:wipe');
            ok(s.has(/^Стереть все поездки на флеше\?$/) && s.has(/^4,2 МБ, 3 поездки\. Что уже на сервере, там и останется\.$/) && s.keys.indexOf('confirm:yes') >= 0,
                T + ': «Стереть всё» asks «Стереть все поездки на флеше?» with «4,2 МБ, 3 поездки…»', clip(s.all.join(' / '), 300));
            s = await pressKey(w, s, 'confirm:no');
            ok(recCalls(w, n) === '', T + ': «Отмена» erases nothing', recCalls(w, n));
            s = await pressKey(w, s, 'rec:wipe');
            s = await pressKey(w, s, 'confirm:yes');
            await flush();
            s = await frame(w);
            ok(recCalls(w, n) === 'wipe' && s.keys.indexOf('rec:wipe') < 0 && s.has(/На флеше: 0,0 МБ · 0 поездок/), T + ': «Стереть» calls rec.wipe() once; then nothing to erase', recCalls(w, n));
        }
        // ---- what was lost: the main screen says so until he has read it; the button is there also with nothing stored ----
        {
            const w = await mk('lost', (v) => { Object.assign(v.store, { bytes: 0, trips: 0, segs: 0, unsentSegs: 0 }); lose(v, { room: { p: 7, t: 2 } }); });
            let s = await goMain(w);
            ok(s.has(/^Часть поездки потеряна: «Ещё» › «Самописец»$/), 'a loss: the main screen says it', clip(s.all.join(' / '), 300));
            s = await open(w, 'p11');
            const n = w.rec.calls.length, t = s.has(/^Стёрто без отправки, не было места: 7 частей, поездок: 2$/);
            ok(t && s.keys.indexOf('rec:wipe') < 0 && s.keys.indexOf('rec:read') >= 0, T + ': nothing stored, a loss to read: «Понятно» can be pressed, «Стереть всё» not', s.keys.join(' '));
            s = await pressKey(w, s, 'rec:read'); await flush(); s = await frame(w);
            ok(recCalls(w, n) === 'clearLost' && s.keys.indexOf('rec:read') < 0 && !s.has(/Стёрто/), T + ': «Понятно»: the line and its button are gone', recCalls(w, n));
            s = await goMain(w); ok(!s.has(/потеряна/), '... and the main screen\'s line too');
            w.rec.v.store.lost = { ends: [], end: { p: 1, t: 1 } }; s = await goMain(w); ok(s.has(/^Часть поездки потеряна/), '... the next loss brings it back');
        }
        // ---- «Отключить» asked first; the address row types a new one ----
        {
            const w = await mk('forget', (v) => { v.up.state = 'idle'; });
            let s = await open(w, 'server');
            const n = w.rec.calls.length;
            s = await pressKey(w, s, 'srv:forget');
            ok(s.has(/^Отключить от сервера rec\.example\.ru\?$/) && s.has(/Поездки останутся на флеше\. Камеры и отправка вернутся, когда снова зададите сервер и подтвердите код\./) && s.has(/^Отключить$/),
                'Сервер: «Отключить» asks «Отключить от сервера rec.example.ru?»', clip(s.all.slice(-8).join(' / '), 300));
            s = await pressKey(w, s, 'confirm:no');
            ok(recCalls(w, n) === '', 'Сервер: «Отмена» keeps the server', recCalls(w, n));
            s = await pressKey(w, s, 'srv:forget');
            s = await pressKey(w, s, 'confirm:yes');
            await flush();
            s = await frame(w);
            ok(recCalls(w, n) === 'forget' && s.has(/^не задан$/) && s.has(/^Сервер не задан$/) && s.keys.indexOf('srv:forget') < 0 && s.keys.indexOf('srv:reconnect') < 0,
                'Сервер: «Отключить» calls rec.forget(); the row says «не задан», no «Отключить» or «Подключить заново» to press', recCalls(w, n) + ' | ' + s.keys.join(' '));
            // the row with no server: the keyboard, then setHost
            w.spellAnswer = 'other.example.ru';
            s = await pressKey(w, s, 'srv:host');
            await flush(); s = await frame(w);
            ok(w.spells.length === 1 && recCalls(w, n) === 'forget, setHost other.example.ru', 'Сервер: with no server the row opens the keyboard; its text goes to rec.setHost()', recCalls(w, n));
            const w2 = await mk('another', (v) => { v.up.state = 'idle'; });
            w2.spellAnswer = 'third.example.ru';
            let s2 = await open(w2, 'server');
            const n2 = w2.rec.calls.length;
            s2 = await pressKey(w2, s2, 'srv:host');
            await flush(); s2 = await frame(w2);
            ok(w2.spells.length === 1 && recCalls(w2, n2) === 'setHost third.example.ru', 'Сервер: with an address the row opens the keyboard too (another address); its text goes to rec.setHost()', recCalls(w2, n2));
        }
        // ---- the keyboard's answers (design 8.3; ctx.spell scripted) ----
        const spellCases = [
            ['OK', 'Rec.Example.RU', 'setHost Rec.Example.RU', null, (s) => s.has(/^rec\.example\.ru$/) && s.has(/^Ждёт подтверждения на сервере$/)],
            ['left without typing', null, '', null],
            ['only spaces', '   ', '', null],
            ['the keyboard failed', new Error('the keyboard failed'), '', 'Клавиатура iDrive не открылась'],
            ['no keyboard in the kit', 'nokit', '', 'Клавиатура iDrive не открылась'],
            ['Cyrillic', 'сервер.рф', 'setHost сервер.рф', 'Наберите адрес латиницей'],
            ['not an address', 'my server', 'setHost my server', 'Это не похоже на адрес сайта'],
            ['plain http', 'http://rec.example.ru', 'setHost http://rec.example.ru', 'Нужен адрес с https'],
            ['setHost throws', 'throws', 'setHost throws', 'Отправка недоступна'],
            ['an unknown refusal', 'odd', 'setHost odd', 'Это не похоже на адрес сайта'],
        ];
        for (const c of spellCases) {
            const w = await mk('keyboard ' + c[0], (v) => { v.up.state = 'noserver'; v.up.host = null; });
            if (c[1] === 'nokit') { delete w.ctx.spell; w.missing.delete('ctx.spell'); }
            else w.spellAnswer = c[1];
            if (c[1] === 'throws') w.rec.setHost = (t) => { w.rec.calls.push(['setHost', t]); throw new Error('setHost broke'); };
            if (c[1] === 'odd') w.rec.setHost = (t) => { w.rec.calls.push(['setHost', t]); return Promise.resolve({ ok: false, why: 'constructor' }); };
            let s = await open(w, 'server');
            const n = w.rec.calls.length;
            s = await pressKey(w, s, 'srv:host');
            await flush(); await clock.tick(10);
            s = await frame(w);
            const msg = c[3] ? textOf(s, c[3]) : null;
            const okMsg = c[3] ? !!msg && msg.color === AMBER && !s.has(/Наберите один раз латиницей/) : s.has(/^Наберите один раз латиницей — только имя сайта, без паролей\.$/);
            ok(recCalls(w, n) === c[2] && okMsg && (!c[4] || c[4](s)) && (c[1] === 'nokit' || w.spells[0] === 'Адрес сервера'),
                'Сервер: keyboard ' + c[0] + ': ' + (c[2] || 'no setHost') + (c[3] ? ', «' + c[3] + '» amber' : ', no message'), recCalls(w, n) + ' | ' + J(w.spells) + ' | ' + clip(s.all.join(' / '), 200));
            checkFrame(s, { view: 'server', state: 'keyboard ' + c[0] });
        }
        // ---- parked only: moving, the address hidden, the row and the buttons do nothing ----
        {
            const w = await mk('moving', (v) => { v.up.state = 'idle'; });
            eng(w, 'cluster')._moving = () => true;
            let s = await open(w, 'server');
            const t = textOf(s, 'Только на стоянке');
            const n = w.rec.calls.length;
            const hidden = s.has(/^видно на стоянке$/) && s.joined.indexOf('rec.example.ru') < 0;
            s = await pressKey(w, s, 'srv:host');
            await flush(); s = await frame(w);
            ok(t && t.color === AMBER && hidden && !w.page.picker && !w.page.confirm && w.spells.length === 0 && recCalls(w, n) === '' && s.keys.indexOf('srv:forget') < 0 && s.keys.indexOf('srv:reconnect') < 0,
                'Сервер: moving: «Только на стоянке», the address not drawn («видно на стоянке»); the row opens nothing, «Отключить» and «Подключить заново» can\'t be pressed',
                (t ? t.color : 'no line') + ' | ' + hidden + ' | ' + J(w.spells) + ' | ' + recCalls(w, n) + ' | ' + s.keys.join(' '));
            const w2 = await mk('moving, no server', (v) => { v.up.state = 'noserver'; v.up.host = null; });
            eng(w2, 'hud')._moving = () => true;
            let s2 = await open(w2, 'server');
            s2 = await pressKey(w2, s2, 'srv:host');
            ok(w2.spells.length === 0, 'Сервер: moving (the HUD engine\'s speed), no server: no keyboard', J(w2.spells));
            // the question open, then the car moves: its answer does nothing
            const w3 = await mk('moving later', (v) => { v.up.state = 'idle'; });
            let s3 = await open(w3, 'server');
            const n3 = w3.rec.calls.length;
            s3 = await pressKey(w3, s3, 'srv:forget');
            eng(w3, 'cluster')._moving = () => true;
            s3 = await pressKey(w3, s3, 'confirm:yes');
            await flush();
            const afterForget = recCalls(w3, n3);
            // the same for «Подключить заново» (in a fresh world: the answer above must not have changed this one)
            const w5 = await mk('moving later, reconnect', (v) => { v.up.state = 'idle'; });
            let s5 = await open(w5, 'server');
            const n5 = w5.rec.calls.length;
            s5 = await pressKey(w5, s5, 'srv:reconnect');
            eng(w5, 'cluster')._moving = () => true;
            if (w5.page.confirm) s5 = await pressKey(w5, s5, 'confirm:yes');
            await flush();
            const calls = (afterForget + ', ' + recCalls(w5, n5)).split(', ');
            ok(calls.every((c) => /^pageOpen/.test(c) || c === ''), 'Сервер: a question open, then moving: «Отключить» and «Подключить заново» answered do nothing', afterForget + ' | ' + recCalls(w5, n5));
        }
        // ---- the switch ----
        {
            const w = await mk('switch', null, { values: {} });
            let s = await open(w, 'p11');
            s = await pressKey(w, s, 'set:recOn');
            const a = w.store.get('recOn');
            s = await pressKey(w, s, 'set:recOn');
            ok(a === true && w.store.get('recOn') === false, T + ': «Записывать поездки» writes recOn (the kit store) on and off', a + ' -> ' + w.store.get('recOn'));
        }
        // ---- rec.pageOpen: «Сервер»'s (B3, 0.36: the code is there); «Самописец» none; nothing written on open or leave ----
        {
            const w = await mk('page open');
            await goMain(w);
            const tree0 = treeOf(w.dir), writes0 = w.store.writes.length, n0 = w.rec.calls.length;
            await open(w, 'p11');
            const rec0 = recCalls(w, n0);
            const n = w.rec.calls.length;
            let s = await open(w, 'server');
            const opened = recCalls(w, n);
            s = await pressAt(w, s, 0);                     // ‹ Back
            const closed = recCalls(w, n);
            await open(w, 'server');
            await back(w);                                  // the controller pushed left
            const tree1 = treeOf(w.dir);
            ok(rec0 === '' && opened === 'pageOpen true' && closed === 'pageOpen true, pageOpen false' && recCalls(w, n) === 'pageOpen true, pageOpen false, pageOpen true, pageOpen false',
                'Сервер: opening the view calls rec.pageOpen(true), Back and the controller rec.pageOpen(false), nothing else; «Самописец» calls none', rec0 + ' | ' + recCalls(w, n));
            ok(tree0 === tree1 && w.store.writes.length === writes0, 'Сервер, ' + T + ': opening and leaving the views writes nothing (data folder, settings)', w.store.writes.slice(writes0).map((x) => x[0]).join(', ') || 'files changed');
            // a question over it is no leaving; the screen hidden and shown again with it on top: pageOpen(false / true)
            s = await open(w, 'server');
            const n2 = w.rec.calls.length;
            s = await pressKey(w, s, 'srv:forget');
            s = await pressKey(w, s, 'confirm:no');
            w.visFns.forEach((fn) => fn('MAIN', false));
            w.visFns.forEach((fn) => fn('MAIN', true));
            ok(recCalls(w, n2) === 'pageOpen false, pageOpen true', 'Сервер: a question over it is no leaving; the screen hidden / shown: pageOpen(false) / pageOpen(true)', recCalls(w, n2));
            await goMain(w);
            const n3 = w.rec.calls.length;
            w.visFns.forEach((fn) => fn('MAIN', false));
            ok(recCalls(w, n3) === '', T + ': the screen hidden on another view: no pageOpen', recCalls(w, n3));
            // the recorder's onChange redraws
            const k0 = w.kicks;
            w.rec.listeners.forEach((fn) => fn());
            ok(w.rec.listeners.length === 1 && w.kicks > k0, T + ': the page listens to rec.onChange() once and redraws', w.rec.listeners.length + ' listeners, kicks ' + (w.kicks - k0));
        }
        // ---- never the key or a position: drawn (every state, the developer details) or logged ----
        {
            const leaks = [];
            const look = (s, where) => s.all.forEach((x) => { if (x.indexOf(REC_KEY.slice(0, 12)) >= 0 || /55[.,]75|37[.,]62/.test(x)) leaks.push(where + ': "' + clip(x) + '"'); });
            for (const st of ['idle', 'pairing', 'refused', 'retry', 'dns']) {
                const w = await mk('canary ' + st, (v) => { v.up.state = st; v.up.code = st === 'pairing' ? '482193' : null; v.rec = 'rec'; v.trip = { id: 'x', secs: 9 }; });
                look(await open(w, 'p11'), st);
                look(await open(w, 'server'), st + ' server');
                look(await open(w, 'details'), st + ' details');
                look(await open(w, 'more'), st + ' more');
                w.logLines.forEach((x) => { if (x.indexOf(REC_KEY.slice(0, 12)) >= 0 || /55\.75|37\.62/.test(x)) leaks.push(st + ' log: ' + clip(x)); });
            }
            ok(!leaks.length, T + ': the key and the position a view carries are never drawn (view, «Сервер», More, developer details) nor logged', leaks.slice(0, 5).join('; '));
            const w = await mk('details');
            const d = await open(w, 'details');
            ok(d.has(/^Recorder: car-3f9a2c · on · rec off · up sending · q 2 sent - bad 7 lost 0 · 4\.2 of 32\.0 MiB · HTTP 201 · GPS ok$/) && !d.has(/rec\.example\.ru/),
                T + ': developer details: the recorder\'s line (car id, states, queue, cap, HTTP, GPS), not the server', clip(d.all.filter((x) => /Recorder/.test(x)).join(' / ')));
            const wt = await mk('details tls', (v) => { v.up.state = 'tls'; v.up.why = 'date'; v.up.http = null; });
            const dt = await open(wt, 'details');
            ok(dt.has(/ · up tls \(date\) · .* · HTTP - · /), T + ': developer details: the upload\'s why (tls date), no HTTP status as "-"', clip(dt.all.filter((x) => /Recorder/.test(x)).join(' / ')));
            // CAR1: the GPS watch breaker's state, for P1 (an init that never settled holds the one native queue)
            const wh = await mk('details hung', (v) => { v.watch = 'hung'; v.gps = 'unknown'; });
            const dh = await open(wh, 'details');
            const ws = await mk('details skipped', (v) => { v.watch = 'skipped'; v.gps = 'none'; });
            const ds = await open(ws, 'details');
            ok(dh.has(/ · GPS unknown · GPS watch hung: engine units, nav, warnings wait until a restart$/) && ds.has(/ · GPS none · GPS watch hung last run: not watched$/) && !d.has(/watch hung/),
                T + ': developer details: the GPS watch hung now, or last run (skipped); nothing when it settled', clip(dh.all.concat(ds.all).filter((x) => /Recorder/.test(x)).join(' / ')));
            const w0 = await mk('details, no recorder', null, { recorder: null });
            const d0 = await open(w0, 'details');
            ok(d0.has(/^Recorder: did not start \(see the log\)$/), T + ': developer details without a recorder: "did not start"', clip(d0.all.filter((x) => /Recorder/.test(x)).join(' / ')));
        }
        // ---- a recorder that throws: the page goes on (warned once, never an error) ----
        {
            const w = await mk('throws');
            w.rec.view = () => { throw new Error('view broke'); };
            w.rec.pageOpen = () => { throw new Error('pageOpen broke'); };
            const t = await recTile(w);
            const s = await open(w, 'p11');
            const sv = await open(w, 'server');
            await back(w);
            const warns = w.logLines.filter((x) => /(recorder|server) (view|pageOpen): .* broke/.test(x));
            ok(t && t.text === 'не запустился' && t.warn && s.has(/^Самописец не запустился$/) && sv.has(/^Отправка недоступна$/) && warns.length === 3 && warns.every((x) => /^W /.test(x)),
                T + ', Сервер: view() and pageOpen() throwing: «не запустился», «Отправка недоступна», the page goes on, each warned once (the recorder\'s view; «Сервер»\'s view and pageOpen)', J(t && t.text) + ' | ' + warns.join(' / '));
        }
        // ---- R3: page_recorder.js that does not load: the tile says so, the page goes on ----
        {
            const file = path.join(SHARED, 'page_recorder.js');
            const load0 = Module._load;
            Module._load = function (req, parent) {
                if (/page_recorder$/.test(req) && parent && parent.filename && path.dirname(parent.filename) === SHARED) throw new SyntaxError('Unexpected token (a broken page_recorder.js)');
                return load0.apply(this, arguments);
            };
            // page.js loaded afresh too: a page.js that required page_recorder.js at its top would fail to load here
            const pageFile = path.join(SHARED, 'page.js');
            const cached = require.cache[file], cachedPage = require.cache[pageFile];
            delete require.cache[file];
            delete require.cache[pageFile];
            let w = null;
            try {
                const np = problems.length;
                w = await mk('broken file');
                const t = await recTile(w);
                const d = await open(w, 'details');
                const logged = problems.splice(np).filter((x) => /page_recorder\.js did not load/.test(x));
                ok(t && t.text === 'не запустился' && t.warn && w.page && logged.length === 1 && d.has(/^Recorder: page_recorder\.js did not load/),
                    T + ': page_recorder.js that does not load: the tile «не запустился», the page and Checks go on, one error logged', J(t && { text: t.text, warn: t.warn }) + ' | ' + logged.length);
                if (t) {
                    const more = await open(w, 'more');
                    const s = await pressKey(w, more, 'tile:rec');
                    ok(s.sig === more.sig, T + ': that tile opens nothing (More stays)', s.keys.slice(0, 3).join(' '));
                }
            } finally {
                Module._load = load0;
                if (cached) require.cache[file] = cached;
                if (cachedPage) require.cache[pageFile] = cachedPage;
            }
        }
    } catch (e) { fail(T, e.stack.split('\n').slice(0, 3).join(' | ')); }
    clock.setWall(0);
}

/* ---------------- More > Demo: one demo at a time (the drive, demo_script.js; BMW's warnings, alerts_demo.js) ---------------- */

async function demoButtons() {
    for (const lang of ['ru', 'en']) {
        const T = lang + ' Демо';
        let w;
        try {
            w = await makeWorld({ name: lang + ' demo buttons', lang });
            await clock.tick(1100);
            const c = eng(w, 'cluster'), h = eng(w, 'hud');
            let s = await open(w, 'p9');
            if (!ok(s.keys.indexOf('demo:play') >= 0 && s.keys.indexOf('demo:alerts') >= 0, T + ': both buttons can be pressed', s.keys.join(' '))) continue;
            s = await pressKey(w, s, 'demo:play');
            const drive = c.demoPlaying() && h.demoPlaying();
            s = await pressKey(w, s, 'demo:alerts');
            ok(drive && c.alertsDemoPlaying() && !c.demoPlaying() && !h.demoPlaying(), T + ': "Show BMW warnings" stops the drive demo on both displays and starts on the cluster',
                J({ drive, alerts: c.alertsDemoPlaying(), c: c.demoPlaying(), h: h.demoPlaying() }));
            ok((s.tabs && s.tabs.badges || []).some((b) => b.text === (lang === 'ru' ? 'ДЕМО' : 'DEMO')), T + ': the header says DEMO while BMW\'s warnings play', J(s.tabs && s.tabs.badges));
            if (lang === 'ru') ok(s.has(/^Остановить показ$/) && s.has(/^1 из 10: Машина впереди: внимание$/) && s.has(/^Идёт на приборах · осталось 59 с$/), T + ': "Остановить показ", the step and the time left', clip(s.all.join(' / '), 200));
            await clock.tick(12000);
            s = await frame(w);
            if (lang === 'ru') ok(s.has(/^3 из 10: Пешеход впереди$/), T + ': the step moves on with the show', clip(s.all.join(' / '), 200));
            s = await pressKey(w, s, 'demo:play');
            ok(!c.alertsDemoPlaying() && c.demoPlaying() && h.demoPlaying(), T + ': "Play the demo" stops BMW\'s warnings and plays on both displays');
            s = await pressKey(w, s, 'demo:play');
            s = await pressKey(w, s, 'demo:alerts');
            const ph = w.page.status.phrase({});
            ok(ph.tone === 'demo' && typeof ph.run === 'function', T + ': the main screen\'s line says the warnings demo plays', J(ph.text));
            ph.run();
            ok(!c.alertsDemoPlaying() && !c.demoPlaying(), T + ': pressing that line stops it');
            // a BMW message is quicker than the finger: a button drawn as Stop is Stop, on the page and in that line (a trial's drive would go on)
            for (const how of ['demo:play', 'line']) {
                await pressKey(w, await frame(w), 'demo:play'); const f = await frame(w), ln = w.page.status.phrase({}), ran = c.demoPlaying() && h.demoPlaying();
                c.demo.stop('a real BMW warning, message 14'); h.demo.stop('a real BMW warning on the cluster, message 14');
                if (how === 'line') ln.run(); else await pressKey(w, f, how);
                ok(ran && !c.demoPlaying() && !h.demoPlaying() && c.demo.last === 'Stop pressed' && h.demo.last === 'Stop pressed', T + ': Stop pressed as a BMW message stops the drive (' + how + '): it counts as Stop', J([ran, c.demo.last, h.demo.last]));
            }
            // the car's own speed: the button goes grey and says why (hud.js alertsDemoBlocked, the real Car)
            c.demo.real.live.speed = 20;
            s = await frame(w);
            ok(s.keys.indexOf('demo:alerts') < 0 && (lang !== 'ru' || s.has(/Остановитесь, чтобы показать демо/)), T + ': at 20 km/h the button can\'t be pressed and says why');
            c.demo.real.live.speed = 0;
        } catch (e) { fail(T, e.stack.split('\n').slice(0, 3).join(' | ')); }
    }
}
const J = (x) => JSON.stringify(x);

/* ---------------- the run ---------------- */

/** UI6: what the docs say of the recorder's page is what the page draws (its tile's place, the flash line, pairing). */
async function recorderDocs() {
    const rd = (f) => { try { return fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch (e) { return ''; } };
    const ch = rd('CHANGELOG.md'), readme = rd('README.md'), app = rd('apps/cat_clusters/README.md'), pr = rd(path.join('shared', 'page_recorder.js'));
    const w = await makeWorld({ name: 'docs', lang: 'ru', values: { recOn: true } });
    const s = await open(w, 'more');
    const tiles = s.keys.filter((k) => /^tile:/.test(k));
    const n = tiles.indexOf('tile:rec') + 1, prev = tiles[n - 2];
    const nth = n + (n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th');
    ok(n > 0 && prev === 'tile:demo' && ch.indexOf('a new tile after «Демо» (the ' + nth + '; the grid is now full at ' + tiles.length + ')') > 0 &&
        pr.indexOf("More's " + nth + ' tile, after Demo') > 0 && !/\b12th tile\b|More's 12th/.test(ch + pr),
        'docs: «Самописец» is the ' + nth + ' of ' + tiles.length + ' tiles in More, after «Демо», as the CHANGELOG and page_recorder.js say (UI6)', tiles.join(' '));
    // 0.36: pairing is told in «Сервер»'s paragraph (the server's rows left «Самописец»); «ОТПРАВКА» points there
    const bullet = (/\*\*«Сервер» \(Server[^\n]*/.exec(app) || [''])[0], send = (/\*\*«ОТПРАВКА»\*\*[^\n]*/.exec(app) || [''])[0];
    const iOpen = bullet.indexOf('«Открыть сопряжение»'), iCode = bullet.indexOf('6-digit code'), iOk = bullet.indexOf('«Принять»');
    ok(/«На флеше: \d+,\d МБ · \d+ поезд/.test(app) && !/из 32/.test(app) && iOpen > 0 && iOpen < iCode && iCode < iOk && /«Сервер ›»/.test(send),
        'docs: the app README quotes the flash line as the page draws it and pairing in its order in «Сервер» (0.36): open pairing, then the code, then «Принять»; «ОТПРАВКА» points to «Сервер ›» (UI6)', [iOpen, iCode, iOk, /«Сервер ›»/.test(send)].join(' '));
    const recPart = readme.slice(readme.indexOf('## Trip recorder'), readme.indexOf('## Install'));
    ok(/public DNS/.test(recPart) && /publicDns/.test(recPart) && !/Nothing is sent anywhere else/.test(recPart),
        'docs: README names the one other thing that leaves the car (the server\'s name to public DNS, publicDns) (UI6)');
    const unchecked = (/\*\*Not yet checked on a car:\*\*[\s\S]*?\n {2}- \*\*/.exec(ch.slice(Math.max(0, ch.indexOf('**Cat Clusters 0.29.0')))) || [''])[0];   // 0.29.0's entry (0.33.0 has one of its own above it)
    ok(/machine id when the app can read it/.test(ch) && /\/etc\/machine-id/.test(unchecked), 'docs: the car id survives a wipe only if the app can read the machine id; the CHANGELOG lists that as not checked yet (UI6)');
    // 0.36: the docs' page pictures are page_check --png's (1600 x 569: the page as drawn), More's with its 12 tiles
    const shots = (readme + '\n' + app).split('\n').filter((l) => /page-more\.png/.test(l));
    const dims = ['page-more.png', 'page-main.png', 'page-main-ru.png'].map((f) => {
        try { const b = fs.readFileSync(path.join(ROOT, 'docs', 'images', f)); return b.readUInt32BE(16) + 'x' + b.readUInt32BE(20); } catch (e) { return f + ' ' + e.code; }
    });
    ok(shots.length === 2 && shots.every((l) => /0\.36\.0/.test(l) && !/0\.28\.0|Taken with/.test(l)) && dims.every((d) => d === '1600x569'),
        'docs: the More, main and Russian main pictures are page_check --png\'s of 0.36 (1600 x 569), More captioned 0.36.0 in both READMEs (UI6)', dims.join(' ') + ' | ' + shots.join(' | '));
    // 0.36: the developer guide names nothing 0.36 took away (the developer's checks, the HUD slot probe, the bench's switch for it)
    const devDoc = rd(path.join('docs', 'DEVELOPING.md'));
    const gone = ['page_checks.js', 'hud_probe.js', 'BENCH_HUD_PROBE', '«Проверки»', 'Нужно обновить Cluster renderer'].filter((x) => devDoc.indexOf(x) >= 0);
    ok(devDoc.length > 0 && !gone.length && devDoc.indexOf('shared/page_about.js') > 0 && devDoc.indexOf('shared/page_dev.js') > 0,
        'docs: docs/DEVELOPING.md names none of what 0.36 removed (page_checks.js, hud_probe.js, BENCH_HUD_PROBE, «Проверки») and names page_about.js and page_dev.js', gone.join(' | '));
    dispose(w);
}

/**
 * 0.29.1: the real waze.js on the cluster engine, fed Maps on cluster's status as it was on the owner's night of Dec 16
 * (the service restarted in the middle of the phone's stream: "Stream lost", the HUD map gone): the main screen and the
 * map's tile say it, the developer details add the HUD map's state, why and reason (waze-on-cluster 0.16.10); a status
 * without hud_why (0.16.9), without hud_state, and none at all.
 */
async function wazeHud() {
    const T = 'map: the phone\'s stream lost';
    const night = { state: 'idle', target: 'map', reason: 'Stream lost', hud: 1, hud_state: 'idle', hud_why: 'stream_lost',
        hud_reason: 'Stream lost: the stream arrives with nothing decoded since 00:18:22' };
    // the engines are never started here: no poll of the file, want() as _wazeWant would say it for Track
    const feed = (w, j) => { const c = eng(w, 'cluster'); c.waze._poll = () => {}; c.waze.want(true); c.waze._update(j ? c.waze.constructor._statusOf(j) : null); };
    const devLine = (d) => d.all.filter((x) => /^Waze: /.test(x)).join(' / ');
    for (const lang of ['ru', 'en']) {
        const w = await makeWorld({ name: lang + ' ' + T, lang, values: { c_mapInTheme: true } });
        feed(w, night);
        await clock.tick(1100);
        const s = await frame(w);
        const said = lang === 'ru' ? 'пропала карта телефона: переподключите телефон' : 'the phone\'s map is lost: reconnect the phone';
        const head = lang === 'ru' ? 'Всё работает, кроме карты: ' : 'Everything works except the map: ';
        ok(statusOf(s) === head + said && s.all.indexOf(said) >= 0, T + ' (' + lang + '): the main screen says it, and the map\'s tile', clip(statusOf(s)) + ' | ' + clip(s.all.filter((x) => /карт|map/i.test(x)).join(' / '), 200));
        if (lang !== 'ru') { dispose(w); continue; }
        let d = await open(w, 'details');
        ok(devLine(d) === 'Waze: the phone\'s map is lost: reconnect the phone · HUD map: idle stream_lost (Stream lost: the stream arrives with nothing decoded since 00:18:22)',
            T + ': developer details: "Waze: …" then the HUD map\'s state, why and reason', devLine(d));
        const cases = [
            [{ state: 'idle', target: 'map', hud_state: 'showing' }, 'Waze: Waiting for the map · HUD map: showing', 'a 0.16.9 status (hud_state only)'],
            [{ state: 'idle', target: 'map', hud_state: 'showing', hud_why: '', hud_reason: '' }, 'Waze: Waiting for the map · HUD map: showing', 'the HUD map shown (hud_why "")'],
            [{ state: 'idle', target: 'map', hud_state: 'off', hud_why: 'off', hud_reason: '' }, 'Waze: Waiting for the map · HUD map: off', 'the HUD map off (why = state said once)'],
            [{ state: 'idle', target: 'map', hud_state: 'starting', hud_why: 'slot_stock', hud_reason: 'the stock map holds the slot' }, 'Waze: Waiting for the map · HUD map: starting slot_stock (the stock map holds the slot)', 'the slot held by BMW'],
            [{ state: 'idle', target: 'map' }, 'Waze: Waiting for the map', 'a status without hud_state'],
            [null, 'Waze: Maps on cluster isn\'t running', 'no status file'],
        ];
        for (const k of cases) {
            feed(w, k[0]);
            await clock.tick(1100);
            d = await open(w, 'details');
            ok(devLine(d) === k[1], T + ': developer details, ' + k[2] + ': "' + k[1] + '"', devLine(d));
        }
        dispose(w);
    }
}

/**
 * 0.30.0: «Карта ночью» (0.36, B4: on «Карта», moved from «Ещё › Вид приборов»): only while the map is in the theme, right
 * under «Карта в теме», 100 % / 80 % / 60 % in a list, saved as c_mapNight; English «Map at night». «Вид приборов» keeps
 * none of the map's rows, only where its window is.
 */
async function mapNightRow() {
    const T = 'map at night';
    const item = APP_JSON.settings.find((x) => x.key === 'c_mapNight');
    ok(!!item && item.default === 100 && JSON.stringify(item.options.map((o) => o[0])) === '[100,80,60]' && PAGE_TEXT && PAGE_TEXT.RU['Map at night'] === 'Карта ночью',
        T + ': app.json c_mapNight 100 / 80 / 60 (100 by default), «Карта ночью» in page_text');
    let w = await makeWorld({ name: T + ' off', lang: 'ru', values: { c_mapInTheme: false } });
    let s = await open(w, 'map');
    ok(!s.has(/Карта ночью/) && s.keys.indexOf('set:mapNight') < 0, T + ': the map not in the themes: no «Карта ночью» on «Карта»', clip(s.all.join(' / '), 200));
    dispose(w);
    w = await makeWorld({ name: T, lang: 'ru', values: { c_mapInTheme: true } });
    s = await open(w, 'p3');
    ok(['set:mapInTheme', 'set:mapCluster', 'set:mapNight', 'open:map'].every((k) => s.keys.indexOf(k) < 0) && !s.has(/^Карта в теме$/) && !s.has(/^Карта ночью$/) && s.has(/Окно для карты есть в темах/),
        T + ': «Вид приборов» has no «Карта в теме», «Карта ночью» or «Карта ›» (0.36: «Карта»\'s alone), the themes with the window stay', clip(s.keys.join(' '), 200));
    mapState(w, { W: MW(), ps: MPS() });
    s = await open(w, 'map');
    checkFrame(s, { view: 'map', state: 'map at night' });
    const i = s.keys.indexOf('set:mapNight'), m = s.keys.indexOf('set:mapHud');
    ok(i >= 0 && s.label(i).indexOf('Карта ночью') >= 0 && s.label(i).indexOf('100 %') >= 0 && m >= 0 && s.targets[i].y > s.targets[m].y && Math.abs(s.targets[i].x - s.targets[m].x) < 2,
        T + ': the map in the themes: «Карта ночью · 100 %» under «Показывать на HUD», in «Карта»\'s left column', i >= 0 ? s.label(i) : clip(s.keys.join(' '), 200));
    s = await pressKey(w, s, 'set:mapNight');
    const picks = s.keys.filter((k) => /^pick:\d/.test(k));
    ok(w.page.picker && picks.join(' ') === 'pick:100 pick:80 pick:60' && s.has(/^100 %$/) && s.has(/^80 %$/) && s.has(/^60 %$/), T + ': a list of 100 %, 80 %, 60 %', picks.join(' '));
    s = await pressKey(w, s, 'pick:80');
    const j = s.keys.indexOf('set:mapNight');
    ok(w.store.get('c_mapNight') === 80 && j >= 0 && s.label(j).indexOf('80 %') >= 0 && !w.page.picker, T + ': 80 % picked: saved as c_mapNight 80, the row says it', String(w.store.get('c_mapNight')));
    dispose(w);
    w = await makeWorld({ name: T + ' en', lang: 'en', values: { c_mapInTheme: true, c_mapNight: 60 } });
    s = await open(w, 'map');
    checkFrame(s, { view: 'map', state: 'map at night' });
    const k = s.keys.indexOf('set:mapNight');
    ok(k >= 0 && /Map at night/.test(s.label(k)) && /60 %/.test(s.label(k)), T + ' (en): «Map at night · 60 %»', k >= 0 ? s.label(k) : '');
    dispose(w);
}

/* ---------------- 0.32: «Карта» and «Карта › Ещё» (page_map.js on shared/woc_ctl.js) ---------------- */

/**
 * Puts Maps on cluster's state into a world's woc_ctl.js as its sockets would have brought it: o.W the render's status
 * (waze.js's file, and its socket's last line while ours: o.owner, default true with a W), o.busy (the old app holds the
 * render's socket), o.ps patchd's status (its socket held), o.M the activation marker, o.installed, o.kmh the car's own
 * speed now (o.stillMs standing that long), o.lever, o.rs / o.msg (an answer). No socket is opened here (map_check.js
 * drives the real ones): what is sent goes to w.mapSent.
 */
function mapState(w, o) {
    const wc = w.woc;
    if (!wc) return;
    const WocCtl = require(path.join(SHARED, 'woc_ctl.js'));
    const now = () => { const t = process.hrtime(); return t[0] * 1000 + t[1] / 1e6; };
    wc._apply = () => {};
    w.mapSent = w.mapSent || [];
    const sock = (which) => ({ write: (d) => { String(d).split('\n').filter(Boolean).forEach((l) => w.mapSent.push(which + ' ' + l)); return true; }, end() {}, destroy() {} });
    const c = eng(w, 'cluster');
    if (o.W !== undefined && c && c.waze) { c.waze.st = o.W ? WocCtl.statusOf(o.W) : null; c.waze.stAt = now(); }
    if (o.W && o.owner !== false && !o.busy) { wc.ctl.sock = sock('ctl'); wc.ctl.owner = true; wc.ctl.st = WocCtl.statusOf(o.W); wc.ctl.stAt = now(); }
    if (o.busy) { wc.ctl.sock = null; wc.ctl.owner = false; wc.ctl.busy = true; }
    if (o.ps) { wc.pt.sock = sock('patch'); wc.pt.kind = 'hold'; wc.ps = o.ps; wc.psAt = now(); }
    wc.files = { at: Infinity, reading: false, marker: o.M || null, installed: o.installed !== false };
    if (o.kmh !== undefined) wc.spd = { sub: null, starting: false, v: o.kmh, at: now(), still: o.kmh < 1 ? now() - (o.stillMs || 10000) : 0, n: 1 };
    if (o.lever !== undefined) w.engines.forEach((e) => { if (e.hud && e.hud.demo && e.hud.demo.real) e.hud.demo.real.live.stage = o.lever; });
    if (o.rs) wc.rs = o.rs;
    if (o.msg) wc.msg = o.msg;
}
// the render's and patchd's statuses the map views are drawn in
const MW = (o) => Object.assign({ ev: 'status', state: 'showing', target: 'map', hosted: 1, reason: '', cluster: 1, hud: 1, hud_state: 'showing', hud_why: '', hud_reason: '',
    hud_width_pct: 57, hud_max_pct: 100, hud_x: 0, hud_y: 0, hud_width_asked: 0, hud_x_asked: 0, hud_y_asked: 0, hud_keep_shown: 0, hud_turn_card: 1, hud_card: 'on',
    hide_bmw_guidance: 0 }, o || {});
const MIRROR = (o) => Object.assign({ source: 'mirror', mirror: 'carplay', mirror_state: 'showing', mirror_why: '', mirror_screen: 'carplay', mirror_crop: 'map', mirror_crop_now: 'route',
    mirror_zoom: 1, mirror_dx: 0, mirror_dy: -2, mirror_fps: 10, mirror_rate: 9.8 }, o || {});
const MPS = (o) => Object.assign({ ev: 'status', state: 'patched', panel: 'high', mode: 'avb', res: '1088x480', safe: null, mapurl: 'patched', view: 'map', view_applied: 'map',
    removable: true, busy: null, restart: { state: 'idle' }, aa: { state: 'original' }, wifi: { band: '5', iface: 'p2p0', freq: 5745 }, own_settings: false,
    carplay_restart: { possible: true, state: 'idle', left: 5 } }, o || {});
const LOST = { state: 'idle', reason: 'Stream lost', hud_state: 'idle', hud_why: 'stream_lost', hud_reason: 'Stream lost: the stream arrives with nothing decoded since 00:18:22' };

async function mapViews(lang) {
    const R = lang === 'ru';
    const S = [
        { state: 'all well, the HUD on', o: { W: MW(), ps: MPS(), kmh: 0 }, expect: R && [/^в теме Track и на HUD$/, /^HUD: показана$/, /^Размер$/, /стандартный \(57 %\)/, /^Положение$/, /Стрелка манёвра на HUD/, /Поверх окон BMW/] },
        { state: 'the HUD map moved and sized', o: { W: MW({ hud_width_pct: 70, hud_width_asked: 70, hud_x: 30, hud_y: -20, hud_x_asked: 30, hud_y_asked: -20, hud_keep_shown: 1 }), ps: MPS() }, expect: R && [/^70 %$/] },
        { state: 'the copy and the HUD', o: { W: MW(MIRROR()), ps: MPS() }, expect: R && [/^HUD$/, /^Копия$/, /В окне темы/] , tab: 'tab:copy', expectTab: R && [/Копия: идёт, 10 к\/с/, /^Обрезка$/, /Только карта \(авто\)/, /^Крупнее$/, /^Мельче$/, /Масштаб 1, сдвиг 0, -2/, /^По центру$/],
            // L-6: one «Сбросить» on the copy's tab (the zoom's); the shift's own is «По центру», as the HUD map's place
            tabCheck: (s) => s.all.filter((x) => x === 'Сбросить').length === 1 || 'two «Сбросить» on the copy\'s tab' },
        { state: 'the copy alone, failed', o: { W: MW(Object.assign(MIRROR({ mirror_state: 'failed', mirror_why: 'no_frames' }), { hud: 0, hud_why: 'off' })), ps: MPS() }, expect: R && [/Копия: не работает: кадры не приходят/] },
        { state: 'the copy, an unknown why', o: { W: MW(Object.assign(MIRROR({ mirror_state: 'retrying', mirror_why: 'brand_new' }), { hud: 0, hud_why: 'off' })), ps: MPS() }, expect: R && [/brand_new/], rawOnMap: true,
            expectRaw: [/^brand_new$/] },
        { state: 'the HUD map lost, restart possible', o: { W: MW(LOST), ps: MPS(), kmh: 0 }, expect: R && [/пропала карта телефона: «Вернуть карту на HUD» или переподключите телефон/, /^Вернуть карту на HUD$/], key: 'restore' },
        { state: 'the cluster map lost', o: { W: MW({ state: 'idle', reason: 'Stream lost: the decoder gave up', hud: 0, hud_why: 'off' }), ps: MPS(), kmh: 0 }, expect: R && [/^Вернуть карту$/], key: 'restore' },
        { state: 'the HUD map lost, woc 0.16.10', o: { W: MW(LOST), ps: MPS({ carplay_restart: undefined }) }, expect: R && [/Обновите движок карты или переподключите телефон/], nokey: 'restore' },
        // O-7: «стоим»'s reasons, each in its own words
        { state: 'the HUD map lost, moving', o: { W: MW(LOST), ps: MPS(), kmh: 30 }, expect: R && [/^машина едет$/], nokey: 'restore' },
        { state: 'the HUD map lost, lever in D', o: { W: MW(LOST), ps: MPS(), kmh: 0, lever: 'D' }, expect: R && [/^рычаг не в P$/], nokey: 'restore' },
        { state: 'the HUD map lost, no speed', o: { W: MW(LOST), ps: MPS() }, expect: R && [/^нет скорости машины$/], nokey: 'restore' },
        { state: 'the HUD map lost, a restart refused (limit)', o: { W: MW(LOST), ps: MPS(), kmh: 0, rs: { phase: 'failed', code: 'limit', reason: 'restarted 40 s ago; possible again in 80 s', possibleAt: 0 } },
            pre: (w) => { w.woc.rs.possibleAt = Date.now() + 80000; }, expect: R && [/можно снова через 80 с/], nokey: 'restore', expectRaw: [/^restarted 40 s ago; possible again in 80 s$/] },
        // O-5: patchd cannot restart CarPlay until iDrive restarts: no button, no button named, one wording in both views
        { state: 'the HUD map lost, the restart not possible', o: { W: MW(LOST), ps: MPS({ carplay_restart: { possible: false, blocked: 'the test says the restart entry is not loaded this boot', state: 'idle', left: 5 } }), kmh: 0 },
            expect: R && [/^пропала карта телефона: переподключите телефон$/, /^Перезапуск CarPlay: до перезапуска iDrive нельзя$/], noexpect: [/^Вернуть карту на HUD$/, /больше нельзя/], nokey: 'restore',
            expectMore: R && [/^Перезапуск CarPlay: до перезапуска iDrive нельзя$/], expectRaw: [/the test says the restart entry is not loaded this boot/] },
        // L-4: refused with nothing newer from patchd: the button off under the refusal
        { state: 'the HUD map lost, refused: not armed', o: { W: MW(LOST), ps: MPS(), kmh: 0, rs: { phase: 'failed', code: 'not-armed', reason: 'the next CarPlay start would come without the map (the test\'s words)', at: 0 } },
            pre: (w) => { w.woc.rs.at = w.woc.psAt + 1; }, expect: R && [/^после перезапуска карты не будет: перезапустите iDrive$/], nokey: 'restore' },
        // L-1: patchd's reason longer than its room: cut with «…», never silently
        { state: 'the HUD map lost, refused: boot limit, a long reason', o: { W: MW(LOST), ps: MPS(), kmh: 0, rs: { phase: 'failed', code: 'boot-limit', at: 0,
            reason: 'five CarPlay restarts were used since the head unit started; the next one only after a real head-unit start, which switching the car off does not give, as the test says at length here' } },
            rawWhole: 'five CarPlay restarts were used since the head unit started; the next one only after a real head-unit start, which switching the car off does not give, as the test says at length here' },
        { state: 'the HUD map lost, restarting', o: { W: MW(LOST), ps: MPS({ busy: 'carplay-restart', carplay_restart: { possible: true, state: 'restarting', left: 4 } }), kmh: 0, rs: { phase: 'restarting' } }, expect: R && [/Перезапускаю CarPlay…/] },
        { state: 'the map back', o: { W: MW(), ps: MPS(), kmh: 0, rs: { phase: 'back' } }, expect: R && [/Карта вернулась/] },
        { state: 'the map not back', o: { W: MW(LOST), ps: MPS({ carplay_restart: { possible: true, state: 'done', left: 4, possibleAt: 0 } }), kmh: 0, rs: { phase: 'notBack' } }, expect: R && [/Карта не вернулась: выключите и включите машину/] },
        { state: 'the old app holds the render', o: { W: MW(), ps: MPS(), busy: true }, expect: R && [/Открыты «Карты на приборах»: закройте их, чтобы менять здесь/], nokey: 'set:mapHud', key: 'set:mapCluster' },
        { state: 'own driver settings', o: { W: MW(), ps: MPS({ own_settings: true }) }, expect: R && [/Свои настройки водителей включены в «Картах на приборах»: меняйте там/], nokey: 'set:mapHud', key: 'set:mapCluster' },
        { state: 'a refused save', o: { W: MW(), ps: MPS(), msg: { kind: 'refused', cmd: 'hud-size', reason: 'width out of range: 7 %' } }, expect: R && [/движок карты не сохранил это/],
            expectRaw: [/^width out of range: 7 %$/] },
        { state: 'no patchd', o: { W: MW() }, expect: R && [/нет связи с движком карты/], nokey: 'set:mapHud' },
        { state: 'not running', o: { W: null }, expect: R && [/^не запущена$/] },
        // L-5: the status line says the same as the card: not installed, not «не запущены»
        { state: 'not installed', o: { W: null, installed: false }, expect: R && [/^движок карты не установлен: обновите приложение в Store$/], main: R && [/^Всё работает, кроме карты: движок карты не установлен$/] },
        { state: 'not supported', o: { W: MW({ state: 'unsupported', cluster: 0, hud: 0 }) }, expect: R && [/эта машина не поддерживается/] },
        { state: 'a change waits, parked', o: { W: MW(), ps: MPS({ state: 'unknown', reason: 'carplay runs the original binary until the next head-unit start', pending: 'apply', carplay: 'deferred' }), kmh: 0 },
            expect: R && [/перезапустите iDrive, чтобы закончить/, /^Перезапустить iDrive$/], key: 'reboot' },
        { state: 'a change waits, possible later', o: { W: MW(), ps: MPS({ pending: 'apply', restart: { state: 'failed', code: 'refused', reason: 'nsm refused', possibleAt: 0 } }), kmh: 0 },
            pre: (w) => { w.woc.ps.restart.possibleAt = Date.now() + 5 * 60000; }, expect: R && [/можно снова через 5 мин/], nokey: 'reboot', expectRaw: [/^nsm refused$/] },
        { state: 'the marker of this boot, moving', o: { W: MW(), ps: MPS(), M: { action: 'apply', reason: 'x' }, kmh: 40 }, expect: R && [/перезапустите iDrive, чтобы закончить/, /^машина едет$/], nokey: 'reboot' },
        // K-2 / O-4: turning the patch on or off restarts CarPlay where patchd can: a question, parked only
        { state: 'the map off in CarPlay', o: { W: MW({ state: 'idle', hud_why: 'no_phone_stream' }), ps: MPS({ state: 'original', removable: false }), kmh: 0 }, expect: R && [/нужно включить карту/, /^Включить карту$/], key: 'apply',
            press: 'apply', expectPress: R && [/^Включить карту\?$/, /CarPlay сразу перезапустится, где это можно: экран погаснет на 15-20 секунд, телефон подключится сам\./, /Только на стоянке, рычаг в P\./] },
        { state: 'the map out of date', o: { W: MW(), ps: MPS({ mode: 'fifo' }), kmh: 0 }, expect: R && [/нужно обновить карту/, /^Обновить карту$/], key: 'apply', press: 'apply', expectPress: R && [/^Обновить карту\?$/] },
        { state: 'the map out of date, moving', o: { W: MW(), ps: MPS({ mapurl: 'outdated' }), kmh: 40 }, expect: R && [/нужно обновить карту/, /^Обновить карту$/, /^машина едет$/], nokey: 'apply',
            expectMore: R && [/^Выключить карту$/, /^машина едет$/], nokeyMore: 'revert' },
        { state: 'the map turned off, parked', o: { W: MW(), ps: MPS(), kmh: 0 }, morePress: 'revert',
            expectMorePress: R && [/^Выключить карту на приборах\?$/, /CarPlay сразу перезапустится, где это можно/, /Если идёт звонок через CarPlay/] },
        { state: 'recovered', o: { W: MW({ state: 'idle', hud_why: 'no_phone_stream' }), ps: MPS({ state: 'original', recovered: 3, removable: false }), kmh: 0 }, key: 'apply', press: 'apply', expectPress: R && [/Включить карту снова\?/, /iDrive перезапускался с этим патчем, и он был снят сам\./, /CarPlay сразу перезапустится/] },
        // L-3: patchd's operation on the CarPlay patch said by what it does
        { state: 'busy carplay, reverting', o: { W: MW(), ps: MPS({ busy: 'carplay', reason: 'reverting' }) }, expect: R && [/^Выключаю карту…$/], noexpect: [/^Включаю карту…$/] },
        { state: 'busy carplay, applying', o: { W: MW(), ps: MPS({ busy: 'carplay', reason: 'applying' }) }, expect: R && [/^Включаю карту…$/] },
        { state: 'busy carplay, no reason', o: { W: MW(), ps: MPS({ busy: 'carplay', state: 'busy' }) }, expect: R && [/^Идёт операция…$/] },
        // L-2: crowded states: nothing below the page (check 5), the actions kept
        { state: 'crowded: own settings refused, stale, the copy, the cluster map lost', o: { W: MW(Object.assign(MIRROR({ mirror: 'off', mirror_state: 'idle' }), { state: 'idle', reason: 'Stream lost: the decoder gave up', hud: 0, hud_why: 'off' })),
            ps: MPS({ mapurl: 'outdated' }), kmh: 0, msg: { kind: 'own', cmd: 'hud', reason: 'a driver has map settings of his own in Maps on cluster, as the test says here at some length' } }, key: 'apply' },
        { state: 'crowded: stale, the copy, lost, a refused restart and a refused save', o: { W: MW(Object.assign(MIRROR(), { state: 'idle', reason: 'Stream lost: the decoder gave up', hud: 0, hud_why: 'off' })),
            ps: MPS({ mode: 'fifo' }), kmh: 0, rs: { phase: 'failed', code: 'not-patched', at: 0, reason: 'the map patch is not in CarPlay now, the test says: apply it first and try again later' },
            msg: { kind: 'refused', cmd: 'hud', reason: 'the test\'s refusal of a save, long enough to need two lines in the column here' } }, key: 'apply' },
        { state: 'crowded: deferred, the copy, lost, refused: not armed, the head-unit restart failed', o: { W: MW(Object.assign(MIRROR(), { state: 'idle', reason: 'Stream lost: the decoder gave up', hud: 0, hud_why: 'off' })),
            ps: MPS({ carplay: 'deferred', restart: { state: 'failed', code: 'refused', reason: 'the head unit refused the restart, the test says, while something else ran there' } }), kmh: 0,
            rs: { phase: 'failed', code: 'not-armed', at: 0, reason: 'the next CarPlay start would come without the map (the test\'s words)' } }, key: 'reboot' },
        { state: 'built in', o: { W: MW({ cluster: 0, hud: 0 }), ps: MPS({ state: 'original', conflict: 'built in on this cluster (ID7 HIGH)' }) }, expect: R && [/карта уже встроена в приборку/], nokey: 'apply' },
        { state: 'off everywhere', o: { W: MW({ state: 'idle', cluster: 0, hud: 0, hud_why: 'off' }), ps: MPS() }, expect: R && [/^выключена$/, /^Показывать на приборах$/, /^Нет$/], key: 'set:mapCluster' },
        { state: 'frozen', o: { W: MW({ state: 'frozen', hud_why: 'frozen' }), ps: MPS() }, expect: R && [/картинка застыла: переподключите телефон/] },
        // L-6: «HUD» said once
        { state: 'HUD: BMW has it', o: { W: MW({ hud_why: 'slot_stock' }), ps: MPS() }, expect: R && [/^в теме Track · на HUD: сейчас у BMW$/, /^HUD: сейчас у BMW$/] },
        { state: 'HUD shared', o: { W: MW({ hud_why: 'shared', hud_others: 'Cat Clusters' }), ps: MPS() }, expect: R && [/^HUD: показана вместе с Cat Clusters$/] },
        // 0.38: BMW's cluster has it only while no theme of ours is up; under one the card says what the theme's window does
        { state: 'not hosted', values: { c_hudLayout: 'off' }, o: { W: MW({ hosted: 0, hud: 0, hud_why: 'off' }), ps: MPS() }, expect: R && [/^на приборке BMW$/] },
        { state: 'not hosted, under a theme', o: { W: MW({ hosted: 0, hud: 0, hud_why: 'off' }), ps: MPS() }, noexpect: R && [/^на приборке BMW$/] },
        { state: 'no map from the phone', o: { W: MW({ state: 'idle', hud: 0, hud_why: 'off' }), ps: MPS() }, expect: R && [/нет карты от телефона: включите навигацию в CarPlay/] },
        { state: 'the restart asked', o: { W: MW(LOST), ps: MPS(), kmh: 0 }, key: 'restore', press: 'restore', expectPress: R && [/^Перезапустить CarPlay\?$/, /Экран CarPlay погаснет на 15-20 секунд, телефон подключится сам\./,
            /Если идёт звонок через CarPlay, звук уйдёт из машины или звонок прервётся\./, /Только на стоянке, рычаг в P\./, /^Перезапустить$/, /^Отмена$/], yes: true, expectYes: R && [/Спрашиваю…/] },
    ];
    const FAILING = ['views', 'size', 'glyph', 'latin', 'cut', 'target', 'main', 'back', 'cyrillic', 'chips', 'literal', 'words'];
    const found = () => Array.from(issues.values()).filter((x) => FAILING.indexOf(x.check) >= 0).length;
    const before = found();
    let drawn = 0, sentEarly = 0;
    for (const st of S) {
        const w = await makeWorld({ name: lang + ' map ' + st.state, lang, values: Object.assign({ c_mapInTheme: true, c_hudLayout: 'track', c_byMode: false }, st.values) });
        try {
            mapState(w, st.o);
            if (st.pre) st.pre(w);
            await clock.tick(200);
            const where = lang + ' map [' + st.state + ']';
            if (st.main) {
                const m0 = await frame(w);
                st.main.forEach((re) => { if (!re.test(statusOf(m0))) issue('words', where + ' main', 'the status line is not ' + re + ' (' + clip(statusOf(m0), 200) + ')'); });
            }
            let s = await open(w, 'map');
            drawn++;
            checkFrame(s, { view: 'map', state: st.state });
            (st.expect || []).forEach((re) => { if (!s.has(re)) issue('words', where, 'no ' + re + ' (' + clip(s.all.join(' / '), 300) + ')'); });
            (st.noexpect || []).forEach((re) => { if (s.has(re)) issue('words', where, 'a line ' + re + ' (it should not be there)'); });
            // 0.36 (A7): «Карта» says only our words; the reasons as they came are in «Подробнее» (a code we have no word for aside)
            if (!st.rawOnMap && (w.page._mapRaw || []).length) issue('words', where, 'a reason as it came on «Карта» (0.36: in «Подробнее»): ' + clip(w.page._mapRaw.join(' | '), 200));
            if (st.key && s.keys.indexOf(st.key) < 0) issue('words', where, 'no target ' + st.key + ' (' + s.keys.join(' ') + ')');
            if (st.nokey && s.keys.indexOf(st.nokey) >= 0) issue('words', where, 'a target ' + st.nokey + ' (it should not take a press here)');
            if (s.targets.length > 30) issue('target', where, s.targets.length + ' targets');
            if (st.tab) {
                s = await pressKey(w, s, st.tab);
                checkFrame(s, { view: 'map', state: st.state + ' ' + st.tab });
                (st.expectTab || []).forEach((re) => { if (!s.has(re)) issue('words', where + ' ' + st.tab, 'no ' + re + ' (' + clip(s.all.join(' / '), 300) + ')'); });
                const tc = st.tabCheck && R ? st.tabCheck(s) : true;
                if (tc !== true) issue('words', where + ' ' + st.tab, String(tc));
            }
            if (st.press) {
                const n = w.mapSent.length;
                s = await pressKey(w, s, st.press);
                checkFrame(s, { view: 'map', state: st.state + ' (asked)' });
                (st.expectPress || []).forEach((re) => { if (!s.has(re)) issue('words', where + ' asked', 'no ' + re + ' (' + clip(s.all.join(' / '), 300) + ')'); });
                if (w.mapSent.length !== n) { sentEarly++; issue('words', where + ' asked', 'sent before the answer: ' + w.mapSent.slice(n).join(' | ')); }
                if (st.yes) {
                    s = await pressKey(w, s, 'confirm:yes');
                    checkFrame(s, { view: 'map', state: st.state + ' (yes)' });
                    (st.expectYes || []).forEach((re) => { if (!s.has(re)) issue('words', where + ' yes', 'no ' + re + ' (' + clip(s.all.join(' / '), 300) + ')'); });
                }
            }
            s = await open(w, 'mapMore');
            checkFrame(s, { view: 'mapMore', state: st.state });
            (st.expectMore || []).forEach((re) => { if (!s.has(re)) issue('words', where + ' more', 'no ' + re + ' (' + clip(s.all.join(' / '), 300) + ')'); });
            if (st.nokeyMore && s.keys.indexOf(st.nokeyMore) >= 0) issue('words', where + ' more', 'a target ' + st.nokeyMore + ' (it should not take a press here)');
            if (!(w.page._mapRaw || []).every((x) => /^http:/.test(x))) issue('words', where + ' more', 'a reason as it came on «Карта › Ещё» (0.36: in «Подробнее»): ' + clip(w.page._mapRaw.join(' | '), 200));
            if (st.morePress) {
                const n = w.mapSent.length;
                if (s.keys.indexOf(st.morePress) < 0) issue('words', where + ' more', 'no target ' + st.morePress);
                else {
                    s = await pressKey(w, s, st.morePress);
                    checkFrame(s, { view: 'mapMore', state: st.state + ' (asked)' });
                    (st.expectMorePress || []).forEach((re) => { if (!s.has(re)) issue('words', where + ' more asked', 'no ' + re + ' (' + clip(s.all.join(' / '), 300) + ')'); });
                    if (w.mapSent.length !== n) { sentEarly++; issue('words', where + ' more asked', 'sent before the answer: ' + w.mapSent.slice(n).join(' | ')); }
                }
            }
            // 0.36 (A7): «Карта › Подробнее»: every reason as it came, whole or cut with «…», never silently
            if (!st.morePress) {
                s = await open(w, 'mapRaw');
                checkFrame(s, { view: 'mapRaw', state: st.state });
                const raw = (w.page._mapRaw || []).slice();
                (st.expectRaw || []).forEach((re) => { if (!raw.some((x) => re.test(x))) issue('words', where + ' details', 'no ' + re + ' (' + clip(raw.join(' | '), 300) + ')'); });
                if (st.rawWhole) {
                    const whole = raw.join(' ').indexOf(st.rawWhole) >= 0, marked = raw.some((x) => /…$/.test(x));
                    if (!whole && !marked) issue('words', where + ' details', 'patchd\'s reason cut with no «…»: ' + clip(raw.join(' | '), 200));
                }
            }
        } catch (e) { issue('views', lang + ' map ' + st.state, e.message.split('\n')[0]); }
        dispose(w);
    }
    ok(drawn === S.length, lang + ' 0.32 «Карта», «Карта › Ещё» and (0.36) «Подробнее»: drawn in ' + drawn + ' of ' + S.length + ' states (their checks with the views above)', String(drawn));
    ok(!sentEarly, lang + ' 0.32 «Карта»: a question first, nothing sent before its answer', String(sentEarly));
    ok(found() === before, lang + ' 0.32 «Карта»: every state\'s own words where C.6 puts them, and nothing cut, Latin or out of place', (found() - before) + ' new findings, listed with the checks below');
}

/* ---------------- 0.31.0: the developer details' two tabs, «Сигналы» (the signal probe, shared/sig_probe.js) ---------------- */

/**
 * A stand-in signal probe as the page sees it (sig_probe.js rows(), newState(), diag(), retry(), retried(), onChange):
 * rows in SigProbe.ROWS' order with the given states and values; each row also carries what a careless probe might
 * (a made-up position, the recorder's key): never drawn.
 */
function fakeSigProbe(o) {
    o = o || {};
    let SP = null;
    try { SP = require(path.join(SHARED, 'sig_probe.js')); } catch (e) { SP = null; }
    const keys = SP ? SP.ROWS.map((r) => r.key) : [];
    const sig = {
        retries: 0, listeners: [], ns: Object.assign({ Light: 'ok', VSM: 'absent' }, o.ns || {}), done: false,
        rows() {
            return keys.map((k, i) => {
                const st = (o.states || {})[k] || 'data';
                const last = st === 'data' ? ((o.last || {})[k] || 'v' + i + ' 0.000123') : null;
                const n = sig.counts && sig.counts[k] !== undefined ? sig.counts[k] : st === 'data' ? 10 + i : 0;
                return { key: k, label: k, n, last, state: st, pos: { lat: REC_LAT, lon: REC_LON }, key2: REC_KEY };
            });
        },
        newState() { return Object.assign({}, sig.ns); },
        diag() { return 'Signals: 5 of 23 seen · Light ' + sig.ns.Light + ' · VSM ' + sig.ns.VSM; },
        retry() { sig.retries++; sig.done = true; return true; },
        retried() { return sig.done; },
        onChange(fn) { sig.listeners.push(fn); return () => {}; },
    };
    return { sig, keys };
}

/** A world whose page has the probe (as main.js hands it: { recorder, clock, sig }). */
async function sigWorld(name, lang, sig) {
    const w = await makeWorld({ name, lang, hud: '480x240' });
    const Page = pageClass();
    try {
        w.page = new Page(w.ctx, w.engines, { recorder: w.rec, clock: w.clock, sig });
        await Promise.resolve(w.page.start());
    } catch (e) { problem('page start [' + w.name + ']', e && e.stack || e); }
    await flush();
    return w;
}

/** The texts of a frame below the chips, in one string per line (y), left to right. */
function linesOf(s) {
    const by = new Map();
    s.texts.filter((t) => !t.frame && t.x >= 280 && t.y > 120).forEach((t) => { const k = Math.round(t.y); if (!by.has(k)) by.set(k, []); by.get(k).push(t); });
    return Array.from(by.keys()).sort((a, b) => a - b).map((y) => by.get(y).sort((a, b) => a.x - b.x).map((t) => t.s).join(' | '));
}

async function sigDetails() {
    const T = '0.31.0 developer details';
    const ROWS_RU = {
        mode: 'Режим (FES HMI)', fesDyn: 'FES: динамика', fesStrat: 'FES: стратегия', fesDisp: 'FES: дисплей', dsc: 'Кнопка DSC', program: 'Программа КПП', gearbox: 'Состояние КПП',
        ddsGear: 'Передача на HUD BMW', ind: 'Поворотники (лампы)', ind2: 'Поворотники 2', stalk: 'Подрулевой переключатель', cds2Ind: 'Поворотники (CDS2)', autoHold: 'Auto Hold',
        epb: 'Стояночный тормоз (Vehicle2)', acc: 'Круиз / ACC', fullLoad: 'Полный газ', speed: 'Скорость: частота', gLong: 'Продольное g', gLat: 'Боковое g', yaw: 'Рыскание',
        torque: 'Момент: частота', lanes: 'Полосы', newIf: 'Новые интерфейсы',
    };
    const states = { fesDisp: 'absent', ind: 'waiting', ind2: 'skipped', stalk: 'hung', autoHold: 'none', lanes: 'none' };
    const last = { mode: 'SPORT_DYNAMIC', acc: 'sym 3 · set 60', speed: '43 Hz · p99 140 ms · bursts 12 %', fesDyn: '{"aVeryLongMemberName":"ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"}' };
    const { sig, keys } = fakeSigProbe({ states, last, ns: { Light: 'ok', VSM: 'absent' } });
    ok(keys.length === 23 && keys.every((k) => ROWS_RU[k]), T + ': sig_probe.js ROWS: the 23 rows the page has words for', keys.join(' '));
    let w = await sigWorld(T + ' ru', 'ru', sig);
    let s = await open(w, 'details');
    checkFrame(s, { view: 'details', state: 'general, probe', dev: true });
    const gi = s.keys.indexOf('details:tab:gen'), si = s.keys.indexOf('details:tab:sig');
    ok(gi === 1 && si === 2 && s.label(gi) === 'Общее' && s.label(si) === 'Сигналы' && s.targets[gi].y === 64 && s.targets[gi].h === 52,
        T + ': two chips at y 64 after Back: «Общее» (details:tab:gen), «Сигналы» (details:tab:sig)', s.keys.slice(0, 4).join(' ') + ' / ' + s.label(gi) + ' / ' + s.label(si));
    ok(s.has(/^Signals: 5 of 23 seen · Light ok · VSM absent$/) && s.has(/^Recorder: /) && !s.has(/^Settings: /) && !s.has(/^Runs: /), T + ': «Общее»: the probe\'s line; no Settings line without restored, no Runs line without diag()',
        clip(s.all.filter((x) => /^(Signals|Settings|Runs|Recorder)/.test(x)).join(' / '), 200));
    const ver = s.texts.find((t) => /^Cat Clusters \d+\.\d+\.\d+/.test(t.s));
    const first = s.texts.filter((t) => !t.frame && t.x >= 290 && t.size === 18).sort((a, b) => a.y - b.y)[0];
    ok(ver && ver.y <= s.bottom - 8 && first && first.y >= 130, T + ': the lines from under the chips; the version above the bottom', (first && first.y) + ' .. ' + (ver ? ver.y : 'none') + ' (bottom ' + s.bottom + ')');
    // the run timer's line (hud.runs.diag, 0.31.0 part A): the process's one timer, as main.js hands both engines
    // ctx.runs (these worlds make none); its own diag() first, then a made-up one; and the settings restored (the
    // kit's store)
    const h = eng(w, 'cluster');
    const Runs = require(path.join(SHARED, 'runs.js'));
    const runs = new Runs({ hub: w.signals, settings: w.store, dataDir: w.dir, log: logger(w, 'runs') });
    w.engines.forEach((e) => { if (e.hud && !e.hud.runs) e.hud.runs = runs; });
    w.signals.feed('statusCarSpeed2', { speedVehicleCentreOfGravity: 0 });
    s = await frame(w);
    ok(h && h.runs === runs && s.has(/^Runs: 1 samples, (READY, )?0 done, 0 aborted$/),
        T + ': «Общее»: "Runs: " and the process\'s run timer\'s own diag() (shared/runs.js, one sample through the hub)',
        clip(s.all.filter((x) => /^Runs/.test(x)).join(' / '), 200));
    if (h && h.runs) h.runs.diag = () => '0-100 READY · last 4.93 s ok · best 4.81 s';
    w.store.restored = { from: 'bak', why: 'torn', bytes: 123, bakAt: Date.UTC(2026, 11, 16, 8, 30) };
    s = await frame(w);
    checkFrame(s, { view: 'details', state: 'general, runs, settings restored', dev: true });
    const v2 = s.texts.find((t) => /^Cat Clusters \d+\.\d+\.\d+/.test(t.s));
    ok(s.has(/^Runs: 0-100 READY · last 4\.93 s ok · best 4\.81 s$/) && s.has(/^Settings: restored from settings\.json\.bak, copy of 2026-12-16 08:30 UTC: settings\.json torn \(123 bytes\)$/) &&
        v2 && v2.y <= s.bottom - 8, T + ': «Общее»: "Runs: …" (diag()), "Settings: restored from settings.json.bak …"; the version still above the bottom',
        clip(s.all.filter((x) => /^(Runs|Settings|Cat Clusters)/.test(x)).join(' / '), 300));
    w.store.restored = { from: 'none', why: 'torn', bytes: 0, bakAt: null };
    s = await frame(w);
    ok(s.has(/^Settings: restored nothing: settings\.json torn \(0 bytes\), defaults$/), T + ': both copies torn: "Settings: restored nothing: … defaults"', clip(s.all.filter((x) => /^Settings/.test(x)).join(' / ')));
    w.store.restored = { from: 'bak', why: 'missing', bytes: null, bakAt: Date.UTC(2026, 11, 1, 0, 0) };
    s = await frame(w);
    ok(s.has(/^Settings: restored from settings\.json\.bak, copy of 2026-12-01 00:00 UTC: settings\.json missing$/), T + ': settings.json missing: restored from the copy', clip(s.all.filter((x) => /^Settings/.test(x)).join(' / ')));
    // many lines: they fit (the drive mode check in one line, the language with the version), the version last
    w.store.restored = null;
    if (h) h.modeDiagLines = () => ['Drive mode check: HMI  ' + '{"a":1,"b":2}', 'MDrive  --', 'Engine  --', 'Sport2  --'];
    if (h) h.alertsDiagLine = () => 'BMW warnings: quiet · CC no signal · assist no signal · a long line ' + 'x'.repeat(150) + ' ' + 'y'.repeat(150);
    s = await frame(w);
    const v3 = s.texts.filter((t) => /^Cat Clusters \d+\.\d+\.\d+/.test(t.s));
    const low = s.texts.filter((t) => !t.frame && t.x >= 290 && t.size === 18 && t.y > s.bottom - 8);
    ok(v3.length === 1 && v3[0].y <= s.bottom - 8 && !low.length && s.has(/^Signals: /) && s.has(/^Runs: /), T + ': lines that would not fit: joined, the version and the 0.31.0 lines kept above the bottom',
        clip(linesOf(s).join(' / '), 400));
    if (h) { delete h.modeDiagLines; delete h.alertsDiagLine; if (h.runs) delete h.runs.diag; }
    runs.stop();
    // «Сигналы»
    const k0 = w.kicks;
    s = await pressKey(w, s, 'details:tab:sig');
    checkFrame(s, { view: 'details', state: 'signals', dev: true });
    ok(s.keys.indexOf('details:tab:sig') === 2 && s.targets[2] && s.texts.some((t) => t.s === 'Сигналы' && t.color === '#ffffff'), T + ': «Сигналы» pressed: its chip on', s.keys.join(' '));
    const L = linesOf(s);
    const rowText = (k) => L.find((x) => x.indexOf(ROWS_RU[k] + ' | ') === 0 || x.indexOf(' | ' + ROWS_RU[k] + ' | ') >= 0) || '';
    const cell = (k) => { const x = rowText(k).split(' | '), i = x.indexOf(ROWS_RU[k]); return i >= 0 ? x.slice(i, i + 3) : []; };
    const missingRows = keys.filter((k) => cell(k).length !== 3 || !/^n \d+$/.test(cell(k)[1]));
    ok(!missingRows.length, T + ': «Сигналы»: every row "<label>  n <count>  <value or state>"', missingRows.join(', ') + ' | ' + clip(L.join(' / '), 300));
    const want = { mode: ['n 10', 'SPORT_DYNAMIC'], acc: ['n 24', 'sym 3 · set 60'], speed: ['n 26', '43 Hz · p99 140 ms · bursts 12 %'], fesDisp: ['n 0', 'нет в машине'], ind: ['n 0', 'ждёт'],
        ind2: ['n 0', 'пропущено: зависло в прошлый раз'], stalk: ['n 0', 'зависло'], autoHold: ['n 0', '—'], newIf: ['n 32', 'Light ok · VSM нет в машине'] };
    const bad = Object.keys(want).filter((k) => JSON.stringify(cell(k).slice(1)) !== JSON.stringify(want[k]));
    ok(!bad.length, T + ': the counts, the values and each state: «нет в машине», «ждёт», «пропущено: зависло в прошлый раз», «зависло», «—»; Light and VSM in their row',
        bad.map((k) => k + ' ' + JSON.stringify(cell(k))).join('; '));
    const fd = cell('fesDyn')[2] || '';
    ok(/…$/.test(fd) && fd.length <= 41 && !(s.cuts > 0), T + ': a value too wide for its column is cut by the tab itself (no cut by the page)', fd + ' / cuts ' + s.cuts);
    const rowTexts = s.texts.filter((t) => !t.frame && t.x >= 280 && t.y > 120 && t.y < 420);
    ok(rowTexts.length >= 69 && rowTexts.every((t) => t.size === 18), T + ': the rows at 18 px, two columns', rowTexts.length + ' texts, sizes ' + Array.from(new Set(rowTexts.map((t) => t.size))).join(','));
    const xs = Array.from(new Set(rowTexts.filter((t) => /^n \d+$/.test(t.s)).map((t) => Math.round(t.x))));
    ok(xs.length === 2, T + ': two columns', xs.join(', '));
    ok(s.keys.indexOf('sig:retry') < 0 && !s.has(/Проверить снова|Зависло:/), T + ': «Проверить снова» not shown while Light and VSM are neither skipped nor hung', s.keys.join(' '));
    const leak = s.all.concat(L).join('\n');
    ok(leak.indexOf(REC_KEY) < 0 && leak.indexOf(String(REC_LAT)) < 0 && leak.indexOf(String(REC_LON)) < 0, T + ': the recorder\'s key and a position a row carries are never drawn');
    // the counts run from the app's start (it outlives the head unit's sleeps): a million and more drawn short, whole
    sig.counts = { mode: 999999, fesDyn: 1000000, fesStrat: 12345678, epb: 2000000000 };
    s = await frame(w);
    checkFrame(s, { view: 'details', state: 'signals, counts of a million and more', dev: true });
    const L2 = linesOf(s);
    const count = (k) => { const x = (L2.find((y) => y.indexOf(ROWS_RU[k] + ' | ') === 0 || y.indexOf(' | ' + ROWS_RU[k] + ' | ') >= 0) || '').split(' | '), i = x.indexOf(ROWS_RU[k]); return i >= 0 ? x[i + 1] : null; };
    const big = { mode: 'n 999999', fesDyn: 'n 1.0M', fesStrat: 'n 12M', epb: 'n 2.0G' };
    ok(Object.keys(big).every((k) => count(k) === big[k]) && !(s.cuts > 0), T + ': counts of a million and more: «n 1.0M», «n 12M», «n 2.0G», never cut (n 999999 whole)',
        JSON.stringify(Object.keys(big).map((k) => count(k))) + ' / cuts ' + s.cuts + ' ' + JSON.stringify(s.cutList || []));
    delete sig.counts;
    s = await frame(w);
    // drawn again every second while the tab is open (each frame sets the next one)
    const ticks = [];
    for (let i = 0; i < 3; i++) { const k1 = w.kicks; await clock.tick(1001); ticks.push(w.kicks - k1); s = await frame(w); }
    ok(k0 >= 0 && ticks.every((n) => n >= 1), T + ': the tab is drawn again every second', ticks.join(', ') + ' kicks a second');
    // skipped (hung in the last run): «Проверить снова», pressed: retry(); then «Проверю при следующем запуске»
    sig.ns = { Light: 'skipped', VSM: 'skipped' };
    s = await frame(w);
    checkFrame(s, { view: 'details', state: 'signals, skipped', dev: true });
    const ri = s.keys.indexOf('sig:retry');
    ok(ri >= 0 && s.label(ri) === 'Проверить снова' && s.targets[ri].h >= 56 && s.targets[ri].y + s.targets[ri].h <= s.bottom && !s.has(/Зависло:/),
        T + ': skipped: «Проверить снова» (sig:retry), no hung line', s.keys.join(' '));
    s = await pressKey(w, s, 'sig:retry');
    ok(sig.retries === 1 && s.keys.indexOf('sig:retry') < 0 && s.has(/^Проверю при следующем запуске$/), T + ': pressed: retry() once; «Проверю при следующем запуске» in its place', sig.retries + ' ' + s.keys.join(' '));
    // hung now: the line of what waits, and the button
    sig.done = false;
    sig.ns = { Light: 'hung', VSM: 'pending' };
    s = await frame(w);
    checkFrame(s, { view: 'details', state: 'signals, hung', dev: true });
    ok(s.has(/^Зависло: блоки мотора, навигация и предупреждения ждут перезапуска$/) && s.keys.indexOf('sig:retry') >= 0 && s.has(/Light зависло · VSM pending/),
        T + ': hung: «Зависло: блоки мотора, навигация и предупреждения ждут перезапуска», the button', clip(L.concat(s.all.filter((x) => /Зависло|Проверить/.test(x))).slice(-3).join(' / ')));
    // reopened: «Общее» first; Back from the tab goes back to Checks
    const b = await back(w);
    ok(b.closed === true, T + ': onBack() from «Сигналы» closes the view');
    s = await open(w, 'details');
    ok(s.texts.some((t) => t.s === 'Общее' && t.color === '#ffffff') && s.has(/^Signals: /), T + ': opened again: «Общее» first');
    dispose(w);
    // English: the same keys, the English words
    w = await sigWorld(T + ' en', 'en', fakeSigProbe({ states, last }).sig);
    s = await open(w, 'details');
    s = await pressKey(w, s, 'details:tab:sig');
    checkFrame(s, { view: 'details', state: 'signals en', dev: true });
    const LE = linesOf(s).join(' / ');
    ok(/Drive mode \(FES HMI\) \| n 10 \| SPORT_DYNAMIC/.test(LE) && /FES display \| n 0 \| not in the car/.test(LE) && /Indicators \(lamps\) \| n 0 \| waiting/.test(LE) &&
        /Parking brake \(Vehicle2\)/.test(LE) && /Cruise \/ ACC/.test(LE) && /Gear on BMW's HUD/.test(LE) && s.has(/^(General|Signals)$/), T + ' (en): the rows in English', clip(LE, 300));
    dispose(w);
    // no probe (it did not start): both tabs say so
    w = await sigWorld(T + ' no probe', 'ru', null);
    s = await open(w, 'details');
    ok(s.has(/^Signals: the probe did not start \(see the log\)$/), T + ': no probe: «Общее» says it did not start');
    s = await pressKey(w, s, 'details:tab:sig');
    checkFrame(s, { view: 'details', state: 'signals, no probe', dev: true });
    ok(s.has(/^Проба сигналов не запустилась \(см\. журнал\)$/) && s.keys.indexOf('sig:retry') < 0, T + ': no probe: «Сигналы» says it did not start');
    dispose(w);
    // the real probe (sig_probe.js on a stand-in hub whose config lacks a field): its rows on the tab
    let SP = null;
    try { SP = require(path.join(SHARED, 'sig_probe.js')); } catch (e) { SP = null; }
    if (!ok(!!SP, T + ': shared/sig_probe.js loads')) return;
    const handlers = {};
    const hub = {
        watch: (iface, inst, hs) => { handlers[iface] = Object.assign(handlers[iface] || {}, hs); return Promise.resolve({ iface, available: true, error: null }); },
        loadConfig: (iface) => { const f = (APP_JSON.signals[iface] || null); if (!f) throw new Error('no config'); const o = {}; Object.keys(f).filter((k) => k[0] !== '_' && k !== 'statusFESDisplay').forEach((k) => { o[k] = {}; }); return { fields: o }; },
    };
    w = await makeWorld({ name: T + ' real probe', lang: 'ru', hud: '480x240' });
    const probe = new SP({ hub, settings: w.store, dataDir: w.dir, version: '0.31.0', log: logger(w, 'sig') });
    const Page = pageClass();
    w.page = new Page(w.ctx, w.engines, { recorder: w.rec, clock: w.clock, sig: probe });
    await Promise.resolve(w.page.start());
    handlers['de.bmw.infotainment.drivingexcitement.FES'].statusFESVehicleDynamicSwitchHMI({ actualValueModeDrivingExperience: 'COMFORT' });
    handlers['de.bmw.infotainment.misc.MDrive'].dataDisplayGearbox({ displayProgramGearbox: 'S_MINUS_PROGRAMM' });
    s = await open(w, 'details');
    ok(s.has(/^Signals: 2 of 23 seen · Light off · VSM off$/), T + ': the real probe\'s line in «Общее»', clip(s.all.filter((x) => /^Signals/.test(x)).join(' / ')));
    s = await pressKey(w, s, 'details:tab:sig');
    checkFrame(s, { view: 'details', state: 'signals, real probe', dev: true });
    const LR = linesOf(s).join(' / ');
    ok(/Режим \(FES HMI\) \| n 1 \| COMFORT/.test(LR) && /Программа КПП \| n 1 \| S \(S_MINUS_PROGRAMM\)/.test(LR) && /FES: дисплей \| n 0 \| нет в машине/.test(LR) &&
        /Поворотники \(лампы\) \| n 0 \| ждёт/.test(LR) && /Скорость: частота \| n 0 \| —/.test(LR), T + ': the real probe\'s rows: values, «нет в машине» (not in its config), «ждёт» (Light before the lazy group), «—»', clip(LR, 400));
    probe.stop();
    dispose(w);
}

/**
 * I2 (0.31.0 integration): the kit's own settings store (kit/runtime/mgu.js Settings, from its source as kitSettings
 * takes it) over a data folder with a torn settings.json and a good settings.json.bak, handed to the page as ctx.settings
 * (main.js gives the kit's store as it is): its values come from the copy, settings.json.torn keeps the torn bytes, and
 * «Общее» says "Settings: restored from settings.json.bak, copy of <UTC>: settings.json torn (N bytes)".
 */
async function settingsRestored() {
    const T = 'I2 settings restored (the kit\'s store)';
    const dir = fs.mkdtempSync(path.join(TMP, 'data', 'i2'));
    const good = JSON.stringify({ c_hudLayout: 'drag', units: 'metric', _themeV: 2 }, null, 1);
    const torn = good.slice(0, Math.floor(good.length / 2));
    fs.writeFileSync(path.join(dir, 'settings.json.bak'), good);
    fs.writeFileSync(path.join(dir, 'settings.json'), torn);
    const at = Date.UTC(2026, 11, 16, 7, 45);
    fs.utimesSync(path.join(dir, 'settings.json.bak'), at / 1000, at / 1000);
    const Settings = kitSettings(dir);
    const store = new Settings(APP_JSON.settings);
    const r = store.restored;
    let tornKept = null, mainNow = null;
    try { tornKept = fs.readFileSync(path.join(dir, 'settings.json.torn'), 'utf8'); } catch (e) { tornKept = null; }
    try { mainNow = JSON.parse(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8')); } catch (e) { mainNow = null; }
    ok(r && r.from === 'bak' && r.why === 'torn' && r.bytes === Buffer.byteLength(torn) && store.get('c_hudLayout') === 'drag' && tornKept === torn &&
        mainNow && mainNow.c_hudLayout === 'drag', T + ': torn settings.json, good .bak: the values from the copy, settings.json written back, the torn one kept as .torn',
        JSON.stringify([r, store.get('c_hudLayout'), tornKept === torn, mainNow && mainNow.c_hudLayout]));
    const w = await makeWorld({ name: T, lang: 'ru', hud: '480x240', dir, store });
    const s = await open(w, 'details');
    checkFrame(s, { view: 'details', state: 'general, the kit\'s store restored', dev: true });
    ok(w.ctx.settings === store && s.has(new RegExp('^Settings: restored from settings\\.json\\.bak, copy of 2026-12-16 07:45 UTC: settings\\.json torn \\(' + Buffer.byteLength(torn) + ' bytes\\)$')),
        T + ': «Общее» says "Settings: restored from settings.json.bak, copy of 2026-12-16 07:45 UTC: settings.json torn (' + Buffer.byteLength(torn) + ' bytes)"',
        clip(s.all.filter((x) => /^Settings/.test(x)).join(' / ') || s.all.slice(-6).join(' / '), 300));
    dispose(w);
}

/* ---------------- 0.33.0: «Камеры» and «Камеры: страны» in their states (CONTRACT-CAMS §V.6, §V.9) ---------------- */

/** The card's line on the main screen: { text, color } (the cams target's texts), or null. */
function camsCard(s, w) {
    const m = classifyMain(s, w);
    if (m.cams < 0) return null;
    const t = s.inTarget[m.cams].filter((x) => !/^(Камеры|Cameras)$/.test(x.s));
    return t.length ? { text: t[0].s, color: t[0].color } : { text: '', color: null };
}
const CAMS_TONE = { amber: '#f0a830', grey: '#8a96a8', green: '#7fd3a0' };
/** A text the view drew, whole or wrapped over lines (the pattern's ^ and $ then hold for the whole text, not a line). */
function camsHas(s, re) {
    if (s.has(re)) return true;
    const loose = new RegExp(re.source.replace(/^\^/, '').replace(/\$$/, ''), re.flags);
    return loose.test(s.joined);
}
async function camsViews(lang) {
    // B3 (0.36): the wall clock pinned to 12:00 at the car's +3 of today (the «вчера» of «проверена вчера» was a flake
    // from 21:00 to 03:00 UTC: 30 hours back was two days back then)
    const d0 = new Date(clock.now());
    clock.setWall(Date.UTC(d0.getUTCFullYear(), d0.getUTCMonth(), d0.getUTCDate(), 9, 0) - clock.now());
    try { await camsViews2(lang); } finally { clock.setWall(0); }
}
async function camsViews2(lang) {
    const R = lang === 'ru';
    const now = () => Date.now();
    const pos = (o) => (v) => Object.assign(v.pos, o);
    const dl = (o) => (v) => Object.assign(v.dl, o);
    // B3 (0.36): no accepted key (cams.js data.src 'nokey'): the position not asked, no base
    const nokey = (state) => (v) => { Object.assign(v.data, { src: 'nokey', set: '', serial: null, built: '', rows: 0, countries: 0, ageDays: null }); Object.assign(v.dl, { state, why: null, canCheck: false }); v.pos.state = 'off'; };
    // OWN-6 (0.36.0): no server: the heading says so (as the row «Сервер: не задан»), no sentence drawn twice in the view
    for (const st of ['noserver', 'off']) {
        const w = await makeWorld({ name: lang + ' cams no key, ' + st, lang, cams: nokey(st) });
        if (!w.page) continue;
        await clock.tick(1100);
        const s = await open(w, 'cams');
        checkFrame(s, { view: 'cams', state: 'OWN-6 no key, ' + st });
        const words = s.texts.filter((t) => !t.frame && !t.under).map((t) => t.s.replace(/[:.]?\s*(«Ещё › Сервер»|More › Server)$/, ''));
        const twice = words.filter((x, i) => x.length > 20 && words.indexOf(x) !== i);
        const head = st === 'noserver' ? (R ? /^Сервер не задан$/ : /^No server set$/) : (R ? /^Ждут привязки к серверу$/ : /^Waiting for pairing$/);
        ok(s.has(head) && !s.has(R ? /^Камеры включатся после привязки к серверу$/ : /^The cameras turn on after pairing with the server$/) && s.has(R ? /^Почему камер нет$/ : /^Why there are no cameras$/) && !twice.length,
            lang + ' «Камеры» (OWN-6) no key, ' + st + ': the heading ' + head + ', the right column «' + (R ? 'Почему камер нет' : 'Why there are no cameras') + '», no sentence twice',
            clip(J(twice) + ' / ' + s.all.join(' / '), 400));
        dispose(w);
    }
    const upAs = (o) => (w) => { if (w.rec) Object.assign(w.rec.v.up, o); };
    const PD = require(path.join(SHARED, 'page_dev.js')), devOn0 = PD.devOn;
    // a day as the page writes it (page_cams.js dateOf): with its year only when that is not this year's, and the days below may lie on the other side of a New Year
    const day = (ms) => {
        const d = new Date(ms + 180 * 60000), y = d.getUTCFullYear();
        return ('0' + d.getUTCDate()).slice(-2) + '\\.' + ('0' + (d.getUTCMonth() + 1)).slice(-2) + (y === new Date(now() + 180 * 60000).getUTCFullYear() ? '' : '\\.' + y);
    };
    // A. the card, each row of the table (the first that applies)
    const CARD = [
        ['no service', null, null, R ? /^не запустились$/ : /^failed to start$/, 'amber'],
        ['the service broken', (v) => { v.broken = true; }, null, R ? /^не запустились$/ : /^failed to start$/, 'amber'],
        ['cameras off', null, { camsOn: false }, R ? /^выключены$/ : /^switched off$/, 'grey'],
        ['no key: no server', nokey('noserver'), null, R ? /^включатся после привязки к серверу$/ : /^on after pairing with the server$/, 'grey'],
        ['no key: pairing', nokey('pairing'), null, R ? /^ждут подтверждения на сервере$/ : /^waiting for the server to accept the car$/, 'grey'],
        ['no key: refused', nokey('refused'), null, R ? /^сервер не принял машину$/ : /^the server did not accept the car$/, 'amber'],
        ['no key, off', nokey('off'), { camsOn: false }, R ? /^выключены$/ : /^switched off$/, 'grey'],
        ['no base', (v) => { v.data.src = 'none'; }, null, R ? /^нет базы камер$/ : /^no camera base$/, 'amber'],
        ['loading', (v) => { v.data.src = 'loading'; }, null, R ? /^загружаю базу…$/ : /^loading the base…$/, 'grey'],
        ['no position', pos({ state: 'none' }), null, R ? /^нет позиции от машины$/ : /^no position from the car$/, 'amber'],
        ['hung', pos({ state: 'hung' }), null, R ? /^нет позиции от машины$/ : /^no position from the car$/, 'amber'],
        ['skipped', pos({ state: 'skipped' }), null, R ? /^нет позиции от машины$/ : /^no position from the car$/, 'amber'],
        ['HUD only, nowhere', null, { camsWhere: 'hud' }, R ? /^вкл\. · на HUD негде показать$/ : /^on · nowhere to show on the HUD$/, 'amber', (w) => { w.cams.show.route = () => ({ r: 'none', why: 'nowhere' }); }],
        ['waiting', pos({ state: 'waiting' }), null, R ? /^ждём позицию от машины$/ : /^waiting for the car's position$/, 'grey'],
        ['quiet, no fix yet', pos({ state: 'quiet', ageS: null }), null, R ? /^ждём позицию от машины$/ : /^waiting for the car's position$/, 'grey'],
        // O-1: fixes came on the move and the car stands now (it may send none standing): not «ждём», the base's line
        ['quiet, standing', pos({ state: 'quiet', ageS: 40, still: true }), null, R ? new RegExp('^вкл\\. · база с сервера от ' + day(now() - 26 * 3600000).replace('.', '\\.') + '(\\.\\d{4})?$') : /^on · base from the server of \d\d\.\d\d(\.\d{4})?$/, 'green'],
        ['built-in base', (v) => { v.data.src = 'base'; v.data.built = '2026-12-16T21:21:00Z'; }, null, R ? /^вкл\. · встроенная база: Сербия и соседи$/ : /^on · built-in base: Serbia and neighbours$/, 'green'],
        ['old base', (v) => { v.data.ageDays = 8; v.data.checked = now() - 8 * 86400000; }, null, R ? new RegExp('^вкл\\. · база с сервера не обновлялась с ' + day(now() - 8 * 86400000).replace('.', '\\.') + '(\\.\\d{4})?$') : /^on · server base not updated since \d\d\.\d\d(\.\d{4})?$/, 'amber'],
        ['the server\'s base', null, null, R ? new RegExp('^вкл\\. · база с сервера от ' + day(now() - 26 * 3600000).replace('.', '\\.') + '(\\.\\d{4})?$') : /^on · base from the server of \d\d\.\d\d(\.\d{4})?$/, 'green'],
    ];
    for (const c of CARD) {
        const where = lang + ' main [cams card: ' + c[0] + ']';
        try {
            const w = await makeWorld({ name: where, lang, values: c[2] || undefined, cams: c[0] === 'no service' ? null : c[1] || undefined });
            if (!w.page) continue;
            if (c[5]) c[5](w);
            await clock.tick(1100);
            const s = await frame(w);
            checkFrame(s, { view: 'main', state: 'cams ' + c[0], fits508: true });
            const card = camsCard(s, w);
            if (!card) { issue('cams', where, 'no card «Камеры»'); continue; }
            if (!c[3].test(card.text)) issue('cams', where, 'the line is "' + card.text + '" (' + c[3] + ')');
            else if (String(card.color).toLowerCase() !== CAMS_TONE[c[4]]) issue('cams', where, 'the line "' + card.text + '" in ' + card.color + ' (' + c[4] + ')');
        } catch (e) { issue('cams', where, e.message.split('\n')[0]); }
    }
    // B-F. the view «Камеры» in its states: [state, set view, must have, must not have, targets, values, set view too, no targets, set world]
    const V = [
        // B3 (0.36): the position's rate only in the developer mode (page_dev.js devOn; the 10th field: on for the case)
        ['position ok 3 Hz', null, [R ? /^Позиция от машины: есть$/ : /^Position from the car: yes$/], [/из навигации|from navigation|раза? в секунду|times? a second/]],
        ['position ok 3 Hz, developer mode', null, [R ? /^Позиция от машины: есть$/ : /^Position from the car: yes$/, R ? /^из навигации, 3 раза в секунду$/ : /^from navigation, 3 times a second$/], null, null, null, null, null, null, true],
        ['position ok 1.2 Hz, developer mode', pos({ hz: { nav: 1.2, gnss: 1 } }), [R ? /^из навигации, раз в секунду$/ : /^from navigation, once a second$/], null, null, null, null, null, null, true],
        ['position ok 5 Hz, developer mode', pos({ hz: { nav: 5, gnss: 1 } }), [R ? /^из навигации, 5 раз в секунду$/ : /^from navigation, 5 times a second$/], null, null, null, null, null, null, true],
        ['position from GPS, developer mode', pos({ src: 'gnss' }), [R ? /^из GPS, раз в секунду$/ : /^from GPS, once a second$/], null, null, null, null, null, null, true],
        ['position from GPS', pos({ src: 'gnss' }), [R ? /^Позиция от машины: есть$/ : /^Position from the car: yes$/], [/из GPS|from GPS/]],
        // B3 (0.36): no accepted key: the right column says so, with the row «Сервер» (its line: page_server.js)
        // OWN-6 (0.36.0): «Сервер не задан» (as the row), the right column «Почему камер нет» (not the hint again)
        ['no key: no server', nokey('noserver'), [R ? /^Сервер не задан$/ : /^No server set$/, R ? /^Камеры включатся после привязки к серверу: «Ещё › Сервер»$/ : /^The cameras turn on after pairing with the server: More › Server$/,
            R ? /^Почему камер нет$/ : /^Why there are no cameras$/, R ? /^Базу камер даёт только ваш сервер — по ключу этой машины\. Без своего сервера камер нет\.$/ : /^The camera base comes only from your own server/,
            R ? /^Сервер$/ : /^Server$/, R ? /^не задан$/ : /^not set$/],
            [/Позиция от машины|Position from the car|^База:|^Base:|^Страны|^Countries|Обновить базу|Update the base|^На HUD|^On the HUD|^Данные:|^Data:/], ['cams:server'], null, null, ['cams:check', 'open:camsCountries'],
            upAs({ state: 'noserver', host: null, paired: false })],
        ['no key: pairing', nokey('pairing'), [R ? /^Ждут подтверждения сервера$/ : /^Waiting for the server$/, R ? /^Подтвердите код машины на сервере: «Ещё › Сервер»$/ : /^Accept the car's code on the server: More › Server$/,
            R ? /^Сервер ещё не принял машину$/ : /^The server has not accepted the car yet$/, R ? /^Подтвердите код на странице «Машины» вашего сервера — база придёт следом\.$/ : /^Accept the code on your server's Cars page/,
            R ? /^ждёт подтверждения · код 482 193$/ : /^waiting for approval · code 482 193$/],
            [/Позиция от машины|Position from the car|^База:|^Base:|^Страны|^Countries/], ['cams:server'], null, null, ['cams:check', 'open:camsCountries'],
            upAs({ state: 'pairing', code: '482193', paired: false })],
        ['no key: refused', nokey('refused'), [R ? /^Сервер не принял машину$/ : /^The server did not accept the car$/, R ? /^Камеры выключены, база стёрта: «Ещё › Сервер»$/ : /^Cameras off, their base deleted: More › Server$/,
            R ? /^Сервер не принял ключ машины$/ : /^The server did not accept the car's key$/, R ? /^База с сервера стёрта из машины\. Подключите заново и подтвердите новый код на сервере\.$/ : /^The server's base is deleted from the car/,
            R ? /^не принял машину$/ : /^did not accept the car$/],
            [/Позиция от машины|Position from the car|^База:|^Base:|^Страны|^Countries/], ['cams:server'], null, null, ['cams:check', 'open:camsCountries'],
            upAs({ state: 'refused', http: 401 })],
        // the refusal kept on the flash, the uploader idle and paired (its own pause over, or an iDrive restart): the row too
        ['no key: refused, the uploader paired', nokey('refused'), [R ? /^Сервер не принял ключ машины$/ : /^The server did not accept the car's key$/, R ? /^не принял машину$/ : /^did not accept the car$/],
            [R ? /^привязан$/ : /^paired$/], ['cams:server'], null, null, ['cams:check', 'open:camsCountries'], upAs({ state: 'idle', paired: true })],
        ['position waiting', pos({ state: 'waiting', src: null }), [R ? /^Позиция от машины: ждём$/ : /: waiting$/, R ? /^подключаюсь к машине…$/ : /^connecting to the car…$/]],
        ['position pending', pos({ state: 'pending', src: null }), [R ? /^подключаюсь к машине…$/ : /^connecting to the car…$/]],
        ['position quiet, none yet', pos({ state: 'quiet', ageS: null }), [R ? /^Позиция от машины: ждём$/ : /: waiting$/, R ? /^машина ещё не прислала координаты; появятся в пути$/ : /^the car has sent no coordinates yet/]],
        ['position quiet, standing', pos({ state: 'quiet', ageS: 300, still: true }), [R ? /^Позиция от машины: есть$/ : /: yes$/, R ? /^стоим — координаты приходили в пути$/ : /^standing: coordinates came on the move$/], [/пропала|lost|: ждём|: waiting/]],
        ['position lost 12 s', pos({ state: 'quiet', ageS: 12 }), [R ? /^Позиция от машины: пропала$/ : /: lost$/, R ? /^нет координат 12 с: туннель или помехи$/ : /^no coordinates for 12 s: a tunnel or interference$/]],
        ['position lost 2 min', pos({ state: 'quiet', ageS: 130 }), [R ? /^нет координат 2 мин: туннель или помехи$/ : /^no coordinates for 2 min/]],
        ['position none', pos({ state: 'none', src: null }), [R ? /^Позиция от машины: нет$/ : /: none$/, R ? /^машина не присылает координаты — предупреждений не будет$/ : /^the car sends no coordinates/]],
        ['position absent', pos({ state: 'absent', src: null }), [R ? /^машина не даёт координаты приложениям — предупреждений не будет$/ : /^the car gives apps no coordinates/]],
        ['position error', pos({ state: 'error', src: null }), [R ? /^машина не даёт координаты приложениям — предупреждений не будет$/ : /^the car gives apps no coordinates/]],
        ['position hung', pos({ state: 'hung', src: null }), [R ? /^подписка зависла — перезапустите iDrive: кнопку громкости держать около 30 с$/ : /^the watch hung: restart iDrive/]],
        ['position joined', pos({ state: 'skipped', joined: true, ageS: 1 }), [R ? /^Позиция от машины: есть$/ : /: yes$/, R ? /^через подписку самописца$/ : /^through the trip recorder's watch$/]],
        ['position skipped', pos({ state: 'skipped', src: null }), [R ? /^Позиция от машины: нет$/ : /: none$/, R ? /^подписка зависла в прошлый раз; проверять — стоя$/ : /^it hung last time; try it parked$/, R ? /^Проверить снова$/ : /^Try again$/], null, ['cams:retry']],
        // C-3: on the move (the engines' own «parked»: alerts_demo.js parkedWhy) the button is off, with why
        ['position skipped, moving', pos({ state: 'skipped', src: null }), [R ? /^Проверить снова$/ : /^Try again$/, R ? /^Поставьте рычаг в P и остановитесь$/ : /^Put the lever in P and stop$/], null, null, null, null, ['cams:retry'],
            (w) => { ['cluster', 'hud'].forEach((id) => { const e = eng(w, id); if (e && e.camsDemo) e.camsDemo.parkedWhy = () => 'moving'; if (e && e.alertsDemo) e.alertsDemo.parkedWhy = () => 'moving'; }); }],
        ['position off', null, [R ? /^Позиция от машины: не спрашиваю$/ : /: not asked$/, R ? /^камеры выключены$/ : /^cameras are off$/], null, null, { camsOn: false }, (v) => { v.pos.state = 'off'; v.dl.state = 'off'; }],
        // the update's tail of R2b
        ['update: no server', dl({ state: 'noserver' }), [R ? / · сервер не задан: «Ещё › Сервер»$/ : / · no server: More › Server$/], null, null, null, null, ['cams:check']],
        ['update: pairing', dl({ state: 'pairing' }), [R ? / · сервер ещё не принял машину: «Ещё › Сервер»$/ : /not accepted the car yet: More › Server$/], null, null, null, null, ['cams:check']],
        ['update: busy', dl({ state: 'busy', canCheck: false }), [R ? / · загружаю новую базу…$/ : / · downloading a new base…$/, R ? /^загружаю…$/ : /^downloading…$/], null, null, null, null, ['cams:check']],
        ['update: none_yet', dl({ state: 'wait', why: 'none_yet' }), [R ? / · на сервере базы ещё нет, проверю через час$/ : /no base on the server yet/]],
        ['update: server_off', dl({ state: 'wait', why: 'server_off' }), [R ? / · на сервере камеры выключены$/ : /cameras are off on the server/]],
        ['update: server_old', dl({ state: 'wait', why: 'server_old' }), [R ? / · сервер без камер: обновите его$/ : /the server has no cameras/]],
        ['update: no_set', dl({ state: 'wait', why: 'no_set' }), [R ? / · на сервере нет нужного набора$/ : /no set for the car/]],
        ['update: too_big', dl({ state: 'wait', why: 'too_big' }), [R ? / · база с сервера больше 2 МБ — не беру$/ : /over 2 MB/]],
        // (the flash full at the start: no GPS until there is room)
        ['position: no room', pos({ state: 'error', why: 'full' }), [R ? /на флешке нет места: GPS подключится, как только оно появится/ : /no room on the flash: GPS is taken up as soon as there is some/, R ? /^На флешке нет места: GPS подключится, как только оно появится\.$/ : /^No room on the flash: GPS is taken up as soon as there is some\.$/]],
        ['update: bad_sha', dl({ state: 'wait', why: 'bad_sha' }), [R ? / · база пришла с ошибкой, повторю через час$/ : /came broken/]],
        ['update: not_gzip', dl({ state: 'wait', why: 'not_gzip' }), [R ? / · база пришла с ошибкой, повторю через час$/ : /came broken/]],
        ['update: bad_pack', dl({ state: 'wait', why: 'bad_pack:cc' }), [R ? / · база с сервера не читается: обновите Cat Clusters$/ : /cannot read the server's base/]],
        ['update: format', dl({ state: 'wait', why: 'format' }), [R ? / · база с сервера не читается: обновите Cat Clusters$/ : /cannot read the server's base/]],
        ['update: disk', dl({ state: 'wait', why: 'disk' }), [R ? / · не могу сохранить базу: нет места$/ : /no space/]],
        ['update: memory', dl({ state: 'wait', why: 'memory' }), [R ? / · новой базе не хватит памяти — работаю на прежней$/ : /not enough memory for the new base/]],
        ['update: crashed', dl({ state: 'wait', why: 'crashed' }), [R ? / · прошлая загрузка базы оборвалась — жду новую с сервера$/ : /broke off/]],
        ['update: net, offline', dl({ state: 'wait', why: 'net', up: 'offline' }), [R ? / · нет интернета — обновлю, когда появится$/ : / · no internet: updating when it comes$/]],
        ['update: refused', dl({ state: 'wait', why: 'refused', up: 'refused' }), [R ? / · сервер не принял машину$/ : /did not accept the car/]],
        ['update: tls', dl({ state: 'wait', why: 'tls', up: 'tls' }), [R ? / · сертификат сервера не подошёл$/ : /certificate/]],
        ['update: due', dl({ state: 'due', up: 'idle' }), [R ? / · обновлю, когда будет связь$/ : /updating when there is a link/]],
        ['update: checked yesterday', dl({ state: 'ok', checked: now() - 30 * 3600000 }), [R ? / · проверена вчера$/ : / · checked yesterday$/]],
        ['update: checked days ago', dl({ state: 'ok', checked: now() - 4 * 86400000 }), [new RegExp((R ? ' · проверена ' : ' · checked on ') + day(now() - 4 * 86400000) + '$')]],
        ['update: wait a minute', dl({ canCheck: false }), [R ? /^только что проверял — через минуту$/ : /^checked a moment ago: in a minute$/], null, null, null, null, ['cams:check']],
        // the base's line
        ['the built-in base', (v) => { Object.assign(v.data, { src: 'base', set: '', serial: null, built: '2026-12-16T21:21:00Z', rows: 3372, countries: 9, ageDays: 2 }); },
            [R ? /^База: встроенная, OpenStreetMap на 16\.12\.2026$/ : /^Base: built in, OpenStreetMap of 16\.12\.2026$/, R ? /^3 372 камеры в 9 странах · проверена сегодня в \d\d:\d\d$/ : /^3,372 cameras · 9 countries · checked today at \d\d:\d\d$/], [/Сербия и соседи;|Serbia and neighbours;/]],
        ['the built-in base, the server has none yet', (v) => { Object.assign(v.data, { src: 'base', set: '', serial: null, built: '2026-12-16T21:21:00Z', rows: 3372, countries: 9, ageDays: 2 }); Object.assign(v.dl, { state: 'wait', why: 'none_yet' }); },
            [R ? /^3 372 камеры в 9 странах · на сервере базы ещё нет, проверю через час$/ : /^3,372 cameras · 9 countries · no base on the server yet, checking in an hour$/]],
        ['the built-in base, downloading', (v) => { Object.assign(v.data, { src: 'base', set: '', serial: null, built: '2026-12-16T21:21:00Z', rows: 3372, countries: 9, ageDays: 2 }); Object.assign(v.dl, { state: 'busy', canCheck: false }); },
            [R ? /^3 372 камеры в 9 странах · загружаю новую базу…$/ : /^3,372 cameras · 9 countries · downloading a new base…$/]],
        ['the built-in base, old', (v) => { Object.assign(v.data, { src: 'base', built: '2026-09-01T00:00:00Z', ageDays: 108 }); }, [R ? /^, старая$/ : /^, old$/]],
        ['the server\'s base, old', (v) => { v.data.ageDays = 9; v.data.checked = now() - 9 * 86400000; }, [R ? /^, старая$/ : /^, old$/]],
        // paired, no base (the built-in one did not load, no pack yet: cams.js data.src 'none')
        ['no base', (v) => { Object.assign(v.data, { src: 'none', rows: 0, countries: 0 }); Object.assign(v.dl, { state: 'due', why: null }); }, [R ? /^Базы нет$/ : /^No base$/, R ? /^Нет базы камер$/ : /^No camera base$/, R ? /^База придёт с вашего сервера при следующей проверке\.$/ : /^The base comes from your server at the next check\.$/]],
        ['no base, none yet', (v) => { Object.assign(v.data, { src: 'none', rows: 0, countries: 0 }); Object.assign(v.dl, { state: 'wait', why: 'none_yet' }); }, [R ? /^Сервер ещё не прислал базу\.$/ : /^The server has not sent a base yet\.$/]],
        ['loading', (v) => { v.data.src = 'loading'; }, [R ? /^Загружаю базу…$/ : /^Loading the base…$/, R ? /^База: загружаю…$/ : /^Base: loading…$/]],
        // the left column's state
        ['cameras off', (v) => { v.pos.state = 'off'; v.dl.state = 'off'; }, [R ? /^Выключены$/ : /^Switched off$/, R ? /^Включите, чтобы предупреждать о камерах впереди\.$/ : /^Turn on to be warned/], null, null, { camsOn: false }],
        ['only the cluster', null, [R ? /^только на приборке$/ : /^on the cluster only$/, R ? /^На HUD: не показываю$/ : /^On the HUD: not shown$/], null, null, { camsWhere: 'cluster' }],
        ['only the HUD, nowhere', null, [R ? /^Вкл\., но на HUD негде показать$/ : /^On, but nowhere on the HUD$/, R ? /^На HUD: негде — HUD выключен, карты на нём нет$/ : /^On the HUD: nowhere/], null, null, { camsWhere: 'hud' }, null, null, (w) => { w.cams.show.route = () => ({ r: 'none', why: 'nowhere' }); }],
        // R4, where on the HUD
        ['HUD: woc', null, [R ? /^На HUD: рисует движок карты$/ : /^On the HUD: drawn by Maps on cluster$/], null, null, null, null, null, (w) => { w.cams.show.route = () => ({ r: 'woc', hudCam: 'on' }); }],
        ['HUD: woc without data', null, [R ? /^На HUD: движок карты не видит данных$/ : /gets no data/], null, null, null, null, null, (w) => { w.cams.show.route = () => ({ r: 'woc', hudCam: 'stale' }); w.cams.show.extras = { wrote: { cam: 'point' }, code: () => null }; }],
        ['HUD: own', null, [R ? /^На HUD: в раскладке Daily$/ : /^On the HUD: in the Daily layout$/], null, null, null, null, null, (w) => { w.cams.show.route = () => ({ r: 'own', name: 'Daily' }); }],
        ['HUD: woc 0.17', null, [R ? /^На HUD: этот движок карты камер не рисует$/ : /update Maps on cluster to 0\.18/], null, null, null, null, null, (w) => { w.cams.show.route = () => ({ r: 'none', why: 'oldWoc' }); }],
        ['HUD: directions off', null, [R ? /^На HUD: включите «Подсказки поворотов» в «Ещё › Вид HUD»$/ : /Turn directions/], null, null, null, null, null, (w) => { w.cams.show.route = () => ({ r: 'none', why: 'navOff' }); }],
        ['HUD: the folder taken', null, [R ? /^На HUD: папка занята другим приложением$/ : /belongs to another app/], null, null, null, null, null, (w) => { w.cams.show.route = () => ({ r: 'none', why: 'foreign' }); }],
        ['HUD: the file not written', null, [R ? /^На HUD: не могу записать файл для движка карты$/ : /^On the HUD: cannot write the file for Maps on cluster$/], null, null, null, null, null, (w) => { w.cams.show.route = () => ({ r: 'none', why: 'write', file: 'ENOSPC' }); }],
    ];
    for (const st of V) {
        const where = lang + ' cams [' + st[0] + ']';
        try {
            if (st[9]) PD.devOn = () => true;
            const w = await makeWorld({ name: where, lang, values: st[5] || undefined, cams: (v, svc, x) => { if (st[1]) st[1](v, svc, x); if (st[6]) st[6](v, svc, x); } });
            if (!w.page) continue;
            if (st[8]) st[8](w);
            await clock.tick(1100);
            const s = await open(w, 'cams');
            checkFrame(s, { view: 'cams', state: st[0] });
            (st[2] || []).forEach((re) => { if (!camsHas(s, re)) issue('cams', where, 'no ' + re); });
            (st[3] || []).forEach((re) => { if (s.has(re)) issue('cams', where, 'says ' + re); });
            (st[4] || []).forEach((k) => { if (s.keys.indexOf(k) < 0) issue('cams', where, 'no target ' + k); });
            (st[7] || []).forEach((k) => { if (s.keys.indexOf(k) >= 0) issue('cams', where, 'a target ' + k + ' (it must not be pressed now)'); });
            if (s.joined.indexOf(REC_KEY) >= 0 || /55[.,]75|37[.,]62/.test(s.joined)) issue('cams', where, 'a key or a position drawn');
            // L-6: a menu path in «…» with › and «Cat Clusters» never broken between lines
            s.texts.map((t) => String(t.s)).forEach((t) => {
                const open = t.lastIndexOf('«') > t.lastIndexOf('»') && / › /.test(t.slice(t.lastIndexOf('«')) + ' › ');
                if ((open && t.slice(t.lastIndexOf('«')).indexOf('›') >= 0) || / ›$/.test(t) || /(^| )Cat$/.test(t)) issue('cams', where, 'a line breaks a menu path or the name: "' + t + '"');
            });
            if (st[0] === 'position skipped, moving') {
                // pressed anyway (a stale frame): nothing happens
                const before = w.cams.svc.calls.filter((c) => c === 'retryPos').length;
                const b = s.targets.find((g) => g.key === 'cams:retry');
                if (b && typeof b.fn === 'function') { try { b.fn(); } catch (e) { /* seen below */ } }
                if (w.cams.svc.calls.filter((c) => c === 'retryPos').length !== before) issue('cams', where, '«Проверить снова» called retryPos() on the move');
            }
            if (/skipped$/.test(st[0])) {
                // «Проверить снова»: the service's retryPos() in this process, then the state goes its usual way
                const s2 = await pressKey(w, s, 'cams:retry');
                if (w.cams.svc.calls.indexOf('retryPos') < 0) issue('cams', where, '«Проверить снова» did not call retryPos()');
                if (!s2.has(R ? /^подключаюсь к машине…$/ : /^connecting to the car…$/) || s2.keys.indexOf('cams:retry') >= 0) issue('cams', where, 'after «Проверить снова»: not «подключаюсь к машине…» without the button');
                checkFrame(s2, { view: 'cams', state: st[0] + ', pressed' });
            }
            if (/^no key/.test(st[0])) {
                // the row «Сервер» opens «Сервер» (page_server.js); Back comes back here
                const s2 = await pressKey(w, s, 'cams:server');
                if (!s2.has(R ? /^АДРЕС$/ : /^ADDRESS$/)) issue('cams', where, 'the row «Сервер» did not open «Сервер»: ' + clip(s2.all.join(' / '), 160));
                const r = await back(w);
                if (!r.s.keys.some((k) => k === 'cams:server')) issue('cams', where, 'Back from «Сервер» did not come back to «Камеры»');
                const t1 = textOf(s, R ? /^Сервер не принял ключ машины$/ : /^The server did not accept the car's key$/);
                if (/refused/.test(st[0]) && !(t1 && String(t1.color).toLowerCase() === CAMS_TONE.amber)) issue('cams', where, 'the refusal\'s line not amber');
            }
            if (st[0] === 'position ok 3 Hz') {
                // «Обновить базу сейчас»: checkNow(); the answer 'wait' leaves it off with its note
                w.cams.svc.checkAnswer = 'wait';
                const s2 = await pressKey(w, s, 'cams:check');
                if (w.cams.svc.calls.indexOf('checkNow') < 0) issue('cams', where, '«Обновить базу сейчас» did not call checkNow()');
                if (s2.keys.indexOf('cams:check') >= 0 || !s2.has(R ? /^только что проверял — через минуту$/ : /^checked a moment ago: in a minute$/)) issue('cams', where, 'after checkNow() said wait: the button still on, or no «только что проверял»');
            }
        } catch (e) { issue('cams', where, e.message.split('\n')[0]); } finally { PD.devOn = devOn0; }
    }
    // B3 (0.36): the cameras' show is «Демо»'s: why it can't start or why it stopped, under its button there
    const SHOW = [
        ['cameras off', null, [R ? /^камеры выключены$/ : /^cameras are off$/], { camsOn: false }],
        ['only the HUD', null, [R ? /^на приборке не показываю: «Показывать на» — HUD$/ : /^not on the cluster: Show on is HUD$/], { camsWhere: 'hud' }],
        ['moving', (w) => { eng(w, 'cluster').camsDemoBlocked = () => 'moving'; }, [R ? /^Остановитесь, чтобы показать демо$/ : /^Stop the car to play the demo$/]],
        ['a real BMW message', (w) => { eng(w, 'cluster').camsDemoBlocked = () => 'real'; }, [R ? /^Сейчас на приборах настоящее сообщение BMW$/ : /real BMW message/]],
        ['stopped, cameras off', (w) => { eng(w, 'cluster').camsDemoEnded = () => ({ why: 'x', key: 'camsOff', at: Date.now(), ago: 1000 }); }, [R ? /^Показ остановлен: камеры выключены$/ : /^Stopped: the cameras went off$/]],
    ];
    for (const st of SHOW) {
        const where = lang + ' p9 [cams show: ' + st[0] + ']';
        try {
            const w = await makeWorld({ name: where, lang, values: st[3] || undefined });
            if (!w.page) continue;
            if (st[1]) st[1](w);
            await clock.tick(1100);
            const s = await open(w, 'p9');
            checkFrame(s, { view: 'p9', state: 'cams show ' + st[0] });
            st[2].forEach((re) => { if (!camsHas(s, re)) issue('cams', where, 'no ' + re); });
            if (/^stopped/.test(st[0]) ? s.keys.indexOf('camsDemo') < 0 : s.keys.indexOf('camsDemo') >= 0) issue('cams', where, 'camsDemo ' + (/^stopped/.test(st[0]) ? 'not pressable' : 'pressable'));
        } catch (e) { issue('cams', where, e.message.split('\n')[0]); }
    }
    // «Показать на приборке» («Демо», B3 0.36) on the real cluster engine: it starts, says its step, stops; it stops the others
    try {
        const w = await makeWorld({ name: lang + ' cams show', lang });
        await clock.tick(1100);
        let s = await open(w, 'p9');
        const c = eng(w, 'cluster');
        const why = c.camsDemoBlocked();
        s = await pressKey(w, s, 'demo:alerts');
        const alerts = c.alertsDemoPlaying();
        s = await pressKey(w, s, 'camsDemo');
        await clock.tick(5900);
        s = await frame(w);
        checkFrame(s, { view: 'p9', state: 'show playing' });
        ok(alerts && !c.alertsDemoPlaying(), lang + ': «Показать на приборке» in «Демо» stops BMW\'s warnings first (one show at a time)');
        ok(why === null && c.camsDemoPlaying() && s.has(R ? /^Остановить показ$/ : /^Stop the show$/) && s.has(R ? /^Шаг 2 из 5: быстрее лимита$/ : /^Step 2 of 5: over the limit$/),
            lang + ': «Показать на приборке» starts the cameras\' show on the cluster: «Остановить показ», «Шаг 2 из 5: быстрее лимита» at 6 s', String(why) + ' ' + c.camsDemoPlaying());
        s = await pressKey(w, s, 'camsDemo');
        ok(!c.camsDemoPlaying() && s.has(R ? /^Показать на приборке$/ : /^Show on the cluster$/), lang + ': pressed again, it stops');
    } catch (e) { fail(lang + ' cams show', e.message.split('\n')[0]); }
    // E. «Камеры: страны» on the sets of §V.6 (nothing cut, nothing past the bottom, no empty glyph: checkFrame), both HUDs
    const mode = (cc, m, mob) => (v) => { const x = v.countries.find((y) => y.cc === cc); x.mode = m; if (mob !== undefined) x.mobile = mob; if (x.rows === 0 && m !== 'off') x.rows = 120; };
    const SETS = [
        ['the server\'s defaults', null, [R ? /^ПРЕДУПРЕЖДАЮ \(37\)$/ : /^WARNING \(37\)$/, R ? /^Франция, Монако: точное место показывать нельзя, вместо него — участок дороги\.$/ : /^France, Monaco: the exact place/,
            R ? /^Норвегия: о мобильных камерах предупреждать нельзя\.$/ : /^Norway: mobile cameras may not be warned of\.$/, R ? /Швейцария: запрещено полностью, даже в телефоне\. Лихтенштейн — считаем так/ : /Liechtenstein: taken as the/,
            R ? /Босния и Герцеговина, Северная Македония, Словакия, Кипр: закон неясен/ : /Bosnia and Herzegovina, North Macedonia, Slovakia, Cyprus: the law is/, R ? /^КАК ВКЛЮЧИТЬ$/ : /^HOW TO TURN ON$/,
            R ? /Дания \(\?\) · 25/ : /Denmark \(\?\) · 25/, R ? /^· N — камер в базе меньше 100: почти пусто, смотрите на знаки\.$/ : /fewer than 100 cameras/], [/хотя там запрещено|banned there:/]],
        ['all 56 in their defaults', (v) => { v.countries.forEach((x) => { if (x.mode !== 'off') x.rows = 300; }); }, [R ? /^ПРЕДУПРЕЖДАЮ \(40\)$/ : /^WARNING \(40\)$/]],
        ['BA and SK on', (v) => { mode('BA', 'warn')(v); mode('SK', 'warn')(v); }, [R ? /Босния и Герцеговина\* \(\?\)/ : /Bosnia and Herzegovina\* \(\?\)/, R ? /^\* включено на вашем сервере$/ : /^\* turned on at your server$/,
            R ? /Северная Македония, Кипр: закон неясен — выключено по умолчанию\./ : /North Macedonia, Cyprus: the law is unclear/], [/хотя там запрещено|banned there:/]],
        ['DE on', mode('DE', 'warn'), [R ? /хотя там запрещено: Германия\./ : /though it is banned there: Germany\./], [/водителю нельзя|may not use it/]],
        ['FR warn, NO mobile, DE on', (v) => { mode('FR', 'warn')(v); mode('NO', 'warn', true)(v); mode('DE', 'warn')(v); },
            [R ? /хотя там запрещено: Германия, Франция \(точные места\), Норвегия \(мобильные\)\./ : /banned there: Germany, France \(exact places\), Norway \(mobile\)\./]],
        ['MC zone only', mode('FR', 'warn'), [R ? /^Монако: точное место показывать нельзя/ : /^Monaco: the exact place/]],
        ['it_bz', (v) => { v.data.note = 'it_bz'; }, [R ? /^Италия: мобильные места не показываю — на вашем сервере включены посты дня Южного Тироля \(«Источники»\)\.$/ : /^Italy: no mobile spots/]],
        ['every country warn, 25 rows', (v) => { v.countries.forEach((x) => { x.mode = 'warn'; x.mobile = true; x.rows = 25; }); }, [R ? /Сербия · 25/ : /Serbia · 25/, R ? /^· N — камер в базе меньше 100/ : /fewer than 100/]],
        ['a country off at the owner\'s server', mode('AT', 'off'), [R ? /^Австрия: выключено на вашем сервере\.$/ : /^Austria: turned off at your server\.$/]],
        ['the built-in base', (v) => { v.data.src = 'base'; v.data.attr = '© OpenStreetMap contributors, ODbL'; v.countries.forEach((x) => { if (['RS', 'HR', 'HU', 'GR', 'RO', 'SI', 'BG', 'AL', 'ME'].indexOf(x.cc) < 0) x.rows = 0; }); },
            [R ? /^Остальные страны — с базой с вашего сервера\.$/ : /^Other countries come with your server's base\.$/]],
    ];
    for (const hud of ['800x480', '480x240']) {
        for (const st of SETS) {
            const where = lang + ' camsCountries [' + st[0] + ' ' + hud + ']';
            try {
                const w = await makeWorld({ name: where, lang, hud, cams: st[1] || undefined });
                if (!w.page) continue;
                await clock.tick(1100);
                const s = await open(w, 'camsCountries');
                checkFrame(s, { view: 'camsCountries', state: st[0] });
                (st[2] || []).forEach((re) => { if (!camsHas(s, re)) issue('cams', where, 'no ' + re); });
                (st[3] || []).forEach((re) => { if (s.has(re)) issue('cams', where, 'says ' + re); });
                if (s.targets.length !== 1) issue('cams', where, s.targets.length + ' targets (only «‹ Назад»)');
                const low = s.texts.filter((t) => !t.frame).reduce((a, t) => Math.max(a, t.y + t.size * 0.25), 0);
                if (low > s.bottom + 1) issue('cams', where, 'a text under the bottom (' + Math.round(low) + ' > ' + s.bottom + ')');
            } catch (e) { issue('cams', where, e.message.split('\n')[0]); }
        }
    }
    // no base: one line instead of the columns
    try {
        const w = await makeWorld({ name: lang + ' camsCountries no base', lang, cams: (v) => { v.data.src = 'none'; } });
        await clock.tick(1100);
        const s = await open(w, 'camsCountries');
        checkFrame(s, { view: 'camsCountries', state: 'no base' });
        ok(s.has(R ? /^Базы нет — список стран появится вместе с ней\.$/ : /^No base: the list of countries comes with it\.$/) && !s.has(R ? /ПРЕДУПРЕЖДАЮ/ : /WARNING/), lang + ': «Камеры: страны» without a base: «Базы нет — список стран появится вместе с ней.»');
    } catch (e) { fail(lang + ' camsCountries no base', e.message.split('\n')[0]); }
    // the developer details: «Cams: …» after «Runs», and without the cameras «Cams: did not start (see the log)»
    for (const none of [false, true]) {
        try {
            const w = await makeWorld({ name: lang + ' details cams ' + none, lang, cams: none ? null : undefined });
            await clock.tick(1100);
            const s = await open(w, 'details');
            const re = none ? /^Cams: did not start \(see the log\)$/ : /^Cams: on \(both\) · position ok 3\.1\/s nav · base server europe #57 43159, built \d{4}-\d\d-\d\d · sync ok \d{4}-\d\d-\d\d \d\d:\d\d · HUD /;
            ok(s.has(re), lang + ': «Подробности»: ' + (none ? 'Cams: did not start' : 'the line Cams: on (both) · position … · base … · sync … · HUD …'), clip(s.all.filter((x) => /^Cams/.test(x)).join(' | '), 200));
        } catch (e) { fail(lang + ' details cams', e.message.split('\n')[0]); }
    }
}

/* ---------------- 0.34.0: «Ещё › G-метр» › «Шар перегрузок» (Track's G-ball, the cluster's c_gBall) ---------------- */

/** The G-ball's note as the view draws it: the grey lines under its row (x 292, baselines 150 and 178). */
function gBallNote(s) { return s.texts.filter((t) => !t.frame && Math.abs(t.x - 292) <= 1 && t.y > 130 && t.y < 200).map((t) => t.s); }
/** The settings that changed between two copies of a world's store values. */
function storeDiff(a, b) { return Object.keys(Object.assign({}, a, b)).filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k])); }
/** The chip with key k lit (its text white on blue) or not; null when there is no such chip. */
function chipLit(s, k) { const i = s.keys.indexOf(k); if (i < 0) return null; const t = s.inTarget[i][0]; return !!t && String(t.color).toLowerCase() === '#ffffff'; }
// the notes (CONTRACT-034 §G.6, first match), the demo's SPORT that must not count as the car's (nor hide the car's
// own mode, said while the demo plays), and ECO PRO; 0.36.0: «SPORT и SPORT+» (the default) in SPORT INDIVIDUAL (no ball),
// SPORT PLUS (the ball), SPORT (the ball); «любой SPORT» in SPORT INDIVIDUAL (the ball) and in COMFORT
const GBALL_NOTES = [
    ['never', { c_gBall: 'never' }, null, 'Track как раньше: музыка или поездка.', 'Track as before: music or the trip.'],
    ['always, GT3 now', { c_gBall: 'always', c_byMode: false, c_hudLayout: 'gt3' }, null, 'Шар есть только в теме Track. Сейчас: GT3.', 'The ball is only in the Track theme. Now: GT3.'],
    ['always', { c_gBall: 'always' }, null, 'Шар в Track всегда, вместо музыки и поездки.', 'The ball is in Track always, instead of music and the trip.'],
    ['M in SPORT', { c_byMode: true, c_inSport: 'm' }, null, 'В SPORT у вас тема M: шар есть только в Track.', 'In SPORT your theme is M: the ball is only in Track.'],
    ['a mode not known', {}, (c) => { c.driveRaw = 'X9'; }, 'Машина присылает незнакомый режим езды. Если в SPORT шара нет, выберите «всегда».',
        'The car sends a drive mode we do not know. If there is no ball in SPORT, pick "always".'],
    ['no mode yet', {}, null, 'Машина пока не сообщила режим езды. Если в SPORT шара нет, выберите «всегда».', 'The car has not said its drive mode yet. If there is no ball in SPORT, pick "always".'],
    ['no mode yet, the demo in SPORT', {}, (c) => { c._demoHooks().drive('sport'); }, 'Машина пока не сообщила режим езды. Если в SPORT шара нет, выберите «всегда».',
        'The car has not said its drive mode yet. If there is no ball in SPORT, pick "always".'],
    ['SPORT', {}, (c) => { c._driveMode('sport', null, 1); }, 'Сейчас SPORT: шар в Track вместо музыки и поездки.', 'SPORT now: the ball is in Track instead of music and the trip.'],
    ['SPORT PLUS', {}, (c) => { c._driveMode('sport', 'plus', 2); }, 'Сейчас SPORT PLUS: шар в Track вместо музыки и поездки.', 'SPORT PLUS now: the ball is in Track instead of music and the trip.'],
    ['SPORT INDIVIDUAL', {}, (c) => { c._driveMode('sport', 'individual', 'SPORT_INDIVIDUAL'); },
        'Сейчас SPORT INDIVIDUAL: шара нет, в Track музыка или поездка. Чтобы шар был и здесь, выберите «любой SPORT».',
        'SPORT INDIVIDUAL now: no ball, Track shows music or the trip. For the ball here too, pick "any SPORT".'],
    ['SPORT INDIVIDUAL from the car, the demo in SPORT', {}, (c) => { c._demoHooks().drive('sport'); c._driveMode('sport', 'individual', 3); },
        'Сейчас SPORT INDIVIDUAL: шара нет, в Track музыка или поездка. Чтобы шар был и здесь, выберите «любой SPORT».',
        'SPORT INDIVIDUAL now: no ball, Track shows music or the trip. For the ball here too, pick "any SPORT".'],
    ['SPORT INDIVIDUAL, any SPORT', { c_gBall: 'sport' }, (c) => { c._driveMode('sport', 'individual', 3); },
        'Сейчас SPORT INDIVIDUAL: шар в Track вместо музыки и поездки.', 'SPORT INDIVIDUAL now: the ball is in Track instead of music and the trip.'],
    ['COMFORT', {}, (c) => { c._driveMode('comfort', null, 0); }, 'Сейчас COMFORT. Шар появится в Track в SPORT и SPORT+; если нет — выберите «всегда».',
        'COMFORT now. The ball shows in Track in SPORT and SPORT+; if not, pick "always".'],
    ['COMFORT, any SPORT', { c_gBall: 'sport' }, (c) => { c._driveMode('comfort', null, 0); }, 'Сейчас COMFORT. Шар появится в Track в SPORT; если нет — выберите «всегда».',
        'COMFORT now. The ball shows in Track in SPORT; if not, pick "always".'],
    ['COMFORT from the car, the demo in SPORT', {}, (c) => { c._demoHooks().drive('sport'); c._driveMode('comfort', null, 0); },
        'Сейчас COMFORT. Шар появится в Track в SPORT и SPORT+; если нет — выберите «всегда».', 'COMFORT now. The ball shows in Track in SPORT and SPORT+; if not, pick "always".'],
    ['ECO PRO', {}, (c) => { c._driveMode('eco', null, 2); }, 'Сейчас ECO PRO. Шар появится в Track в SPORT и SPORT+; если нет — выберите «всегда».',
        'ECO PRO now. The ball shows in Track in SPORT and SPORT+; if not, pick "always".'],
    // 0.36.0 (R-B2-1): SPORT INDIVIDUAL's own theme (c_inSportInd) decides there: Cruise (no ball whatever c_gBall says, the
    // car's mode also while the demo plays SPORT); Track in SPORT INDIVIDUAL, M in SPORT (the ball under «любой SPORT»);
    // SPORT itself still SPORT's Track
    ['SPORT INDIVIDUAL in Cruise', { c_byMode: true, c_inSport: 'track', c_inSportInd: 'cruise' }, (c) => { c._driveMode('sport', 'individual', 3); },
        'В SPORT INDIVIDUAL у вас тема Cruise: шар есть только в Track.', 'In SPORT INDIVIDUAL your theme is Cruise: the ball is only in Track.'],
    ['SPORT INDIVIDUAL in Cruise, any SPORT', { c_byMode: true, c_inSport: 'track', c_inSportInd: 'cruise', c_gBall: 'sport' }, (c) => { c._driveMode('sport', 'individual', 3); },
        'В SPORT INDIVIDUAL у вас тема Cruise: шар есть только в Track.', 'In SPORT INDIVIDUAL your theme is Cruise: the ball is only in Track.'],
    ['SPORT INDIVIDUAL in Cruise from the car, the demo in SPORT', { c_byMode: true, c_inSport: 'track', c_inSportInd: 'cruise' },
        (c) => { c._driveMode('sport', 'individual', 3); c._demoHooks().drive('sport'); },
        'В SPORT INDIVIDUAL у вас тема Cruise: шар есть только в Track.', 'In SPORT INDIVIDUAL your theme is Cruise: the ball is only in Track.'],
    ['SPORT, SPORT INDIVIDUAL in Cruise', { c_byMode: true, c_inSport: 'track', c_inSportInd: 'cruise' }, (c) => { c._driveMode('sport', null, 1); },
        'Сейчас SPORT: шар в Track вместо музыки и поездки.', 'SPORT now: the ball is in Track instead of music and the trip.'],
    ['SPORT INDIVIDUAL in Track, M in SPORT, any SPORT', { c_byMode: true, c_inSport: 'm', c_inSportInd: 'track', c_gBall: 'sport' }, (c) => { c._driveMode('sport', 'individual', 3); },
        'Сейчас SPORT INDIVIDUAL: шар в Track вместо музыки и поездки.', 'SPORT INDIVIDUAL now: the ball is in Track instead of music and the trip.'],
    ['SPORT INDIVIDUAL in Track, M in SPORT', { c_byMode: true, c_inSport: 'm', c_inSportInd: 'track' }, (c) => { c._driveMode('sport', 'individual', 3); },
        'Сейчас SPORT INDIVIDUAL: шара нет, в Track музыка или поездка. Чтобы шар был и здесь, выберите «любой SPORT».',
        'SPORT INDIVIDUAL now: no ball, Track shows music or the trip. For the ball here too, pick "any SPORT".'],
    ['SPORT PLUS, M in SPORT, Track in SPORT INDIVIDUAL', { c_byMode: true, c_inSport: 'm', c_inSportInd: 'track' }, (c) => { c._driveMode('sport', 'plus', 2); },
        'В SPORT PLUS у вас тема M: шар есть только в Track.', 'In SPORT PLUS your theme is M: the ball is only in Track.'],
];
async function gBallViews() {
    const T = '0.34.0 G-ball';
    // G-P7 app.json, main.js and the kit's catalog
    const set = APP_JSON.settings, at = set.findIndex((x) => x.key === 'c_gBall');
    ok(at > 0 && JSON.stringify(set[at]) === JSON.stringify({ key: 'c_gBall', label: 'Cluster: G-ball in Track', type: 'choice', hidden: true, default: 'sportplus', reset: 1,
        options: [['sportplus', 'In SPORT and SPORT+'], ['sport', 'In any SPORT'], ['always', 'Always'], ['never', 'Never']] }) &&
        set[at - 1].key === 'c_badgeBMW' && set[at + 1].key === 'h_on', T + ' G-P7: app.json c_gBall (0.36.0: in SPORT and SPORT+ by default, "reset": 1; in any SPORT, always, never), right after c_badgeBMW',
        JSON.stringify(set[at]));
    ok(ENGINES.cluster.own.indexOf('gBall') >= 0 && ENGINES.hud.own.indexOf('gBall') < 0 && SHARED_KEYS.indexOf('gBall') < 0, T + ' G-P7: main.js: "gBall" the cluster\'s own, not the HUD\'s, not shared');
    i18n.forceLanguage('ru');
    const cat = [['Cluster: G-ball in Track', 'Приборы: шар перегрузок в Track'], ['In SPORT and SPORT+', 'В SPORT и SPORT+'], ['In any SPORT', 'В любом SPORT'], ['Always', 'Всегда'],
        ['Never', 'Никогда']].filter((x) => i18n.t(x[0]) !== x[1]);
    const camWords = [];
    set.filter((x) => /^cams/.test(x.key)).forEach((x) => { camWords.push(x.label); (x.options || []).forEach((o) => camWords.push(String(o[1]))); });
    const camList = Array.from(new Set(camWords)), camBad = camList.filter((x) => latinLeft(i18n.t(x)) || (i18n.t(x) === x && x !== 'HUD'));
    i18n.forceLanguage('en');
    ok(!cat.length && camList.length === 19 && !camBad.length, T + ' G-P7: the kit\'s catalog (All settings): «Приборы: шар перегрузок в Track», «В SPORT и SPORT+», «В любом SPORT», «Всегда», «Никогда»; the 19 cameras\' labels still Russian',
        JSON.stringify([cat, camList.length, camBad]));
    // G-P1 the row: «Шар перегрузок», four chips, the one set lit; a press writes c_gBall alone
    let w = await makeWorld({ name: T + ' row', lang: 'ru' });
    await clock.tick(1100);
    let s = await open(w, 'p7');
    checkFrame(s, { view: 'p7', state: 'G-ball' });
    const row = s.texts.find((t) => !t.frame && t.s === 'Шар перегрузок');
    const chips = ['sportplus', 'sport', 'always', 'never'].map((v) => 'opt:gBall:' + v), labels = chips.map((k) => s.keys.indexOf(k) >= 0 ? s.label(s.keys.indexOf(k)) : null);
    const lastChip = s.targets[s.keys.indexOf(chips[3])];
    ok(!!row && row.y === 98 && JSON.stringify(s.keys.slice(1, 5)) === JSON.stringify(chips) && JSON.stringify(labels) === JSON.stringify(['SPORT и SPORT+', 'любой SPORT', 'всегда', 'никогда']) &&
        chipLit(s, chips[0]) === true && chipLit(s, chips[1]) === false && chipLit(s, chips[2]) === false && chipLit(s, chips[3]) === false &&
        !!lastChip && lastChip.x + lastChip.w <= 292 + 820,
        T + ' G-P1: «Ещё › G-метр» starts with «Шар перегрузок» and «SPORT и SPORT+» (lit), «любой SPORT», «всегда», «никогда», all in the card\'s 820 px',
        JSON.stringify([row && row.y, s.keys.slice(0, 6), labels, lastChip && lastChip.x + lastChip.w]));
    const pressed = [];
    for (const v of ['sport', 'always', 'never', 'sportplus']) {
        const before = Object.assign({}, w.store.values);
        s = await pressKey(w, s, 'opt:gBall:' + v);
        const diff = storeDiff(before, w.store.values);
        pressed.push([v, diff.join(','), w.store.get('c_gBall'), chips.map((k) => chipLit(s, k))]);
    }
    ok(pressed.length === 4 && pressed.every((p, i) => p[1] === 'c_gBall' && p[2] === p[0] && JSON.stringify(p[3]) === JSON.stringify([3, 0, 1, 2].map((j) => j === i))),
        T + ' G-P1: each chip writes c_gBall alone and lights itself', JSON.stringify(pressed));
    // G-P3 the scale and the trail: two lists side by side, «1,2 g» and «2 с»; a pick writes its own key alone
    const ri = s.keys.indexOf('set:gRange'), ti = s.keys.indexOf('set:gTrail');
    const rowsOk = ri >= 0 && ti >= 0 && /Шкала/.test(s.label(ri)) && /1,2 g/.test(s.label(ri)) && /След/.test(s.label(ti)) && /2 с/.test(s.label(ti)) &&
        s.targets[ri].y === s.targets[ti].y && s.targets[ti].x > s.targets[ri].x;
    s = await pressKey(w, s, 'set:gRange');
    const rPicks = s.keys.filter((k) => /^pick:\d/.test(k)), rTexts = rPicks.map((k) => s.label(s.keys.indexOf(k)));
    let before = Object.assign({}, w.store.values);
    s = await pressKey(w, s, 'pick:1.5');
    const rDiff = storeDiff(before, w.store.values);
    s = await pressKey(w, s, 'set:gTrail');
    const tPicks = s.keys.filter((k) => /^pick:\d/.test(k)), tTexts = tPicks.map((k) => s.label(s.keys.indexOf(k)));
    before = Object.assign({}, w.store.values);
    s = await pressKey(w, s, 'pick:4');
    const tDiff = storeDiff(before, w.store.values);
    ok(rowsOk && rPicks.join(' ') === 'pick:0.8 pick:1 pick:1.2 pick:1.5 pick:2' && rTexts.join(' / ') === '0,8 g / 1,0 g / 1,2 g / 1,5 g / 2,0 g' && rDiff.join() === 'gRange' &&
        w.store.get('gRange') === 1.5 && tPicks.join(' ') === 'pick:0 pick:1 pick:2 pick:4' && tTexts.join(' / ') === 'выкл. / 1 с / 2 с / 4 с' && tDiff.join() === 'gTrail' && w.store.get('gTrail') === 4,
        T + ' G-P3: «Шкала · 1,2 g» and «След · 2 с» side by side; their lists are the options (0,8-2,0 g; выкл., 1, 2, 4 с); a pick writes gRange / gTrail alone',
        JSON.stringify([rowsOk, rTexts, rDiff, tTexts, tDiff]));
    dispose(w);
    // G-P2 / G-P6 every note in Russian and English, two lines at most, the view under the software path's 512 px
    const notes = [], low = [];
    for (const lang of ['ru', 'en']) {
        for (const n of GBALL_NOTES) {
            w = await makeWorld({ name: T + ' ' + lang + ' ' + n[0], lang, hud: lang === 'ru' ? '480x240' : '800x480', values: n[1] });
            if (!w.page) { notes.push(lang + ' ' + n[0] + ': no page'); continue; }
            if (n[2]) n[2](eng(w, 'cluster'));
            await clock.tick(1100);
            s = await open(w, 'p7');
            checkFrame(s, { view: 'p7', state: 'G-ball: ' + n[0] });
            const got = gBallNote(s), want = lang === 'ru' ? n[3] : n[4];
            if (got.length > 2 || got.join(' ') !== want) notes.push(lang + ' ' + n[0] + ': ' + JSON.stringify(got));
            const bottom = Math.max.apply(null, s.texts.filter((t) => !t.frame && t.x < 292 + 820).map((t) => { const b = box(t); return b.y + b.h; }));
            const tb = Math.max.apply(null, s.targets.filter((g) => g.x < 292 + 820).map((g) => g.y + g.h));
            const chip4 = s.targets[s.keys.indexOf('opt:gBall:never')];   // 0.36.0: the four chips inside the card in either language
            if (!chip4 || chip4.x + chip4.w > 292 + 820) low.push(lang + ' ' + n[0] + ' chips end at ' + (chip4 && Math.round(chip4.x + chip4.w)));
            if (bottom > 512 || tb > 512) low.push(lang + ' ' + n[0] + ' ' + Math.round(bottom) + '/' + Math.round(tb));
            dispose(w);
        }
    }
    ok(!notes.length && GBALL_NOTES.length === 23, T + ' G-P2: the 23 states\' notes (never; always out of Track; always; another theme in SPORT; a mode not known; no mode yet, also with the demo in SPORT; SPORT; SPORT PLUS; SPORT INDIVIDUAL under «SPORT и SPORT+» (also from the car while the demo plays SPORT) and «любой SPORT»; COMFORT under both, also from the car while the demo plays SPORT; ECO PRO; 0.36.0 SPORT INDIVIDUAL\'s own theme: Cruise there under both (also from the car while the demo plays SPORT), SPORT still Track; Track there with M in SPORT under both, SPORT PLUS then M) in Russian and English, whole in two lines at most',
        notes.slice(0, 6).join(' | '));
    // every note above is one line at 820 px (the longest, «Машина присылает…», 819 px): a note of two lines, made up here
    // (note 6 twice over), moves the rest 28 px down; the card still ends above 512 px
    const K6 = 'The car has not said its drive mode yet. If there is no ball in SPORT, pick "always".', ru6 = PAGE_TEXT.RU[K6];
    PAGE_TEXT.RU[K6] = ru6 + ' ' + ru6;
    try {
        w = await makeWorld({ name: T + ' a note of two lines', lang: 'ru', hud: '480x240' });
        await clock.tick(1100);
        s = await open(w, 'p7');
        const two = gBallNote(s), b2 = Math.max.apply(null, s.texts.filter((t) => !t.frame && t.x < 292 + 820).map((t) => { const b = box(t); return b.y + b.h; }));
        const card = s.targets[s.keys.indexOf('g:reset')];
        if (two.length !== 2 || b2 > 512 || !card || card.y !== 336 + 10) low.push('two lines: ' + two.length + ' lines, bottom ' + Math.round(b2) + ', Reset at ' + (card && card.y));
        dispose(w);
    } finally { PAGE_TEXT.RU[K6] = ru6; }
    ok(!low.length, T + ' G-P6: the view\'s left column ends above 512 px (the software path\'s bottom) with a note of one line and of two (the card at 336); 0.36.0: the four chips end inside the 820 px card (ru, en)', low.join(' | '));
    // G-P4 no cluster engine: no G-ball row; the scale and the trail first
    w = await makeWorld({ name: T + ' no cluster', lang: 'ru', noCluster: true });
    await clock.tick(1100);
    s = await open(w, 'p7');
    checkFrame(s, { view: 'p7', state: 'G-ball, no cluster engine' });
    const r4 = s.keys.indexOf('set:gRange');
    ok(!s.keys.some((k) => /^opt:gBall:/.test(k)) && !s.has(/Шар перегрузок/) && r4 === 1 && s.targets[r4].y === 56, T + ' G-P4: no cluster engine: no «Шар перегрузок» row, «Шкала» first at y 56',
        JSON.stringify(s.keys.slice(0, 4)));
    // G-P5 the tile on «Ещё»: the ball's choice and the scale; without the cluster engine as before
    const tile = async (o) => {
        const x = await makeWorld(Object.assign({ name: T + ' tile ' + JSON.stringify(o), lang: 'ru' }, o));
        await clock.tick(1100);
        const m = await open(x, 'more'), i = find(m, /G-метр/), t = i >= 0 ? m.label(i) : '';
        dispose(x);
        return t;
    };
    const tiles = [await tile({}), await tile({ values: { c_gBall: 'sport' } }), await tile({ values: { c_gBall: 'always' } }), await tile({ values: { c_gBall: 'never' } }), await tile({ noCluster: true })];
    ok(/шар в SPORT и SPORT\+ · шкала 1,2 g$/.test(tiles[0]) && /шар в любом SPORT · шкала 1,2 g$/.test(tiles[1]) && /шар всегда · шкала 1,2 g$/.test(tiles[2]) && /без шара · шкала 1,2 g$/.test(tiles[3]) &&
        /шкала 1,2 g · след 2 с$/.test(tiles[4]),
        T + ' G-P5: the «G-метр» tile: «шар в SPORT и SPORT+ · шкала 1,2 g», «шар в любом SPORT · …», «шар всегда · …», «без шара · …»; without the cluster engine «шкала 1,2 g · след 2 с»', JSON.stringify(tiles));
    dispose(w);
}

/* ---------------- 0.34.0 H-C: «Карта на HUD», the Auto layout, the HUD engine stepping aside (CONTRACT-034 §C.5, §C.10) ---------------- */

const SMART_GREY = '#8a96a8', SMART_AMBER = '#f0a830';
/** As main.js and Maps on cluster 0.19 would have it: the cluster's waze.js has the render's status (fresh), the HUD
 *  engine reads it through wocPeer and steps aside, or comes back, at once (hud.js _wocCheck). */
function wocHold(w, status) {
    const c = eng(w, 'cluster'), h = eng(w, 'hud');
    const WocCtl = require(path.join(SHARED, 'woc_ctl.js'));
    const mono = () => { const t = process.hrtime(); return t[0] * 1000 + t[1] / 1e6; };
    if (c && c.waze) { c.waze.st = WocCtl.statusOf(status); c.waze.stAt = mono(); }
    if (h && c) { h.wocPeer = c; h._wocCheck(); }
}
/** The texts drawn in colour col (lowercase hex) that match re. */
function inColour(s, re, col) { return s.texts.filter((t) => !t.frame && re.test(t.s) && String(t.color).toLowerCase() === col); }
async function smartHudViews(lang) {
    const R = lang === 'ru', T = lang + ' 0.34.0 «Карта на HUD» and Auto';
    const seen = [];                     // every text of this part's frames (Russian: no «огни»)
    const frameOf = async (w, name, view, state) => {
        const s = view === 'main' ? await goMain(w) : await open(w, view);
        checkFrame(s, { view, state });
        s.all.forEach((x) => seen.push(x));
        return s;
    };
    const base = { c_mapInTheme: true, c_hudLayout: 'track', c_byMode: false, h_byMode: false };
    // 1. «Карта»: the row by the render's field, and «Только с маршрутом»'s hint and «Поставить «Авто»» by the HUD's layout
    const HUDS = [['Daily', { h_hudLayout: 'daily' }, R ? 'Без маршрута — раскладка Daily' : 'Without a route: the Daily layout', true],
        ['Auto', { h_hudLayout: 'auto' }, R ? 'Без маршрута — раскладка «Авто»' : 'Without a route: the Auto layout', false],
        ['by mode', { h_byMode: true }, R ? 'Без маршрута — как в «Темах по режимам»' : 'Without a route: as in Themes by mode', false],
        ['HUD off', { h_on: false }, R ? 'Без маршрута — штатный HUD, без камер' : 'Without a route: BMW\'s HUD, no cameras', true],
        ['HUD off, no cameras', { h_on: false, camsOn: false }, R ? 'Без маршрута — штатный HUD BMW' : 'Without a route: BMW\'s own HUD', true],
        ['Daily, directions off', { h_hudLayout: 'daily', h_navDirections: 'off' }, R ? 'Без маршрута камер на HUD нет' : 'Without a route: no cameras on the HUD', true],
        ['a calibration (grid)', { h_hudLayout: 'grid' }, R ? 'Без маршрута камер на HUD нет' : 'Without a route: no cameras on the HUD', true],
        ['Daily, directions off, cameras only on the cluster', { h_hudLayout: 'daily', h_navDirections: 'off', camsWhere: 'cluster' }, R ? 'Без маршрута — раскладка Daily' : 'Without a route: the Daily layout', true]];
    const WHEN = [['no field (0.18)', null], ['always', 'always'], ['route', 'route']];
    const bad = [];
    let views = 0;
    for (const hd of HUDS) for (const wh of WHEN) {
        if (hd[0].indexOf(',') > 0 && wh[1] !== 'route') continue;
        const where = T + ' «Карта» [' + hd[0] + ', ' + wh[0] + ']';
        const w = await makeWorld({ name: where, lang, values: Object.assign({}, base, hd[1]) });
        try {
            const W = MW(wh[1] ? { hud_map_when: wh[1], hud_why: wh[1] === 'route' ? 'no_route' : '', hud_state: wh[1] === 'route' ? 'off' : 'showing', hud_card: wh[1] === 'route' ? 'no_map' : 'on' } : {});
            mapState(w, { W, ps: MPS(), kmh: 0 });
            await clock.tick(200);
            const s = await frameOf(w, where, 'map', 'smart ' + hd[0] + ' ' + wh[0]);
            views++;
            const row = s.keys.indexOf('set:hudMapWhen') >= 0, btn = s.keys.indexOf('set:hudAuto') >= 0, hint = s.has(hd[2]);
            const val = wh[1] === 'route' ? (R ? 'Только с маршрутом' : 'Only with a route') : (R ? 'Всегда' : 'Always');
            if (s.keys[0] !== 'back') bad.push(where + ': the first target ' + s.keys[0]);
            if (!wh[1] && (row || btn || s.has(/Без маршрута|Without a route/))) bad.push(where + ': a row or a hint without the field');
            if (wh[1] && (!row || !s.has(R ? 'Карта на HUD' : 'Map on the HUD') || !s.has(val))) bad.push(where + ': no row «' + val + '»');
            if (wh[1] === 'always' && (btn || s.has(/Без маршрута|Without a route/))) bad.push(where + ': a hint or a button with «Всегда»');
            if (wh[1] === 'route' && (!hint || btn !== hd[3])) bad.push(where + ': hint ' + hint + ' («' + hd[2] + '»), button ' + btn + ' (want ' + hd[3] + ')');
            if (wh[1] === 'route' && !inColour(s, R ? /^HUD: нет маршрута, карта будет с маршрутом$/ : /^HUD: no route, the map comes with one$/, SMART_GREY).length) bad.push(where + ': «HUD: нет маршрута…» not grey');
            if (s.targets.length > 30) bad.push(where + ': ' + s.targets.length + ' targets');
            // a press: «Карта на HUD» -> «Только с маршрутом» sends the render one line, patchd none; «Поставить «Авто»» picks Auto
            if (hd[0] === 'Daily' && wh[1] === 'always') {
                const n = w.mapSent.length;
                let s2 = await pressKey(w, s, 'set:hudMapWhen');
                s2 = await pressKey(w, s2, 'pick:route');
                const sent = w.mapSent.slice(n);
                if (J(sent) !== J(['ctl {"cmd":"hud_map","when":"route"}'])) bad.push(where + ': «Только с маршрутом» sent ' + J(sent));
            }
            if (hd[0] === 'Daily' && wh[1] === 'route') {
                const n = w.mapSent.length;
                await pressKey(w, s, 'set:hudAuto');
                if (w.store.get('h_hudLayout') !== 'auto' || w.mapSent.length !== n) bad.push(where + ': «Поставить «Авто»»: h_hudLayout ' + w.store.get('h_hudLayout') + ', sent ' + J(w.mapSent.slice(n)));
            }
        } catch (e) { bad.push(where + ': ' + e.message.split('\n')[0]); }
        dispose(w);
    }
    ok(!bad.length, T + ': «Карта» with Maps on cluster 0.19 (and 0.18: no row) x the HUD\'s layout: the row, «Без маршрута …» and «Поставить «Авто»» by C.5 (' + views + ' views); a press sends one line to the render', bad.slice(0, 6).join('; '));
    // 1a. the «HUD: …» line at route_wait (up to a minute at each render start) and route_soon (3 s at a route's start):
    // grey like no_route (C.5), not amber: neither is a fault
    const badW = [];
    for (const why of [['route_wait', R ? /^HUD: проверяем, есть ли маршрут \(до минуты\)$/ : /^HUD: checking for a route \(a minute at most\)$/],
        ['route_soon', R ? /^HUD: маршрут есть, карта сейчас будет$/ : /^HUD: a route runs, the map is coming$/]]) {
        const where = T + ' «Карта» [Daily, route, ' + why[0] + ']';
        const w = await makeWorld({ name: where, lang, values: Object.assign({}, base, { h_hudLayout: 'daily' }) });
        try {
            mapState(w, { W: MW({ hud_map_when: 'route', hud_why: why[0], hud_state: 'off', hud_card: 'no_map' }), ps: MPS(), kmh: 0 });
            await clock.tick(200);
            const s = await frameOf(w, where, 'map', 'smart ' + why[0]);
            if (inColour(s, why[1], SMART_GREY).length !== 1) badW.push(where + ': the HUD line not once in grey: ' + clip(s.texts.filter((t) => why[1].test(t.s)).map((t) => t.color).join(','), 80));
        } catch (e) { badW.push(where + ': ' + e.message.split('\n')[0]); }
        dispose(w);
    }
    ok(!badW.length, T + ': «Карта»: «HUD: …» at route_wait and route_soon in grey (C.5), not amber', badW.join('; '));
    // 1b. the same with the copy (chips «HUD · Копия», K-7): nothing of the HUD's block below the page's bottom less 4 px
    const bad2 = [];
    for (const hd of HUDS.slice(0, 4)) {
        const where = T + ' «Карта» with the copy [' + hd[0] + ', route]';
        const w = await makeWorld({ name: where, lang, values: Object.assign({}, base, hd[1]) });
        try {
            mapState(w, { W: MW(Object.assign(MIRROR(), { hud_map_when: 'route', hud_why: 'no_route', hud_state: 'off', hud_card: 'no_map' })), ps: MPS(), kmh: 0 });
            await clock.tick(200);
            const s = await frameOf(w, where, 'map', 'smart copy ' + hd[0]);
            const XR = 292 + (1584 - 292 - 24) / 2 + 24, B = s.bottom - 4;
            const low = s.targets.filter((g) => g.x >= XR - 1 && g.y + g.h > B).map((g) => g.key)
                .concat(s.texts.filter((t) => !t.frame && box(t).x >= XR - 1 && box(t).y + box(t).h > B).map((t) => '"' + t.s + '"'));
            if (!s.has(hd[2]) || s.keys.indexOf('tab:hud') < 0 || low.length) bad2.push(where + ': ' + J(low) + (s.has(hd[2]) ? '' : ' (no hint)'));
        } catch (e) { bad2.push(where + ': ' + e.message.split('\n')[0]); }
        dispose(w);
    }
    ok(!bad2.length, T + ': «Карта» with the copy\'s chips and «Только с маршрутом»: the HUD\'s block (row, hint and button in one row) ends above the page\'s bottom less 4 px', bad2.join('; '));
    // 1c. after a CarPlay restart with no route: «Маршрута нет: карта вернётся с маршрутом», grey
    {
        const where = T + ' «Карта» noRoute';
        const w = await makeWorld({ name: where, lang, values: base });
        try {
            mapState(w, { W: MW({ hud_map_when: 'route', hud_why: 'no_route', hud_state: 'off' }), ps: MPS(), kmh: 0, rs: { phase: 'noRoute', at: 0 } });
            await clock.tick(200);
            const s = await frameOf(w, where, 'map', 'smart noRoute');
            ok(inColour(s, R ? /^Маршрута нет: карта вернётся с маршрутом$/ : /^No route now: the map comes back with one$/, SMART_GREY).length === 1, T + ': after a CarPlay restart with no route, «Маршрута нет: карта вернётся с маршрутом» in grey', clip(s.all.join(' / '), 300));
        } catch (e) { ok(false, T + ': «Карта» noRoute', e.message); }
        dispose(w);
    }
    // 2. the main screen: Auto's name and line; the line «· для режима ECO PRO» whole; stepped aside for the map
    {
        const where = T + ' main Auto';
        let w = await makeWorld({ name: where, lang, values: Object.assign({}, base, { h_hudLayout: 'auto' }) });
        let s = await frameOf(w, where, 'main', 'smart Auto');
        const tagLine = R ? 'холодное масло, лампы при полном газе, разгон, шины' : 'cold oil, lights at full throttle, runs, tyres';
        ok(s.has(R ? /^Авто$/ : /^Auto$/) && s.all.indexOf(tagLine) >= 0, T + ': the HUD card on Auto: «' + (R ? 'Авто' : 'Auto') + '», «' + tagLine + '»', clip(s.all.join(' / '), 300));
        dispose(w);
        w = await makeWorld({ name: where + ' ECO PRO', lang, values: Object.assign({}, base, { h_byMode: true, h_inComfort: 'daily', h_inSport: 'sport', h_inEco: 'auto' }) });
        eng(w, 'hud').driveMode = 'eco';
        s = await frameOf(w, where, 'main', 'smart Auto ECO PRO');
        const tail = tagLine + (R ? ' · для режима ECO PRO' : ' · for ECO PRO mode');
        ok(s.all.indexOf(tail) >= 0 && !(s.cutList || []).some((x) => x.indexOf(tagLine.slice(0, 12)) >= 0), T + ': «Темы по режимам» with Auto in ECO PRO, driving in ECO PRO: «' + tail + '» whole', clip(s.all.join(' / '), 300));
        dispose(w);
        // the HUD engine stepped aside for Maps on cluster's map: the card's line, the phrase «… · HUD: карта», the targets as ever
        w = await makeWorld({ name: where + ' stepped aside', lang, values: Object.assign({}, base, { h_hudLayout: 'daily' }) });
        wocHold(w, MW({ hud_map_when: 'route', hud_why: 'route_soon', hud_state: 'off', hud_card: 'no_map' }));
        await clock.tick(200);
        s = await frameOf(w, where, 'main', 'smart stepped aside');
        mainChecks(w, s, 'smart stepped aside');
        const h = eng(w, 'hud');
        ok(h.wocHeld === true && h.activeName === 'off' && inColour(s, R ? /^Сейчас на HUD карта: идёт маршрут$/ : /^The map has the HUD now: a route runs$/, SMART_GREY).length === 1 &&
            (R ? /^Всё работает · .*HUD: карта$/ : /^Everything works · .*HUD: the map$/).test(statusOf(s)) && s.has(/^Daily$/),
        T + ': the HUD stepped aside for the map: under the HUD card «' + (R ? 'Сейчас на HUD карта: идёт маршрут' : 'The map has the HUD now: a route runs') + '» (grey), the phrase «… · HUD: ' + (R ? 'карта' : 'the map') + '»',
        clip(statusOf(s) + ' / ' + s.all.join(' / '), 300));
        dispose(w);
        // the route runs and Maps on cluster's map went (final review F-owner-1): BMW's own HUD is on the glass, so the HUD
        // card says the map's reason in amber and the phrase «Всё работает, кроме карты: …»; a map up or coming: as above
        const LOST = [['stream_lost', { hud_why: 'stream_lost', hud_state: 'idle' }, R ? 'пропала карта телефона' : 'the phone\'s map is lost'],
            ['slot_stock', { hud_why: 'slot_stock', hud_state: 'starting' }, R ? 'сейчас у BMW' : 'BMW has it now'],
            ['under_alert', { hud_why: 'under_alert', hud_state: 'showing' }, R ? 'под предупреждением BMW' : 'under a BMW warning'],
            ['no_renderer, away', { hud_why: 'no_renderer', hud_state: 'error' }, R ? 'Cluster renderer не на связи' : 'Cluster renderer is not answering'],
            ['no_picture (coming)', { hud_why: 'no_picture', hud_state: 'starting' }, null],
            ['no_renderer while starting (coming)', { hud_why: 'no_renderer', hud_state: 'starting' }, null],
            ['the map up', { hud_why: '', hud_state: 'showing', hud_card: 'on' }, null]];
        const badL = [];
        for (const c of LOST) {
            const at = where + ' map lost [' + c[0] + ']';
            w = await makeWorld({ name: at, lang, values: Object.assign({}, base, { h_hudLayout: 'daily' }) });
            try {
                const W = MW(Object.assign({ hud_map_when: 'route', hud_card: 'no_map' }, c[1]));
                mapState(w, { W, ps: MPS(), kmh: 0 });
                wocHold(w, W);
                await clock.tick(1100);
                wocHold(w, W);
                s = await frameOf(w, at, 'main', 'smart map lost ' + c[0]);
                mainChecks(w, s, 'smart map lost ' + c[0]);
                const hh = eng(w, 'hud'), ph = statusOf(s);
                const grey = inColour(s, R ? /^Сейчас на HUD карта: идёт маршрут$/ : /^The map has the HUD now: a route runs$/, SMART_GREY).length;
                const amber = s.texts.filter((t) => !t.frame && c[2] && t.s === 'HUD: ' + c[2] && String(t.color).toLowerCase() === SMART_AMBER).length;
                if (hh.wocHeld !== true || hh.activeName !== 'off') badL.push(c[0] + ': wocHeld ' + hh.wocHeld + ', ' + hh.activeName);
                else if (c[2] && (grey || amber !== 1 || ph !== (R ? 'Всё работает, кроме карты: ' : 'Everything works except the map: ') + c[2])) badL.push(c[0] + ': grey ' + grey + ', amber ' + amber + ', «' + ph + '»');
                else if (!c[2] && (grey !== 1 || !(R ? /^Всё работает · .*HUD: карта$/ : /^Everything works · .*HUD: the map$/).test(ph))) badL.push(c[0] + ': grey ' + grey + ', «' + ph + '»');
            } catch (e) { badL.push(c[0] + ': ' + e.message.split('\n')[0]); }
            dispose(w);
        }
        ok(!badL.length, T + ': the map lost during a route (stream_lost, slot_stock, under_alert, no_renderer away): under the HUD card «HUD: …» in amber, the phrase «' +
            (R ? 'Всё работает, кроме карты: …' : 'Everything works except the map: …') + '», no «' + (R ? 'Сейчас на HUD карта' : 'The map has the HUD now') + '»; the map up or coming: as before', badL.join('; '));
    }
    // 3. «Камеры» with the smart HUD (the real cams_show.js route): own on Auto by its id; smart grey; noRoom, mapLost amber
    const CAMS = [
        ['own on Auto', { h_hudLayout: 'auto' }, null, R ? /^На HUD: в раскладке Авто$/ : /^On the HUD: in the Auto layout$/, '#7fd3a0', null],
        ['smart (route_soon), on the HUD', { h_hudLayout: 'daily', camsWhere: 'hud' }, { hud_why: 'route_soon', hud_state: 'off', hud_cam: 'absent' },
            R ? /^На HUD: сейчас карта телефона$/ : /^On the HUD: Maps on cluster's map now$/, SMART_GREY, [R ? /^вкл\. · на HUD сейчас карта$/ : /^on · the map has the HUD now$/, 'grey', R ? /^Вкл\.: на HUD сейчас карта$/ : /^On: the map has the HUD now$/]],
        ['noRoom, on the HUD', { h_hudLayout: 'daily', camsWhere: 'hud' }, { hud_why: '', hud_cam: 'no_room' },
            R ? /^На HUD: нет места под картой$/ : /^On the HUD: no room under Maps on cluster's map$/, SMART_AMBER, [R ? /^вкл\. · на HUD негде показать$/ : /^on · nowhere to show on the HUD$/, 'amber', null]],
        ['mapLost, on the HUD', { h_hudLayout: 'daily', camsWhere: 'hud' }, { hud_why: 'stream_lost', hud_state: 'idle', state: 'idle', reason: 'Stream lost' },
            R ? /^На HUD: карта пропала — камеры на HUD нет$/ : /^On the HUD: the map is lost, no camera on the HUD$/, SMART_AMBER, [R ? /^вкл\. · на HUD негде показать$/ : /^on · nowhere to show on the HUD$/, 'amber', null]],
        ['mapLost, everywhere', { h_hudLayout: 'daily', camsWhere: 'both' }, { hud_why: 'stream_lost', hud_state: 'idle', state: 'idle', reason: 'Stream lost' },
            R ? /^На HUD: карта пропала — камеры на HUD нет$/ : /^On the HUD: the map is lost, no camera on the HUD$/, SMART_AMBER, null],
    ];
    const bad3 = [];
    for (const c of CAMS) {
        const where = T + ' «Камеры» [' + c[0] + ']';
        const w = await makeWorld({ name: where, lang, values: Object.assign({}, base, c[1]), cams: () => {} });
        try {
            if (c[2]) wocHold(w, MW(Object.assign({ hud_map_when: 'route', hud_card: 'no_map' }, c[2])));
            await clock.tick(1100);
            if (c[2]) wocHold(w, MW(Object.assign({ hud_map_when: 'route', hud_card: 'no_map' }, c[2])));     // fresh again (waze.js reads it every second)
            const m = await frameOf(w, where, 'main', 'smart cams ' + c[0]);
            const card = camsCard(m, w);
            if (c[5] && (!card || !c[5][0].test(card.text) || String(card.color).toLowerCase() !== CAMS_TONE[c[5][1]])) bad3.push(where + ': the card ' + J(card));
            if (c[2]) wocHold(w, MW(Object.assign({ hud_map_when: 'route', hud_card: 'no_map' }, c[2])));
            const s = await frameOf(w, where, 'cams', 'smart cams ' + c[0]);
            const r = w.cams.show.route(true);
            if (!inColour(s, c[3], c[4]).length) bad3.push(where + ': no ' + c[3] + ' in ' + c[4] + ' (route ' + J(r) + '; ' + clip(s.all.filter((x) => /HUD/.test(x)).join(' / '), 200) + ')');
            if (c[5] && c[5][2] && !inColour(s, c[5][2], SMART_GREY).length) bad3.push(where + ': the state not ' + c[5][2] + ' in grey');
            // the left column's state and «На HUD: …» (not the show's own «Показывать на» note, 0.33's)
            const amberHud = s.texts.filter((t) => !t.frame && /^(На HUD:|On the HUD:|Вкл|On[,:])/.test(t.s) && String(t.color).toLowerCase() === SMART_AMBER).map((t) => t.s);
            if (c[0].indexOf('smart') === 0 && amberHud.length) bad3.push(where + ': amber about the HUD in the seconds before the map: ' + J(amberHud));
        } catch (e) { bad3.push(where + ': ' + e.message.split('\n')[0]); }
        dispose(w);
    }
    ok(!bad3.length, T + ': «Камеры» with the smart HUD (cams_show.js\'s own route): own on Auto «в раскладке Авто»; route_soon grey, card and view without amber; no room and a lost map amber', bad3.join('; '));
    // 4. the words: «Авто» one value; no «огни» anywhere here; the gallery's Auto has a picture at both sizes
    if (R) {
        ok(PAGE_TEXT && PAGE_TEXT.RU && PAGE_TEXT.RU.Auto === 'Авто' && PAGE_TEXT.themeName('hud', 'auto') === 'Авто', T + ': RU «Auto» is «Авто», themeName(\'hud\', \'auto\') says it', J(PAGE_TEXT && PAGE_TEXT.RU && PAGE_TEXT.RU.Auto));
        const fire = seen.filter((x) => /огни/i.test(x));
        ok(!fire.length, T + ': nowhere «огни» (the page says «лампы»)', J(fire.slice(0, 3)));
        let pv = [];
        try { const P = require(path.join(SHARED, 'previews.js')); pv = [P.get('auto', 'small', 'hud'), P.get('auto', 'big', 'hud'), P.get('auto@480x240', 'small', 'hud'), P.get('auto@480x240', 'big', 'hud')]; } catch (e) { pv = [String(e)]; }
        ok(pv.length === 4 && pv.every((p) => p && p.w > 0 && p.h > 0), T + ': the gallery\'s Auto card has a picture (hud/previews/auto.json, auto@480x240.json)', J(pv));
    }
}

/* ---------------- 0.34: «Что нового» (shared/page_news.js) ---------------- */
function newsMod() { try { return require(path.join(SHARED, 'page_news.js')); } catch (e) { return null; } }
const NEWS_PRIOR = { 'panel/checks.json': { onMigrated: '2026-12-01T00:00:00.000Z', f40Asked: '2026-12-13T00:00:00.000Z', f40EngineAsked: '2026-12-13T00:00:00.000Z' } };
function newsFile(w) { try { return JSON.parse(fs.readFileSync(path.join(w.dir, 'panel', 'news.json'), 'utf8')); } catch (e) { return 'unreadable: ' + e.code; } }
async function newsChecks() {
    const NW = newsMod(), T = 'N «Что нового»';
    if (!NW) { skip(T, 'no shared/page_news.js'); return; }
    const J = JSON.stringify, latest = NW.NEWS[0].v;
    // each check on its own: a throw inside one fails that one by its name, and the next ones still run
    const sub = async (name, fn) => { try { await fn(T + ': ' + name); } catch (e) { fail(T + ': ' + name, String(e && e.message || e).split('\n')[0]); } };
    const visit = async (w, ms) => { w.visFns.forEach((fn) => fn('MAIN', false)); await clock.tick(ms); w.visFns.forEach((fn) => fn('MAIN', true)); return frame(w); };
    const armed = (o) => makeWorld(Object.assign({ name: T, lang: 'ru', newsArmed: true, hud: '480x240', values: { tankLitres: 50, engineNm: 450, engineKw: 225, c_badge: 'M135i' } }, o, { files: Object.assign({}, NEWS_PRIOR, (o && o.files) || {}) }));
    const lineOf = (s) => /Обновлено до|Updated to/.test(statusOf(s));
    // the notes in one language: [{ v, head, items, todo }] (texts worked out now, as the view draws them)
    const notesIn = (lang) => {
        i18n.forceLanguage(lang);
        try { return NW.NEWS.map((n) => ({ v: n.v, head: n.head(), items: n.items(), todo: n.todo() })); } finally { i18n.forceLanguage('en'); }
    };
    // N9a the notes: newest first, the newest is app.json's version (or the next one's, written before app.json is raised),
    // KEEP 3 (0.47, 0.46, 0.45.3), each 1-5 lines and at most 2 to do
    await sub('the notes newest first, the newest of app.json\'s version, KEEP 3 (0.47, 0.46, 0.45.3; no 0.45.2), 1-5 lines and 0-2 to do each, in en and ru', (name) => {
        const bad = [];
        NW.NEWS.forEach((n, i) => { if (i && NW.cmp(NW.NEWS[i - 1].v, n.v) <= 0) bad.push('order ' + NW.NEWS[i - 1].v + ' ' + n.v); });
        const mm = (v) => String(v).split('.').slice(0, 2).join('.');
        const next = mm(APP_JSON.version).split('.').map((x, i) => Number(x) + i).join('.');
        if (mm(latest) === next) info('«Что нового»', latest + ' is written, app.json is still ' + APP_JSON.version + ': raise it with the release');
        else if (mm(latest) !== mm(APP_JSON.version)) bad.push('newest ' + latest + ' for app.json ' + APP_JSON.version);
        if (NW.KEEP !== 3 || NW.NEWS.length > NW.KEEP) bad.push(NW.NEWS.length + ' versions, KEEP ' + NW.KEEP + ' (3: this one and the 2 before it)');
        if (J(NW.NEWS.map((n) => n.v)) !== J(['0.47', '0.46', '0.45.3'])) bad.push('the versions ' + NW.NEWS.map((n) => n.v).join(' ') + ' (0.47 0.46 0.45.3)');
        ['ru', 'en'].forEach((lang) => {
            notesIn(lang).forEach((n) => {
                if (!(n.items.length >= 1 && n.items.length <= 5)) bad.push(lang + ' ' + n.v + ' ' + n.items.length + ' lines');
                if (n.todo.length > 2) bad.push(lang + ' ' + n.v + ' ' + n.todo.length + ' to do');
                if (!n.head || n.items.some((it) => !it[0] || !it[1]) || n.todo.some((x) => !x)) bad.push(lang + ' ' + n.v + ' an empty text');
            });
        });
        ok(!bad.length, name + ' (' + latest + ')', bad.join(', '));
    });
    // every menu name in the notes is the page's own: menu(...) keys are RU keys some page file draws with L('key')
    await sub('every menu name in the notes is a name the page draws', (name) => {
        const src = fs.readFileSync(path.join(SHARED, 'page_news.js'), 'utf8'), keys = [];
        (src.match(/\bmenu\(([^)]*)\)/g) || []).forEach((m) => { (m.match(/'((?:\\.|[^'\\])*)'|"((?:\\.|[^"\\])*)"/g) || []).forEach((q) => keys.push(q.slice(1, -1).replace(/\\'/g, "'"))); });
        const lits = new Set();
        fs.readdirSync(SHARED).filter((f) => /^page.*\.js$/.test(f)).forEach((f) => {
            const t = fs.readFileSync(path.join(SHARED, f), 'utf8'), re = /\bL\(\s*(?:'((?:\\.|[^'\\])*)'|"((?:\\.|[^"\\])*)")/g;
            let m; while ((m = re.exec(t))) lits.add((m[1] !== undefined ? m[1] : m[2]).replace(/\\(['"\\])/g, '$1'));
        });
        const RU = (PAGE_TEXT && PAGE_TEXT.RU) || {};
        const lost = Array.from(new Set(keys)).filter((k) => !Object.prototype.hasOwnProperty.call(RU, k) || !lits.has(k));
        ok(!lost.length, name + ' (' + new Set(keys).size + ' keys)', lost.join(', '));
    });
    // N9c the words of the review (18.12): no «огни» anywhere
    await sub('the Russian notes: no «огни» in any line', (name) => {
        const ru = notesIn('ru'), bad = [];
        const all = (n) => [n.head].concat(...n.items, n.todo);
        ru.forEach((n) => all(n).forEach((t) => { if (/огни/i.test(t)) bad.push(n.v + ' «огни»: ' + t); }));
        ok(!bad.length, name, bad.join(' | '));
    });
    // N9d (0.36) the notes for the driver: no menu path into a developer's view (they are behind the hidden mode), in any
    // version's notes, «ЧТО ДЕЛАТЬ» included
    await sub('the notes for the driver: no «Проверки», «Подробности для разработчика», «Разработчик», «Общее», «Сигналы», «Калибровка» or «Bluetooth» in any version\'s notes; what 0.45.3 to 0.47 must say', (name) => {
        const bad = [], src = fs.readFileSync(path.join(SHARED, 'page_news.js'), 'utf8');
        const DEV = ['Checks', 'Developer details', 'Developer', 'General', 'Signals', 'Calibration', 'Bluetooth'];
        (src.match(/\bmenu\(([^)]*)\)/g) || []).forEach((m) => DEV.forEach((k) => { if (m.indexOf("'" + k + "'") >= 0) bad.push('menu ' + k + ': ' + m); }));
        const ru = notesIn('ru'), all = (n) => [n.head].concat(...n.items, n.todo);
        ru.forEach((n) => all(n).forEach((t) => { if (/«(Проверки|Подробности для разработчика|Разработчик|Общее|Сигналы|Калибровка)»|сфотографируйте/.test(t)) bad.push(n.v + ': ' + t); }));
        // 0.47: one behaviour changed (a pick sets every mode while they are alike), the former page whole and where, the settings kept
        const c = ru.find((x) => x.v === '0.47');
        if (!c || c.items.length !== 4 || c.todo.length !== 1) bad.push('0.47: ' + (c ? c.items.length + ' lines, ' + c.todo.length + ' to do' : 'none'));
        else if (!/во всех режимах одна тема/.test(c.items[1][0]) || !/только в том режиме/.test(c.items[1][1]) || !/^Прежняя страница цела/.test(c.items[2][0]) || c.items[2][1] !== '«Как раньше»' || !/настройки на месте/.test(c.items[3][0])) bad.push('0.47, what: ' + all(c).join(' / '));
        // 0.46: quiet while Faults works (no promise: not tried in a car), what pauses for it and until when; what to do parked
        const e = ru.find((x) => x.v === '0.46');
        if (!e || e.items.length !== 4 || e.todo.length !== 1) bad.push('0.46: ' + (e ? e.items.length + ' lines, ' + e.todo.length + ' to do' : 'none'));
        else if (!/^Cat Clusters молчит, пока работают «Ошибки»$/.test(e.head) || !/^«Ошибки» должны реже получать отказ/.test(e.items[0][0]) || !/^Мотор заглушен/.test(e.items[0][1]) || !/прочерк$/.test(e.items[1][0]) || !/^Вернутся через 6 минут после последнего открытия/.test(e.items[1][1]) || !/^Надписи на приборах и HUD можно сделать русскими или английскими/.test(e.items[2][0]) || e.items[2][1] !== '«Тонкая настройка» › «Надписи на приборах и HUD»' || !/ещё не проверено/.test(e.items[3][1]) || !/^На стоянке, с заглушенным мотором/.test(e.todo[0])) bad.push('0.46, what: ' + all(e).join(' / '));
        // 0.45.3: the themes over a switch-on, the cameras, mph and where it is chosen, a setting not saved; one thing to look at
        const h = ru.find((x) => x.v === '0.45.3');
        if (!h || h.items.length !== 4 || h.todo.length !== 1) bad.push('0.45.3: ' + (h ? h.items.length + ' lines, ' + h.todo.length + ' to do' : 'none'));
        else if (!/не снимают темы$/.test(h.items[0][0]) || !/^Камера не пропадает/.test(h.items[1][0]) || !/«Тонкая настройка» › «Единицы»$/.test(h.items[2][1]) || !/главный экран$/.test(h.items[3][0]) || !/^Утром/.test(h.todo[0])) bad.push('0.45.3, what: ' + all(h).join(' / '));
        ok(!bad.length, name, bad.join(' | '));
    });
    // N10 never on the cluster or the HUD: only page.js loads page_news.js; the engines' files name none of it
    await sub('only page.js loads page_news.js; the cluster and HUD engines (and the cameras\' display) name none of it', (name) => {
        const who = fs.readdirSync(SHARED).filter((f) => f.endsWith('.js') && f !== 'page_news.js' && /require\(['"]\.\/page_news['"]\)/.test(fs.readFileSync(path.join(SHARED, f), 'utf8')));
        const eng = ['hud.js', 'hud_text.js', 'hud_nav.js', 'hud_data.js', 'shaders.js', 'cams_show.js', 'cam_draw.js', 'hud_extras.js']
            .filter((f) => fs.existsSync(path.join(SHARED, f)) && /page_news|What's new|Что нового/.test(fs.readFileSync(path.join(SHARED, f), 'utf8')));
        ok(J(who) === '["page.js"]' && !eng.length, name, J(who) + ' ' + J(eng));
    });
    // N3 a new data folder (no earlier page): no line, the notes counted as read
    await sub('a new install (no checks.json before): no line, news.json read', async (name) => {
        const w = await makeWorld({ name: T + ' fresh', lang: 'ru', hud: '480x240', values: { tankLitres: 50, engineNm: 450, engineKw: 225, c_badge: 'M135i' } });
        const s = await frame(w), f = newsFile(w);
        ok(!lineOf(s) && J(f) === J({ v: 1, seen: latest, shown: 0, done: true }), name, statusOf(s) + ' | ' + J(f));
    });
    // N2 an update: the line (its grey tail the newest notes' head), first place, 12 places; a press opens the view and
    // ends it, also at the next start. The heads are worked out before the worlds: notesIn() leaves the language en
    const heads = { ru: notesIn('ru')[0].head, en: notesIn('en')[0].head };
    for (const lang of ['ru', 'en']) {
        const want = lang === 'ru' ? 'Обновлено до ' + latest + ' · Что нового' : 'Updated to ' + latest + ' · What\'s new', wantTail = '· ' + heads[lang];
        await sub(lang + ': after an update «' + want + '» is the main screen\'s line, its first place (12 places); it opens the view, news.json done; gone then and at the next start', async (name) => {
            const w = await armed({ name: T + ' armed ' + lang, lang });
            let s = await frame(w);
            const m = classifyMain(s, w);
            const onLine = s.texts.filter((t) => !t.frame && t.y > 50 && t.y <= 100);
            const line = onLine.filter((t) => t.size === 28).map((t) => t.s).join(''), tail = onLine.filter((t) => t.size !== 28).map((t) => t.s).join('');
            checkFrame(s, { view: 'main', state: 'news line', fits508: true });
            mainChecks(w, s, 'news line');
            const first = line === want && tail === wantTail && m.task === 0 && s.keys[0] === 'news' && s.targets.length === 12;
            s = await pressKey(w, s, 'news');
            const view = s.has(lang === 'ru' ? /^ЧТО ДЕЛАТЬ$/ : /^WHAT TO DO$/), done = newsFile(w).done === true;
            s = await goMain(w);
            const again = await makeWorld({ name: T + ' again ' + lang, lang, dir: w.dir });
            const s2 = await frame(again);
            ok(first && view && done && !lineOf(s) && !lineOf(s2), name, line + ' ' + tail + (tail === wantTail ? '' : ' (want ' + wantTail + ')') + ' | ' + s.keys.slice(0, 2).join(' ') + ' | view ' + view + ' done ' + done + ' | ' + statusOf(s) + ' | ' + statusOf(s2));
        });
    }
    // N16 the cameras' card and the line together: the controller's order, 12 places, the line's key first
    await sub('with «Камеры» and the line: the controller goes task c.toggle c.prev c.pic c.next h.toggle h.prev h.pic h.next map cams more, the first key news, 12 places', async (name) => {
        const w = await armed({ name: T + ' order' });
        const s = await frame(w), m = classifyMain(s, w);
        const want = 'task c.toggle c.prev c.pic c.next h.toggle h.prev h.pic h.next map cams more';
        ok(!!(w.page.camsPage && w.page.newsPage) && lineOf(s) && m.order.join(' ') === want && s.keys[0] === 'news' && s.targets.length === 12, name,
            (w.page.camsPage ? 'cams' : 'no cams') + ' ' + (w.page.newsPage ? 'news' : 'no news') + ' | ' + m.order.join(' ') + ' | ' + s.keys[0] + ' | ' + s.targets.length);
    });
    // N4 the line counts visits (once a visit, 10 min apart), 5 at most; then it goes by itself
    await sub('a visit counts once, a return within 10 min not again; shown on the 5th visit, gone on the 6th', async (name) => {
        const w = await armed({ name: T + ' visits' });
        let s = await frame(w);
        const shown = () => newsFile(w).shown;
        const a = [shown()];
        s = await frame(w); a.push(shown());
        s = await visit(w, 60000); a.push(shown(), lineOf(s));
        for (let i = 0; i < 4; i++) { s = await visit(w, NW.GAP_MS); a.push(shown()); }
        const fifth = lineOf(s);
        s = await visit(w, NW.GAP_MS);
        ok(NW.MAX_SHOWN === 5 && NW.GAP_MS === 600000 && J(a) === J([1, 1, 1, true, 2, 3, 4, 5]) && fifth && !lineOf(s) && newsFile(w).done === false, name, J(a) + ' ' + fifth + ' | ' + statusOf(s));
    });
    // N5 from More: «Что нового» last, a dot while armed; opening it ends the line
    await sub('More › «Что нового» (its last place, a dot while the line is on) opens the view, back to More; the main screen\'s line is gone', async (name) => {
        // the dot is read off the pill as drawn: armed, a blue circle r 6 inside it (an arc in the frame's recording, as
        // the kit's Recorder writes circle(): op ARC, r0 0, r1 6, 0 to 360, C.blueHi) and the pill 22 px wider on its left
        // (the dot's room), its right edge and its words where they are without the dot; once read, and on a new
        // install, neither the dot nor its room
        const blue = rec.pack('#5aa2ff');
        const dotIn = (f, g) => {
            const u = f.words, fl = new Float32Array(u.buffer, u.byteOffset, u.length);
            for (let j = 0; j + 8 <= u.length; j++) {
                if (u[j] === rec.OP.ARC && fl[j + 3] === 0 && fl[j + 4] === 6 && fl[j + 5] === 0 && fl[j + 6] === 360 && u[j + 7] === blue &&
                    fl[j + 1] > g.x && fl[j + 1] < g.x + g.w && fl[j + 2] > g.y && fl[j + 2] < g.y + g.h) return true;
            }
            return false;
        };
        const pill = (f) => {
            const k = f.keys.indexOf('news'), t = k < 0 ? null : f.inTarget[k].find((x) => /^Что нового$/.test(x.s));
            return k < 0 ? null : { x: f.targets[k].x, w: f.targets[k].w, tx: t ? t.x : NaN, dot: dotIn(f, f.targets[k]) };
        };
        const at = (p) => (p ? p.x + '+' + p.w + ' words at ' + p.tx + (p.dot ? ' dot' : ' no dot') : 'none');
        const w = await armed({ name: T + ' more' });
        let s = await open(w, 'more');
        const i = s.keys.indexOf('news'), last = i === s.keys.length - 1, pA = pill(s);
        s = await pressKey(w, s, 'news');
        const opened = s.has(/^ЧТО ДЕЛАТЬ$/);
        s = (await back(w)).s;
        const pD = pill(s), s2 = await goMain(w), done = newsFile(w).done === true;
        const fresh = await makeWorld({ name: T + ' more fresh', lang: 'ru', hud: '480x240', values: { tankLitres: 50, engineNm: 450, engineKw: 225, c_badge: 'M135i' } });
        const pF = pill(await open(fresh, 'more'));
        const dot = !!(pA && pD && pF) && pA.dot && !pD.dot && !pF.dot &&
            pA.w === pD.w + 22 && pA.x + pA.w === pD.x + pD.w && pA.tx === pD.tx && pF.x === pD.x && pF.w === pD.w;
        ok(last && dot && opened && s.keys.indexOf('news') >= 0 && !lineOf(s2) && done, name,
            i + ' dot ' + dot + ' (pill armed ' + at(pA) + ', read ' + at(pD) + ', new install ' + at(pF) + ') ' + opened + ' | ' + statusOf(s2));
    });
    // N6 news.json as it may be found
    await sub('news.json older, this one, done, newer (left as it is), torn, a list, null, another shape: the line as it should be, one warning for a bad file', async (name) => {
        const rows = [
            ['an older version read', { v: 1, seen: '0.32', shown: 3, done: true }, true],
            ['this one, 2 visits', { v: 1, seen: latest, shown: 2, done: false }, true],
            ['this one, 5 visits', { v: 1, seen: latest, shown: 5, done: false }, false],
            ['this one, opened', { v: 1, seen: latest, shown: 0, done: true }, false],
            ['a newer one (going back)', { v: 1, seen: '9.99', shown: 0, done: true }, false],
            ['torn', '{"v":1,"seen":', true], ['a list', '[]', true], ['null', 'null', true], ['v 2', { v: 2, seen: latest, shown: 0, done: true }, true],
            ['seen a number', { v: 1, seen: 34, shown: 0, done: true }, true],
        ];
        const bad = [];
        for (const r of rows) {
            const np = problems.length;
            const w = await armed({ name: T + ' file ' + r[0], files: { 'panel/news.json': r[1] } });
            const s = await frame(w), line = lineOf(s), f = newsFile(w);
            if (line !== r[2]) bad.push(r[0] + ': line ' + line);
            if (r[2] && (f.seen !== latest || typeof f.shown !== 'number')) bad.push(r[0] + ': ' + J(f));
            if (!r[2] && fs.readFileSync(path.join(w.dir, 'panel', 'news.json'), 'utf8') !== (typeof r[1] === 'string' ? r[1] : J(r[1]))) bad.push(r[0] + ': the file rewritten');
            if (problems.length > np) bad.push(r[0] + ': ' + problems.slice(np).join(' / '));
            const warns = w.logLines.filter((x) => /^W .*news\.json unreadable/.test(x)).length;
            if (warns !== (['torn', 'a list', 'null', 'v 2', 'seen a number'].indexOf(r[0]) >= 0 ? 1 : 0)) bad.push(r[0] + ': ' + warns + ' warnings');
        }
        ok(!bad.length, name, bad.join('; '));
    });
    // N6b a folder where the file goes: the page goes on, the line until opened (in memory), at most a warning a kind
    await sub('news.json a folder: the line, opened, gone; no throw, at most a warning a kind', async (name) => {
        const w = await armed({ name: T + ' folder' });
        try { fs.unlinkSync(path.join(w.dir, 'panel', 'news.json')); } catch (e) { /* none */ }
        fs.mkdirSync(path.join(w.dir, 'panel', 'news.json'));
        const np = problems.length;
        const w2 = await armed({ name: T + ' folder 2', dir: w.dir });
        let s = await frame(w2);
        const l1 = lineOf(s);
        s = await pressKey(w2, s, 'news');
        s = await goMain(w2);
        const ws = w2.logLines.filter((x) => /^W .*news\.json/.test(x));
        ok(l1 && !lineOf(s) && problems.length === np && ws.length >= 1 && ws.length <= 2, name, l1 + ' ' + statusOf(s) + ' | ' + ws.join(' / '));
    });
    // N7 the write: news.json.tmp, write, fsync, close, rename; a failing one leaves the old file, one warning per new error
    {
        const dir = fs.mkdtempSync(path.join(TMP, 'news'));
        fs.mkdirSync(path.join(dir, 'panel'));
        fs.writeFileSync(path.join(dir, 'panel', 'checks.json'), '{}');
        fs.writeFileSync(path.join(dir, 'panel', 'news.json.tmp'), 'half');
        const calls = [], warns = [];
        let failRename = false, st = null;
        const spy = new Proxy(fs, { get(t, k) {
            if (['openSync', 'writeSync', 'fsyncSync', 'closeSync', 'renameSync', 'unlinkSync'].indexOf(k) < 0) return t[k];
            return function () { calls.push(k + (typeof arguments[0] === 'string' ? ' ' + path.basename(arguments[0]) : '')); if (k === 'renameSync' && failRename) throw new Error('EROFS: read-only'); return t[k].apply(t, arguments); };
        } });
        const log = { info() {}, warn: (x) => warns.push(x), error: (x) => warns.push(x) };
        await sub('a left-over news.json.tmp removed; the write: tmp, write, fsync, close, rename', (name) => {
            st = NW.load({ dataDir: dir, log }, { fs: spy });
            const order = calls.join(', ');
            ok(order === 'unlinkSync news.json.tmp, openSync news.json.tmp, writeSync, fsyncSync, closeSync, renameSync news.json.tmp' && st.done === false && !fs.existsSync(path.join(dir, 'panel', 'news.json.tmp')), name, order);
        });
        await sub('a write that fails leaves the old file and no .tmp, one warning for the same error', (name) => {
            calls.length = 0; failRename = true;
            const p = { news: st, open() {} };
            NW.opened(p); st.done = false; NW.opened(p);
            const kept = JSON.parse(fs.readFileSync(path.join(dir, 'panel', 'news.json'), 'utf8'));
            ok(kept.done === false && warns.filter((x) => /not saved/.test(x)).length === 1 && !fs.existsSync(path.join(dir, 'panel', 'news.json.tmp')), name, J(kept) + ' | ' + warns.join(' / '));
        });
        await sub('a start with nothing new writes nothing', (name) => {
            calls.length = 0; failRename = false;
            NW.load({ dataDir: dir, log }, { fs: spy });
            ok(calls.join(', ') === 'unlinkSync news.json.tmp', name, calls.join(', '));
        });
        await sub('versions compared as numbers', (name) => ok(NW.cmp('0.10', '0.9') > 0 && NW.cmp('0.34.1', '0.34') > 0 && NW.cmp('0.34', '0.34.0') === 0 && NW.cmp('1.0', '0.99') > 0, name));
    }
    // N8 every version's notes fit the view: en and ru, both HUD sizes, nothing cut, nothing under the bottom
    await sub('every version\'s notes drawn whole in the view (en, ru; 800x480, 480x240): ' + NW.KEEP + ' chips newest first, nothing cut or under the bottom', async (name) => {
        const bad = [];
        for (const lang of ['ru', 'en']) for (const hud of ['800x480', '480x240']) {
            const w = await makeWorld({ name: T + ' view ' + lang + ' ' + hud, lang, hud });
            let s = await open(w, 'news');
            const chips = s.keys.filter((k) => /^news:v:/.test(k)).map((k) => k.slice(7));
            if (J(chips) !== J(NW.NEWS.slice(0, NW.KEEP).map((n) => n.v)) || s.keys.length !== 1 + chips.length) bad.push(lang + ' ' + hud + ' chips ' + J(chips) + ' / ' + s.keys.join(' '));
            for (const v of chips) {
                s = await pressKey(w, s, 'news:v:' + v);
                checkFrame(s, { view: 'news', state: 'v' + v });
                const low = s.texts.filter((t) => !t.frame && t.y + t.size * 0.22 > s.bottom - 4).map((t) => t.s);
                if (low.length) bad.push(lang + ' ' + hud + ' ' + v + ' under the bottom: ' + low.join(' / '));
                if (s.cuts) bad.push(lang + ' ' + hud + ' ' + v + ' cut: ' + s.cutList.join(' / '));
                const n = NW.NEWS.find((x) => x.v === v), items = s.texts.filter((t) => t.size === 24 && t.font === 'bold' && t.x === 320).length;
                i18n.forceLanguage(lang);
                if (items !== n.items().length) bad.push(lang + ' ' + v + ' ' + items + ' lines drawn of ' + n.items().length);
            }
        }
        ok(!bad.length, name, bad.join('; '));
    });
    // N11-N14 where the line gives way: the software path, a demo playing, a fault; and it comes before the tasks
    await sub('no line on the software path (nothing to press), no visit counted', async (name) => {
        const w = await armed({ name: T + ' soft', path: 'soft' });
        const s = await frame(w);
        ok(!lineOf(s) && newsFile(w).shown === 0, name, statusOf(s) + ' | ' + J(newsFile(w)));
    });
    await sub('a demo playing keeps its line (its stop); the line after it', async (name) => {
        const w = await armed({ name: T + ' demo' });
        w.engines.forEach((e) => { if (e.hud) { e.hud.demoPlaying = () => true; e.hud.demoLeft = () => 42000; } });
        const s = await frame(w);
        w.engines.forEach((e) => { if (e.hud) e.hud.demoPlaying = () => false; });
        const s2 = await frame(w);
        ok(/Идёт демо/.test(statusOf(s)) && lineOf(s2), name, statusOf(s) + ' | ' + statusOf(s2));
    });
    // N12b the cameras' show («Показать на приборке», 0.33.0) in P: the header says DEMO, so no line over it; the line after it
    await sub('the cameras\' show playing (in P): no line, the phrase not «Обновлено»; the show over: the line first', async (name) => {
        const w = await armed({ name: T + ' cams show' });
        await clock.tick(1100);
        const c = eng(w, 'cluster'), why = c.camsDemoBlocked(), started = c.playCamsDemo();
        const s = await frame(w), playing = c.camsDemoPlaying();
        await clock.tick(28000);
        const s2 = await frame(w);
        ok(why === null && started && playing && !lineOf(s) && !/Обновлено/.test(statusOf(s)) && !c.camsDemoPlaying() && lineOf(s2) && s2.keys[0] === 'news', name,
            String(why) + ' ' + started + ' ' + playing + ' | ' + statusOf(s) + ' | ' + c.camsDemoPlaying() + ' ' + statusOf(s2));
    });
    await sub('a fault before the line', async (name) => {
        const w = await armed({ name: T + ' fault', noHud: true });
        const s = await frame(w);
        ok(/HUD не запустился/.test(statusOf(s)), name, statusOf(s));
    });
    await sub('the line before a task; the task after it', async (name) => {
        // 0.36 (B1): the task is the F40 question (the HUD put back in the centre is no task any more)
        const w = await armed({ name: T + ' task', values: {}, files: { 'panel/checks.json': { onMigrated: '2026-12-01T00:00:00.000Z' } } });
        let s = await frame(w);
        const first = statusOf(s), was = lineOf(s) && s.keys[0] === 'news';
        if (was) { s = await pressKey(w, s, 'news'); s = await goMain(w); }
        ok(was && /Это BMW M135i \(F40\)\?/.test(statusOf(s)), name, first + ' | ' + statusOf(s));
    });
    // N15 page_news.js that does not load: no line, More and the main screen as in 0.33, the page goes on, one error
    await sub('page_news.js that does not load: no line, More with its 13 places, the main screen 11, one error logged', async (name) => {
        const file = path.join(SHARED, 'page_news.js'), pageFile = path.join(SHARED, 'page.js');
        const load0 = Module._load;
        Module._load = function (req, parent) {
            if (/page_news$/.test(req) && parent && parent.filename && path.dirname(parent.filename) === SHARED) throw new SyntaxError('Unexpected token (a broken page_news.js)');
            return load0.apply(this, arguments);
        };
        const cached = require.cache[file], cachedPage = require.cache[pageFile];
        delete require.cache[file]; delete require.cache[pageFile];
        try {
            const np = problems.length;
            const w = await armed({ name: T + ' broken' });
            if (!w.page) { fail(name, 'the page did not start: ' + problems.slice(np).join(' / ').slice(0, 200)); return; }
            const s = await frame(w), main = s.targets.length, more = await open(w, 'more');
            const logged = problems.splice(np).filter((x) => /page_news\.js did not load/.test(x));
            ok(!lineOf(s) && main === 11 && more.targets.length === 13 && more.keys.indexOf('news') < 0 && logged.length === 1, name, statusOf(s) + ' | main ' + main + ' | more ' + more.targets.length + ' | ' + logged.length);
        } finally {
            Module._load = load0;
            if (cached) require.cache[file] = cached;
            if (cachedPage) require.cache[pageFile] = cachedPage;
        }
    });
}

/* ---------------- 0.36 B1: «О приложении», the developer mode, «Калибровка» only parked, the checks gone ---------------- */

const B1_AMBER = '#f0a830';
/** The first text of a frame (not the chrome's) that matches re, or null. */
function textAt(s, re) { return s.texts.find((t) => !t.frame && (typeof re === 'string' ? t.s === re : re.test(t.s))) || null; }
function checksJson(w) { try { return JSON.parse(fs.readFileSync(path.join(w.dir, 'panel', 'checks.json'), 'utf8')); } catch (e) { return {}; } }

/**
 * «О приложении» (page_about.js) in its states, en and ru: each display and Cluster renderer in plain words, a fault in
 * amber with its reason in a few words (page-side: hud.js problem is an exception's message), the car's data stuck, where
 * the log goes (paired, a server not yet accepting, none, no recorder); the version row is the second place (the door).
 */
async function aboutViews(lang) {
    const R = lang === 'ru', T = '0.36 «О приложении» ' + lang;
    const W = (ru, en) => (R ? ru : en);
    const cases = [
        { name: 'the recorder off', o: { rec: (v) => { v.on = false; } }, lines: [[W(/^Журнал уходит на ваш сервер после поездки/, /^The log goes to your server after a trip/), false, W('Журнал уходит на ваш сервер после поездки, пока включён «Самописец»', 'The log goes to your server after a trip while Recorder is on')]] },
        { name: 'default', o: { rec: (v) => { v.on = true; } }, lines: [[W(/^Приборы: работают · Track$/, /^Cluster: works · Track$/), false], [W(/^HUD: работает · Daily$/, /^HUD: works · Daily$/), false],
            [W(/^Cluster renderer: на связи$/, /^Cluster renderer: connected$/), false],
            [W(/^После поездки этот журнал уходит на ваш сервер/, /^After a trip this log goes to your server/), false, W('После поездки этот журнал уходит на ваш сервер и здесь стирается, журнал карты — копией', 'After a trip this log goes to your server and is erased here; a copy of the map\'s log goes too')]] },
        { name: 'a damaged theme file on the HUD', set: (w) => { const h = eng(w, 'hud'); h.problem = 'layouts/daily.json is not valid JSON (Unexpected token)'; },
            lines: [[W(/^HUD: ошибка — файл темы повреждён$/, /^HUD: error, the theme's file is damaged$/), true]], not: /Unexpected token|not valid JSON/ },
        { name: 'a calibration without this size', o: { hud: '480x240' }, set: (w) => { const h = eng(w, 'hud'); h.problem = 'calibration layout "wincal" has no version for 480x240'; },
            lines: [[W(/^HUD: ошибка — у этой калибровки нет версии для этого HUD$/, /^HUD: error, this calibration has no version for this HUD$/), true]] },
        { name: 'an unknown error', set: (w) => { const c = eng(w, 'cluster'); c.problem = 'something odd 0x1f'; },
            lines: [[W(/^Приборы: ошибка — тема не загрузилась$/, /^Cluster: error, the theme did not load$/), true]], not: /something odd/ },
        { name: 'no cluster engine', o: { noCluster: true }, lines: [[W(/^Приборы: не запустились$/, /^Cluster: did not start$/), true]] },
        { name: 'HUD off', o: { values: { h_on: false } }, lines: [[W(/^HUD: выключен, показывается штатный BMW$/, /^HUD: off, BMW's own shows$/), false]] },
        { name: 'connecting', o: { noRender: true }, lines: [[W(/^Cluster renderer: подключаюсь…$/, /^Cluster renderer: connecting…$/), false]] },
        { name: 'no cluster-render', o: { noRender: true }, pre: () => { try { fs.unlinkSync(process.env.HUD_CLUSTER_SOCKET); } catch (e) { /* gone */ } },
            after: () => fs.writeFileSync(process.env.HUD_CLUSTER_SOCKET, ''), lines: [[W(/^Cluster renderer: не найден/, /^Cluster renderer: not found/), true, W('Cluster renderer: не найден — поставьте его в Store', 'Cluster renderer: not found, install it from the Store')]] },
        { name: 'quarantined', set: (w) => { w.engines.forEach((e) => { if (e.hud) e.hud.client.quarantined = 'too many layers'; }); },
            lines: [[W(/^Cluster renderer: отключил приложение/, /^Cluster renderer: shut the app out/), true, W('Cluster renderer: отключил приложение до своего перезапуска', 'Cluster renderer: shut the app out until it restarts')]] },
        { name: 'car data stuck', o: { sig: fakeSigProbe({ ns: { Light: 'ok', VSM: 'hung' } }).sig },
            lines: [[W(/^Часть данных машины зависла/, /^Part of the car's data is stuck/), true, W('Часть данных машины зависла — вернётся после перезапуска iDrive', 'Part of the car\'s data is stuck: it comes back after an iDrive restart')]] },
        { name: 'a server, not accepted yet', o: { rec: (v) => { Object.assign(v.up, { state: 'pairing', paired: false, code: '482193' }); } },
            lines: [[W(/^Журнал уйдёт на ваш сервер/, /^The log goes to your server/), false, W('Журнал уйдёт на ваш сервер, когда он примет машину', 'The log goes to your server once it has accepted the car')]], not: /482|rec\.example/ },
        { name: 'no server', o: { rec: (v) => { Object.assign(v.up, { state: 'noserver', host: null, paired: false }); } },
            lines: [[W(/^Сервер не задан — журнал остаётся в машине$/, /^No server set: the log stays in the car$/), false]] },
        { name: 'no recorder', o: { recorder: null }, lines: [[W(/^Самописец не запустился/, /^The recorder did not start/), true, W('Самописец не запустился — журнал остаётся в машине', 'The recorder did not start: the log stays in the car')]] },
    ];
    for (const c of cases) {
        let w;
        try {
            if (c.pre) c.pre();
            w = await makeWorld(Object.assign({ name: T + ' ' + c.name, lang }, c.o));
            if (!w.page) { fail(T + ' (' + c.name + ')', 'no page'); continue; }
            if (c.set) c.set(w);
            await clock.tick(1100);
            const s = await open(w, 'about');
            checkFrame(s, { view: 'about', state: c.name });
            // a line may wrap in its column: its start is one text (its colour), the whole of it in the frame's joined words
            const bad = c.lines.filter((l) => { const t = textAt(s, l[0]); return !t || (String(t.color).toLowerCase() === B1_AMBER) !== l[1] || (l[2] && !s.has(l[2])); });
            ok(!bad.length && (!c.not || !s.has(c.not)) && s.keys[0] === 'back' && s.keys[1] === 'about:version',
                T + ' (' + c.name + '): ' + c.lines.map((l) => l[0].source.replace(/^\^|\$$/g, '').replace(/\\/g, '') + (l[1] ? ' (amber)' : '')).join(' / ') + (c.not ? '; never the raw text' : ''),
                bad.map((l) => l[0] + ' ' + JSON.stringify(textAt(s, l[0]) && textAt(s, l[0]).color)).join(', ') + ' | ' + clip(s.all.join(' / '), 400));
        } catch (e) { fail(T + ' (' + c.name + ')', e.message); }
        if (c.after) c.after();
    }
}

/**
 * The developer mode's door (page_dev.js): five presses of «О приложении»'s version row within 4 s ask, four do not,
 * presses 1.2 s apart never do; «Включить» writes checks.json "dev" of this version, «Разработчик ›» and «Выключить
 * режим разработчика» show and the developer view opens; the door asks to turn it off while on; the button turns it off;
 * a "dev" of another version is off. The «подогнано» tag (a layout fitted to the F40's HUD) only in the mode.
 */
async function devDoor() {
    const T = '0.36 developer mode';
    const V = APP_JSON.version;
    let w = await makeWorld({ name: T, lang: 'ru', hud: '480x240' });
    try {
        let s = await open(w, 'about');
        const press = async (n, gap) => { for (let i = 0; i < n; i++) { s = await pressKey(w, s, 'about:version'); await clock.tick(gap); s = await frame(w); } };
        await press(4, 300);
        ok(!w.page.confirm && !checksJson(w).dev, T + ': four presses of the version row ask nothing', JSON.stringify(w.page.confirm && w.page.confirm.title));
        await press(1, 0);
        checkFrame(s, { view: 'about', state: 'the door asks' });
        ok(!!w.page.confirm && s.has(/^Режим разработчика$/) && s.has(/появится раздел «Разработчик»/) && s.keys.indexOf('confirm:yes') >= 0 && s.label(s.keys.indexOf('confirm:yes')) === 'Включить',
            T + ': the fifth press within 4 s asks «Режим разработчика … Включить?»', clip(s.all.join(' / '), 300));
        s = await pressKey(w, s, 'confirm:yes');
        const d = checksJson(w).dev;
        checkFrame(s, { view: 'about', state: 'developer mode on' });
        ok(d && d.v === V && typeof d.at === 'string' && s.keys.indexOf('about:dev') >= 0 && s.keys.indexOf('about:devoff') >= 0 && s.has(/^режим разработчика$/) &&
            w.logLines.some((x) => /page: developer mode on/.test(x)), T + ': «Включить»: checks.json "dev" { v: ' + V + ', at }, «Разработчик ›», «Выключить режим разработчика», one log line',
            JSON.stringify(d) + ' | ' + s.keys.join(' '));
        let s2 = await pressKey(w, s, 'about:dev');
        ok(s2.keys.indexOf('details:tab:gen') === 1 && s2.has(/^Cat Clusters \d+\.\d+\.\d+ · developer mode/), T + ': «Разработчик ›» opens the developer view («Общее» first)', s2.keys.join(' '));
        // the «подогнано» tag: only in the mode (a layout without a version of its own for the F40's HUD)
        const h = eng(w, 'hud');
        if (h && h.layouts) h.layouts.sizedFile = () => false;
        s2 = await goMain(w);
        s2 = await pressKey(w, s2, 'gallery:hud');
        const fittedOn = s2.all.filter((x) => x === 'подогнано').length;
        w.page.devPage.setDev(w.page, false);
        s2 = await frame(w);
        const fittedOff = s2.all.filter((x) => x === 'подогнано').length;
        ok(fittedOn >= 10 && fittedOff === 0, T + ': «подогнано» on the F40\'s gallery only in the developer mode', fittedOn + ' on, ' + fittedOff + ' off');
        w.page.devPage.setDev(w.page, true);
        // the door while on asks to turn it off
        s = await open(w, 'about');
        await press(5, 200);
        ok(!!w.page.confirm && s.has('Выключить режим разработчика? Раздел «Разработчик» и его строки пропадут.'), T + ': five presses while on ask to turn it off', clip(s.all.join(' / '), 300));
        s = await pressKey(w, s, 'confirm:yes');
        ok(!checksJson(w).dev && s.keys.indexOf('about:dev') < 0 && !s.has(/^режим разработчика$/), T + ': yes: "dev" gone, no «Разработчик ›»', JSON.stringify(checksJson(w)) + ' | ' + s.keys.join(' '));
        // presses 1.2 s apart: five of them span 4.8 s, never a question
        await clock.tick(5000);
        await press(6, 1200);
        ok(!w.page.confirm && !checksJson(w).dev, T + ': six presses 1.2 s apart ask nothing (five within 4 s, not any five)', JSON.stringify(w.page.confirm && w.page.confirm.title));
        // «Выключить режим разработчика»
        w.page.devPage.setDev(w.page, true);
        s = await frame(w);
        s = await pressKey(w, s, 'about:devoff');
        ok(!checksJson(w).dev && s.keys.indexOf('about:devoff') < 0, T + ': «Выключить режим разработчика» turns it off at once', JSON.stringify(checksJson(w)));
    } catch (e) { fail(T, e.stack.split('\n').slice(0, 3).join(' | ')); }
    // a mode of another version (an update): off; this version's: on
    for (const c of [['0.0.1', false], [V, true]]) {
        try {
            w = await makeWorld({ name: T + ' ' + c[0], lang: 'ru', files: { 'panel/checks.json': { onMigrated: 'x', f40Asked: 'x', f40EngineAsked: 'x', dev: { v: c[0], at: '2026-12-01T00:00:00.000Z' } } } });
            const s = await open(w, 'about');
            ok((s.keys.indexOf('about:dev') >= 0) === c[1], T + ': checks.json "dev" of ' + (c[1] ? 'this version: on' : 'version ' + c[0] + ': off (a new version starts with it off)'), s.keys.join(' '));
        } catch (e) { fail(T + ' ' + c[0], e.message); }
    }
}

/**
 * «Калибровка» only parked (page_dev.js): with the lever in D no calibration can be pressed and a line says why
 * («Убрать калибровку» stays); in P the chips work; a chip drawn while parked and pressed after the lever went to D
 * changes nothing (looked at again at the press); with no engine to ask (HUD only: only the cluster's engine has the
 * demo objects) and with an engine whose parkedWhy throws, it counts as not parked even in P.
 */
async function calParked() {
    const T = '0.36 calibration only parked';
    const tab = async (w) => { const s = await open(w, 'details'); return pressKey(w, s, 'details:tab:cal'); };
    try {
        let w = await makeWorld({ name: T + ' D', lang: 'ru', hud: '480x240', lever: 'D' });
        let s = await tab(w);
        checkFrame(s, { view: 'details', state: 'calibration, the lever in D' });
        const calKeys = s.keys.filter((k) => /^cal:(cluster|hud):/.test(k));
        ok(!calKeys.length && s.has(/^Только на стоянке: поставьте рычаг в P и остановитесь$/) && s.has(/^Убрать калибровку$/) && w.store.get('c_hudLayout') !== 'grid',
            T + ': lever in D: no calibration to press, «Только на стоянке: поставьте рычаг в P и остановитесь», «Убрать калибровку» there', calKeys.join(' ') + ' | ' + s.keys.join(' '));
        w = await makeWorld({ name: T + ' P', lang: 'ru', hud: '480x240' });
        s = await tab(w);
        ok(s.keys.indexOf('cal:cluster:grid') >= 0 && !s.has(/Только на стоянке/), T + ': lever in P: the calibrations can be pressed', s.keys.join(' '));
        s = await pressKey(w, s, 'cal:cluster:grid');
        ok(w.store.get('c_hudLayout') === 'grid' && w.store.get('c_on') === true, T + ': in P «Сетка на приборах» turns the grid on', w.store.get('c_hudLayout'));
        s = await pressKey(w, s, 'cal:off');
        // drawn parked, pressed after the lever went to D
        s = await frame(w);
        const i = s.keys.indexOf('cal:hud:grid');
        w.engines.forEach((e) => { if (e.hud && e.hud.demo && e.hud.demo.real) e.hud.demo.real.live.stage = 'D'; });
        const before = w.store.get('h_hudLayout');
        if (i >= 0) s = await pressAt(w, s, i);
        ok(i >= 0 && w.store.get('h_hudLayout') === before && !w.page.status.get('calPrev'), T + ': a chip drawn in P and pressed after the lever went to D changes nothing', before + ' -> ' + w.store.get('h_hudLayout'));
        // no engine to ask (only the cluster's engine has the warnings' demo, hud.js): the HUD's chips drawn, none to
        // press, the amber line; and the same when the engine's own answer throws
        const notParked = (s2, w2, what) => {
            const keys = s2.keys.filter((k) => /^cal:(cluster|hud):/.test(k));
            ok(s2.has(/^Сетка на HUD$/) && !keys.length && s2.has(/^Только на стоянке: поставьте рычаг в P и остановитесь$/) && w2.store.get('h_hudLayout') !== 'grid',
                T + ': ' + what + ': «Сетка на HUD» drawn, nothing to press, «Только на стоянке…»', keys.join(' ') + ' | ' + s2.keys.join(' '));
        };
        // 0.39.0: the test over BMW's dials: a chip and a line; no setting written; it ends with the view, the tab, the screen
        for (const lang of ['ru', 'en']) {
            const N = lang === 'ru' ? /^Проба поверх шкал BMW$/ : /^Test over BMW's dials$/, LINE = lang === 'ru' ? /четыре зелёные полосы.*Снимите все приборы/ : /Four green stripes.*Photograph the whole cluster/;
            w = await makeWorld({ name: T + ' dials ' + lang, lang, hud: '480x240', values: { c_byMode: false, c_hudLayout: 'gt3' } });
            await clock.tick(1100);
            const c = eng(w, 'cluster'), vals = JSON.stringify(w.store.values), shown = [], up = () => c.activeName === 'bmwdials' && c.dials.on;
            const car = c.alertsDemo.car;
            s = await tab(w); s = await pressKey(w, s, 'cal:dials');                                           // the engine off: the car sends no revs
            const silent = !up() && s.has(lang === 'ru' ? /^Заведите двигатель: проба идёт, только пока машина присылает обороты$/ : /^Start the engine: /);
            w.page.back(); await flush();
            car.rpmSampleAt = Infinity;        // from here on the car is heard (this world sends no samples)
            const line = (f) => f.texts.filter((t) => !t.frame).map((t) => t.s).join(' ');
            s = await tab(w);
            checkFrame(s, { view: 'details', state: 'calibration with the test over BMW\'s dials' });
            const there = N.test(s.label(s.keys.indexOf('cal:dials'))) && LINE.test(line(s));
            s = await pressKey(w, s, 'cal:dials'); await clock.tick(200); shown.push(up());
            s = await frame(w);
            checkFrame(s, { view: 'details', state: 'the test over BMW\'s dials on' });
            s = await pressKey(w, s, 'cal:dials'); shown.push(up());                                          // the chip again
            s = await pressKey(w, s, 'cal:dials'); shown.push(up());
            s = await pressKey(w, s, 'details:tab:gen'); shown.push(up());                                   // another tab
            s = await pressKey(w, s, 'details:tab:cal'); s = await pressKey(w, s, 'cal:dials'); shown.push(up());
            s = await pressKey(w, s, 'cal:off'); shown.push(up());                                           // «Убрать калибровку»
            s = await pressKey(w, s, 'cal:dials'); shown.push(up());
            w.page.back(); await flush(); shown.push(up());                                                  // the view closed
            s = await tab(w); s = await pressKey(w, s, 'cal:dials'); shown.push(up());
            w.visFns.forEach((fn) => fn('MAIN', false)); await flush(); shown.push(up());                    // the screen closed
            w.visFns.forEach((fn) => fn('MAIN', true)); await flush(); shown.push(up());
            ok(silent && there && JSON.stringify(shown) === JSON.stringify([true, false, true, false, true, false, true, false, true, false, false]) && c.activeName === 'gt3' && JSON.stringify(w.store.values) === vals && !w.page.status.get('calPrev'),
                T + ' (' + lang + ', 0.39.0): «Проба поверх шкал BMW» with one line; with the engine off it does not start and says so; on by its chip, off by the chip, another tab, «Убрать калибровку», the view or the screen closed, and not back by itself; GT3 stays the choice, nothing written',
                JSON.stringify([silent, there, shown, c.activeName, s.keys]));
            // a warning of BMW: it ends, and the page says why; the lever out of P: no chip
            s = await frame(w); s = await pressKey(w, s, 'cal:dials');
            c.alerts.ccShow.push(15); c._tick();                       // (no timers of the engine in this world)
            const off1 = !up();
            s = await frame(w);
            checkFrame(s, { view: 'details', state: 'the test over BMW\'s dials ended by a warning' });
            const said1 = s.has(lang === 'ru' ? /^BMW показывает предупреждение: проба идёт только без него$/ : /^BMW has a warning up: the test shows only without one$/);
            c.alerts.ccShow.length = 0;
            c.demo.real.live.stage = 'D'; s = await frame(w);
            ok(off1 && said1 && s.keys.indexOf('cal:dials') < 0 && N.test(s.texts.map((t) => t.s).find((x) => N.test(x)) || ''), T + ' (' + lang + ', 0.39.0): a warning of BMW ends it and the page says so; out of P its chip is drawn, none to press', JSON.stringify([off1, said1, s.keys]));
            dispose(w);
        }
        w = await makeWorld({ name: T + ' HUD only', lang: 'ru', hud: '480x240', noCluster: true });
        s = await tab(w);
        notParked(s, w, 'HUD only (no engine with a demo), lever in P');
        w = await makeWorld({ name: T + ' throws', lang: 'ru', hud: '480x240' });
        w.engines.forEach((e) => ['camsDemo', 'alertsDemo'].forEach((k) => {
            if (e.hud && e.hud[k]) e.hud[k].parkedWhy = () => { throw new Error('no car data'); };
        }));
        s = await tab(w);
        notParked(s, w, 'the engine\'s parkedWhy throws, lever in P');
    } catch (e) { fail(T, e.stack.split('\n').slice(0, 3).join(' | ')); }
}

/**
 * «Записать в журнал» (page_dev.js): every line of «Общее» and «Сигналы» into the app's log once as "dev dump: …",
 * the count on the view; a second press within 5 s writes nothing; never the recorder's key, its host or a position.
 */
async function devDump() {
    const T = '0.36 «Записать в журнал»';
    try {
        const { sig } = fakeSigProbe({ last: { mode: 'SPORT_INDIVIDUAL' } });
        const w = await makeWorld({ name: T, lang: 'ru', hud: '480x240', sig });
        let s = await open(w, 'details');
        const n0 = w.logLines.length;
        s = await pressKey(w, s, 'dev:dump');
        const dumped = w.logLines.slice(n0).filter((x) => /dev dump: /.test(x));
        const head = /dev dump: (\d+) lines/.exec(dumped[0] || '');
        checkFrame(s, { view: 'details', state: 'written to the log', dev: true });
        ok(!!head && +head[1] === dumped.length - 1 && dumped.some((x) => /dev dump: Cat Clusters \d+\.\d+\.\d+/.test(x)) && dumped.some((x) => /dev dump: sig mode n \d+ SPORT_INDIVIDUAL$/.test(x)) &&
            dumped.some((x) => /dev dump: Recorder: /.test(x)) && s.has(new RegExp('^Записано в журнал строк: ' + (head ? head[1] : 'x') + '$')),
            T + ': one header and every line of «Общее» and «Сигналы» ("sig mode n 10 SPORT_INDIVIDUAL"), the count on the view', clip(dumped.slice(0, 4).join(' / '), 300));
        const all = dumped.join('\n');
        ok(all.indexOf(REC_KEY) < 0 && all.indexOf(String(REC_LAT)) < 0 && all.indexOf(String(REC_LON)) < 0 && all.indexOf(REC_HOST) < 0,
            T + ': never the recorder\'s key, its server or a position');
        const n1 = w.logLines.length;
        await clock.tick(2000);
        s = await frame(w);
        s = await pressKey(w, s, 'dev:dump');
        const again = w.logLines.slice(n1).filter((x) => /dev dump: /.test(x)).length;
        await clock.tick(4000);
        s = await frame(w);
        s = await pressKey(w, s, 'dev:dump');
        const later = w.logLines.slice(n1).filter((x) => /dev dump: /.test(x)).length;
        ok(again === 0 && later === dumped.length, T + ': a second press within 5 s writes nothing; after it, all again', again + ', ' + later);
    } catch (e) { fail(T, e.stack.split('\n').slice(0, 3).join(' | ')); }
}

/**
 * The developer's checks gone (0.36): More's tiles 11 and 12 are «Сервер» and «О приложении» (no «Проверки», no «Все
 * настройки списком» tile), «О приложении» opens with Back first, «Сервер» opens a view with Back first; no amber dot
 * (the page has no pending tasks), nothing of the mirror helper or the HUD probe read or sent.
 */
/**
 * 0.36 INT: More's «Сервер» tile says the server's state in its colour (page_server.js tileWarn): amber when the server
 * did not accept the car (the uploader's refusal, or the cameras' kept on the flash), grey when paired.
 */
async function serverTileTone() {
    const T = '0.36 More › «Сервер» tile';
    const amber = String(require(path.join(SHARED, 'page_style.js')).C.amber).toLowerCase();
    const cases = [
        ['paired', {}, /^привязан$/, false],
        ['refused', { rec: (v) => { v.up.state = 'refused'; v.up.http = 401; } }, /^не принял машину$/, true],
        ['refused by the cameras, the uploader paired', { rec: (v) => { Object.assign(v.up, { state: 'idle', paired: true }); },
            cams: (cv) => { cv.data.src = 'nokey'; Object.assign(cv.dl, { state: 'refused', why: 'refused', canCheck: false }); cv.pos.state = 'off'; } }, /^не принял машину$/, true],
    ];
    const bad = [];
    for (const c of cases) {
        const w = await makeWorld(Object.assign({ name: T + ' ' + c[0], lang: 'ru', values: { recOn: true } }, c[1]));
        const s = await open(w, 'more'), k = s.keys.indexOf('tile:server');
        const t = k < 0 ? null : s.inTarget[k].find((x) => c[2].test(x.s));
        if (!t || (String(t.color).toLowerCase() === amber) !== c[3]) bad.push(c[0] + ': ' + (t ? t.s + ' ' + t.color : 'no ' + c[2] + ' on the tile (' + (k < 0 ? 'no tile' : s.inTarget[k].map((x) => x.s).join(' / ')) + ')'));
        dispose(w);
    }
    ok(!bad.length, T + ': «привязан» grey; «не принял машину» amber for the uploader\'s refusal and for the cameras\' kept one', bad.join(' | '));
}

/**
 * 0.36 INT: no words on the page send the driver to «Проверки» any more: the cameras that did not start and «Демо»
 * without the cluster's engine name «Ещё» › «О приложении»; no page file draws an English key naming More › Checks
 * (page_news.js's line on what replaced it aside).
 */
async function checksWords() {
    const T = '0.36 the words that pointed to «Проверки»';
    const bad = [];
    fs.readdirSync(SHARED).filter((f) => /^page.*\.js$/.test(f)).forEach((f) => {
        const t = fs.readFileSync(path.join(SHARED, f), 'utf8'), re = /\bL\(\s*'((?:\\.|[^'\\])*)'/g;
        let m; while ((m = re.exec(t))) if (/More › Checks|Checks > |Developer details/.test(m[1])) bad.push(f + ': ' + m[1]);
    });
    const w = await makeWorld({ name: T, lang: 'ru', cams: null });
    await clock.tick(1100);
    const s = await open(w, 'cams');
    if (!s.has(/^Подробности: «Ещё» › «О приложении»$/) || s.has(/Проверки/)) bad.push('«Камеры» without the cameras: ' + clip(s.all.join(' / '), 200));
    dispose(w);
    ok(!bad.length, T + ': «Камеры» that did not start say «Подробности: «Ещё» › «О приложении»», no page file names More › Checks', bad.join(' | '));
}

async function checksGone() {
    const T = '0.36 checks gone';
    try {
        const w = await makeWorld({ name: T, lang: 'ru', hud: '480x240', probe: 1 });
        let s = await open(w, 'more');
        const tiles = s.keys.filter((k) => /^tile:/.test(k));
        ok(tiles.length === 12 && tiles[10] === 'tile:server' && tiles[11] === 'tile:about' && s.label(s.keys.indexOf('tile:server')).indexOf('Сервер') === 0 &&
            s.label(s.keys.indexOf('tile:about')).indexOf('О приложении') === 0 && !s.has(/^Проверки$/) && !s.has(/^Все настройки списком$/),
            T + ': More\'s tiles 11 and 12: «Сервер», «О приложении»; no «Проверки», no «Все настройки списком» tile', tiles.join(' '));
        let v = await pressKey(w, s, 'tile:server');
        ok(v.keys[0] === 'back' && w.page.stack.length === 3, T + ': «Сервер» opens a view (Back first)', v.keys.slice(0, 4).join(' '));
        s = await open(w, 'more');
        v = await pressKey(w, s, 'tile:about');
        ok(v.keys[0] === 'back' && v.keys[1] === 'about:version' && w.page.top().v === 'about', T + ': «О приложении» opens «about»', v.keys.join(' '));
        ok(typeof w.page.status.pending !== 'function' && typeof w.page.status.mirror !== 'function' && w.page.status.tasks().every((t) => t.id === 'T4'),
            T + ': no pending() (no dot on «Ещё»), no mirror(), only the F40 question as a task', JSON.stringify(w.page.status.tasks().map((t) => t.id)));
        ok(!w.sent.some((x) => /hud_probe/.test(x.m.op)), T + ': nothing asks cluster-render for a HUD probe', w.sent.map((x) => x.m.op).filter((o) => /probe/.test(o)).join(' '));
    } catch (e) { fail(T, e.stack.split('\n').slice(0, 3).join(' | ')); }
}

/* ---------------- 0.36 (B4): «Карта»: the Store's update of Maps on cluster, its logs, the turn card, «Подробнее» ---------------- */

/** The Store's updater link's state as its socket would have brought it (no socket here: what is sent goes to w.storeSent). */
function storeState(w, o) {
    const sl = w.upd;
    if (!sl) return;
    const SL = require(path.join(SHARED, 'store_link.js'));
    sl._apply = () => {};
    w.storeSent = w.storeSent || [];
    if (o.st === null) { sl.sock = null; sl.up = false; sl.err = 'noUpdater'; sl.r = null; sl.state = null; }
    else if (o.st) {
        sl.sock = { write: (d) => { String(d).split('\n').filter(Boolean).forEach((l) => w.storeSent.push(l)); return true; }, end() {}, destroy() {} };
        sl.up = true; sl.err = null;
        sl.state = { busy: o.st.busy || null, rebooting: !!o.st.rebooting, at: Date.now() };
        sl.r = SL.rowOf(o.st);
    }
    if (o.job !== undefined) sl.job = o.job ? Object.assign({ at: Date.now(), from: '0.19.0', to: '0.20.0', code: null, raw: '', busy: null, reboot: false }, o.job) : null;
}
/** Maps on cluster's row in the updater's state, and the state around it. */
const WOCROW = (o) => Object.assign({ id: 'waze-on-cluster', kind: 'tool', title: 'Maps on cluster', version: '0.20.0', installed: '0.19.0', status: 'update', blocked: null, queued: false,
    pendingReboot: false, problem: null, error: null }, o || {});
const UST = (row, o) => Object.assign({ type: 'state', busy: null, rebooting: false, components: row ? [WOCROW({ id: 'cluster-render', installed: '0.9.5', version: '0.9.5', status: 'installed' }), row] : [] }, o || {});
/** The logs service's last state in a world's woc_ctl.js (no socket: held says whether the view still holds one). */
function logsState(w, o) {
    if (!w.woc) return;
    w.woc.lg.st = o.st ? Object.assign({ url: null, saving: false, error: null, saved: null, n: 0, size: null, at: require(path.join(SHARED, 'steady.js')).now() }, o.st) : null;
    w.woc.lg.err = o.err || null;
    const t = process.hrtime();
    w.woc.lg.at = o.pressedAgo === undefined ? -Infinity : t[0] * 1000 + t[1] / 1e6 - o.pressedAgo;
}
/** The developer mode on or off for fn (page_dev.js devOn(), as page_map.js asks it). */
async function withDev(on, fn) {
    const D = require(path.join(SHARED, 'page_dev.js'));
    const was = D.devOn;
    D.devOn = () => on;
    try { return await fn(); } finally { D.devOn = was; }
}

async function mapB4(lang) {
    const R = lang === 'ru';
    const URL = 'http://192.0.2.1:8475/0123456789abcdef0123456789abcdef/';
    const S = [
        // the update through the Store (A1): the version line, the button parked only, the question, one line on «Да»
        { state: 'store: no updater', o: { W: MW(), ps: MPS(), kmh: 0 }, store: { st: null }, more: R && [/^Движок карты: нет связи со Store$/], nokeyMore: 'storeUpdate' },
        { state: 'store: up to date', o: { W: MW(), ps: MPS(), kmh: 0 }, store: { st: UST(WOCROW({ installed: '0.20.0', status: 'installed' })) }, more: R && [/^Движок карты 0\.20\.0: последняя версия$/], nokeyMore: 'storeUpdate' },
        { state: 'store: not installed', o: { W: null, installed: false }, store: { st: UST(WOCROW({ installed: null, status: 'available' })) }, more: R && [/^Движок карты не установлен: поставьте его в Store$/], nokeyMore: 'storeUpdate' },
        // OWN-4 (0.36.0): not installed, parked: no «Сохранить журналы карты» (a press asked a service that is not there and
        // said «обновите его»), no «Android Auto… в старом приложении»; the right column says why
        { state: 'store: not installed, parked', o: { W: null, installed: false, kmh: 0 }, store: { st: UST(WOCROW({ installed: null, status: 'available' })) },
            more: R && [/^Движок карты не установлен: поставьте его в Store$/], moreNot: [/^Сохранить журналы карты$/, /^Save the map's logs$/, /Android Auto/, /не умеет сохранять журналы|cannot save its logs/], nokeyMore: 'logsSave' },
        { state: 'store: not in any source', o: { W: MW(), ps: MPS(), kmh: 0 }, store: { st: UST(null) }, more: R && [/^Движка карты нет в источниках Store$/], nokeyMore: 'storeUpdate' },
        { state: 'store: an update, parked', o: { W: MW(), ps: MPS(), kmh: 0 }, store: { st: UST(WOCROW()) }, more: R && [/^Движок карты 0\.19\.0, в Store есть 0\.20\.0$/, /^Обновить движок карты до 0\.20\.0$/],
            keyMore: 'storeUpdate', press: 'storeUpdate', asked: R && [/^Обновить движок карты\?$/, /Store поставит 0\.20\.0\. Карта на приборах и HUD на миг пропадёт, пока движок перезапускается\./,
                /Если карта телефона не вернётся, нажмите «Вернуть карту на HUD»\./, /Только на стоянке, рычаг в P\./, /^Обновить$/, /^Отмена$/],
            yes: true, sentYes: ['{"op":"install","id":"waze-on-cluster","rid":1}'], afterYes: R && [/^Спрашиваю Store…$/], nokeyAfter: 'storeUpdate' },
        { state: 'store: an update, moving', o: { W: MW(), ps: MPS(), kmh: 30 }, store: { st: UST(WOCROW()) }, more: R && [/^Обновить движок карты до 0\.20\.0$/, /^машина едет$/], nokeyMore: 'storeUpdate' },
        { state: 'store: an update, the demo', o: { W: MW(), ps: MPS(), kmh: 0 }, pre: (w) => { w.woc.motion = Object.assign({}, w.woc.motion, { demo: () => true }); }, store: { st: UST(WOCROW()) },
            more: R && [/^идёт демо$/], nokeyMore: 'storeUpdate' },
        { state: 'store: an update, lever in D', o: { W: MW(), ps: MPS(), kmh: 0, lever: 'D' }, store: { st: UST(WOCROW()) }, more: R && [/^рычаг не в P$/], nokeyMore: 'storeUpdate' },
        // the row blocked by the Store, or the head unit restarting: the button off, why in our words; the Store's own words behind «Подробнее»
        { state: 'store: an update, the row blocked', o: { W: MW(), ps: MPS(), kmh: 0 }, store: { st: UST(WOCROW({ blocked: 'held back by the test' })) },
            more: R && [/^Store не даёт обновить: см\. «Подробнее»$/], nokeyMore: 'storeUpdate', raw: [/^held back by the test$/], rawView: R && [/^STORE$/, /^Почему Store не даёт обновить$/], rawNot: [/^Store$/] },
        { state: 'store: an update, iDrive restarting', o: { W: MW(), ps: MPS(), kmh: 0 }, store: { st: UST(WOCROW(), { rebooting: true }) }, more: R && [/^iDrive перезапускается$/], nokeyMore: 'storeUpdate' },
        // the map on the cluster alone: the question names the button «Карта» would show then («Вернуть карту»)
        { state: 'store: an update, the map on the cluster alone', o: { W: MW({ hud: 0, hud_why: 'off' }), ps: MPS(), kmh: 0 }, store: { st: UST(WOCROW()) }, keyMore: 'storeUpdate',
            press: 'storeUpdate', asked: R && [/Если карта телефона не вернётся, нажмите «Вернуть карту»\./], askedNot: R && [/«Вернуть карту на HUD»/] },
        { state: 'store: an update, the Store busy', o: { W: MW(), ps: MPS(), kmh: 0 }, store: { st: UST(WOCROW(), { busy: { id: 'cluster-render', phase: 'download', progress: 1, total: 2 } }) },
            more: R && [/^Store сейчас ставит другое$/], nokeyMore: 'storeUpdate' },
        { state: 'store: queued', o: { W: MW(), ps: MPS(), kmh: 0 }, store: { st: UST(WOCROW({ queued: true })), job: { phase: 'queued' } }, more: R && [/^Ждёт очереди в Store…$/], nokeyMore: 'storeUpdate' },
        { state: 'store: downloading', o: { W: MW(), ps: MPS(), kmh: 0 }, store: { st: UST(WOCROW(), { busy: { id: 'waze-on-cluster', phase: 'download', progress: 2000000, total: 5000000 } }),
            job: { phase: 'running', busy: { phase: 'download', progress: 2000000, total: 5000000 } } }, more: R && [/^Загружаю… 40 %$/], nokeyMore: 'storeUpdate' },
        { state: 'store: done, a restart to come', o: { W: MW(), ps: MPS(), kmh: 0 }, store: { st: UST(WOCROW({ installed: '0.20.0', status: 'installed', pendingReboot: true })), job: { phase: 'done', reboot: true } },
            more: R && [/^Обновлено до 0\.20\.0: заработает после перезапуска iDrive$/], nokeyMore: 'restore' },
        // after the update the render restarted while the phone streamed: the map lost, «Вернуть карту на HUD» right there
        { state: 'store: done, the map lost', o: { W: MW(LOST), ps: MPS(), kmh: 0 }, store: { st: UST(WOCROW({ installed: '0.20.0', status: 'installed' })), job: { phase: 'done' } },
            map: R && [/^Вернуть карту на HUD$/], more: R && [/^Обновлено до 0\.20\.0$/, /^Вернуть карту на HUD$/], keyMore: 'restore' },
        // the cluster's map lost (the HUD shows none): «Вернуть карту», in «Карта › Ещё» as in «Карта»
        { state: 'store: done, the cluster map lost', o: { W: MW({ state: 'idle', reason: 'Stream lost: the decoder gave up', hud: 0, hud_why: 'off' }), ps: MPS(), kmh: 0 },
            store: { st: UST(WOCROW({ installed: '0.20.0', status: 'installed' })), job: { phase: 'done' } }, map: R && [/^Вернуть карту$/], mapNot: R && [/^Вернуть карту на HUD$/],
            more: R && [/^Обновлено до 0\.20\.0$/, /^Вернуть карту$/], moreNot: R && [/^Вернуть карту на HUD$/], keyMore: 'restore' },
        { state: 'store: refused', o: { W: MW(), ps: MPS(), kmh: 0 }, store: { st: UST(WOCROW()), job: { phase: 'failed', code: 'notListed', raw: 'waze-on-cluster is not in any source' } },
            more: R && [/^Движка карты нет в источниках Store$/], raw: [/^waze-on-cluster is not in any source$/] },
        { state: 'store: no answer', o: { W: MW(), ps: MPS(), kmh: 0 }, store: { st: UST(WOCROW()), job: { phase: 'noAnswer', code: 'noAnswer' } }, more: R && [/^Store не ответил: посмотрите в Store$/] },
        { state: 'store: failed, the row\'s error', o: { W: MW(), ps: MPS(), kmh: 0 }, store: { st: UST(WOCROW({ error: 'download: the test\'s source answered 404' })), job: { phase: 'failed', code: 'failed', raw: 'download: the test\'s source answered 404' } },
            more: R && [/^не обновилось: см\. «Подробнее»$/], raw: [/^download: the test's source answered 404$/], rawView: R && [/^Ошибка Store$/], rawNot: [/^Store$/] },
        // the logs (A2): the button parked only, what the service said, the address for a phone (Latin: an address)
        { state: 'logs: parked', o: { W: MW(), ps: MPS(), kmh: 0 }, more: R && [/^Сохранить журналы карты$/, /Android Auto и свои настройки водителей — в «Картах на приборах», старом приложении карты\./], keyMore: 'logsSave' },
        { state: 'logs: moving', o: { W: MW(), ps: MPS(), kmh: 30 }, more: R && [/^Сохранить журналы карты$/, /^машина едет$/], nokeyMore: 'logsSave' },
        { state: 'logs: saving', o: { W: MW(), ps: MPS(), kmh: 0 }, logs: { st: { saving: true, url: URL }, pressedAgo: 2000 }, more: R && [/^Сохраняю журналы…$/], nokeyMore: 'logsSave' },
        { state: 'logs: saved, the address', o: { W: MW(), ps: MPS(), kmh: 0 }, logs: { st: { saved: 'woc-logs-20261219T120000Z.tar.gz', url: URL, n: 1, size: 812000 }, pressedAgo: 60000 },
            more: [R ? /^Сохранено\. На телефоне в точке доступа машины откройте:$/ : /^Saved\. Open on a phone joined to the car's hotspot:$/, new RegExp('^' + URL.replace(/[.]/g, '\\.') + '$')], keyMore: 'logsSave' },
        { state: 'logs: saved, no address', o: { W: MW(), ps: MPS(), kmh: 0 }, logs: { st: { saved: 'woc-logs-20261219T120000Z.tar.gz', url: null, n: 1 }, pressedAgo: 60000 },
            more: R && [/Сохранено\. Адреса нет: включите точку доступа Wi-Fi машины и подключите к ней телефон/] },
        { state: 'logs: no room', o: { W: MW(), ps: MPS(), kmh: 0 }, logs: { st: { error: 'no-space', url: URL }, pressedAgo: 30000 }, more: R && [/^Не сохранено: мало места$/], raw: [/^no-space$/] },
        { state: 'logs: an older Maps on cluster', o: { W: MW(), ps: MPS(), kmh: 0 }, logs: { err: 'noLogs', pressedAgo: 30000 }, more: R && [/^Этот движок карты не умеет сохранять журналы: обновите его$/] },
        // the turn card on BMW's own view (A4): only while no theme holds the map, its three places, the car's view off
        { state: 'turn card: in the theme', o: { W: MW({ turn_card: 'top' }), ps: MPS() }, nokeyMap: 'set:turnCard' },
        { state: 'turn card: BMW\'s view', o: { W: MW({ hosted: 0, hud: 0, hud_why: 'off', turn_card: 'top' }), ps: MPS() }, map: R && [/^Карточка поворота$/, /^Вверху карты$/], keyMap: 'set:turnCard',
            pick: 'set:turnCard', picked: 'pick:bottom', sentPick: ['ctl {"cmd":"turn_card","mode":"bottom"}'] },
        { state: 'turn card: BMW\'s view, the car gives no turns', o: { W: MW({ hosted: 0, hud: 0, hud_why: 'off', turn_card: 'bottom', turn_card_blocked: 'off' }), ps: MPS() },
            map: R && [/^Внизу карты$/, /^Карточка будет пустой: на приборах не выбран вид с навигацией$/] },
        // OWN-5 (0.36.0): an older render (no turn_card) where the card would be: the row dim, «после обновления», no press
        { state: 'turn card: an older render', o: { W: MW({ hosted: 0, hud: 0, hud_why: 'off' }), ps: MPS() }, map: R ? [/^Карточка поворота$/, /^после обновления$/] : [/^Turn card$/, /^after the update$/],
            nokeyMap: 'set:turnCard', dimMap: R ? 'после обновления' : 'after the update' },
        { state: 'turn card: an older render, in the theme', o: { W: MW({ hud: 0, hud_why: 'off' }), ps: MPS() }, mapNot: [/^Карточка поворота$/, /^Turn card$/], nokeyMap: 'set:turnCard' },
        // «Подробнее» with nothing to say
        { state: 'details: nothing', o: { W: MW(), ps: MPS() }, store: { st: UST(WOCROW({ installed: '0.20.0', status: 'installed' })) }, rawView: R && [/^ничего не сообщают$/], rawNone: true },
    ];
    const FAILING = ['views', 'size', 'glyph', 'latin', 'cut', 'target', 'main', 'back', 'cyrillic', 'chips', 'literal', 'words'];
    const found = () => Array.from(issues.values()).filter((x) => FAILING.indexOf(x.check) >= 0).length;
    const before = found();
    let drawn = 0, sentEarly = 0;
    for (const st of S) {
        const w = await makeWorld({ name: lang + ' map B4 ' + st.state, lang, values: { c_mapInTheme: true, c_hudLayout: 'track', c_byMode: false } });
        const where = lang + ' map B4 [' + st.state + ']';
        const want = (s, list, at) => (list || []).forEach((re) => { if (!s.has(re)) issue('words', where + at, 'no ' + re + ' (' + clip(s.all.join(' / '), 300) + ')'); });
        const none = (s, list, at) => (list || []).forEach((re) => { if (s.has(re)) issue('words', where + at, re + ' should not be there (' + clip(s.all.join(' / '), 300) + ')'); });
        try {
            mapState(w, st.o);
            if (st.pre) st.pre(w);
            if (st.store) storeState(w, st.store);
            if (st.logs) logsState(w, st.logs);
            await clock.tick(200);
            let s = await open(w, 'map');
            drawn++;
            checkFrame(s, { view: 'map', state: 'B4 ' + st.state });
            want(s, st.map, '');
            none(s, st.mapNot, '');
            if (st.keyMap && s.keys.indexOf(st.keyMap) < 0) issue('words', where, 'no target ' + st.keyMap + ' (' + s.keys.join(' ') + ')');
            if (st.nokeyMap && s.keys.indexOf(st.nokeyMap) >= 0) issue('words', where, 'a target ' + st.nokeyMap + ' (it should not be there)');
            if (st.dimMap) { const t = textOf(s, st.dimMap); if (!t || String(t.color).toLowerCase() !== String(require(path.join(SHARED, 'page_style.js')).C.dim).toLowerCase()) issue('words', where, '«' + st.dimMap + '» not dim (' + (t ? t.color : 'not drawn') + ')'); }
            if (st.pick) {
                const n = w.mapSent.length;
                s = await pressKey(w, s, st.pick);
                checkFrame(s, { view: 'map', state: 'B4 ' + st.state + ' (list)' });
                if (w.mapSent.length !== n) { sentEarly++; issue('words', where, 'sent on opening the list: ' + w.mapSent.slice(n).join(' | ')); }
                s = await pressKey(w, s, st.picked);
                const got = w.mapSent.slice(n);
                if (JSON.stringify(got) !== JSON.stringify(st.sentPick)) issue('words', where, 'sent ' + JSON.stringify(got) + ', not ' + JSON.stringify(st.sentPick));
            }
            s = await open(w, 'mapMore');
            checkFrame(s, { view: 'mapMore', state: 'B4 ' + st.state });
            want(s, st.more, ' more');
            none(s, st.moreNot, ' more');
            if (st.keyMore && s.keys.indexOf(st.keyMore) < 0) issue('words', where + ' more', 'no target ' + st.keyMore + ' (' + s.keys.join(' ') + ')');
            if (st.nokeyMore && s.keys.indexOf(st.nokeyMore) >= 0) issue('words', where + ' more', 'a target ' + st.nokeyMore + ' (it should not take a press here)');
            if (s.targets.length > 30) issue('target', where + ' more', s.targets.length + ' targets');
            if (st.press) {
                const n = (w.storeSent || []).length;
                s = await pressKey(w, s, st.press);
                checkFrame(s, { view: 'mapMore', state: 'B4 ' + st.state + ' (asked)' });
                want(s, st.asked, ' asked');
                none(s, st.askedNot, ' asked');
                if ((w.storeSent || []).length !== n) { sentEarly++; issue('words', where + ' asked', 'sent before the answer: ' + w.storeSent.slice(n).join(' | ')); }
                if (st.yes) {
                    s = await pressKey(w, s, 'confirm:yes');
                    checkFrame(s, { view: 'mapMore', state: 'B4 ' + st.state + ' (yes)' });
                    const got = (w.storeSent || []).slice(n);
                    if (JSON.stringify(got) !== JSON.stringify(st.sentYes)) issue('words', where + ' yes', 'sent ' + JSON.stringify(got) + ', not ' + JSON.stringify(st.sentYes));
                    want(s, st.afterYes, ' yes');
                    if (st.nokeyAfter && s.keys.indexOf(st.nokeyAfter) >= 0) issue('words', where + ' yes', 'a target ' + st.nokeyAfter + ' right after «Да» (one press, one line)');
                }
            }
            if (!st.press) {
                s = await open(w, 'mapRaw');
                checkFrame(s, { view: 'mapRaw', state: 'B4 ' + st.state });
                const raw = (w.page._mapRaw || []).slice();
                (st.raw || []).forEach((re) => { if (!raw.some((x) => re.test(x))) issue('words', where + ' details', 'no ' + re + ' (' + clip(raw.join(' | '), 300) + ')'); });
                want(s, st.rawView, ' details');
                none(s, st.rawNot, ' details');
                if (st.rawNone && raw.length) issue('words', where + ' details', 'reasons where none came: ' + clip(raw.join(' | '), 200));
            }
        } catch (e) { issue('views', where, e.message.split('\n')[0]); }
        dispose(w);
    }
    ok(drawn === S.length, lang + ' 0.36 B4 «Карта»: the update, the logs, the turn card and «Подробнее» drawn in ' + drawn + ' of ' + S.length + ' states', String(drawn));
    ok(!sentEarly, lang + ' 0.36 B4 «Карта»: nothing sent before «Да» or before a choice in the list', String(sentEarly));
    ok(found() === before, lang + ' 0.36 B4 «Карта»: every state\'s words where they belong, nothing cut, Latin or out of place', (found() - before) + ' new findings, listed with the checks below');
    if (lang !== 'ru') return;
    // the developer's rows (page_dev.js devOn()): CarPlay's Wi-Fi, «Обновить состояние», the copy's frames a second
    const devCase = async (on) => {
        const w = await makeWorld({ name: 'map B4 dev ' + on, lang, values: { c_mapInTheme: true, c_hudLayout: 'track', c_byMode: false } });
        try {
            mapState(w, { W: MW(MIRROR()), ps: MPS(), kmh: 0 });
            await clock.tick(200);
            let s = await open(w, 'map');
            s = await pressKey(w, s, 'tab:copy');
            const fps = s.keys.filter((k) => /^fps:/.test(k)).length;
            s = await open(w, 'mapMore');
            checkFrame(s, { view: 'mapMore', state: 'B4 developer ' + on });
            return { fps, status: s.keys.indexOf('status') >= 0, wifi: s.has(/^Wi-Fi CarPlay: 5 ГГц$/), refresh: s.has(/^Обновить состояние$/) };
        } finally { dispose(w); }
    };
    // a page_map.js that did not load: the main screen's card says what the map does, with no switch of its own (0.36:
    // «Карта в теме» is «Карта»'s alone) and no place to press
    {
        const k = require.resolve(path.join(SHARED, 'page_map.js'));
        const was = require.cache[k] && require.cache[k].exports;
        if (require.cache[k]) require.cache[k].exports = {};
        let s = null, w = null;
        try {
            w = await makeWorld({ name: 'map B4 no page_map', lang, values: { c_mapInTheme: true } });
            s = await frame(w);
        } finally { if (require.cache[k]) require.cache[k].exports = was; }
        const texts = s ? s.all : [];
        ok(!!s && !w.page.mapPage && texts.indexOf('Карта') >= 0 && texts.indexOf('Карта в теме') < 0 && s.keys.indexOf('map') < 0,
            '0.36 B4: page_map.js that did not load: the main screen\'s card «Карта» with the map\'s line, no switch, no place to press', s ? clip(s.keys.join(' ') + ' | ' + texts.join(' / '), 300) : 'no frame');
        if (w) dispose(w);
    }
    const off = await devCase(false), on = await withDev(true, () => devCase(true));
    ok(!off.fps && !off.status && !off.wifi && !off.refresh && on.fps === 3 && on.status && on.wifi && on.refresh,
        '0.36 B4 «Карта»: the copy\'s frames a second, CarPlay\'s Wi-Fi and «Обновить состояние» only in the developer mode', JSON.stringify({ off, on }));
    // D8: «Карта»'s live values in one colour: the list rows page_map.js draws (on the cluster, the theme's window, the turn card,
    // the HUD map, the crop) and the HUD size as the row that names no colour («Карта ночью»). Then the rows again with
    // a value colour of the page's own put into page.js pickRow (as B5's C.value): they follow it, none keeps a colour of
    // page_map.js's. The HUD size names stepRow's colour itself (page_style.js has none for values yet): the first run
    // keeps it in line with the rest
    const Sty = require(path.join(SHARED, 'page_style.js'));
    const values = (s) => s.texts.filter((t) => !t.frame && t.font === 'bold' && (t.align === 'right' || (t.align === 'center' && /%/.test(t.s))))
        .map((t) => [t.s, String(t.color).toLowerCase(), t.align === 'right' ? 'row' : 'size']);
    const valueCase = async (o, tab, own) => {
        // own: page.js pickRow's value colour when it is given none (B5's C.value): page_style.js's C and the page's pickRow
        const w = await makeWorld({ name: 'map B4 values ' + (own || 'plain'), lang, values: { c_mapInTheme: true, c_hudLayout: 'track', c_byMode: false, c_mapNight: 80 } });
        const was = Sty.C.value, pr = w.page.pickRow;
        try {
            if (own) {
                Sty.C.value = own;
                w.page.pickRow = function (cv, x, y, wd, text, value, run, key, h, op) { return pr.call(this, cv, x, y, wd, text, value, run, key, h, Object.assign({}, op, { color: (op && op.color) || Sty.C.value })); };
            }
            mapState(w, o);
            await clock.tick(200);
            let s = await open(w, 'map');
            if (tab) s = await pressKey(w, s, tab);
            checkFrame(s, { view: 'map', state: 'B4 values' + (tab ? ' ' + tab : '') });
            return values(s);
        } finally { if (was === undefined) delete Sty.C.value; else Sty.C.value = was; w.page.pickRow = pr; dispose(w); }
    };
    const VALUES = [
        [{ W: MW({ hosted: 0, hud_map_when: 'always', turn_card: 'top' }), ps: MPS(), kmh: 0 }, null, [/^Везде$/, /^Вверху карты$/, /^80 %$/, /^Всегда$/, /^стандартный \(57 %\)$/]],
        [{ W: MW(MIRROR()), ps: MPS(), kmh: 0 }, 'tab:copy', [/^Копия CarPlay$/, /^Только карта \(авто\)$/]],
    ];
    for (const own of [null, '#fefefe']) {
        const got = [];
        for (const c of VALUES) got.push.apply(got, await valueCase(c[0], c[1], own));
        const miss = VALUES.reduce((m, c) => m.concat(c[2].filter((re) => !got.some((g) => re.test(g[0])))), []).map(String);
        const cols = Array.from(new Set(got.filter((g) => !own || g[2] === 'row').map((g) => g[1])));
        ok(!miss.length && cols.length === 1 && (!own || cols[0] === own),
            '0.36 B4 «Карта» (D8): ' + (own ? 'the list rows\' values in the colour page.js pickRow gives (' + own + ' put in): the map on the cluster, the turn card, the HUD map, the theme\'s window, the crop as «Карта ночью»'
                : 'the live values in one colour: the map on the cluster, the turn card, the HUD map and its size, the theme\'s window, the crop as «Карта ночью»'), JSON.stringify({ miss, got }));
    }
    // and grey while the row takes no press (the render's socket not ours): the turn card, the HUD map, the HUD size; 0.38:
    // «Показывать на приборах» too while the map is off there (on, its two choices of our own can be pressed: in the live colour)
    {
        const dimOf = (got, re) => { const g = got.find((x) => re.test(x[0])); return !!g && g[1] === String(Sty.C.dim).toLowerCase(); };
        const got = await valueCase({ W: MW({ hosted: 0, hud_map_when: 'always', turn_card: 'top' }), ps: MPS(), kmh: 0, owner: false }, null, null);
        const off = await valueCase({ W: MW({ hosted: 0, cluster: 0, hud_map_when: 'always', turn_card: 'top' }), ps: MPS(), kmh: 0, owner: false }, null, null);
        const bad = [/^Вверху карты$/, /^Всегда$/, /^стандартный \(57 %\)$/].filter((re) => !dimOf(got, re)).map(String);
        if (!got.some((x) => x[0] === 'Везде') || dimOf(got, /^Везде$/)) bad.push('«Везде» not live');
        if (!dimOf(off, /^Нет$/)) bad.push('«Нет» not grey');
        ok(!bad.length, '0.36 B4 «Карта» (D8): the values of rows that take no press (the render\'s socket not ours) in grey: the turn card, the HUD map and its size, 0.38 «Показывать на приборах» while off (on, it can be pressed)', JSON.stringify({ bad, got, off }));
    }
}

/* ---------------- 0.36 look (B5: shared/page_style.js, the kit's focus ring) ---------------- */
/** A frame's flat fills, outlines and gradient cards at exactly rect g (x, y, w, h), read off its recording. */
function opsAt(s, g) {
    const u = s.words, f = new Float32Array(u.buffer, u.byteOffset, u.length), out = [];
    const at = (j) => f[j + 1] === Math.fround(g.x) && f[j + 2] === Math.fround(g.y) && f[j + 3] === Math.fround(g.w) && f[j + 4] === Math.fround(g.h);
    for (let j = 0; j + 8 <= u.length; j++) {
        if (u[j] === rec.OP.RRECT && at(j)) out.push({ op: 'fill', r: f[j + 5], col: u[j + 6] });
        else if (u[j] === rec.OP.RSTROKE && at(j)) out.push({ op: 'stroke', r: f[j + 5], width: f[j + 6], col: u[j + 7] });
        else if (u[j] === rec.OP.CARD && at(j)) out.push({ op: 'card' });
    }
    return out;
}
/** Where a frame draws a gradient card (the kit canvas's card(): the old glass): [x, y, w, h] each, its ops walked in order. */
function gradientCards(words) {
    const out = [];
    const spy = new Proxy({ card: (x, y, w, h) => { out.push([x, y, w, h].map(Math.round)); } }, { get: (o, k) => o[k] || (() => 0) });
    rec.play(words, spy);
    return out;
}
async function lookChecks() {
    const T = 'LK 0.36 look';
    const S = require(path.join(SHARED, 'page_style.js'));
    const J = JSON.stringify, C = S.C, P = (c) => rec.pack(c);
    const sub = async (name, fn) => { try { await fn(T + ': ' + name); } catch (e) { fail(T + ': ' + name, String(e && e.message || e).split('\n')[0]); } };
    // LK1 More's tiles: flat cards with a hairline, no gradient (the website's matte look), both languages
    for (const lang of ['ru', 'en']) {
        await sub(lang + ': More\'s 12 tiles are flat cards (C.card) with a 1 px hairline (C.border), no gradient card', async (name) => {
            const w = await makeWorld({ name: T + ' more ' + lang, lang, hud: '480x240' });
            const s = await open(w, 'more');
            const tiles = s.targets.filter((g) => /^tile:/.test(g.key));
            const bad = tiles.filter((g) => {
                const o = opsAt(s, g);
                return !o.some((x) => x.op === 'fill' && x.r === 16 && x.col === P(C.card)) || !o.some((x) => x.op === 'stroke' && x.width === 1 && x.col === P(C.border)) || o.some((x) => x.op === 'card');
            });
            ok(tiles.length === 12 && !bad.length, name, tiles.length + ' tiles; not flat: ' + bad.map((g) => g.key + ' ' + J(opsAt(s, g))).join('; '));
        });
    }
    // LK2 «Стереть всё»: page_style.danger(), a red outline and red words; with nothing to erase grey and no place
    await sub('«Стереть всё» in «Самописец»: a 2 px red outline over a faint red, its words red; nothing to erase: grey words, no red, no place', async (name) => {
        const mk = (n, set) => makeWorld({ name: T + ' ' + n, lang: 'ru', values: { recOn: true }, rec: set });
        const s = await open(await mk('wipe'), 'p11'), i = s.keys.indexOf('rec:wipe'), g = s.targets[i];
        const o = g ? opsAt(s, g) : [], words = i >= 0 ? s.inTarget[i] : [];
        const red = !!g && o.some((x) => x.op === 'stroke' && x.width === 2 && x.col === P(C.red)) && o.some((x) => x.op === 'fill' && x.col === P(S.alpha(C.red, 0.08))) && !o.some((x) => x.col === P(C.blue));
        const said = words.length === 1 && words[0].s === 'Стереть всё' && words[0].color === C.red && words[0].font === 'bold';
        const s2 = await open(await mk('wipe empty', (v) => { Object.assign(v.store, { bytes: 0, trips: 0, segs: 0, unsentSegs: 0, unsentBytes: 0 }); }), 'p11');
        const t2 = s2.texts.find((t) => t.s === 'Стереть всё');
        const u = s2.words, f = new Float32Array(u.buffer, u.byteOffset, u.length);
        let redStroke = 0;
        for (let j = 0; j + 8 <= u.length; j++) if (u[j] === rec.OP.RSTROKE && u[j + 7] === P(C.red) && f[j + 6] === 2) redStroke++;
        const grey = s2.keys.indexOf('rec:wipe') < 0 && !!t2 && t2.color === '#ffffff40' && redStroke === 0;
        ok(red && said && grey, name, J({ red, said, words: words.map((t) => [t.s, t.color, t.font]), ops: o, grey, empty: t2 && t2.color, redStroke }));
    });
    // LK3 the segmented control on the real page (its tx() measures and counts what it cuts): what B2 puts in for the
    // display chips of «Датчики в темах»; both languages, as engChips() names the displays
    for (const lang of ['ru', 'en']) {
        await sub(lang + ': page_style.seg() on the page: a 52 px place per display, side by side in one track, the words inside their part, the chosen one white, nothing cut', async (name) => {
            const w = await makeWorld({ name: T + ' seg ' + lang, lang, hud: '480x240' });
            await frame(w);
            const page = w.page, L = PAGE_TEXT.L, cv = page.ctx.canvas(1600, 520);
            const run = () => {};
            const items = [{ text: L('Cluster'), on: false, run, key: 'eng:cluster' }, { text: L('HUD'), on: true, run, key: 'eng:hud' }];
            page.cuts = 0; page.cutList = [];
            const end = S.seg(page, cv, S.X, 56, items);
            const s = snapshot(w, cv), tg = s.targets;
            const inside = s.texts.filter((t) => !t.frame).every((t) => { const b = box(t), g = tg[t.target]; return !!g && b.x >= g.x && b.x + b.w <= g.x + g.w; });
            const lit = (k) => { const i = s.keys.indexOf(k); return i >= 0 && s.inTarget[i].length === 1 ? s.inTarget[i][0].color : null; };
            const fine = tg.length === 2 && tg.every((g) => g.h === 52 && g.y === 56 && g.r === 26) && tg[0].x === S.X && tg[1].x === tg[0].x + tg[0].w &&
                end === tg[1].x + tg[1].w + 10 && inside && lit('eng:hud') === '#ffffff' && lit('eng:cluster') === C.off && page.cuts === 0 &&
                s.all.join('|') === items.map((x) => x.text).join('|');
            ok(fine, name, J({ targets: tg.map((g) => [g.key, g.x, g.y, g.w, g.h, g.r]), end, inside, cuts: page.cuts, words: s.texts.map((t) => [t.s, t.color]) }));
        });
    }
    // LK4 the kit's chrome: the page gives it the white focus ring (kit/runtime/display.js draws t.focus)
    await sub('the kit\'s chrome theme (M Tricolour, after page.js) has the white focus ring and keeps the page\'s blue for a chosen tab', async (name) => {
        await makeWorld({ name: T + ' theme', lang: 'ru', hud: '480x240' });
        const t = themes.theme('m_tricolour');
        ok(t.focus === '#ffffff' && t.sel === C.blue && t.bg === C.bg, name, J({ focus: t.focus, sel: t.sel, bg: t.bg }));
    });
    // LK5 the matte look in every view: no gradient card left (the readouts' sensor panel, the badge's picture, the HUD
    // position's frame and its move pad were the last), on both HUDs; since INT also the lists and questions over a view
    // (page.js drawPicker / drawConfirm: page_style.panel)
    for (const hud of ['480x240', '800x480']) {
        await sub('ru ' + hud + ': no view, list or question draws a gradient card (the old glass), every card is page_style\'s flat one', async (name) => {
            const w = await makeWorld({ name: T + ' flat ' + hud, lang: 'ru', hud });
            const views = VIEWS.filter((v) => !v.dev), bad = [];
            for (const v of views) {
                const g = gradientCards((await open(w, v.name)).words);
                if (g.length) bad.push(v.name + ' ' + J(g));
            }
            ok(views.length >= 20 && !bad.length, name, views.length + ' views; gradient cards in ' + (bad.join('; ') || 'none'));
        });
    }
}

/* ---------------- 0.40: the owner's own dashboards ---------------- */

const OWN3 = [{ id: 'u_aaaaaa', name: 'Ночная', is: 'good', thumb: 'gt3' }, { id: 'u_bbbbbb', name: 'Track 2', is: 'new', thumb: 'track' }, { id: 'u_cccccc', name: 'Проба с картой', is: 'refused', code: 'link', thumb: 'm' }];
const OWN12 = ['bigmap', 'gt3', 'm', 'mview', 'minimal', 'cruise', 'rally', 'retro80s', 'sport', 'track', 'gt3', 'm'].map((t, i) => ({
    id: 'u_x' + (10000 + i), name: ['Карта и скорость', 'Ночная', 'М', 'Утро', 'Тихая', 'Круиз на юг', 'Зима', 'Ретро 80-х', 'Трасса', 'Очень длинное имя 24 зн.', 'Город', 'Двенадцатая'][i], thumb: t,
    is: i < 5 ? 'good' : i < 7 ? 'new' : 'refused', newer: i === 1 ? 'new' : i === 2 ? 'refused' : undefined, code: ['shader', 'throw', 'need', 'died', 'draw'][i - 7] || 'link',
}));
async function ownDash(lang) {
    const L = lang === 'ru', T = lang + ' 0.40 ';
    const world = (name, o) => makeWorld(Object.assign({ name: lang + ' own ' + name, lang, hud: '480x240' }, o));
    // a theme that breaks is a line in the log: ours, asked for here
    const broken = (w, code) => { const np = problems.length; eng(w, 'cluster')._layoutBroke('u_bbbbbb', new Error('asked for'), code); const got = problems.splice(np); if (got.length !== 1 || !/asked for/.test(got[0])) problems.push.apply(problems, got.concat('not one line')); eng(w, 'cluster')._rebuild(); };
    const own = async (w) => { let s = await goMain(w); s = await pressKey(w, s, 'gallery:cluster'); if (s.keys.indexOf('tab:own') >= 0) s = await pressKey(w, s, 'tab:own'); await clock.tick(50); await new Promise((r) => REAL.setTimeout(r, 30)); return frame(w); };
    const has = (s, re, where) => { if (L && !s.has(re)) issue('words', lang + ' own ' + where, 'no ' + re + ' (shows: ' + clip(s.all.join(' / '), 400) + ')'); };
    const look = (s, state, view) => checkFrame(s, { view: view || 'own', state });

    // nobody without own dashboards sees more than one quiet way to them
    let w = await world('none', { dash: {} });
    let s = await goMain(w); const mainSig = s.sig;
    s = await pressKey(w, s, 'gallery:cluster'); look(s, 'none, the gallery', 'gallery');
    ok(s.keys.indexOf('tab:own') < 0 && s.keys.filter((k) => /^own:/.test(k)).join() === 'own:about' && s.keys[s.keys.length - 1] === 'own:about', T + 'without own dashboards the gallery has one quiet place more, the last one', s.keys.join(' '));
    s = await pressKey(w, s, 'own:about'); look(s, 'what they are', 'ownAbout');
    has(s, /^Свои приборы$/, 'about'); has(s, /Отправить в машину/, 'about'); has(s, /^проверено сегодня в /, 'about');
    const kicks = w.dash.job.kicks.slice(); s = await pressKey(w, s, 'own:check');
    ok(kicks.join() === 'page' && w.dash.job.kicks.join() === 'page,now', T + 'the page opening asks the server, «Проверить сейчас» asks at once', w.dash.job.kicks.join());
    const w0 = await world('no store'); s = await goMain(w0);
    ok(s.sig === mainSig, T + 'the main screen is the same without a store and without a dashboard');
    s = await pressKey(w0, s, 'gallery:cluster'); ok(!s.keys.some((k) => /^own:|^tab:/.test(k)), T + 'the store did not start: the gallery is 0.39\'s', s.keys.join(' '));

    // the server's answers
    for (const [state, job, re, key] of [
        ['no server', { ready: false, host: false, at: null }, /^Сервер не задан$/, 'own:server'], ['not accepted yet', { ready: false, at: null }, /^Сервер ещё не принял машину$/, 'own:server'],
        ['asking', { busy: true }, /^Проверя[юе]/, null], ['no answer', { why: 'net' }, /^Сервер не отвечает · проверено сегодня в /, 'own:check'], ['refused', { why: 'refused' }, /^Сервер не принял машину · /, 'own:check'],
        ['an older server', { why: 'old', at: null }, /^Обновите сервер: на нём ещё нет приборов$/, 'own:check'], ['later', { why: 'later' }, /машина спросит ещё раз сама/, 'own:check'], ['never', { at: null }, /^ещё не проверено$/, 'own:check'],
    ]) {
        w = await world(state, { dash: { items: OWN3, job } }); s = await own(w); look(s, state); has(s, re, state);
        if (key && s.keys.indexOf(key) < 0) issue('views', lang + ' own ' + state, 'no target ' + key);
        s = await goMain(w); s = await pressKey(w, s, 'gallery:cluster');
        if (s.keys[0] !== 'back' || s.keys[1] !== 'tab:ready' || s.keys[2] !== 'tab:own') issue('views', lang + ' own ' + state, 'the tabs are not after «Назад»: ' + s.keys.slice(0, 4).join(' '));
    }
    w = await world('no job', { dash: { items: OWN3 } }); w.page.dashJob = null; s = await own(w); look(s, 'no job'); has(s, /^Связь с сервером не запустилась$/, 'no job');
    w = await world('full', { dash: { items: OWN3, full: true } }); s = await own(w); look(s, 'no room'); has(s, /В машине нет места: новые приборы не сохранились/, 'no room');

    // twelve of them, every line of a card
    w = await world('twelve', { dash: { items: OWN12 }, values: { c_byMode: false, c_hudLayout: 'u_x10000' } });
    ok(w.store.display('c_hudLayout') === 'Карта и скорость' && w.store.display('c_byMode') !== 'Карта и скорость', T + 'the kit\'s list of all settings says its name, not its id', w.store.display('c_hudLayout'));
    s = await goMain(w); look(s, 'one of them chosen', 'main'); has(s, /^свои приборы/, 'main card'); has(s, /^Карта и скорость$/, 'main card');
    s = await pressKey(w, s, 'gallery:cluster'); await new Promise((r) => REAL.setTimeout(r, 60)); s = await frame(w); look(s, 'twelve');
    ok(s.keys.filter((k) => /^own:u_/.test(k)).length === 12 && s.targets.length <= 30, T + 'twelve cards and their tab opened at once when one of them is chosen', s.keys.join(' '));
    [/^новая версия ждёт$/, /^новая версия не подошла$/, /^новая$/, /^нажмите для пробы$/, /^слишком тяжёлая:/, /^не подошла: не открылась$/, /^Нужна новая версия$/].forEach((re) => has(s, re, 'twelve'));
    // from each good one the arrows, the gallery and the switch lead out; the ring: BMW, the themes, the good ones, round
    const ring = [w.store.get('c_hudLayout')];
    for (let i = 0; i < 20; i++) { s = await goMain(w); s = await pressKey(w, s, 'next:cluster'); ring.push(w.store.get('c_hudLayout')); }
    ok(ring.filter((x) => /^u_/.test(x)).length === 6 && ring[20] === 'u_x10000' && ring.indexOf('off') > 0 && ring.indexOf('u_x10005') < 0 && ring.indexOf('u_x10007') < 0 && new Set(ring).size === 20, T + '› goes round BMW\'s cluster, the 14 themes and the five good ones; a new or a refused one is not among them', ring.join(' '));
    s = await goMain(w); s = await pressKey(w, s, 'on:cluster'); const off = w.store.get('c_on'); s = await pressKey(w, s, 'on:cluster');
    ok(off === false && w.store.get('c_on') === true, T + 'the switch works on an own dashboard');
    s = await pressKey(w, s, 'gallery:cluster'); s = await pressKey(w, s, 'tab:ready'); look(s, 'with own ones, «Готовые»', 'gallery'); s = await pressKey(w, s, 'look:gt3');
    ok(w.store.get('c_hudLayout') === 'gt3', T + 'the gallery leads from an own one to a theme', w.store.get('c_hudLayout'));
    // by drive mode
    w = await world('modes', { dash: { items: OWN12 }, values: { c_byMode: true, c_inSport: 'u_x10001' } });
    s = await open(w, 'p1'); look(s, 'an own one for SPORT', 'p1'); has(s, /^Ночная$/, 'the modes');
    s = await pressKey(w, s, 'mode:inEco'); s = await pressKey(w, s, 'tab:own'); look(s, 'for ECO PRO'); has(s, /ECO PRO/, 'for ECO PRO'); s = await pressKey(w, s, 'own:u_x10003');
    ok(w.store.get('c_inEco') === 'u_x10003' && w.store.get('c_inSport') === 'u_x10001', T + 'a good one chosen for a drive mode', w.store.get('c_inEco'));
    // the other views with an own dashboard up
    w = await world('up', { dash: { items: OWN12 }, values: { c_byMode: false, c_hudLayout: 'u_x10000', c_mapInTheme: true } }); eng(w, 'cluster')._rebuild(); await clock.tick(1100);
    for (const v of ['more', 'map', 'cams'].concat(TILES.map((t) => t[0]))) { try { look(await open(w, v), 'an own one up', v); } catch (e) { issue('views', lang + ' own up', v + ': ' + e.message.split('\n')[0]); } }

    // a press on a new one: why not, then its trial
    const card = async (name, o, id) => { const x = await world(name, Object.assign({ dash: { items: OWN3 }, values: { c_byMode: false, c_hudLayout: 'track' } }, o)); eng(x, 'cluster')._rebuild(); if (!o || o.kmh !== null) eng(x, 'cluster').demo.real.live.speed = (o && o.kmh) || 0; if (o && o.set) o.set(x); let f = await own(x); f = await pressKey(x, f, 'own:' + (id || 'u_bbbbbb')); await clock.tick(300); return { w: x, s: await frame(x) }; };
    for (const [state, o, re] of [
        ['moving', { kmh: 40 }, /^Остановитесь, чтобы показать в первый раз$/], ['the lever in D', { lever: 'D' }, /^Поставьте рычаг в P, чтобы показать в первый раз$/],
        ['taken by another app', { set: (x) => { eng(x, 'cluster').ownHeld = () => 'held'; } }, /^Приборы сейчас заняты другим приложением$/], ['not ready', { set: (x) => { eng(x, 'cluster').ownHeld = () => 'notready'; } }, /^Приборы ещё не готовы/],
        ['no room for the trial', { set: (x) => { x.dash.ud._markOn = () => new Error('full'); } }, /^В машине нет места$/],
    ]) { const r = await card(state, o); look(r.s, state); has(r.s, re, state); if (r.w.store.get('c_hudLayout') !== 'track' || r.w.dash.ud.trial) issue('views', lang + ' own ' + state, 'something changed'); }
    let r = await card('trial'); w = r.w; look(r.s, 'the demo drive', 'ownTrial');
    [/^Проба: 60$|^Проба: 60 секунд$/, /^ещё (60|59) с$/, /^Вернуть$/, /демо-поездка/, /^Стойте на месте, рычаг в P/].forEach((re) => has(r.s, re, 'the trial'));
    ok(r.s.keys.join() === 'back,trial:back' && eng(w, 'cluster').activeName === 'u_bbbbbb' && w.store.get('c_hudLayout') === 'track', T + 'parked: a press begins the trial, with «Вернуть» and nothing that ends it sooner as good', r.s.keys.join(' ') + ' ' + eng(w, 'cluster').activeName);
    s = await goMain(w); look(s, 'a trial running', 'main'); has(s, /^Проба «Track 2» · ещё \d+ с$/, 'main, a trial');
    s = await own(w); look(s, 'a trial running'); has(s, /^идёт проба$/, 'the card on trial'); s = await pressKey(w, s, 'own:u_bbbbbb');
    ok(s.keys.indexOf('trial:back') > 0, T + 'its card and the main line open the trial again'); w.dash.ud._pass(); s = await frame(w); s = await pressKey(w, s, 'trial:done');
    ok(w.store.get('c_hudLayout') === 'u_bbbbbb' && classifyMain(s, w).more >= 0, T + 'passed, «Готово»: chosen, back on the main screen', w.store.get('c_hudLayout'));
    r = await card('trial, turned down'); s = await pressKey(r.w, r.s, 'trial:back');
    ok(r.w.store.get('c_hudLayout') === 'track' && eng(r.w, 'cluster').activeName === 'track' && s.keys.indexOf('tab:own') > 0, T + '«Вернуть»: the theme before, the list again', eng(r.w, 'cluster').activeName);
    r = await card('trial, no demo'); w = r.w; eng(w, 'cluster').stopDemo(); s = await frame(w); look(s, 'the car\'s own data', 'ownTrial'); has(s, /^Демо-поездка закончилась, приборы остаются на экране$/, 'the trial, Stop pressed');
    { const x = eng(w, 'cluster'), a = x.demo.last; x.demo.last = 'a real BMW warning, message 14'; const f = await frame(w); look(f, 'the car\'s own data', 'ownTrial'); has(f, /^На приборах данные самой машины$/, 'the trial, under a BMW message'); x.demo.last = a; s = await frame(w); }
    w.dash.ud._pass(); s = await frame(w); look(s, 'passed', 'ownTrial'); has(s, /^Проба пройдена: приборы остаются$/, 'the trial passed'); has(s, /^Демо-поездка закончилась, приборы остаются/, 'the trial passed'); s = await pressKey(w, s, 'trial:done'); ok(classifyMain(s, w).more >= 0, T + 'passed by itself: «Готово» leads to the main screen');
    r = await card('trial, failed'); w = r.w; broken(w, 'throw'); s = await frame(w); look(s, 'failed', 'ownTrial'); has(s, /^Не подошла: не открылась$/, 'the trial failed');
    ok(s.keys.join() === 'back,trial:again,trial:done' && eng(w, 'cluster').activeName === 'track', T + 'failed: why, «Попробовать ещё», «Готово»', s.keys.join(' ')); s = await pressKey(w, s, 'trial:again'); ok(!!w.dash.ud.trial && s.keys.indexOf('trial:back') > 0, T + '«Попробовать ещё» begins it again');
    r = await card('trial, failed unseen'); w = r.w; await back(w); await back(w); broken(w, 'link'); s = await goMain(w); look(s, 'a trial failed unseen', 'main'); has(s, /^Проба «Track 2» — не подошла: погасли приборы$/, 'main, failed unseen');
    s = await own(w); s = await goMain(w); if (s.has(/^Проба «Track 2»/)) issue('words', lang + ' own', 'the line of a failed trial stays after the list was seen');
    r = await card('trial, interrupted'); w = r.w; w.dash.ud._left('x', true); s = await frame(w); look(s, 'interrupted', 'ownTrial'); has(s, /^Проба прервана$/, 'the trial interrupted');
    r = await card('trial, the lever leaves P'); w = r.w; eng(w, 'cluster').demo.real.live.stage = 'D'; await clock.tick(1500); s = await frame(w); look(s, 'interrupted by the lever', 'ownTrial'); has(s, /^Проба прервана: рычаг не в P$/, 'the lever'); ok(!w.dash.ud.trial && eng(w, 'cluster').activeName === 'track', T + 'the lever leaves P: the trial is over, the theme before', eng(w, 'cluster').activeName);
    // one that this version draws otherwise: on the road its trial is still to come, in P it begins by itself and says why
    w = await world('drawn otherwise', { dash: { items: OWN3 }, lever: 'D', values: { c_byMode: false, c_hudLayout: 'u_aaaaaa' } }); { const it = w.dash.ud.items.get('u_aaaaaa'), f = it.sums.find((x) => x[0] === it.good.sha); if (f) f[4] = 'aaaaaaaaaaaa'; else it.sums.push([it.good.sha, 1, 'x', '', 'aaaaaaaaaaaa']); it.good.proof = null; } eng(w, 'cluster')._rebuild(); await clock.tick(1200);
    s = await goMain(w); look(s, 'drawn otherwise', 'main'); has(s, /^Track вместо «Ночная»: проба начнётся сама, когда встанете в P$/, 'main, drawn otherwise'); eng(w, 'cluster').demo.real.live.stage = 'P'; await clock.tick(2500); s = await goMain(w); has(s, /^Проба «Ночная» · ещё \d+ с$/, 'main, tried again'); s = await pressKey(w, s, s.keys.find((k) => k === 'own:trial')); look(s, 'tried again', 'ownTrial'); has(s, /рисует эти приборы иначе/, 'tried again'); ok(eng(w, 'cluster').activeName === 'u_aaaaaa', T + 'an own one this version draws otherwise: tried again in P', eng(w, 'cluster').activeName);
    // a refused one asked about
    r = await card('refused', {}, 'u_cccccc'); look(r.s, 'refused, the question'); has(r.s, /^Не подошла: погасли приборы\.$/, 'refused'); s = await pressKey(r.w, r.s, 'confirm:yes'); ok(!!r.w.dash.ud.trial, T + 'a refused one: the reason and «Попробовать ещё»');
    r = await card('refused by the check', { dash: { items: [Object.assign({}, OWN3[2], { code: 'area' })] } }, 'u_cccccc'); look(r.s, 'refused by the check'); has(r.s, /«Проба с картой» — слишком тяжёлая: много закрашено/, 'refused by the check');
    // the main screen's lines
    w = await world('news', { dash: { items: OWN3 } }); s = await goMain(w); look(s, 'news', 'main'); has(s, /^Новые приборы: «Track 2»$/, 'main, news'); await own(w); s = await goMain(w); if (s.has(/^Новые приборы/)) issue('words', lang + ' own', 'the news stay after the list was seen');
    w = await world('chosen, refused', { dash: { items: [Object.assign({}, OWN3[0], { is: 'refused', code: 'link' })] }, values: { c_byMode: false, c_hudLayout: 'u_aaaaaa' } }); w.dash.ud.items.get('u_aaaaaa').good = w.dash.ud.items.get('u_aaaaaa').fresh; eng(w, 'cluster')._rebuild();
    s = await goMain(w); look(s, 'the chosen one refused', 'main'); has(s, /^Track вместо «Ночная»: погасли приборы$/, 'main, refused'); ok(eng(w, 'cluster').activeName === 'track', T + 'a refused one that is chosen: the default theme', eng(w, 'cluster').activeName);
    w = await world('no speed', { dash: { items: OWN3 }, values: { c_byMode: false, c_hudLayout: 'u_aaaaaa' } }); eng(w, 'cluster').ownBlind = true; eng(w, 'cluster')._rebuild(); s = await goMain(w); look(s, 'no speed', 'main'); has(s, /^Машина не даёт скорость: показаны приборы BMW$/, 'main, no speed');
}

/* ---------------- 0.45.1: what the guard over the themes did ---------------- */
async function guardPages(lang) {
    const L = lang === 'ru', T = lang + ' 0.45.1 guard: ', TL = require(path.join(SHARED, 'theme_load.js'));
    // "m" beyond the figures and the rest inside, whatever the themes weigh in this tree
    const table = { panel: {}, hud: {} }; Object.keys(TL.hud).forEach((n) => { table.hud[n] = [TL.hud[n][0], 1]; }); Object.keys(TL.panel).forEach((n) => { table.panel[n] = [TL.panel[n][0], n === 'm' ? 0 : 1]; }); table.hud.track = [TL.hud.track[0], 0];
    const world = async (name, o, set) => { const w = await makeWorld(Object.assign({ name: lang + ' guard ' + name, lang, hud: '480x240', guard: table, values: Object.assign({ c_byMode: false, h_byMode: false, c_hudLayout: 'track', h_hudLayout: 'sport', h_on: true }, o && o.values) }, o && o.lever ? { lever: o.lever } : {}));
        w.engines.forEach((e) => e.hud._rebuild()); await clock.tick(1200); if (set) { await set(w); await clock.tick(300); } return w; };
    const has = (s, re, where) => { if (L && !s.has(re)) issue('words', lang + ' guard ' + where, 'no ' + re + ' (shows: ' + clip(s.all.join(' / '), 500) + ')'); };
    const look = (s, state, view) => checkFrame(s, { view: view || 'guard', state });
    const quiet = async (w, fn) => { const n = problems.length; await fn(); problems.splice(n).filter((x) => !/guard: /.test(x)).forEach((x) => problems.push(x)); };
    const lose = async (w) => { await quiet(w, async () => { eng(w, 'cluster').vstate.feed({ statusConditionVehicle: 7 }); eng(w, 'hud').vstate.feed({ statusConditionVehicle: 7 }); w.engines.forEach((e) => { e.hud.ownHoldAt = -Infinity; e.hud.displayUp = true; }); w.engines.forEach((e) => e.hud.client._event({ ev: 'target', target: e.id === 'cluster' ? 'panel' : 'hud', state: 'unavailable' })); }); };
    const names = (e) => [eng(e, 'cluster').activeName, eng(e, 'hud').activeName].join();

    let w = await world('fine'), s = await goMain(w); look(s, 'nothing happened', 'main'); if (L && s.has(/проб|погас|снята/)) issue('words', 'guard', 'a word of the guard with nothing to say');
    s = await pressKey(w, s, 'gallery:cluster'); look(s, 'a theme that needs its trial', 'gallery'); has(s, /^проба$/, 'the gallery'); 
    s = await pressKey(w, s, 'look:gt3'); ok(eng(w, 'cluster').activeName === 'gt3' && classifyMain(s, w).more >= 0, T + 'a theme inside the figures: at once, no question');
    // the arrows ask about "m" in P, and go on from it; on the road they pass over it
    s = await pressKey(w, s, 'next:cluster'); look(s, 'the arrows, the question', 'main'); has(s, /^Следующая$/, 'the arrows'); s = await pressKey(w, s, 'confirm:no'); ok(!w.page.confirm && w.store.get('c_hudLayout') === 'mview' && eng(w, 'cluster').activeName === 'mview', T + 'the arrows in P ask about a theme that needs its trial, «Следующая» goes on', w.store.get('c_hudLayout'));
    eng(w, 'cluster').demo.real.live.stage = 'D';
    { const seen = []; for (let i = 0; i < 16; i++) { s = await pressKey(w, s, 'next:cluster'); await clock.tick(20); seen.push(w.store.get('c_hudLayout')); } ok(seen.indexOf('m') < 0 && seen.indexOf('mview') >= 0 && !w.page.confirm, T + '... and on the road pass over it', seen.join()); }
    // the question, the trial, its ends
    const ask = async (name, o, set) => { const x = await world(name, o, set); let f = await goMain(x); f = await pressKey(x, f, 'gallery:cluster'); f = await pressKey(x, f, 'look:m'); return { w: x, s: f }; };
    let r = await ask('new'); look(r.s, 'a first show, the question', 'main'); has(r.s, /^Начать пробу$/, 'the question'); has(r.s, /ещё не проверена/, 'the question');
    ok(eng(r.w, 'cluster').activeName === 'track' && r.w.store.get('c_hudLayout') === 'track', T + 'asked first: nothing changed yet');
    s = await pressKey(r.w, r.s, 'confirm:yes'); w = r.w; await clock.tick(100); s = await frame(w); look(s, 'the trial', 'guardTrial'); has(s, /^ещё (60|59) с$/, 'the trial'); has(s, /демо-поездка/, 'the trial');
    ok(s.keys.join() === 'back,gtrial:back' && names(w) === 'm,sport' && w.store.get('c_hudLayout') === 'track', T + '«Начать пробу»: it is up, the choice is not written', s.keys.join(' ') + ' ' + names(w));
    // the drive stops: Stop, and a BMW message (it goes on after that one)
    { const x = eng(w, 'cluster'); x.demo.stop('a real BMW warning, message 14'); s = await frame(w); look(s, 'under a BMW message', 'guardTrial'); has(s, /^На экране данные самой машины$/, 'under a BMW message'); await clock.tick(500); s = await frame(w); has(s, /идёт демо-поездка/, 'after a BMW message');
        ok(x.demoPlaying(), T + 'after a BMW message the drive goes on'); x.stopDemo(); await clock.tick(500); s = await frame(w); look(s, 'the drive is over', 'guardTrial'); ok(s.keys.indexOf('gtrial:back') > 0, T + 'the drive is over: «Вернуть» is still there'); has(s, /^Демо-поездка закончилась, тема остаётся на экране$/, 'the drive is over'); ok(!x.demoPlaying() && !!w.guard.trial, T + 'Stop: the drive is over, the trial is not'); }
    // the display is locked by BMW: not a word of a drive nobody can see, nor that the theme stays on the display
    { const st = (x, state) => x.clients.forEach((c) => c.emit('target', 'panel', state, 'none', '')), x = eng(w, 'cluster'), was = x.targetState; st(x, 'waiting'); await clock.tick(2000); s = await frame(w); look(s, 'nothing shows', 'guardTrial'); has(s, /^Сейчас темы на экране нет: секунды стоят$/, 'nothing shows');
        ok(!!w.guard.trial && !s.has(/демо-поездка|demo drive/i), T + 'a locked display: the page does not speak of a drive', clip(s.all.join(' / '), 300)); st(x, 'shown'); x.targetState = was; await clock.tick(500); s = await frame(w); has(s, /^Демо-поездка закончилась/, 'it shows again'); }
    // a layout of the HUD picked meanwhile: the question says whose trial ends
    s = await goMain(w); s = await pressKey(w, s, 'gallery:hud'); s = await pressKey(w, s, 'look:track'); look(s, 'a second trial, the question', 'main'); has(s, /^Сейчас идёт проба «M»: она/, 'the question, a second trial'); ok(w.guard.trial.name === 'm', T + 'asked first: the trial that runs goes on', J(w.guard.view().trial)); s = await pressKey(w, s, 'confirm:no');
    s = await goMain(w); look(s, 'a trial running', 'main'); has(s, /^Проба «M» · ещё \d+ с$/, 'main, a trial');
    s = await pressKey(w, s, s.keys.find((k) => k === 'guard:trial')); w.guard._pass(); s = await frame(w); look(s, 'passed', 'guardTrial'); has(s, /^Проба пройдена: тема остаётся$/, 'passed'); has(s, /^Демо-поездка закончилась, тема остаётся/, 'passed'); ok(w.store.get('c_hudLayout') === 'm' && names(w) === 'm,sport', T + 'passed: it is the choice'); s = await pressKey(w, s, 'gtrial:done');
    r = await ask('put back'); s = await pressKey(r.w, r.s, 'confirm:yes'); s = await pressKey(r.w, s, 'gtrial:back'); ok(names(r.w) === 'track,sport' && r.w.store.get('c_hudLayout') === 'track' && classifyMain(s, r.w).more >= 0, T + '«Вернуть»: the theme before', names(r.w));
    r = await ask('interrupted'); w = r.w; await pressKey(w, r.s, 'confirm:yes'); w.guard._left('x', true); s = await frame(w); look(s, 'interrupted', 'guardTrial'); has(s, /^Проба прервана$/, 'interrupted'); has(s, /^Сейчас показана «Track»\. Начните пробу снова на стоянке\.$/, 'interrupted'); s = await pressKey(w, s, 'gtrial:again'); ok(!!w.page.confirm, T + '«Попробовать ещё» asks again');
    r = await ask('the lever leaves P'); w = r.w; await pressKey(w, r.s, 'confirm:yes'); eng(w, 'cluster').demo.real.live.stage = 'D'; await clock.tick(1500); s = await frame(w); look(s, 'interrupted by the lever', 'guardTrial'); has(s, /^Проба прервана: рычаг не в P$/, 'the lever'); ok(names(w) === 'track,sport', T + 'the lever leaves P: the page says why it ended and what shows', names(w));
    w = await world('the lever, nothing proved before', { values: { c_hudLayout: 'm' } }); s = await goMain(w); s = await pressKey(w, s, 'guard:need'); s = await pressKey(w, s, 'confirm:yes'); eng(w, 'cluster').demo.real.live.stage = 'D'; await clock.tick(1500); s = await frame(w); look(s, 'interrupted, BMW\'s own', 'guardTrial'); has(s, /^Сейчас показаны приборы BMW\. Начните пробу снова на стоянке\.$/, 'the lever, BMW\'s own'); s = await goMain(w); look(s, 'the chosen one waits, on the road', 'main'); has(s, /^Тема «M» включится после пробы на стоянке$/, 'main, waits on the road');
    r = await ask('the display goes in it'); w = r.w; await pressKey(w, r.s, 'confirm:yes'); await lose(w); s = await frame(w); look(s, 'failed: the display went', 'guardTrial'); has(s, /^Приборы погасли и/, 'failed'); ok(names(w) === 'off,off' && s.keys.join() === 'back,gtrial:what,gtrial:done', T + 'the display goes in the trial: BMW\'s own, «Что делать»', names(w) + ' ' + s.keys.join(' '));
    s = await pressKey(w, s, 'gtrial:what'); look(s, 'after a trial'); has(s, /^Приборы погасли и перезапустились с темой «M»\.$/, 'what happened');
    r = await ask('a layer fails in it'); w = r.w; await pressKey(w, r.s, 'confirm:yes'); { const x = eng(w, 'cluster')._layerRefs()[0]; const n = problems.length; x.c._event({ ev: 'layer', ref: x.ref, state: 'error', reason: 'asked for' }); await flush(); const got = problems.splice(n); got.filter((t) => !/asked for|can't draw/.test(t)).forEach((t) => problems.push(t)); } s = await frame(w); look(s, 'failed: a layer', 'guardTrial'); has(s, /^Тема «M» не открылась$/, 'a layer failed'); ok(names(w) === 'track,sport', T + 'a layer that can\'t be drawn: the theme before', names(w));
    s = await goMain(w); if (L && s.has(/не открылась/)) issue('words', 'guard', 'the line of a trial that was seen stays');
    s = await pressKey(w, s, 'gallery:cluster'); look(s, 'one taken off', 'gallery'); has(s, /^снята$/, 'the gallery'); s = await pressKey(w, s, 'look:m'); look(s, 'one taken off, the question', 'main'); has(s, /Лучше взять другую\./, 'the question, taken off');
    // not parked
    r = await ask('on the road', { lever: 'D' }); look(r.s, 'on the road, why not', 'main'); has(r.s, /^Понятно$/, 'on the road'); ok(r.s.keys.indexOf('confirm:no') < 0 && names(r.w) === 'track,sport', T + 'not in P: a word with one button, nothing changed', r.s.keys.join(' ')); s = await pressKey(r.w, r.s, 'confirm:yes'); ok(!r.w.page.confirm && r.w.store.get('c_hudLayout') === 'track', T + '«Понятно» closes it');
    // the HUD's
    w = await world('the HUD'); s = await goMain(w); s = await pressKey(w, s, 'gallery:hud'); s = await pressKey(w, s, 'look:track'); s = await pressKey(w, s, 'confirm:yes'); look(s, 'the HUD\'s trial', 'guardTrial'); has(s, /^На HUD идёт демо-поездка$/, 'the HUD\'s trial'); ok(names(w) === 'track,track', T + 'the HUD\'s layout has its trial too', names(w));
    // an own dashboard pressed while a layout of the HUD is on trial: asked first, whose trial ends
    w = await makeWorld({ name: lang + ' guard, own', lang, hud: '480x240', guard: table, dash: { items: OWN3 }, values: { c_byMode: false, h_byMode: false, c_hudLayout: 'track', h_hudLayout: 'sport', h_on: true } }); w.engines.forEach((e) => { e.hud._rebuild(); e.hud.demo.real.live.speed = 0; }); await clock.tick(1200);
    s = await goMain(w); s = await pressKey(w, s, 'gallery:hud'); s = await pressKey(w, s, 'look:track'); s = await pressKey(w, s, 'confirm:yes'); s = await goMain(w); s = await pressKey(w, s, 'gallery:cluster'); if (s.keys.indexOf('tab:own') >= 0) s = await pressKey(w, s, 'tab:own'); s = await pressKey(w, s, 'own:u_bbbbbb');
    look(s, 'an own one, the question', 'own'); has(s, /^Сейчас идёт проба «Track \(HUD\)»: она/, 'the question, an own one'); ok(!!w.page.confirm && !!w.guard.trial && !w.dash.ud.trial, T + 'an own dashboard during a HUD layout\'s trial: asked first'); s = await pressKey(w, s, 'confirm:yes'); ok(!w.guard.trial && !!w.dash.ud.trial, T + '... and then its own trial begins, alone');
    s = await goMain(w); s = await pressKey(w, s, 'gallery:hud'); s = await pressKey(w, s, 'look:track'); has(s, /^Сейчас идёт проба «Track 2»: она/, 'the question, the other way round');
    // the display went down
    w = await world('both down', null, lose); s = await goMain(w); look(s, 'the display went down, both', 'main'); has(s, /^Приборы погасли и перезапустились с темой «Track»: показаны приборы BMW$/, 'main, down'); has(s, /^показан HUD от BMW$/, 'the HUD\'s card');
    ok(names(w) === 'off,off' && s.keys.indexOf('guard:held') >= 0, T + 'the display went down: BMW\'s own on both, one line that opens what to do', names(w));
    s = await pressKey(w, s, 'guard:held'); look(s, 'both'); has(s, /с темами «Track» и «Sport \(HUD\)»/, 'both'); has(s, /Заезжайте в сервис/, 'both'); ok(s.keys.join() === 'back,guard:cluster,guard:hud', T + 'what to do leads to the themes of either', s.keys.join(' '));
    if (L && s.has(/нажмите «Track»/)) issue('words', 'guard', 'Track, just taken off, is offered as the one that comes on at once');
    s = await pressKey(w, s, 'guard:cluster'); s = await pressKey(w, s, 'look:minimal'); await clock.tick(200); s = await frame(w); look(s, 'the cluster has another theme', 'main'); ok(names(w) === 'minimal,off' && !w.page.confirm, T + 'another theme in P: at once', names(w)); has(s, /показан HUD от BMW$/, 'main, the HUD waits');
    w = await world('the cluster\'s theme changed', null, async (x) => { await clock.tick(20000); x.store.set('c_hudLayout', 'gt3'); await clock.tick(3000); await lose(x); }); s = await goMain(w); has(s, /с темой «GT3»: показаны приборы BMW$/, 'main, GT3'); s = await pressKey(w, s, 'guard:held'); look(s, 'one of them'); has(s, /с темой «GT3»\.$/, 'one of them');
    await goMain(w); eng(w, 'cluster').demo.real.live.stage = 'D'; s = await frame(w); s = await pressKey(w, s, 'next:cluster'); look(s, 'on the road after it, why not', 'main'); ok(names(w) === 'off,off' && w.store.get('c_hudLayout') === 'gt3' && !!w.page.confirm, T + 'the arrows on the road after it: a word, nothing changed', names(w) + ' ' + w.store.get('c_hudLayout'));
    // another theme did it: Track is one press away, and no HUD's button with the HUD switched off
    { const x = await world('Track offered', { values: { h_on: false } }, async (y) => { await clock.tick(65000); y.store.set('c_hudLayout', 'gt3'); await clock.tick(3000); await lose(y); }); let f = await goMain(x); f = await pressKey(x, f, 'guard:held'); look(f, 'Track offered'); has(f, /нажмите «Track»: тема включится сразу\. Темы с пометкой «проба» сначала проходят её\./, 'Track offered');
        ok(f.keys.join() === 'back,guard:sure,guard:cluster', T + 'what to do: Track by its name, and no HUD\'s button while the HUD is off', f.keys.join(' ')); f = await pressKey(x, f, 'guard:sure'); await clock.tick(300); ok(eng(x, 'cluster').activeName === 'track' && !x.page.confirm && !x.guard.trial, T + '... and a press puts it up at once', eng(x, 'cluster').activeName); }
    // chosen and not proved: a mode's, or an update changed it
    w = await world('waits', { values: { c_hudLayout: 'm' } }); s = await goMain(w); look(s, 'the chosen one waits for its trial', 'main'); has(s, /^Тема «M»: нажмите, чтобы начать пробу \(60 секунд\)$/, 'main, waits'); has(s, /^показаны приборы BMW$/, 'its card'); s = await pressKey(w, s, 'guard:need'); ok(!!w.page.confirm, T + 'the line asks for the trial'); s = await pressKey(w, s, 'confirm:yes'); ok(names(w) === 'm,sport', T + '... and it begins', names(w));
    // the display went down as the car switched, under a theme just put up: held, not refused, and it may have been the car
    w = await world('the car switched', null, async (x) => { x.guard.side.panel.hold = { why: 'lost', name: 'track', code: 'car', wall: Date.now(), other: false }; x.guard.side.hud.hold = { why: 'lost', name: null, code: 'car', wall: Date.now(), other: true }; x.guard._redraw(); }); s = await goMain(w); look(s, 'the car was switching', 'main'); has(s, /^Машина включалась или выключалась, и приборы погасли с темой «Track»/, 'main, the car');
    s = await pressKey(w, s, 'guard:held'); look(s, 'the car was switching'); has(s, /дело в самой машине/, 'the car'); s = await pressKey(w, s, 'guard:cluster'); s = await pressKey(w, s, 'look:track'); ok(names(w) === 'track,off' && !w.page.confirm, T + 'held as the car switched: a press in P, no trial', names(w));
    // the phone's map: asked for before a trial, said when the theme has none
    { const phone = (x, on) => { const m = eng(x, 'cluster').waze; if (!m) return false; m._poll = () => {}; m._update(on ? { state: 'showing', target: 'panel', hosted: true, reason: '', hud: null, map: null } : null); return true; };
        r = await ask('no phone', { values: { c_mapInTheme: true } }, async (x) => { phone(x, false); }); has(r.s, /включите карту на телефоне в CarPlay/, 'the question without the phone'); look(r.s, 'the question, no phone', 'main');
        s = await pressKey(r.w, r.s, 'confirm:yes'); await clock.tick(100); s = await frame(r.w); look(s, 'the trial, no phone', 'guardTrial'); has(s, /на ходу карты не будет/, 'the trial without the phone'); r.w.guard._pass(); s = await frame(r.w); look(s, 'passed without the map', 'guardTrial'); has(s, /Пока без карты/, 'passed without the map');
        eng(r.w, 'cluster').demo.real.live.stage = 'D'; await clock.tick(2000); phone(r.w, true); await clock.tick(1500); s = await goMain(r.w); look(s, 'no map on the road yet', 'main'); has(s, /^Для карты постойте в P полторы минуты$/, 'main, the map waits'); ok(names(r.w) === 'm,sport' && !eng(r.w, 'cluster').mapShown, T + 'passed without the phone: no map on the road', names(r.w));
        // in P the seconds that are left, also after the map came in; what was stood counts at the next stop
        const left = (f) => { const m = f.all.map((t) => /(?:проверяется: постойте в P|on trial: stay in P) (?:ещё )?(\d+) (?:с|s more)$/.exec(t)).find(Boolean); return m ? +m[1] : null; }, live = eng(r.w, 'cluster').demo.real.live;
        live.stage = 'P'; await clock.tick(5000); s = await goMain(r.w); look(s, 'the map waits its 20 s', 'main'); const a = left(s); await clock.tick(25000); s = await goMain(r.w); look(s, 'the map is on trial', 'main'); const shown = r.w.guard.side.panel.open; r.w.guard.side.panel.stood.map = 25000; s = await goMain(r.w); const b = left(s); live.stage = 'D'; await clock.tick(2000); s = await goMain(r.w); look(s, 'the map is on trial, on the road', 'main'); has(s, /^Для карты постойте в P ещё \d+ с$/, 'main, some seconds were stood'); live.stage = 'P'; await clock.tick(5000); s = await goMain(r.w); const c = left(s); r.w.guard.side.panel.stood.map = 60000; await clock.tick(17000); s = await goMain(r.w);
        ok(a >= 73 && a <= 77 && shown && b === 35 && c >= 48 && c <= 52 && left(s) === null, T + 'the phone\'s map in P: the card has the seconds that are left, also once it may come in; the next stop goes on from there', [a, shown, b, c, left(s)].join(' '));
        // the phone there from the start: the page says when the map comes, then that it is tried too
        r = await ask('the phone is there', { values: { c_mapInTheme: true } }, async (x) => { phone(x, true); }); s = await pressKey(r.w, r.s, 'confirm:yes'); await clock.tick(3000); s = await frame(r.w); look(s, 'the trial, the map comes', 'guardTrial'); has(s, /^Карта с телефона появится через 1[67] с: сначала проверяется сама тема$/, 'the map comes'); has(s, /^Проба темы$/, 'the title'); await clock.tick(20000); s = await frame(r.w); look(s, 'the trial, the map is in', 'guardTrial'); has(s, /^Появилась карта с телефона: проверяем/, 'the map is in'); }
    // by drive mode: a theme of another mode waits, said in P
    w = await world('a mode waits', { values: { c_byMode: true, c_inComfort: 'track', c_inSport: 'm', c_inEco: 'track' } }); eng(w, 'cluster').driveMode = 'comfort'; eng(w, 'cluster')._rebuild(); await clock.tick(1200); s = await goMain(w); look(s, 'a mode\'s theme waits', 'main'); has(s, /^Тема «M» для SPORT ждёт пробы: нажмите$/, 'main, a mode'); s = await open(w, 'p1'); look(s, 'a mode\'s theme waits, the modes', 'p1'); has(s, /^проба$/, 'the modes'); s = await goMain(w); s = await pressKey(w, s, 'guard:mode'); ok(!!w.page.confirm, T + 'a theme of another drive mode waits: the line in P asks for its trial'); s = await pressKey(w, s, 'confirm:yes'); ok(names(w).split(',')[0] === 'm' && w.guard.trial && w.guard.trial.key === 'inSport', T + '... and begins it for that mode', names(w));
    eng(w, 'cluster').demo.real.live.stage = 'D'; await clock.tick(1500); s = await goMain(w); if (s.keys.indexOf('guard:mode') >= 0) issue('words', lang + ' guard', 'the line of another mode on the road');
    // the notes can't be read
    w = await world('file', null, async (x) => { ['panel', 'hud'].forEach((t) => { x.guard.side[t].hold = { why: 'lost', name: null, code: 'file', wall: 0, other: false }; }); x.guard._redraw(); }); s = await goMain(w); look(s, 'the notes can\'t be read', 'main'); has(s, /^Запись о темах не читается: показаны приборы BMW$/, 'main, no notes'); s = await pressKey(w, s, 'guard:held'); look(s, 'no notes');
}
async function guardBoth() { for (const lang of ['ru', 'en']) { try { await guardPages(lang); } catch (e) { fail('0.45.1 the guard ' + lang, e.stack.split('\n').slice(0, 4).join(' | ')); } } }

/* ---------------- 0.46.0: what Cat Link does in this app's place (page_link.js) ---------------- */
async function linkPages(lang) {
    const T = lang + ' 0.46.0 Cat Link: ', none = { rec: false, cams: false, faults: false }, all = { rec: true, cams: true, faults: true };
    const base = { here: true, given: [], back: false, ok: false, why: null, silent: false, starting: false, seenAt: Date.now() - 3600000, holds: none, shadow: 0, need: 20, noshadow: false, waits: false, lost: false, taken: false, late: false, mute: false, full: false, waiting: 0, trouble: null, dead: false, off: none, wait: {}, long: false, home: [], still: false, maybe: false, idle: false, sees: false, warns: false };
    const RF = ['rec', 'faults'], ALL = ['rec', 'cams', 'faults'];
    // [state, the view, the button, what «Сервер» says, «Самописец»'s line, the main screen's line (none: it must be quiet)]
    const STATES = [
        ['installed', {}, 'give', /^Cat Link установлен$/, /^Не пишет$/], ['handing over', { ok: true, waits: true, taken: true }, 'back', /^Жду Cat Link$/, /^Не пишет$/],
        ['offered', { ok: true, waits: true }, 'back', /^Откройте Cat Link и нажмите «Взять»$/, /^Не пишет$/], ['offered too long ago', { ok: true, waits: true, late: true }, 'give', /^Две минуты прошли$/, /^Не пишет$/],
        ['its word is damaged', { lost: true }, 'back', /^Неизвестно, кто пишет поездки$/, /^Неизвестно, кто пишет: Ещё › Сервер$/], ['the memory full', { ok: true, given: RF, holds: { rec: true, cams: false, faults: true }, mute: true }, 'back', /^Память iDrive не принимает данные$/], ['the memory full, not a word of Cat Link', { ok: true, here: false, given: RF, silent: true, mute: true }, 'back', /^Память iDrive не принимает данные$/, /^Память iDrive не принимает данные: поездки могут не писаться$/], ['letting go, the memory full', { home: RF, back: true, holds: all, mute: true, maybe: true, wait: { rec: 'shm', faults: 'shm' } }, null, /^Поездки могут не писаться\. Перезапустите iDrive\.$/, /^Память iDrive не принимает данные: поездки могут не писаться$/, /^Память iDrive не принимает данные: поездки могут не писаться$/],
        ['nothing given, the memory full', { back: true, mute: true, wait: { rec: 'shm', cams: 'shm' } }, null, /^Запись ждёт\. Перезапустите iDrive\.$/, /^Память iDrive не принимает данные: запись ждёт$/, /^Память iDrive не принимает данные: запись ждёт$/],
        // round 6.1, finding 3: what waits is the cameras, and the recording is Cat Link's
        ['the cameras alone wait, the memory full', { ok: true, given: RF, holds: { rec: true, cams: false, faults: true }, back: true, mute: true, wait: { cams: 'shm' } }, 'back', /^Камер нет\. Перезапустите iDrive\.$/, /^Поездки пишет Cat Link$/, /^Память iDrive не принимает данные: камер нет$/],
        ['the cameras alone wait for its leave', { ok: true, given: RF, holds: { rec: true, cams: false, faults: true }, back: true, wait: { cams: 'letgo' } }, 'back', /^Поездки пишет Cat Link$/, /^Поездки пишет Cat Link$/],
        ['ours asks for its leave', { back: true, wait: { rec: 'letgo' } }, null, /^Это несколько секунд\.$/, /^Жду Cat Link$/],
        ['put off while it comes back', { home: RF, still: true, back: true, holds: all, wait: { rec: 'letgo' } }, null, /^Cat Link заканчивает…$/, /^Cat Link заканчивает…$/],
        // round 6.2, R1: it records by its own word, and the recording is off here; and it may go on, for our word of it does not get out
        ['put off, and it has let go', { home: RF, still: true, back: true, holds: none, wait: { rec: 'letgo' } }, null, /^Cat Link заканчивает…$/, /^Не пишет$/],
        ['it records alone', { holds: { rec: true, cams: false, faults: false } }, 'give', /^Он может взять ещё ошибки и камеры\.$/, /^Поездки пишет Cat Link$/],
        ['it records alone and cannot save', { holds: { rec: true, cams: false, faults: false }, trouble: 'flash' }, 'give', /^Загляните в Cat Link\.$/, /^Cat Link не может сохранить поездки$/],
        ['put off, and our word does not get out', { here: false, home: RF, still: true, back: true, long: true, maybe: true, mute: true, wait: { rec: 'shm' } }, null, /^Cat Link может ещё писать\. Перезапустите iDrive\.$/, /^Cat Link может ещё писать поездки$/, /^Cat Link может ещё писать поездки$/],
        // finding 1: its switch is off, and it does not say so; finding 5: its word alone cannot be written
        ['a drive, and no trip is open', { ok: true, given: ALL, holds: all, idle: true }, 'back', /^Cat Link не пишет поездки$/, /^Cat Link не пишет поездки$/, /^Cat Link не пишет поездки$/],
        ['it does not say, and its cameras warn', { ok: true, here: false, given: ALL, silent: true, starting: true, sees: true, warns: true }, 'back', /^Cat Link не сообщает, пишет ли поездки$/, /^Cat Link не сообщает, пишет ли поездки$/, /^Cat Link не сообщает, пишет ли поездки$/],
        ['it writes no word of the cameras', { ok: true, given: ALL, holds: all, dead: true, sees: false }, 'back', /^Cat Link не предупреждает о камерах$/, /^Поездки пишет Cat Link$/, /^Cat Link не предупреждает о камерах$/],
        ['no room for the note', { ok: true, waits: true, taken: true, full: true }, 'back', /^Нет места, чтобы записать: пробую ещё раз$/], ['it cannot save', { ok: true, given: ALL, holds: all, trouble: 'flash' }, 'back', /^Cat Link не может сохранить поездки$/, /^Cat Link не может сохранить поездки$/], ['its cameras are dead', { ok: true, given: ALL, holds: all, dead: true }, 'back', /^Cat Link не предупреждает о камерах$/], ['trips wait there', { ok: true, given: ALL, holds: all, waiting: 5 }, 'back', /^Камеры тоже у него\. Ждёт отправки: 5 поездок$/],
        ['... after the drive', { ok: true, why: 'trip', taken: true }, 'back', /^Передам после поездки, на стоянке$/], ['... in P', { ok: true, why: 'notP', taken: true }, 'back', /^Передам на стоянке, с рычагом в P$/], ['... after the demo', { ok: true, why: 'demo', taken: true }, 'back', /^Передам после демо$/], ['... after the trial', { ok: true, why: 'trial', taken: true }, 'back', /^Передам после пробы темы$/],
        ['given', { ok: true, given: RF, holds: { rec: true, cams: false, faults: true } }, 'back', /^Поездки пишет Cat Link$/, /^Поездки пишет Cat Link$/], ['comparing', { ok: true, given: RF, holds: { rec: true, cams: false, faults: true }, shadow: 17 }, 'back', /^Камеры: сверяю, 17 из 20$/],
        ['all given', { ok: true, given: ALL, holds: all }, 'back', /^Камеры тоже у него\.$/, /^Поездки пишет Cat Link$/], ['just given', { ok: true, given: ALL, starting: true }, 'back', /^Жду Cat Link$/, /^Жду Cat Link$/],
        ['silent', { here: false, given: ALL, silent: true, starting: true }, 'back', /^Поездки могут не писаться\. Был на связи /, /^Cat Link молчит: поездки могут не писаться$/], ['silent, not seen', { here: false, given: ALL, silent: true, starting: true, seenAt: null }, 'back', /^Поездки могут не писаться\.$/, /^Cat Link молчит/], ['letting go', { home: RF, back: true, holds: all, wait: { rec: 'letgo' } }, null, /^Он закроет поездку, дальше пишет Cat Clusters\.$/, /^Cat Link заканчивает…$/],
        ['letting go for ever', { home: RF, back: true, long: true, wait: { rec: 'letgo' } }, null, /^Cat Link заканчивает…$/, /^Cat Link заканчивает…$/, /^Cat Link заканчивает…$/],
        ['no room for the taking back', { home: RF, back: true, wait: { rec: 'flash' } }, null, /^На флешке нет места: запись ждёт$/, /^На флешке нет места: запись ждёт$/, /^На флешке нет места: запись ждёт$/],
        ['its recording is off', { ok: true, given: ALL, holds: all, off: { rec: true } }, 'back', /^Запись выключена в Cat Link$/, /^Запись выключена в Cat Link$/, /^Запись выключена в Cat Link$/],
        ['its cameras are off', { ok: true, given: ALL, holds: all, off: { cams: true } }, 'back', /^Камеры выключены в Cat Link$/, /^Поездки пишет Cat Link$/, /^Камеры выключены в Cat Link$/],
        ['it has no room for the role', { ok: true, given: RF, silent: true, trouble: 'flash' }, 'back', /^У Cat Link нет места: поездки не пишутся$/, /^У Cat Link нет места: поездки не пишутся$/, /^У Cat Link нет места: поездки не пишутся$/],
        ['it does not take it up', { ok: true, given: RF, silent: true }, 'back', /^Cat Link не пишет поездки$/, /^Cat Link не пишет поездки$/, /^Cat Link не пишет поездки$/],
        ['it cannot send', { ok: true, given: ALL, holds: all, trouble: 'server' }, 'back', /^Cat Link не может отправить поездки$/, /^Cat Link не может отправить поездки$/, /^Cat Link не может отправить поездки: загляните в него$/],
        ['taken, then closed', { ok: true, here: false, taken: true }, 'back', /^Жду Cat Link$/, /^Не пишет$/], ['the offer over, Cat Link closed', { ok: true, here: false, late: true }, 'give', /^Две минуты прошли$/, /^Не пишет$/],
    ];
    const MAIN = { 'its word is damaged': /^Неизвестно, кто пишет: Ещё › Сервер$/, 'the memory full, not a word of Cat Link': /^Память iDrive не принимает данные: поездки могут не писаться$/, 'it cannot save': /^Cat Link не может сохранить поездки$/, 'its cameras are dead': /^Cat Link не предупреждает о камерах$/,
        silent: /^Cat Link молчит: камер нет, поездки могут не писаться$/, 'silent, not seen': /^Cat Link молчит: камер нет, поездки могут не писаться$/ };
    const all_ = STATES.map((c) => c[5]).concat(Object.keys(MAIN).map((k) => MAIN[k]));
    for (const hud of ['480x240']) for (const c of STATES) {
        const calls = [], v = Object.assign({}, base, c[1]), gave = (r) => v.given.indexOf(r) >= 0, away = gave('cams') || !!v.wait.cams;
        if (gave('cams') && v.here && !v.silent && !v.starting && c[1].sees === undefined) { v.sees = true; v.warns = !v.dead && !v.off.cams; }
        const w = await makeWorld({ name: lang + ' link ' + c[0], lang, hud, values: { recOn: false, camsOn: !gave('cams'), camsDraw: away ? true : undefined } });
        w.page.link = { view: () => v, given: gave, give() { calls.push('give'); return null; }, back() { calls.push('back'); return null; }, drawn: () => away, recPut(on) { calls.push('recPut ' + on); v.still = !on; } };
        if (v.back) w.page.link.given = (r) => gave(r) || !!v.wait[r];
        if (away) {
            const Remote = require(path.join(SHARED, 'cams_remote.js')), r = new Remote({ base: path.join(w.dir, 'none'), speed: () => 0 }), rv = r.view();
            w.cams.show.givenFn = w.cams.show.drawnFn = () => true;
            w.cams.show.source({ status: () => r.status(), view: () => (v.sees ? Object.assign({}, rv, { fresh: true, why: null, pos: { state: 'ok', joined: false } }) : rv), checkNow: () => 'off', retryPos: () => false });
        }
        let s = await goMain(w); checkFrame(s, { view: 'main', state: 'link ' + c[0] });
        const line = c[5] || MAIN[c[0]];
        if (lang === 'ru') ok(line ? s.has(line) : !all_.some((x) => x && s.has(x)), T + c[0] + ': the main screen ' + (line ? 'says ' + line : 'is quiet'), clip(s.all.join(' / '), 300));
        if (lang === 'ru' && v.dead) ok(!s.has(/включены · их ведёт Cat Link/) && s.all.filter((t) => /^Cat Link не предупреждает о камерах$/.test(t)).length >= 2, T + c[0] + ': the card «Камеры» too', clip(s.all.join(' / '), 400));
        if (lang === 'ru' && v.wait.cams) { const m = v.mute ? /^Память iDrive не принимает данные: камер нет$/ : /^жду Cat Link$/; ok(s.all.filter((t) => m.test(t)).length === (v.mute && !v.wait.rec ? 2 : 1) && !s.has(/^(включены|вкл\.) · /), T + c[0] + ': the card «Камеры» waits, and says why', clip(s.all.join(' / '), 400)); }
        s = await open(w, 'more'); checkFrame(s, { view: 'more', state: 'link ' + c[0] });
        if (lang === 'ru') ok(s.has(/^Cat Link молчит$/) === (!!v.silent && !v.mute && !v.here && !v.sees) && s.has(/^Cat Link не сообщает$/) === !!(v.silent && v.sees && !v.holds.rec), T + c[0] + ': «Ещё» ' + (v.silent && !v.mute ? 'says' : 'does not say') + ' that it is silent');
        s = await open(w, 'p11'); checkFrame(s, { view: 'p11', state: 'link ' + c[0] });
        if (lang === 'ru' && c[4]) ok(s.has(c[4]), T + c[0] + ': «Самописец»: ' + c[4], clip(s.all.join(' / '), 300));
        if (gave('rec')) ok(s.keys.indexOf('set:recOn') < 0 || !s.has(/^(Вкл|On)$/), T + c[0] + ': no switch of the recording here');
        else if (v.home.indexOf('rec') >= 0) { const was = !v.still; await pressKey(w, s, 'set:recOn'); ok(calls.splice(0).join() === 'recPut ' + !was && v.still === was && w.store.get('recOn') === false, T + c[0] + ': the switch of the recording is his while it comes back', String(v.still)); v.still = !was; }
        s = await open(w, 'server'); checkFrame(s, { view: 'server', state: 'link ' + c[0], link: true });
        if (lang === 'ru') ok(s.has(/^CAT LINK$/) && s.has(c[3]) && !s.has(/^ЧТО ОН ДАЁТ$/), T + c[0] + ': «Сервер»: ' + c[3], clip(s.all.join(' / '), 400));
        const n = s.keys.indexOf('srv:link');
        ok((n >= 0) === !!c[2], T + c[0] + ': ' + (c[2] ? 'one button' : 'no button'), s.keys.join(' '));
        if (c[2]) {
            let q = await pressKey(w, s, 'srv:link'); checkFrame(q, { view: 'confirm_link', state: 'link ' + c[0] });
            ok(!calls.length && !!w.page.confirm, T + c[0] + ': asked first'); if (c[2] === 'give' && lang === 'ru') ok(q.has(/^Сейчас запись здесь выключена\. Cat Link будет записывать поездки\.$/), T + c[0] + ': the recording is off here, and the question says what the press makes of it', clip(q.all.join(' / '), 400)); q = await pressKey(w, q, 'confirm:no'); ok(!calls.length, T + c[0] + ': «Отмена» does nothing');
            q = await pressKey(w, q, 'srv:link'); await pressKey(w, q, 'confirm:yes'); ok(calls.join() === c[2], T + c[0] + ': the press: ' + c[2], calls.join());
        }
        s = await open(w, 'cams'); checkFrame(s, { view: 'cams', state: 'link ' + c[0] });
        if (lang === 'ru' && away) ok(s.has(/^Камеры ведёт Cat Link$/) === gave('cams') && s.has(/^Камеры будут здесь$/) === !gave('cams'), T + c[0] + ': «Камеры» says whose they are', clip(s.all.join(' / '), 400));
        if (gave('cams')) ok(s.keys.join(' ').indexOf('set:camsWarn') < 0 && s.keys.indexOf('set:camsFixed') < 0 && s.keys.indexOf('set:camsTol') >= 0, T + c[0] + ': «Камеры»: how they are shown is set here, which ones is not', s.keys.join(' '));
        if (gave('cams')) { const k = w.store.get('camsOn'); await pressKey(w, s, 'set:camsOn'); ok(w.store.get('camsDraw') === false && w.store.get('camsOn') === k, T + c[0] + ': the switch is camsDraw\'s'); }
    }
    // Cat Link's cameras switched off, or forbidden by law
    for (const c of [['off', /^выключены в Cat Link$/, /^Выключены в Cat Link$/], ['law', /^здесь молчат: закон запрещает$/, /^Здесь их запрещает закон$/]]) {
        const x = await makeWorld({ name: lang + ' link cams ' + c[0], lang, hud: '480x240', values: { recOn: false, camsOn: false, camsDraw: true } }), v = Object.assign({}, base, { ok: true, given: ALL, holds: all, sees: true, off: Object.assign({}, none, { cams: c[0] === 'off' }) });
        x.page.link = { view: () => v, given: () => true, drawn: () => true, give() {}, back() {} };
        const Remote = require(path.join(SHARED, 'cams_remote.js')), r = new Remote({ base: path.join(x.dir, 'none'), speed: () => 0 }); r._read = () => ({ got: { cam: null, sec: null, why: c[0] }, age: 0 });
        x.cams.show.givenFn = x.cams.show.drawnFn = () => true; x.cams.show.source(r);
        let f = await goMain(x); checkFrame(f, { view: 'main', state: 'link cams ' + c[0] }); if (lang === 'ru') ok(f.has(c[1]), T + 'cameras ' + c[0] + ': the card says so', clip(f.all.join(' / '), 300));
        f = await open(x, 'cams'); checkFrame(f, { view: 'cams', state: 'link cams ' + c[0] }); if (lang === 'ru') ok(f.has(c[2]) && !f.has(/^Предупреждают$/), T + 'cameras ' + c[0] + ': «Камеры» says so', clip(f.all.join(' / '), 300));
    }
    // a demo or a trial: neither press, and why
    for (const c of [['demo', { ok: true, given: ALL, holds: all }, /^Сначала остановите демо\.$/], ['trial', { ok: true, given: ALL, holds: all }, /^Дождитесь конца пробы темы\.$/], ['demo', {}, /^Сначала остановите демо\.$/]]) {
        const x = await makeWorld({ name: lang + ' link in a ' + c[0], lang, hud: '480x240' }), v = Object.assign({}, base, c[1], { show: c[0] });
        x.page.link = { view: () => v, given: (r) => v.given.indexOf(r) >= 0, give() {}, back() {} };
        const f = await open(x, 'server'); checkFrame(f, { view: 'server', state: 'link in a ' + c[0], link: true }); ok(f.keys.indexOf('srv:link') < 0 && (lang !== 'ru' || f.has(c[2])), T + 'in a ' + c[0] + ': no press, and why', f.keys.join(' ') + ' ' + clip(f.all.join(' / '), 300));
    }
    // a press that moves nothing: its reason, in a dialog of one button
    for (const why of ['gone', 'notP', 'moving', 'demo', 'trial', 'shm', 'flash']) {
        const x = await makeWorld({ name: lang + ' link refused ' + why, lang, hud: '480x240' });
        x.page.link = { view: () => base, given: () => false, give: () => why, back: () => why };
        let f = await open(x, 'server'); f = await pressKey(x, f, 'srv:link'); f = await pressKey(x, f, 'confirm:yes'); checkFrame(f, { view: 'confirm_link', state: 'link refused ' + why });
        ok(!!x.page.confirm && (lang !== 'ru' || f.has(/^Ничего не передано$/)), T + 'refused (' + why + '): said', clip(f.all.join(' / '), 300)); f = await pressKey(x, f, 'confirm:yes'); ok(!x.page.confirm, T + 'refused (' + why + '): closed');
    }
    // it moves: the button can't be pressed
    const w = await makeWorld({ name: lang + ' link moving', lang, hud: '480x240' }); let gone = 0;
    w.page.link = { view: () => base, given: () => false, give() { gone++; }, back() { gone++; } };
    w.engines.forEach((e) => { e.hud._moving = () => true; });
    const s = await open(w, 'server'); ok(s.keys.indexOf('srv:link') < 0, T + 'on the move: no press', s.keys.join(' '));
}
const lose = (v, l) => { v.store.lost = Object.assign({ ends: [], segs: 1, trips: 1 }, l); };
async function linkBoth() { for (const lang of ['ru', 'en']) { try { await linkPages(lang); } catch (e) { fail('0.46.0 Cat Link ' + lang, e.stack.split('\n').slice(0, 4).join(' | ')); } } }

async function main() {
    const t0 = REAL.hrtime();
    const files = ['page.js', 'page_text.js', 'page_views.js', 'page_status.js', 'pick_sheet.js', 'page_recorder.js', 'page_about.js', 'page_dev.js'];
    info('shared/', files.map((f) => f + (fs.existsSync(path.join(SHARED, f)) ? '' : ' (missing)')).join(', '));
    if (!ENGINES || !SHARED_KEYS) { fail('apps/cat_clusters/main.js', 'ENGINES / SHARED not readable'); return finish(t0); }
    const PT = PAGE_TEXT = optional('page_text.js');
    appJson();
    try { await settingsGone(); } catch (e) { fail('0.30.0 settings', e.stack.split('\n').slice(0, 3).join(' | ')); }
    node8Apis();
    kitCatalog();
    atlasBoxes(PT);
    dictionary(PT);
    if (ARGS.indexOf('--own') >= 0) { await ownDashes(); return finish(t0); }
    if (ARGS.indexOf('--guard') >= 0) { await guardBoth(); return finish(t0); }
    if (ARGS.indexOf('--link') >= 0) { await linkBoth(); return finish(t0); }
    // the Russian run first: it finds the targets by the spec's words and keeps their keys for the English one
    for (const run of [['ru', '800x480'], ['ru', '480x240'], ['en', '800x480'], ['en', '480x240']]) {
        try { await traverse(run[0], run[1]); } catch (e) { fail('views ' + run.join(' '), e.stack.split('\n').slice(0, 3).join(' | ')); }
    }
    for (const lang of ['ru', 'en']) {
        try { await viewStates(lang); } catch (e) { fail('view states ' + lang, e.stack.split('\n').slice(0, 3).join(' | ')); }
        try { await arrowsAndSwitches(lang); } catch (e) { fail('check 7 ' + lang, e.stack.split('\n').slice(0, 3).join(' | ')); }
        try { await states(lang); } catch (e) { fail('states ' + lang, e.stack.split('\n').slice(0, 3).join(' | ')); }
        try { await softwarePath(lang); } catch (e) { fail('check 9 ' + lang, e.stack.split('\n').slice(0, 3).join(' | ')); }
    }
    try { await migration(); } catch (e) { fail('check 11', e.stack.split('\n').slice(0, 3).join(' | ')); }
    try { await calibrationKeys(); } catch (e) { fail('calibration', e.stack.split('\n').slice(0, 3).join(' | ')); }
    try { await languageSwitch(); } catch (e) { fail('the page language', e.stack.split('\n').slice(0, 3).join(' | ')); }
    try { await labelSwitch(); } catch (e) { fail('the labels', e.stack.split('\n').slice(0, 3).join(' | ')); }
    try { await demoButtons(); } catch (e) { fail('Демо', e.stack.split('\n').slice(0, 3).join(' | ')); }
    try { await recorderPage(); } catch (e) { fail('Самописец', e.stack.split('\n').slice(0, 3).join(' | ')); }
    try { await recorderDocs(); } catch (e) { fail('Самописец docs', e.stack.split('\n').slice(0, 3).join(' | ')); }
    try { await wazeHud(); } catch (e) { fail('map: the phone\'s stream lost', e.stack.split('\n').slice(0, 3).join(' | ')); }
    try { await mapNightRow(); } catch (e) { fail('map at night', e.stack.split('\n').slice(0, 3).join(' | ')); }
    for (const lang of ['ru', 'en']) {
        try { await mapViews(lang); } catch (e) { fail('0.32 «Карта» ' + lang, e.stack.split('\n').slice(0, 3).join(' | ')); }
    }
    for (const lang of ['ru', 'en']) {
        try { await mapB4(lang); } catch (e) { fail('0.36 B4 «Карта» ' + lang, e.stack.split('\n').slice(0, 3).join(' | ')); }
    }
    try { await sigDetails(); } catch (e) { fail('0.31.0 developer details', e.stack.split('\n').slice(0, 3).join(' | ')); }
    for (const lang of ['ru', 'en']) {
        try { await camsViews(lang); } catch (e) { fail('0.33.0 «Камеры» ' + lang, e.stack.split('\n').slice(0, 3).join(' | ')); }
    }
    try { await gBallViews(); } catch (e) { fail('0.34.0 G-ball', e.stack.split('\n').slice(0, 3).join(' | ')); }
    try { await sportIndViews(); } catch (e) { fail('0.36.0 SPORT INDIVIDUAL', e.stack.split('\n').slice(0, 3).join(' | ')); }
    try { await packageLists(); } catch (e) { fail('0.36.0 the package\'s lists', e.stack.split('\n').slice(0, 3).join(' | ')); }
    for (const lang of ['ru', 'en']) {
        try { await smartHudViews(lang); } catch (e) { fail('0.34.0 «Карта на HUD» and Auto ' + lang, e.stack.split('\n').slice(0, 3).join(' | ')); }
    }
    try { await settingsRestored(); } catch (e) { fail('I2 settings restored', e.stack.split('\n').slice(0, 3).join(' | ')); }
    try { await newsChecks(); } catch (e) { fail('0.34 «Что нового»', e.stack.split('\n').slice(0, 3).join(' | ')); }
    // 0.36 B1
    for (const lang of ['ru', 'en']) {
        try { await aboutViews(lang); } catch (e) { fail('0.36 «О приложении» ' + lang, e.stack.split('\n').slice(0, 3).join(' | ')); }
    }
    try { await devDoor(); } catch (e) { fail('0.36 developer mode', e.stack.split('\n').slice(0, 3).join(' | ')); }
    try { await calParked(); } catch (e) { fail('0.36 calibration only parked', e.stack.split('\n').slice(0, 3).join(' | ')); }
    try { await devDump(); } catch (e) { fail('0.36 «Записать в журнал»', e.stack.split('\n').slice(0, 3).join(' | ')); }
    try { await checksGone(); } catch (e) { fail('0.36 checks gone', e.stack.split('\n').slice(0, 3).join(' | ')); }
    try { await checksWords(); } catch (e) { fail('0.36 the words that pointed to «Проверки»', e.stack.split('\n').slice(0, 3).join(' | ')); }
    try { await serverTileTone(); } catch (e) { fail('0.36 More › «Сервер» tile', e.stack.split('\n').slice(0, 3).join(' | ')); }
    try { await lookChecks(); } catch (e) { fail('0.36 look', e.stack.split('\n').slice(0, 3).join(' | ')); }
    // 0.38
    for (const lang of ['ru', 'en']) {
        try { await stockLook(lang); } catch (e) { fail('0.41 BMW + map ' + lang, e.stack.split('\n').slice(0, 3).join(' | ')); }
        try { await bmwLook(lang); } catch (e) { fail('0.38 BMW\'s own cluster ' + lang, e.stack.split('\n').slice(0, 3).join(' | ')); }
        try { await oneAppLines(lang); } catch (e) { fail('0.38 lines ' + lang, e.stack.split('\n').slice(0, 3).join(' | ')); }
        try { await hudFaults(lang); } catch (e) { fail('0.38 the HUD map\'s fault ' + lang, e.stack.split('\n').slice(0, 3).join(' | ')); }
        try { await camsNowhere(lang); } catch (e) { fail('0.38 the cameras ' + lang, e.stack.split('\n').slice(0, 3).join(' | ')); }
    }
    try { await oneAppCards(); } catch (e) { fail('0.38 the two cards', e.stack.split('\n').slice(0, 3).join(' | ')); }
    try { await mapRows(); } catch (e) { fail('0.38 «Карта»\'s rows', e.stack.split('\n').slice(0, 3).join(' | ')); }
    await ownDashes();
    await guardBoth();
    await linkBoth();
    return finish(t0);
}

async function ownDashes() {
    for (const lang of ['ru', 'en']) { try { await ownDash(lang); } catch (e) { fail('0.40 own dashboards ' + lang, e.stack.split('\n').slice(0, 3).join(' | ')); } }
}

let PAGE_TEXT = null;
function finish(t0) {
    if (CURRENT) dispose(CURRENT);
    if (PAGE_TEXT && typeof PAGE_TEXT.missing === 'function') {
        const all = PAGE_TEXT.missing() || [], miss = all.filter((k) => THEME_NAMES.indexOf(k) < 0);
        if (all.length > miss.length) info('page_text.missing() lists theme names L() was asked for (they stay Latin, so harmless)', all.filter((k) => THEME_NAMES.indexOf(k) >= 0).join(', '));
        ok(!miss.length, 'check 10: RU had every key L() was asked for while the Russian page drew (page_text.missing())', miss.slice(0, 30).map((k) => '"' + clip(k) + '"').join(', '));
    }
    const n = seenViews.size;
    report('views', 'every view opens (by the spec\'s Russian words; the English run by the same keys)', n + ' views and states');
    report('size', 'check 1: no text under 20 px (18 on «Разработчик»)', counts.texts + ' texts');
    report('glyph', 'check 2: every character is in its atlas (no "?")');
    report('latin', 'check 3: Russian page: no Latin but the allowed names');
    report('cut', 'check 4: nothing cut or past its button');
    report('target', 'check 5: targets inside the view, high enough, unique, at most 30', counts.targets + ' targets');
    report('main', 'check 5: the main screen 11 targets (12 with a task or «Что нового»; 10 / 11 without page_cams.js) in the spec\'s order, "More" 14, galleries 16 (0.38: BMW\'s own first) / 14, the recorder 5; 0.38 one more on the main screen with the hint of BMW\'s cluster');
    report('back', 'check 6: "‹ Назад" first on every view, onBack() back to its parent');
    report('cyrillic', 'check 8: English page: no Cyrillic');
    report('chips', 'header: no tabs, only the DEMO chips');
    report('literal', 'L5: every page text drawn literal (page_text.L(), not the kit\'s t())');
    report('words', 'the spec\'s Russian words where it puts them');
    report('cams', '0.33.0 «Камеры»: the card\'s every row, the view\'s position, update, base, HUD and show states, «Проверить снова», «Обновить базу сейчас», «Камеры: страны» on every set (both HUDs)');
    issuesOf('target52').slice(0, VERBOSE ? 100 : 8).forEach((x) => info('52-55 px target (chips and Back only)', x.msg + ' [' + x.where.join('; ') + ']'));
    issuesOf('cutinfo').slice(0, 8).forEach((x) => info('"…" in a list (the kit\'s sheet)', x.msg));
    ok(!problems.length, 'no errors logged by the page or the engines, no exceptions', problems.slice(0, 12).join('\n    ') + (problems.length > 12 ? '\n    and ' + (problems.length - 12) + ' more' : ''));
    if (PNG_DIR) {
        try { fs.mkdirSync(PNG_DIR); } catch (e) { /* there */ }
        const { Canvas } = require(path.join(KIT, 'canvas.js'));
        const names = new Set();
        PNGS.forEach((p) => {
            if (names.has(p.name)) return;
            names.add(p.name);
            try {
                const cv = new Canvas(p.s.width, p.s.bottom + 8);
                rec.play(p.s.words, cv);
                fs.writeFileSync(path.join(PNG_DIR, p.name + '.png'), cv.png());
            } catch (e) { info('png ' + p.name, e.message); }
        });
        info('pictures', names.size + ' in ' + PNG_DIR);
    }
    // PK5 (PKG-4): the release's CHANGELOG entry gives this suite's count as it is (this check counted, and the checks
    // only python3 runs: Node 8's skips); when the newest Cat Clusters entry is this version, a whole run, nothing failed
    if (SHARED_ARG < 0 && !failed) {
        let cl = '';
        try { cl = fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8'); } catch (e) { cl = ''; }
        const at = cl.search(/^- \*\*Cat Clusters \d+\.\d+\.\d+:/m), head = at >= 0 ? cl.slice(at, at + 60).match(/Cat Clusters (\d+\.\d+\.\d+):/) : null;
        const NW = newsMod(), ahead = !!NW && NW.cmp(NW.NEWS[0].v, APP_JSON.version) > 0;
        if (ahead) info('PK5 CHANGELOG count', 'the next version is in the works (its «Что нового» is written, app.json is ' + APP_JSON.version + '): this run\'s count is ' + (passed + skipped + 1));
        else if (head && head[1] === APP_JSON.version) {
            const next = cl.slice(at + 2).search(/^- \*\*/m), entry = cl.slice(at, next >= 0 ? at + 2 + next : cl.length), m = entry.match(/page_check (\d+)/);
            const want = passed + skipped + 1;
            ok(!!m && Number(m[1]) === want, 'PK5 (PKG-4): CHANGELOG.md\'s ' + head[1] + ' entry says page_check ' + want + ' (this run\'s count, Node 8\'s skips included)', m ? m[0] : 'no page_check count');
        } else info('PK5 CHANGELOG count', 'the newest Cat Clusters entry is not ' + APP_JSON.version + ': not looked at');
    }
    const dt = REAL.hrtime(t0);
    console.log('\n' + passed + ' ok, ' + failed + ' failed, ' + skipped + ' skipped (' + (dt[0] + dt[1] / 1e9).toFixed(1) + ' s)');
    process.exit(failed ? 1 : 0);
}

/* ---------------- 0.36.0: «Темы по режимам» › SPORT INDIVIDUAL (the cluster's c_inSportInd); c_gBall's "reset" ---------------- */

/** «Темы по режимам»'s mode cells, in order (the setting each one picks). */
function modeCells(s) { return s.keys.filter((k) => /^mode:/.test(k)).map((k) => k.slice(5)); }
/** The cell «сейчас» is drawn in (its setting), or null. */
function nowCell(s) {
    const t = s.texts.find((x) => !x.frame && /^(сейчас|now)$/.test(x.s));
    if (!t) return null;
    const b = box(t), i = s.targets.findIndex((g, j) => /^mode:/.test(s.keys[j]) && b.x >= g.x && b.x + b.w <= g.x + g.w && b.y >= g.y && b.y + b.h <= g.y + g.h);
    return i >= 0 ? s.keys[i].slice(5) : null;
}
async function sportIndViews() {
    const T = '0.36.0 SPORT INDIVIDUAL';
    // SI1 app.json, main.js, the kit's catalog
    const set = APP_JSON.settings, at = set.findIndex((x) => x.key === 'c_inSportInd');
    // its options only «Как в SPORT»: the themes are SPORT's (page.js looks()); every option is a string in each of the 33
    // RHMI locale files, and past 30 720 bytes a file the package's gzip no longer finds the copy before it (+290 KiB)
    const want = { key: 'c_inSportInd', label: 'Cluster: In Sport Individual', type: 'choice', default: 'same', hidden: true, options: [['same', 'Same as SPORT']] };
    i18n.forceLanguage('ru');
    const cat = [['Cluster: In Sport Individual', 'Приборы: в режиме SPORT INDIVIDUAL'], ['Same as SPORT', 'Как в SPORT']].filter((x) => i18n.t(x[0]) !== x[1]);
    i18n.forceLanguage('en');
    ok(at > 0 && JSON.stringify(set[at]) === JSON.stringify(want) && set[at - 1].key === 'c_inElectric' && ENGINES.cluster.own.indexOf('inSportInd') >= 0 &&
        ENGINES.hud.own.indexOf('inSportInd') < 0 && SHARED_KEYS.indexOf('inSportInd') < 0 && !cat.length,
        T + ' SI1: app.json c_inSportInd (hidden, «Как в SPORT» by default and its only option: the themes are SPORT\'s) after c_inElectric; the cluster\'s own in main.js; the kit\'s catalog in Russian',
        JSON.stringify([at, set[at], cat]));
    // SI2 the car says SPORT INDIVIDUAL: the cell after SPORT, «Как в SPORT», «сейчас» on it (OWN-2: not on SPORT, whose
    // theme it shows: the arrows give it a theme of its own); it stays
    let w = await makeWorld({ name: T + ' said', lang: 'ru' });
    await clock.tick(1100);
    let s = await open(w, 'p1');
    const before = modeCells(s);
    const c = eng(w, 'cluster');
    c._driveMode('sport', 'individual', 'SPORT_INDIVIDUAL');
    s = await frame(w);
    checkFrame(s, { view: 'p1', state: 'SPORT INDIVIDUAL said' });
    const said = modeCells(s), lab = s.keys.indexOf('mode:inSportInd') >= 0 ? s.label(s.keys.indexOf('mode:inSportInd')) : '', now2 = nowCell(s);
    c._driveMode('comfort', null, 'COMFORT');
    s = await frame(w);
    const after = modeCells(s), now2b = nowCell(s);
    ok(JSON.stringify(before) === JSON.stringify(['inComfort', 'inSport', 'inEco']) && JSON.stringify(said) === JSON.stringify(['inComfort', 'inSport', 'inSportInd', 'inEco']) &&
        /SPORT INDIVIDUAL/.test(lab) && /Как в SPORT/.test(lab) && now2 === 'inSportInd' && JSON.stringify(after) === JSON.stringify(said) && now2b === 'inComfort',
        T + ' SI2: no SPORT INDIVIDUAL cell before the car says it; then after SPORT, «Как в SPORT», «сейчас» on it (OWN-2); COMFORT later: the cell stays',
        JSON.stringify([before, said, lab, now2, after, now2b]));
    // SI3 its gallery: «Как в SPORT», «Штатный BMW», then the themes; a pick writes c_inSportInd alone; the engine shows it
    // in SPORT INDIVIDUAL at once, SPORT keeps Track; «Как в SPORT» back: Track again
    c._driveMode('sport', 'individual', 'SPORT_INDIVIDUAL');
    s = await frame(w);
    s = await pressKey(w, s, 'mode:inSportInd');
    checkFrame(s, { view: 'gallery_mode', state: 'SPORT INDIVIDUAL' });
    const looks = s.keys.filter((k) => /^look:/.test(k)), sameLab = s.keys.indexOf('look:same') >= 0 ? s.label(s.keys.indexOf('look:same')) : '', title = s.has(/ТЕМА ПРИБОРОВ — ДЛЯ РЕЖИМА SPORT INDIVIDUAL/);
    let vals = Object.assign({}, w.store.values);
    s = await pressKey(w, s, 'look:cruise');
    await flush();
    const diff = storeDiff(vals, w.store.values), shownInd = c.activeName, chosenSport = c._chosenName({ mode: 'sport', variant: null, phev: null });
    s = await open(w, 'p1');
    const now3 = nowCell(s), lab3 = s.label(s.keys.indexOf('mode:inSportInd'));
    const m = await goMain(w), mainLine = m.has(/для режима SPORT INDIVIDUAL/);
    ok(looks[0] === 'look:same' && looks[1] === 'look:off' && looks[2] === 'look:bigmap' && looks.length === 16 && /Как в SPORT/.test(sameLab) && title && diff.join() === 'c_inSportInd' &&
        w.store.get('c_inSportInd') === 'cruise' && shownInd === 'cruise' && chosenSport === 'track' && now3 === 'inSportInd' && /Cruise/.test(lab3) && mainLine,
        T + ' SI3: its gallery «Как в SPORT», «Штатный BMW», the themes; Cruise writes c_inSportInd alone, shows at once in SPORT INDIVIDUAL (SPORT keeps Track), «сейчас» on its cell, the main card «для режима SPORT INDIVIDUAL»',
        JSON.stringify([looks.slice(0, 3), sameLab, title, diff, shownInd, chosenSport, now3, lab3, mainLine]));
    c._driveMode('sport', 'plus', 'SPORT_EXPERT');
    await flush();
    const plusShows = c.activeName;
    w.store.set('c_inSportInd', 'same');
    c._driveMode('sport', 'individual', 'SPORT_INDIVIDUAL');
    await flush();
    ok(plusShows === 'track' && c.activeName === 'track', T + ' SI3: SPORT PLUS shows SPORT\'s Track; SPORT INDIVIDUAL back to «Как в SPORT»: Track', JSON.stringify([plusShows, c.activeName]));
    dispose(w);
    // SI4 a theme of its own before the car has said it (a setting kept from an earlier start): the cell shows, «сейчас» stays
    // where the mode is; never on the HUD (no such setting there), whatever the HUD engine hears
    w = await makeWorld({ name: T + ' kept', lang: 'en', values: { c_inSportInd: 'm', h_byMode: true } });
    await clock.tick(1100);
    s = await open(w, 'p1');
    const kept = modeCells(s), keptLab = s.label(s.keys.indexOf('mode:inSportInd'));
    eng(w, 'hud')._driveMode('sport', 'individual', 3);
    s = await pressKey(w, s, 'eng:hud');
    const hudCells = modeCells(s);
    ok(JSON.stringify(kept) === JSON.stringify(['inComfort', 'inSport', 'inSportInd', 'inEco']) && /SPORT INDIVIDUAL/.test(keptLab) && /M\b/.test(keptLab) &&
        JSON.stringify(hudCells) === JSON.stringify(['inComfort', 'inSport', 'inEco']),
        T + ' SI4: its own theme kept from before: the cell shows before the car says the mode; the HUD never has it', JSON.stringify([kept, keptLab, hudCells]));
    dispose(w);
    // SI6 (OWN-2) in SPORT INDIVIDUAL with «Как в SPORT» (Track in SPORT): the main card says «для режима SPORT INDIVIDUAL»
    // before any change; its › writes c_inSportInd alone, the theme after SPORT's, shown at once; SPORT and SPORT+ keep
    // Track (and the ball); «сейчас» on SPORT INDIVIDUAL's cell; the gallery from the main screen is for SPORT INDIVIDUAL
    w = await makeWorld({ name: T + ' arrows', lang: 'ru', values: { c_byMode: true, c_inSport: 'track' } });
    await clock.tick(1100);
    const c6 = eng(w, 'cluster');
    c6._driveMode('sport', 'individual', 'SPORT_INDIVIDUAL');
    await flush();
    let m6 = await goMain(w);
    const line6 = m6.has(/для режима SPORT INDIVIDUAL/);
    const order6 = APP_JSON.settings.find((x) => x.key === 'c_inSport').options.map((o) => o[0]).filter((x) => x !== 'off'), next6 = order6[(order6.indexOf('track') + 1) % order6.length];
    vals = Object.assign({}, w.store.values);
    m6 = await pressKey(w, m6, 'next:cluster');
    await flush();
    const diff6 = storeDiff(vals, w.store.values), shown6 = c6.activeName;
    const plus6 = c6._chosenName({ mode: 'sport', variant: 'plus', phev: null }), sport6 = c6._chosenName({ mode: 'sport', variant: null, phev: null });
    const line6b = (await goMain(w)).has(/для режима SPORT INDIVIDUAL/);
    s = await pressKey(w, await frame(w), 'gallery:cluster');
    const title6 = s.has(/ТЕМА ПРИБОРОВ — ДЛЯ РЕЖИМА SPORT INDIVIDUAL/);
    s = await open(w, 'p1');
    const now6 = nowCell(s);
    ok(line6 && diff6.join() === 'c_inSportInd' && w.store.get('c_inSportInd') === next6 && w.store.get('c_inSport') === 'track' && shown6 === next6 &&
        plus6 === 'track' && sport6 === 'track' && line6b && title6 && now6 === 'inSportInd',
        T + ' SI6 (OWN-2): in SPORT INDIVIDUAL «Как в SPORT» the main card «для режима SPORT INDIVIDUAL»; › writes c_inSportInd alone (Track › ' + next6 + '), SPORT and SPORT+ keep Track; «сейчас» on its cell; the gallery for it',
        JSON.stringify([line6, diff6, w.store.get('c_inSportInd'), w.store.get('c_inSport'), shown6, plus6, sport6, line6b, title6, now6]));
    dispose(w);
    // ML1 (0.45.0) «Цвет по режиму» beside «Менять тему с режимом езды»: on by default, off and on by a press, the colours of what is up at once and
    // nothing built again, c_byMode left alone; not on the HUD's side
    for (const lang of ['ru', 'en']) {
        w = await makeWorld({ name: T + ' the mode\'s colours ' + lang, lang, values: { c_byMode: false, c_hudLayout: 'track' } });
        await clock.tick(1100);
        const cl = eng(w, 'cluster'), looks = [], put = [];
        cl._driveMode('sport', null, 'SPORT');
        await flush();
        const inner = cl._rebuildInner;
        let made = 0;
        cl._rebuildInner = function () { made++; return inner.apply(this, arguments); };
        s = await open(w, 'p1');
        const k = s.keys.indexOf('set:modeLook'), words = k === s.keys.indexOf('set:byMode') + 1 && s.label(k).indexOf(lang === 'ru' ? 'Цвет по режиму' : 'Colours by drive mode') >= 0 &&
            s.has(lang === 'ru' ? /^Цвет по режиму: тема та же/ : /^Colours by drive mode: the theme stays/);
        looks.push(cl.modeLook); put.push(w.store.get('c_modeLook'));
        for (let i = 0; i < 2; i++) { s = await pressKey(w, s, 'set:modeLook'); looks.push(cl.modeLook); put.push(w.store.get('c_modeLook')); }
        const by = w.store.get('c_byMode'), hud = (await pressKey(w, s, 'eng:hud')).keys.indexOf('set:modeLook');
        ok(words && JSON.stringify(looks) === '["sport",null,"sport"]' && JSON.stringify(put) === '[true,false,true]' && by === false && made === 0 && hud < 0,
            T + ' ML1 ' + lang + ': «Цвет по режиму» beside «Менять тему…», on by default: a press gives the theme its own colours in SPORT, another the mode\'s, nothing built again; not for the HUD', JSON.stringify([words, looks, put, by, made, hud]));
        dispose(w);
    }
    // SI7 (OWN-1) the cell before the car has said the mode: «Темы по режимам» says it comes once the car reports it, as
    // it; once said, panel/modes_seen.json keeps it (never the HUD's folder), so after an iDrive restart
    // (the same data folder, the car in COMFORT) the cell is there before the car says SPORT INDIVIDUAL again
    w = await makeWorld({ name: T + ' kept on the flash', lang: 'ru' });
    await clock.tick(1100);
    s = await open(w, 'p1');
    const cells7a = modeCells(s), hint7 = s.has(/Ячейка SPORT INDIVIDUAL появится, когда машина сообщит этот режим\./);
    eng(w, 'cluster')._driveMode('sport', 'individual', 'SPORT_INDIVIDUAL');
    eng(w, 'hud')._driveMode('sport', 'individual', 'SPORT_INDIVIDUAL');
    s = await frame(w);
    const hint7b = s.has(/Ячейка SPORT INDIVIDUAL появится/), dir7 = w.dir;
    let file7 = null;
    try { file7 = JSON.parse(fs.readFileSync(path.join(dir7, 'panel', 'modes_seen.json'), 'utf8')); } catch (e) { file7 = e.code || String(e); }
    const hud7 = fs.existsSync(path.join(dir7, 'hud', 'modes_seen.json'));
    dispose(w);
    w = await makeWorld({ name: T + ' kept, iDrive restarted', lang: 'ru', dir: dir7 });
    await clock.tick(1100);
    eng(w, 'cluster')._driveMode('comfort', null, 'COMFORT');
    s = await open(w, 'p1');
    const cells7 = modeCells(s), now7 = nowCell(s), hint7c = s.has(/Ячейка SPORT INDIVIDUAL появится/);
    dispose(w);
    const four = ['inComfort', 'inSport', 'inSportInd', 'inEco'];
    ok(JSON.stringify(cells7a) === JSON.stringify(['inComfort', 'inSport', 'inEco']) && hint7 && !hint7b && file7 && file7.ind === true && !hud7 &&
        JSON.stringify(cells7) === JSON.stringify(four) && now7 === 'inComfort' && !hint7c,
        T + ' SI7 (OWN-1): before the car says it, «Ячейка SPORT INDIVIDUAL появится, когда машина сообщит этот режим.»; said once, panel/modes_seen.json (not the HUD\'s); after an iDrive restart the cell is there in COMFORT',
        JSON.stringify([cells7a, hint7, hint7b, file7, hud7, cells7, now7, hint7c]));
    // SI5 c_gBall's "reset": a saved «всегда» is «SPORT и SPORT+» once after the update (the mark written back); set again it
    // stays; a new data folder has the default
    const dir = fs.mkdtempSync(path.join(TMP, 'data', 'kit'));
    let seen = null, err = null;
    try {
        fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ c_gBall: 'always', units: 'metric' }));
        const Settings = kitSettings(dir);
        const a = new Settings(APP_JSON.settings), first = a.get('c_gBall'), file1 = JSON.parse(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8'));
        a.set('c_gBall', 'always');
        const b = new Settings(APP_JSON.settings);
        const fresh = new (kitSettings(fs.mkdtempSync(path.join(TMP, 'data', 'kit'))))(APP_JSON.settings);
        seen = [first, file1.c_gBall, file1._reset_c_gBall, b.get('c_gBall'), fresh.get('c_gBall')].join(' ');
    } catch (e) { err = e.message; }
    ok(!err && seen === 'sportplus sportplus 1 always sportplus', T + ' SI5: c_gBall "reset": 1: a saved «всегда» is «SPORT и SPORT+» after the update (once, written back); set again it stays; a new folder: the default',
        err || seen);
}

/* ---------------- 0.36.0: what the lists and the Store show (PKG-1, PKG-2, PKG-3, PKG-5) ---------------- */
async function packageLists() {
    const T = '0.36.0 package';
    const set = (k) => APP_JSON.settings.find((x) => x.key === k) || {};
    const CALS = ['grid', 'mapcal', 'wincal'];
    // PK1 (PKG-1) the calibration pictures: no option of c_hudLayout / h_hudLayout (so in no list: the kit's sheet, BMW's
    // drop-down), yet the engine takes them from «Калибровка» (each display its two), named on the page; another
    // display's picture is no value there
    const inOpts = ['c_hudLayout', 'h_hudLayout'].filter((k) => (set(k).options || []).some((o) => CALS.indexOf(o[0]) >= 0));
    const sheet = require(path.join(KIT, 'sheet.js'));
    const w = await makeWorld({ name: T + ' calibrations', lang: 'ru', values: { c_hudLayout: 'mapcal', h_hudLayout: 'wincal', c_byMode: false, h_byMode: false } });
    await clock.tick(1100);
    const c = eng(w, 'cluster'), h = eng(w, 'hud');
    const took = [c.setting('hudLayout'), h.setting('hudLayout')];
    w.store.set('c_hudLayout', 'wincal'); w.store.set('h_hudLayout', 'grid');
    const took2 = [c.setting('hudLayout'), h.setting('hudLayout')];
    w.store.set('c_hudLayout', 'grid');
    const m = await goMain(w), named = m.has(/^Калибровочная сетка$/);
    const fakeSettings = { schema: APP_JSON.settings, get: (k) => w.store.get(k), display: (k) => String(w.store.get(k)) };
    let listed = [];
    try {
        const sh = sheet.listSheet(fakeSettings, 'Settings', {});
        listed = APP_JSON.settings.filter((x) => !x.hidden && x.type === 'choice').map((x) => { sh.open = x; return sh.rows(); }).reduce((a, r) => a.concat(r.map((q) => q.label)), []).filter((l) => /calibration/i.test(String(l)));
    } catch (e) { listed = ['sheet: ' + e.message]; }
    dispose(w);
    ok(!inOpts.length && took.join() === 'mapcal,wincal' && took2[0] === set('c_hudLayout').default && took2[1] === 'grid' && named && !listed.length,
        T + ' PK1 (PKG-1): no calibration in hudLayout\'s options (no row in the kit\'s list or BMW\'s); the engine takes its own two (mapcal on the cluster, wincal / grid on the HUD), not the other display\'s; «Калибровочная сетка» on the main card',
        JSON.stringify([inOpts, took, took2, named, listed]));
    // PK2 (PKG-2) the Store's Russian text (mgu-store reads app.json "texts": title, description of 1000 at most): the
    // English one's news too (the cameras after pairing, the route), Cyrillic, no Latin sentence
    const ru = APP_JSON.texts && APP_JSON.texts.ru;
    const d = ru && typeof ru.description === 'string' ? ru.description : '';
    ok(!!ru && ru.title === APP_JSON.title && d.length > 300 && d.length <= 1000 && /после привязки машины/.test(d) && /с маршрутом/.test(d) && /движок карты \(Maps on cluster\)/.test(d) && /меняет CarPlay/.test(d) && /перезапуск iDrive/.test(d) &&
        (d.match(/[а-яё]/gi) || []).length > d.length / 3 && !/\b(the|and|with)\b/.test(d) && Object.keys(APP_JSON.texts).join() === 'ru',
        T + ' PK2 (PKG-2): app.json texts.ru (the Store on a Russian iDrive): the title, a Russian description of ' + d.length + ' chars (1000 at most) with the pairing, the route and (0.38) the map engine it brings, that it changes CarPlay and asks for one iDrive restart',
        JSON.stringify(ru || null).slice(0, 200));
    // PK3 (PKG-3) the package's notes (build.py copies "_optional" into meta.json): no «Проверки» (gone in 0.36)
    const stale = Object.keys(APP_JSON.signals || {}).filter((k) => /\bChecks\b|Developer details/.test(String((APP_JSON.signals[k] || {})._optional || '')));
    const probe = ['de.bmw.body.Light', 'de.bmw.chassis.VehicleStabilizationManagement'].map((k) => String(((APP_JSON.signals || {})[k] || {})._optional || ''));
    ok(!stale.length && probe.every((x) => /About > Developer > Signals/.test(x)), T + ' PK3 (PKG-3): the signals\' notes name «About > Developer > Signals», never Checks', JSON.stringify([stale, probe]));
    // PK4 (PKG-5) a hidden setting is in neither list: the kit binds no RHMI component for it (mgu.js wireSettings, run
    // here on a stand-in ui) and build.py makes none (python3; not in node:8.16.2's image)
    const src = fs.readFileSync(path.join(KIT, 'mgu.js'), 'utf8'), at = src.indexOf('function wireSettings(ctx) {');
    let asked = [], werr = null;
    try {
        let depth = 0, k = src.indexOf('{', at), str = null;
        for (; k < src.length; k++) {
            const ch = src[k];
            if (str) { if (ch === '\\') k++; else if (ch === str) str = null; continue; }
            if (ch === '"' || ch === "'" || ch === '`') { str = ch; continue; }
            if (ch === '/' && src[k + 1] === '/') { k = src.indexOf('\n', k); continue; }
            if (ch === '/' && src[k + 1] === '*') { k = src.indexOf('*/', k) + 1; continue; }
            if (ch === '{') depth++;
            else if (ch === '}' && --depth === 0) break;
        }
        const ui = { comp: (n) => { asked.push(n); return {}; }, text: () => Promise.resolve(), checked: () => Promise.resolve(), selected: () => Promise.resolve(), cells: () => Promise.resolve(), onClick: (n) => { asked.push(n); }, open: () => Promise.resolve() };
        const wire = vm.runInNewContext(src.slice(at, k + 1) + '\nwireSettings', { listSheet: () => ({}), SPEC: {}, Promise, Object, Math });
        wire({ ui, settings: { schema: APP_JSON.settings, get: () => null, display: () => '', onChange: () => {}, cycle: () => {} }, display: {} });
    } catch (e) { werr = e.message; }
    const hiddenKeys = APP_JSON.settings.filter((x) => x.hidden).map((x) => 'SET_' + x.key.toUpperCase());
    const boundHidden = asked.filter((n) => hiddenKeys.indexOf(n) >= 0);
    ok(!werr && hiddenKeys.indexOf('SET_C_INSPORTIND') >= 0 && !boundHidden.length && asked.indexOf('SET_C_HUDLAYOUT') >= 0,
        T + ' PK4 (PKG-5): kit mgu.js binds no RHMI component of a hidden setting (' + hiddenKeys.length + ': c_inSportInd, c_inHybrid…), the others as before', werr || JSON.stringify(boundHidden));
    const py = childProcess.spawnSync('python3', ['--version'], { encoding: 'utf8' });
    if (py.error || py.status !== 0) { skip(T + ' PK4 (PKG-5): build.py makes no drop-down of a hidden setting', 'no python3'); skip('PK6 the package\'s size', 'no python3'); return; }
    const script = ['import json, sys, os', 'sys.path.insert(0, os.path.join(sys.argv[1], "kit", "tools"))', 'import build',
        'spec = json.load(open(os.path.join(sys.argv[1], "apps", "cat_clusters", "app.json")))',
        'xml, ui, strings, ids = build.build_ui(spec)',
        'names = [c.get("name") for cont in ui["containers"].values() for c in cont.get("components", {}).values()]',
        'print(json.dumps([n for n in names if n and n.startswith("SET_")]))'].join('\n');
    const r = childProcess.spawnSync('python3', ['-c', script, ROOT], { encoding: 'utf8' });
    let names = null;
    try { names = JSON.parse(String(r.stdout).trim().split('\n').pop()); } catch (e) { names = null; }
    const shownKeys = APP_JSON.settings.filter((x) => !x.hidden).map((x) => 'SET_' + x.key.toUpperCase());
    ok(!!names && !names.some((n) => hiddenKeys.indexOf(n) >= 0) && shownKeys.every((n) => names.indexOf(n) >= 0),
        T + ' PK4 (PKG-5): build.py\'s RHMI settings: every shown setting, no hidden one (SET_C_INSPORTIND, SET_C_INHYBRID…)', names ? JSON.stringify(names.filter((n) => hiddenKeys.indexOf(n) >= 0)) : clip(String(r.stderr), 300));
    // PK6 (0.41.0): the package as the Store makes it, in a folder of its own, with a stand-in of BMW's SDK (it is not in the repository and weighs next to
    // nothing). The limits are ours: a car downloads this at every update, so what makes it grow is to be seen. 0.40.0 was 5279 and 5236; a picture of a theme
    // is 60 to 100, a font 20 to 60. Raise them only knowing what for. 0.45.0: down from 5400 and 5350, though the drive modes, the map themes' scales and the
    // Russian words came: the cluster themes' pictures in steps of 8 a colour are half of what they were, and the package is about 4950 and 4910
    // 0.46.0: up by 200 for the themes' pictures with Russian words (190, only the pixels that differ); the package was 5255 and 5211
    // 0.47.0: down again to 5100 and 5050, though the simple page came with pictures of its own (150): the pictures are written as colours and their numbers
    // (shared/preview_px.js), and the package was 4990 and 4959
    const LIMIT = { mgu: 5100, tgz: 5050 }, tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'page_check-package-'));
    const make = ['import os, sys', 'sys.dont_write_bytecode = True', 'root, tmp = sys.argv[1], sys.argv[2]', 'sys.path.insert(0, os.path.join(root, "kit", "tools"))', 'import build',
        'build.DIST, build.SDK = os.path.join(tmp, "dist"), os.path.join(tmp, "sdk")', 'os.makedirs(build.SDK)',
        'open(os.path.join(build.SDK, "index.js"), "w").write("\\n")', 'open(os.path.join(build.SDK, "package.json"), "w").write("{\\"name\\":\\"oap-sdk\\",\\"version\\":\\"24.0.0\\"}")',
        'build.build("cat_clusters", "en")',
        'print(" ".join("%s:%d" % (f.rsplit(".", 1)[1], os.path.getsize(os.path.join(build.DIST, f))) for f in sorted(os.listdir(build.DIST)) if f.endswith((".mgu", ".tgz"))))'].join('\n');
    const b = childProcess.spawnSync('python3', ['-c', make, ROOT, tmp], { encoding: 'utf8' }), kib = {};
    String(b.stdout).trim().split('\n').pop().split(' ').forEach((q) => { const m = q.match(/^(mgu|tgz):(\d+)$/); if (m) kib[m[1]] = Number(m[2]) / 1024; });
    const gone = (p) => { if (fs.lstatSync(p).isDirectory()) { fs.readdirSync(p).forEach((f) => gone(path.join(p, f))); fs.rmdirSync(p); } else fs.unlinkSync(p); };
    gone(tmp);
    ok(b.status === 0 && kib.mgu > 1000 && kib.tgz > 1000 && kib.mgu <= LIMIT.mgu && kib.tgz <= LIMIT.tgz, 'PK6 the package is at most ' + LIMIT.mgu + ' KiB (.mgu) and ' + LIMIT.tgz + ' KiB (.tgz)',
        JSON.stringify(kib) + (b.status ? clip(String(b.stderr), 300) : ''));
    info('PK6 the package', '.mgu ' + (kib.mgu || 0).toFixed(1) + ' KiB, .tgz ' + (kib.tgz || 0).toFixed(1) + ' KiB');
}

/* ---------------- 0.38: one app for the phone's map ---------------- */

/** What the panel's checks.json holds now, or null. */
function checksFile(w) { try { return JSON.parse(fs.readFileSync(path.join(w.dir, 'panel', 'checks.json'), 'utf8')); } catch (e) { return null; } }
/** A frame's texts drawn as the page's own (no kit frame). */
function said(s) { return s.texts.filter((t) => !t.frame).map((t) => t.s); }
/** The colour text x is drawn in, lower case, or null when it is not drawn. */
function colourOf(s, x) { const t = textOf(s, x); return t ? String(t.color).toLowerCase() : null; }
// everything answered before: neither the F40 question nor «Что нового» in the way
const ONE_PRIOR = { onMigrated: '2026-12-01T00:00:00.000Z', f40Asked: '2026-12-13T00:00:00.000Z', f40EngineAsked: '2026-12-13T00:00:00.000Z', track6Migrated: '2026-12-13T00:00:00.000Z' };
/** A world for these: o as makeWorld's, o.checks more of checks.json, o.map a render's status (mapState), o.hudOnly none. */
async function oneWorld(name, o) {
    o = o || {};
    const w = await makeWorld(Object.assign({ name, lang: 'ru', hud: '480x240' }, o, {
        values: Object.assign({ tankLitres: 50, engineNm: 450, engineKw: 225, c_badge: 'M135i', c_byMode: false }, o.values),
        files: o.files || { 'panel/checks.json': Object.assign({}, ONE_PRIOR, o.checks) } }));
    if (o.map !== undefined) mapState(w, { W: o.map, ps: o.ps === undefined ? MPS() : o.ps, owner: o.owner, installed: o.installed, kmh: o.kmh });
    return w;
}

/**
 * 0.41.0, the theme "BMW + map" (shared/stock_map.js; what it draws and when: tools/stock_map_check.js): offered only by a cluster-render that
 * lays the map under BMW's numbers, else the page says what to update; its card while no map is there; its two rows; the lines when it can't be there.
 */
async function stockLook(lang) {
    const R = lang === 'ru', T = lang + ' 0.41 BMW + map', J = JSON.stringify;
    const N = R ? 'BMW + карта' : 'BMW + map', TAG = R ? 'приборы BMW, между ними карта' : 'BMW\'s own dials, the map between them';
    const NOTE = R ? 'Для темы «BMW + карта» обновите Cluster renderer в Store' : 'For the theme BMW + map update Cluster renderer in the Store';
    const WAIT = R ? 'пока нет карты телефона — приборка BMW' : 'BMW\'s own cluster until the phone\'s map is there';
    const EDGE = R ? 'Край карты' : 'Edge of the map', SONG = R ? 'Музыка на карте' : 'Song on the map';
    const looks = (s) => s.keys.filter((k) => /^look:/.test(k)).map((k) => k.slice(5));
    // 1. an older cluster-render (no host_contour, 0, or 1: it can't lay the map under BMW's numbers): not in the galleries, not on the arrows; the note, in
    // the gallery and in Cluster look
    for (const contour of [undefined, 0, 1]) {
        const w = await oneWorld(T + ' old', { lang, contour, values: { c_hudLayout: 'off', c_byMode: false } });
        let s = await pressKey(w, await frame(w), 'next:cluster');
        const next = w.store.get('c_hudLayout');
        s = await pressKey(w, s, 'gallery:cluster');
        checkFrame(s, { view: 'gallery_cluster', state: 'the note of BMW + map' });
        const g = looks(s), note = said(s).indexOf(NOTE) >= 0;
        w.store.set('c_byMode', true); s = await open(w, 'p1');
        s = await pressKey(w, s, 'mode:inSport');
        checkFrame(s, { view: 'gallery_mode', state: 'the note of BMW + map' });
        const m = looks(s);
        s = await open(w, 'p3');
        checkFrame(s, { view: 'p3', state: 'the note of BMW + map' });
        ok(next === 'bigmap' && g.length === 15 && g.indexOf('stockmap') < 0 && m.indexOf('stockmap') < 0 && note && said(s).indexOf(NOTE) >= 0 && s.keys.indexOf('set:stockEdge') < 0 && s.keys.indexOf('set:stockMusic') < 0 && s.keys.indexOf('set:stockSmooth') < 0,
            T + ': a cluster-render with host_contour ' + contour + ': the theme is on no arrow and in no gallery, «' + NOTE + '» in the gallery and in Cluster look', J([next, g, note, s.keys]));
        // chosen before (a Store that went back to an older one): the line of state says it, amber as the map's faults
        w.store.set('c_byMode', false); w.store.set('c_hudLayout', 'stockmap'); await clock.tick(1100);
        s = await goMain(w);
        checkFrame(s, { view: 'main', state: 'BMW + map chosen, an older cluster-render' });
        ok(eng(w, 'cluster').activeName === 'off' && statusOf(s).indexOf(NOTE) >= 0, T + ': ... chosen all the same: BMW\'s own cluster, and the main line says what to update', statusOf(s));
        dispose(w);
    }
    // 2. one that can: after BMW's own on the arrows, a card with its name, line and picture; for a mode too; no note
    let w = await oneWorld(T, { lang, contour: 2, values: { c_hudLayout: 'off', c_mapInTheme: true } });
    let s = await pressKey(w, await frame(w), 'next:cluster');
    const next = w.store.get('c_hudLayout');
    checkFrame(s, { view: 'main', state: 'BMW + map waits for the phone' });
    const main = said(s), line = statusOf(s), wait = [eng(w, 'cluster').activeName, eng(w, 'cluster').problem, eng(w, 'cluster').fallback];
    ok(next === 'stockmap' && main.indexOf(N) >= 0 && main.indexOf(WAIT) >= 0 && wait[0] === 'off' && !wait[1] && !wait[2] && line.indexOf(NOTE) < 0 && !/[Нн]ичего|othing/.test(line),
        T + ': › from BMW\'s own is «' + N + '»; without the phone\'s map «' + WAIT + '», BMW\'s own cluster, no fault in the main line', J([next, wait, line, main.slice(0, 12)]));
    s = await pressKey(w, s, 'gallery:cluster');
    checkFrame(s, { view: 'gallery_cluster', state: 'BMW + map in it' });
    const g = looks(s), i = s.keys.indexOf('look:stockmap');
    ok(g.length === 16 && g[1] === 'stockmap' && i >= 0 && s.label(i) === N && s.images.length === 15 && said(s).indexOf(NOTE) < 0, T + ': in the gallery the second card of 16, each theme with its picture (BMW\'s own is drawn), no note', J([g, i >= 0 ? s.label(i) : '', s.images.length]));
    w.store.set('c_byMode', true); eng(w, 'cluster').phevSeen = true;
    s = await pressKey(w, await open(w, 'p1'), 'mode:inHybrid');
    checkFrame(s, { view: 'gallery_mode', state: 'BMW + map in it' });
    const g2 = looks(s), inside = s.targets.every((t) => t.x >= 16 && t.x + t.w <= 1584 && t.y + t.h <= 600);
    s = await pressKey(w, s, 'look:stockmap');
    ok(g2.length === 17 && inside && w.store.get('c_inHybrid') === 'stockmap', T + ': a drive mode\'s gallery has it too: 17 cards, all on the page', J([g2.length, inside, w.store.get('c_inHybrid')]));
    w.store.set('c_byMode', false);
    // 3. Cluster look: the edge as a list of four, the song's switch; both saved at once
    s = await open(w, 'p3');
    checkFrame(s, { view: 'p3', state: 'BMW + map\'s rows' });
    const e0 = s.keys.indexOf('set:stockEdge'), m0 = s.keys.indexOf('set:stockMusic'), was = e0 >= 0 && m0 >= 0 && s.label(e0).indexOf(EDGE) >= 0 && s.label(e0).indexOf(R ? 'под цифрами BMW' : 'under BMW\'s numbers') >= 0 && s.label(m0).indexOf(SONG) >= 0;
    s = await pressKey(w, s, 'set:stockEdge');
    const picks = s.keys.filter((k) => /^pick:/.test(k)).join(' ');
    checkFrame(s, { view: 'p3', state: 'the edge\'s list' });
    s = await pressKey(w, s, 'pick:near');
    const near = w.store.get('c_stockEdge');
    s = await pressKey(w, s, 'set:stockMusic');
    ok(was && s.keys.indexOf('set:stockSmooth') < 0 && picks === 'pick:as pick:near pick:far pick:clear pick:close' && near === 'near' && w.store.get('c_stockMusic') === false && s.label(s.keys.indexOf('set:stockEdge')).indexOf(R ? 'край чуть больше' : 'under them, a little wider') >= 0,
        T + ': Cluster look: «' + EDGE + '» (under the numbers, a little wider, a little narrower, up to them) and «' + SONG + '», written as c_stockEdge and c_stockMusic; no switch for smoothing with a cluster-render that knows nothing of it', J([was, picks, near, w.store.get('c_stockMusic')]));
    // 4. the map comes: the theme is up and the card says its own line; the mask refused, the map off in the themes: the main line says why
    const h = eng(w, 'cluster'), feed = (j) => { h.waze._poll = () => {}; h.waze._update(h.waze.constructor._statusOf(j)); };
    h.stock._speed = () => true;
    feed({ state: 'showing', target: 'map', cluster: 1, hosted: 0 });
    await clock.tick(1100);
    s = await goMain(w);
    checkFrame(s, { view: 'main', state: 'BMW + map' });
    ok(h.activeName === 'stockmap' && said(s).indexOf(TAG) >= 0 && said(s).indexOf(WAIT) < 0, T + ': the phone\'s map and a speed: the theme is drawn, its card «' + TAG + '»', J([h.activeName, statusOf(s), said(s).slice(0, 12)]));
    h.stock.no = 'contour'; h._rebuild(); await clock.tick(1100);
    s = await goMain(w);
    checkFrame(s, { view: 'main', state: 'the mask refused' });
    const refused = statusOf(s);
    h.stock.no = null; w.store.set('c_mapInTheme', false); await clock.tick(1100);
    s = await goMain(w);
    checkFrame(s, { view: 'main', state: 'BMW + map, the map off in the themes' });
    ok(refused.indexOf(R ? 'Cluster renderer не принял контур карты' : 'Cluster renderer did not take the map\'s outline') >= 0 && statusOf(s).indexOf(R ? 'карта в темах выключена' : 'the map in the themes is off') >= 0,
        T + ': the outline refused, the map off in the themes: each said in the main line', J([refused, statusOf(s)]));
    dispose(w);
    // 5. 0.44.0: the switch of the smooth map, with a cluster-render that has it; one whose display does not take it now: said under the row while it is on
    const SMOOTH = R ? 'Сглаживать карту' : 'Smooth the map', NOW = R ? 'Cluster renderer сейчас не может её сгладить' : 'Cluster renderer can\'t smooth it just now';
    for (const filter of [1, 0]) {
        const q = await oneWorld(T + ' smooth ' + filter, { lang, contour: 2, filter, values: { c_hudLayout: 'stockmap', c_mapInTheme: true } });
        let v = await open(q, 'p3');
        checkFrame(v, { view: 'p3', state: 'BMW + map\'s rows, the smooth map ' + filter });
        const k = v.keys.indexOf('set:stockSmooth'), at = v.targets[k], last = v.targets.every((x) => x.y + x.h <= 600), on = said(v).indexOf(NOW) >= 0, label = k >= 0 && v.label(k).indexOf(SMOOTH) >= 0;
        v = await pressKey(q, v, 'set:stockSmooth');
        const off = q.store.get('c_stockSmooth'), quiet = said(v).indexOf(NOW) < 0;
        v = await pressKey(q, v, 'set:stockSmooth');
        ok(label && k === v.keys.indexOf('set:stockMusic') + 1 && last && on === (filter === 0) && off === false && quiet && q.store.get('c_stockSmooth') === true,
            T + ': Cluster look, a cluster-render with host_filter ' + filter + ': «' + SMOOTH + '» under the song\'s switch, written as c_stockSmooth' + (filter ? '' : '; that it can\'t be done now is said while it is on'), J([k, at && [at.y, at.h], label, last, on, off, quiet]));
        dispose(q);
    }
}

/** BMW's own cluster as a look: ‹ ›, the galleries, its name and picture by the phone's map, the hint, the switch. */
async function bmwLook(lang) {
    const R = lang === 'ru', T = lang + ' 0.38 BMW\'s own cluster', J = JSON.stringify;
    const N = R ? 'BMW с картой' : 'BMW with the map', G = R ? 'карта телефона в окне BMW' : 'the phone\'s map in BMW\'s window';
    const ST = R ? 'Штатные приборы BMW' : 'Stock BMW cluster', FT = R ? 'как с завода' : 'as from the factory', SG = R ? 'Штатные BMW' : 'Stock BMW';
    const HINT = R ? 'Нет карты посередине? В настройках приборов BMW выберите для центра «Карта»' : 'No map in the middle? In BMW\'s cluster settings choose Map for the centre';
    const OFF = MW({ hosted: 0, hud: 0, hud_why: 'off' }), NONE = MW({ cluster: 0, hosted: 0, hud: 1 });
    const looks = (s) => s.keys.filter((k) => /^look:/.test(k)).map((k) => k.slice(5));
    const RING = ['off'].concat(APP_JSON.settings.find((x) => x.key === 'c_hudLayout').options.map((o) => o[0]).filter((v) => ['off', 'grid', 'mapcal', 'stockmap'].indexOf(v) < 0));
    // 1. ‹ › from Ribbon: BMW, then Map (0.39.0), and back; the card, its picture, the engine draws nothing; the main line
    let w = await oneWorld(T, { lang, map: OFF, values: { c_hudLayout: 'ribbon' } });
    await clock.tick(1100);
    let s = await frame(w);
    s = await pressKey(w, s, 'next:cluster');
    const at = [w.store.get('c_hudLayout'), w.store.get('c_on'), eng(w, 'cluster').activeName], pic = s.images.length;
    ok(J(at) === J(['off', true, 'off']) && said(s).indexOf(N) >= 0 && said(s).indexOf(G) >= 0 && said(s).indexOf('BMW') < 0 && s.keys.indexOf('prev:cluster') >= 0,
        T + ': › from Ribbon: «' + N + '» with its picture, the switch stays on, the engine draws nothing of ours, ‹ › stay', J([at, pic, said(s).slice(0, 14)]));
    await clock.tick(1100);
    s = await frame(w);
    checkFrame(s, { view: 'main', state: 'BMW with the map' });
    mainChecks(w, s, 'BMW with the map');
    ok(R ? /^Всё работает · приборы: BMW с картой/.test(statusOf(s)) : /^Everything works · cluster: BMW with the map/.test(statusOf(s)), T + ': the line of state counts it as shown', statusOf(s));
    // 1b. the map there broken: the line of state says so, as under a theme; no map from the phone yet is no fault
    const broken = [];
    for (const t of [true, false]) for (const c of [[{ state: 'frozen' }, 'frozen'], [{ state: 'error' }, 'error'], [{ state: 'idle', reason: 'Stream lost: x' }, 'streamLost'], [{ state: 'idle' }, null], [{}, null], [{ state: 'frozen', cluster: 0, hud: 1, hud_why: '' }, null]]) {
        const x = await oneWorld(T + ' map ' + c[1], { lang, map: MW(Object.assign({ hosted: 0, hud: 0, hud_why: 'off' }, c[0])), values: { c_hudLayout: 'off', c_mapInTheme: t } });
        await clock.tick(1100);
        const f = await frame(x);
        checkFrame(f, { view: 'main', state: 'BMW, ' + J(c[0]) });
        const bad = (R ? 'Всё работает, кроме карты: ' : 'Everything works except the map: ') + (c[1] ? (R ? { frozen: 'картинка зависла, ждёт телефон', error: 'ошибка в движке карты', streamLost: 'пропала карта телефона: переподключите телефон' } : { frozen: 'picture frozen, waiting for the phone', error: 'error in Maps on cluster', streamLost: 'the phone\'s map is lost: reconnect the phone' })[c[1]] : '');
        if (c[1] ? statusOf(f) !== bad || colourOf(f, bad) !== '#f0a830' : statusOf(f).indexOf(bad) >= 0) broken.push(J([t, c[0], statusOf(f)]));
    }
    ok(!broken.length, T + ': the map on it frozen, in error or lost: «everything works except the map» in amber with the reason, the map meant for the themes or not; none from the phone, or off for the cluster: no fault', broken.join(' | '));
    // 2. the hint under the cards, its button last on the controller's ring; pressed: kept in checks.json, gone for good
    let noRoom = 0;                                          // a kit that gives the page no more than its 512 px: no line
    w.page.bmwMapHint(new Proxy({}, { get: () => () => { noRoom++; return 100; } }), w.page.E.cluster, 512);
    const hinted = said(s).indexOf(HINT) >= 0 && s.keys[s.keys.length - 1] === 'bmwMapSeen' && noRoom === 0;
    s = await pressKey(w, s, 'bmwMapSeen');
    const kept = checksFile(w) || {}, gone = said(s).indexOf(HINT) < 0 && s.keys.indexOf('bmwMapSeen') < 0;
    s = await pressKey(w, s, 'next:cluster');
    const next = w.store.get('c_hudLayout'), M9 = R ? ['Карта', 'карта на весь экран, шкалы по краям'] : ['Map', 'the map across the screen, scales round it'];
    const map9 = next === 'bigmap' && M9.every((x) => said(s).indexOf(x) >= 0);
    s = await pressKey(w, s, 'prev:cluster');
    s = await pressKey(w, s, 'prev:cluster');
    ok(map9 && w.store.get('c_hudLayout') === 'ribbon', T + ': › from it «' + M9[0] + '» (0.39.0) and its line, ‹ ‹ back over it to Ribbon', next + ' ' + w.store.get('c_hudLayout'));
    // the theme itself comes with the press (the worlds above are gone: a new one)
    let m9 = await oneWorld(T + ' to Map', { lang, map: MW({ hosted: 1, hud: 0, hud_why: 'off' }), values: { c_hudLayout: 'off' } });
    await clock.tick(1100);
    await pressKey(m9, await frame(m9), 'next:cluster');
    const drawn9 = [eng(m9, 'cluster').activeName, eng(m9, 'cluster').problem, eng(m9, 'cluster').fallback, statusOf(s = await frame(m9))];
    checkFrame(s, { view: 'main', state: 'the Map theme' });
    ok(drawn9[0] === 'bigmap' && !drawn9[1] && !drawn9[2] && (R ? /приборы: Карта/ : /cluster: Map/).test(drawn9[3]) && said(s).indexOf(R ? 'в теме «Карта»' : 'in the Map theme') >= 0, T + ': › from it draws the Map theme, the line of state names it, the map\'s own card says «в теме «Карта»» with quotes (two «Карта» on one screen)', J(drawn9) + ' ' + J(said(s)));
    m9 = null;
    const dir = w.dir;
    w = await makeWorld({ name: T + ' again', lang, hud: '480x240', dir, values: { tankLitres: 50, engineNm: 450, engineKw: 225, c_badge: 'M135i', c_byMode: false, c_hudLayout: 'off' } });
    mapState(w, { W: OFF, ps: MPS() });
    s = await frame(w);
    ok(hinted && /^\d{4}-\d\d-\d\dT/.test(String(kept.bmwMapSeen)) && gone && said(s).indexOf(N) >= 0 && said(s).indexOf(HINT) < 0,
        T + ': the hint «' + HINT + '» with a button last on the ring; pressed: bmwMapSeen (a time) in checks.json, gone, also at the next start', J([hinted, kept.bmwMapSeen, gone]));
    // 3. the name, the line and the picture by the phone's map: on; off, unknown, no such function, one that throws: as from the factory
    const bad = [];
    const cases = [['on', () => true, N, G], ['off', () => false, ST, FT], ['unknown', () => null, ST, FT], ['absent', undefined, ST, FT], ['throws', () => { throw new Error('test'); }, ST, FT]];
    for (const c of cases) {
        w = await oneWorld(T + ' map ' + c[0], { lang, map: c[0] === 'on' ? OFF : c[0] === 'off' ? NONE : null, values: { c_hudLayout: 'off' } });
        // the real answer first (page_map.js clusterMap on the status), then the stand-in's
        const real = c[0] === 'on' ? true : c[0] === 'off' ? false : null;
        if (['on', 'off', 'unknown'].indexOf(c[0]) >= 0 && w.page.mapPage.clusterMap(w.page) !== real) bad.push(c[0] + ': clusterMap() ' + w.page.mapPage.clusterMap(w.page));
        const M = w.page.mapPage;
        w.page.mapPage = Object.assign({}, M, { clusterMap: c[1] });
        try {
            s = await frame(w);
            checkFrame(s, { view: 'main', state: 'BMW, the map ' + c[0], fits508: c[0] !== 'on' });
            const t = said(s), hint = t.indexOf(HINT) >= 0 && s.keys.indexOf('bmwMapSeen') >= 0;
            if (t.indexOf(c[2]) < 0 || t.indexOf(c[3]) < 0 || (c[2] === N) !== hint || (c[2] === N ? t.indexOf(ST) >= 0 || t.indexOf('BMW') >= 0 : t.indexOf(N) >= 0 || t.indexOf('BMW') < 0)) bad.push(c[0] + ': ' + J(t.slice(0, 14)));
        } finally { w.page.mapPage = M; }
    }
    ok(!bad.length, T + ': the map on for the cluster: «' + N + '», its line, its picture, the hint; off, unknown, a page_map.js without clusterMap() or one that throws: «' + ST + '», «' + FT + '», the word BMW, no hint', bad.join(' | '));
    // 4. the galleries: 15 cards from the main screen, 15 for a mode, 16 for HYBRID («the same», six in a row); the name
    // there; the HUD's as before
    w = await oneWorld(T + ' galleries', { lang, map: OFF, values: { c_hudLayout: 'track', c_byMode: true, c_inHybrid: 'off' } });
    eng(w, 'cluster').phevSeen = true;
    s = await pressKey(w, await frame(w), 'gallery:cluster');
    checkFrame(s, { view: 'gallery_cluster', state: 'BMW with the map' });
    const g1 = looks(s), named = s.label(s.keys.indexOf('look:off')) === N && s.images.length === 15;
    s = await open(w, 'p1');
    checkFrame(s, { view: 'p1', state: 'BMW with the map in HYBRID' });
    const cell = s.label(s.keys.indexOf('mode:inHybrid')).indexOf(N) >= 0;
    s = await pressKey(w, s, 'mode:inHybrid');
    checkFrame(s, { view: 'gallery_mode', state: 'BMW with the map' });
    const g2 = looks(s), n2 = s.targets.length;
    // six in a row: the cards apart, all inside the page, in the controller's order from left to right and down; every
    // name whole (the cut check of checkFrame) and in its card
    const cards = s.targets.filter((t) => /^look:/.test(t.key)), row = [6, 6, 4].map((n, i, a) => cards.slice(a.slice(0, i).reduce((q, z) => q + z, 0), a.slice(0, i).reduce((q, z) => q + z, 0) + n));
    const six = cards.length === 16 && row.every((r) => r.every((t, i) => t.y === r[0].y && (!i || t.x >= r[i - 1].x + r[i - 1].w + 8))) && row[1][0].y >= row[0][0].y + row[0][0].h && row[2][0].y >= row[1][0].y + row[1][0].h &&
        cards.every((t) => t.x >= 16 && t.x + t.w <= 1584 && t.y + t.h <= 516);
    s = await pressKey(w, s, 'look:vector');
    const last9 = w.store.get('c_inHybrid');
    s = await pressKey(w, s, 'mode:inHybrid');
    s = await pressKey(w, s, 'look:same');
    s = await pressKey(w, s, 'mode:inSport');
    const g3 = looks(s);
    s = await pressKey(w, s, 'look:off');
    const sport = w.store.get('c_inSport') === 'off' && w.store.get('c_hudLayout') === 'track' && w.store.get('c_on') === true;
    s = await pressKey(w, await goMain(w), 'gallery:hud');
    const g4 = looks(s);
    ok(J(g1) === J(RING) && named && cell && J(g2) === J(['same'].concat(RING)) && n2 === 17 && six && last9 === 'vector' && RING.length === 15 && J(g3) === J(RING) && sport && g4.length === 13 && g4.indexOf('off') < 0,
        T + ': the gallery has 15 cards, BMW\'s first with its picture; a mode\'s 15, HYBRID\'s 16 («the same» first), six in a row, none lost, the last can be picked; the pick for SPORT writes c_inSport alone; the HUD\'s gallery its 13, without it', J([g1.slice(0, 3), named, cell, g2.length, n2, six, last9, g3.length, sport, g4.length]));
    // 5. picked from the gallery with the switch off: on; switched off with it chosen: no promise of a theme
    w = await oneWorld(T + ' switch', { lang, map: OFF, values: { c_hudLayout: 'track', c_on: false } });
    s = await pressKey(w, await frame(w), 'gallery:cluster');
    s = await pressKey(w, s, 'look:off');
    const on = [w.store.get('c_on'), w.store.get('c_hudLayout'), s.keys.indexOf('next:cluster') >= 0];
    s = await pressKey(w, s, 'on:cluster');
    checkFrame(s, { view: 'main', state: 'BMW chosen, switched off' });
    ok(J(on) === J([true, 'off', true]) && w.store.get('c_on') === false && w.store.get('c_hudLayout') === 'off' && !s.has(/Включите, чтобы показать тему|Turn on to show a theme/) && said(s).indexOf(N) >= 0,
        T + ': picked with the switch off: the switch on; switched off with it chosen: what shows, no «turn on to show a theme»', J([on, w.store.get('c_on'), said(s).slice(0, 12)]));
    // 6. the choice outlives checks.json, wiped or broken (the old migration took "off" for the switch)
    const lost = [];
    for (const f of [undefined, '{"on', '[1,2]', 'null']) {
        w = await oneWorld(T + ' checks ' + f, { lang, files: f === undefined ? {} : { 'panel/checks.json': f }, values: { c_hudLayout: 'off', c_byMode: false } });
        await frame(w);
        if (w.store.get('c_hudLayout') !== 'off' || w.store.get('c_on') !== true || !checksFile(w)) lost.push(String(f) + ': ' + w.store.get('c_hudLayout') + ' ' + w.store.get('c_on') + ' ' + J(checksFile(w)));
    }
    ok(!lost.length, T + ': chosen, it survives a checks.json that is gone, torn or no object: the choice and the switch as they were', lost.join(' | '));
    dispose(w);
}

/** The lines the page has for a theme that did not open and for BMW's warnings; «О приложении» with the worst of them. */
async function oneAppLines(lang) {
    const R = lang === 'ru', T = lang + ' 0.38 lines', J = JSON.stringify, S = require(path.join(SHARED, 'page_style.js')).C;
    const col = (k) => String(S[k]).toLowerCase();
    const FB = R ? 'Track вместо «Ribbon»: тема не открылась' : 'Track instead of Ribbon: the theme did not open';
    const RED = R ? 'Предупреждения BMW в темах выключены: под темой их не видно' : 'BMW\'s warnings are off in the themes: they are not seen under a theme';
    // the theme drawn instead (hud.js fallback)
    let w = await oneWorld(T + ' fallback', { lang });
    await clock.tick(1100);
    eng(w, 'cluster').fallback = { from: 'ribbon', to: 'track', why: 'layouts/ribbon.json is not valid JSON (x)' };
    let s = await frame(w);
    checkFrame(s, { view: 'main', state: 'another theme drawn', fits508: true });
    const line = statusOf(s), tone = colourOf(s, FB);
    s = await open(w, 'about');
    checkFrame(s, { view: 'about', state: 'another theme drawn' });
    ok(line === FB && tone === col('amber') && s.has(R ? /^Приборы: Track вместо «Ribbon» — файл темы повреждён$/ : /^Cluster: Track instead of Ribbon, /),
        T + ': a theme that did not open: «' + FB + '» in amber, «О приложении» says why in a few words', J([line, tone, s.all.filter((x) => /Ribbon/.test(x))]));
    // both at once: parked the theme that did not open first, on the road BMW's warnings off (a stand-in never goes by itself)
    const both = [];
    for (const id of ['cluster', 'hud']) {
        w = await oneWorld(T + ' fallback, warnings off', { lang, values: { c_bmwAlerts: false } });
        await clock.tick(1100);
        eng(w, id).fallback = { from: id === 'hud' ? 'cruise' : 'ribbon', to: id === 'hud' ? 'daily' : 'track', why: 'x' };
        const still = statusOf(await frame(w));
        w.engines.forEach((e) => { e.hud.demo.real.live.stage = 'D'; });
        const road = await frame(w);
        both.push([/вместо|instead/.test(still), statusOf(road) === RED, colourOf(road, RED) === col('red')]);
    }
    ok(J(both) === '[[true,true,true],[true,true,true]]', T + ': a theme that did not open, on either display, with BMW\'s warnings off: on the road the red line, not the stand-in\'s', J(both));
    // BMW's warnings off in the themes: red, a press opens their switch; on the road before «Что нового»; under BMW's own cluster nothing
    w = await oneWorld(T + ' warnings off', { lang, values: { c_bmwAlerts: false } });
    await clock.tick(1100);
    s = await frame(w);
    checkFrame(s, { view: 'main', state: 'BMW warnings off', fits508: true });
    const red = [statusOf(s), colourOf(s, RED)];
    s = await pressKey(w, s, 'alertsOff');
    const opened = s.has(R ? /Предупреждения BMW внутри темы/ : /BMW's warnings inside the theme|BMW warnings/);
    const armed = { files: Object.assign({}, NEWS_PRIOR), newsArmed: true };
    w = await oneWorld(T + ' warnings off, news', Object.assign({ lang, values: { c_bmwAlerts: false } }, armed));
    await clock.tick(1100);
    const parkedLine = statusOf(await frame(w));
    w.engines.forEach((e) => { e.hud.demo.real.live.stage = 'D'; });
    const roadLine = statusOf(await frame(w));
    w = await oneWorld(T + ' warnings off, BMW', { lang, values: { c_bmwAlerts: false, c_hudLayout: 'off' } });
    await clock.tick(1100);
    const own = statusOf(await frame(w));
    ok(red[0] === RED && red[1] === col('red') && opened && /Обновлено до|Updated to/.test(parkedLine) && roadLine === RED && own !== RED,
        T + ': BMW\'s warnings off in the themes: «' + RED + '» in red, a press opens their switch; on the road before «Что нового»; not under BMW\'s own cluster', J([red, opened, parkedLine, roadLine, own]));
    // «О приложении»: the map engine by the Store's word, BMW's last warning in each state; the most it can hold fits
    const bad = [];
    const upd = (row) => ({ status(cb, id) { cb(id ? null : row, !!row && !id); }, want() {}, can: () => ({ ok: false, why: 'noUpdater' }), close() {} });
    const HERE = { map: MW({ hud: 0, hud_why: 'off' }) }, ABSENT = { map: null, installed: false }, NOENG = R ? /^Движок карты: не установлен — обновите приложение в Store$/ : /^Map engine: not installed, update the app in the Store$/;
    const cases = [
        ['none', null, { installed: '0.20.0' }, R ? [/^Движок карты: Maps on cluster 0\.20\.0, в Store/, /^Предупреждение BMW: ещё не приходило$/, /^Проверка: двигатель работает, рычаг в P, откройте дверь$/] : [/^Map engine: Maps on cluster 0\.20\.0, in the/, /^BMW's warning: none has come yet$/, /^To test: engine on, lever in P, open a door$/]],
        ['came', { at: Date.now() - 3600000, kind: 'cc', n: 40, theme: 'track', shown: true }, null, R ? [/^Движок карты: Maps on cluster, в Store/, /^Предупреждение BMW: пришло .*\d\d:\d\d, тема Track$/] : [/^Map engine: Maps on cluster, in the/, /^BMW's warning: came .*\d\d:\d\d, theme Track$/], HERE],
        ['no engine', null, { installed: null }, [NOENG]],
        // the Store silent: by the page's own look, as the main line has it
        ['no engine, the Store silent', null, null, [NOENG], ABSENT],
        ['the most', null, { installed: '0.20.0' }, [new RegExp('^' + RED.slice(0, 30))]],
    ];
    for (const c of cases) {
        w = await oneWorld(T + ' about ' + c[0], Object.assign({ lang }, c[4], { values: { c_bmwAlerts: c[0] !== 'the most' }, sig: c[0] === 'the most' ? fakeSigProbe({ ns: { Light: 'hung', VSM: 'ok' } }).sig : null }));
        eng(w, 'cluster').alerts.last = c[1];
        w.page.updater = upd(c[2]);
        if (c[0] === 'the most') {
            eng(w, 'cluster').fallback = { from: 'retro80s', to: 'minimal', why: 'widget 3 (tacho): needs "size"' };
            eng(w, 'hud').fallback = { from: 'shiftonly', to: 'minimal', why: 'atlas' };
        }
        s = await open(w, 'about');
        checkFrame(s, { view: 'about', state: '0.38 ' + c[0] });
        const low = Math.max.apply(null, s.texts.filter((t) => !t.frame && t.x >= 290 && t.x < 900).map((t) => t.y));
        if (c[0] === 'came' && s.has(R ? /^Проверка: / : /^To test: /)) bad.push('came: how to test it still said');
        const eline = s.texts.find((t) => NOENG.test(t.s));
        if (/^no engine/.test(c[0]) && (!eline || String(eline.color).toLowerCase() !== col('amber'))) bad.push(c[0] + ': not in amber');
        c[3].forEach((re) => { if (!s.has(re)) bad.push(c[0] + ': no ' + re + ' (' + clip(s.all.join(' / '), 260) + ')'); });
        if (low > s.bottom - 6 || w.page.cuts) bad.push(c[0] + ': down to ' + low + ' of ' + s.bottom + ', ' + w.page.cuts + ' cut');
    }
    ok(!bad.length, T + ': «О приложении»: the map engine (its version, without the Store, not installed), BMW\'s last warning (none and how to test it, when and in which theme), with every fault at once still on the page', bad.join(' | '));
    dispose(w);
}

/**
 * The map's card while the HUD map is on and not there (page_map.js cardLine): under a theme without the map in it the
 * HUD's reason stands beside the theme's words (but for a route waited for: no fault, and no room), with the cluster off
 * it stands alone, never the theme's words or «off in the engine»; a fault in amber, no map from the phone and an engine
 * that does not say in grey. Every reason fits the card.
 */
async function hudFaults(lang) {
    const R = lang === 'ru', T = lang + ' 0.38 the HUD map\'s fault', J = JSON.stringify, PTX = require(path.join(SHARED, 'page_text.js')), S = require(path.join(SHARED, 'page_style.js')).C;
    const OFF = R ? 'в темах выключена: видна с приборами BMW' : 'off in the themes: it shows with BMW\'s cluster', NOWIN = R ? 'в теме Drag нет окна для карты' : 'the Drag theme has no window for the map';
    const ON = R ? 'на HUD: ' : 'on the HUD: ', NOPHONE = R ? 'нет карты от телефона: включите навигацию в CarPlay' : 'no map from the phone: start the navigation in CarPlay';
    const bad = [];
    let n = 0;
    const card = async (name, values, W, want, tone) => {
        n++;
        const w = await oneWorld(T + ' ' + name, { lang, map: W, values });
        let s = await frame(w);
        checkFrame(s, { view: 'main', state: 'the map\'s card, ' + name, fits508: true });
        const c = colourOf(s, want);
        if (c !== String(S[tone]).toLowerCase()) bad.push(name + ': ' + J([want, tone, c, said(s).filter((x) => /HUD|движок|движке|карт|map/i.test(x))]));
        s = await open(w, 'map');
        checkFrame(s, { view: 'map', state: 'the map\'s card, ' + name });
        if (s.joined.indexOf(want) < 0) bad.push(name + ', «Карта»: ' + clip(s.joined, 200));
        dispose(w);
    };
    const WHY = Object.keys(PTX.HUD_WHY).filter((k) => ['', 'off', 'stream_lost'].indexOf(k) < 0);
    for (const y of WHY) {
        const grey = ['no_route', 'route_wait', 'route_soon', 'no_phone_stream', 'shared'].indexOf(y) >= 0, o = { hosted: 0, hud_why: y, hud_state: 'idle', hud_others: y === 'shared' ? 'Cat Clusters' : '' };
        const said1 = PTX.hudWhy(y === 'shared' ? '' : y), more = /route/.test(y) ? '' : ' · ' + ON + said1;
        await card('for BMW\'s cluster only, ' + y, { c_hudLayout: 'track', c_mapInTheme: false }, MW(o), OFF + more, grey ? 'dim' : 'amber');
        await card('no window, ' + y, { c_hudLayout: 'drag', c_mapInTheme: true }, MW(o), NOWIN + more, grey ? 'dim' : 'amber');
        if (grey) continue;                 // (a route waited for with the cluster off: green since 0.34; shared: up)
        for (const th of ['track', 'drag']) await card('the cluster off, ' + th + ', ' + y, { c_hudLayout: th, c_mapInTheme: true }, MW(Object.assign({}, o, { state: 'off', cluster: 0 })), ON + said1, 'amber');
    }
    // an engine without hud_why: no map from the phone is that, in grey; else that a picture is waited for; never the theme's words
    const UP = (o) => { const W = MW(Object.assign({ state: 'off', hosted: 0, cluster: 0 }, o)); delete W.hud_why; return W; };
    for (const th of ['track', 'drag']) {
        await card('the cluster off, ' + th + ', an engine that does not say', { c_hudLayout: th, c_mapInTheme: true }, UP({ hud_state: 'idle' }), NOPHONE, 'dim');
        await card('the cluster off, ' + th + ', its HUD off', { c_hudLayout: th, c_mapInTheme: true }, UP({ hud_state: 'off' }), ON + PTX.hudWhy('no_picture'), 'dim');
    }
    ok(!bad.length, T + ': ' + n + ' states: beside the words of a theme without the map, alone with the cluster off; a fault in amber, the rest in grey', bad.slice(0, 6).join(' | '));
}

/** The cameras while BMW's own cluster is up, where nothing of ours shows: «nowhere» in amber unless the HUD has them. */
async function camsNowhere(lang) {
    const R = lang === 'ru', T = lang + ' 0.38 the cameras', J = JSON.stringify;
    const CARD = R ? 'вкл. · негде показать: стоят приборы BMW' : 'on · nowhere to show: BMW\'s own cluster is up', HEAD = R ? 'Вкл., но показать негде' : 'On, but nowhere to show';
    const bad = [];
    const cases = [
        ['the cluster only', { c_hudLayout: 'off', camsWhere: 'cluster' }, null, true], ['the cluster only, the themes off', { c_on: false, camsWhere: 'cluster' }, null, true],
        ['both, the HUD off', { c_hudLayout: 'off', h_on: false, camsWhere: 'both' }, null, true], ['both, on the HUD', { c_hudLayout: 'off', camsWhere: 'both' }, { r: 'own', name: 'Daily' }, false],
        ['both, the map\'s HUD coming', { c_hudLayout: 'off', camsWhere: 'both' }, { r: 'none', why: 'smart' }, false], ['a theme, the cluster only', { c_hudLayout: 'track', camsWhere: 'cluster' }, null, false],
        ['the car off', { c_hudLayout: 'track', h_on: false, camsWhere: 'both' }, null, false, (h) => { h.activeName = 'off'; h.vehHeld = true; }],
    ];
    for (const c of cases) {
        const w = await oneWorld(T + ' ' + c[0], { lang, map: MW({ hosted: 0, hud: 0, hud_why: 'off' }), values: c[1] });
        if (c[2]) w.cams.show.route = () => c[2];
        await clock.tick(1100);
        if (c[4]) c[4](eng(w, 'cluster'));
        let s = await frame(w);
        checkFrame(s, { view: 'main', state: 'cameras, ' + c[0] });
        const line = camsCard(s, w);
        s = await open(w, 'cams');
        checkFrame(s, { view: 'cams', state: 'cameras, ' + c[0] });
        const head = colourOf(s, HEAD);
        if (!line || (c[3] ? line.text !== CARD || String(line.color).toLowerCase() !== CAMS_TONE.amber || head !== CAMS_TONE.amber : line.text === CARD || head !== null)) bad.push(c[0] + ': ' + J([line, head]));
        dispose(w);
    }
    ok(!bad.length, T + ': BMW\'s own cluster up and none on the HUD: «' + CARD + '» in amber, «Камеры» says so too; on the HUD, the map\'s HUD coming, a theme up, the car off: as before', bad.join(' | '));
}

/**
 * The two one-time cards (page_status.js): the old map app is spoken of only when all four are known and so (the map has
 * shown in this version, the engine answers, the Store lists the old app, patchd says own settings are off). Taken off
 * first, it makes the Store offer to take the engine along, with CarPlay's patch: so each unknown is a silence here.
 */
async function oneAppCards() {
    const T = '0.38 the two cards', J = JSON.stringify, VER = APP_JSON.version, OLD = 'robertn_waze_cluster';
    const mono = () => { const t = process.hrtime(); return t[0] * 1000 + t[1] / 1e6; };
    const REMOVE = /Удалить|Уберите|больше не нужно|Remove|not needed/;
    const upd = (o) => Object.assign({ asked: [], row: { installed: '0.8.0', busy: null, queued: false, alone: [] }, known: true,
        status(cb, id) { this.asked.push(id || 'waze-on-cluster'); if (this.mute) return; if (id === OLD) cb(this.known ? this.row : null, this.known); else cb({ installed: '0.20.0' }, true); },
        want() {}, can: () => ({ ok: false, why: 'noUpdater' }), close() {} }, o);
    /** All four known and so, but what o changes: st the status, own patchd's own_settings, psOld its age, u the updater. */
    const world = async (name, o) => {
        o = o || {};
        const w = await oneWorld(T + ' ' + name, Object.assign({ map: o.st === null ? null : MW(Object.assign({ hud: 0, hud_why: 'off' }, o.st)), ps: o.own === null ? null : MPS({ own_settings: o.own === undefined ? false : o.own }) }, o));
        if (w.woc.ps) w.woc.psAt = mono() - (o.psOld || 0);
        w.u = w.page.updater = o.u === undefined ? upd() : o.u;
        if (o.pre) o.pre(w);
        w.look = async () => { await frame(w); return frame(w); };
        return w;
    };
    const vis = (w, v) => w.visFns.forEach((f) => f('MAIN', v));
    // C1 all four: the card, the Store asked once, by the old app's id; its question; the car moves off: both gone
    let w = await world('all'), s = await w.look();
    checkFrame(s, { view: 'main', state: 'card: the old map app', fits508: true });
    mainChecks(w, s, 'card: the old map app');
    const first = statusOf(s), asked = w.u.asked.slice(), shownKept = (checksFile(w) || {}).mapShown;
    s = await pressKey(w, s, 'task');
    checkFrame(s, { view: 'main', state: 'card: the old map app (asked)' });
    // what goes with it is named before where to remove it (the settings only it has)
    const at = (re) => s.joined.search(re);
    const q = at(/Только в старом приложении: настройки Android Auto, свои настройки водителей/) >= 0 && at(/уберите его: Store › «Приложения»/) > at(/Android Auto/) && !s.has(/Все его настройки/) && s.keys.indexOf('confirm:yes') >= 0;
    w.engines.forEach((e) => { e.hud.demo.real.live.stage = 'D'; });
    s = await w.look();
    const moved = !w.page.confirm && !s.all.some((t) => REMOVE.test(t));
    w.engines.forEach((e) => { e.hud.demo.real.live.stage = 'P'; });
    s = await pressKey(w, await frame(w), 'task');
    const again = !!w.page.confirm, hud = eng(w, 'cluster'), playing = hud.demoPlaying;
    hud.demoPlaying = () => true;
    s = await w.look();
    const demo = again && !w.page.confirm && !s.all.some((t) => REMOVE.test(t));
    hud.demoPlaying = playing;
    s = await frame(w);
    ok(/^Старое приложение карты больше не нужно/.test(first) && J(asked) === J([OLD]) && shownKept === VER && q && moved && demo && REMOVE.test(statusOf(s)),
        T + ' C1: all four known and so: «Старое приложение карты больше не нужно», in its question what goes with it, then where to remove it; the lever out of P, or a demo, closes both', J([first, asked, shownKept, q, moved, demo, statusOf(s)]));
    // C2 «Понятно»: away till the screen comes up again; «Позже»: 7 days
    s = await pressKey(w, s, 'task'); s = await pressKey(w, s, 'confirm:yes'); s = await w.look();
    const ack = !REMOVE.test(statusOf(s)) && (checksFile(w) || {}).oldApp === undefined;
    vis(w, false); await clock.tick(5000); vis(w, true); w.woc.psAt = mono();
    s = await w.look();
    const back2 = REMOVE.test(statusOf(s));
    s = await pressKey(w, s, 'task'); s = await pressKey(w, s, 'confirm:no'); s = await w.look();
    const later = String((checksFile(w) || {}).oldApp), away = !REMOVE.test(statusOf(s));
    const days = [];
    for (const d of [6.9, 7.1]) { w = await world('later ' + d, { checks: { oldApp: 'later:' + new Date(Date.now() - d * 86400000).toISOString() } }); days.push(REMOVE.test(statusOf(await w.look()))); }
    ok(ack && back2 && /^later:\d{4}-/.test(later) && away && J(days) === '[false,true]', T + ' C2: «Понятно» till the next opening, nothing written; «Позже» writes oldApp later:<time>, back after 7 days', J([ack, back2, later, away, days]));
    // C3 each of the four not known, or not so: not a word of removing anything, on any part of the page
    const cases = {
        'the map not shown yet': { st: { state: 'idle' } }, 'shown in an older version only': { st: { state: 'idle' }, checks: { mapShown: '0.37.0' } }, 'the HUD map of an engine that does not say how it does': { st: { cluster: 0, hosted: 0, hud: 1, hud_why: '?' } },
        'the engine silent': { st: null, checks: { mapShown: VER } }, 'the engine in error': { st: { state: 'error' }, checks: { mapShown: VER } },
        'patchd silent': { own: null }, 'patchd without the field': { ps: MPS({ own_settings: undefined }) }, 'patchd heard long ago': { psOld: 400000 },
        'the Store silent': { u: upd({ mute: true }) }, 'the Store does not know': { u: upd({ known: false }) }, 'no Store link': { u: null }, 'the Store link throws': { u: { status() { throw new Error('test'); }, close() {}, want() {}, can: () => ({ ok: false }) } },
        'the Store would take the engine along': { u: upd({ row: { installed: '0.8.0', busy: null, queued: false, alone: ['waze-on-cluster'] } }) },
        'the Store at work on it': { u: upd({ row: { installed: '0.8.0', busy: 'remove', queued: false, alone: [] } }) }, 'waiting there': { u: upd({ row: { installed: '0.8.0', busy: null, queued: true, alone: [] } }) },
        'not parked': { lever: 'D' }, 'the lever not known': { lever: null }, 'gone before': { checks: { oldApp: 'gone' } },
        'not installed': { u: upd({ row: { installed: null } }) }, 'no such row': { u: upd({ row: null }) },
    };
    const bad = [];
    for (const k of Object.keys(cases)) {
        w = await world(k, cases[k]);
        s = await w.look();
        const word = s.all.filter((t) => REMOVE.test(t)), kept = (checksFile(w) || {}).oldApp, want = /^(gone before|not installed|no such row)$/.test(k) ? 'gone' : undefined;
        if (word.length || kept !== want) bad.push(k + ': ' + J([word, kept]));
    }
    ok(!bad.length, T + ' C3: any of the four unknown or not so (' + Object.keys(cases).length + ' states): never a word of removing it; gone from the Store\'s list: oldApp "gone", for good', bad.join(' | '));
    // C4 a driver's own settings on: first that, nothing of removing; and nothing else of the page speaks of removing the old app
    w = await world('own', { own: true }); s = await w.look();
    checkFrame(s, { view: 'main', state: 'card: own settings first', fits508: true });
    const own = statusOf(s), quiet = !s.all.some((t) => REMOVE.test(t));
    s = await pressKey(w, s, 'task');
    checkFrame(s, { view: 'main', state: 'card: own settings first (asked)' });
    const quiet2 = !s.all.some((t) => REMOVE.test(t)) && s.has(/Пока они включены, карту отсюда не настроить/);
    const loud = [];
    for (const v of ['news', 'map', 'mapMore', 'about']) { w = await world('quiet ' + v); s = await open(w, v); if (s.all.some((t) => REMOVE.test(t))) loud.push(v); }
    ok(/^Сначала выключите в старом приложении «Свои настройки для этого водителя»/.test(own) && quiet && quiet2 && !loud.length,
        T + ' C4: own settings on: only the card to switch them off first; «Что нового», «Карта», «Карта › Ещё» and «О приложении» never speak of removing the old app', J([own, quiet, quiet2, loud]));
    // C5 after the F40 question, one at a time; then COMFORT once, «Да» writes c_inComfort alone, «Нет» nothing
    w = await world('f40', { checks: { f40Asked: undefined, f40EngineAsked: undefined }, values: { tankLitres: 65, engineNm: 500, engineKw: 285, c_badge: 'none', c_byMode: true } }); s = await w.look();
    const one = [/M135i/.test(statusOf(s)), w.page.status.tasks().length];
    const comfort = async (name, o) => { const x = await world('comfort ' + name, Object.assign({ u: upd({ row: null }) }, o, { values: Object.assign({ c_byMode: true }, o && o.values) })); return { w: x, s: await x.look() }; };
    let c = await comfort('yes');
    checkFrame(c.s, { view: 'main', state: 'card: COMFORT', fits508: true });
    const cq = statusOf(c.s), before = Object.assign({}, c.w.store.values);
    c.s = await pressKey(c.w, c.s, 'task');
    checkFrame(c.s, { view: 'main', state: 'card: COMFORT (asked)' });
    const CAM = /Предупреждений о камерах в COMFORT тогда не будет/, cqs = c.s.has(/В SPORT останется Track/) && !c.s.has(CAM);
    const cams = [];
    for (const v of [{ camsWhere: 'cluster' }, { camsWhere: 'hud' }, { camsWhere: 'cluster', camsOn: false }]) {
        const x = await comfort('cameras ' + J(v), { values: v }), s2 = await pressKey(x.w, x.s, 'task');
        checkFrame(s2, { view: 'main', state: 'card: COMFORT (asked), ' + J(v) });
        cams.push(s2.has(CAM));
    }
    c.s = await pressKey(c.w, c.s, 'confirm:yes'); c.s = await c.w.look();
    const yes = [storeDiff(before, c.w.store.values).join(), c.w.store.get('c_inComfort'), !!(checksFile(c.w) || {}).comfortAsked, /COMFORT/.test(statusOf(c.s))];
    c = await comfort('no');
    c.s = await pressKey(c.w, c.s, 'task'); c.s = await pressKey(c.w, c.s, 'confirm:no'); c.s = await c.w.look();
    const no = [c.w.store.get('c_inComfort'), !!(checksFile(c.w) || {}).comfortAsked, /COMFORT/.test(statusOf(c.s))];
    const never = [];
    const NOT = { 'the themes not by mode': { values: { c_byMode: false } }, 'COMFORT is BMW already': { values: { c_inComfort: 'off' } }, 'asked before': { checks: { comfortAsked: '2026-12-20T00:00:00.000Z' } }, 'the map off for the cluster': { st: { cluster: 0, hosted: 0, hud: 1, hud_why: '' } }, 'not parked': { lever: 'D' }, 'the map not shown': { st: { state: 'idle' } } };
    for (const k of Object.keys(NOT)) { c = await comfort(k, NOT[k]); if (/COMFORT/.test(statusOf(c.s))) never.push(k); }
    ok(J(one) === '[true,1]' && /^В COMFORT показывать BMW с картой\?/.test(cq) && cqs && J(cams) === '[true,false,false]' && J(yes) === J(['c_inComfort', 'off', true, false]) && J(no) === J(['track', true, false]) && !never.length,
        T + ' C5: the F40 question first, one card at a time; «В COMFORT показывать BMW с картой?» once: «Да» sets c_inComfort alone, «Нет» nothing; never without its conditions; the cameras shown on the cluster alone: that COMFORT has none then', J([one, cq, cqs, cams, yes, no, never]));
    // C7 main.js's watch while the page is closed (MapSeen): the version into the file as it is, once; never a HUD map not
    // confirmed; a file that is not there (a new install), or is no JSON, is left as it is
    const MapSeen = require(path.join(SHARED, 'page_status.js')).MapSeen, ms = [];
    const seenBy = (body, st) => {
        const d = fs.mkdtempSync(path.join(TMP, 'data', 'seen')), f = path.join(d, 'panel', 'checks.json');
        fs.mkdirSync(path.join(d, 'panel'));
        if (body !== null) { fs.writeFileSync(f, body); fs.utimesSync(f, 1, 1); }
        const m = new MapSeen({ dataDir: d, version: VER, log: null }), r = [].concat(st).map((x) => m.see(x)).pop();
        let now = null, wrote = null;
        try { now = fs.readFileSync(f, 'utf8'); wrote = fs.statSync(f).mtimeMs !== 1000; } catch (e) { /* not there */ }
        return [r, now, wrote];
    };
    const up = { state: 'showing', map: { cluster: 1, hud: 0, hud_why: '' } }, unsure = { state: 'showing', map: { cluster: 0, hud: 1, hud_why: '?' } };
    ms.push(seenBy('{"tankAsked":"x","mapShown":"0.37.0"}', [null, unsure, up]), seenBy(J({ mapShown: VER }), up), seenBy('{}', [unsure, { state: 'idle', map: { cluster: 1 } }]), seenBy(null, up), seenBy('{"a', up));
    ok(ms[0][0] === true && J(JSON.parse(ms[0][1])) === J({ tankAsked: 'x', mapShown: VER }) && J(ms.slice(1)) === J([[true, J({ mapShown: VER }), false], [false, '{}', false], [true, null, null], [true, '{"a', false]]),
        T + ' C7: main.js\'s watch with the page closed: mapShown written once a version, the rest of checks.json as it was; not for a HUD map not confirmed; no file, a torn one: left alone', J(ms));
    // C6 «Карта › Ещё»: what the old app alone can do is named while it may be there, not once it is gone
    const aa = [];
    for (const o of [undefined, 'gone']) { w = await world('android ' + o, { checks: o ? { oldApp: o } : {}, kmh: 0 }); s = await open(w, 'mapMore'); aa.push(s.has(/Android Auto и свои настройки водителей — в «Картах на приборах»/)); }
    for (const there of [true, null, false]) { w = await world('android, the Store: ' + there, { kmh: 0, u: upd({ oldThere: () => there }) }); s = await open(w, 'mapMore'); aa.push(s.has(/Android Auto и свои настройки водителей — в «Картах на приборах»/)); }
    ok(J(aa) === '[true,false,true,true,false]', T + ' C6: «Карта › Ещё» names the old app for Android Auto and the drivers\' own settings, no more once it is gone, nor where the Store does not have it', J(aa));
    dispose(w);
}

/**
 * «Карта»'s two rows (page_map.js, 3.3): every value of the engine's switch for the cluster, our mapInTheme and the HUD,
 * each link: what the row says, what a press may do, the exact lines sent, and that neither row changes the other's display.
 */
async function mapRows() {
    const T = '0.38 «Карта»\'s rows', J = JSON.stringify;
    const LAB = { all: 'Везде', bmw: 'Только с приборами BMW', none: 'Нет' };
    const drop = (o, k) => { const r = Object.assign({}, o); delete r[k]; return r; };
    const pair = (c, h) => ['ctl {"cmd":"cluster","on":"' + c + '"}', 'ctl {"cmd":"hud","on":"' + h + '"}', 'patch {"cmd":"cluster","on":' + c + '}', 'patch {"cmd":"hud","on":' + h + '}'];
    const after = (s, x) => s.all[s.all.indexOf(x) + 1];
    const bad = []; let states = 0, presses = 0;
    for (const link of ['ok', 'own', 'busy', 'nopatch']) for (const c of [1, 0, null]) for (const t of [true, false]) for (const h of [1, 0, null]) {
        if (link !== 'ok' && t && c !== 1) continue;                       // our own setting shows only with the map on for the cluster
        const at = J([link, c, t, h]);
        const mk = async () => {
            let W = MW({ hosted: c === 1 && t ? 1 : 0, cluster: c, hud: h });
            if (c === null) W = drop(W, 'cluster');
            if (h === null) W = drop(W, 'hud');
            const w = await makeWorld({ name: T + ' ' + at, lang: 'ru', hud: '480x240', values: { c_mapInTheme: t, c_hudLayout: 'track', c_byMode: false } });
            mapState(w, { W, ps: link === 'nopatch' ? null : MPS(link === 'own' ? { own_settings: true } : {}), busy: link === 'busy' });
            return w;
        };
        states++;
        let w = await mk(), s = await open(w, 'map');
        checkFrame(s, { view: 'map', state: 'rows ' + at });
        const now = c === null ? '–' : LAB[c === 0 ? 'none' : t ? 'all' : 'bmw'], can = link === 'ok' && c !== null && h !== null, click = c === 1 || (c === 0 && can);
        if (after(s, 'Показывать на приборах') !== now) bad.push(at + ' says ' + after(s, 'Показывать на приборах'));
        if ((s.keys.indexOf('set:mapCluster') >= 0) !== click || (s.keys.indexOf('set:mapHud') >= 0) !== can) bad.push(at + ' takes a press: ' + s.keys.filter((k) => /^set:map/.test(k)).join(' '));
        // a «–» says why, once: under the cluster's row, else under the HUD's
        const NS = 'состояние неизвестно', yOf = (x) => { const e = s.texts.find((q) => !q.frame && q.s === x); return e ? e.y : -1; };
        const says = s.all.filter((x) => x === NS).length, under = c === null || c === 0 ? 'Показывать на приборах' : 'Показывать на HUD';
        const unsaid = c === null || h === null, elsewhere = link !== 'ok' && c === 0;       // (off and no link: the link's words stand under the first row)
        if (unsaid ? says !== 1 || yOf(NS) <= yOf(elsewhere ? 'Показывать на HUD' : under) || (!elsewhere && under !== 'Показывать на HUD' && yOf(NS) >= yOf('Показывать на HUD')) : says) bad.push(at + ' why «–»: ' + J([says, yOf(NS)]));
        if (!click) continue;
        for (const o of can ? ['all', 'bmw', 'none'] : ['all', 'bmw']) {
            presses++;
            w = await mk(); s = await pressKey(w, await open(w, 'map'), 'set:mapCluster');
            const opts = s.keys.filter((k) => /^pick:(all|bmw|none)$/.test(k)).length;
            const n = w.mapSent.length;
            s = await pressKey(w, s, 'pick:' + o);
            const sent = w.mapSent.slice(n), want = o === 'none' ? (c === 0 ? [] : pair(0, h)) : c === 0 ? pair(1, h) : [];
            const tNow = w.store.get('c_mapInTheme');
            if (opts !== (can ? 3 : 2) || J(sent) !== J(want) || tNow !== (o === 'none' ? t : o === 'all') || after(s, 'Показывать на приборах') !== LAB[o])
                bad.push(at + ' ' + o + ': ' + J([opts, sent, tNow, after(s, 'Показывать на приборах')]));
        }
        if (!can) continue;
        presses++;
        w = await mk(); s = await open(w, 'map');
        const n = w.mapSent.length;
        s = await pressKey(w, s, 'set:mapHud');
        if (J(w.mapSent.slice(n)) !== J(pair(c, 1 - h)) || w.store.get('c_mapInTheme') !== t) bad.push(at + ' HUD: ' + J(w.mapSent.slice(n)));
    }
    ok(!bad.length, T + ' R1: ' + states + ' states (on, off, not known, each link), ' + presses + ' presses: what each says and sends, the other display as it is, nothing while one is not known', bad.slice(0, 6).join(' | '));
    // refused by the link: our own setting stays, the reason under the row; the list open while the HUD goes unknown: nothing sent
    let w = await makeWorld({ name: T + ' refused', lang: 'ru', values: { c_mapInTheme: false, c_hudLayout: 'track', c_byMode: false } });
    mapState(w, { W: MW({ cluster: 0, hosted: 0 }), ps: MPS() });
    let s = await pressKey(w, await open(w, 'map'), 'set:mapCluster');
    w.woc.show = () => false;
    s = await pressKey(w, s, 'pick:all');
    checkFrame(s, { view: 'map', state: 'rows refused' });
    const refused = w.store.get('c_mapInTheme') === false && s.has(/^нет связи с движком карты$/);
    w = await makeWorld({ name: T + ' gone', lang: 'ru', values: { c_mapInTheme: true, c_hudLayout: 'track', c_byMode: false } });
    mapState(w, { W: MW(), ps: MPS() });
    s = await pressKey(w, await open(w, 'map'), 'set:mapCluster');
    const n = w.mapSent.length;
    w.woc.ctl.st = require(path.join(SHARED, 'woc_ctl.js')).statusOf(drop(MW(), 'hud'));
    s = await pressKey(w, s, 'pick:none');
    ok(refused && w.mapSent.length === n && s.has(/^состояние неизвестно$/), T + ' R2: a press that did not go changes nothing of ours and says why under its row; the HUD\'s value gone while the list was open: nothing sent', J([refused, w.mapSent.slice(n)]));
    // the engine of upstream (its status has no hud_why, hosted, hud_reason: main.cpp's fields): no green word of the HUD, the turn card's row there
    const UP = (o) => Object.assign({ ev: 'status', state: 'showing', target: 'map', page: null, reason: '', cluster: 1, hud: 1, hud_state: 'showing', hud_width_pct: 57, hud_max_pct: 85, hud_standard_pct: 57,
        hud_x: 0, hud_y: 0, hud_room_x: 100, hud_room_y: 50, hud_keep_shown: 0, turn_card: 'top', turn_card_size_pct: 100, carplay_card: 0, hide_bmw_guidance: 0, guide_disabled: 0, upload_cap_kb_per_s: 0 }, o);
    const live = String(require(path.join(SHARED, 'page_style.js')).C.live).toLowerCase(), up = [];
    for (const lang of ['ru', 'en']) for (const o of [{}, { hosted: 1 }, { state: 'idle', hud_state: 'idle' }, { state: 'native' }, { turn_card: 'off', carplay_card: 1 }, { cluster: 0 }, { reason: 'Stream lost' }]) {
        w = await makeWorld({ name: T + ' upstream', lang, values: { c_mapInTheme: true, c_hudLayout: 'track', c_byMode: false } });
        mapState(w, { W: UP(o), ps: MPS({ carplay_restart: undefined }), kmh: 0 });
        for (const v of ['main', 'map', 'mapMore', 'mapRaw', 'cams']) {
            s = v === 'main' ? await frame(w) : await open(w, v);
            checkFrame(s, { view: v, state: 'upstream ' + J(o) });
            const green = v === 'cams' ? [] : s.texts.filter((t) => !t.frame && String(t.color).toLowerCase() === live && /HUD/.test(t.s) && !/HUD: (Daily|Ribbon)/.test(t.s) && !/^(Всё работает|Everything works)/.test(t.s)).map((t) => t.s);
            if (green.length) up.push(lang + ' ' + v + ' ' + J(o) + ': green ' + J(green));
            if (v === 'map' && !o.hosted && !('cluster' in o) && s.keys.indexOf('set:turnCard') < 0) up.push(lang + ' ' + J(o) + ': no turn card row');
            if (v === 'map' && !('hud_state' in o) && !o.reason) {
                // «Показывать на HUD» just pressed on: nothing green of the HUD before the status has it on
                const x = await makeWorld({ name: T + ' upstream, pressed', lang, values: { c_mapInTheme: true, c_hudLayout: 'track', c_byMode: false } });
                mapState(x, { W: UP(Object.assign({}, o, { hud: 0, hud_state: 'off' })), ps: MPS({ carplay_restart: undefined }), kmh: 0 });
                const y = await pressKey(x, await open(x, 'map'), 'set:mapHud');
                checkFrame(y, { view: 'map', state: 'upstream, the HUD pressed ' + J(o) });
                const st = y.texts.filter((t) => !t.frame && /^HUD: /.test(t.s));
                if (st.length !== 1 || st.some((t) => String(t.color).toLowerCase() === live) || !y.has(lang === 'ru' ? /^HUD: ждём первую картинку$/ : /^HUD: waiting for a picture$/)) up.push(lang + ' pressed ' + J(o) + ': ' + J(st.map((t) => [t.s, t.color])));
                dispose(x);
            }
            if (v === 'map' && o.carplay_card && !s.has(lang === 'ru' ? /^Телефона$/ : /^From the phone$/)) up.push(lang + ': the phone\'s own card not named');
        }
    }
    ok(!up.length, T + ' R3: an engine that is not ours (no hud_why, no hosted): nothing thrown, never a green word about its HUD map (nor right after a press), the turn card\'s row there, the phone\'s own card named', up.slice(0, 5).join(' | '));
    dispose(w);
}

if (require.main === module) main().catch((e) => { console.error(e && e.stack || e); process.exit(2); });
// (for a test of this checker itself: node -e "require('./tools/page_check.js')._")
else module.exports = { _: { makeWorld, frame, press, pressAt, pressKey, open, find, back, clock, toClient, flush } };
