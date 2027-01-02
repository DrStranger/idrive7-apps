#!/usr/bin/env node
'use strict';
/**
 * cat_link_life_check.js - random lives of Cat Clusters' shared/link_desk.js with the real recorder and of the whole Cat Link, two processes (tools/lib/cat_link_bench.js):
 * drives, SIGKILLs (also in the middle of a write), hangs, sleeps and restarts of the head unit, the owner's three presses, a server that comes and goes.
 * link_life_check.js does the same for the desk beside a stand-in, over many more lives and with the cameras; here both ends are the real ones.
 *
 *   node tools/cat_link_life_check.js [--n=60] [--seed=1] [--jobs=1]      --one=SEED -v: one life with its steps
 *
 *   1  at every tenth of a second: never a row from both
 *   2  Cat Link writes no row before a press «Take over», and none after Cat Clusters has begun again until the next one
 *   3  45 s after the last trouble, both up and the car driving, one of them writes
 *   4  no piece leaves Cat Link's flash without a 2xx
 *   5  the cameras (a base on the played server, in two lives of three too little memory for a comparison, so that they go over within a life): never both services at once, nor
 *      both couriers of the fault list, but for the second in which a stopped one wakes
 *   7  a ledger of every row that Cat Link wrote, kept here: each is on the server, waits in the car, or its trip is counted as not whole (also with a small flash, a full one,
 *      and deaths in the middle of a write); a trip that is nowhere and in no count: none
 *   8  the car drives and nobody writes for 12 s, both up: Cat Link's page says so, and Cat Clusters' when the recording is given
 *   6  nobody warns and he is not told: Cat Clusters' page says that Cat Link is silent, Cat Link's that the cameras are, within SAID_MS
 */
const Bench = require('./lib/cat_link_bench');
const W = require('./lib/cat_link_world');
const cp = require('child_process');
const path = require('path');
const SAID_MS = 8000, TWO_MS = 1500;
const ROOT = process.env.ROOT || path.join(__dirname, '..');
const arg = (k, d) => { const a = process.argv.find((x) => x.indexOf('--' + k + '=') === 0); return a ? a.slice(k.length + 3) : d; };

