#!/usr/bin/env node
'use strict';
/**
 * cat_link_check.js - Cat Link beside the real Cat Clusters of this tree: two processes on one made-up clock and one made-up drive (tools/lib/cat_link_bench.js).
 *
 *   node tools/cat_link_check.js [--fast] [--only=trips,...] [-v]      --fast: link_desk.js with the real recorder in place of the whole Cat Clusters
 *   node tools/cat_link_check.js --mutants [--pat=adopt]                             each rule taken out of apps/cat_link in turn: the check must see it
 *   OLD_ROOT=<tree of a Cat Clusters before 0.46>                      the refusal also beside the real one
 *   LINK_ROOT=<another tree with apps/cat_link>                        that Cat Link in place of this one
 *
 *   trips      handed over on a drive, taken there: that drive stays Cat Clusters' and whole; the next is Cat Link's, row for row what Cat Clusters alone writes, but for
 *              `fresh`, the 13 columns of the engine units, and `app`, `upd` of the meta
 *   press      nothing moves before «Take over»; then it does, stays on the flash, and comes back after a restart of the head unit
 *   queue      a server that is gone, breaks, refuses, takes: a trip leaves the flash only when the server has said 2xx; its own key, the same car, its own name
 *   back       he takes it back in the middle of a drive: Cat Link ends its trip, Cat Clusters begins
 *   alone      without Cat Clusters: nothing before the answer, nothing after «no», trips after «yes», or after the switch in the settings; the page says at once who records
 *   old        beside a Cat Clusters before 0.46 nothing, also when it was recording already
 *   frozen     stopped in a trip, taken back meanwhile, woken: not one row more
 *   once       one press for one handover: taken back before anything went over, then handed over anew
 *   anew       removed and installed again: what was given to the one before is not taken without a press, and the page says that nobody records
 *   mute       Cat Clusters dead or gone: after a minute the page says what nobody does; an update and a night are no silence
 *   left       removed after it had a word for us: the question comes all the same
 *   broken     a recorder that does not load holds nothing
 *   room       the server takes nothing, and a small flash: the page says that room runs out before anything is erased, then how many pieces of how many trips went and since when, as counted
 *              by the store, over a restart too; the last trips are sent, and nothing says that all of them were
 *   late       the two minutes are over: said, with a way that works by the same button over there
 *   address    a server on another port, under a path: handed over whole
 *   flash      the flash is full after so many writes of a taking: Cat Clusters goes on, or both pages say that nobody records; with room again all of it moves; the trip after it lies there whole
 *   deaths     at each write of a taking: nothing is marked done that does not lie there, and the next start goes on
 *   shm        our word cannot be written: «Take over» says so and takes nothing
 *   other      another car's trips and no server: they get a way out, then comes the car handed over
 * After every tenth of a second of all of them: never rows from both.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const Bench = require('./lib/cat_link_bench');
const W = require('./lib/cat_link_world');

const ROOT = process.env.ROOT || path.join(__dirname, '..');
const has = (x) => process.argv.indexOf(x) >= 0, arg = (k) => { const a = process.argv.find((x) => x.indexOf('--' + k + '=') === 0); return a ? a.slice(k.length + 3) : null; };
const UDS = require(path.join(ROOT, 'shared', 'rec_format.js')).COLUMNS.filter((c) => W.UDS.indexOf(c.uds) >= 0), UDS_COLS = UDS.map((c) => c.key);
const V = { recOn: true, camsOn: false };

/** One bench with its habits: every step looked at. */
class Run {
    constructor(o, ok) { this.b = new Bench({ root: o.root || ROOT, linkRoot: o.linkRoot }); this.cc = o.kind; this.ok = ok; this.o = {}; this.both = 0; this.rows = { cc: 0, link: 0 }; this.lost = []; this.files = null; this.watch = false; this.n = 0; }
    async step(o) {
        const from = this.b.asks.length;
        o = Object.assign({ first: this.n++ % 2 ? 'link' : 'cc' }, o);
        this.o = await this.b.step(o);
        const r = (n) => (this.o[n] ? this.o[n].rows.length : 0);
        if (r('cc') && r('link')) this.both++;
        this.rows.cc += r('cc'); this.rows.link += r('link');
        ['cc', 'link'].forEach((n) => { if (this.o[n] && this.o[n].thrown.length) this.ok(false, n + ' threw', this.o[n].thrown[0]); });
        if (this.watch) {
            const now = this.b.files('link'), taken = this.b.asks.slice(from).filter((a) => a.app === 'link' && /segments/.test(a.path) && a.st < 300).length;
            const gone = (this.files || []).filter((f) => now.indexOf(f) < 0).length;
            if (gone > taken + this.late) this.lost.push(gone + ' gone, ' + taken + ' taken');
            this.late = Math.max(0, this.late + taken - gone);           // the file goes a step after the answer
            this.files = now;
        }
        return this.o;
    }
    async idle(s, ms) { for (let i = 0; i < s * 1000 / (ms || 100); i++) await this.step({ ms: ms || 100 }); return this.o; }
    /** The drive from its tick a to b (seconds). */
    async drive(a, b) { for (let k = a * 10; k < (b === undefined ? W.END : b) * 10; k++) await this.step({ k }); return this.o; }
    async stand(s) { for (let i = 0; i < s * 10; i++) await this.step({ k: 5 + i % 90 }); return this.o; }
    /** The engine off, in P: no trip begins (k 5 is an engine that runs). */
    async parked(s) { for (let i = 0; i < s * 10; i++) await this.step({ k: 1480 + i % 30 }); return this.o; }
    /** quiet: pressed with the engine off. */
    async press(who, what, quiet) { const p = {}; p[who] = what; const o = await this.step({ k: quiet ? 1485 : 5, press: p }); return o[who] && o[who].press; }
    async handed() { const a = await this.press('cc', 'give'); await this.stand(1); const b = await this.press('link', 'take'); await this.stand(2); return a === null && b === null; }
    /** ... and the ignition off: the trip that was open is over, and the role goes. */
    async over() { const h = await this.handed(); await this.drive(145); await this.idle(5); return h; }
    one(where) { this.ok(this.both === 0, where + ': never rows from both apps', this.both + ' times'); }
    end() { this.b.end(); }
}
Run.prototype.late = 0;
const trips = (segs) => { const m = new Map(); segs.forEach((s) => { if (!m.has(s.trip)) m.set(s.trip, []); m.get(s.trip).push(s); }); return Array.from(m.values()); };

/** What differs between two trips, but for what must. */
function compare(a, b, link) {
    const out = [], A = [].concat(...a.map((s) => s.rows)), B = [].concat(...b.map((s) => s.rows)), cols = a[0].cols, skip = link ? UDS_COLS.concat(['fresh']) : [];
    if (cols.join() !== b[0].cols.join()) return ['other columns'];
    if (A.length !== B.length) out.push(A.length + ' rows, not ' + B.length);
    const bad = {};
    for (let i = 0; i < Math.min(A.length, B.length); i++) cols.forEach((c, j) => { if (A[i][j] !== B[i][j] && skip.indexOf(c) < 0) bad[c] = (bad[c] || 0) + 1; });
    Object.keys(bad).forEach((c) => out.push(c + ': ' + bad[c] + ' cells'));
    const meta = (s) => JSON.stringify(Object.assign({}, s.meta, { trip: 0, n: 0, upd: 0, app: 0 }));
    a.forEach((s, i) => { if (b[i] && meta(s) !== meta(b[i])) out.push('meta of piece ' + i + ': ' + meta(s).slice(0, 300) + ' / ' + meta(b[i]).slice(0, 300)); });
    if (a.length !== b.length) out.push(a.length + ' pieces, not ' + b.length);
    return out;
}

