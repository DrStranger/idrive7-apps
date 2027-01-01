'use strict';
/**
 * page_guard.js - what the guard over the themes did (theme_guard.js, p.guard), in plain words on the page (0.45.1). page.js loads it with
 * care: without it a pick is written as ever and the engines still ask the guard.
 *
 *   start(p)                  listens to the guard
 *   line(p)                   the main screen's line (page_status.js phrase()), or null: a trial runs; the display went down; a theme waits for its
 *                             trial, in P also one of another drive mode
 *   card(p, e)                the line under the theme's name on a display's card: { text, color }, while BMW's own shows in its place, or the theme
 *                             has none of the phone's map yet, with the seconds in P that are left; or null
 *   choose(p, e, key, v)      (key: as page.js chooseLayout() has it, null from it: nothing is begun) a theme was picked: true when it goes through here (a trial, or why not now), false: as ever
 *   skip(p, e, v)             the arrows pass over v: taken off, or it needs a trial and the car is not in P
 *   badge(p, e, v)            its word on the gallery's card: { text, color } or null
 *   VIEWS.guard               what happened, what shows now, what to do
 *   VIEWS.guardTrial          a built-in theme's 60 seconds, and what came of them (as page_dash.js ownTrial)
 *
 * It says no more than is known: the display went down while a theme was up; whether the theme did it, nobody here can tell. Plain Node 8.
 */
const PT = require('./page_text');
const S = require('./page_style');

const L = PT.L, C = S.C, SZ = S.SZ, X = S.X, X1 = S.X1, BW = S.BW;
const BTN_Y = 484, CALS = ['grid', 'mapcal', 'wincal', 'bmwdials'];

const sideOf = (e) => (e.id === 'cluster' ? 'panel' : 'hud');
const engineOf = (p, t) => p.E[t === 'panel' ? 'cluster' : 'hud'];
const viewOf = (p) => { try { return p.guard ? p.guard.view() : null; } catch (e) { return null; } };
// both displays have a Sport, a Track
const nameOf = (p, t, name) => p.themeName(engineOf(p, t) || p.any(), name) + (t === 'hud' ? ' (HUD)' : '');
const wants = (p, e) => !!e && !!e.hud && p.get(e, 'on') !== false && p.chosen(e) !== 'off';
const secs = (t) => Math.max(1, Math.ceil(t.left / 1000));

/* ---------------- why, in words ---------------- */
/** What was seen of theme `name` of display t: one sentence without its full stop. */
function what(p, t, name, code) {
    const n = name ? nameOf(p, t, name) : null;
    if (!n) return code === 'file' ? L('The note about the themes can\'t be read') : L('The cluster went dark and restarted');
    if (code === 'car') return L('The car was switching on or off, and the cluster went dark with the theme {0}', n);
    if (code === 'link') return L('The drawing failed with the theme {0}', n);
    if (code === 'died') return L('The app closed with the theme {0}', n);
    if (code === 'draw' || code === 'throw') return L('The theme {0} did not open', n);
    return L('The cluster went dark and restarted with the theme {0}', n);
}
const AWAY = {
    moving: 'Stop and put the lever in P first', notP: 'Put the lever in P first', held: 'Another app has the display now', notready: 'The display is not ready yet: try in a minute',
    nomap: 'Turn on the phone\'s map on the cluster first', shut: 'The displays take no themes until the car has been off for a few minutes', full: 'No room in the car: the trial can\'t begin',
};

