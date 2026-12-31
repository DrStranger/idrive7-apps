'use strict';
/**
 * values_in.js - what only Cat Clusters can read of the car, into our trips: the engine units' values and the timed runs, out of its file values.json
 * (shared/values_out.js). One app alone may ask on the diagnostic link, and that is Cat Clusters.
 *
 * A value counts from the moment it was read (its own two stamps, not the file's): the older of the two ages, for the steady clock stands still while the
 * head unit sleeps. One whose hold in the recorder is over already is no value. A run goes into the trip that was open when it was driven, once.
 *
 *   const v = new ValuesIn({ recorder });   v.start();   v.stop();
 * Never throws. Plain Node 8 (the car's 8.16.2).
 */
const path = require('path');
const { BoxIn, base, ageOf } = require('./shm_box');
const { UDS_STALE } = require('./rec_signals');

const EVERY_MS = 250, FUTURE_MS = 1000;
const isNum = (v) => typeof v === 'number' && isFinite(v);

class ValuesIn {
    /** o: recorder; tests: base, mono, uptime, boot, timers false. */
    constructor(o) {
        this.rec = o.recorder;
        this.in = new BoxIn({ app: 'cat_clusters', dir: path.join(o.base || base(), 'cat-clusters'), name: 'values', ttl: Infinity, mono: o.mono, uptime: o.uptime, boot: o.boot });
        this.at = {};                        // id -> the stamp taken last
        this.runs = Object.create(null);
        this.timers = o.timers !== false; this.timer = null;
    }
    start() {
        if (this.timer || !this.timers) return;
        this.timer = setInterval(() => this.look(), EVERY_MS);
        if (this.timer.unref) this.timer.unref();
    }
    stop() { if (this.timer) clearInterval(this.timer); this.timer = null; }
    look() {
        try {
            const r = this.in.read(), o = r.obj;
            if (!o) return;
            const now = this.in.mono(), up = this.in.uptime(), vals = o.vals && typeof o.vals === 'object' ? o.vals : {}, put = this.rec.hooks().put;
            Object.keys(UDS_STALE).forEach((id) => {
                const x = vals[id];
                if (!Array.isArray(x) || !isNum(x[0]) || !isNum(x[1]) || !(x[2] === null || isNum(x[2])) || this.at[id] === x[1]) return;
                this.at[id] = x[1];
                const age = ageOf({ t_mono: x[1], t_up: x[2] }, now, up);
                if (age < -FUTURE_MS || age >= UDS_STALE[id]) return;
                put(id, x[0], now - Math.max(0, age));
            });
            (Array.isArray(o.runs) ? o.runs.slice(-8) : []).forEach((run) => {
                if (!run || typeof run !== 'object' || !isNum(run.m0) || !isNum(run.m1)) return;
                const k = run.k + '|' + run.m0 + '|' + run.m1, trip = this.rec.trip;
                if (this.runs[k] || !trip || run.m0 < trip.startMono - FUTURE_MS || run.m1 > now + FUTURE_MS) return;
                this.runs[k] = true;
                this.rec.addRun(run);
            });
        } catch (e) { /* the next look */ }
    }
}

module.exports = ValuesIn;
