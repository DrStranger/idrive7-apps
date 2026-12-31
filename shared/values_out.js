'use strict';
/**
 * values_out.js - what only Cat Clusters can read of the car, for Cat Link's trips once it records (0.46.0): the engine units' values, for one app
 * alone may ask on the diagnostic link, and the timed runs. /dev/shm/cat-clusters/values.json: the head of shm_box.js and
 *   { vals: { <id>: [value, t_mono, t_up] }, runs: [the last RUNS of runs.js, as a trip's meta holds them] }
 * Each value with its own two stamps: the file's are newer than an old value in it. At most once a second, and only on something new.
 *
 *   const o = new ValuesOut({ out: BoxOut, live(), trip(), running(), fesAge() });
 *   o.want(id) -> ms, 0: not asked for      o.put(id, v)      o.addRun(run)      o.tick() once a second
 *
 * The recorder's own wishes end with its recording, so these are wishes of their own: the same ids at the same paces (rec_format COLUMNS), only
 * while live() (recording is given and Cat Link says it holds it) and the engine runs. So is the wake of the poller (kit/dids.js: units given up while
 * they slept are asked again), as the recorder has it: once as Cat Link's trip() begins, or the engine runs without one. Plain Node 8.
 */
const F = require('./rec_format');

const RUNS = F.RUN.MAX_IN_META, EVERY_MS = 1000, FES_MS = 3000, BOOST_MS = 400;
const PACE = Object.create(null);
F.COLUMNS.forEach((c) => { if (c.uds) PACE[c.uds] = c.uds === 'boost' ? BOOST_MS : c.pace > 0 ? c.pace : 0; });
const isNum = (v) => typeof v === 'number' && isFinite(v);

class ValuesOut {
    constructor(o) {
        this.out = o.out; this.live = o.live; this.trip = o.trip; this.running = o.running; this.fesAge = o.fesAge;
        this.vals = {}; this.runs = []; this.dirty = false; this.at = null;
        this.poller = null; this.awake = false;
    }
    want(id) {
        const p = PACE[id];
        if (!(p > 0) || !this.live() || !this.running()) return 0;
        return id === 'boost' && this.fesAge() < FES_MS ? 0 : p;       // the display's own signal is there: as the recorder asks it
    }
    put(id, v) {
        if (PACE[id] === undefined || !isNum(v) || !this.live()) return;
        const up = this.out.uptime();
        this.vals[id] = [Math.round(v * 1000) / 1000, Math.round(this.out.mono()), up === null ? null : Math.round(up)];
        this.dirty = true;
        this.tick();
    }
    addRun(r) {
        const c = r && F.cleanRun(Object.assign({}, r, { g0: r.g0 === undefined ? null : r.g0, g1: r.g1 === undefined ? null : r.g1 }));
        if (!c) return;
        this.runs = this.runs.concat([c]).slice(-RUNS);                 // kept also before the grant: the last ones go with the first file
        this.dirty = true;
        this.tick();
    }
    _wake() {
        const on = this.live() && (this.trip() || this.running());
        if (on && !this.awake && this.poller) this.poller.wake();
        this.awake = on;
    }
    tick() {
        this._wake();
        if (!this.dirty || !this.live()) return;
        const t = this.out.mono();
        if (this.at !== null && t - this.at < EVERY_MS && t >= this.at) return;
        this.at = t;
        if (this.out.put({ vals: this.vals, runs: this.runs })) this.dirty = false;
    }
    drop() { this.vals = {}; this.at = null; this.out.remove(); }
}

ValuesOut.PACE = PACE;
module.exports = ValuesOut;
