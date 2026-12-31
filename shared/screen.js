'use strict';
/**
 * screen.js - the cluster and the HUD share one screen (cluster-render before 0.5.1 shows the cluster panel and the
 * HUD under one scene, never both at once), so the two tell each other what they show. In Cat Clusters they are
 * the two engines of one app (apps/cat_clusters/main.js), one Screen each. The files below are the ones the
 * bimmer-lab apps that draw one of the two (Cluster Themes, HUD Widgets) use as well, so those must not run next to
 * Cat Clusters: two apps writing one file overwrite each other, and the other side acts on claims not meant for it.
 *
 * Each side writes <dir>/<me>.json about every 2 s: { on, claim, at }. "on": it is drawing a theme or layout now.
 * "claim": when the driver last took the screen for it on its page (Date.now(), 0 = never since it started): so it is a whole
 * number and never later than the file. Any other one (timeOf) is no claim, neither now nor once that moment has come.
 * Each side reads the other's file. A claim from the other side that is newer than our own makes us step aside:
 * we draw nothing ("yielded") until the driver picks a theme or layout on our own page again (claim()). The
 * yield is saved in <dataDir>/screen.json (the engine's own data folder) with the claim it is for, so it survives a restart
 * of the unit (the files in /dev/shm don't). One kept by 0.45.3 or older has no claim in it: it is obeyed, unless the other
 * side's file still has a claim that is none.
 * The page asks first (page.js, "Turn HUD off?"); otherOn() says whether there is anything to ask about.
 * cluster-render 0.5.1+ gives the panel its own scene id (0x10004f8; the HUD keeps 0x1000400), so both can show at
 * once: while either side sees that in cluster-render's status ("apart" in its file), neither steps aside (Nov 11 2026).
 * A claim that was already there when we started is not acted on (it is old news).
 *
 *   dir: /dev/shm/bimmer-lab (0777: the two sides may run as different users); env SCREEN_DIR on the Mac bench.
 * Every app may write there: plain_file.js reads and writes, and what is no plain file counts as none.
 * Plain Node 8 (the car's 8.16.2).
 */
const fs = require('fs');
const path = require('path');
const Plain = require('./plain_file');

const DIR = '/dev/shm/bimmer-lab';
const BEAT_MS = 2000;
const FILE_MAX = 4096;
const FRESH_MS = 7000;           // the time of the other side's file this far from now: it isn't running
const TIME_MAX = 8.64e15;        // the last moment there is (Date)
const NAMES = { cluster: 'The cluster theme', hud: 'The HUD' };   // what the other side is called on the page and in the log

/** A claim as the protocol has it: 0, or a moment in whole ms up to max; else null. */
const timeOf = (v, max) => (typeof v === 'number' && Math.floor(v) === v && v >= 0 && v <= max ? v : null);

class Screen {
    /**
     * me: 'cluster' | 'hud'. isOn(): this side draws something now. onChange(): the yield changed (rebuild).
     * apart(): true when cluster-render gives the panel and the HUD their own scenes (0.5.1+), so both show at once:
     * then neither side steps aside (either one knowing is enough: it writes "apart" in its file).
     */
    constructor(me, dataDir, log, isOn, onChange, apart) {
        this.me = me;
        this.other = me === 'cluster' ? 'hud' : 'cluster';
        this.otherName = NAMES[this.other];
        this.dir = process.env.SCREEN_DIR || DIR;
        this.memo = dataDir ? path.join(dataDir, 'screen.json') : null;
        this.log = log;
        this.isOn = isOn;
        this.onChange = onChange || (() => {});
        this.apart = apart || (() => false);
        this.skips = new Plain.Skips((code, n) => log.warn('screen: ' + (code ? 'cannot write ' + this.dir + ' (' + (code === 'notdir' ? code : Plain.text()) + ')' : 'written again, ' + n + ' left out')));
        this.claimAt = 0;
        this.seen = null;            // the other app's last claim we know about (null: not read yet)
        this.peer = null;            // its last file: { on, claim, at } or null
        this.odd = null;             // the last value there that was no claim
        this.yielded = false;
        this.unsaid = false;         // the yield was kept without its claim (0.45.3 or older)
        try {
            const m = JSON.parse(fs.readFileSync(this.memo, 'utf8'));
            this.unsaid = m.yielded === true && m.claim === undefined;
            this.yielded = this.unsaid || (m.yielded === true && timeOf(m.claim, TIME_MAX) > 0);
        } catch (e) { /* first run */ }
    }

