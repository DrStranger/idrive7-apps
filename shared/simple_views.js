'use strict';
/**
 * simple_views.js - four views of the simple page (page_simple.js, 0.47.0): «HUD», «Карта телефона», «Камеры», «Тонкая настройка». Only what their
 * rows are: page_simple.js draws the list and the card and has the controller; its header says what a row is.
 *
 *   require('./simple_views')(X)   X: page_simple.js's own words and pictures -> { VIEWS, moreRow(p) (the main view's row «Тонкая настройка») }
 *   VIEWS[name] = { title(p), note(p, v), rows(p, v), hook(p, v): when the view is opened, left, shown or hidden }
 *
 * Where a press goes: a HUD layout through page.js chooseLayout() (the guard, the trial), the map's places through page_map.js setPlace() (Maps on
 * cluster first, our own setting only once that went), all the rest through set() / kset(). A setting he changed that has no row here is listed under
 * «Вы меняли» and opens the former page where it is set. Plain Node 8 (the car's 8.16.2).
 */
const PT = require('./page_text');
const S = require('./page_style');
const T = require('./simple_text');
const scene = require('./simple_scene');
const badges = require('./badges');
const PL = require('./page_link');

const L = PT.L, C = S.C;
const PLACES = ['both', 'cluster', 'hud', 'none'];
const on = (w) => ({ cluster: w === 'both' || w === 'cluster', hud: w === 'both' || w === 'hud' });
const word = (list, v) => { const o = list.find((x) => x[0] === v); return o ? o[1] : String(v); };

/* ---------------- what he changed ---------------- */
const yes = (v) => (v ? L('On') : L('Off'));
const temp = (v) => (v > 0 ? v + ' °C' : L('off'));
const of = (o) => (v) => (o[v] === undefined ? String(v) : L(o[v]));
const units = (v) => (v === 'c' ? '°C' : v === 'f' ? '°F' : v === 'psi' ? 'psi' : L({ speed: 'as the speed', bar: 'bar', hp: 'hp', kw: 'kW' }[v] || String(v)));
const cams = { v: 'cams' }, look = { v: 'clusterLook' }, car = { v: 'car' }, alerts = { v: 'alerts' }, g = { v: 'gmeter' }, hud = { v: 'hudLook' };
/**
 * [where, keys, words, the value in words (all the keys' values), the former page's view]; where: 'c' the cluster's own, 'h' the HUD's own, 's' both
 * displays', 'k' the app's. No view (null): the former page has no place for it, its choices are listed here. More than one key: one row for them. The rest of app.json's settings are rows of the simple page, `demo` and `recOn`
 * (Cat Link's) are never called changed (tools/simple_check.js holds the two lists against app.json).
 */
