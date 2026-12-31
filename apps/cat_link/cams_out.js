'use strict';
/**
 * cams_out.js - the speed cameras as we decide them, for Cat Clusters to draw: /dev/shm/cat-link/cams.json (read by shared/cams_remote.js). We draw nothing.
 *
 * The camera service itself is Cat Clusters' own (shared/cams.js with shared/position.js), on our key, our folder and our settings. It is made when it is needed and
 * thrown away when it is not, for only that gives its memory back. It runs
 *   held           the cameras are ours: always
 *   compared       asked for, paired, camsOn, memory enough: Cat Clusters warns, and compares what we would have said (shared/cams_shadow.js)
 *   a short look   too little memory for that (memory.js): only parked, without a trip, LOOK_MS long, so that Cat Clusters sees we are ready and gives them at once,
 *                  whether memory was short at his press or only later (noshadow)
 *
 * cams.json: { cam, sec, why, n }. cam and sec as cams.js status() gives them, without the country (it would tell where the car is). why: null | 'off' (camsOn) |
 * 'base' (none: no accepted key, or not here yet) | 'pos' (not known where the car is) | 'law' (ours, and the law of this country forbids the warnings). Written on a change, GAP_MS apart at least, and once a second.
 *
 *   const c = new CamsOut({ hub, settings, dataDir, version, log, up, grant, standing, turn, trip, memory });
 *   c.step()  once a second      c.roles()  the word has changed      c.ready()      c.why()      c.view()  cams.js view() or null      c.mode      c.stop()
 * Never throws. Plain Node 8 (the car's 8.16.2).
 */
const path = require('path');
const { BoxOut, base, hrMono } = require('./shm_box');

const GAP_MS = 250, BEAT_MS = 1000, LOOK_MS = 120000, LOOK_AGAIN_MS = 600000;
/** position.js view().state: nobody can say where the car is. 'quiet' is that only while it moves. */
const LOST = ['off', 'waiting', 'pending', 'hung', 'skipped', 'absent', 'error', 'none'];
const bare = (o) => { if (!o) return null; const x = Object.assign({}, o); delete x.cc; return x; };
const warned = (n) => (n && typeof n.warned === 'number' ? n.warned : 0);

class CamsOut {
    /** o: as above; tests: base, mono, uptime, boot, make() instead of the service, setTimeout, clearTimeout. */
    constructor(o) {
        this.o = o; this.log = o.log || null; this.mono = o.mono || hrMono;
        this.later = o.setTimeout || setTimeout; this.drop = o.clearTimeout || clearTimeout;
        this.box = new BoxOut({ app: 'cat_link', dir: path.join(o.base || base(), 'cat-link'), name: 'cams', log: this.log, mono: o.mono, uptime: o.uptime, boot: o.boot });
        this.cams = null; this.off = null; this.mode = 'none';
        this.position = null;
        this.said = ''; this.at = -Infinity; this.timer = null; this.beat = null;
        this.lookFrom = null; this.lookNext = -Infinity;
        this.low = false;
        this.by = null; this.count = null; this.stopped = false;
    }
    _say(level, text) { try { if (this.log) this.log[level]('cams: ' + text); } catch (e) { /* a log never stops anything */ } }
    _try(what, fn, none) { try { return fn(); } catch (e) { this._say('error', what + ': ' + (e && e.stack || e)); return none; } }

    /** The position service, before the recorder starts: it looks at the recorder's own mark of a watch that hung (shared/position.js). */
    open() {
        this._try('position', () => {
            const Position = require('./position'), o = this.o;
            const p = new Position({ hub: o.hub, dataDir: o.dataDir, version: o.version, log: this.log, LazyWatch: require('./lazy_watch'), RecSignals: require('./rec_signals'),
                parked: () => !!o.standing && o.standing.parked() });
            if (p.broken) this._say('error', 'the position service failed to start'); else this.position = p;
        });
        return this;
    }

    /* ---------------- whether ---------------- */

    _on() { return this._try('settings', () => this.o.settings.get('camsOn') !== false, true); }
    _paired() { return this._try('paired', () => { const v = this.o.up.view(); return v.paired === true && v.state !== 'refused'; }, false); }
    _want() {
        const g = this.o.grant, m = this.o.memory;
        this.low = this.mode !== 'compared' && m.low();
        if (g.may('cams')) return 'held';
        if (!g.asking() || !this._on() || !this._paired()) return 'none';
        if (this.mode === 'compared') return m.short() ? 'none' : 'compared';
        if (!this.low) return 'compared';
        return this._look(m) ? 'look' : 'none';
    }
    /** Both bases in memory for two minutes at most, standing, then ten minutes nothing. */
    _look(m) {
        const t = this.mono(), n = this.o.grant.g ? this.o.grant.g.asked : null, still = !!this.o.standing && this.o.standing.parked() && !this.o.trip();
        if (n !== this.by) { this.by = n; this.lookNext = -Infinity; }        // handed over anew
        if (this.lookFrom !== null && (!still || m.none() || t - this.lookFrom >= LOOK_MS)) { this.lookFrom = null; this.lookNext = t + LOOK_AGAIN_MS; }
        if (this.lookFrom === null && still && !m.none() && t >= this.lookNext) this.lookFrom = t;
        return this.lookFrom !== null;
    }