    start() {
        this.timer = setInterval(() => this.beat(), BEAT_MS);
        this.beat();
    }
    stop() { clearInterval(this.timer); this._write(false); }

    /** Both screens show at once (this side or the other one says so): nothing to share. */
    together() { return this.apart() === true || !!(this.peer && this.peer.apart); }

    /** The other side is drawing on the shared screen now (never while both can show: nothing to ask about). */
    otherOn() { return !this.together() && !!(this.peer && this.peer.on); }

    /** The driver picked a theme or layout here: take the screen (the other side steps aside on its next read). */
    claim() {
        this.claimAt = Date.now();
        this._setYield(false);
        this._write(this.isOn());
    }

    /** The driver picked "off" here: no claim, but no longer stepping aside either. */
    release() { this._setYield(false); }

    beat() {
        this._read();
        this._write(this.isOn());
    }

    _read() {
        let p = null;
        try {
            const f = path.join(this.dir, this.other + '.json');
            const st = fs.lstatSync(f);
            if (Math.abs(Date.now() - st.mtime.getTime()) < FRESH_MS) p = Plain.parse(Plain.read(f, FILE_MAX, { folder: true }).buf);
        } catch (e) { p = null; }
        let claim = 0, strange = false;
        if (p && typeof p === 'object' && p.claim !== undefined) {
            claim = timeOf(p.claim, Date.now() + FRESH_MS);
            if (claim === null) {
                if (this.odd !== p.claim) this.log.warn('screen: ' + this.otherName + ': its file has no moment of a claim, left alone');
                this.odd = p.claim;
                claim = 0;
                strange = true;
                if (this.seen === null && this.unsaid && this.yielded) this._setYield(false);       // most likely what the last run stepped aside for
            } else if (claim === this.odd) claim = 0;
        }
        this.peer = p && typeof p === 'object' ? { on: p.on === true, claim, apart: p.apart === true } : null;
        if (this.together() && this.yielded) {
            this.log.info('screen: the cluster and the HUD can show at once now, ' + this.otherName + ' no longer has to have it alone');
            this._setYield(false);
        }
        if (this.seen === null) { if (!strange) this.seen = claim; return; }      // there before we started
        if (claim > this.seen) {
            this.seen = claim;
            if (this.together()) return;
            if (claim > this.claimAt && !this.yielded) {
                this.log.info('screen: ' + this.otherName + ' took the screen, stepping aside');
                this._setYield(true, claim);
            }
        }
    }

    _write(on) {
        const f = path.join(this.dir, this.me + '.json');
        const no = Plain.folder(this.dir, 0o777, { any: true });             // (whatever else is wrong with the folder, the write says)
        this.skips.did(no === 'notdir' ? no : Plain.write(f, f + '.' + process.pid + '.tmp',
            JSON.stringify({ on: on === true, claim: this.claimAt, at: Date.now(), apart: this.apart() === true }), 0o666));
    }

    _setYield(on, claim) {
        if (on === this.yielded) return;
        this.yielded = on;
        this.unsaid = false;
        if (this.memo) { try { fs.writeFileSync(this.memo, JSON.stringify(on ? { yielded: true, claim } : { yielded: false })); } catch (e) { this.log.warn('screen: cannot save ' + this.memo); } }
        this.onChange();
    }
}

Screen.NAMES = NAMES;
module.exports = Screen;