const S = {
    async trips(o, ok) {
        // Cat Clusters alone, two drives
        const day = async (r, there) => {
            r.b.srv.net = false;
            await r.b.start(o.kind, V);
            if (there) await r.b.start('link');
            await r.idle(20); await r.stand(5);
            if (there) ok(await r.handed(), 'trips: handed over and taken, the trip open'); else { await r.step({ k: 5 }); await r.stand(1); await r.step({ k: 5 }); await r.stand(2); }
            await r.drive(1); const at = Object.assign({}, r.rows);
            await r.idle(40); const mid = r.o, t0 = r.b.t;
            await r.drive(0); await r.idle(10);
            return { at, mid, t0 };
        };
        const a = new Run(o, ok); await day(a, false);
        const ref = trips(a.b.segs('cc')); a.end();
        const r = new Run(o, ok), d = await day(r, true);
        r.one('trips');
        const cc = trips(r.b.segs('cc')), link = trips(r.b.segs('link'));
        ok(ref.length === 2 && cc.length === 1 && link.length === 1, 'trips: the drive of the hand-over is Cat Clusters\', the next is Cat Link\'s', ref.length + ', ' + cc.length + ', ' + link.length);
        ok(d.at.link === 0, 'trips: nothing here before the drive has ended', d.at.link);
        ok(d.mid.link && d.mid.link.view.holds.rec === true && (d.mid.cc.given || []).join() === 'rec', 'trips: the recording went over once parked, without a press');
        if (ref.length === 2 && cc.length === 1 && link.length === 1) {
            const x = compare(cc[0], ref[0], false), y = compare(link[0], ref[1], true);
            ok(!x.length, 'trips: the drive of the hand-over is whole and the same', x.join('; '));
            ok(!y.length, 'trips: ' + [].concat(...link[0].map((s) => s.rows)).length + ' rows here are what Cat Clusters alone writes', y.join('; '));
            const cols = link[0][0].cols, L = [].concat(...link[0].map((s) => s.rows)), R = [].concat(...ref[1].map((s) => s.rows)), late = [];
            let cells = 0;
            // a column's own unit out of the reference; then: when was the value read that a cell takes on?
            UDS.forEach((c) => {
                const j = cols.indexOf(c.key), tick = (row) => Math.round((Number(row[1]) - 1e8 - d.t0) / 100), said = (k) => W.uds(c.uds, k / 10);
                const news = (rows) => rows.filter((row, i) => row[j] !== '' && (!i || rows[i - 1][j] !== row[j])), f = news(R).map((row) => Number(row[j]) / said(tick(row) - 1)).sort((x, y) => x - y);
                const unit = f[f.length >> 1], dec = Math.max(0, ...R.map((row) => (row[j].split('.')[1] || '').length)), tol = 0.51 * Math.pow(10, -dec) + unit * said(0) * 0.002; let worst = 0, miss = 0;
                news(L).forEach((row) => { cells++; let k = tick(row) - 1; const v = Number(row[j]), k0 = k; while (k > k0 - 60 && Math.abs(said(k) * unit - v) > tol) k--; if (k <= k0 - 60) { if (!R.some((x) => x[j] === row[j])) miss++; } else worst = Math.max(worst, k0 - k); });
                if (f.length && (!unit || miss || worst > 25)) late.push(c.key + ': ' + miss + ' unknown, up to ' + worst / 10 + ' s late');
            });
            ok(cells > 100 && !late.length, 'trips: the engine units\' values come over, each one a true one and at most 2.5 s late', cells + ' cells; ' + late.join('; '));
            ok(o.kind !== 'cc' || link[0].some((s) => s.meta.runs.length > 0), 'trips: the timed run is in it');
        }
        r.end();
    },
    async queue(o, ok) {
        const r = new Run(o, ok);
        r.b.srv.net = false; r.watch = true;
        fs.writeFileSync(path.join(r.b.dir, 'mid-link'), 'f'.repeat(32) + '\n');          // whose car it is comes with the hand-over alone
        await r.b.start(o.kind, V); await r.b.start('link');
        await r.idle(20); ok(await r.over(), 'queue: taken');
         await r.drive(0);
        const own = () => r.b.asks.filter((a) => a.app === 'link');
        const n = r.b.files('link').length;
        await r.idle(20); ok(n > 1 && r.b.files('link').length === n && !own().length, 'queue: no net: all of it waits', n);
        r.b.srv.net = true;
        await r.press('link', 'code'); await r.idle(320, 500);
        const pair = own().filter((a) => a.pair)[0];
        ok(!!pair && pair.pair.car === r.o.cc.car && !!r.o.cc.car, 'queue: pairs under the same car');
        ok(!!pair && r.b.srv.keys.indexOf(pair.pair.key_sha256) < 0, 'queue: by a key of its own');
        ok(!!r.o.link.up.code && !own().some((a) => /segments/.test(a.path) && a.st < 300), 'queue: nothing goes before the code is accepted', JSON.stringify(r.o.link.up));
        const full = r.b.files('link').length;
        if (pair) r.b.srv.keys.push(pair.pair.key_sha256);
        r.b.srv.seg = 500; await r.idle(400, 500);
        ok(r.o.link.up.paired && own().some((a) => a.st === 500) && r.b.files('link').length === full, 'queue: a broken server takes nothing', r.b.files('link').length + ' of ' + full);
        r.b.srv.seg = 422; r.b.srv.retry = 'never'; await r.idle(400, 500);
        ok(own().some((a) => a.st === 422) && r.b.files('link').length === full, 'queue: refused for good, and still kept', r.b.files('link').length + ' of ' + full);
        r.b.srv.seg = 201; await r.drive(0, 90); await r.drive(145); await r.idle(400, 500);
        const sent = own().filter((a) => /segments/.test(a.path) && a.st === 201);
        ok(sent.length > 1 && r.o.link.unsent === 0, 'queue: then it goes, to the last piece', sent.length + ' sent, ' + r.o.link.unsent + ' wait');
        ok(sent.every((a) => a.car === r.o.cc.car && /^cat-link\/0\.1\.0 \(cat-clusters\/0\.\d+\.\d+\) node\//.test(a.ua)), 'queue: under its own name beside Cat Clusters\'', sent[0] && sent[0].ua);
        ok(!r.lost.length, 'queue: no piece ever left the flash without a 2xx', r.lost.join('; '));
        const logs = own().filter((a) => a.log), text = (n) => logs.filter((a) => a.log === n).map((a) => a.text).join('');
        ok(/grant: taken over/.test(text('cat_link.log')) && !/given to Cat Link/.test(text('cat_link.log')), 'queue: its own log under its own name', logs.map((a) => a.log).join());
        ok(/info link: \w+ given to Cat Link/.test(text('cat_clusters.log')) && !/grant: /.test(text('cat_clusters.log')), 'queue: and Cat Clusters\' log under the name of Cat Clusters, which has no trip of its own to send it after', logs.map((a) => a.log).join());
        r.one('queue'); r.end();
    },
    async press(o, ok) {
        const r = new Run(o, ok);
        r.b.srv.net = false;
        await r.b.start(o.kind, V); await r.b.start('link');
        await r.idle(20); await r.parked(4); ok(r.o.link.view.offer === false && await r.press('link', 'take', true) === 'gone', 'press: nothing to take before he hands over');
        ok(await r.press('cc', 'give', true) === null, 'press: parked, no trip: handed over');
        await r.parked(30);
        ok(JSON.parse(fs.readFileSync(path.join(r.b.shm, 'cat-link', 'state.json'), 'utf8')).asks.rec === false, 'press: and we do not ask for it');
        ok(r.o.link.view.offer === true && !r.o.cc.given.length && !r.o.link.view.holds.rec, 'press: half a minute later, nobody has pressed here: nothing has moved', r.o.cc.given.join());
        ok(await r.press('link', 'take', true) === null, 'press: «Take over»'); await r.parked(5);
        ok(r.o.cc.given.join() === 'rec' && r.o.link.view.holds.rec === true && r.o.link.view.offer === false, 'press: now the recording is here, within 5 s');
        const more = await r.press('cc', 'give', true); await r.parked(2); const got = await r.press('link', 'take', true); await r.parked(5);
        const st = JSON.parse(fs.readFileSync(path.join(r.b.data('link'), 'settings.json'), 'utf8'));
        ok(more === null && got === null && st.recOn === true && r.o.link.on, 'press: handed over once more: Cat Clusters\' switch, off since it gave, does not switch ours off', [more, got, st.recOn].join());
        const x = JSON.parse(fs.readFileSync(path.join(r.b.data('link'), 'granted.json'), 'utf8')), w = fs.statSync(path.join(r.b.data('link'), 'granted.json')).mode & 0o777;
        ok(x.rec === true && w === 0o600, 'press: and on our flash, for us alone to read', JSON.stringify(x) + ' ' + w.toString(8));
        await r.b.reboot(); await r.b.start('link'); await r.idle(5);
        ok(!r.o.link.on, 'press: after a restart of the head unit, without a word yet: it waits'); await r.b.start(o.kind, V); await r.idle(8); await r.drive(0, 20);
        ok(!!r.o.link.trip && !r.o.cc.trip, 'press: then it records again, by the word');
        r.one('press'); r.end();
    },
    /** One press for one handover: taken back while the trip was still open, then handed over anew. */
    async once(o, ok) {
        const r = new Run(o, ok);
        r.b.srv.net = false;
        await r.b.start(o.kind, V); await r.b.start('link');
        await r.idle(20); await r.stand(3); ok(await r.handed() && r.o.link.view.waits === true && !r.o.cc.given.length, 'once: taken with the trip open: it waits');
        const back = await r.press('cc', 'back'); await r.stand(3);
        ok(r.o.link.view.waits === false && r.o.link.view.asked === false && JSON.parse(fs.readFileSync(path.join(r.b.data('link'), 'granted.json'), 'utf8')).asked === null, 'once: he thinks better of it over there: we ask no more, on the flash too', back);
        await r.drive(145); await r.idle(5); const give = await r.press('cc', 'give', true); await r.parked(20);
        ok(give === null && r.o.link.view.offer === true && !r.o.cc.given.length && !r.o.link.view.holds.rec, 'once: handed over anew: nothing moves before «Take over» is pressed anew', r.o.cc.given.join());
        // the flash does not take it: he took it back all the same
        ok(await r.press('link', 'take', true) === null, 'once: taken'); await r.parked(5); ok(r.o.cc.given.join() === 'rec' && r.o.link.view.holds.rec, 'once: now it goes');
        r.one('once'); r.end();
    },
    async room(o, ok) {
        const r = new Run(o, ok), day = () => { const d = new Date(Date.UTC(2027, 1, 10, 12) + r.b.t), two = (n) => ('0' + n).slice(-2); return two(d.getUTCDate()) + '.' + two(d.getUTCMonth() + 1); }, page = async () => { await r.step({ say: true, k: 1485 }); return r.o.link.say + ' | ' + r.o.link.card; };
        const pair = async () => { await r.press('link', 'code', true); await r.idle(30, 500); const p = r.b.asks.filter((a) => a.app === 'link' && a.pair)[0]; if (p) r.b.srv.keys.push(p.pair.key_sha256); await r.idle(60, 500); };
        await r.b.start(o.kind, V); await r.b.start('link');
        await r.idle(20); ok(await r.over(), 'room: taken, a server that takes nothing'); await pair(); r.b.srv.seg = 500; await r.drive(0); await r.idle(20);
        const one = r.o.link.stats; r.b.cap = 8192 + Math.round(one.unsentBytes * 3.4);
        await r.b.kill('link'); await r.b.start('link'); await r.idle(15);
        let s = await page(); ok(!/room/i.test(s), 'room: one trip where three and a half have room: not a word', s);
        await r.drive(0); await r.idle(20); await r.drive(0); await r.idle(20); s = await page();
        ok(r.o.link.stats.erasedSegs === 0 && /^Room for trips is running out/.test(s) && /erased unsent/.test(s), 'room: three: said before anything is erased', s + JSON.stringify(r.o.link.stats));
        const all = r.b.files('link'), when = day(); await r.drive(0); await r.idle(20); s = await page();
        const st = r.o.link.stats, gone = all.filter((n) => r.b.files('link').indexOf(n) < 0), trips1 = new Set(gone.map((n) => n.split('_')[1])).size, word = 'Erased unsent, no room: ' + st.erasedSegs + ' piece' + (st.erasedSegs > 1 ? 's' : '') + ', trips: ' + st.erasedTrips + ', since ' + when;
        ok(gone.length > 0 && st.erasedSegs === gone.length && st.erasedTrips === trips1 && /^Some trips were erased unsent/.test(s) && /Room left for trips: 0 MB/.test(s) && !/There is room again/.test(s) && s.indexOf(word) > 0, 'room: the fourth: ' + gone.length + ' pieces of ' + trips1 + ' trips went, and the page says so', word + ' / ' + s);
        const w = JSON.parse(fs.readFileSync(path.join(r.b.shm, 'cat-link', 'state.json'), 'utf8')), ids = new Set(r.b.files('link').map((n) => n.split('_')[1])).size;
        ok(w.waiting === ids && ids > 1 && r.b.files('link').length > ids, 'room: Cat Clusters hears how many trips wait, not pieces', w.waiting + ' of ' + ids);
        r.b.sleep(30 * 3600000); await r.b.reboot(); r.b.cap = null; await r.b.start(o.kind, V); await r.b.start('link'); await r.idle(15); s = await page();
        ok(/^Some trips were erased unsent/.test(s) && s.indexOf(word) > 0, 'room: after a restart, with room again: still said, with the same day', s);
        await r.press('link', 'tell', true); await r.idle(5); s = await page(); ok(!/^Some trips/.test(s) && s.indexOf('Erased') < 0 && r.o.link.stats.erasedSegs === 0, 'room: he has read it: the line goes', s);
        r.b.srv.seg = 201; await r.idle(900, 500); s = await page();
        ok(r.o.link.unsent === 0 && r.o.link.up.paired && /^the rest is sent/.test(r.o.link.card) && !/all sent|All trips/i.test(s), 'room: all that was left is sent, and nothing says that all was', s);
        await r.b.kill('link'); await r.b.start('link'); await r.idle(15); s = await page(); ok(!/^Some trips/.test(s) && !/all sent|All trips/i.test(s), 'room: read once is read, after a start too, and «all» is not said either', s);
        r.one('room'); r.end();
    },
    async late(o, ok) {
        const r = new Run(o, ok), say = async () => { await r.step({ say: true, k: 1485 }); return r.o.link.say + ' | ' + r.o.link.card; };
        r.b.srv.net = false;
        await r.b.start(o.kind, V); await r.b.start('link'); await r.idle(20); await r.parked(4);
        const a = await r.press('cc', 'give', true); await r.parked(130); const s = await say();
        ok(a === null && r.o.link.view.offer === false && /^The time ran out/.test(s) && /Hand over to Cat Link there once more/.test(s) && !/Record here again/.test(s), 'late: two minutes and more, nobody took it: said, and what to press', s);
        const late = await r.press('link', 'take', true), b = await r.press('cc', 'give', true); await r.parked(2); const t = await r.press('link', 'take', true); await r.parked(5);
        ok(late === 'gone' && b === null && t === null && r.o.cc.given.join() === 'rec' && r.o.link.view.holds.rec, 'late: by the same button over there, without taking anything back: it goes', [late, b, t, r.o.cc.given.join()].join());
        // the role goes home in the way of the base; a number is never one of before
        await r.press('cc', 'back', true); await r.parked(5); await r.press('cc', 'give', true); await r.parked(20); ok(!r.o.cc.given.length && r.o.link.view.asked === false, 'late: an old «Take over» answers no new hand-over', r.o.cc.given.join());
        r.one('late'); r.end();
    },
    async address(o, ok) {
        const r = new Run(o, ok), f = (n) => { const j = JSON.parse(fs.readFileSync(path.join(r.b.data(n), 'rec', 'server.json'), 'utf8')); return j; };
        r.b.srv.net = false; const theirs = Object.assign(f('cc'), { port: 8443, prefix: '/cars/mine' }); fs.writeFileSync(path.join(r.b.data('cc'), 'rec', 'server.json'), JSON.stringify(theirs));
        await r.b.start(o.kind, V); await r.b.start('link'); await r.idle(20); ok(await r.over(), 'address: handed over, taken');
        const x = f('link'); ok(x.host === theirs.host && x.port === 8443 && x.prefix === '/cars/mine' && x.key !== theirs.key, 'address: the port and the path came with it, the key is its own', [x.host, x.port, x.prefix].join());
        await r.press('cc', 'give', true); await r.parked(2); await r.press('link', 'take', true); await r.parked(5); ok(f('link').key === x.key, 'address: taken once more: the same server, the same key');
        r.end();
    },
    /** The flash takes so many writes after «Take over», and then none: whatever lies there by then, never both, never neither without a word on both pages; with room again all of it moves. */
    async flash(o, ok) {
        const bad = [], sum = { held: 0, here: 0, nobody: 0 }, most = 26;
        let n = 0;
        for (; n < most; n++) {
            const r = new Run(o, ok), say = async () => { await r.step({ say: true, k: 1485 }); return [r.o.link.say + ' | ' + r.o.link.card, String(r.o.cc.say)]; };
            const wrote = (f) => { try { return JSON.parse(fs.readFileSync(path.join(r.b.data('link'), f), 'utf8')).rec === true; } catch (e) { return false; } };
            r.b.srv.net = false;
            await r.b.start(o.kind, V); await r.b.start('link'); await r.idle(20, 500); await r.parked(3); await r.press('cc', 'give', true);
            await r.step({ k: 1485, press: { link: 'take' }, full: { link: n } }); await r.parked(20); await r.idle(60, 500);
            const p = await say(), held = r.o.link.view.holds.rec, given = r.o.cc.given.indexOf('rec') >= 0, word = JSON.parse(fs.readFileSync(path.join(r.b.shm, 'cat-link', 'state.json'), 'utf8')), all = JSON.stringify(r.o.link.view);
            sum[held ? 'held' : given ? 'nobody' : 'here']++;
            if (held && !given) bad.push(n + ': both');
            if (held && !wrote('granted.json')) bad.push(n + ': held, and that does not lie there');
            if (!held && given && !(/^Trips are not recorded/.test(p[0]) && /no room in the car/i.test(p[0]) && /no room|not recorded|does not record/i.test(p[1]))) bad.push(n + ': nobody records, and the pages say: ' + p.join(' // '));
            if (!held && !given && !(word.trouble === 'flash' || r.o.link.view.offer) ) bad.push(n + ': not taken, and no word of it: ' + word.trouble + ' ' + all);
            if (!held && !given && !r.o.link.view.offer && !(/Cat Clusters records/.test(p[0]) && /no room in the car/i.test(p[0]))) bad.push(n + ': Cat Clusters goes on, and the page says: ' + p[0]);
            if (held && /is about to move|not recorded/.test(p[0])) bad.push(n + ': held, and the page says: ' + p[0]);
            await r.step({ k: 1485, full: { link: null } }); await r.parked(5); if (r.o.link.view.offer) await r.press('link', 'take', true); await r.idle(140, 500); await r.parked(5); const q = await say();
            const j = (f) => { try { return JSON.parse(fs.readFileSync(path.join(r.b.data('link'), f), 'utf8')); } catch (e) { return {}; } };
            if (!r.o.link.view.offer && (r.o.link.view.taken || r.o.link.view.was)) { if (!(r.o.link.view.holds.rec && r.o.cc.given.indexOf('rec') >= 0 && j('handed.json').done === true && j('granted.json').rec === true && j('rec/server.json').host === 'rec.example.test')) bad.push(n + ': room again, and not taken: ' + JSON.stringify(r.o.link.view) + ' ' + q[0]); } else if (r.o.cc.given.length) bad.push(n + ': given, and never taken');
            // ... and the next trip lies there whole: the store makes its folders at a start alone, and the flash may have been full just then
            if (r.o.link.view.holds.rec) { r.rows.link = 0; await r.drive(0, 10); await r.drive(W.OFF - 3); await r.idle(140, 500); const kept = r.b.segs('link').reduce((t, x) => t + x.rows.length, 0); if (!r.rows.link || kept < r.rows.link) bad.push(n + ': ' + r.rows.link + ' rows written, ' + kept + ' lie there'); sum.drives = (sum.drives || 0) + 1; }
            if (r.both) bad.push(n + ': rows from both');
            r.end();
        }
        ok(!bad.length, 'flash: full after 0 to ' + (most - 1) + ' writes of a taking: one records, or both pages say that nobody does; with room again it goes over', bad.slice(0, 3).join('\n       ') + ' (' + bad.length + ')');
        ok(sum.here > 0 && sum.held > 0, 'flash: ' + JSON.stringify(sum));
        // taken in a drive, and full before its end, when the recording would go over: it stays over there for as long as that lasts
        const r = new Run(o, ok), say = async () => { await r.step({ say: true, k: 1485 }); return r.o.link.say + ' | ' + r.o.link.card + ' // ' + r.o.cc.say; };
        r.b.srv.net = false;
        await r.b.start(o.kind, V); await r.b.start('link'); await r.idle(20, 500); await r.stand(5); ok(await r.handed(), 'flash: taken, the trip open');
        await r.step({ k: 5, full: { link: 0 } }); await r.drive(1); await r.idle(150, 500); await r.parked(5);
        const a = await say(); r.rows.cc = r.rows.link = 0;
        ok(!r.o.cc.given.length && !r.o.link.view.holds.rec && /Cat Clusters records/.test(a) && /no room in the car/i.test(a), 'flash: full before the end of that drive: Cat Clusters goes on, and the page says why', a);
        await r.drive(0); await r.idle(150, 500); ok(r.rows.cc > 1000 && !r.rows.link, 'flash: and it records the next drive', JSON.stringify(r.rows));
        await r.step({ k: 1485, full: { link: null } }); await r.parked(20); await r.idle(70, 500); await r.parked(5);
        ok(r.o.link.view.holds.rec === true && r.o.cc.given.indexOf('rec') >= 0 && !r.both, 'flash: room again: it goes over without a press', JSON.stringify(r.o.link.view)); r.end();
    },
    /** A death at each rename of a taking: nothing was marked done that does not lie there, and the next start puts the rest in its place. */
    async deaths(o, ok) {
        const bad = [], sum = { died: 0 };
        for (let n = 1; n <= 14; n++) {
            const r = new Run(o, ok), dir = r.b.data('link'), j = (f) => { try { return JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch (e) { return {}; } };
            r.b.srv.net = false;
            await r.b.start(o.kind, V); await r.b.start('link'); await r.idle(20, 500); await r.parked(3); await r.press('cc', 'give', true);
            await r.step({ k: 1485, press: { link: 'take' }, die: { link: n } });
            for (let i = 0; i < 20 && r.b.p.link; i++) await r.step({ k: 1485 });
            if (!r.b.p.link) {
                sum.died++;
                const h = j('handed.json'); if (h.done === true && (j('rec/server.json').host !== 'rec.example.test' || j('granted.json').asked !== h.n || j('settings.json').recOn !== true)) bad.push(n + ': done, and not all of it is there');
                await r.b.start('link');
            }
            await r.parked(20); await r.idle(20, 500); await r.parked(3);
            const h = j('handed.json'), v = r.o.link.view;
            if (h.v ? !(h.done === true && v.holds.rec && j('rec/server.json').host === 'rec.example.test' && j('settings.json').recOn === true && !r.o.cc.trip) : !v.offer) bad.push(n + ': ' + JSON.stringify([h.done, v.holds, v.offer, j('rec/server.json').host]));
            if (r.both) bad.push(n + ': rows from both');
            r.end();
        }
        ok(!bad.length && sum.died > 5, 'deaths: at each write of a taking: the address, the settings and the role are there after the next start', JSON.stringify(sum) + ' ' + bad.slice(0, 4).join('\n       '));
    },
    async shm(o, ok) {
        const r = new Run(o, ok), d = path.join(r.b.shm, 'cat-link'), f = path.join(d, 'state.json');
        r.b.srv.net = false;
        await r.b.start(o.kind, V); await r.b.start('link'); await r.idle(20); await r.parked(4); const a = await r.press('cc', 'give', true);
        fs.unlinkSync(f); fs.mkdirSync(f); fs.writeFileSync(path.join(f, 'x'), 'x');
        const no = await r.press('link', 'take', true); ok(a === null && no === 'shm' && !fs.existsSync(path.join(r.b.data('link'), 'handed.json')), 'shm: our word is not written: «Take over» says so and takes nothing', no);
        await r.parked(8); await r.step({ say: true, k: 1485 }); await r.press('cc', 'give', true); ok(r.o.link.view.mute === true && !r.o.cc.given.length, 'shm: and nothing has gone over', r.o.link.say);
        fs.unlinkSync(path.join(f, 'x')); fs.rmdirSync(f); await r.parked(3); const b = await r.press('cc', 'give', true); await r.parked(2); const t = await r.press('link', 'take', true); await r.parked(5);
        ok(b === null && t === null && r.o.cc.given.join() === 'rec', 'shm: once it is written again: taken', [b, t].join()); r.one('shm'); r.end();
    },
    /** Handed over to a Cat Link that he then removed; another one is installed. */
    async anew(o, ok) {
        const r = new Run(o, ok);
        r.b.srv.net = false;
        await r.b.start(o.kind, V); await r.b.start('link');
        await r.idle(20); ok(await r.over(), 'anew: taken');
        await r.b.remove('link'); await r.parked(20); r.b.home('link'); await r.b.start('link'); await r.parked(20); r.rows.link = 0; await r.drive(0, 60);
        ok(r.o.link.view.holds.rec === false && !r.o.link.trip && r.rows.link === 0 && r.o.link.view.lost === true, 'anew: what was given to the one that is gone is not this one\'s: no press, no row', JSON.stringify(r.o.link.view.holds) + r.rows.link);
        await r.step({ k: 600, say: true }); ok(/^Trips are not recorded/.test(r.o.link.say), 'anew: and our page says that nobody records', r.o.link.say);
        await r.drive(145); await r.idle(20); if (o.kind === 'cc') { await r.step({ say: true }); ok(/silent|letting go|waiting for|Cat Link does not record/i.test(r.o.cc.say) && !/switched off/.test(r.o.cc.say), 'anew: Cat Clusters says it too, and not that he switched it off', r.o.cc.say); }
        const back = await r.press('cc', 'back', true); await r.parked(4); const give = await r.press('cc', 'give', true); await r.parked(2); const take = await r.press('link', 'take', true); await r.parked(5);
        ok(back === null && give === null && take === null && r.o.link.view.holds.rec === true, 'anew: the way that our page names: taken back, handed over, taken: it is ours', [back, give, take].join());
        r.rows.link = 0; await r.drive(0, 20); ok(r.rows.link > 100, 'anew: and it records', r.rows.link);
        r.one('anew'); r.end();
    },
    /** Cat Clusters is dead, or gone. */
    async mute(o, ok) {
        const r = new Run(o, ok), say = async () => { await r.step({ say: true }); return r.o.link.say; };
        r.b.srv.net = false;
        await r.b.start(o.kind, V); await r.b.start('link'); await r.idle(20);
        ok(/^Not connected yet/.test(await say()), 'mute: nothing handed over: Cat Clusters records', r.o.link.say);
        await r.b.kill('cc'); await r.idle(50, 500); ok(/^Not connected yet/.test(await say()), 'mute: 25 s without a word may be an update', r.o.link.say);
        await r.idle(100, 500); ok(/^Trips are not recorded/.test(await say()) && !/records/.test(r.o.link.say), 'mute: 75 s: nobody records, and the page says so', r.o.link.say);
        r.b.sleep(9 * 3600000); await r.b.start(o.kind, V); await r.idle(3); ok(/^Not connected yet/.test(await say()), 'mute: it speaks again', r.o.link.say);
        await r.idle(3); r.b.sleep(9 * 3600000); await r.idle(1); ok(/^Not connected yet/.test(await say()), 'mute: a night is no silence', r.o.link.say);
        ok(await r.over(), 'mute: taken'); await r.b.remove('cc'); await r.idle(140, 500);
        ok(/^No camera warnings/.test(await say()) && r.o.link.view.holds.rec === true, 'mute: handed over, then removed: we record, and the page says that nobody warns', r.o.link.say);
        await r.b.reboot(); await r.b.start('link'); await r.idle(140, 500);
        ok(/^No camera warnings/.test(await say()) && r.o.link.view.holds.rec === true, 'mute: and after a restart of the head unit, without a word at all', r.o.link.say);
        r.end();
    },
    /** A Cat Clusters that was there and is not: its last word holds nobody back. */
    async left(o, ok) {
        const r = new Run(o, ok);
        r.b.srv.net = false;
        await r.b.start(o.kind, V); await r.b.start('link'); await r.idle(20);
        await r.b.kill('cc'); r.b.store([{ id: 'cat_link', installed: '0.1.0' }]); await r.idle(700, 1000);
        ok(r.o.link.view.neighbour === 'none' && r.o.link.view.question === true, 'left: removed, and its last word still lies there: we ask who is to record', r.o.link.view.neighbour);
        await r.drive(0, 20); ok(!r.rows.link, 'left: and record nothing unasked', r.rows.link);
        ok(await r.press('link', 'yes') === true, 'left: «yes»'); r.rows.link = 0; await r.drive(20, 40); ok(r.rows.link > 100, 'left: then it records', r.rows.link);
        r.end();
    },
    /** Recorded alone, under another id, with no server; then Cat Clusters hands its car over. */
    async other(o, ok) {
        const r = new Run(o, ok), key = () => { const p = r.b.asks.filter((a) => a.app === 'link' && a.pair); return p.length ? p[p.length - 1].pair : null; }, sent = () => r.b.asks.filter((a) => a.app === 'link' && /segments/.test(a.path) && a.st === 201);
        fs.writeFileSync(path.join(r.b.dir, 'mid-link'), 'f'.repeat(32) + '\n');
        await r.b.start('link'); await r.idle(65, 500); await r.press('link', 'yes', true); await r.drive(0); await r.parked(3);
        const old = r.o.link.car, n = r.b.files('link').length;
        await r.b.start(o.kind, V); await r.parked(20); const give = await r.press('cc', 'give', true); await r.parked(2); const take = await r.press('link', 'take', true); await r.parked(3);
        ok(give === null && take === null && n > 0 && r.o.link.car === old && r.o.cc.car !== old && r.o.link.view.taken === true && !r.o.cc.given.length, 'other: another car\'s trips wait: nothing is asked for yet', [give, take, n].join());
        await r.press('link', 'code', true); await r.idle(60, 500);
        const a = key(); await r.step({ say: true });
        ok(!!a && a.car === old && !!r.o.link.up.code && /code/i.test(r.o.link.say), 'other: they get the server and a code of their own', r.o.link.say);
        if (a) r.b.srv.keys.push(a.key_sha256);
        await r.idle(400, 500);
        ok(n > 0 && sent().length === n && sent().every((x) => x.car === old) && !r.b.files('link').length, 'other: sent under their own id', sent().length + ' of ' + n);
        await r.press('link', 'code', true); await r.idle(60, 500); const b = key();
        ok(!!b && b.car === r.o.cc.car && b.key_sha256 !== a.key_sha256 && r.o.link.car === r.o.cc.car && r.o.link.view.taken === false, 'other: then the car handed over, with a key of its own', JSON.stringify(r.o.link.view.taken));
        await r.parked(5); ok(r.o.cc.given.join() === 'rec' && r.o.link.view.holds.rec, 'other: and the recording', r.o.cc.given.join());
        r.end();
    },
    /** The recorder's file does not load. */
    async broken(o, ok) {
        const r = new Run(Object.assign({}, o, { linkRoot: tree(o.linkRoot || ROOT, 'main.js', "require('./recorder')", "require('./no_recorder')") }), ok);
        r.b.srv.net = false;
        await r.b.start(o.kind, V);
        // it was all here before: only what is held is on the flash
        fs.writeFileSync(path.join(r.b.data('link'), 'granted.json'), JSON.stringify({ v: 1, rec: true, cams: false, faults: false, asked: 5, alone: null }));
        fs.writeFileSync(path.join(r.b.data('link'), 'handed.json'), JSON.stringify({ v: 1, n: 5, host: null, car: null, settings: {}, done: true }));
        await r.b.remove('cc'); r.b.home('cc'); await r.b.start('link'); await r.idle(20);
        const st = JSON.parse(fs.readFileSync(path.join(r.b.shm, 'cat-link', 'state.json'), 'utf8'));
        ok(st.ready === false && st.holds.rec === false && r.b.lines.link.some((l) => /recorder/.test(l) && /^error/.test(l)), 'broken: no recorder: it does not say that it records', JSON.stringify(st.holds));
        r.end(); rm(r.b.linkRoot);
    },
    /** An offer of the time when all was given, still lying there after he took it back. */
    async again(o, ok) {
        const r = new Run(o, ok);
        r.b.srv.net = false;
        await r.b.start(o.kind, V); await r.b.start('link');
        await r.idle(20); ok(await r.over(), 'again: taken');
        const more = await r.press('cc', 'give', true); await r.parked(2);
        const back = await r.press('cc', 'back', true); await r.parked(14);
        ok(more === null && back === null && !r.o.cc.given.length && r.o.cc.on && r.o.link.view.offer === false, 'again: handed over twice, then taken back: the offer that still lies there is none', [more, back, r.o.cc.given.join()].join());
        const gone = await r.press('link', 'take', true); await r.parked(2); const give = await r.press('cc', 'give', true); await r.parked(2); const got = await r.press('link', 'take', true); await r.parked(5);
        ok(gone === 'gone' && got === null && give === null && r.o.cc.given.join() === 'rec' && r.o.link.on && !r.o.cc.on, 'again: nothing to take from it; handed over and taken anew: it records, whatever the switch said while the role was away', [gone, got, give, r.o.link.on].join());
        r.one('again'); r.end();
    },
    async back(o, ok) {
        const r = new Run(o, ok);
        r.b.srv.net = false;
        await r.b.start(o.kind, V); await r.b.start('link');
        await r.idle(20); ok(await r.over(), 'back: taken');
        await r.drive(0, 10);
        const id = r.o.link.trip;
        ok(!!id && !r.o.cc.trip, 'back: Cat Link writes');
        ok(await r.press('cc', 'back') === null, 'back: the press is taken, the trip open');
        const from = r.b.t; let until = null;
        for (let i = 0; i < 150 && until === null; i++) { await r.step({ k: 5 + i % 90 }); if (r.o.cc.rows.length) until = r.b.t; }
        ok(until !== null && until - from <= 4000, 'back: Cat Clusters writes within 4 s', until && until - from);
        await r.drive(20, 40);
        const s = r.b.segs('link');
        ok(!r.o.link.trip && !!r.o.cc.trip && s.length > 0 && s[s.length - 1].meta.final === true && s[s.length - 1].meta.why === 'off', 'back: its trip is closed, whole, on its flash');
        ok(r.o.link.view.holds.rec === false && r.o.link.view.waits === false, 'back: and it asks for nothing');
        await r.b.kill('link'); await r.b.start('link'); await r.drive(40, 60);
        ok(!r.o.link.trip && r.o.link.view.holds.rec === false, 'back: also after a start of its own');
        r.one('back'); r.end();
    },
    async alone(o, ok) {
        const r = new Run(o, ok);
        r.b.srv.net = false;
        await r.b.start('link'); await r.idle(5); await r.drive(0);
        ok(r.rows.link === 0 && r.o.link.view.question === true, 'alone: a whole drive, unasked: not a row, and the question stands', r.rows.link);
        const none = /^No server set \/ trips are not recorded/, says = async (t) => { await r.step({ say: true }); ok(none.test(r.o.link.say) && /^not recorded/.test(r.o.link.card), 'alone: ' + t, r.o.link.say + ' ' + r.o.link.card); };
        await says('and the page says that nobody records');
        ok(await r.press('link', 'no') === true, 'alone: «no»'); await says('the same after it'); await r.drive(0, 40);
        ok(r.rows.link === 0 && r.o.link.view.question === false, 'alone: nothing after it, and he is not asked again', r.rows.link);
        await r.b.reboot(); await r.b.start('link'); await r.idle(1); await says('and a second after a restart of the head unit');
        // he changes his mind in the settings, before it is known who else is here
        await r.press('link', 'recOn', true); await r.idle(65, 500); await r.step({ say: true });
        ok(r.o.link.view.holds.rec === true && /the trips wait in the car/.test(r.o.link.say), 'alone: the switch in the settings is a «yes»', r.o.link.say); r.rows.link = 0; await r.drive(0, 40); ok(r.rows.link > 100, 'alone: and it records', r.rows.link);
        r.end();
        const y = new Run(o, ok);
        y.b.srv.net = false;
        await y.b.start('link'); await y.idle(65, 500); ok(await y.press('link', 'yes') === true, 'alone: «yes»'); await y.drive(0, 40);
        ok(y.rows.link > 100, 'alone: then it records', y.rows.link);
        await y.b.kill('link'); await y.b.start('link'); y.rows.link = 0; await y.drive(40, 60);
        ok(y.rows.link > 50, 'alone: and after a start of its own', y.rows.link);
        // Cat Clusters comes later, with a recorder of its own switched on
        await y.b.start(o.kind, V); await y.drive(60, 80);
        ok(!y.o.link.trip && !!y.o.cc.trip, 'alone: Cat Clusters installed with its recorder on: it is the one that writes', JSON.stringify(y.o.link.view.has));
        ok(y.both <= 20, 'alone: both wrote for 2 s at most (Cat Clusters 0.46 does not look whether Cat Link records)', y.both / 10 + ' s');
        y.end();
    },
    async old(o, ok) {
        const beat = (r) => { const d = path.join(r.b.shm, 'bimmer-lab'); try { fs.mkdirSync(d); } catch (e) { /* there */ } fs.writeFileSync(path.join(d, 'cluster.json.t'), JSON.stringify({ on: true, at: r.n })); fs.renameSync(path.join(d, 'cluster.json.t'), path.join(d, 'cluster.json')); };
        const r = new Run(o, ok);
        r.b.srv.net = false;
        await r.b.start('link');
        await r.idle(65, 500); await r.press('link', 'yes'); await r.drive(0, 30);
        ok(r.rows.link > 50, 'old: it records alone');
        for (let k = 300; k < 600; k++) { if (k % 20 === 0) beat(r); await r.step({ k }); if (k === 410) r.rows.link = 0; }
        ok(r.rows.link === 0 && r.o.link.view.neighbour === 'old', 'old: 11 s after an old Cat Clusters began it stands still', r.rows.link + ', ' + r.o.link.view.neighbour);
        await r.b.kill('link'); await r.b.start('link');
        for (let k = 600; k < 900; k++) { if (k % 20 === 0) beat(r); await r.step({ k }); }
        ok(r.rows.link === 0 && r.o.link.view.neighbour === 'old', 'old: and after its own start', r.rows.link);
        r.end();
        if (!process.env.OLD_ROOT) return;
        const x = new Run(Object.assign({}, o, { root: ROOT }), ok);
        x.b.srv.net = false;
        await x.b.start('link'); await x.idle(65, 500); await x.press('link', 'yes');
        await x.b.start('cc', V, process.env.OLD_ROOT); await x.idle(12); await x.drive(0, 60);
        ok(x.o.link.view.neighbour === 'old' && !!x.o.cc.trip, 'old: the real one of ' + path.basename(process.env.OLD_ROOT) + ': it writes, we do not', x.o.link.view.neighbour);
        x.one('old'); x.end();
    },
    async frozen(o, ok) {
        const r = new Run(o, ok);
        r.b.srv.net = false;
        await r.b.start(o.kind, V); await r.b.start('link');
        await r.idle(20); await r.over(); await r.drive(0, 10);
        ok(!!r.o.link.trip, 'frozen: Cat Link writes');
        r.b.freeze('link', true); await r.stand(8);
        ok(await r.press('cc', 'back') === null, 'frozen: taken back'); await r.stand(12);
        ok(!!r.o.cc.trip, 'frozen: Cat Clusters writes without waiting for it');
        r.b.freeze('link', false); r.rows.link = 0; await r.stand(20);
        ok(r.rows.link === 0 && !r.o.link.trip, 'frozen: woken, not one row more', r.rows.link);
        r.end();
    },
};

/** [file, what, by]: one rule taken out each. */
const MUTANTS = [
    ['grant.js', '', '', '', 'trips'],
    ['grant.js', '', '', '', 'queue'],
    ['grant.js', '', '', '', 'press'],
    ['grant.js', '', '', '', 'back'],
    ['grant.js', '', '', '', 'again'],
    ['grant.js', '', '', '', 'alone'],
    ['grant.js', '', '', '', 'old'],
    ['grant.js', '', '', '', 'frozen'],
    ['grant.js', '', '', '', 'once'],
    ['grant.js', '', '', '', 'anew'],
    ['grant.js', '', '', '', 'mute'],
    ['grant.js', '', '', '', 'left'],
    ['grant.js', '', '', '', 'broken'],
    ['grant.js', '', '', '', 'other'],
    ['grant.js', '', '', '', 'shm'],
    ['grant.js', '', '', '', 'address'],
    ['grant.js', '', '', '', 'late'],
    ['grant.js', '', '', '', 'room'],
    ['grant.js', '', '', '', 'flash'],
    ['grant.js', '', '', '', 'deaths'],
    ['grant.js', '', '', '', 'hands'],
    ['adopt.js', 'done with the address still on its way', "return t.no ? null : ask(t, () => o.recorder.setHost(host));", "ask(t, () => o.recorder.setHost(host)); return null;", 'deaths'],
    ['adopt.js', 'no folder made after the first start', "if (!fs.existsSync(d)) mkdir(d);", '', 'flash'],
    ['grant.js', '', '', '', 'night'],
    ['grant.js', '', '', '', 'car'],
    ['grant.js', '', '', '', 'count'],
    ['diary.js', 'no day of the first loss', 'since: this.since, ', '', 'count'],
    ['grant.js', 'asks before the press', 'asks: this._asks(paired)', 'asks: { rec: true, cams: true, faults: true }', 'press'],
    ['grant.js', 'given without a press', '&& this._kept() && this._take(', '&& this._take(', 'anew'],
    ['grant.js', 'held though the flash refused', 'this.g = was; this.owed = owed;\n        return false;', 'return true;', 'flash'],
    ['grant.js', 'asked for without a proof', 'if (a.proof !== null && t - a.proof < ASK_MS) return true;', 'return true;', 'flash'],
    ['adopt.js', 'in its place before all of it lies there', "(o.settings.unsaved === true ? 'flash' : true)", 'true', 'car'],
    ['adopt.js', 'the address believed to be there', "const at = h.host && o.up ? hostOf(h.host, o, s.host) : null;", "const at = h.host && o.up && hostOf(h.host, o, s.host) && false ? 'soon' : null;", 'car'],
    ['adopt.js', 'the pairing that is only in memory', '    up._save();\n    return false;', '    return true;', 'car'],
    ['grant.js', 'an ask for ever', "return n !== null && !!w && isInt(w.hand)", 'return false && isInt(w.hand)', 'once'],
    ['grant.js', 'taken, and Cat Clusters could not hear of it', "if (!this._speak()) return 'shm';", '', 'shm'],
    ['grant.js', 'the switch after a «no» does nothing', 'if (this._take({ alone: true })) this._say(', 'if (false) this._say(', 'alone'],
    ['grant.js', 'the port left out', "(isInt(o.port) && o.port !== 443 ? ':' + o.port : '')", "''", 'address'],
    ['grant.js', 'pieces said for trips', 'waiting: t.waiting || 0', 'waiting: this.parts.recorder.store.stats().unsentSegs', 'room'],
    ['grant.js', 'the path left out', "(typeof o.prefix === 'string' ? o.prefix : '')", "''", 'address'],
    ['facts.js', 'waits for a server file that nobody reads', 'u.up._started === true && ', '', 'alone'],
    ['facts.js', 'erased in silence', 'w.erased = lostOf(st.lost, d)', 'w.erased = null', 'room'],
    ['facts.js', 'no word before it', 'used >= LOW * st.cap', 'false', 'room'],
    ['facts.js', 'read, and «all sent»', 'w.once = d.once === true', 'w.once = false', 'room'],
    ['lines.js', 'the old way after the two minutes', "L('give2')", "L('retake')", 'late'],
    ['grant.js', 'holds what nobody does', 'this._can(r) && ', '', 'broken'],
    ['grant.js', 'a word that binds for ever', "else if (kind === 'none') { this.word = null; this.age = null; }", '', 'left'],
    ['facts.js', 'silence is no news', 'silent = g.silent > SILENT_MS;', 'silent = false;', 'mute'],
    ['main.js', "Cat Clusters' log left there", "u.up.setExtraLog('cat_clusters.log', () => w.wantLog());", '', 'queue'],
    ['adopt.js', 'no way out for old trips', "no === 'car' && h.host && o.up", 'false && o.up', 'other'],
    ['grant.js', 'goes by its own flash, not by the word', "if (said === 'mine' || said === 'back') {", 'if (false) {', 'back'],
    ['grant.js', 'no look before a row', 'glance() {', 'glance() { return;', 'frozen'],
    ['grant.js', 'records unasked', 'this._aloneNow() && this.g.alone === true && this._take({ rec: true })', 'this._aloneNow() && this._take({ rec: true })', 'alone'],
    ['grant.js', 'does not mind an old Cat Clusters', 'const yes = !this.old &&', 'const yes =', 'old'],
    ['neighbour.js', 'does not hear the beat', 'this.beatAt = this.mono();', '', 'old'],
    ['main.js', 'the recorder is not held', "given: () => !u.grant.may('rec')", 'given: () => false', 'trips'],
    ['main.js', 'no name of its own', 'agent: agentOf(version, null)', 'agent: null', 'queue', "u.up.agent = agentOf(version, u.neighbour.version);", ''],
    ['main.js', 'the log under another name', "logPath: path.join(dataDir, 'cat_link.log'),", '', 'queue'],
    ['main.js', 'no turn, no values', 'if (u.values) u.values.start();', '', 'trips'],
    ['values_in.js', 'any value, however old', 'age >= UDS_STALE[id]', 'false', 'night'],
    ['adopt.js', 'its own car', 'const rec = o.recorder, store', 'return null; const rec = o.recorder, store', 'car'],
];

/** Without processes: one part each. */
const U = {
    /** The evening's file after a night of sleep. */
    night(o, ok) {
        const lib = parts(o.linkRoot || ROOT), d = fs.mkdtempSync(path.join(os.tmpdir(), 'catlink-u-')), c = { m: 1e6, u: 1e6 }, got = [];
        const k = { mono: () => c.m, uptime: () => c.u, boot: () => 'b' };
        const out = new lib.box.BoxOut(Object.assign({ app: 'cat_clusters', dir: path.join(d, 'cat-clusters'), name: 'values' }, k));
        const rec = { trip: { startMono: 0 }, hooks: () => ({ put: (id, v, t) => got.push([id, v, t]) }), addRun: (r) => got.push(['run', r.k]) };
        const v = new lib.ValuesIn(Object.assign({ recorder: rec, base: d, timers: false }, k));
        const put = (n) => out.put({ vals: { oilLevel: [n, c.m, c.u] }, runs: [{ k: '0-100', m0: 5, m1: 6 }] });
        put(5.2); c.m += 300; c.u += 300; v.look(); v.look();
        ok(JSON.stringify(got) === '[["oilLevel",5.2,1000000],["run","0-100"]]', 'night: a value once, by the moment it was read; a run once', JSON.stringify(got));
        put(5.1); c.m += 2000; c.u += 9 * 3600000; v.look();
        ok(got.length === 2, 'night: the evening\'s value after a night is none', JSON.stringify(got));
        rm(d);
    },
    /** To its places: another car's id only once nothing waits under the old one, and true only when all of it can be read back from the flash. */
    async car(o, ok) {
        const lib = parts(o.linkRoot || ROOT), d = fs.mkdtempSync(path.join(os.tmpdir(), 'catlink-u-')), dir = path.join(d, 'rec'), file = path.join(dir, 'server.json');
        const vals = { recOn: false }, it = { recOn: { type: 'bool' }, units: { type: 'choice', options: [['us'], ['metric']] } }, did = [];
        const put = (j) => { if (!fs.existsSync(dir)) fs.mkdirSync(dir); fs.writeFileSync(file, JSON.stringify(j)); }, sj = () => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return null; } };
        // the uploader: writes a moment later, or the flash refuses
        let takes = true, keys = 0, mem = null;
        const save = (j) => { mem = j; if (takes) put(j); return takes; }, tick = () => new Promise((r) => setImmediate(r));
        const rec = { storeOn: false, trip: null, store: { car: null, n: 0, stats() { return { unsentSegs: this.n, pending: 0 }; } }, setHost: (h) => { did.push('host ' + h); return tick().then(() => ({ ok: save({ host: h, key: 'k' + (++keys), paired: false }), why: 'write' })).then((r) => (r.ok ? { ok: true } : null)); }, reconnect: () => { did.push('key'); return tick().then(() => { save({ host: mem ? mem.host : sj().host, key: 'k' + (++keys), paired: false }); return { ok: true }; }); } };
        const set = { get: (k) => vals[k], set: (k, v) => { vals[k] = v; }, item: (k) => it[k], unsaved: false }, x = () => ({ dataDir: d, settings: set, recorder: rec, up: { view: () => ({ host: mem && mem.host, url: mem && mem.host }) } }), h = { n: 7, car: 'car-aaaaaa', host: 'rec.example.test', settings: { recOn: true, units: 'x', theme: 'gt3' } };
        let y = x(), r = lib.adopt(h, y);
        ok(r === 'soon' && idOf(dir) === 'car-aaaaaa', 'car: the id handed over lies there before the store starts; the address is on its way', r);
        ok(JSON.stringify(vals) === '{"recOn":true}', 'car: only settings that exist, with values that they may have', JSON.stringify(vals));
        await tick(); await tick(); set.unsaved = true; r = lib.adopt(h, y); set.unsaved = false;
        ok(r === 'flash', 'car: the settings do not lie on the flash: not in its place yet', r);
        ok(lib.adopt(h, y) === true && sj().host === 'rec.example.test', 'car: all of it lies there', JSON.stringify(sj()));
        lib.adopt(h, y); lib.adopt(h, x()); ok(did.join() === 'host rec.example.test', 'car: done twice does it once', did.join());
        // the flash refuses the server's file, for some seconds
        fs.unlinkSync(file); takes = false; did.length = 0; y = x(); const said = {};
        for (let i = 0; i < 30; i++) { said[lib.adopt(h, y)] = 1; await tick(); await tick(); }
        ok(!said.true && said.flash && did.length > 1 && did.length < 12, 'car: the server\'s file is refused: never «in its place», and asked for again now and then', Object.keys(said).join() + ' ' + did.length);
        takes = true; for (let i = 0; i < 9 && r !== true; i++) { r = lib.adopt(h, y); await tick(); await tick(); } ok(r === true && sj().host === 'rec.example.test', 'car: until it is taken', r);
        rec.storeOn = true; rec.store.car = 'car-bbbbbb'; rec.store.n = 2; r = lib.adopt(h, x());
        ok(r === 'car' && rec.store.car === 'car-bbbbbb', 'car: trips of another car still wait: not yet', r);
        fs.unlinkSync(file); did.length = 0; mem = null; r = lib.adopt(h, x());
        ok(r === 'car' && rec.store.car === 'car-bbbbbb' && did.join() === 'host rec.example.test', 'car: they wait and there is no server: the address first, under their own id', did.join());
        await tick(); await tick(); save({ host: 'other.example.test', key: 'k', paired: true }); did.length = 0; lib.adopt(h, x());
        ok(!did.length, 'car: a server of theirs stays', did.join());
        rec.store.n = 0; save({ host: 'rec.example.test', key: 'old', paired: true }); fs.writeFileSync(path.join(dir, 'car.json'), '{"car":"car-bbbbbb"}'); y = x(); r = lib.adopt(h, y);
        ok(r === 'soon' && did.join() === 'key' && idOf(dir) === 'car-bbbbbb', 'car: they are gone: first the key that the server knows as the other car\'s goes', did.join() + ' ' + idOf(dir));
        await tick(); await tick(); r = lib.adopt(h, y); await tick(); await tick();
        ok(lib.adopt(h, y) === true && idOf(dir) === 'car-aaaaaa' && rec.store.car === 'car-aaaaaa' && sj().key !== 'old' && sj().paired === false, 'car: then the car', r + ' ' + idOf(dir) + ' ' + JSON.stringify(sj()));
        // what the uploader goes by and the file are compared, and the file is written once more
        let saves = 0; const up = { _ready: true, _cfg: { host: 'rec.example.test', key: 'kk', paired: true }, _save: () => { saves++; put(up._cfg); } };
        ok(lib.adopt.kept({ dataDir: d, up }) === false && saves === 1 && lib.adopt.kept({ dataDir: d, up }) === true && saves === 1, 'car: a pairing that did not reach the file is written again', saves);
        rm(d);
    },
    /** The switches handed over. */
    hands(o, ok) {
        const lib = parts(o.linkRoot || ROOT), d = fs.mkdtempSync(path.join(os.tmpdir(), 'catlink-u-')), c = { m: 1e6, u: 1e6 }, k = { mono: () => c.m, uptime: () => c.u, boot: () => 'b' };
        const cc = (name) => new lib.box.BoxOut(Object.assign({ app: 'cat_clusters', dir: path.join(d, 'cat-clusters'), name }, k)), word = cc('state'), hand = cc('handover'), got = [];
        let n = 6;
        const vals = { recOn: 'mine', camsOn: 'mine' };
        const take = (sw) => {
            c.m += 2000; c.u += 2000;
            const g = new lib.Grant(Object.assign({ dataDir: d, version: '0.1.0', settings: { get: (k) => vals[k], set: (k, v) => { vals[k] = v; }, item: () => ({ type: 'bool' }), onChange() {} }, neighbour: { kind: 'new', version: '0.46.0', look: () => 'new' }, base: d, timers: false }, k));
            word.put({ has: { rec: 'mine', cams: 'mine', faults: 'mine' }, ok: true, hand: ++n }); hand.put({ n, host: 'rec.example.test', port: null, prefix: '', car: 'car-aaaaaa', settings: sw });
            g.start({ adopt: () => false }); const r = g.take(); got.push(r === null ? JSON.stringify([g.handed.settings.recOn, g.handed.settings.camsOn]) : r); g.stop();
        };
        // (link_desk.js _handover(): the switch of a role that is given is left out)
        take({ recOn: true, camsOn: true }); take({ recOn: false, camsOn: true }); take({ camsOn: false }); take({});
        ok(got.join(' ') === '[true,true] [false,true] [null,false] [null,null]', 'hands: the switches as handed over; one that is not said stays as it stands here', got.join(' '));
        rm(d);
    },
    /** Since when something is lost (how much, the store counts itself), and that he has read it. */
    count(o, ok) {
        const Diary = parts(o.linkRoot || ROOT).Diary, d = fs.mkdtempSync(path.join(os.tmpdir(), 'catlink-u-')), c = { m: 1e6, w: Date.UTC(2027, 1, 10) }, s = { ready: false, erasedSegs: 0, erasedTrips: 0 };
        const start = () => new Diary({ dataDir: d, store: { stats: () => s }, recorder: { trip: null }, up: { view: () => ({}) }, standing: null, mono: () => c.m, now: () => c.w });
        let b = start(); const go = (segs, trips, ready) => { s.erasedSegs = segs; s.erasedTrips = trips; s.ready = ready !== false; c.m += 1000; c.w += 1000; b.step(); return b.since === null ? '-' : String((b.since - Date.UTC(2027, 1, 10)) / 1000); };
        const got = [go(0, 0, false), go(0, 0), go(4, 2), go(5, 2)]; b = start(); got.push(go(0, 0, false), go(5, 2)); b.tell(); got.push(go(0, 0)); b = start(); got.push(go(0, 0, false), go(0, 0), go(0, 1));
        ok(got.join(' ') === '- - 3 3 3 3 - - - 10' && b.once === true, 'count: the day of the first loss stays over a restart, goes when he has read it, and comes with the next one', got.join(' ') + ' ' + b.once);
        rm(d); fs.mkdirSync(d); c.w = 5e8; b = start(); go(0, 0); go(2, 1); ok(b.since === null, 'count: the car does not know the time yet: no day is made up', b.since);
        rm(d); fs.mkdirSync(d); c.w = Date.UTC(2027, 1, 10); b = start(); go(2, 1); ok(b.since === null, 'count: no diary, and the loss is older than it: no day is made up', b.since); rm(d);
    },
    /** What stands beside us, by the Store's list. */
    async store(o, ok) {
        const lib = parts(o.linkRoot || ROOT), d = fs.mkdtempSync(path.join(os.tmpdir(), 'catlink-u-')), EE = require('events');
        const kind = async (rows) => {
            let sent = '';
            const net = { connect: () => { const s = new EE(); s.setEncoding = s.destroy = () => {}; s.write = (t) => { sent += t; }; setImmediate(() => { s.emit('connect'); if (rows) s.emit('data', JSON.stringify({ type: 'state', components: rows }) + '\n'); else s.emit('error', new Error('x')); }); return s; } };
            const n = new lib.Neighbour({ base: d, net, version: '0.1.0' });
            n.look(null, null);
            for (let i = 0; i < 4; i++) await new Promise((r) => setImmediate(r));
            return [n.look(null, null), n.version, sent.indexOf('"op"') === sent.lastIndexOf('"op"')].join();
        };
        ok(await kind([{ id: 'cat_clusters', installed: '0.45.2' }]) === 'old,0.45.2,true', 'store: 0.45.2 is old');
        ok(await kind([{ id: 'cat_clusters', installed: '0.46.0' }]) === 'new,0.46.0,true', 'store: 0.46.0 is not');
        ok(await kind([{ id: 'cat_clusters', installed: null }, { id: 'other', installed: '1.0' }]) === 'none,,true', 'store: listed and not installed: none');
        ok(await kind(null) === 'unknown,,true', 'store: no updater: not known');
        ok([['0.45.9', true], ['0.46.0', false], ['0.46', false], ['1.0.0', false], ['0.5.0', true], ['x', null]].every((x) => lib.Neighbour.older(x[0]) === x[1]), 'store: versions compared by numbers');
        rm(d);
    },
    /** Parked: not known is not parked. */
    async parked(o, ok) {
        const lib = parts(o.linkRoot || ROOT), c = { m: 1e6, u: 1e6 }, h = {}, res = {};
        const hub = { watch: (i, n, f) => { Object.assign(h, f); res[i] = { available: true }; return Promise.resolve(res[i]); } };
        const s = new lib.Standing({ hub, mono: () => c.m, uptime: () => c.u }), go = (ms) => { c.m += ms; c.u += ms; };
        await new Promise((r) => setImmediate(r));
        const speed = (v) => h.statusCarSpeed2({ speedVehicleCentreOfGravity: v }), lever = (v) => h.statusGearboxDrive({ statusActualStageDrive: v });
        const seen = [s.parked()];
        speed(0); go(4000); seen.push(s.parked());                        // no lever yet
        lever('P'); seen.push(s.parked());                                 // stands, in P
        speed(640); lever('D'); seen.push(s.parked(), s.moving());
        speed(0); lever('P'); seen.push(s.parked()); go(3000); seen.push(s.parked());
        speed(65535); seen.push(s.parked());                               // no speed
        speed(0); go(4000); seen.push(s.parked()); c.u += 3600000; seen.push(s.parked());     // a night
        speed(0); lever('P'); go(4000); res[lib.IF.VI].available = false; seen.push(s.parked());
        ok(seen.map(Number).join('') === '00101010100', 'parked: stands for 3 s, in P; not known is not parked', seen.map(Number).join(''));
    },
};
const idOf = (dir) => { try { return JSON.parse(fs.readFileSync(path.join(dir, 'car.json'), 'utf8')).car; } catch (e) { return null; } };
const rm = (p) => { if (fs.lstatSync(p).isDirectory()) { fs.readdirSync(p).forEach((n) => rm(path.join(p, n))); fs.rmdirSync(p); } else fs.unlinkSync(p); };
/** A copy of apps/cat_link with one place changed. */
function tree(root, file, a, b) {
    const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'catlink-t-'))), to = path.join(d, 'apps', 'cat_link'), from = path.join(root, 'apps', 'cat_link');
    fs.mkdirSync(path.join(d, 'apps')); fs.mkdirSync(to);
    fs.readdirSync(from).filter((f) => /\.js(on)?$/.test(f)).forEach((f) => fs.writeFileSync(path.join(to, f), fs.readFileSync(path.join(from, f))));
    const src = fs.readFileSync(path.join(to, file), 'utf8');
    if (src.indexOf(a) < 0) throw new Error(file + ': the line is not there');
    fs.writeFileSync(path.join(to, file), src.replace(a, b));
    return d;
}
/** The app's files with shared/ beside them, as in the package. */
function parts(tree) {
    const Module = require('module'), APP = path.join(tree, 'apps', 'cat_link'), SH = path.join(ROOT, 'shared'), KIT = path.join(ROOT, 'kit', 'runtime'), old = Module._resolveFilename;
    Module._resolveFilename = function (req, parent, a, b) {
        const d = parent && parent.filename ? path.dirname(parent.filename) : '';
        if ((d === APP || d === SH) && req.indexOf('./kit/') === 0) return old.call(this, path.join(KIT, req.slice(6)), parent, a, b);
        if (d === APP && req.indexOf('./') === 0 && !fs.existsSync(path.join(APP, req.slice(2) + '.js'))) return old.call(this, path.join(SH, req.slice(2)), parent, a, b);
        return old.call(this, req, parent, a, b);
    };
    const r = (n) => require(path.join(APP, n + '.js'));
    const out = { box: require(path.join(SH, 'shm_box.js')), IF: require(path.join(SH, 'rec_signals.js')).IF, ValuesIn: r('values_in'), adopt: r('adopt'), Neighbour: r('neighbour'), Grant: r('grant'), Diary: r('diary'), Standing: r('standing') };
    Module._resolveFilename = old;
    return out;
}

