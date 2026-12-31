'use strict';
/**
 * diag_quiet.js - when Cat Clusters keeps off the car's diagnostic link, so that the app Faults («Ошибки») reads and clears undisturbed
 * (0.46.0). The head unit has one such link for every app, takes one request at a time and turns the next one away: Faults gives up after a few
 * refusals, and a request of ours may keep a unit in the session that Faults has opened for a clear.
 *
 *   const q = new DiagQuiet({ car: () => the real car's car.js (never the demo's), log });
 *   q.heard(uds)    every answer on the link, whoever asked (kit/readonly-diag.js frames())
 *   q.held()        true: nothing may leave now. Asked by hud.js _startDme at each tick, and by the link right before every attempt
 *   q.on            the last answer of held()
 *
 * Held while all of this is so:
 *   - the car stands (its own speed is exactly 0) and the engine does not turn (rpm exactly 0). Unknown is not 0: then all goes on as before;
 *     A zero that a service left behind when it went away (car.js current()) is not known either;
 *   - its lever is in P, or not known: speed 0 and rpm 0 with the lever elsewhere is a Start-Stop halt on the road;
 *   - Faults is at work: /dev/shm/cat-faults/pack.json (written each time its page opens) or out.json (after each full read) changed in the
 *     last WORK_MS (a clear wants a read at most 5 min old), or an answer that only another tester can have asked for came in the last FRAME_MS:
 *     to 19 (the fault memory), 14 (its clear) or 10 (a session), with their refusals. Cat Clusters cannot send any of these (check() there).
 * With the engine running nothing changes, whatever the files say. Nothing is stored and nobody has to end it: it ends by itself.
 *
 * The files are only looked at (lstat, never opened), and only while the car stands with the engine off. Anybody may have written them: at
 * worst the readouts pause in a parked car for as long as somebody keeps changing them. How old a change is: by the file's time when it is seen
 * first, before now or after it (then the clock was set back since: WORK_MS off or more, it is no change of now), from then on by the steady
 * clock and /proc/uptime, the older of the two counts: the steady clock stands still while the head unit sleeps, and a file from last night
 * must not count in the morning.
 * Never throws. Plain Node 8 (the car's 8.16.2).
 */
const fs = require('fs');
const path = require('path');

const BASE = '/dev/shm', DIR = 'cat-faults', FILES = ['pack.json', 'out.json'];
const WORK_MS = 6 * 60000, FRAME_MS = 40000;
const SIDS = [0x19, 0x14, 0x10];

const hrMono = () => { const t = process.hrtime(); return t[0] * 1000 + t[1] / 1e6; };
function readUptime() {
    try {
        const s = parseFloat(String(fs.readFileSync('/proc/uptime', 'utf8')).split(' ')[0]);
        return isFinite(s) ? s * 1000 : null;
    } catch (e) { return null; }
}

/** An answer that no request of Cat Clusters can have brought. */
function foreign(uds) {
    if (!uds || !uds.length) return false;
    return uds[0] === 0x7F ? SIDS.indexOf(uds[1]) >= 0 : SIDS.indexOf(uds[0] - 0x40) >= 0;
}

class DiagQuiet {
    /** o: { car() -> { live: { speed, rpm } }, log }; tests: base (instead of /dev/shm), mono() ms, uptime() ms | null, now() */
    constructor(o) {
        this.car = o.car;
        this.log = o.log || null;
        this.dir = path.join(o.base || process.env.CAT_FAULTS_SHM || BASE, DIR);
        this.mono = o.mono || hrMono;
        this.uptime = o.uptime || readUptime;
        this.now = o.now || Date.now;
        this.seen = {};                 // file -> { sig, at: { mono, up } | null }
        this.frame = null;              // when a foreign answer came last
        this.on = false;
        this.since = 0;
    }

    _at(age) { const up = this.uptime(); return { mono: this.mono() - age, up: up === null ? null : up - age }; }
    /** ms since at: the older of the two clocks. */
    _age(at) {
        const a = this.mono() - at.mono, up = at.up === null ? null : this.uptime();
        return up === null ? a : Math.max(a, up - at.up);
    }

    heard(uds) { try { if (foreign(uds)) this.frame = this._at(0); } catch (e) { /* the link goes on */ } }

    /** The car stands and its engine does not turn, both known. */
    _parked() {
        const c = this.car(), live = (c && c.live) || {}, now = (k) => typeof c.current !== 'function' || c.current(k);
        return live.speed === 0 && live.rpm === 0 && (live.stage === undefined || live.stage === 'P') && now('speed') && now('rpm');
    }

    /** One of Faults' files changed lately. */
    _files() {
        let any = false;
        FILES.forEach((f) => {
            let st = null;
            try { st = fs.lstatSync(path.join(this.dir, f)); } catch (e) { st = null; }
            if (!st || !st.isFile()) { delete this.seen[f]; return; }
            const t = st.mtime.getTime(), sig = [st.ino, st.size, t].join(':');
            let s = this.seen[f];
            if (!s || s.sig !== sig) {
                const age = Math.abs(this.now() - t);
                s = this.seen[f] = { sig, at: age < WORK_MS ? this._at(age) : null };
            }
            if (!s.at) return;
            if (this._age(s.at) < WORK_MS) any = true; else s.at = null;
        });
        return any;
    }

    _work() {
        if (this.frame) { if (this._age(this.frame) < FRAME_MS) return true; this.frame = null; }
        return this._files();
    }

    held() {
        let on = false;
        try { on = this._parked() && this._work(); } catch (e) { on = false; }
        if (on !== this.on) {
            this.on = on;
            const t = this.mono();
            try {
                if (this.log) this.log.info(on ? 'diag link: quiet, Faults is at work' : 'diag link: asking again after ' + Math.round((t - this.since) / 1000) + ' s');
            } catch (e) { /* a log never stops anything */ }
            this.since = t;
        }
        return on;
    }
}

DiagQuiet.foreign = foreign;
DiagQuiet.WORK_MS = WORK_MS;
DiagQuiet.FRAME_MS = FRAME_MS;
module.exports = DiagQuiet;