/* ---------------- a pick ---------------- */
/** next: the arrows ask, the other button goes on to the next one. more: what else the trial brings, in words (page_simple.js). */
function choose(p, e, key, v, next, more) {
    const g = p.guard, t = sideOf(e);
    if (!g || !e.hud || v === 'off' || v === 'same' || CALS.indexOf(v) >= 0 || p.isOwn(v)) return false;
    const need = g.need(t, v), held = viewOf(p)[t].held;
    if (!need && !held) return false;
    const away = g.parked(), name = p.themeName(e, v);
    const go = () => {
        const k = typeof key === 'function' ? key() : key;
        if (k === null) return;
        const r = g.choose(t, k, v);
        if (r.ok && r.trial) p.open({ v: 'guardTrial', t, name: v, key, at: Date.now() });
        else if (!r.ok && r.why === 'refused') p.open({ v: 'guardTrial', t, name: v, key, at: 0 });
        else if (!r.ok) tell(p, name, [L(AWAY[r.why] || AWAY.notready) + '.']);
        p.kick();
    };
    if (!need && !away) { go(); return true; }
    const no = need === 'refused' ? g.refusal(t, v) : null;
    const first = !need ? L('After the displays went dark, themes are turned on only while parked.')
        : need === 'refused' ? what(p, t, v, no && no.code) + '. ' + L('Better take another one.')
            : need === 'full' ? L('No room in the car') + '.' : L('This theme has not been proved in this car yet.');
    if (away || need === 'full') { tell(p, name, [first].concat(away ? [L(away === 'moving' ? AWAY.moving : AWAY.notP) + '.'] : [])); return true; }
    p.ask({
        title: name, lines: [first, L('Its trial lasts 60 seconds, parked. If the displays go dark, BMW\'s own come back.')].concat(noPhone(e, v) ? [L('First open the map on the phone in CarPlay: it is tried with the theme.')] : [], ends(p, t), more || []),
        yes: need === 'refused' ? L('Try once more') : L('Start the trial'), no: next ? L('Next theme') : L('Cancel'), onNo: next, run: go,
    });
    return true;
}
/** Theme v has a window for the phone's map, the map is on there, and the phone sends none. */
const noPhone = (e, v) => { try { return e.hud.guardMap(v) === false; } catch (err) { return false; } };
/** A trial for display t ends the one that runs on the other display, an own dashboard's too: said before, [line] or []. */
function ends(p, t) {
    const d = viewOf(p), g = d && d.trial && d.trial.t !== t ? nameOf(p, d.trial.t, d.trial.name) : null;
    let own = null;
    if (t === 'hud' && p.dash) { try { own = (p.dash.view().trial || {}).name; } catch (e) { own = null; } }
    return g || own ? [L('The trial of {0} is still running: it breaks off and has to be begun again.', g || own)] : [];
}
/** One button: nothing to decide. */
function tell(p, title, lines) { p.ask({ title, lines, yes: L('Got it'), one: true, run() {} }); }

const skip = (p, e, v) => { try { const n = p.guard ? p.guard.need(sideOf(e), v) : null; return !!n && (n !== 'new' || p.guard.parked() !== null); } catch (err) { return false; } };
function badge(p, e, v) {
    const n = !p.guard || !e.hud || v === 'off' || v === 'same' ? null : p.guard.need(sideOf(e), v);
    return n === 'refused' ? { text: L('taken off'), color: C.amber } : n === 'new' ? { text: L('trial'), color: C.blueHi } : null;
}