(async () => {
    const kind = has('--fast') ? 'desk' : 'cc', only = arg('only');
    let bad = 0, good = 0;
    const all = Object.assign({}, U, S);
    if (has('--mutants')) {
        const pat = arg('pat');
        for (const m of MUTANTS.filter((y) => !pat || (y[0] + ' ' + y[1]).indexOf(pat) >= 0)) {
            const tree = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'catlink-m-'))), to = path.join(tree, 'apps', 'cat_link'), from = path.join(ROOT, 'apps', 'cat_link');
            fs.mkdirSync(path.join(tree, 'apps')); fs.mkdirSync(to);
            fs.readdirSync(from).filter((f) => /\.js(on)?$/.test(f)).forEach((f) => fs.writeFileSync(path.join(to, f), fs.readFileSync(path.join(from, f))));
            let src = fs.readFileSync(path.join(to, m[0]), 'utf8'), there = src.indexOf(m[2]) >= 0;
            src = src.replace(m[2], m[3]);
            if (m[5]) { there = there && src.indexOf(m[5]) >= 0; src = src.split(m[5]).join(m[6]); }
            fs.writeFileSync(path.join(to, m[0]), src);
            const seen = []; let threw = null;
            try { await all[m[4]]({ kind: 'desk', linkRoot: tree }, (c, what, why) => { if (!c) seen.push(what); }); } catch (e) { threw = e.message; }
            rm(tree);
            // the first one is no mutant: the copy itself must pass
            if (m[2] === '') { if (!seen.length && !threw) { good++; console.log('ok   the copy unchanged passes ' + m[4]); } else { bad++; console.log('FAIL the copy unchanged: ' + (threw || seen[0])); } continue; }
            if (there && seen.length) { good++; console.log('ok   ' + m[0] + ', ' + m[1] + ': ' + seen[0]); } else { bad++; console.log('FAIL ' + m[0] + ', ' + m[1] + ': ' + (there ? threw || 'nobody saw it' : 'the line is not there')); }
        }
    } else {
        for (const n of Object.keys(all).filter((x) => !only || only.split(',').indexOf(x) >= 0)) {
            const t = Date.now();
            await all[n]({ kind, linkRoot: process.env.LINK_ROOT || undefined }, (c, what, why) => { if (c) good++; else bad++; console.log((c ? 'ok   ' : 'FAIL ') + what + (!c || has('-v') ? ': ' + why : '')); });
            if (has('-v')) console.log('     ' + n + ' ' + Math.round((Date.now() - t) / 1000) + ' s');
        }
    }
    console.log('\n' + good + ' ok, ' + bad + ' failed');
    process.exit(bad ? 1 : 0);
})().catch((e) => { console.log('FAIL ' + (e && e.stack || e)); process.exit(1); });
