'use strict';
/**
 * steady.js - "how long ago" and "how long yet" inside one process: a clock in milliseconds that is never set (0.46.0).
 *
 * Date.now() is the head unit's wall clock. GPS or the network sets it, minutes after a start, by seconds or by years, in either direction. An age or a
 * deadline worked out from it then stands still until the clock has caught up again, or is over at once. process.hrtime() is never set, but it stands
 * still while the head unit sleeps: by it a value of the evening is two seconds old in the morning.
 *
 *   now()    Date.now() as it was at the start, going on by itself: the same number as long as nobody sets the clock, never less than the one before,
 *            and a sleep counts. Not the time of day, and worth nothing in a file or beside a file's time: those stay with Date.now()
 *
 * The two clocks are looked at together. As long as both went on alike, the wall clock's step is taken. When they did not (over APART_MS, or the wall clock went
 * back), /proc/uptime, which goes on in a sleep and is never set, says which of them is right. Without it (not Linux) a step forward is taken for a
 * sleep and one back for the clock being set. Never throws. Plain Node 8 (the car's 8.16.2), core modules only.
 */
const fs = require('fs');

const APART_MS = 200;
const mono = () => { const t = process.hrtime(); return t[0] * 1000 + t[1] / 1e6; };
const readUptime = () => { try { const s = parseFloat(String(fs.readFileSync('/proc/uptime', 'utf8')).split(' ')[0]); return isFinite(s) ? s * 1000 : null; } catch (e) { return null; } };

class Steady {
    /** o, for the checks: uptime() -> ms or null. */
    constructor(o) {
        this.uptime = (o && o.uptime) || readUptime;
        this.wall = Date.now(); this.mono = mono();
        this.at = this.wall;                        // what now() said last
        this.anchor = { at: this.at, up: this.uptime() };
    }
    now() {
        const w = Date.now(), m = mono(), dw = w - this.wall, dm = m - this.mono;
        if (dw === 0 && dm < APART_MS) return this.at;
        this.wall = w; this.mono = m;
        if (dw > 0 && Math.abs(dw - dm) <= APART_MS) { this.at += dw; return this.at; }
        const up = this.uptime();
        let step = dw > 0 ? dw : Math.max(0, dm);
        if (up !== null && this.anchor.up !== null) {
            const gone = Math.max(0, dm, this.anchor.at + up - this.anchor.up - this.at);
            if (!(dw > 0 && Math.abs(dw - gone) <= APART_MS)) step = gone;
        }
        this.at += Math.round(step);
        this.anchor = { at: this.at, up };
        return this.at;
    }
}

const one = new Steady();
module.exports = { now: () => one.now(), Steady, APART_MS };