async function life(seed, verbose) {
    let x = seed * 7919 + 1;
    const rnd = () => { x = (x * 48271) % 2147483647; return x / 2147483647; };
    for (let i = 0; i < 5; i++) rnd();
    const pick = (a) => a[Math.floor(rnd() * a.length)], b = new Bench({ root: ROOT, linkRoot: process.env.LINK_ROOT || ROOT }), bad = [], did = { cc: 0, link: 0, takes: 0, backs: 0, kills: 0, sent: 0, cams: 0, mute: 0 }, VALUES = { recOn: true, camsOn: true };
    const since = {}, lasts = (k, on) => { if (!on) { delete since[k]; return 0; } if (since[k] === undefined) since[k] = b.t; return b.t - since[k]; };
    const note = (t) => { if (verbose) console.log((b.t / 1000).toFixed(1) + ' ' + t); };
    let k = null, calm = 0, wrote = 0, taken = false, late = 0, files = [], dead = { cc: 0, link: 0 };
    const now = { cc: null, link: null };
    // the ledger: rows made, by trip; pieces that the server took
    const made = {}, sent = {};
    let whose = '';
    let trip = null, full = false;
    const book = (s, asks) => { if (s.link) { if (s.link.trip) trip = s.link.trip; if (s.link.rows.length && trip) made[trip] = (made[trip] || 0) + s.link.rows.length; } asks.forEach((a) => { if (a.app === 'link' && a.trip && a.rows !== null && a.st < 300) sent[a.trip + '|' + a.seq] = [a.trip, a.rows]; }); };
    try {
        b.cap = pick([null, null, null, 40000, 90000]);
        b.srv.net = rnd() < 0.5; b.cameras(); b.memory(pick([800, 120, 120]));
        await b.start('desk', VALUES); await b.start('link');
        for (let i = 0; i < 3000 && !bad.length; i++) {
            const o = { first: rnd() < 0.5 ? 'cc' : 'link', press: {}, die: {} };
            if (i % 5 === 0) {
                const r = rnd(), n = pick(['cc', 'link']);
                const hurt = (t) => { calm = b.t; note(t); };
                ['cc', 'link'].forEach((m) => { if (!b.p[m] && !dead[m]) { dead[m] = b.t + 500 + rnd() * 9000; did.kills++; hurt(m + ' is gone'); } });
                for (const m of ['cc', 'link']) if (!b.p[m] && b.t >= dead[m]) { dead[m] = 0; await (m === 'cc' ? b.start('desk', VALUES) : b.start('link')); hurt(m + ' starts'); if (m === 'link') lasts('gone', false); }
                if (r < 0.006) { hurt(n + ' killed'); await b.kill(n); } else if (r < 0.012) { o.die[n] = 1 + Math.floor(rnd() * 6); hurt(n + ' dies in a write'); } else if (r < 0.018 && b.p[n]) { b.freeze(n, true); hurt(n + ' hangs'); } else if (r < 0.06) { ['cc', 'link'].forEach((m) => { if (b.fz[m]) { b.freeze(m, false); hurt(m + ' wakes'); } }); } else if (r < 0.063 && k === null) { b.sleep(pick([60000, 9 * 3600000])); hurt('the head unit slept'); } else if (r < 0.066 && k === null) { hurt('the head unit restarts'); await b.reboot(); await b.start('desk', VALUES); await b.start('link'); dead = { cc: 0, link: 0 }; b.fz = {}; } else if (r < 0.09) { o.press.cc = 'give'; } else if (r < 0.16) { o.press.link = 'take'; } else if (r < 0.172) { o.press.cc = 'back'; } else if (r < 0.176) { b.srv.net = !b.srv.net; } else if (r < 0.179 && !full && b.p.link) { full = true; o.full = { link: Math.floor(rnd() * 12) }; hurt('the flash is full soon'); } else if (r < 0.2 && full) { full = false; o.full = { link: null }; hurt('there is room'); } else if (r < 0.26 && taken && now.link && now.link.up && !now.link.up.paired) { b.srv.net = true; o.press.link = 'code'; note('the page is opened, to pair'); } else if (r < 0.265) { b.srv.seg = pick([201, 500, 422, 201]); }
                if (k === null && rnd() < 0.06) { k = pick([0, 0, 200, 900]); calm = Math.max(calm, b.t); note('a drive'); }
            }
            o.ms = k === null ? 300 : 100;
            if (k === null) o.k = 1480 + i % 30; else { o.k = k++; if (k >= W.END * 10) { k = null; note('home'); } }
            o.say = i % 5 === 4;
            if (full) calm = b.t;
            const from = b.asks.length, s = await b.step(o), rows = (n) => (s[n] ? s[n].rows.length : 0);
            if (!b.p.link) full = false;
            book(s, b.asks.slice(from));
            if (s.link) { now.link = s.link; if (s.link.press === null && o.press.link === 'take') { taken = true; did.takes++; note('taken'); } if (s.link.up && s.link.up.code && !s.link.up.paired) { b.asks.filter((a) => a.pair && a.app === 'link').forEach((a) => { if (b.srv.keys.indexOf(a.pair.key_sha256) < 0) b.srv.keys.push(a.pair.key_sha256); }); } }
            if (s.cc) { now.cc = s.cc; if (o.press.cc === 'back' && s.cc.press === null) { did.backs++; note('back'); calm = b.t; } }
            if (rows('cc') && rows('link')) bad.push('a row from both');
            if (rows('link') && !taken) bad.push('Cat Link writes, and nobody has pressed');
            if (rows('cc')) { if (did.backs && s.cc.given && !s.cc.given.length && s.cc.view && !s.cc.view.waits && !(s.link && s.link.view.offer) && s.link && s.link.view.has && s.link.view.has.rec === 'mine' && !s.link.view.waits) taken = false; did.cc++; }
            if (rows('link')) did.link++;
            if (rows('cc') || rows('link') || k === null || k < 300 || k > 1100) wrote = b.t;
            if (s.cc && s.link && s.cc.on === false && s.link.on === false && k !== null) note('nobody');
            if (b.p.cc && b.p.link && !b.fz.cc && !b.fz.link && b.t - calm > 45000 && b.t - wrote > 45000) bad.push('nobody writes for 45 s');
            ['cc', 'link'].forEach((n) => { if (s[n] && s[n].thrown.length) bad.push(n + ' threw ' + s[n].thrown[0]); });
            const c = s.cc && s.cc.cams, l = s.link && s.link.cams;
            if (l && l.mode === 'held' && c && c.src === 'link') did.cams++;
            if (lasts('cams', !!(c && l && c.src === 'own' && l.mode === 'held')) > TWO_MS) bad.push('both decide on the cameras');
            if (lasts('faults', !!(s.cc && l && l.faults && s.cc.given.indexOf('faults') < 0)) > TWO_MS) bad.push('both carry the fault list');
            const alone = lasts('gone', !!s.cc && s.cc.given.length > 0 && !s.link), mute = lasts('mute', !!l && !!c && c.src === 'link' && l.mode === 'held' && l.why !== null && !!s.cc);
            if (alone > SAID_MS && s.cc.say !== null) { did.mute++; if (!/silent|letting go|waiting for/i.test(s.cc.say)) bad.push('Cat Link is gone, and the page says: ' + s.cc.say); }
            if (mute > SAID_MS && s.link.say !== null) { did.mute++; if (!/no (camera )?warn|not warn|silent/i.test(s.link.say)) bad.push('the cameras are silent, and the page says: ' + s.link.say); }
            // (a role that has just come or gone: what is written shows with the next rows)
            const role = s.cc && s.link ? s.cc.given.indexOf('rec') + ' ' + s.link.view.holds.rec : whose; if (role !== whose) { whose = role; lasts('none', false); }
            const none = lasts('none', !!s.cc && !!s.link && k !== null && k > 300 && k < 1100 && !rows('cc') && !rows('link'));
            if (none > 12000 && s.link.say !== null) {
                const given = s.cc.given.indexOf('rec') >= 0, L = s.link.say + ' | ' + s.link.card; did.none = (did.none || 0) + 1;
                if (!/not recorded|No trips are|not known|[Cc]hecking|goes back|is silent/.test(L)) bad.push('nobody writes, and Cat Link\'s page says: ' + L);
                if (given && !/does not record|not record|No room|silent|letting go|waiting for/i.test(String(s.cc.say))) bad.push('nobody writes, and Cat Clusters\' page says: ' + s.cc.say);
            }
            const there = b.files('link'), got = b.asks.slice(from).filter((a) => a.app === 'link' && /segments/.test(a.path) && a.st < 300).length, gone = files.filter((f) => there.indexOf(f) < 0).length;
            did.sent += got; late += got;
            const counted = s.link && s.link.stats ? s.link.stats.erasedSegs : 0;
            if (gone > late + Math.max(0, counted - (did.counted || 0))) bad.push(gone + ' pieces gone, ' + late + ' taken by the server');
            late = Math.max(0, late - gone); files = there; if (s.link && s.link.stats && s.link.stats.ready) did.counted = counted;
            // (a piece sent, its answer lost by a kill: it goes again; that is counted once more when it does)
        }
        // home: all up, the flash takes again, the trip ends (120 s, shared/recorder.js) and goes; then every row is somewhere
        if (!bad.length) {
            ['cc', 'link'].forEach((m) => b.freeze(m, false)); if (!b.p.cc) await b.start('desk', VALUES); if (!b.p.link) await b.start('link');
            const go = async (n, ms, o) => { for (let i = 0; i < n; i++) { const from = b.asks.length; book(await b.step(Object.assign({ k: 1480 + i % 30, ms, first: 'cc' }, o)), b.asks.slice(from)); o = null; } };
            await go(1, 300, { full: { link: null } });
            for (; k !== null && k < W.END * 10; k++) { const from = b.asks.length; book(await b.step({ k, first: 'cc' }), b.asks.slice(from)); }
            for (let q = (W.OFF - 3) * 10; q < W.END * 10; q++) { const from = b.asks.length; book(await b.step({ k: q, first: 'cc' }), b.asks.slice(from)); }
            await go(620, 300);
            const s = await b.step({ k: 1485, say: true }), have = {}; book(s, []); Object.keys(sent).forEach((q) => { have[sent[q][0]] = (have[sent[q][0]] || 0) + sent[q][1]; });
            b.segs('link').forEach((q) => { if (!sent[q.trip + '|' + q.seq]) have[q.trip] = (have[q.trip] || 0) + q.rows.length; });
            const st = s.link.stats, short = Object.keys(made).filter((t) => (have[t] || 0) < made[t]), whole = Object.keys(made).length;
            did.trips = whole; did.short = short.length;
            if (short.length > st.erasedTrips) bad.push(short.length + ' trips are not whole, ' + st.erasedTrips + ' counted: ' + short.map((t) => t + ' ' + (have[t] || 0) + ' of ' + made[t]).join(', ') + ' ' + JSON.stringify(st.lost) + ' open: ' + s.link.trip + ', in memory: ' + st.pending);
            if (st.erasedTrips > 0 && !/Erased unsent|Not recorded, |Cut off|stopped on the way/.test(s.link.say + s.link.card)) bad.push('counted, and the page says: ' + s.link.say + s.link.card);
            if (!short.length && st.erasedSegs > 0) bad.push('all is there, and ' + st.erasedSegs + ' pieces are counted as lost');
        }
    } catch (e) { bad.push('threw ' + (e && e.stack)); }
    const at = (b.t / 1000).toFixed(1);
    if (verbose) console.log(JSON.stringify({ cc: now.cc, link: now.link }), '\n' + b.lines.link.slice(-25).join('\n') + '\n--\n' + b.lines.cc.slice(-15).join('\n'));
    b.end();
    return { seed, bad, at, did };
}