/* ---------------- the main screen ---------------- */
const about = (p) => () => p.open({ v: 'guard' });
function line(p) {
    const d = viewOf(p);
    if (!d) return null;
    if (d.trial) return { tone: 'demo', text: L('Trial of {0} · {1} s left', nameOf(p, d.trial.t, d.trial.name), secs(d.trial)), run: () => p.open({ v: 'guardTrial', t: d.trial.t, name: d.trial.name, key: p.trialKey(engineOf(p, d.trial.t), d.trial.key, d.trial.name), at: Date.now() }), key: 'guard:trial' };
    const sides = ['panel', 'hud'].filter((t) => wants(p, engineOf(p, t)));
    const held = sides.filter((t) => d[t].held), h = held.find((t) => d[t].held.name && !d[t].held.other) || held[0];
    if (h) {
        const both = held.length === sides.length;
        const x = d[h].held, now = both ? L('BMW\'s own shows now') : h === 'hud' ? L('BMW\'s own HUD shows now') : L('BMW\'s own cluster shows now');
        return { tone: 'fault', text: (x.other ? L('The cluster went dark and restarted') : what(p, h, x.name, x.code)) + ': ' + now, run: about(p), key: 'guard:held' };
    }
    const w = sides.find((t) => d[t].need);
    if (w) {
        const e = engineOf(p, w), v = d[w].theme, n = nameOf(p, w, v);
        return { tone: 'task', text: d[w].need === 'refused' ? L('The theme {0} is taken off: the cluster went dark with it. Pick another one', n) : d[w].need === 'full' ? L('No room in the car: the theme {0} waits', n)
            : p.guard.parked() === null ? L('The theme {0}: press to begin its trial (60 seconds)', n) : L('The theme {0} comes on after its trial, parked', n),
            run: () => { if (d[w].need === 'refused') p.openLooks(e, v); else choose(p, e, p.holdKey(e, v), v); }, key: 'guard:need' };
    }
    if (d.last && d.last.code && d.last.code !== 'left' && !d.last.seen) return { tone: 'fault', text: what(p, d.last.t, d.last.name, d.last.code), run: () => p.open({ v: 'guardTrial', t: d.last.t, name: d.last.name, key: null, at: 0 }), key: 'guard:last' };
    // in P: a theme of another drive mode would keep that mode without it on the road
    const m = p.guard.parked() === null ? sides.reduce((a, t) => a || waiting(p, engineOf(p, t)), null) : null;
    return m ? { tone: 'task', text: L('The theme {0} for {1} waits for its trial: press', nameOf(p, sideOf(m.e), m.v), m.mode), run: () => choose(p, m.e, p.holdKey(m.e, m.v, m.key), m.v), key: 'guard:mode' } : null;
}
/** The first drive mode of display e whose theme waits for its trial: { e, key, mode, v }, or null. */
function waiting(p, e) {
    if (p.get(e, 'byMode') !== true) return null;
    const m = p.modes(e).find((x) => { const v = p.get(e, x[0]); return v !== 'off' && v !== 'same' && !p.isOwn(v) && p.guard.need(sideOf(e), v) === 'new'; });
    return m ? { e, key: m[0], mode: m[1], v: p.get(e, m[0]) } : null;
}
function card(p, e) {
    const d = viewOf(p), s = d && !d.trial && wants(p, e) ? d[sideOf(e)] : null;
    if (!s) return null;
    if (s.stand > 0) {
        const n = Math.ceil(s.stand / 1000);
        return p.guard.parked() === null ? { text: L('The phone\'s map is on trial: stay in P {0} s more', n), color: C.amber } : { text: n > 75 ? L('For the phone\'s map stand in P for a minute and a half') : L('For the phone\'s map stand in P {0} s more', n), color: C.dim };
    }
    if (!(s.held || s.need)) return null;
    const up = e.hud.activeName;
    return { text: up && up !== 'off' ? L('{0} shows in its place', p.themeName(e, up)) : e.id === 'hud' ? L('BMW\'s own HUD shows now') : L('BMW\'s own cluster shows now'), color: C.amber };
}