    /* ---------------- the service ---------------- */

    _make() {
        if (this.o.make) return this.o.make();
        const Cams = require('./cams'), o = this.o;
        return new Cams({ hub: o.hub, settings: o.settings, dataDir: o.dataDir, version: o.version, log: this.log, position: this.position, given: () => false,
            uplink: o.up, countries: require('./cams_countries'), route: () => (o.turn ? o.turn.now() : null) });
    }
    _begin() {
        const c = this._try('start', () => this._make(), null);
        if (!c || c.broken) { this._say('error', 'the camera service failed to start'); return; }
        this.cams = c;
        this._try('start', () => { c.start(); this.off = c.onStatus(() => this._soon()); });
        if (!this.beat) { this.beat = setInterval(() => this._put(), BEAT_MS); if (this.beat.unref) this.beat.unref(); }
    }
    _end() {
        const c = this.cams;
        this.cams = null;
        if (this.timer) this.drop(this.timer);
        if (this.beat) clearInterval(this.beat);
        this.timer = null; this.beat = null;
        this._try('stop', () => { if (this.off) this.off(); if (c) c.stop(); if (this.position && c) this.position.want(false); });
        this.off = null;
        this._try('stop', () => this.box.remove());
    }
    step() {
        if (this.stopped) return;
        this._try('step', () => {
            const now = this._want();
            if (now !== this.mode) {
                this._say('info', { held: 'ours: Cat Clusters draws what we decide', compared: 'compared: Cat Clusters warns', look: 'too little memory to compare: a short look, parked', none: 'none' }[now]);
                this.mode = now;
            }
            if (now === 'none') { if (this.cams) this._end(); } else if (!this.cams) this._begin();
            this._drive();
        });
    }
    /** The word has changed: at once, for the other side warns by itself from this moment on. */
    roles() { this.step(); }
    stop() { this.stopped = true; this._end(); this._try('stop', () => { if (this.position) this.position.stop(); }); }

    /* ---------------- what we say ---------------- */

    /** Why nothing can be warned of: null | 'off' | 'base' | 'pos'. Without a service: what will be missing first. */
    why() {
        if (!this._on()) return 'off';
        const v = this.view();
        if (!v || v.broken || (v.data.src !== 'server' && v.data.src !== 'base')) return 'base';
        const p = v.pos;
        return LOST.indexOf(p.state) >= 0 || (p.state === 'quiet' && (p.ageS === null || !p.still)) ? 'pos' : null;
    }
    /** To be asked for: Cat Clusters looks for the same in cams.json. */
    ready() { return !!this.cams && this.why() === null; }
    /** The car is in a country whose law forbids the warnings. */
    law() { const v = this.view(); return !!v && v.law === true; }
    view() { return this.cams ? this._try('view', () => this.cams.view(), null) : null; }

    /** A change: now, or when the last one is GAP_MS old. */
    _soon() {
        if (this.timer) return;
        const wait = this.at + GAP_MS - this.mono();
        if (!(wait > 0)) { this._put(true); return; }
        this.timer = this.later(() => { this.timer = null; this._put(true); }, wait);
        if (this.timer && this.timer.unref) this.timer.unref();
    }
    _put(change) {
        const c = this.cams;
        if (!c) return;
        this._try('write', () => {
            const s = c.status(), v = c.view(), o = { cam: bare(s.cam), sec: bare(s.sec), why: this.mode === 'held' && this.law() ? 'law' : this.why(), n: v.counts }, key = JSON.stringify([o.cam, o.sec, o.why]);
            // the beat comes when nothing has been written for a while
            if (change ? key === this.said : this.mono() - this.at < BEAT_MS - GAP_MS && key === this.said) return;
            if (this.box.put(o)) { this.said = key; this.at = this.mono(); }
        });
    }
    /** One line a drive in our log, beside Cat Clusters' («shadow: ...»): how many we would have warned of, or did. Counts only. */
    _drive() {
        const trip = this.o.trip(), v = this.view();
        if (trip && (this.count === null || this.count.mode !== this.mode)) this.count = { n: v ? warned(v.counts) : 0, mode: this.mode };
        if (trip || this.count === null) return;
        const was = this.count;
        this.count = null;
        if (v) this._say('info', 'a drive: ' + Math.max(0, warned(v.counts) - was.n) + ' warnings, ' + (was.mode === 'held' ? 'drawn by Cat Clusters' : 'compared') + ', memory free ' + Math.round(this.o.memory.free() || 0) + ' MB');
    }
}

Object.assign(CamsOut, { GAP_MS, LOOK_MS, LOOK_AGAIN_MS });
module.exports = CamsOut;