const HIDDEN = [
    ['s', ['tankLitres'], () => L('Tank'), (v) => L('{0} L', v), car], ['s', ['engineNm'], () => L('Torque of the engine'), (v) => L('{0} Nm', v), car], ['s', ['engineKw'], () => L('Engine power'), (v) => L('{0} kW', v), car],
    ['s', ['redline'], () => L('Cut-off'), (v) => L('{0} rpm', v), alerts], ['s', ['shiftBefore'], () => L('Light up earlier by'), (v) => (v ? L('{0} rpm', v) : L('at the cut-off')), alerts],
    ['s', ['shiftCue'], () => L('How they light'), of({ countin: 'early, by how fast the revs climb', rpm: 'as a bar by rpm' }), alerts], ['s', ['coldGuard'], () => L('Protect a cold engine'), yes, alerts],
    ['s', ['smartTemps'], () => L('Temperatures only when they matter'), yes, alerts], ['s', ['warnOil'], () => L('Oil warning'), temp, alerts], ['s', ['warnCoolant'], () => L('Coolant warning'), temp, alerts],
    ['s', ['warnBoost'], () => L('Boost warning'), (v) => (v > 0 ? PT.num(v, 1) + ' ' + L('bar') : L('off')), alerts],
    ['s', ['tempUnits'], () => L('Temperature'), units, null], ['s', ['pressureUnits'], () => L('Pressure'), units, null], ['s', ['powerUnits'], () => L('Power'), units, null],
    ['s', ['clock'], () => L('Clock'), of({ '24h': '24-hour', '12h': '12-hour' }), car],
    ['c', ['inHybrid'], () => L('Theme in {0}', 'HYBRID'), 'theme', { v: 'modes', eng: 'cluster' }], ['c', ['inElectric'], () => L('Theme in {0}', 'ELECTRIC'), 'theme', { v: 'modes', eng: 'cluster' }],
    ['c', ['inSportInd'], () => L('Theme in {0}', 'SPORT INDIVIDUAL'), 'theme', { v: 'modes', eng: 'cluster' }],
    ['c', ['showBoost'], () => L('Boost on the dials'), yes, look], ['c', ['mapNight'], () => L('Map at night'), (v) => v + ' %', { v: 'map' }],
    ['c', ['stockEdge'], () => L('Edge of the map'), of({ as: 'under BMW\'s numbers', near: 'under them, a little wider', far: 'under them, a little narrower', clear: 'up to the numbers' }), look],
    ['c', ['stockMusic'], () => L('Song on the map'), yes, look], ['c', ['stockSmooth'], () => L('Smooth the map'), yes, look], ['c', ['bmwAlerts'], () => L('BMW warnings inside the theme'), yes, look],
    ['c', ['keepStrip'], () => L('Keep BMW\'s bottom strip clear'), yes, look], ['c', ['cameraNotch'], () => L('Room for the driver camera'), yes, look], ['c', ['nightDim'], () => L('Darker at night'), (v) => yes(v !== 'off'), look],
    ['c', ['badgeBMW'], () => L('BMW lettering before the model'), yes, { v: 'badge' }], ['c', ['gBall'], () => L('G-ball'), of({ sportplus: 'SPORT and SPORT+', sport: 'any SPORT', always: 'always', never: 'never' }), g],
    ['s', ['gRange'], () => L('G-ball') + ': ' + L('Scale').toLowerCase(), (v) => PT.num(v, 1) + ' g', g], ['s', ['gTrail'], () => L('G-ball') + ': ' + L('Trail').toLowerCase(), (v) => (v ? L('{0} s', v) : L('off')), g],
    ['s', ['gFlipLat'], () => L('Swap left and right'), yes, g], ['s', ['gFlipLong'], () => L('Braking on top'), yes, g],
    ['h', ['byMode', 'inComfort', 'inSport', 'inEco'], () => L('HUD by drive mode'), yes, { v: 'modes', eng: 'hud' }], ['h', ['hudTheme', 'dayTheme'], () => L('HUD colours'), () => L('chosen by you'), hud],
    ['h', ['showClock'], () => L('On the HUD: {0}', L('Clock').toLowerCase()), yes, hud], ['h', ['showOil'], () => L('On the HUD: {0}', L('Oil').toLowerCase()), yes, hud],
    ['h', ['showCoolant'], () => L('On the HUD: {0}', L('Coolant').toLowerCase()), yes, hud], ['h', ['showBoost'], () => L('On the HUD: {0}', L('Boost').toLowerCase()), yes, hud],
    ['h', ['hudX', 'hudY', 'hudScale'], () => L('HUD position'), () => L('moved'), { v: 'position' }],
    ['k', ['camsFixed'], () => L('Cameras: fixed and zones'), yes, cams], ['k', ['camsRed'], () => L('Cameras: red light'), yes, cams], ['k', ['camsAvg'], () => L('Cameras: sections'), yes, cams], ['k', ['camsMobile'], () => L('Cameras: mobile'), yes, cams],
    ['k', ['camsTol'], () => L('Red when over by'), (v) => L('{0} km/h', v), cams], ['k', ['autoStart'], () => L('Start with the car'), yes, car],
];

const WHICH = ['camsFixed', 'camsRed', 'camsAvg', 'camsMobile'];

