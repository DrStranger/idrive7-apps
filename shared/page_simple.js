'use strict';
/**
 * page_simple.js - the simple page (0.47.0, "B, list"): one column of rows, each with a small picture of what is on, and on the right one large
 * picture of the row the controller is on. Turning only looks, a press sets. The former page stands whole behind its last row «Как раньше» (page.js
 * 'main', opened over this one: «Назад» or a push left leads back here).
 *
 * Another face, never another way round a gate: a theme goes through page.js chooseLayout() (the shared screen's question, a calibration left, the
 * guard: parked, the trial), a switch through setOn() / setByMode() / set(). Nothing is written by looking.
 *
 *   start(p)            page.js start(), with p.simple = true (apps/cat_clusters/main.js): the simple page is the bottom view
 *   VIEWS.simple        «Главная»: the line of state (page_status.js phrase(), in words that fit), then the six rows
 *   VIEWS.simpleThemes  «Приборы»: «По режимам езды», then the themes; v.set: a mode's key, the theme for that mode alone
 *   VIEWS.simpleModes   «По режимам езды»
 *   VIEWS.simpleHud, simpleMap, simpleCams, simpleMore    «HUD», «Карта телефона», «Камеры», «Тонкая настройка»: simple_views.js
 *   scope(p)            what a pick on «Приборы» sets: { all, keys, mode }
 *   pickKey(p, e, v), pickMode(p, e), holdKey(p, e, v, k), retry(p, e, key, v)    the same for the line of state, «Темы сняты», the trials: page.js asks here while
 *                       this page is the face
 *   aim(…)              every question of a pick does what it said, or is asked anew
 * A view here has whole: true (it draws its own head and «Назад») and draws rows(); { key, h, label, value, thumb, on, off, sw, chev, amber, run, look }:
 *   run() on a press; look() -> what the right card shows: { pic(x, y, w, h), name, desc, foot, tone } or { name, lines, desc }
 *   { head }: a line of words between the rows, no place. A row with a value has side: { title, cur, options: [[value, words, more]], pic(value), note(value), set(value) }:
 *   the card then lists its choices. A press on the row gives them the controller (v.side: { key: the row, f: the choice }), a push left or a choice gives
 *   it back. What the controller has not got at the moment (the choices, or then the rows) only a finger takes: v.hits, ctx.onTap.
 *
 * The controller: kit ctx.focus / onFocus / onPush. v.f is the row it is on, kept with the view, so one comes back to it. A row out of sight is a
 * target of no height: a place for the knob, which brings it into view; a press on it does no more than that. Plain Node 8 (the car's 8.16.2).
 */
const G = require('./kit/gauges');
const PT = require('./page_text');
const PL = require('./page_link');
const words = require('./hud_words');
const S = require('./page_style');
const T = require('./simple_text');
const scene = require('./simple_scene');
const Pics = require('./simple_pics');

const L = PT.L, C = S.C;
const X0 = 20, LW = 770, PX = 804, PW = 776, Y0 = 36, LY = 102, SY = 30, MY = 90, FOOT = 164;
const DIM = '#66707e', ON = '#212225';            // a row that can't be pressed; the ground of the row in focus
const CALS = ['grid', 'mapcal', 'wincal', 'bmwdials'];
const MODES = ['inComfort', 'inSport', 'inEco'], OTHERS = ['inHybrid', 'inElectric', 'inSportInd'];

/* ---------------- what is on ---------------- */
const cl = (p) => p.E.cluster, hd = (p) => p.E.hud;
const alive = (e) => !!(e && e.hud);
const isOff = (e, p) => p.get(e, 'on') === false;
/** The theme on the cluster by his choice, 'off' while the display is switched off. */
const MAPS = ['bigmap', 'stockmap'];        // the themes that are a map: the only words in their pictures are the phone's, not ours
const themeNow = (p) => (isOff(cl(p), p) ? 'off' : p.chosen(cl(p)));
const themeName = (p, v) => (v === 'off' ? L('As from the factory') : p.themeName(cl(p), v));
function themeLine(p, v) {
    if (v === 'off') { const o = p.offCard(cl(p)); return o.pic ? cap(o.tag) : L('BMW\'s own dials, nothing changed'); }
    const t = T.THEMES.find((x) => x[0] === v);
    return t ? L(t[1]) : p.isOwn(v) ? L('Your own dashboard') : '';
}
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
/** Whether display e has a theme for each drive mode; one in a calibration: whether it has them again as soon as it is left (page.js uncal()). */
function byMode(p, e) {
    const was = CALS.indexOf(p.get(e, 'hudLayout')) >= 0 && p.status ? (p.status.get('calPrev') || {})[e.id] : null;
    return was && was.byMode !== undefined ? was.byMode === true : p.get(e, 'byMode') === true;
}
/** The setting that shows now on display e (a calibration left): its drive mode's, else the one for all. */
const keyNow = (p, e) => (byMode(p, e) && p.nowKey(e)) || 'hudLayout';
/** The three modes have one theme, and nothing else has its own: a pick sets them all. */
function alike(p) {
    const e = cl(p), a = p.get(e, MODES[0]);
    return byMode(p, e) && MODES.every((k) => p.get(e, k) === a) && OTHERS.every((k) => !p.item(e, k) || p.get(e, k) === 'same');
}
/**
 * keys: the setting that shows now first, page.js chooseLayout() writes the others beside it without a second redraw of the display. In SPORT INDIVIDUAL
 * (HYBRID, ELECTRIC) with no theme of its own that is SPORT's: the setting that says «as in SPORT» is never written by a pick for all.
 */
function scope(p) {
    const e = cl(p);
    let key = keyNow(p, e);
    if (!byMode(p, e)) return { all: true, keys: 'hudLayout', mode: '' };
    if (!alike(p)) return { all: false, keys: key, mode: p.modeName(key) };
    if (OTHERS.indexOf(key) >= 0) key = 'inSport';
    return { all: true, keys: [key].concat(['hudLayout'].concat(MODES).filter((k) => k !== key)), mode: '' };
}
/** The same on either display; the HUD's drive modes are never set together. */
function scopeOf(p, e) {
    if (e.id === 'cluster') return scope(p);
    const by = byMode(p, e), k = keyNow(p, e);
    return { all: !by, keys: k, mode: by ? p.modeName(k) : '' };
}
/** A row drawn for s still says what a press on it would set now (one mode stays that mode, whatever the mode is). */
const stillSo = (s, now) => s.all === now.all && (s.all || (s.keys === 'hudLayout') === (now.keys === 'hudLayout'));
/** The setting of the one drive mode that scope s is for; '' for all of them. */
const oneOf = (s) => (s.all ? '' : s.keys);
/** v begins a trial when it is picked, and that ends one which runs on the other display: in the words of the question (page_guard.js ends()), or ''. */
function breaks(p, e, v) {
    const own = v !== 'off' && p.isOwn(v) ? p.dashPage.item(p, v) : null;
    return p.guardPage && (own ? own.state !== 'good' || own.newer === 'new' : needs(p, e, v)) ? p.guardPage.ends(p, sideOf(e)).join(' ') : '';
}
/**
 * A QUESTION DOES WHAT IT SAID. What a pick of v on display e sets, fixed as it is asked, for page.js chooseLayout(), page_guard.js and page_dash.js, which ask for it as it is
 * written: after the answer, and much may have changed by then. one: the setting of the one drive mode that was named ('hudLayout': the mode is not known yet), '' for all of them; list: it
 * is that mode's own list. -> the settings, or null when it would be something else than was said; anew() has asked again then (turnsOn() late).
 *   for all: one of the modes has a theme of its own now, and no word spoke of it
 *   for one: that one, whatever the mode is now; but the mode is known now and was not, or there is one theme for all now
 *   it was on and is off now: a pick for one mode would switch it on for every mode; or a trial runs now that this one would end
 */
