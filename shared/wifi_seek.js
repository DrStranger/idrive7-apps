'use strict';
/**
 * wifi_seek.js - joins a known Wi-Fi network soon after parking (Cat Clusters 0.37), so the drive reaches the owner's
 * server before the head unit sleeps.
 *
 * Why: the Store's internet uplink (mgu-uplink) joins saved networks by itself, but looks for them every 2 minutes at
 * most, and while the car's Wi-Fi is in use (wireless CarPlay) only on a few channels. The head unit sleeps a minute
 * or two after the engine stops: a garage's network is often not found in time. Parked after a drive, this asks the
 * uplink to scan now, through our root helper (tools/carplay-mirror, its one request {"op":"wifi"}): the uplink then joins
 * a saved network the scan found. It never joins, saves, forgets or switches anything itself.
 *
 *   const seek = new WifiSeek({ log, up, scan, wants, moving });   // up: the uploader (hurry); scan() -> Promise<code>: the
 *                                                      // helper (helper_link.js scan); wants() -> bool: something to send;
 *                                                      // moving() -> bool: the engines' own word, also with the recorder off
 *   seek.beat({ speed, lever, trip })                  // the recorder, about once a second while it is on
 *   seek.onWake()                                      // the head unit woke (S3)
 *   seek.onOnline = fn                                 // parked and online: once a parking (the recorder cuts its segment)
 *   seek.pageOpen(bool); seek.now(); seek.view(); seek.onChange(fn); seek.leave(); seek.close()
 *
 * When it asks by itself (all of them):
 *  - parked after a drive: 10 km/h or more seen since the wake, then the lever in P (or the trip closed) and no movement
 *    for 2 s. Over 3 km/h, or with the lever out of P, it stops at once: a full scan takes time from wireless CarPlay, so
 *    never while driving. A speed gone while moving (a service lost) is no standing. moving() is asked before every scan;
 *  - 150 s since the start and since the last wake: a scan while the car starts its own Wi-Fi can leave CarPlay without
 *    it (the helper keeps the same rule on its own);
 *  - something to send (wants);
 *  - the uplink's status says: Wi-Fi on, a network saved, not online, not joining, not scanning.
 * Pace: with the trip open (engine on, CarPlay there) after 0, 10, 25, 55 s, then each minute; with it closed at once,
 * each 10 s for 2 min, then each 30 s; over 10 min after the last of the two (parked, trip closed) it stops.
 *
 * now(): the button on «Сервер», parked (no speed, the lever in P): up to 3 scans 10 s apart in a minute, without the drive and wants rules (the
 * helper's wake rule stays). view(): { state, saved, can, enabled }, state one of STATES; saved: how many networks are saved;
 * can: whether now() would do anything; enabled: Wi-Fi on in the Store.
 *
 * Privacy: the uplink's status names networks and phones; only on/off, counts and link words are kept, never a name, and
 * none reaches a log line, view() or the server.
 * Every handler in a try (an uncaught throw wipes the app's data). Plain Node 8 (the car's 8.16.2), ES2017, core only.
 */
const fs0 = require('fs');

const STATUS = '/run/mgu-uplink/status.json';
const T = {
    DROVE_KMH: 10, MOVE_KMH: 3,
    PARK_MS: 2000,                    // P (or no trip) and still this long: parked
    WAKE_MS: 150000,                  // no scan this long after the start or a wake
    OPEN_GAPS: [10000, 15000, 30000, 60000],     // between scans with the trip open (the last one repeats)
    SHUT_GAP: 10000, SHUT_FAST_MS: 120000, SHUT_SLOW: 30000,
    WINDOW_MS: 600000,
    LOOK_MS: 2000,                    // the status again while joining, scanning or on the page
    IDLE_MS: 5000,                    // ... while online, waiting for the wake rule or with nothing to send
    HELPER_MS: 60000,                 // no helper: asked again after this
    NOW_TRIES: 3, NOW_GAP: 10000, NOW_MAX_MS: 60000, NOW_JOIN: 45000, NOW_WAIT: 12000, NOW_SHOWN: 60000,
};
const STATES = ['unknown', 'nouplink', 'off', 'nosaved', 'nohelper', 'starting', 'seeking', 'joining', 'online', 'notfound', 'joinfail', 'noscan', 'idle'];