module.exports = (X) => {
    const { cl, hd, isOff } = X;
    /** One setting: { v, def } or null when this car's app has none. */
    function one(p, w, k) {
        const e = w === 'c' ? cl(p) : w === 'h' ? hd(p) : w === 's' ? p.any() : null, it = e ? p.item(e, k) : w === 'k' && p.ctx.settings.item ? p.ctx.settings.item(k) : null;
        return it ? { v: e ? p.get(e, k) : p.kget(k), def: it.default } : null;
    }
    function changed(p) {
        const out = [];
        const theirs = X.camsGiven(p);
        HIDDEN.forEach((q) => {
            // which cameras: Cat Link's own choice while it has them, ours does nothing then
            if (theirs && WHICH.indexOf(q[1][0]) >= 0) return;
            const all = q[1].map((k) => one(p, q[0], k)).filter(Boolean);
            if (!all.length || all.every((x) => x.v === undefined || x.v === x.def)) return;
            const say = q[3] === 'theme' ? (v) => (v === 'same' ? p.sameLabel(q[1][0]) : p.themeName(cl(p), v)) : q[3];
            out.push({ key: 'set:' + q[0] + ':' + q[1][0], label: q[2](), value: say(all[0].v), was: q[1].length > 1 ? null : say(all[0].def), to: q[4], say, item: q[4] ? null : p.sitem(q[1][0]), v: all[0].v });
        });
        return out;
    }

    /* ---------------- rows with a value ---------------- */
    /** o: { off: why it can't be changed now, note(value): a line under the picture } */
    function sideRow(key, label, title, options, cur, set, pic, o) {
        const value = cur === null || cur === undefined ? '' : word(options, cur);
        if (o && o.off) return { key, label, value, off: true, look: () => ({ name: title, tone: C.amber, text: o.off, desc: L('Can\'t be changed now') }) };
        return { key, label, value, side: { title, cur, options, pic, set, note: o && o.note } };
    }
    const unitsRow = (p) => sideRow('units', L('Units'), L('Units'), [['metric', L('km/h') + ', °C, ' + L('bar')], ['us', 'mph, °F, psi']], p.sget('units'), (x) => p.sset('units', x), (x) => X.bigTheme(p, 'track', { us: x === 'us' }));
    /** The model he has or had since the app started; the M135i's where the engine is set as that car's. */
    function badge(p) {
        const e = cl(p), now = p.get(e, 'badge') || 'none';
        if (now !== 'none') p.simpleBadge = now;
        const model = p.simpleBadge || (p.sget('engineNm') === 450 && p.sget('engineKw') === 225 ? 'M135i' : null);
        const pic = (v) => {
            const m = v === 'more' ? now : v, all = X.bigTheme(p, 'mview');
            // the picture of M view has a badge baked in: his own model over it
            return (cv, x, y, w, h) => { all(cv, x, y, w, h); scene.onCluster(x, y, w, h, (a, b, cw) => {
                const k = cw / 888, t = badges.text(m, p.get(e, 'badgeBMW') === true);
                cv.fillRect(a + 380 * k, b + 29 * k, 128 * k, 19 * k, '#000000');
                if (t) cv.text(t, a + 444 * k, b + 43 * k, 14 * k, '#aab4c2', { align: 'center', literal: true });
            }); };
        };
        return sideRow('badge', L('Badge on the dials'), L('Badge on the dials'), (model ? [[model, model]] : []).concat([['none', L('No badge')], ['more', L('Another model'), true]]), now,
            (x) => (x === 'more' ? p.open({ v: 'badge' }) : p.set(e, 'badge', x)), pic);
    }
    const holiday = (p) => sideRow('holiday', L('Holiday themes'), L('Holiday themes'), [['off', L('Switched off')], ['auto', L('By themselves, by the date')], ['newyear', L('New Year')], ['xmas', L('Christmas')], ['thanks', L('Thanksgiving Day')], ['july4', L('4 July')]],
        p.sget('holiday'), (x) => p.sset('holiday', x));
    const language = (p) => sideRow('language', L('Language'), L('Language'), [['auto', L('As in iDrive')], ['ru', 'Русский'], ['en', 'English']], p.kget('uiLanguage'), (x) => p.kset('uiLanguage', x));
    /** What 0.46.0 draws on the two displays with the setting so (hud_words.js): as the page, the HUD stays in English. */
    const spoken = (v) => L(v === 'ru' || (v !== 'en' && PT.lang() === 'ru') ? (v === 'ru' ? 'Dials and HUD: words in Russian' : 'Dials: words in Russian, HUD: in English') : v === 'en' ? 'Dials and HUD: words in English' : 'Words in English, some warnings in Russian');
    const labels = (p) => sideRow('labels', L('Labels on the displays'), L('Labels on the displays'), [['auto', L('Same as the page')], ['ru', 'Русский'], ['en', 'English']], p.sget('labelLang') || 'auto', (x) => p.sset('labelLang', x), (x) => X.bigTheme(p, 'track', { words: x }), { note: spoken });
    function moreRows(p) {
        const list = changed(p).map((q) => (q.item ? sideRow(q.key, q.label, q.label, q.item.options.map((o) => [o[0], q.say(o[0])]), q.v, (x) => p.sset(q.item.key, x)) : { key: q.key, label: q.label, value: q.value, chev: true, run: () => p.open(Object.assign({}, q.to)),
            look: () => ({ name: q.label, lines: [[L('Now'), q.value]].concat(q.was === null ? [] : [[L('As set at first'), q.was]], [[L('You set this yourself'), '']]), desc: L('Press: the former page, where it is set') }) }));
        return [unitsRow(p)].concat(X.alive(cl(p)) ? [badge(p)] : [], [holiday(p), language(p)], p.sitem('labelLang') ? [labels(p)] : [], list.length ? [{ head: L('You changed') }] : [], list);
    }
    function moreRow(p) {
        const list = changed(p), u = unitsRow(p), b = X.alive(cl(p)) ? badge(p) : null;
        const all = [u].concat(b ? [b] : [], list), more = all.length - 6;
        return { value: list.length ? L('you changed: {0}', list.length) : '',
            look: () => ({ name: L('Fine tuning'), lines: all.slice(0, 6).map((r) => [r.label, r.value]), desc: more > 0 ? L('And {0} more: press', more) : L('The rest stands as it was') }) };
    }

    /* ---------------- «HUD» ---------------- */
    const curHud = (p) => (isOff(hd(p), p) ? 'off' : p.chosen(hd(p)));
    /** set, s, late: as page_simple.js pick(). */
    function pickHud(p, name, set, s, late) {
        const e = hd(p), now = X.scopeOf(p, e), one = set || X.oneOf(s || now);
        if (!set && s && !X.stillSo(s, now)) { p.kick(); return; }
        if (name === 'off' && (isOff(e, p) || !one)) { if (!isOff(e, p)) p.setOn(e, false); return; }
        const key = X.aim(p, e, name, one, !!set, () => pickHud(p, name, set, null, true));
        X.turnsOn(p, e, name, one, (more) => p.chooseLayout(e, key, name, undefined, more), late);
    }
    function hudRow(p, name, cur, map, s) {
        const e = hd(p), is = name === cur, b = is ? null : X.needs(p, e, name), g0 = is && !map ? X.notUp(p, e) : null;
        const foot = is ? (map && name !== 'off' ? [L('Shows once the map is gone'), C.blueHi] : [L('On the HUD now'), C.live]) : b === 'refused' ? [L('Taken off after a failure'), C.amber] : [b === 'new' ? L('Press: its trial comes first') : L('Press to set it'), C.dim];
        return { key: name, label: X.hudName(p, name), on: is, thumb: (cv, x, y, w, h) => X.hudPic(p, cv, name, 'small', x, y, w, h), run: () => { const go = () => pickHud(p, name, undefined, s); if (is) X.again(p, e, name, true, go); else go(); },
            look: () => Object.assign({ pic: (cv, x, y, w, h) => X.hudPic(p, cv, name, 'big', x, y, w, h), name: X.hudName(p, name), desc: X.hudLine(p, name), foot: foot[0], tone: foot[1] }, g0) };
    }
    function hudRows(p) {
        const e = hd(p), s = X.scopeOf(p, e), cur = curHud(p), have = p.looks(e).concat('off'), known = T.HUDS.map((x) => x[0]), map = X.hudMap(p);
        const list = known.filter((v) => have.indexOf(v) >= 0).concat(have.filter((v, i) => known.indexOf(v) < 0 && have.indexOf(v) === i));
        return [sideRow('turns', L('Turns'), L('Turns'), [['route', L('The whole route')], ['near', L('Before a turn')], ['off', L('None')]], p.get(e, 'navDirections'), (x) => p.set(e, 'navDirections', x))]
            .concat(list.map((n) => hudRow(p, n, cur, map, s)));
    }
    function hudNote(p) {
        const e = hd(p);
        if (X.hudMap(p)) return L('the map is there now, the layout waits');
        const s = X.scopeOf(p, e);
        return s.all ? '' : s.mode ? L('changes it for {0}', s.mode) : L('until the drive mode is known');
    }

    /* ---------------- «Карта телефона», «Камеры» ---------------- */
    const placeRow = (kind, w, is, o) => Object.assign({ key: w, label: L(X.WHERE[w]), on: is, two: true, thumb: (cv, x, y, tw, th, bg) => scene.pair(cv, kind, on(w), x, y, tw, th, bg) }, o);
    function mapRows(p, v) {
        const m = X.mapNow(p), M = p.mapPage, cur = m.known ? X.where(m) : null, note = M && p.woc ? M.showNote(p) : L('no link to Maps on cluster'), s = X.mapSeen(p, m), none = X.noWindow(p);
        const rows = PLACES.map((w) => {
            const is = w === cur, bmw = is && m.bmw, said = v.showWhy && v.tried === w ? v.showWhy.text : '';
            const foot = said || note ? [X.cap(X.said(said || note)), C.amber] : bmw ? [L('Press: in the themes too'), C.blueHi] : is ? [s.foot, s.tone] : [L('Press to set it'), C.dim];
            return placeRow('map', w, is, { off: !!note, run: note ? null : () => { v.tried = w; if (!is || bmw) M.setPlace(p, v, w); },
                // where it is set now: as it is seen; another place: as it would be, and a theme without a window for the map stays without it
                look: () => ({ pic: X.placePic(p, bmw ? Object.assign({ bmw }, on(w)) : is ? s.at : { cluster: on(w).cluster && !none, hud: on(w).hud }), name: L(X.WHERE[w]),
                    desc: bmw ? L('With BMW\'s own dials only, not in the themes') : is ? s.desc : on(w).cluster && none ? none : L(X.MAP_LINE[w]), foot: foot[0], tone: foot[1] }) });
        });
        const when = p.woc ? p.woc.shown('hud_map_when') : null, can = when === 'always' || when === 'route';
        const why = note || (!can ? L('This version of Maps on cluster can\'t do it') : p.woc.can('render').ok ? '' : L('Can\'t be changed now'));
        rows.push(sideRow('when', L('Map on the HUD'), L('Map on the HUD'), [['always', L('Always')], ['route', L('With a route')]], can ? when : null, (x) => {
            // the engine did not take it: said, else the row is as it was and nobody knows why
            if (!p.woc.hudWhen(x)) p.ask({ title: L('Map on the HUD'), lines: [X.cap(X.said(M ? M.showNote(p) : '') || L('The map did not take it: try in a minute')) + '.'], yes: L('Got it'), one: true, run() {} });
            p.kick();
        },
            () => (cv, x, y, w, h) => X.hudPic(p, cv, 'map', 'big', x, y, w, h), { off: why && X.cap(X.said(why)) }));
        // the map is lost: the engine's own restart of CarPlay with the former page's question and rules (page_map.js askRestart) where it can be done now;
        // else, and out of reach, that view, which says what is in the way
        if (m.lost || note) {
            const back = m.lost && M && p.woc && p.woc.can('restart').ok, rs = m.lost && M ? M.restartSaid(p) : null, no = m.lost && v.why ? PT.mapWhy(v.why.why, v.why.n) : '';
            const first = { key: 'help', label: m.lost ? L('Bring it back') : L('What is wrong with the map'), amber: true, first: true, value: m.lost ? L('no link') : '', chev: true, run: () => { if (back) M.askRestart(p, v); else p.open({ v: 'map' }); } };
            const foot = rs ? [X.cap(rs[0]), rs[2] === 'amber' ? C.amber : C.blueHi] : no ? [X.cap(no), C.amber] : back ? [L('Press: CarPlay starts anew'), C.amber] : [L('Not back by itself? Connect the phone again'), C.amber];
            first.look = m.lost ? () => ({ pic: X.placePic(p, {}), name: L('No map from the phone'), desc: L('The dials and the HUD work without it'), foot: foot[0], tone: foot[1] })
                : () => ({ name: L('What is wrong with the map'), tone: C.amber, text: [X.cap(X.said(note)), L('The dials and the HUD work without it')].join('. ') + '.', desc: L('Press to open') });
            rows.unshift(first);
        }
        return rows;
    }
    function camsRows(p) {
        const cur = X.camsNow(p), not = X.camsWhy(p), cam = (w, x) => X.placePic(p, Object.assign({ kind: 'cam', metres: X.metresOf(p, x) }, on(w)));
        // asked at the press: the row may have been drawn before Cat Link got them
        const theirs = () => PL.theirs(p, 'cams'), more = () => (theirs() ? L('Which and from how far: in Cat Link') : not && not.color === C.amber ? '' : L('This takes a few seconds.').replace(/\.$/, ''));
        const mine = () => { if (X.camsGiven(p)) p.ask({ title: L('Speed cameras ahead'), lines: [X.whose(p), more()].filter(Boolean).map((t) => t + '.'), yes: L('Got it'), one: true, run() {} }); return !X.camsGiven(p); };
        const set = (w) => { if (!mine()) return; if (w === 'none') { p.kset('camsOn', false); return; } p.kset('camsWhere', w); p.kset('camsOn', true); };
        // Cat Link has them (or is letting go): what is so, and not a row that would set it; the way to all of it first
        if (X.camsGiven(p)) {
            const say = not ? not.text : cur === 'none' ? L('So it is now') : X.whose(p), tone = not ? not.color : C.live;
            return [{ key: 'link', label: X.whose(p), amber: !!not && not.color === C.amber, chev: true, first: true, run: () => p.open({ v: 'cams' }), look: () => ({ pic: cam(cur), name: X.whose(p), desc: more(), foot: not ? not.text : L('Press: the former page, where it shows'), tone: not ? not.color : C.dim }) }]
                .concat(PLACES.map((w) => placeRow('cam', w, w === cur, { off: true, run: null, look: () => ({ pic: cam(w), name: L(X.WHERE[w]), desc: L(X.CAM_LINE[w]), foot: w === cur ? say : L('Can\'t be changed now'), tone: w === cur ? tone : C.dim }) })));
        }
        const warn = p.kget('camsWarn'), m = (n) => [n, L('{0} m', n)];
        return PLACES.map((w) => placeRow('cam', w, w === cur, { run: () => { if (w !== cur) set(w); }, look: () => ({ pic: cam(w), name: L(X.WHERE[w]), desc: L(X.CAM_LINE[w]),
            foot: w !== cur ? L('Press to set it') : not ? not.text : L('So it is now'), tone: w !== cur ? C.dim : not ? not.color : C.live }) }))
            .concat(sideRow('warn', L('Warn from'), L('Warn from'), [['auto', L('15 seconds')], m(300), m(500), m(1000)], warn === undefined || warn === null || warn === 'auto' ? 'auto' : Number(warn), (x) => { if (mine()) p.kset('camsWarn', x); }, (x) => cam(cur === 'none' ? 'both' : cur, x === 'auto' ? 0 : x)));
    }

    const VIEWS = {
        simpleHud: { title: () => 'HUD', note: hudNote, rows: hudRows },
        // the sockets of Maps on cluster are held only while the view shows, as for the former page's (page_map.js sync)
        simpleMap: { title: () => L('Phone\'s map'), rows: mapRows, hook: (p, v) => { v.showWhy = null; v.why = null; if (p.mapPage) p.mapPage.sync(p); } },
        simpleCams: { title: () => L('Speed cameras ahead'), rows: camsRows },
        simpleMore: { title: () => L('Fine tuning'), rows: moreRows },
    };
    return { VIEWS, moreRow, changed, pickHud };
};
module.exports.HIDDEN = HIDDEN;