function aim(p, e, v, one, list, anew) {
    const lit = !isOff(e, p), ends = breaks(p, e, v);
    const f = () => {
        const s = scopeOf(p, e), by = byMode(p, e), b = breaks(p, e, v);
        const other = !one ? !s.all : !list && (!by || (one === 'hudLayout' && keyNow(p, e) !== one));
        if (other || (one && lit && isOff(e, p)) || (b && b !== ends)) { anew(); return null; }
        return one || s.keys;
    };
    f.one = one;
    return f;
}
const pickOn = (p, e, v, set, late) => (e.id === 'hud' ? V.pickHud : pick)(p, v, set, null, late);
/** Where a pick of v on display e goes, as its list would have it. pickMode(): that one mode in words, or that it is not known yet; '' for all. */
const pickKey = (p, e, v) => aim(p, e, v, oneOf(scopeOf(p, e)), false, () => pickOn(p, e, v, undefined, true));
const pickMode = (p, e) => { const s = scopeOf(p, e); return s.all ? '' : s.mode || L('until the drive mode is known'); };
/**
 * The setting (k: this one) that holds v, chosen on display e and not shown yet: SPORT's where SPORT INDIVIDUAL goes with it, never the word «as in SPORT». Nothing is set by it; when it
 * holds another by then, or the display is off, nothing is begun, and the line of state says what is so.
 */
function holdKey(p, e, v, k) {
    const now = keyNow(p, e), name = v || p.chosen(e), lit = !isOff(e, p), l = k ? [k] : [now, 'inSport'].concat(now === 'hudLayout' ? [] : MODES, 'hudLayout');
    const one = l.find((x) => p.item(e, x) && p.get(e, x) === name);
    if (!one) return pickKey(p, e, name);
    const f = () => { if (p.get(e, one) === name && !(lit && isOff(e, p))) return one; p.kick(); return null; };
    f.one = one;
    return f;
}
/** A trial begun once more, for what it was begun for (key: its view's, or as the guard has it), as that is now: asked anew. */
function retry(p, e, key, v) {
    const one = typeof key === 'function' ? key.one : typeof key === 'string' && (key !== 'hudLayout' || byMode(p, e)) ? key : '';
    if (one && p.get(e, one) === v) p.guardPage.choose(p, e, holdKey(p, e, v, one), v);
    else { const set = one && one !== 'hudLayout' ? one : undefined; pickOn(p, e, v, set, !set && oneOf(scopeOf(p, e)) !== one); }
}
/** The key for the view of a trial that runs (key: as the guard or user_dash.js has it: a list is for all of them). */
const trialKey = (p, e, key, v) => { const one = Array.isArray(key) ? '' : key === 'hudLayout' && !byMode(p, e) ? '' : key; return aim(p, e, v, one, !!one && one !== 'hudLayout', () => { p.back(); p.openLooks(e, v); }); };
/** set: a mode's own list; s: the scope the row was drawn for; late: the question before this one was overtaken. */
function pick(p, name, set, s, late) {
    const e = cl(p), now = scope(p), one = set || oneOf(s || now);
    if (!set && s && !stillSo(s, now)) { p.kick(); return; }          // the row says another thing in a moment: to be pressed then
    if (!set && name === 'off' && (!one || isOff(e, p))) { if (!isOff(e, p)) p.setOn(e, false); return; }
    const key = aim(p, e, name, one, !!set, () => pick(p, name, set, null, true));
    turnsOn(p, e, name, one, (more) => p.chooseLayout(e, key, name, undefined, more), late);
}
/**
 * go(more): a pick whose row names one drive mode (one: its setting, 'hudLayout': not known yet, '': the pick is for all); more: that it is for this mode alone, for the question of a
 * trial. While display e is switched off such a pick switches it on for every mode (page.js chooseLayout(): a theme turns its display on), which the row does not say: it is asked
 * first, or stands in the question of the trial. Where the guard refuses nothing comes on: its own word alone. late: what the question before this one said is not so any more: it is
 * asked whatever it is, and says that.
 */
function turnsOn(p, e, name, one, go, late) {
    const mode = one ? p.modeName(one) : '', anew = late ? [L('Something has changed meanwhile, so once more.')] : [];
    const only = !one ? anew.concat(late ? L('For every drive mode.') : []) : anew.concat(mode ? L('For {0} only: the other drive modes stay as they are.', mode) : L('Only until the drive mode is known: the drive modes stay as they are.'));
    const hud = e.id === 'hud', off = !!one && isOff(e, p), g = p.guard && p.guardPage ? p.guard : null, own = name !== 'off' && p.isOwn(name) ? p.dashPage.item(p, name) : null;
    const line = hud ? (mode ? L('The HUD is switched off now. It will come on in every drive mode, not in {0} alone.', mode) : L('The HUD is switched off now. It will come on in every drive mode.'))
        : name === 'off' ? L('The themes are switched off now. They will come on, and in {0} BMW\'s own dials stay.', mode)
            : mode ? L('The themes are switched off now. They will come on in every drive mode, not in {0} alone.', mode) : L('The themes are switched off now. They will come on in every drive mode.');
    const says = own ? own.state === 'refused' || (own.state === 'new' && e.hud.ownAway() !== null) : name !== 'off' && !!g && (!!needs(p, e, name) || (g.held(sideOf(e)) && g.parked() !== null));
    if (says || (!off && !late)) { go(off ? anew.concat(line) : only); return; }
    p.ask({ title: hud ? p.themeName(e, name) : themeName(p, name), lines: off ? anew.concat(line) : only, yes: off ? L('Switch on') : L('Set it'), no: L('Cancel'), run: () => go(only) });
}
/** The trial of one of his own dashboards that runs on the dials ({ id, name, … }), or null. */
function ownTrial(p) { try { return (p.dash && p.dash.view().trial) || null; } catch (e) { return null; } }
/* what the guard has to say of a press on the row that is chosen already */
const sideOf = (e) => (e && e.hud && e.hud.target === 'hud' ? 'hud' : 'panel');
const needs = (p, e, v) => (v !== 'off' && v !== 'same' && !p.isOwn(v) && p.guard && p.guardPage ? p.guard.need(sideOf(e), v) : null);
/**
 * A press on the chosen row of display e. A trial that runs there ends (what is chosen comes back), a theme the guard holds or has not proved goes its
 * way (run). Else nothing: it stands already. now: the row is what shows now (false: the theme of a mode of its own).
 */
function again(p, e, v, now, run) {
    const tr = now && p.guard ? p.guard.trial : null;
    if (tr && tr.t === sideOf(e)) { p.guard.putBack(); return; }
    const own = now && sideOf(e) === 'panel' ? ownTrial(p) : null;
    if (own && own.id !== v) { p.dash.back(); return; }
    // his own dashboard: held, not proved, refused, a newer one that waits, or not up for any other reason
    if (v !== 'off' && p.isOwn(v)) { const it = p.dashPage.item(p, v); if (own || !it || it.state !== 'good' || it.newer || (p.guard && p.guard.held(sideOf(e))) || (now && notUp(p, e))) run(); return; }
    if (v === 'off' || !p.guard || !p.guardPage || !(needs(p, e, v) || p.guard.held(sideOf(e)))) return;
    run();
}
/**
 * Where the phone's map is set to show: { cluster, hud, lost, known, bmw, live } (page_map.js's own words for it); bmw: on the dials, but in none of the themes; live: the phone's
 * picture of it is there. Where it is seen: mapSeen().
 */