/* ---------------- what happened ---------------- */
/** A theme that may go up after a loss at once, without a trial, on the first display of `held` (the cluster before the HUD): { e, t, v } or null. */
const SURE = { panel: ['track'], hud: ['daily', 'cruise'] };
function sure(p, held) {
    const t = held[0], e = t ? engineOf(p, t) : null, v = e ? SURE[t].find((n) => p.looks(e).indexOf(n) >= 0 && !p.guard.need(t, n)) : null;
    return v ? { e, t, v } : null;
}
const guard = {
    title: () => L('The themes are off'),
    draw(p, cv) {
        const d = viewOf(p) || {}, held = ['panel', 'hud'].filter((t) => d[t] && d[t].held), on = p.live.filter((e) => wants(p, e)), first = sure(p, held.filter((t) => on.indexOf(engineOf(p, t)) >= 0));
        // the simple page: the drive mode it is for, when it is not for all of them
        const mode1 = first ? p.pickMode(first.e) : '', sureName = first ? nameOf(p, first.t, first.v) + (mode1 ? ' · ' + mode1 : '') : '';
        const x = held.map((t) => Object.assign({ t }, d[t].held)).filter((h) => !h.other), one = x.filter((h) => h.name);
        const names = one.map((h) => nameOf(p, h.t, h.name)).filter((n, i, all) => all.indexOf(n) === i);
        const code = (x[0] || {}).code, dark = code !== 'link' && code !== 'died' && code !== 'file';
        const happened = !held.length ? L('The themes may show again.') : names.length > 1 && dark ? L('The cluster went dark and restarted with the themes {0} and {1}. Which of them did it can\'t be told.', names[0], names[1])
            : what(p, one.length ? one[0].t : 'panel', one.length ? one[0].name : null, code) + '.';
        const rows = [
            [L('What happened'), happened],
            [L('Now'), held.length ? L('BMW\'s own cluster and HUD show, with the speed and all warnings. They stay until you pick a theme.') : L('Pick a theme as ever.')],
            [L('What to do'), code === 'car' ? L('It may have been the car itself. Stopped, with the lever in P, pick this theme once more or another one. If it happens again, the theme is taken off.') : (first ? L('Stopped, with the lever in P, press «{0}»: it comes on at once. Themes marked «trial» go through it first.', sureName) : L('Stopped, with the lever in P, pick another theme.')) + ' ' + L('Warnings about the brakes still there after a night? Have a workshop look.')],
        ];
        let y = 64;
        rows.forEach((r) => {
            S.card(cv, X, y, BW, 124, false);
            p.tx(cv, r[0], X + 28, y + 42, SZ.head, '#ffffff', { font: 'bold', maxW: BW - 56 });
            p.note(cv, X + 28, y + 76, r[1], BW - 56, { lines: 2, color: C.text });
            y += 136;
        });
        const list = (on.length ? on : p.live).map((e) => [e.id === 'hud' ? L('HUD layouts') : L('Cluster themes'), () => { p.back(); p.openLooks(e); }, 'guard:' + e.id, !first && !!(d[sideOf(e)] || {}).held]);
        // (the drive mode may have changed since it was drawn: the button says so in a moment)
        if (first && code !== 'car') list.unshift([sureName, () => { if (p.pickMode(first.e) !== mode1) { p.kick(); return; } p.back(); p.chooseLayout(first.e, p.pickKey(first.e, first.v), first.v); }, 'guard:sure', true]);
        // a button that names a drive mode too takes more of the row
        const all = BW - 24 * (list.length - 1), wide = mode1 && code !== 'car' && list.length > 1 ? 560 : 0, bw = (i) => (!wide ? all / list.length : i ? (all - wide) / (list.length - 1) : wide);
        let x0 = X;
        list.forEach((b, i) => { p.button(cv, x0, BTN_Y, bw(i), 64, b[0], b[1], b[2], { primary: b[3] }); x0 += bw(i) + 24; });
    },
};

