'use strict';
/**
 * Cat Link: records the trips, sends them to the owner's server and is paired with it, in place of Cat Clusters and only after his press there and here
 * (docs/DEVELOPING.md «Cat Link»). It draws nothing on the instrument cluster or the HUD and sends nothing on the diagnostic link: tools/cat_link_names_check.js
 * stops a build that could.
 *
 *   grant.js      who does what: Cat Clusters' word, our flash, «Взять», the question before recording without Cat Clusters
 *   neighbour.js  which Cat Clusters stands beside us         adopt.js     what it hands over, into its places
 *   values_in.js  the engine units' values and the runs       wishes.js    its helper's Wi-Fi scan, its log and the map's, for us
 *   standing.js   parked, by our own eyes                     turn.js      the route's next turn
 *   cams_out.js   the speed cameras: decided here, drawn by Cat Clusters            memory.js    is there room for a second camera base
 *   diary.js      how far a trip was, when the server was last heard, since when something of the trips is lost
 *   page.js       the page: facts.js what is so, lines.js what is said of it, words.js, pictures.js
 * The recorder, its store and the uploader are Cat Clusters' own files (shared/). Every part starts by itself: a broken one stops no other.
 */
const path = require('path');
const mgu = require('./kit/mgu');

const KEPT_S = 10;
let made = null;
const tagged = (log, tag) => ['error', 'warn', 'info', 'debug'].reduce((o, l) => { o[l] = (...a) => (log[l] || log.info).apply(log, [tag].concat(a)); return o; }, {});

/** 'cat-link/0.1.0 (cat-clusters/0.46.0)': the server knows both by it. */
const agentOf = (ours, theirs) => 'cat-link/' + ours + (/^[0-9.]{1,16}$/.test(theirs || '') ? ' (cat-clusters/' + theirs + ')' : '');

function make(base) {
    if (made) return made;
    const u = made = { grant: null, neighbour: null, recorder: null, up: null, store: null, clock: null, standing: null, values: null, wishes: null, turn: null, cams: null, faults: null, diary: null, unkept: false, version: base.spec.version };
    const { dataDir, settings, spec } = base, version = spec.version, log = tagged(base.log, '[rec]');
    const part = (name, fn) => { try { fn(); } catch (e) { base.log.error(name + ' failed to start: ' + (e && e.stack || e)); } };

    const Neighbour = require('./neighbour'), Grant = require('./grant');
    u.neighbour = new Neighbour({ log: base.log, version });
    u.grant = new Grant({ dataDir, version, log: base.log, settings, neighbour: u.neighbour });
    const hub = new (require('./signal_hub'))(base.signals, base.log);
    part('clock', () => { u.clock = new (require('./car_clock'))({ hub, settings, dataDir, log: base.log }); });
    part('recorder', () => {
        const Recorder = require('./recorder'), Uploader = require('./rec_upload');
        const link = Recorder.uplink({ dataDir, spec, log, Uploader, tripOpen: () => !!(u.recorder && u.recorder.trip), logPath: path.join(dataDir, 'cat_link.log'), agent: agentOf(version, null) });
        const rec = new Recorder({ hub, settings, log, dataDir, spec, Uploader, clock: u.clock, store: link.store, uplink: link.up, given: () => !u.grant.may('rec'),
            // a row is written by this timer: whose the recording is, is looked at first; that a trip has begun or ended is said at once
            setTimeout: (fn, ms) => setTimeout(() => { u.grant.glance(); fn(); u.grant.told(); }, ms) });
        if (rec.broken || !link.up) throw new Error('no recorder');
        u.recorder = rec; u.up = link.up; u.store = link.store;
    });
    // after the recorder: these join its subscriptions
    part('standing', () => { u.standing = new (require('./standing'))({ hub, log: base.log }); });
    const rec = u.recorder;
    if (rec) {
        part('turn', () => { u.turn = new (require('./turn'))(); u.turn.start(); rec.setTurnSource(() => u.turn.now()); });
        part('wishes', () => {
            const Seek = require('./wifi_seek'), w = u.wishes = new (require('./wishes'))();
            u.up.setMapLog(() => w.wantMaps());
            // it has no trips of its own any more, and so no moment to send its log
            u.up.setExtraLog('cat_clusters.log', () => w.wantLog());
            rec.setSeek(new Seek({ log, up: u.up, scan: () => w.wantScan(), moving: () => !u.standing || u.standing.moving(),
                wants: () => u.up.view().paired === true && (!!rec.trip || u.store.stats().unsentSegs > 0) }));
        });
        part('values', () => { u.values = new (require('./values_in'))({ recorder: rec }); });
        part('diary', () => { u.diary = new (require('./diary'))({ dataDir, recorder: rec, up: u.up, store: u.store, standing: u.standing }); });
        const trip = () => !!rec.trip || !!(u.grant.word && u.grant.word.trip === true);
        part('cams', () => {
            const Cams = require('./cams_out'), Memory = require('./memory');
            u.cams = new Cams({ hub, settings, dataDir, version, log: tagged(base.log, '[cams]'), up: u.up, grant: u.grant, standing: u.standing, turn: u.turn, trip, memory: new Memory() }).open();
        });
        // the courier of «Ошибки» (shared/faults_job.js): one for each time that it is ours; silent until the server knows this car
        const courier = () => { const Job = require('./faults_job'); return new Job({ up: u.up, dataDir, log: base.log, mute: true }); };
        const faults = (on, sweep) => {
            if (on && !u.faults) { u.faults = courier(); u.faults.start(); }
            if (!on && (u.faults || sweep)) { const j = u.faults || courier(); u.faults = null; j.stop(); j.leave(); }
        };
        const adopt = require('./adopt'), facts = require('./facts'), places = { dataDir, settings, recorder: rec, up: u.up };
        // the address, the key and the pairing as they are in memory: do they lie on the flash? Twice not: the page says so
        let n = 0, no = 0;
        u.kept = () => { adopt.ground(dataDir); const ok = adopt.kept(places); no = ok ? 0 : no + 1; u.unkept = no > 1; return ok; };
        // the roles first, by the word that is there: a recorder that starts before it would stand still for nothing, or not stand still
        u.grant.start({ recorder: rec, wishes: u.wishes, cams: u.cams, faults, tell: () => facts.tell(u), paired: () => { const v = u.up.view(); return v.paired === true && v.state !== 'refused'; }, adopt: (h) => adopt(h, places), ground: () => adopt.ground(dataDir) });
        rec.start();
        if (u.values) u.values.start();
        const each = setInterval(() => { u.up.agent = agentOf(version, u.neighbour.version); if (u.cams) u.cams.step(); if (u.diary) u.diary.step(); if (++n % KEPT_S === 0) part('server.json', () => u.kept()); }, 1000);
        if (each.unref) each.unref();
        u.up.agent = agentOf(version, u.neighbour.version);
    } else u.grant.start({});            // nothing is held then: Cat Clusters says that nobody records
    process.on('exit', () => { [u.values, u.turn, u.faults, u.cams, rec, u.grant].forEach((x) => { try { if (x) x.stop(); } catch (e) { /* exiting anyway */ } }); });
    return u;
}

mgu.run({
    // «Start with the car» off: nothing runs until the app is opened
    background(bg) { return bg.settings.get('autoStart') === false ? null : make(bg); },
    start(ctx) { require('./page')(ctx, ctx.background || make(ctx)); },
});