function mapNow(p) {
    const m = p.mapPage, W = p.woc ? p.woc.W() : null;
    const out = { cluster: false, hud: false, lost: false, known: false, bmw: false, live: false };
    if (!m || !p.woc) return out;
    const c = p.clusterMap(), h = p.woc.shown('hud');
    out.known = c !== null && (h === 0 || h === 1);
    out.cluster = c === true;
    out.bmw = c === true && p.get(cl(p), 'mapInTheme') !== true;
    out.hud = h === 1;
    out.lost = !!m.lost(W);
    out.live = !!W && W.state === 'showing';
    return out;
}
const where = (a) => (a.cluster ? (a.hud ? 'both' : 'cluster') : a.hud ? 'hud' : 'none');
const WHERE = { both: 'Dials and HUD', cluster: 'Only the dials', hud: 'Only the HUD', none: 'Nowhere' };
const LOW = { both: 'dials and HUD', cluster: 'the dials', hud: 'HUD' };
const MAP_LINE = { both: 'The phone\'s map on both displays', cluster: 'The HUD keeps its layout', hud: 'The themes go without a map', none: 'The map is on the phone only' };
const CAM_LINE = { both: 'The sign and the metres on both displays', cluster: 'Nothing will show on the HUD', hud: 'Nothing will show on the dials', none: 'No warning of cameras' };
const low = (w, off) => (w === 'none' ? L(off) : w === 'hud' ? 'HUD' : L(LOW[w]));
/** The map is on the HUD's glass now (or due there in a moment): the layout waits. */
function hudMap(p) {
    const h = alive(hd(p)) && !isOff(hd(p), p) ? hd(p).hud : null, m = h && h.wocHeld === true && typeof h.wocMapNow === 'function' ? h.wocMapNow() : null;
    return !!m && m.now !== 'lost';
}
/** The warnings of cameras, by the setting that holds them now: once the app Cat Link has them, another (page_link.js camsKey()). */
const camsNow = (p) => (p.kget(PL.camsKey(p)) === false ? 'none' : p.kget('camsWhere') || 'both');
/** Cat Link has the cameras, or is letting go of them: this page then says so and sets nothing of them. whose(): which of the two, as 0.46.0's own page says it (page_cams.js). */
const camsGiven = (p) => PL.given(p, 'cams');
const whose = (p) => L(PL.theirs(p, 'cams') ? 'Cat Link decides on the cameras' : 'The cameras will be here');

/* ---------------- the pictures ---------------- */
/** The names a theme's picture goes by, best first: the display's own size, then the one it was drawn for. */
function names(e, v) {
    const h = e.hud, sz = h && h.size, ds = h && h.design, other = sz && ds && (sz[0] !== ds[0] || sz[1] !== ds[1]);
    return other ? [v + '@' + sz[0] + 'x' + sz[1], v] : [v];
}
/** The language of our words on a display ('panel' | 'hud'), as hud_words.js decides it there: 'ru' or 'en'. as: with the labels' setting so. */
const wordsOn = (p, target, as) => (words.on({ target, setting: (k) => as || p.sget(k) }) === 'ru' ? 'ru' : 'en');
/** The files with the pictures l, best first: with Russian words (ru), without any of a language, the ones the former page has too (simple_pics.js). */
const files = (l, ru) => l.reduce((a, n) => a.concat(ru ? 'simple/' + n + '.ru' : [], 'simple/' + n, ru ? 'previews/' + n + '.ru' : [], 'previews/' + n), []);
/** The phone's map is in the themes and on the dials, and the phone sends it: the picture of a theme with a window for it has it. */
const mapIn = (p) => { const m = mapNow(p); return m.known && m.cluster && !m.bmw && !m.lost && m.live; };
/**
 * What of theme v's picture is not as it was taken, as a file's name: Track with the map in it, in miles, Sport and Minimal in the colour of their drive
 * mode. o: { map, us, mode, words (the labels' setting) } where the row says so; else as it is on the display.
 */
function varied(p, v, o) {
    if (v === 'track' && (o && o.map !== undefined ? o.map : !(o && (o.us !== undefined || o.words)) && mapIn(p))) return ['track+map'];
    if (v === 'track' && (o && o.us !== undefined ? o.us : p.sget('units') === 'us')) return ['track+us'];
    if (o && ((v === 'sport' && o.mode === 'inSport') || (v === 'minimal' && o.mode === 'inEco')) && p.get(cl(p), 'modeLook') === true) return [v === 'sport' ? 'sport+sport' : 'minimal+eco'];
    return [];
}
/** The box in pixels of the screen, for a small picture drawn down to it. */
const fitOf = (cv, w, h) => { const k = cv.textScale || 1; return [w * k, h * k]; };
/** One theme (or layout) in the box, by the picture there is; none: its name. */
function themePic(p, cv, v, size, x, y, w, h, vary) {
    const e = cl(p);
    if (v !== 'off' && p.isOwn(v)) { cv.fillRect(x, y, w, h, '#000000'); p.dashPage.picture(p, cv, v, size, x, y, w, h); return; }
    const o = v === 'off' ? p.offCard(e).pic : v, t = e.hud ? e.hud.target : 'panel', ru = MAPS.indexOf(o) >= 0 ? PT.lang() === 'ru' : wordsOn(p, t, vary && vary.words) === 'ru';
    const q = o ? p.pics[size](t, files(varied(p, o, vary).concat(names(e, o)), ru), { fit: fitOf(cv, w, h) }) : null;
    if (q) { cv.fillRect(x, y, w, h, '#000000'); fit(cv, q, x, y, w, h); return; }
    if (v === 'off') scene.dials(cv, x, y, w, h);
    else if (size === 'small' && cv.textWidth(themeName(p, v), 24, { font: 'label', literal: true }) > w - 16) cv.fillRect(x, y, w, h, '#000000');      // its name stands beside it
    else { cv.fillRect(x, y, w, h, '#000000'); p.tx(cv, themeName(p, v), x + w / 2, y + h / 2 + 8, 24, C.dim, { align: 'center', maxW: w - 16 }); }
}
function fit(cv, q, x, y, w, h) { const k = q.exact ? 1 / (cv.textScale || 1) : Math.min(w / q.w, h / q.h), a = q.w * k, b = q.h * k; cv.image(q.id, x + (w - a) / 2, y + (h - b) / 2, a, b); }
/** What is on the HUD's glass, over the road. */
function hudPic(p, cv, v, size, x, y, w, h) {
    scene.road(cv, x, y, w, h); cv.fillRect(x, y, w, h, '#05080c48');
    if (v === 'map') { scene.mapGlass(cv, x + w * 0.143, y + h * 0.14, w * 0.713, h * 0.72); return; }
    const e = hd(p), t = e.hud ? e.hud.target : 'hud', q = v === 'off' ? null : p.pics[size](t, files(names(e, v), wordsOn(p, t) === 'ru'), { glass: true, fit: fitOf(cv, w, h) });
    if (q) fit(cv, q, x, y, w, h);
    else if (v === 'off') {
        const b = { font: 'bold', literal: true }, z = Math.min(h * 0.36, w * 0.17), a = cv.textWidth('98', z, b), t = z * 1.05, x0 = x + (w - a - z * 0.25 - t) / 2;
        cv.text('98', x0, y + h * 0.5 + z * 0.35, z, '#ffffff', b); scene.sign(cv, x0 + a + z * 0.25 + t / 2, y + h * 0.5, t, true, '100');
    }
}
const thumbTheme = (p, v, o) => (cv, x, y, w, h) => themePic(p, cv, v, 'small', x, y, w, h, o);
const bigTheme = (p, v, o) => (cv, x, y, w, h) => scene.cluster(cv, x, y, w, h, (g, a, b, c, d) => themePic(p, g, v, 'big', a, b, c, d, o));

/* ---------------- the frame ---------------- */
const isSimple = (v) => !!v && !!VIEWS[v.v];
const keyOf = (v, k) => v.v + (v.set ? ':' + v.set : '') + ':' + k;
const YBof = (cv) => Math.min(566, G.pageBottom(cv) + 5);