// the uplink has no radio: the car's own Wi-Fi is not up yet, off or in use, or its own start failed (its list of saved
// networks is empty then, whatever is saved)
const NO_RADIO = ['unavailable', 'failed'];

const isNum = (v) => typeof v === 'number' && isFinite(v);
function hrMono() { const t = process.hrtime(); return t[0] * 1000 + t[1] / 1e6; }

/** The uplink's status.json as what is needed here, never a name: { there, online, enabled, saved, link, scanning }. */
function wifiOf(s) {
    const none = { there: false, online: false, enabled: false, saved: 0, link: 'none', scanning: false };
    if (!s || typeof s !== 'object') return none;
    const w = s.wifi && typeof s.wifi === 'object' ? s.wifi : null;
    return {
        there: true, online: s.state === 'online', enabled: !!w && w.enabled === true,
        saved: w && Array.isArray(w.saved) ? w.saved.length : 0,
        link: w && typeof w.link === 'string' && /^[a-z]{1,16}$/.test(w.link) ? w.link : 'none',
        scanning: !!w && w.scanning === true,
    };
}

class WifiSeek {
    /** opts: log, up, scan, wants; tests only: statusPath, fs, mono, setTimeout, clearTimeout. Never throws. */
    constructor(opts) {
        const o = opts && typeof opts === 'object' ? opts : {};
        this.log = o.log && typeof o.log === 'object' ? o.log : null;
        this._moves = typeof o.moving === 'function' ? o.moving : () => false;
        this.up = o.up && typeof o.up.hurry === 'function' ? o.up : null;
        this._wants = typeof o.wants === 'function' ? o.wants : () => false;
        this.statusPath = typeof o.statusPath === 'string' ? o.statusPath : STATUS;
        this._scan = typeof o.scan === 'function' ? o.scan : () => 'nohelper';
        this.fs = o.fs || fs0;
        this.mono = typeof o.mono === 'function' ? o.mono : hrMono;
        this._st = typeof o.setTimeout === 'function' ? o.setTimeout : setTimeout;
        this._ct = typeof o.clearTimeout === 'function' ? o.clearTimeout : clearTimeout;
        this.onOnline = null;
        this.wokeAt = this.mono();
        this.drove = false;
        this.stillAt = null;
        this.park = null;       // { at, trip, shutAt, next, n, hits, online, over }
        this.man = null;        // now(): { at, next, n, end, joined }
        this.missAt = null;     // how a now() ended without a network ('notfound', 'joinfail', 'noscan'), shown a while
        this.miss = null;
        this.lastV = 0;         // the last speed known
        this.w = null;          // wifiOf() of the last look
        this.code = null;       // the helper's last answer, and when
        this.codeAt = 0;
        this.askAt = -Infinity; // the last scan asked for and taken
        this.busy = false;
        this.page = false;
        this.moving = false;
        this.outOfP = false;    // the lever known, and not in P: ready to go, no scan
        this.timer = null;
        this.closed = false;
        this.fns = [];
        this.key = '';
        this.said = Object.create(null);
    }

    /* ---------------- the recorder's side ---------------- */