const DRIVE_OVER = 'The demo drive is over, the theme stays on the display';
const guardTrial = {
    title: () => L('Theme trial'),
    draw(p, cv, v) {
        const d = viewOf(p) || {}, t = d.trial && d.trial.t === v.t && d.trial.name === v.name ? d.trial : null, e = engineOf(p, v.t), hud = v.t === 'hud';
        const last = !t && d.last && d.last.t === v.t && d.last.name === v.name ? d.last : null, name = nameOf(p, v.t, v.name);
        const pw = hud ? 512 : 507, x = X + pw + 40, w = X1 - x, bw = (BW - 24) / 2;
        p.picture(cv, e, v.name, 'big', X, 64, pw, 190);
        p.tx(cv, name, x, 92, SZ.name, '#ffffff', { font: 'bold', maxW: w });
        if (t) {
            p.tx(cv, L('{0} s left', secs(t)), x, 156, 48, C.blueHi, { font: 'bold', maxW: w });
            // the phone's map: when it comes, or that it is there and tried as well (the seconds may jump up then)
            const map = t.mapIn > 0 ? L('The phone\'s map comes in {0} s: the theme itself is tried first', Math.ceil(t.mapIn / 1000)) : t.mapIn === 0 ? L('The phone\'s map has come: it is tried too, {0} s more', secs(t)) : null;
            const y = map ? p.note(cv, x, 194, map, w, { lines: 2, color: C.amber }) + 4 : 200;
            p.note(cv, x, y, t.dark ? L('The display does not show the theme now: the seconds stand') : t.over ? L(DRIVE_OVER) : !t.demo ? L('The display shows the car\'s own data') : hud ? L('A demo drive runs on the HUD') : L('A demo drive runs on the cluster, with a yellow and a red BMW warning in it'), w, { lines: 3, color: C.text });
            p.note(cv, X, 306, L('Stay parked, with the lever in P. If the displays go dark, BMW\'s own come back and this theme stays off.'), BW, { lines: 2 });
            p.note(cv, X, 380, noPhone(e, v.name) ? L('The phone sends no map now. The theme can pass without it, and then has no map on the road.') : L('Without a fault in 60 seconds the theme stays by itself.'), BW, { lines: 2 });
            p.button(cv, X, BTN_Y, bw, 64, L('Put back'), () => { p.guard.putBack(); p.back(); }, 'gtrial:back', { primary: true });
            return;
        }
        if (p.seen && last && last.code) p.guard.seen();
        const passed = !!last && last.code === null, bad = !!last && !!last.code && last.code !== 'left', held = !!(d[v.t] && d[v.t].held);
        const lever = !passed && !bad && !!(last && last.lever), up = e && e.hud ? e.hud.activeName : 'off';
        const words = passed ? L('The trial is passed: the theme stays') : bad ? what(p, v.t, v.name, last.code) : lever ? L('The trial was interrupted: the lever is not in P') : L('The trial was interrupted');
        let y = 140;
        p.wrap(cv, words, SZ.name, w, 'bold').slice(0, 3).forEach((s) => { p.tx(cv, s, x, y, SZ.name, bad ? C.amber : passed ? C.green : C.text, { font: 'bold', maxW: w }); y += 36; });
        if (passed && last.drive) p.note(cv, x, y, L(DRIVE_OVER), w, { lines: 2 });
        p.note(cv, X, 306, passed ? L('Now this theme may be chosen while driving and for each drive mode.') + ((d[v.t] || {}).nomap ? ' ' + L('Without the map: it joins when you stand in P with the phone for a minute and a half.') : '') : held ? L('BMW\'s own cluster and HUD show. Pick another theme.') : bad ? L('The theme is taken off. What was there before is back.') : (up && up !== 'off' && up !== v.name ? L('Now {0} shows.', nameOf(p, v.t, up)) : hud ? L('Now BMW\'s own HUD shows.') : L('Now BMW\'s own cluster shows.')) + ' ' + L('Begin the trial again when parked.'), BW, { lines: 2 });
        if (held) p.button(cv, X, BTN_Y, bw, 64, L('What to do'), () => { p.back(); p.open({ v: 'guard' }); }, 'gtrial:what', { primary: true });
        else if (!passed) p.button(cv, X, BTN_Y, bw, 64, L('Try once more'), () => {
            p.back();
            // the simple page: of a trial nobody knows the setting of any more, from its list, which says what a press there sets
            if (!v.key && p.simpleFace() && p.chosen(e) !== v.name) p.openLooks(e, v.name); else if (v.key && p.simpleFace()) p.simplePage.retry(p, e, v.key, v.name); else choose(p, e, v.key || p.holdKey(e, v.name), v.name);
        }, 'gtrial:again');
        p.button(cv, passed ? X : X + bw + 24, BTN_Y, bw, 64, L('Done'), () => p.back(), 'gtrial:done', { primary: !held });
    },
};

function start(p) { if (p.guard && p.guard.onChange) p.guard.onChange(() => p.kick()); }

module.exports = { VIEWS: { guard, guardTrial }, start, line, card, choose, skip, badge, ends };
