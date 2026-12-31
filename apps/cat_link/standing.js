'use strict';
/**
 * standing.js - is the car parked, by our own eyes: it stands (speed 0 for STILL_MS) and the lever is in P. Not known is not parked: no speed yet, no lever yet,
 * a service gone, or a night of sleep since either was said. (kit/runtime/parked.js calls a car without a speed parked; that is for games.)
 *
 *   const s = new Standing({ hub, log });   s.parked()   s.moving()  (over 3 km/h, or the lever in a drive position)
 * Joins the recorder's subscriptions and asks for nothing more often than it does. Never throws. Plain Node 8 (the car's 8.16.2).
 */
const { hrMono, readUptime } = require('./shm_box');
const RS = require('./rec_signals');

const STILL_MS = 3000, SLEPT_MS = 5000, MOVE_KMH = 3;
const { V2, VI } = RS.IF;

class Standing {
    /** o: hub, log; tests: mono, uptime. */
    constructor(o) {
        this.mono = o.mono || hrMono; this.uptime = o.uptime || readUptime;
        this.st = RS.newState();
        this.speed = null; this.lever = null; this.since = null; this.clock = null; this.res = {};
        const take = (iface, field, fn) => { const h = {}; h[field] = (v) => { try { this._awake(); fn(RS.decode(iface, field, v, this.st)); } catch (e) { /* not known */ } };
            try { Promise.resolve(o.hub.watch(iface, '1', h, o.log)).then((r) => { this.res[iface] = r; }, () => {}); } catch (e) { /* not known */ } };
        take(V2, 'statusCarSpeed2', (d) => {
            const v = typeof d.speed_kmh === 'number' ? d.speed_kmh : null;
            if (v !== 0) this.since = null; else if (this.speed !== 0) this.since = this.mono();
            this.speed = v;
        });
        take(VI, 'statusGearboxDrive', (d) => { if (d.lever !== undefined) this.lever = d.lever; });
    }
    /** The head unit slept, or a service is gone: what was known is not. */
    _awake() {
        const m = this.mono(), up = this.uptime(), c = this.clock;
        this.clock = up === null ? null : up - m;
        if (c !== null && this.clock !== null && this.clock - c > SLEPT_MS) { this.speed = this.lever = this.since = null; }
        if (this.res[V2] && this.res[V2].available === false) this.speed = this.since = null;
        if (this.res[VI] && this.res[VI].available === false) this.lever = null;
    }
    parked() { try { this._awake(); return this.lever === 'P' && this.speed === 0 && this.since !== null && this.mono() - this.since >= STILL_MS; } catch (e) { return false; } }
    moving() { try { this._awake(); return (this.speed !== null && this.speed > MOVE_KMH) || this.lever === 'D' || this.lever === 'R'; } catch (e) { return true; } }
}

module.exports = Standing;