    /** The car now: speed (km/h or null), lever ('P', 'D'... or null), trip: a trip is open. About once a second. */
    beat(car) {
        try {
            if (this.closed || !car) return;
            const t = this.mono(), known = isNum(car.speed);
            if (known) this.lastV = car.speed;
            // no speed: standing in P, else what it was doing when the speed was last known
            const v = known ? car.speed : car.lever === 'P' ? 0 : this.lastV;
            this.moving = v >= T.MOVE_KMH;
            const out = typeof car.lever === 'string' && car.lever !== 'P', turned = out !== this.outOfP;
            this.outOfP = out;
            if (v >= T.DROVE_KMH) this.drove = true;
            if (this.moving || out) {
                this._unpark();
                if (this.man || turned) { this.man = null; this._emit(); }
                return;
            }
            if (turned) this._emit();
            if (!this.park) {
                if (!this.drove || v > 0.5 || !(car.lever === 'P' || !car.trip)) { this.stillAt = null; return; }
                if (this.stillAt === null) this.stillAt = t;
                if (t - this.stillAt < T.PARK_MS) return;
                this.park = { at: t, trip: !!car.trip, shutAt: car.trip ? null : t, next: t, n: 0, hits: 0, online: false, over: false };
                this._hurry(true);
            }
            const p = this.park;
            if (p.trip && !car.trip) {
                // the engine off: the last minutes before the sleep, a window of their own
                p.trip = false;
                p.shutAt = t;
                p.next = Math.min(p.next, t);
                if (p.over) { p.over = false; this._hurry(true); }
            } else if (!p.trip && car.trip) p.trip = true;
            if (p.over || this.busy || t < p.next) return;
            if (t - (p.shutAt === null ? p.at : p.shutAt) > T.WINDOW_MS) { this._over(p); return; }
            this._look().then(() => this._parkStep(p)).then(null, (e) => this._oops('park', e));
        } catch (e) { this._oops('beat', e); }
    }

    /** The head unit woke: the car starts its own Wi-Fi now; nothing until the next drive. */
    onWake() {
        this.wokeAt = this.mono();
        this.drove = false;
        this.lastV = 0;
        this.outOfP = false;
        this.man = null;
        this._unpark();
    }

    /** Recording off: the parking ends. */
    leave() { this.drove = false; this.moving = false; this.outOfP = false; this.lastV = 0; this.man = null; this._unpark(); this._emit(); }

    close() {
        this.closed = true;
        this.park = null;
        this.man = null;
        if (this.timer !== null) { this._ct(this.timer); this.timer = null; }
    }

    /* ---------------- the page's side ---------------- */

    pageOpen(on) {
        try {
            this.page = !!on;
            if (this.page) this._arm(0);
        } catch (e) { this._oops('pageOpen', e); }
    }

    /** The button: look now (up to NOW_TRIES scans). Returns whether it started. */
    now() {
        try {
            if (this.closed || !this.view().can) return false;
            this.man = { at: this.mono(), next: this.mono(), n: 0, end: null, joined: false };
            this.missAt = null;
            this._arm(0);
            this._emit();
            return true;
        } catch (e) { this._oops('now', e); return false; }
    }

    view() {
        const w = this.w, t = this.mono();
        let state = 'idle';
        if (!w) state = 'unknown';
        else if (w.online) state = 'online';
        else if (!w.there) state = 'nouplink';
        else if (!w.enabled) state = 'off';
        else if (NO_RADIO.indexOf(w.link) >= 0) state = 'starting';
        else if (!w.saved) state = 'nosaved';
        else if (w.link === 'connecting' || w.link === 'connected' || w.link === 'online') state = 'joining';
        else if (this.code === 'nohelper') state = 'nohelper';
        else if (this.code === 'starting' && t - this.codeAt < T.WAKE_MS) state = 'starting';
        else if (this.man || w.scanning || (this.park && !this.park.over && t - this.askAt < T.NOW_WAIT)) state = 'seeking';
        else if (this.missAt !== null && t - this.missAt < T.NOW_SHOWN) state = this.miss;
        const can = !this._isMoving() && !this.man && !!w && NO_RADIO.indexOf(w.link) < 0 && ['idle', 'notfound', 'joinfail', 'noscan', 'nohelper', 'starting'].indexOf(state) >= 0;
        return { state, saved: w ? w.saved : 0, can, enabled: !!w && w.enabled };
    }

