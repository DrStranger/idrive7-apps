'use strict';
/**
 * drive_hash.js - what every built-in theme sends in one played drive, as a hash: run it on the tree before a change of the engine and
 * after it, and compare the two lists; the same lines mean that no theme changed by a byte.
 *
 *   node tools/drive_hash.js [cluster|hud]              ROOT=<another tree of this repository> node tools/drive_hash.js ...
 *
 * Each theme of app.json (and the test layouts) twice: a day in metric, then a night in US units with the driver camera and the
 * December colours; a song, the demo drive, the phone's map in and out of the window, an amber and a red warning. The clock is virtual
 * (tools/dash_engine.js), so two runs of one tree give the same lines. Plain Node 8 or later.
 */
const crypto = require('crypto');
const { clock, engine, APP_JSON } = require('./dash_engine')(process.env.ROOT);

const NIGHT = clock.NOON + 11 * 3600000;
const options = (key) => APP_JSON.settings.find((s) => s.key === key).options.map((o) => o[0]).filter((n) => n !== 'off');

(async () => {
    const list = (process.argv[2] === 'hud' ? [] : options('c_hudLayout').concat(['grid', 'mapcal']).map((n) => [false, n]))
        .concat(process.argv[2] === 'cluster' ? [] : options('h_hudLayout').map((n) => [true, n]));
    for (const [hud, name] of list) {
        for (const night of [false, true]) {
            const h = crypto.createHash('sha256'), conns = new Map();
            let n = 0, bytes = 0;
            const sent = (c, m) => {
                if (!conns.has(c)) conns.set(c, conns.size);
                const b = Buffer.isBuffer(m) ? m : Buffer.from(String(m));
                h.update(conns.get(c) + ':' + b.length + ':'); h.update(b);
                n++; bytes += b.length;
            };
            clock.at(night ? NIGHT : clock.NOON);
            const E = await engine({ hud, sent, clock: { offset: () => 60, place: () => ({ lat: 50, lon: 10 }), on() {}, onChange() {} },
                values: night ? { units: 'us', c_nightDim: 'auto', c_mapNight: '60', c_cameraNotch: true, holiday: 'xmas' } : {} });
            await E.pick(name, 500);
            await E.media('Песня', 'Artist');
            const played = E.h.demo.start(0);
            await clock.tick(12000);
            if (!hud) await E.map(true);
            await clock.tick(15000);
            if (!hud) {
                await E.warn({ head: 'CHECK CONTROL', title: 'Давление в шине', sub: 'Проверьте', red: false }, 3000);
                await E.warn({ head: 'STOP', title: 'Oil', sub: 'low', red: true }, 3000);
                await E.warn(null);
            }
            await clock.tick(15000);
            if (!hud) await E.map(false);
            await E.media(null);
            await clock.tick(22000);
            console.log([hud ? 'hud' : 'cluster', name, night ? 'night' : 'day', h.digest('hex').slice(0, 20), n, bytes, E.h.themeName, played ? 'played' : 'NOT PLAYED',
                E.errors().length || clock.thrown.length ? 'ERRORS ' + E.errors().concat(clock.thrown)[0] : 'ok'].join(' '));
            E.stop();
            await clock.tick(100);
        }
    }
    process.exit(0);
})().catch((e) => { console.log('FAIL ' + (e && e.stack || e)); process.exit(1); });