/** The controller goes on from row k. */
function go(p, v, k) { v.f = k; v.show = true; p.ctx.focus && p.ctx.focus(keyOf(v, k)); }
/** The place the controller has: a choice of the row that is open, else the row. */
const at = (v) => (v.side ? v.side.f : v.f);
function step(p, v, k) { if (!v.side) { go(p, v, k); return; } v.side.f = k; if (p.ctx.focus) p.ctx.focus(keyOf(v, k)); }
function turnTo(p, v, d) {
    const l = v.places || [], i = l.indexOf(at(v));
    step(p, v, l[Math.max(0, Math.min(l.length - 1, i + d))]);
    p.kick();
}
/** The choices of row r take the controller, on the one that is set; back to the row. */
function openSide(p, v, r) {
    v.f = r.key;
    v.side = { key: r.key, f: 'opt:' + Math.max(0, r.side.options.findIndex((o) => o[0] === r.side.cur)) };
    step(p, v, v.side.f);
}
function closeSide(p, v) { const k = v.side ? v.side.key : v.f; v.side = null; go(p, v, k); }

function toggle(cv, x, y, on, off) {
    cv.roundRect(x, y, 84, 42, 21, on ? (off ? '#2b7fff66' : C.blue) : C.edge);
    cv.circle(on ? x + 63 : x + 21, y + 21, 16, on ? '#ffffff' : '#c9d1dc');
}
function drawRow(p, cv, r, y, w, foc, last) {
    const h = r.hh, m = y + h / 2, more = r.chev || !!r.side;
    if (foc) cv.roundRect(X0, y + 2, w, h - 5, 12, ON);
    if (!last) cv.fillRect(X0 + 12, y + h - 1, w - 24, 1, C.line);
    let x = X0 + 14, right = X0 + w - 18;
    if (r.thumb) {
        const th = h - 16, tw = Math.min(th * 8 / 3, 176), bg = foc ? ON : C.bg;
        scene.clip(cv, x, y + 7, tw, th, () => r.thumb(cv, x, y + 7, tw, th, bg));
        if (!r.two) scene.edge(cv, x, y + 7, tw, th, 7, bg);
        if (r.off) cv.fillRect(x, y + 7, tw, th, '#0b0c0ea0');
        x += tw + 20;
    } else x += 8;
    if (r.on) { S.check(cv, right - 12, m, C.blueHi); right -= 40; }
    if (more) { S.chevron(cv, right - 6, m, foc ? '#ffffff' : C.dim, 9); right -= 28; }
    if (r.sw !== undefined) { toggle(cv, right - 84, m - 21, r.sw, r.off); right -= 104; }
    const a = p.tx(cv, r.label, x, m + 10, 28, r.off ? DIM : r.on ? '#ffffff' : C.text, { font: 'bold', maxW: right - x });
    if (r.value) p.tx(cv, r.value, right, m + 9, 24, r.amber ? C.amber : r.off ? DIM : C.off, { align: 'right', maxW: right - x - a - 16 });
}
function drawLook(p, cv, q, yb) {
    const x = PX + 28, w = PW - 56, h = yb - Y0, pic = h - FOOT;
    cv.roundRect(PX, Y0, PW, h, 16, C.card); cv.strokeRoundRect(PX, Y0, PW, h, 16, 1, C.edge);
    if (!q.pic) {
        p.tx(cv, q.name, x, Y0 + 56, 34, q.tone || '#ffffff', { font: 'bold', maxW: w }); cv.fillRect(x, Y0 + 82, w, 1, C.edge);
        if (q.text) p.note(cv, x, Y0 + 126, q.text, w, { lines: 8, size: 26, color: C.text });
        (q.lines || []).forEach((l, i) => {
            const y = Y0 + 82 + i * 62, a = p.tx(cv, l[0], x, y + 40, 26, l[1] ? C.off : C.text, { maxW: w });
            if (l[1]) p.tx(cv, l[1], x + w, y + 40, 26, '#ffffff', { font: 'bold', align: 'right', maxW: w - a - 20 });
            cv.fillRect(x, y + 61, w, 1, C.line);
        });
        if (q.desc) p.tx(cv, q.desc, x, yb - 26, 22, C.dim, { maxW: w });
        return;
    }
    q.pic(cv, PX + 10, Y0 + 10, PW - 20, pic - 10);
    scene.edge(cv, PX + 10, Y0 + 10, PW - 20, pic - 10, 10, C.card);
    p.tx(cv, q.name, x, Y0 + pic + 48, 34, '#ffffff', { font: 'bold', maxW: w });
    const dot = !!q.tone && q.tone !== C.dim;
    // a reason longer than its line: over the description's place too
    const long = q.foot && cv.textWidth(q.foot, 22, { font: 'label', literal: true }) > w - 24 ? p.wrap(cv, q.foot, 22, w - 24).slice(0, 3) : null;
    if (long) { if (dot) cv.circle(x + 7, Y0 + pic + 76, 6, q.tone); long.forEach((t, i) => p.tx(cv, t, x + (dot ? 24 : 0), Y0 + pic + 84 + i * 28, 22, q.tone || C.dim, { maxW: w - 24 })); return; }
    if (q.desc) p.tx(cv, q.desc, x, Y0 + pic + 86, 24, C.off, { maxW: w });
    if (q.foot) {
        if (dot) cv.circle(x + 7, Y0 + pic + 126, 6, q.tone);
        p.tx(cv, q.foot, x + (dot ? 24 : 0), Y0 + pic + 134, 24, q.tone || C.dim, { maxW: w - 24 });
    }
}
/** The choices of a row in the same card, a picture over them when there is one. */
function drawSide(p, cv, v, r, yb) {
    const q = r.side, h = yb - Y0, n = q.options.length, open = !!v.side, x = PX + 12, w = PW - 24;
    const i = open ? Number(v.side.f.slice(4)) : Math.max(0, q.options.findIndex((o) => o[0] === q.cur)), pic = q.pic ? q.pic(q.options[i][0]) : null, rh = pic ? 58 : Math.min(66, (h - 90) / n), nh = q.note ? 40 : 0;
    let y = Y0 + 78;
    cv.roundRect(PX, Y0, PW, h, 16, C.card); cv.strokeRoundRect(PX, Y0, PW, h, 16, 1, C.edge);
    if (pic) {
        const ph = h - 32 - rh * n - nh;
        pic(cv, PX + 10, Y0 + 10, PW - 20, ph); scene.edge(cv, PX + 10, Y0 + 10, PW - 20, ph, 10, C.card);
        y = Y0 + 22 + ph + nh;
        if (nh) p.tx(cv, q.note(q.options[i][0]), PX + 28, y - 10, 24, C.text, { maxW: PW - 56 });
    } else { p.tx(cv, q.title, PX + 28, Y0 + 50, 28, '#ffffff', { font: 'bold', maxW: PW - 56 }); cv.fillRect(PX + 28, Y0 + 72, PW - 56, 1, C.edge); }
    q.options.forEach((o, j) => {
        const yy = y + j * rh, m = yy + rh / 2, on = o[0] === q.cur, k = 'opt:' + j;
        if (j < n - 1) cv.fillRect(x + 16, yy + rh - 1, w - 32, 1, C.line);
        p.tx(cv, o[1], x + 24, m + 9, 26, on ? '#ffffff' : C.text, { font: on ? 'bold' : 'label', maxW: w - 100 });
        if (on) S.check(cv, x + w - 36, m, C.blueHi); else if (o[2]) S.chevron(cv, x + w - 32, m, C.dim, 9);
        const run = () => { v.side = null; go(p, v, r.key); if (!on) q.set(o[0]); p.kick(); };
        if (open) cv.target(x + 3, yy + 3, w - 6, rh - 7, run, keyOf(v, k), 10); else v.hits.push({ x, y: yy, w, h: rh, run });
    });
    if (!pic && y + rh * n < yb - 60) p.tx(cv, open ? L('Push left: back to the list') : L('Press the row on the left, then choose here'), PX + 28, yb - 26, 22, C.dim, { maxW: PW - 56 });
}
/** A view of rows from y0 down, its line over them (top: { key: a place of its own or null, draw, look }) and the card on the right. */
function drawList(p, cv, v, rows, y0, top) {
    rows.forEach((r) => { if (r.head) r.h = 36; });
    const yb = YBof(cv), room = yb - y0, fixed = rows.reduce((a, r) => a + (r.h || 0), 0), real = rows.filter((r) => !r.head), heads = (rows.length - real.length) * 36;
    const fitH = (room - heads) / real.length, rh = Math.min(92, fitH >= 53 ? fitH : room / 7), k = fixed && !heads ? Math.min(1, room / fixed) : 1;
    let all = 0;
    rows.forEach((r) => { r.y = all; r.hh = r.head ? 36 : r.h ? r.h * k : rh; all += r.hh; });
    const bar = all > room + 1, w = LW - (bar ? 20 : 0), max = Math.max(0, all - room);
    const keys = (top.key ? [top.key] : []).concat(real.map((r) => r.key));
    // the row he came from is gone (a setting put back as it was): the one in its place
    if (keys.indexOf(v.f) < 0) { v.side = null; go(p, v, (real.find((r) => r.on) || real[Math.max(0, Math.min(real.length - 1, v.n || 0))]).key); }
    const i = rows.findIndex((r) => r.key === v.f), chosen = rows[i];
    if (v.side && !(chosen && chosen.side && v.side.key === v.f && Number(v.side.f.slice(4)) < chosen.side.options.length)) v.side = null;
    v.n = real.indexOf(chosen);
    v.places = v.side ? chosen.side.options.map((o, j) => 'opt:' + j) : keys;
    focusOf(p, v);
    // the row and its neighbours in sight, only when the controller (or a press) went there: a finger's own scroll stays
    if (v.show && i >= 0) { const a = rows[Math.max(0, i - 1)], b = rows[Math.min(rows.length - 1, i + 1)]; if (v.y > a.y) v.y = a.y; if (b.y + b.hh > v.y + room) v.y = b.y + b.hh - room; }
    if (v.show && i < 0) v.y = 0;
    v.show = false;
    v.y = Math.max(0, Math.min(max, v.y || 0)); v.max = max;
    const top0 = max ? Math.min(max, heads ? v.y : Math.round(v.y / rh) * rh) : 0;        // whole rows
    v.right = {}; v.hits = [];
    // while the choices have the controller, the left half is for a finger alone
    const target = cv.target;
    if (v.side) cv.target = function (x, y, tw, th, run) { if (th) v.hits.push({ x, y, w: tw, h: th, run: () => { v.side = null; run(); } }); return this; };
    try {
        top.draw();
        rows.forEach((r, j) => {
            const y = y0 + r.y - top0, seen = y >= y0 - 1 && y + r.hh <= yb + 1;
            if (r.head) { if (seen) p.tx(cv, r.head, X0 + 22, y + 27, 22, C.blueHi, { font: 'bold', maxW: w - 40 }); return; }
            const key = keyOf(v, r.key), act = r.side ? () => openSide(p, v, r) : r.run;
            // a finger too: the controller goes on from here, or its next press would be for the row it was left on
            const run = () => { v.f = r.key; if (p.ctx.focus) p.ctx.focus(key); if (!seen) v.show = true; else if (act) act(); p.kick(); };
            if (!seen) { cv.target(X0, y + r.hh / 2, w, 0, run, key, 12); return; }
            if ((r.chev || r.side) && act) v.right[r.key] = act;
            drawRow(p, cv, r, y, w, r.key === v.f && (!!v.side || lit(p, key)), j === rows.length - 1 || !!rows[j + 1].head || y + r.hh > yb - 2);
            cv.target(X0 + 4, y + 0.5, w - 8, r.hh - 1, run, key, 9);            // the whole row takes a finger: 52 px and more
        });
    } finally { cv.target = target; }
    if (bar) {
        const t = room * room / all, bx = X0 + LW - 9;
        cv.roundRect(bx, y0, 8, room, 4, C.field); cv.roundRect(bx, y0 + (room - t) * top0 / max, 8, t, 4, DIM);
        cv.scroll = { touch: true };
    }
    const r = chosen || real.find((q) => q.on) || real[0];
    if (r.side && (i >= 0 || !top.look)) drawSide(p, cv, v, r, yb);
    else drawLook(p, cv, i < 0 && top.look ? top.look() : r.look(), yb);
}
/** The ground under the row the controller is on, only while the controller is in use (a finger has no place). */
const lit = (p, key) => { const d = p.ctx.display; return !!d && d.focusKey === 'tgt:' + key; };
/**
 * A question over the view. One button: the controller is on it a moment later, so a knob pressed twice does not close it unread; with two it has no place until it is turned (then the first is «yes»,
 * as on the former page), so a knob pressed twice never answers what was not read. So it is with a question that comes in place of the one he has answered: its place is the row
 * under it, which cannot be pressed now, and not the button of the same name that he was on. Afterwards back on the row.
 */
