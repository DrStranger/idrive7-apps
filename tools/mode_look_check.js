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
 *   4. at speed with a card up: a camera's grey box and a new best's green one keep their colour through a mode change, the shift
 *      lights' row stands as in a theme built in that mode, and no rev line or flash is sent as 0 in between
 *   5. 0.45.1: it goes out a few widgets a tick: never more than 40 uniforms, or 96 KB of pictures and one more picture, in 50 ms
 *   6. the setting off: a mode changes nothing but its own word; another theme per mode (byMode) comes up in its mode's colours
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
const CARDS = {
    'a camera\'s card': { kind: 'cam', code: 'n', head: 'CAMERA', title: 'Камера 60', sub: '300 m', red: false, bar: 0.5 },
    'a new best': { kind: 'run', tone: 'record', head: '0-100', title: '5.1 s', sub: 'best', red: false },
    'a run': { kind: 'run', head: '0-100', title: '5.4 s', sub: '', red: false },
};

/** What stands on the cluster now: each layer's uniforms and each text's picture, as the engine last sent them. */
function watch(h) {
    const uni = new Map(), sent = [], calls = { made: 0, dropped: 0, uniform: 0, pixels: 0, bytes: 0, big: 0 }, idOf = new Map(), n = { id: 0 };
    const key = (c, ref) => { let m = idOf.get(c); if (!m) idOf.set(c, m = new Map()); if (!m.has(ref)) m.set(ref, ++n.id); return m.get(ref); };
    h.clients.forEach((c) => {
        ['image', 'effect', 'asset', 'drop', 'uniform', 'pixels'].forEach((k) => {
            const was = c[k].bind(c);
            c[k] = (...a) => {
                const r = was(...a);
                if (k === 'uniform') { calls.uniform++; sent.push([key(c, a[0]) + '.' + a[1], JSON.stringify(a[2])]); uni.set(key(c, a[0]) + '.' + a[1], JSON.stringify(a[2])); } else if (k === 'pixels') { calls.pixels++; calls.bytes += a[2].length; calls.big = Math.max(calls.big, a[2].length); }
                else if (k === 'drop') { calls.dropped++; const p = key(c, a[0]) + '.'; uni.forEach((v, u) => { if (u.indexOf(p) === 0) uni.delete(u); }); } else calls.made++;
                return r;
            };
        });
    });
    return {
        calls, uni, sent,
        zero() { sent.length = 0; Object.keys(calls).forEach((k) => { calls[k] = 0; }); },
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
        // at speed, with a card up
        const data = E.h.car.data.bind(E.h.car);
        E.h.car.data = () => Object.assign({}, data(), { demo: false, rpm: 6300, speed: 87, oil: 95, coolant: 88, gear: 3, torque: 300 });
        for (const k of Object.keys(CARDS)) {
            await E.warn(null, 300); await E.warn(CARDS[k], 700);
            const card = () => { const o = []; E.h.widgets.forEach((x, id) => { if (x.toneBox) ['u_line', 'u_head'].forEach((u) => o.push(id + '.' + u + ' ' + x.c.layers.get(x.ref).uniforms['0:' + u].v)); }); return o; };
            await mode(E, 'eco');
            await mode(E, 'sport');
            const got = card();
            await E.warn(null, 300); await E.warn(CARDS[k], 700);
            const want = card(), off = got.filter((g, i) => g !== want[i]);
            ok(got.length > 0 && !off.length, name + ': ' + k + ' keeps its box\'s colours through a mode change' + (off.length ? ': ' + say(off) : ''));
        }
        await E.warn(null, 700);
        const before = new Map(E.W.uni);
        E.W.zero();
        E.h.driveMode = null; E.h._driveMode('eco', null, 'check', null);        // what goes out at once, before the next tick
        const last = {}, zero = (v) => /^\[0(,0)*\]$/.test(v), low = [];
        E.W.sent.forEach(([k, v]) => { last[k] = v; });
        E.W.sent.forEach(([k, v]) => { if (/\.u_(value|flash|road|lit)$/.test(k) && zero(v) && !zero(last[k]) && before.has(k) && !zero(before.get(k))) low.push(k); });
        ok(E.W.sent.length > 0 && !low.length, name + ': no rev line or flash goes to 0 for a moment' + (low.length ? ': ' + say(low) : ''));
        // what one tick sends of a mode change (standing still: nothing else moves)
        E.h.car.data = () => Object.assign({}, data(), { demo: false, rpm: 800, speed: 0, gear: 0, torque: 0 });
        await clock.tick(1500);
        let most = 0, over = 0, all = 0;
        const step = () => { const q = E.W.calls; most = Math.max(most, q.uniform); over = Math.max(over, q.bytes - q.big - 96 * 1024); all += q.uniform; E.W.zero(); };
        for (const m of ['sport', 'comfort', 'eco']) {
            E.W.zero(); E.h.driveMode = null; E.h._driveMode(m, null, 'check', null); step();
            for (let i = 0; i < 40; i++) { await clock.tick(50); step(); }
            ok(!E.h.relookQ, name + ', ' + m + ': the change is through after two seconds');
        }
        ok(all > 0 && most <= 40 && over <= 0, name + ': a mode change is spread over the ticks (at most ' + most + ' uniforms in one, pictures ' + (over > 0 ? over + ' bytes over' : 'inside the share') + ')');
        E.h.driveMode = null; E.h._driveMode('eco', null, 'check', null); await clock.tick(1000);
        const lights = () => { const o = []; E.h.widgets.forEach((x, id) => { if (x.w.type === 'lights') o.push(id + ' ' + x.c.layers.get(x.ref).uniforms['0:u_off'].v); }); return o.join(); };
        const lit = lights();
        E.h._rebuild(); await clock.tick(2500);
        ok(lit === lights(), name + ': the shift lights\' row stands as in a theme built in that mode (' + lit + ' / ' + lights() + ')');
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