    /** fn() when view() changed. Returns an unsubscribe. */
    onChange(fn) {
        if (typeof fn !== 'function') return () => {};
        this.fns.push(fn);
        return () => { const i = this.fns.indexOf(fn); if (i >= 0) this.fns.splice(i, 1); };
    }

    /* ---------------- inside ---------------- */

    /** It moves, or is about to: the lever out of P. */
    _isMoving() { try { return this.moving || this.outOfP || this._moves() === true; } catch (e) { this._oops('moving', e); return this.moving || this.outOfP; } }

    _hurry(on) { try { if (this.up) this.up.hurry(on); } catch (e) { this._oops('hurry', e); } }

    _unpark() {
        this.stillAt = null;
        if (!this.park) return;
        this.park = null;
        this._hurry(false);
        this._emit();
    }

    _over(p) {
        p.over = true;
        this._hurry(false);
        if (!p.online) this._say('info', 'wifi: not joined in this parking, ' + p.n + ' scan(s)');
        this._emit();
    }

    /** One look at the uplink's status; never two at once with an ask. */
    _look() {
        return new Promise((resolve) => {
            const done = (v) => { this.w = wifiOf(v); this._emit(); resolve(this.w); };
            try {
                this.fs.readFile(this.statusPath, (err, buf) => {
                    let v = null;
                    try { v = err || !buf || buf.length > 262144 ? null : JSON.parse(String(buf)); } catch (e) { v = null; }
                    try { done(v); } catch (e) { this._oops('look', e); resolve(this.w); }
                });
            } catch (e) { this._oops('look', e); resolve(this.w); }
        });
    }

    /** What the status lets be asked now: null, or ms to look again. */
    _notNow(w) {
        if (!w || w.online || (w.enabled && NO_RADIO.indexOf(w.link) >= 0)) return T.IDLE_MS;
        if (!w.there || !w.enabled || !w.saved) return 3 * T.IDLE_MS;
        if (w.scanning || w.link === 'connecting' || w.link === 'connected' || w.link === 'online') return T.LOOK_MS;
        return null;
    }

    _parkStep(p) {
        if (this.closed || this.park !== p || p.over || this.busy) return undefined;
        const t = this.mono(), w = this.w;
        if (w && w.online) {
            if (!p.online) {
                p.online = true;
                this._say('info', 'wifi: online ' + Math.round((t - p.at) / 1000) + ' s after parking, ' + p.n + ' scan(s)');
                try { if (typeof this.onOnline === 'function') this.onOnline(); } catch (e) { this._oops('onOnline', e); }
            }
            p.next = t + T.IDLE_MS;
            return undefined;
        }
        const wait = this._notNow(w);
        if (wait !== null) {
            if (wait === 3 * T.IDLE_MS) this._once('why', 'wifi: parked, nothing to look for (' + (!w || !w.there ? 'no uplink' : !w.enabled ? 'Wi-Fi off in the Store' : 'no network saved') + ')');
            p.next = t + wait;
            return undefined;
        }
        if (t - this.wokeAt < T.WAKE_MS || !this._want()) { p.next = t + T.IDLE_MS; return undefined; }
        return this._ask().then((code) => {
            const at = this.mono();
            if (code === 'ok') {
                p.n++;
                if (p.n === 1) this._say('info', 'wifi: parked, looking for the ' + w.saved + ' saved network(s)');
                p.next = at + (p.trip ? T.OPEN_GAPS[Math.min(p.n - 1, T.OPEN_GAPS.length - 1)] : at - p.shutAt < T.SHUT_FAST_MS ? T.SHUT_GAP : T.SHUT_SLOW);
            } else p.next = at + (code === 'nohelper' ? T.HELPER_MS : code === 'busy' || code === 'soon' ? T.LOOK_MS : code === 'moving' ? T.IDLE_MS : T.SHUT_GAP);
        });
    }

    _want() { try { return this._wants() === true; } catch (e) { this._oops('wants', e); return false; } }

