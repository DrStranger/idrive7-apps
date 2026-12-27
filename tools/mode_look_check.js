'use strict';
/**
 * mode_look_check.js - a drive mode's own colours in the cluster's themes (0.45.0; shared/hud.js _modeLook, _themeSet, _relook, _dress;
 * the "modes" of shared/hud_themes.js):
 *
 *   node tools/mode_look_check.js [--verbose]
 *
 * The real engine on tools/dash_engine.js's stand-in cluster-render and virtual clock. Every theme that has "modes":
 *   1. COMFORT -> SPORT -> SPORT PLUS -> ECO PRO: no layer made or dropped, something recoloured at once, each mode another picture
 *   2. back to COMFORT: every uniform and every picture as before the round
 *   3. the same when the theme is built in SPORT already, and at night
 *   4. the setting off: a mode changes nothing but its own word; another theme per mode (byMode) comes up in its mode's colours
 * One line per check, exit 1 on any failure. Node 8 or later.
 */
const crypto = require('crypto');
const path = require('path');
const { clock, engine, APP_JSON, SHARED } = require('./dash_engine')(process.env.ROOT);
const { THEMES } = require(path.join(SHARED, 'hud_themes.js'));
const VERBOSE = process.argv.indexOf('--verbose') >= 0;
const NIGHT = clock.NOON + 11 * 3600000;
let passed = 0, failed = 0;
const ok = (cond, what) => { if (cond) { passed++; if (VERBOSE) console.log('ok   ' + what); } else { failed++; console.log('FAIL ' + what); } };
const options = APP_JSON.settings.find((s) => s.key === 'c_hudLayout').options.map((o) => o[0]).filter((n) => n !== 'off');
const FES = 'de.bmw.infotainment.drivingexcitement.FES', FIELD = 'statusFESVehicleDynamicSwitchHMI';
const MODES = { comfort: 4, sport: 1, sportplus: 2, eco: 7 };

/** What stands on the cluster now: each layer's uniforms and each text's picture, as the engine last sent them. */
function watch(h) {
    const uni = new Map(), calls = { made: 0, dropped: 0, uniform: 0, pixels: 0 }, idOf = new Map(), n = { id: 0 };
    const key = (c, ref) => { let m = idOf.get(c); if (!m) idOf.set(c, m = new Map()); if (!m.has(ref)) m.set(ref, ++n.id); return m.get(ref); };
    h.clients.forEach((c) => {
        ['image', 'effect', 'asset', 'drop', 'uniform', 'pixels'].forEach((k) => {
            const was = c[k].bind(c);
            c[k] = (...a) => {
                const r = was(...a);
                if (k === 'uniform') { calls.uniform++; uni.set(key(c, a[0]) + '.' + a[1], JSON.stringify(a[2])); } else if (k === 'pixels') calls.pixels++;
                else if (k === 'drop') { calls.dropped++; const p = key(c, a[0]) + '.'; uni.forEach((v, u) => { if (u.indexOf(p) === 0) uni.delete(u); }); } else calls.made++;
                return r;
            };
        });
    });
    return {
        calls,
        zero() { Object.keys(calls).forEach((k) => { calls[k] = 0; }); },
        shot() {
            const out = {};
            uni.forEach((v, k) => { out['u ' + k] = v; });
            h.widgets.forEach((x, id) => { if (x.px) out['p ' + id] = crypto.createHash('sha1').update(x.px).digest('hex').slice(0, 12); });
            return out;
        },
    };
}
// a uniform sent as 0,0,0 is one that was never sent: the shader's own colour (hud.js _lookColor)
const val = (o, k) => (o[k] === undefined || o[k] === '[0,0,0]' ? '' : o[k]);
const diff = (a, b) => Object.keys(Object.assign({}, a, b)).filter((k) => val(a, k) !== val(b, k));
const say = (l) => l.slice(0, 6).join(', ') + (l.length > 6 ? ' ... ' + l.length : '');