const READ = 450;
function focusOf(p, v) {
    const q = p.confirm, was = v.q || null;
    if (q === was) return;
    v.q = q;
    if (!p.ctx.focus) return;
    p.ctx.focus(q && !was ? null : keyOf(v, at(v)));
    clearTimeout(v.qt); v.qt = null;
    if (q && q.one) { v.qt = setTimeout(() => { v.qt = null; if (p.confirm === q && p.top() === v && p.ctx.focus) { p.ctx.focus('confirm:yes'); p.kick(); } }, READ); if (v.qt.unref) v.qt.unref(); }
}
function head(p, cv, v, title, note) {
    return { key: 'back', draw() {
        cv.roundRect(X0, Y0, 176, 52, 18, '#ffffff17'); cv.strokeRoundRect(X0, Y0, 176, 52, 18, 1, '#ffffff26');
        S.chevron(cv, X0 + 30, Y0 + 26, '#ffffff', 9, true);
        p.tx(cv, L('Back'), X0 + 50, Y0 + 35, 24, '#ffffff', { font: 'bold', maxW: 120 });
        cv.target(X0 + 4, Y0, 168, 52, () => p.back(), keyOf(v, 'back'), 14);
        const w = p.tx(cv, title, X0 + 200, Y0 + 36, 28, '#ffffff', { font: 'bold', maxW: LW - 200 });
        if (note) p.tx(cv, note, X0 + 200 + w + 20, Y0 + 36, 22, C.dim, { maxW: LW - 220 - w });
    } };
}

/* ---------------- the line of state ---------------- */
const SHORT = { fault: 'Something is wrong', task: 'A question for you', news: 'The app was updated', demo: 'A demo is running', wait: 'One moment', map: 'All but the map works', off: 'One moment' };
const TONE = { fault: C.amber, news: C.blueHi, task: C.amber, demo: C.blueHi, wait: C.blueHi, map: C.amber, ok: C.green, off: C.dim };
/** page_status.js's line in the words of this page: what it is, and what he can do. */
const said = (text) => { const q = T.PLAIN.find((x) => { const t = L(x[0]); return t.toLowerCase() === String(text).toLowerCase(); }); return q ? L(q[1]) : text; };
/**
 * One line of page_status.js in the place there is: a quiet one, or a button. What is wrong stands in it, in two lines when it is long. One that leads
 * nowhere shows its whole words in the card when pressed, by a finger too: never the technical list.
 */