    /** The page's loop: a look each 2 s while «Сервер» is seen or now() runs. */
    _arm(ms) {
        if (this.closed) return;
        if (this.timer !== null) { this._ct(this.timer); this.timer = null; }
        this.timer = this._st(() => {
            this.timer = null;
            const m = this.man;
            this._look().then(() => (m && m === this.man ? this._manStep(m) : undefined)).then(null, (e) => this._oops('page', e)).then(() => {
                if ((this.page || this.man) && this.timer === null) this._arm(T.LOOK_MS);
            });
        }, ms);
    }

    _manStep(m) {
        const t = this.mono(), w = this.w;
        if (!w || w.online || !w.there || !w.enabled || !(w.saved || NO_RADIO.indexOf(w.link) >= 0)) { this._manEnd(null); return undefined; }
        if (w.link === 'connecting' || w.link === 'connected') m.joined = true;
        // the uplink busy, or without a radio, for this long: enough (a last join may take 40 s)
        if (t - m.at >= T.NOW_MAX_MS + T.NOW_JOIN) { this._manEnd(m.joined ? 'joinfail' : null); return undefined; }
        if (this._notNow(w) !== null || this.busy) return undefined;      // joining or scanning: the next look
        if (m.end !== null ? t >= m.end : t - m.at >= T.NOW_MAX_MS) { this._manEnd(m.joined ? 'joinfail' : m.n ? 'notfound' : 'noscan'); return undefined; }
        if (t < m.next || m.n >= T.NOW_TRIES) return undefined;
        return this._ask().then((code) => {
            const at = this.mono();
            if (this.man !== m) return;
            if (code === 'ok') {
                m.n++;
                m.next = at + T.NOW_GAP;
                if (m.n >= T.NOW_TRIES) m.end = at + T.NOW_WAIT;
            } else if (code === 'busy' || code === 'soon') m.next = at + T.LOOK_MS;
            else this._manEnd(code === 'refused' || code === 'noanswer' ? 'noscan' : null);
            this._emit();
        });
    }

    /** The button's search is over without a network: why (shown a while), or null: view() says it itself. */
    _manEnd(why) {
        this.man = null;
        this.miss = why;
        this.missAt = why ? this.mono() : null;
        this._emit();
    }

    /** One scan asked of the helper (shared/helper_link.js scan): its code, 'nohelper', or 'moving' (not asked). Never rejects. */
    _ask() {
        if (this._isMoving()) return Promise.resolve('moving');
        this.busy = true;
        let p = null;
        try { p = Promise.resolve(this._scan()); } catch (e) { p = Promise.reject(e); }
        return p.then((c) => (typeof c === 'string' ? c : 'nohelper'), (e) => { this._oops('ask', e); return 'nohelper'; }).then((code) => {
            this.busy = false;
            this.code = code;
            this.codeAt = this.mono();
            if (code === 'ok') this.askAt = this.mono();
            else this._once('ask', 'wifi: a scan not taken: ' + code);
            this._emit();
            return code;
        });
    }

    _emit() {
        let k = '';
        try { k = JSON.stringify(this.view()); } catch (e) { return; }
        if (k === this.key) return;
        this.key = k;
        this.fns.slice().forEach((fn) => { try { fn(); } catch (e) { this._oops('onChange', e); } });
    }

    _say(level, text) { try { if (this.log && typeof this.log[level] === 'function') this.log[level](text); } catch (e) { /* the log never stops it */ } }
    /** One line a kind in 10 min, or when it says something else. */
    _once(kind, text) {
        const t = this.mono(), s = this.said[kind];
        if (s && s.text === text && t - s.at < 600000) return;
        this.said[kind] = { text, at: t };
        this._say('info', text);
    }
    _oops(what, e) { this._once('oops ' + what, 'wifi: ' + what + ': ' + ((e && (e.code || e.name)) || 'error')); }
}

WifiSeek.wifiOf = wifiOf;
WifiSeek.STATES = STATES;
WifiSeek.T = T;
module.exports = WifiSeek;
