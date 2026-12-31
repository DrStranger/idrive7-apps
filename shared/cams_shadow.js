'use strict';
/**
 * cams_shadow.js - before Cat Link may warn of cameras for Cat Clusters, both decide for a while and Cat Clusters, whose own word the driver sees,
 * counts how the two agree (0.46.0; link_desk.js holds the count between drives).
 *
 *   const s = new CamsShadow(n, reset);   s.feed(ours, theirs, ms)   the two status() of one moment (cams_show.js targetOf), 4 times a second
 *   s.drive() -> a drive's line for the log, or ''            s.n: warnings the same in a row; s.passed()
 *                                                           s.reset: a count went back to 0 (until it has passed)
 *
 * One warning is one target: its kind and its limit. The same: both name it, Cat Link at most LATE_MS after us. Later, or never while ours was up
 * and WAIT_MS after: the count begins again from 0. One that Cat Link alone names is said in the line and changes no count (its base may be
 * newer). Nothing here draws or decides anything. Plain Node 8.
 */
const { targetOf } = require('./cams_show');

const NEED = 20, LATE_MS = 500, WAIT_MS = 5000, EARLY_MS = 30000;
const keyOf = (st) => { const g = targetOf(st); return g ? g.type + '|' + g.phase + '|' + g.lim : null; };

class CamsShadow {
    constructor(n, reset) {
        this.n = n > 0 ? Math.min(NEED, Math.floor(n)) : 0;
        this.reset = reset === true;
        this.at = null;                             // of the last feed()
        this.ours = null; this.theirs = null;       // { key, at, end, paired }: the last target of each
        this._zero();
    }
    _zero() { this.t = { same: 0, old: 0, only: 0, late: 0 }; }
    passed() { return this.n >= NEED; }
    _again() { if (this.n > 0) this.reset = true; this.n = 0; }
    _miss(what) { this.t[what]++; this._again(); }
    feed(a, b, t) {
        // nothing compared for a while: what was up then is another matter
        if (this.at !== null && t - this.at > WAIT_MS) { this._closeOurs(); this._closeTheirs(); this.ours = this.theirs = null; }
        this.at = t;
        const ka = keyOf(a), kb = keyOf(b);
        // our target went away (or changed) and Cat Link's has not come: missed, WAIT_MS later
        if (this.ours && this.ours.key !== ka && this.ours.end === null) this.ours.end = t;
        if (this.theirs && this.theirs.key !== kb && this.theirs.end === null) this.theirs.end = t;
        if (kb && (!this.theirs || this.theirs.end !== null)) { this._closeTheirs(); this.theirs = { key: kb, at: t, end: null, paired: false }; }
        if (ka && (!this.ours || this.ours.end !== null)) { this._closeOurs(); this.ours = { key: ka, at: t, end: null, paired: false }; }
        const o = this.ours, l = this.theirs;
        if (o && l && !o.paired && !l.paired && o.key === l.key && (l.end === null || o.at - l.end < WAIT_MS) && o.at - l.at < EARLY_MS) {
            o.paired = l.paired = true;
            const late = Math.max(0, l.at - o.at);
            this.t.late = Math.max(this.t.late, late);
            if (late > LATE_MS) this._again(); else { this.n = Math.min(NEED, this.n + 1); if (this.passed()) this.reset = false; }
            this.t.same++;
        }
        if (o && o.end !== null && t - o.end >= WAIT_MS) { this._closeOurs(); this.ours = null; }
        if (l && l.end !== null && t - l.end >= WAIT_MS) { this._closeTheirs(); this.theirs = null; }
    }
    _closeOurs() { if (this.ours && !this.ours.paired) { this.ours.paired = true; this._miss('old'); } }
    _closeTheirs() { if (this.theirs && !this.theirs.paired) { this.theirs.paired = true; this.t.only++; } }
    drive() {
        this._closeOurs(); this._closeTheirs();
        // one still up when the drive ends stays known, or it would be counted once more
        if (this.ours && this.ours.end !== null) this.ours = null;
        if (this.theirs && this.theirs.end !== null) this.theirs = null;
        const t = this.t;
        this._zero();
        return t.same + t.old + t.only ? 'cams beside Cat Link: ' + t.same + ' the same, ' + t.old + ' only here, ' + t.only + ' only there, latest by ' + (t.late / 1000).toFixed(1) + ' s; ' + this.n + ' of ' + NEED + ' in a row' : '';
    }
}

CamsShadow.NEED = NEED;
module.exports = CamsShadow;