function stateLine(p, cv, v) {
    const ph = p.status.phrase({ tasks: true }), m = mapNow(p), quiet = ph.tone === 'ok' || ph.tone === 'off', b = { font: 'bold', literal: true };
    if (ph.task === 'news' && p.seen) p._news('seen');
    const tone = ph.red ? C.red : TONE[ph.tone] || C.dim, y = SY + 26;
    if (quiet) {
        return { key: null, draw() {
            cv.circle(X0 + 10, y, 7, tone);
            p.tx(cv, ph.text, X0 + 30, y + 9, 26, C.text, { font: 'bold', maxW: LW - 40 });
        } };
    }
    const lost = ph.tone === 'map' && m.lost, act = lost ? L('Bring it back') : '', full = lost ? L('The phone\'s map is gone') : said(ph.text), short = ph.key === 'guard:trial' || ph.key === 'own:trial' ? 'A trial is running' : SHORT[ph.tone] || SHORT.wait;
    const run = lost ? () => p.open({ v: 'simpleMap' }) : ph.run;
    const room = LW - 46 - (run ? 44 : 16) - (act ? cv.textWidth(act, 24, b) + 24 : 0);
    const two = cv.textWidth(full, 22, b) <= room ? null : p.wrap(cv, full, 20, room - 8, 'bold'), text = !two ? full : ph.red ? L('BMW\'s warnings are off') : L(short);
    return { key: 'state', draw() {
        cv.roundRect(X0, SY, LW, 52, 14, S.alpha(tone, 0.12)); cv.strokeRoundRect(X0, SY, LW, 52, 14, 2, S.alpha(tone, 0.85));
        cv.circle(X0 + 26, y, 7, tone);
        if (two && two.length === 2) two.forEach((t, i) => p.tx(cv, t, X0 + 46, SY + 23 + i * 21, 20, tone, { font: 'bold', maxW: room }));
        else p.tx(cv, text, X0 + 46, y + 9, 26, tone, { font: 'bold', maxW: room, min: 22 });
        if (run) S.chevron(cv, X0 + LW - 24, y, tone, 9);
        if (act) p.tx(cv, act, X0 + LW - 44, y + 9, 24, tone, { align: 'right', font: 'bold' });
        cv.target(X0 + 4, SY, LW - 8, 52, () => { v.f = 'state'; if (p.ctx.focus) p.ctx.focus(keyOf(v, 'state')); if (run) run(); p.kick(); }, keyOf(v, 'state'), 10);
    }, look: lost ? () => mapLook(p, m) : () => ({ name: L(ph.red ? 'BMW\'s warnings are off' : short), tone, text: full, desc: run ? L('Press to open') : '' }) };
}

/* ---------------- «Главная» ---------------- */
/**
 * The driver's place with the map (or a camera) where a = { cluster, hud, kind, metres } has it: his own theme, with the map in it where there is such a
 * picture (Track, the ones that are a map), else two dials with the map between; without the map the theme too, unless its picture has a map in it.
 */
function placePic(p, a) {
    const t = alive(cl(p)) ? themeNow(p) : 'off', maps = MAPS.indexOf(t) >= 0, map = (a.kind || 'map') === 'map' && a.cluster && !a.bmw;
    const none = a.plain || t === 'off' || p.isOwn(t) || (map ? !maps && t !== 'track' : a.cluster || maps);
    const o = Object.assign({ kind: 'map' }, a, none ? null : { draw: (cv, x, y, w, h) => themePic(p, cv, t, 'big', x, y, w, h, { map }) });
    return (cv, x, y, w, h) => scene.place(cv, x, y, w, h, o);
}
/** The theme that is up on the dials has no window for the map: that, in the former page's words; else ''. */
function noWindow(p) {
    const e = cl(p), h = alive(e) ? e.hud : null;
    return h && h.activeName && h.activeName !== 'off' && !h.mapLayout ? cap(PT.wazeText('noWindow', p.themeName(e, h.activeName))) : '';
}
/**
 * The map where it is set to show (m: mapNow()), as it is now: { at: { cluster, hud } (where it is seen), desc, foot, tone }. A green «So it is now» only when it is seen in every one
 * of those places (or in no theme, as he set it); else the former page's own line of it: a fault in amber, what is none (the theme has no window for it, the phone sends
 * none, no route) in blue.
 */
function mapSeen(p, m) {
    const M = p.mapPage, ln = M ? M.cardLine(p) : null, s = M ? M.shownAt(p) : {}, at = { cluster: m.cluster && !!s.cluster, hud: m.hud && !!s.hud }, h = alive(cl(p)) ? cl(p).hud : null, w = where(m);
    const bad = !m.known || !!(ln && ln.tone === 'amber'), off = !!ln && ln.text === L('turned off'), byChoice = m.bmw && !!h && !!h.activeName && h.activeName !== 'off';
    const now = !bad && (w === 'none' ? !ln || off : (!m.cluster || at.cluster || byChoice) && (!m.hud || at.hud));
    // pressed a moment ago, and the map's engine has not said yet that it is on
    const foot = now || !ln ? L('So it is now') : off && w !== 'none' ? L('One moment') : cap(said(ln.text));
    return { at, desc: L(w === 'both' && !now ? 'You chose both displays' : MAP_LINE[w]), foot, tone: bad ? C.amber : now ? C.live : C.blueHi };
}
function mapLook(p, m) {
    const w = where(m);
    if (m.lost) return { pic: placePic(p, {}), name: L('No map from the phone'), desc: L('The dials and the HUD work without it'), foot: L('Not back by itself? Connect the phone again'), tone: C.amber };
    const s = mapSeen(p, m);
    return { pic: placePic(p, Object.assign({ bmw: m.bmw, plain: !m.known }, s.at)), name: m.known ? L(WHERE[w]) : L('No map from the phone'), desc: m.known ? (m.bmw ? L('With BMW\'s own dials only, not in the themes') : s.desc) : L('The dials and the HUD work without it'), foot: s.foot, tone: s.tone };
}
function guardFoot(p, e) { let g = null; try { g = p.guard && p.guardPage ? p.guardPage.card(p, e) : null; } catch (err) { g = null; } return g ? { foot: cap(g.text), tone: g.color } : null; }
/**
 * What shows on display e in place of the chosen thing, in words: { foot, tone }; null: it is there (or BMW's own is what he chose). The guard's word
 * first, then the engine's own fields, as page_status.js reads them: a green «now» only for what is drawn.
 */
