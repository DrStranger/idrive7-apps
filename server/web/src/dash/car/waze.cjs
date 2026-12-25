'use strict';
/**
 * waze.cjs - the phone's map on the page: Maps on cluster (another app of the car) is not here, so the map is there or
 * not as the editor's switch says, and while it is there it knows a next turn. set() is rig.cjs's; the rest is what
 * hud.js calls. The street is nobody's: a turn every kilometre and a half, right and left by turns.
 */
const TURNS = [['right', 'slight_right'], ['left', 'right'], ['roundabout', 'left']];
const EVERY_M = 1500;

class Waze {
    constructor(cfg, log, onChange) {
        this.onChange = onChange || (() => {});
        this.up = false;
        this.m = 0;                   // metres driven, rig.cjs counts them
    }
    set(on) { if (this.up === on) return; this.up = on; this.onChange(); }
    start() {}
    stop() {}
    want() {}
    strict() {}
    hosting() {}
    hostState() {}
    away() {}
    /** No map for longer than a moment: the theme says it waits for one. */
    waited() { return !this.up; }
    info() { return { text: this.up ? 'on' : 'off', up: this.up, ok: true, code: this.up ? 'showing' : 'off' }; }
    stateInfo() { return this.info(); }
    turnNow() {
        if (!this.up) return null;
        const left = EVERY_M - this.m % EVERY_M, t = TURNS[Math.floor(this.m / EVERY_M) % TURNS.length];
        const m = left >= 1000 ? (left / 1000).toFixed(1).replace('.', ',') + ' km' : (left > 100 ? Math.round(left / 50) * 50 : Math.max(10, Math.round(left / 10) * 10)) + ' m';
        return { turn: t[0], turn_exit_deg: t[0] === 'roundabout' ? 90 : NaN, turn_dist: m, turn_src: 'carplay', turn_age_ms: 0, at: Date.now() };
    }
}
module.exports = Waze;
