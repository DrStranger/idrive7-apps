'use strict';
/**
 * mode_roles_check.js - what a drive mode's colours are worth on each cluster theme, and a readout whose sensor never comes (0.45.0;
 * shared/hud_themes.js "modes", shared/hud.js dimTheme, slotSensor):
 *
 *   node tools/mode_roles_check.js [theme ...] [--verbose]
 *
 * The real engine on tools/dash_engine.js's stand-in cluster-render and virtual clock.
 *   1. every theme but BMW + map (its dials are BMW's) has colours for sport, sportplus and eco, and each changes at least two roles its
 *      layout really reads while it is drawn (a mode in a role nothing draws with would be seen by nobody)
 *   2. by day and by night: dark words on a coloured header strip at 4.5:1 or better, a text in the mode's colour or in the small grey
 *      too, on the black behind it; the red zone stays red (the bar's own or the theme's "hot")
 *   3. a layout's slot with an "else": its own sensor while it is waited for, the other one when nothing came in 25 s with the engine
 *      running, its own again with its first value; one the driver picked stays, value or not; no engine, no change; a demo drive's values are not the car's
 * One line per check, exit 1 on any failure. Node 8 or later.
 */
const path = require('path');
const { clock, engine, APP_JSON, SHARED, APP } = require('./dash_engine')(process.env.ROOT);
const { THEMES } = require(path.join(SHARED, 'hud_themes.js'));
const VERBOSE = process.argv.indexOf('--verbose') >= 0;
const ONLY = process.argv.slice(2).filter((a) => a.charAt(0) !== '-');
const NIGHT = clock.NOON + 11 * 3600000, MIN = 4.5, MODES = ['sport', 'sportplus', 'eco'];
const FES = 'de.bmw.infotainment.drivingexcitement.FES', FIELD = 'statusFESVehicleDynamicSwitchHMI', ACT = { comfort: 4, sport: 1, sportplus: 2, eco: 7 };
let passed = 0, failed = 0;
const ok = (cond, what, more) => { if (cond) { passed++; if (VERBOSE) console.log('ok   ' + what); } else { failed++; console.log('FAIL ' + what + (more ? ': ' + more : '')); } };
const options = APP_JSON.settings.find((s) => s.key === 'c_hudLayout').options.map((o) => o[0])
    .filter((n) => n !== 'off' && n !== 'stockmap' && (!ONLY.length || ONLY.indexOf(n) >= 0));
const lum = (c) => [0.2126, 0.7152, 0.0722].reduce((s, w, i) => { const v = c[i] / 255; return s + w * (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)); }, 0);
const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const J = JSON.stringify;

/** The roles the shown layers read from the theme when they are dressed (and the header strips' own: { role: true }). */
function reads(h) {
    const seen = {}, own = h.theme;
    h.theme = new Proxy(own, { get(t, k) { if (typeof k === 'string') seen[k] = true; return t[k]; } });
    h.widgets.forEach((x) => { if (x.w.type === 'text' || x.w.type === 'icon') h._update(x, clock.now(), true); else h._dress(x); });
    h.theme = own;
    return seen;
}
/** The roles dark words stand on: each header strip's; the texts' roles on black. */
function roles(layout) {
    const strips = {}, texts = {}, W = layout.widgets.filter((w) => !/^alert_/.test(w.id));
    const strip = (b) => { if (b && b.head >= 20) strips[b.headColor || 'head'] = true; };
    W.forEach((w) => { strip(w); (w.boxes || []).forEach(strip); });
    W.filter((w) => w.type === 'text').forEach((w) => [w.color, w.color2].forEach((r) => { if (typeof r === 'string' && r !== 'ink') texts[r] = true; }));
    return { strips: W.some((w) => w.color === 'ink') ? Object.keys(strips) : [], texts: Object.keys(texts) };
}