function notUp(p, e) {
    const h = e.hud, off = isOff(e, p), v = off ? 'off' : p.chosen(e), hud = e.id === 'hud', am = (t) => ({ foot: t, tone: C.amber }), dim = (t) => ({ foot: t, tone: C.blueHi });
    const tr = p.guard ? p.guard.trial : null;
    if (tr && tr.t === sideOf(e)) return dim(L('A trial of {0} runs now', p.themeName(e, tr.name)));
    const own = hud ? null : ownTrial(p);
    if (own) return dim(L('A trial of {0} runs now', own.name));
    if (v === 'off') return null;
    if (h.client && !h.client.ready) return am(L(hud ? 'Not on the HUD: it does not answer yet' : 'Not on the dials: they do not answer yet'));
    const g = guardFoot(p, e), up = h.activeName;
    if (g) return g;
    if (h.problem || !up) return am(L('Did not open: BMW\'s own shows'));
    if (h.fallback && h.fallback.to === up && up !== v) return am(L('Did not open: {0} shows instead', p.themeName(e, up)));
    if (up === 'off') {
        if (h.wocHeld) return am(L('The map is gone: BMW\'s own HUD shows'));
        if (h.screen && h.screen.yielded) return dim(L(hud ? 'The dials have the screen now' : 'The HUD has the screen now'));
        if (h.claimBy) return dim(L('Taken by {0}: it comes back by itself', cap(String(h.claimBy))));
        if (h.vehHeld) return dim(L('The car is off: it comes back by itself'));
        if (!hud && p.stockWaits(e)) return dim(L('Waits for the phone\'s map: BMW\'s own shows'));
        return am(L(hud ? 'BMW\'s own HUD shows now' : 'BMW\'s own dials show now'));
    }
    if (up !== v) return am(L('{0} shows now', p.themeName(e, up)));
    const at = h.targetState && h.targetState.state;
    return p.status._waited(e.id, at === 'waiting' || at === 'parked') ? dim(L('Waits for the car\'s screen')) : null;
}
/** The cameras' own line while they are chosen and not at work (yet), else null: { text, color }: the former page's card (page_cams.js cardLine(), Cat Link's troubles with them too). */
function camsWhy(p) {
    const ln = p.camsPage && camsNow(p) !== 'none' ? p.camsPage.cardLine(p) : null;
    return ln && ln.tone !== 'green' ? { text: cap(said(ln.text)), color: ln.tone === 'amber' ? C.amber : C.dim } : null;
}
const hudName = (p, v) => (v === 'off' ? L('As from the factory') : p.themeName(hd(p), v));
const hudLine = (p, v) => { const t = T.HUDS.find((x) => x[0] === v); return v === 'off' ? L('BMW\'s own HUD, nothing changed') : t ? L(t[1]) : cap(PT.themeTag('hud', v)); };
/** The metres of the camera on the pictures: his own choice, or about what 15 seconds are in town (Cat Link's own choice of them is not known here). */
const metresOf = (p, x) => { const n = Number(x !== undefined ? x : camsGiven(p) ? 0 : p.kget('camsWarn')); return (n > 0 ? n : 350) + (wordsOn(p, 'panel') === 'ru' ? ' м' : ' m'); };
function mainRows(p) {
    const c = cl(p), h = hd(p), m = mapNow(p), cam = camsNow(p), metres = metresOf(p), t = alive(c) ? themeNow(p) : null, s = t ? scope(p) : null;
    const why = camsWhy(p), deaf = !!why && why.color === C.amber;          // nobody warns of them, and that is no choice of his
    const hv = !alive(h) ? null : hudMap(p) ? 'map' : isOff(h, p) ? 'off' : p.chosen(h), hName = (v) => hudName(p, v);
    const dead = (name, value) => ({ off: true, value: L(value), look: () => ({ name: L(name), tone: C.amber, text: cap(L(value)) + '. ' + L('Details: As before, More, About') }) });
    return [
        Object.assign({ key: 'cluster', h: 90, label: L('Dials') }, !t ? dead('Dials', 'the dials did not start') : {
            value: themeName(p, t), chev: true, thumb: thumbTheme(p, t), run: () => p.open({ v: 'simpleThemes' }),
            look: () => Object.assign({ pic: bigTheme(p, t), name: themeName(p, t), desc: themeLine(p, t), foot: s.mode ? L('Now, in {0}', s.mode) : L('On the dials now'), tone: C.live }, notUp(p, c)),
        }),
        Object.assign({ key: 'hud', h: 90, label: 'HUD' }, !hv ? dead('HUD', 'the HUD did not start') : {
            value: hv === 'map' ? L('the phone\'s map') : hName(hv), chev: true, thumb: (cv, x, y, w, k) => hudPic(p, cv, hv, 'small', x, y, w, k), run: () => p.open({ v: 'simpleHud' }),
            look: () => Object.assign({ pic: (cv, x, y, w, k) => hudPic(p, cv, hv, 'big', x, y, w, k), name: hv === 'map' ? L('The phone\'s map') : hName(hv),
                desc: hv === 'map' ? L('Without the map the HUD shows {0}', hName(p.chosen(h))) : hudLine(p, hv), foot: L('On the HUD now'), tone: C.live }, hv === 'map' ? null : notUp(p, h)),
        }),
        { key: 'map', h: 90, label: L('Phone map'), value: m.lost || !m.known ? L('no link') : low(where(m), 'is off'), amber: m.lost || !m.known, chev: true, run: () => p.open({ v: 'simpleMap' }),
            thumb: (cv, x, y, w, k) => scene.mark(cv, 'map', m.lost || !m.known ? 'bad' : where(m) === 'none' ? 'none' : false, x, y, w, k), look: () => mapLook(p, m) },
        { key: 'cams', h: 90, label: L('Speed cameras ahead'), value: low(cam, 'are off'), amber: deaf, chev: true, run: () => p.open({ v: 'simpleCams' }), thumb: (cv, x, y, w, k) => scene.mark(cv, 'cam', cam === 'none' ? 'none' : deaf ? 'bad' : false, x, y, w, k, metres),
            look: () => ({ pic: (cv, x, y, w, k) => scene.place(cv, x, y, w, k, { kind: 'cam', cluster: cam === 'both' || cam === 'cluster', hud: cam === 'both' || cam === 'hud', metres }), name: L(WHERE[cam] || WHERE.both), desc: L(CAM_LINE[cam] || CAM_LINE.both),
                foot: why ? why.text : camsGiven(p) && cam !== 'none' ? whose(p) : L('So it is now'), tone: why ? why.color : C.live }) },
        Object.assign({ key: 'more', h: 58, label: L('Fine tuning'), chev: true, run: () => p.open({ v: 'simpleMore' }) }, V.moreRow(p)),
        { key: 'old', h: 58, label: L('As before'), value: L('the former page'), chev: true, run: () => p.open({ v: 'main' }), look: () => ({ name: L('The former page'), desc: L('Back here: push left'),
            lines: ['Nothing was taken away', 'Every setting is in its place', 'The recorder and the server are there', 'The HUD\'s position is there too'].map((x) => [L(x), '']) }) },
    ];
}

/* ---------------- «Приборы» ---------------- */
/** The themes as the list has them: the order of simple_text.js, any other after, his own dashboards last, the chosen one of them first of all. */
function themes(p, cur) {
    const have = p.looks(cl(p)), known = T.THEMES.map((x) => x[0]);
    const list = known.filter((v) => have.indexOf(v) >= 0 || v === 'stockmap').concat(have.filter((v) => known.indexOf(v) < 0));
    return (p.isOwn(cur) ? [cur] : []).concat(list, (p.dashPage ? p.dashPage.ids(p) : []).filter((v) => v !== cur));
}
/** His own dashboard pressed: the former gallery's own way (page_dash.js press(): shown, its trial, or why not), a word said in a question of one button. */
function pressOwn(p, v, name, cur, s, late) {
    const e = cl(p), now = scope(p), one = v.set || oneOf(s || now);
    if (!v.set && s && !stillSo(s, now)) { p.kick(); return; }
    // the trial's own view has it too: from there back to the list, which says what a press there sets
    v.key = aim(p, e, name, one, !!v.set, () => { if (p.top() === v) pressOwn(p, v, name, curOf(p, v), null, true); else { p.back(); p.openLooks(e, name); } });
    v.tell = (text) => p.ask({ title: themeName(p, name), lines: [text], yes: L('Got it'), one: true, run() {} });
    turnsOn(p, e, name, one, (more) => p.dashPage.press(p, v, e, name, cur, more), late);
}
function themeRow(p, v, name, cur, s) {
    const e = cl(p), on = name === cur, no = name === 'stockmap' && !on && p.stockMap(e) !== true, b = no ? null : needs(p, e, name), mode = v.set ? { mode: v.set } : undefined;
    const own = name !== 'off' && p.isOwn(name) ? p.dashPage.wordOf(p, name) : null;
    const foot = own ? own : no ? [p.stockMap(e) === false ? L('This version of Cluster renderer can\'t show it') : L('Cluster renderer has not answered yet'), C.amber]
        : on && !(v.set && b) ? [v.set ? L('Set for {0}', p.modeName(v.set)) : L('On the dials now'), C.live] : name !== 'off' && b === 'refused' ? [L('Taken off after a failure'), C.amber] : [name !== 'off' && b === 'new' ? L('Press: its trial comes first') : L('Press to set it'), C.dim];
    return { key: name, label: themeName(p, name), on, off: no, thumb: thumbTheme(p, name, mode), run: no ? null : () => { const go = () => (name !== 'off' && p.isOwn(name) ? pressOwn(p, v, name, cur, s) : pick(p, name, v.set, s)); if (on) again(p, e, name, !v.set, go); else go(); },
        look: () => Object.assign({ pic: bigTheme(p, name, mode), name: themeName(p, name), desc: themeLine(p, name), foot: foot[0], tone: foot[1] }, on && !v.set && !own ? notUp(p, e) : null) };
}
const curOf = (p, v) => (v.set ? p.get(cl(p), v.set) : themeNow(p));
function themeRows(p, v) {
    const e = cl(p), cur = curOf(p, v), s = v.set ? null : scope(p), rows = themes(p, cur).map((n) => themeRow(p, v, n, cur, s));
    if (v.set) return rows;
    const by = p.get(e, 'byMode') === true, sp = p.get(e, by ? 'inSport' : 'hudLayout');
    return [{ key: 'modes', label: L('By drive mode'), value: !by ? L('one theme for all') : alike(p) ? L('{0} everywhere', themeName(p, p.get(e, 'inComfort'))) : L('different ones'), chev: true, run: () => p.open({ v: 'simpleModes' }),
        look: () => ({ pic: bigTheme(p, sp, by ? { mode: 'inSport' } : undefined), name: L('By drive mode'), desc: L('Its own theme for COMFORT, SPORT and ECO PRO'), foot: L('Press to open') }) }].concat(rows);
}