(async () => {
    const mode = async (E, m) => { E.signals.feed(FES, FIELD, { actualValueModeDrivingExperience: MODES[m] }); await clock.tick(700); };
    const start = async (values, night) => {
        clock.at(night ? NIGHT : clock.NOON);
        const E = await engine({ clock: { offset: () => 60, place: () => ({ lat: 50, lon: 10 }), on() {}, onChange() {} }, values: Object.assign({ c_nightDim: 'auto' }, values) });
        E.W = watch(E.h);
        return E;
    };
    const plain = [], themed = [];
    for (const name of options) {
        const E = await start({});
        await mode(E, 'comfort');
        await E.pick(name, 700);
        await E.map(true);                 // no song: its time would run on between two looks
        await clock.tick(1500);
        const T = THEMES[E.h.themeName];
        if (!T || !T.modes) { plain.push(name); E.stop(); await clock.tick(100); continue; }
        themed.push(name);
        const base = E.W.shot(), seen = {};
        for (const m of ['sport', 'sportplus', 'eco']) {
            E.W.zero();
            await mode(E, m);
            const c = E.W.calls, s = E.W.shot();
            ok(c.made === 0 && c.dropped === 0, name + ', ' + m + ': no layer made (' + c.made + ') or dropped (' + c.dropped + ')');
            ok(c.uniform > 0, name + ', ' + m + ': its shapes take the colours (' + c.uniform + ' uniforms, ' + c.pixels + ' pictures)');
            seen[m] = JSON.stringify(s);
            ok(diff(base, s).filter((k) => /^u /.test(k)).length > 0, name + ', ' + m + ': not as in COMFORT');
        }
        ok(new Set(Object.keys(seen).map((k) => seen[k])).size === 3, name + ': the three modes are three pictures');
        await mode(E, 'comfort');
        const back = diff(base, E.W.shot());
        ok(back.length === 0, name + ': back in COMFORT everything is as it was' + (back.length ? ': ' + say(back) : ''));
        ok(E.errors().length === 0, name + ': no error' + (E.errors()[0] ? ': ' + E.errors()[0] : ''));
        E.stop();
        await clock.tick(100);
        // built in SPORT, and at night: the same picture as when the mode came later
        for (const night of [false, true]) {
            const A = await start({}, night), B = await start({}, night);
            for (const [e, first] of [[A, 'sport'], [B, 'comfort']]) {
                clock.at(night ? NIGHT : clock.NOON);
                await mode(e, first); await e.pick(name, 700); await clock.tick(1500);
            }
            await mode(B, 'sport');
            await clock.tick(1500);
            const cols = (e) => { const o = {}; ['fg', 'dim', 'arc', 'accent', 'head', 'line', 'bar', 'track'].forEach((k) => { o[k] = e.h.theme[k]; }); return JSON.stringify(o); };
            ok(A.h.modeLook === 'sport' && cols(A) === cols(B) && A.h.nightOn === night && B.h.nightOn === night, name + (night ? ', night' : ', day') + ': built in SPORT = switched to SPORT');
            A.stop(); B.stop();
            await clock.tick(100);
        }
    }
    console.log('themes with their own look per mode: ' + themed.join(', '));
    ok(plain.join() === 'stockmap', 'every theme has one but BMW + map, whose dials are BMW\'s: without ' + (plain.join(', ') || 'none'));

    const has = APP_JSON.settings.some((s) => s.key === 'c_modeLook');
    ok(has, 'the setting is there (c_modeLook)');
    if (has) {
        const E = await start({ c_modeLook: false });
        await mode(E, 'comfort');
        await E.pick('track', 900);
        await mode(E, 'sport');
        ok(E.h.modeLook === null && E.h.theme === THEMES.track, 'off: SPORT brings no colours');
        E.W.zero();
        await E.set('c_modeLook', true, 700);
        ok(E.h.modeLook === 'sport' && E.W.calls.made === 0 && E.W.calls.dropped === 0, 'switched on in SPORT: at once, without a rebuild');
        await E.set('c_modeLook', false, 700);
        ok(E.h.modeLook === null && E.h.theme === THEMES.track, 'and off again: the theme\'s own colours');
        E.stop();
        await clock.tick(100);
    }
    const E = await start({ c_byMode: true, c_inComfort: 'track', c_inSport: 'gt3', c_inEco: 'track' });
    await mode(E, 'comfort'); await clock.tick(900);
    await mode(E, 'sport'); await clock.tick(900);
    ok(E.h.activeName === 'gt3' && E.h.modeLook === 'sport', 'another theme per mode: GT3 comes up in SPORT\'s colours (' + E.h.activeName + ', ' + E.h.modeLook + ')');
    E.stop();
    console.log(passed + ' ok, ' + failed + ' failed');
    process.exit(failed || clock.thrown.length ? 1 : 0);
})().catch((e) => { console.log('FAIL ' + (e && e.stack || e)); process.exit(1); });