(async () => {
    const start = async (night) => {
        clock.at(night ? NIGHT : clock.NOON);
        return engine({ clock: { offset: () => 60, place: () => ({ lat: 50, lon: 10 }), on() {}, onChange() {} }, values: { c_nightDim: 'auto' } });
    };
    const mode = async (E, m) => { E.signals.feed(FES, FIELD, { actualValueModeDrivingExperience: ACT[m] }); await clock.tick(700); };

    for (const name of options) {
        const E = await start(false), h = E.h;
        await mode(E, 'comfort');
        await E.pick(name, 900);
        await clock.tick(1200);
        const T = THEMES[h.themeName] || {}, has = T.modes || {};
        ok(MODES.every((m) => has[m]), '1 ' + name + ': colours for SPORT, SPORT PLUS and ECO', MODES.filter((m) => !has[m]).join(', ') + ' missing');
        const used = reads(h), few = MODES.map((m) => {
            const o = has[m] || {}, ch = Object.keys(o).filter((k) => used[k] && J(o[k]) !== J(T[k]));
            return { m, ch };
        });
        ok(few.every((f) => f.ch.length >= 2), '1 ' + name + ': each changes two roles or more that the layout draws with (' + few.map((f) => f.m + ' ' + f.ch.length).join(', ') + ')',
            few.map((f) => f.m + ' [' + f.ch.join(' ') + ']').join(', '));
        E.stop();
        await clock.tick(100);
        // the contrasts: as the engine has the colours, by day and by night
        const L = JSON.parse(require('fs').readFileSync(path.join(APP, 'panel', 'layouts', name + '.json'), 'utf8')), R = roles(L), bad = [];
        for (const night of [false, true]) {
            const N = await start(night);
            await mode(N, 'comfort');
            await N.pick(name, 900);
            for (const m of ['comfort'].concat(MODES)) {
                await mode(N, m);
                const t = N.h.theme, at = (night ? 'night ' : 'day ') + m + ' ';
                if (N.h.nightOn !== night) bad.push(at + 'not ' + (night ? 'night' : 'day'));
                const own = m === 'comfort' ? T : has[m] || {};
                R.strips.filter((r) => t[r] && (m === 'comfort' ? r === 'head' || r === 'accent' : own[r])).forEach((r) => { const c = contrast(t[r], t.ink); if (c < MIN) bad.push(at + 'ink on ' + r + ' ' + c.toFixed(1)); });
                R.texts.filter((r) => t[r] && (r === 'dim' || (m !== 'comfort' && own[r]))).forEach((r) => { const c = contrast(t[r], [0, 0, 0]); if (c < MIN) bad.push(at + r + ' on black ' + c.toFixed(1)); });
                if (J(t.hot) !== J(T.hot) || (t.bar && T.bar && [J(T.bar.high), J(T.hot.slice(0, 3))].indexOf(J(t.bar.high.slice(0, 3))) < 0)) bad.push(at + 'another red: ' + J([t.hot, t.bar && t.bar.high]));
            }
            N.stop();
            await clock.tick(100);
        }
        ok(!bad.length, '2 ' + name + ': header words and the mode\'s texts at ' + MIN + ':1 or better, day and night, the red as it was', bad.join('; '));
    }

    // 3. a readout that never comes
    const names = ['track', 'retro80s', 'dyno'].filter((n) => !ONLY.length || ONLY.indexOf(n) >= 0);
    for (const name of names) {
        const E = await start(false), h = E.h, vals = {}, car = { rpm: 0 };
        const data = h.car.data.bind(h.car), token = h._token.bind(h);
        h.car.data = () => Object.assign({}, data(), { demo: !!car.demo, rpm: car.rpm });
        h._token = (t) => (vals[t] !== undefined ? vals[t] : token(t));
        await mode(E, 'comfort');
        await E.pick(name, 900);
        const S = h.layoutSlots.filter((s) => s.else), shown = () => S.map((s) => h.slotSensor(name, s.id, h.layoutSlots).id).join();
        const mine = S.map((s) => s.default).join(), other = S.map((s) => s.else).join();
        S.forEach((s) => { vals[s.default] = '--'; });
        ok(S.length > 0 && S.every((s) => h.layoutSlots.every((o) => o.default !== s.else)), '3 ' + name + ': the other sensor is not one the theme shows already', mine + ' > ' + other);
        await clock.tick(40000);
        const cold = shown();
        car.rpm = 900;
        await clock.tick(20000);
        const early = shown();
        await clock.tick(8000);
        const late = shown();
        ok(cold === mine && early === mine && late === other, '3 ' + name + ': ' + mine + ' waited for, then ' + other + ' in their place; not with the engine off', J({ cold, early, late }));
        // a demo drive invents every sensor: that is not the car's own value
        car.demo = true;
        S.forEach((s) => { vals[s.default] = '88'; });
        await clock.tick(8000);
        car.demo = false;
        S.forEach((s) => { vals[s.default] = '--'; });
        await clock.tick(1000);
        ok(shown() === other, '3 ' + name + ': after a demo drive still the other sensor', shown());
        const first = S[0], drawn = h.shownW.filter((w) => w.slot === first.id && /slotHead/.test(w.text || '')).map((w) => w.id)[0];
        const head = drawn && h.widgets.get(drawn) ? String(h.widgets.get(drawn).last) : '';
        const HEADS = { power: 'POWER', powerPct: 'POWER' };
        ok(!drawn || head.toUpperCase().indexOf(HEADS[first.else] || '?') >= 0, '3 ' + name + ': the box\'s heading says so too', drawn + ' ' + head);
        h.setSlot(name, first.id, first.default);
        await clock.tick(500);
        const picked = h.slotSensor(name, first.id, h.layoutSlots).id;
        h.setSlot(name, first.id, null);
        await clock.tick(500);
        const back = h.slotSensor(name, first.id, h.layoutSlots).id;
        vals[first.default] = '31';
        await clock.tick(1500);
        ok(picked === first.default && back === first.else && h.slotSensor(name, first.id, h.layoutSlots).id === first.default,
            '3 ' + name + ': one the driver picked stays with its dashes; the first value brings the theme\'s own back', J({ picked, back, now: h.slotSensor(name, first.id, h.layoutSlots).id }));
        ok(E.errors().length === 0, '3 ' + name + ': no error', E.errors()[0]);
        E.stop();
        await clock.tick(100);
    }
    console.log(passed + ' ok, ' + failed + ' failed');
    process.exit(failed || clock.thrown.length ? 1 : 0);
})().catch((e) => { console.log('FAIL ' + (e && e.stack || e)); process.exit(1); });