/* ---------------- «По режимам езды» ---------------- */
function modeRows(p) {
    const e = cl(p), by = p.get(e, 'byMode') === true, tint = p.get(e, 'modeLook') === true, now = themeNow(p), one = p.get(e, 'hudLayout');
    const state = (on) => ({ foot: on ? L('On now') : L('Off now'), tone: on ? C.live : C.dim });
    return [
        { key: 'byMode', label: L('A theme for each mode'), sw: by, run: () => p.setByMode(e, !by), look: () => Object.assign({ pic: bigTheme(p, now), name: L('A theme for each mode'), desc: by ? L('It changes by itself with the mode') : L('One for all now: {0}', themeName(p, one)) }, state(by)) },
    ].concat(MODES.map((k) => {
        const v = by ? p.get(e, k) : one, name = p.modeName(k);
        return { key: k, label: name, value: themeName(p, v), chev: true, off: !by, thumb: thumbTheme(p, v, { mode: k }), run: by ? () => p.open({ v: 'simpleThemes', set: k }) : null,
            look: () => ({ pic: bigTheme(p, v, { mode: k }), name: themeName(p, v), desc: L('The theme for {0}', name), foot: by ? L('Press to change it') : L('Switch the top row on first') }) };
    }), [
        { key: 'modeLook', label: L('Theme colour by mode'), sw: tint, run: () => p.set(e, 'modeLook', !tint), look: () => Object.assign({ pic: bigTheme(p, 'sport', { mode: 'inSport' }), name: L('Theme colour by mode'), desc: L('SPORT is red, ECO PRO light blue') }, state(tint)) },
    ]);
}

/* ---------------- the views ---------------- */
const V = require('./simple_views')({ cl, hd, isOff, alive, cap, mapNow, where, scopeOf, stillSo, oneOf, aim, camsNow, camsGiven, whose, camsWhy, hudMap, hudPic, hudName, hudLine, guardFoot, notUp, again, needs, turnsOn, said, metresOf, bigTheme, placePic, mapSeen, noWindow, WHERE, MAP_LINE, CAM_LINE, DIM: C.dim });
/** The pictures go once neither this page nor its question is on the screen. */
function letGo(p) { setImmediate(() => { if (p.pics && !(p.seen && isSimple(p.top()))) p.pics.drop(); }); }
const common = {
    whole: true, title: () => '',
    resume(p, v) { go(p, v, v.f); if (p.seen) p._mapPeek(); },
    // a view holds its own pictures alone: the next one reads what it shows (at most a few rows and one large)
    leave(p, v) { v.side = null; clearTimeout(v.qt); v.qt = null; if (p.pics) p.pics.drop(); },
    shown(p, v, on) { if (on) p._mapPeek(); else letGo(p); },
};
const VIEWS = {
    simple: Object.assign({}, common, { draw(p, cv, v) { const l = stateLine(p, cv, v); drawList(p, cv, v, mainRows(p), MY, l); } }),
    simpleThemes: Object.assign({}, common, {
        open(p, v) { v.y = 0; go(p, v, v.at || curOf(p, v)); },
        draw(p, cv, v) {
            const rows = themeRows(p, v), s = v.set ? null : scope(p);
            if (p.seen && p.dashPage && p.dashPage.any(p)) p.dashPage.seen(p);         // the line of state has said it: the new one, what a trial came to
            drawList(p, cv, v, rows, LY, head(p, cv, v, v.set ? L('Theme for {0}', p.modeName(v.set)) : L('Dials'), v.set ? '' : s.all ? L('{0} in all', rows.length - 1) : s.mode ? L('changes it for {0}', s.mode) : L('until the drive mode is known')));
        },
    }),
    simpleModes: Object.assign({}, common, { open(p, v) { go(p, v, 'byMode'); }, draw(p, cv, v) { drawList(p, cv, v, modeRows(p), LY, head(p, cv, v, L('By drive mode'))); } }),
};
// a view of simple_views.js: { title(p), note(p, v), rows(p, v), hook(p, v) } hook: also when it is opened, left, shown, hidden
Object.keys(V.VIEWS).forEach((k) => {
    const d = V.VIEWS[k], hook = (fn) => function (p, v, on) { if (fn) fn(p, v, on); if (d.hook) d.hook(p, v); };
    VIEWS[k] = Object.assign({}, common, {
        open: hook((p, v) => { v.y = 0; const l = d.rows(p, v); go(p, v, (l.find((r) => r.key === v.at) || l.find((r) => r.first) || l.find((r) => r.on) || l[0]).key); }), leave: hook(common.leave), resume: hook(common.resume), shown: hook(common.shown),
        draw(p, cv, v) { drawList(p, cv, v, d.rows(p, v), LY, head(p, cv, v, d.title(p), d.note ? d.note(p, v) : '')); },
    });
});

/* ---------------- the controller, a finger ---------------- */
function start(p) {
    const ctx = p.ctx, mine = () => { const v = p.top(); return !p.confirm && !p.picker && isSimple(v) ? v : null; };
    p.pics = new Pics(() => p.kick());
    p.stack = [{ v: 'simple', f: 'cluster', y: 0 }];
    if (ctx.focus) ctx.focus(keyOf(p.stack[0], 'cluster'));
    if (ctx.onFocus) ctx.onFocus((key) => {
        const v = mine(), k = v && key ? (v.places || []).find((x) => keyOf(v, x) === key) : null;
        if (k && v.side) v.side.f = k; else if (k) { v.f = k; v.show = true; }
        p.kick();
    });
    // a push left that closed something: the controller goes on from the row it came from
    if (ctx.onBack) ctx.onBack(() => { const done = p.back(), v = done ? mine() : null; if (v) { v.q = null; go(p, v, v.f); } return done; });
    // up and down as the knob goes; right opens what opens; left closes the view, on the first one the kit has it (the app closes)
    if (ctx.onPush) ctx.onPush((dir, key) => {
        const v = mine();
        if (!v) return false;
        if (dir === 'W' && v.side) { closeSide(p, v); p.kick(); return true; }
        if (dir === 'W') { if (v.v === 'simple') return false; p.back(); return true; }
        if (!key || !(v.places || []).some((x) => keyOf(v, x) === key)) return false;
        if (dir === 'N' || dir === 'S') { turnTo(p, v, dir === 'S' ? 1 : -1); return true; }
        if (!v.side && v.right[v.f]) { v.right[v.f](); p.kick(); }
        return true;
    });
    if (ctx.onTap) ctx.onTap((x, y) => { const v = mine(), t = v && (v.hits || []).find((q) => x >= q.x && x < q.x + q.w && y >= q.y && y < q.y + q.h); if (t) { t.run(); p.kick(); } });
    if (ctx.onScroll) ctx.onScroll((dy) => { const v = mine(); if (!v || !v.max) return false; const y = Math.max(0, Math.min(v.max, v.y + dy)), moved = y !== v.y; v.y = y; if (moved) p.kick(); return moved; });
}

module.exports = { VIEWS, start, scope, alike, pick, pickKey, pickMode, holdKey, retry, trialKey, mapNow };