(async () => {
    const one = arg('one', null), n = Number(arg('n', 60)), first = Number(arg('seed', 1)), jobs = Number(arg('jobs', 1));
    if (one !== null) { const r = await life(Number(one), process.argv.indexOf('-v') >= 0); console.log(JSON.stringify(r)); process.exit(r.bad.length ? 1 : 0); }
    if (jobs > 1) {
        const per = Math.ceil(n / jobs); let bad = 0, left = 0;
        for (let i = 0; i < n; i += per) { left++; cp.fork(__filename, ['--n=' + Math.min(per, n - i), '--seed=' + (first + i)]).on('exit', (c) => { if (c) bad = 1; if (!--left) process.exit(bad); }); }
        return;
    }
    let bad = 0;
    const sum = {};
    for (let i = 0; i < n; i++) {
        const r = await life(first + i);
        delete r.did.counted; Object.keys(r.did).forEach((m) => { sum[m] = (sum[m] || 0) + r.did[m]; });
        if (r.bad.length) { bad++; console.log('FAIL life ' + r.seed + ' at ' + r.at + ' s: ' + r.bad[0].slice(0, 400)); }
    }
    // the lives must have lived: both wrote, went over and came back
    const lived = n < 20 || (sum.cc > 0 && sum.link > 0 && sum.takes > 3 && sum.backs > 0 && sum.sent > 0 && sum.cams > 0 && sum.mute > 0 && sum.trips > 20 && sum.short > 0);
    if (!lived) bad++;
    console.log((bad ? 'FAIL ' : 'ok   ') + (n - bad) + ' of ' + n + ' lives from ' + first + ': ' + JSON.stringify(sum));
    process.exit(bad ? 1 : 0);
})();
