'use strict';
/**
 * grant.js - Cat Link's side of the bargain with Cat Clusters: who records the trips, who decides on the cameras, who carries the fault list
 * (docs/DEVELOPING.md «Cat Link»; the other side: shared/link_desk.js; its rules in short: tools/link_stub.js).
 *
 * A role is held by Cat Clusters' last word of this start of the head unit, however old: it may be dead, or being updated. Nothing here goes by time:
 *   'given'          our own flash first (granted.json), then holds in state.json, and only after its word has been read once more does the work begin. Only
 *                    when he has once pressed «Взять» here (handed.json): it may have been given to a Cat Link that he removed since
 *   'mine' | 'back'  the work ends (the trip is closed), our flash, then holds false
 *   'off'            nobody works there: what we hold stays
 *   no word          what our flash says, but not in the first WAIT_MS of this process
 * Beside a Cat Clusters that knows nothing of all this (before 0.46) nothing is held, whatever the flash says (neighbour.js).
 *
 * Handed over: Cat Clusters lays handover.json down for two minutes: offer(). The owner's press «Взять» is take(): the server's address, whose car and
 * the settings go to our flash (handed.json) and to their places, and only then do we say that we have them and ask for the recording. An ask before
 * his press would move the recording at once. A press counts for one handover: Cat Clusters gives only to the number that we took (took.hand), and we ask no
 * more once it says that this one is over. While we ask and do not hold the cameras, the switches of the cameras are its own (set): both decide by the same.
 *
 * Without Cat Clusters: question() is open until he has answered; nothing is recorded before that. A «yes» is a grant of his own, on our flash.
 *
 *   const g = new Grant({ dataDir, version, log, settings, neighbour });
 *   g.may('rec')          the recording may run now: asked by the recorder (given: () => !g.may('rec'))
 *   g.open()              before the recorder starts          g.start(parts) { recorder, adopt(handed) -> true when in place, paired(), wishes, cams (cams_out.js),
 *                         faults(on): the courier of the fault list begins or ends, tell() -> { waiting, trouble, dead } for its pages }
 *   g.asking()            he has pressed «Взять» here, and what he handed over is in its place
 *   g.glance()            before a row: a word older than LOOK_MS is read again
 *   g.offer()  g.take()   g.question()  g.answer(yes)  g.view()        the page
 * Never throws. Plain Node 8 (the car's 8.16.2).
 */
const fs = require('fs');
const path = require('path');
const { BoxOut, BoxIn, base } = require('./shm_box');
const { writeFileAtomicSync } = require('./atomic');
const { settle } = require('./adopt');

const ROLES = ['rec', 'cams', 'faults'];
const TICK_MS = 1000, LOOK_MS = 400, WAIT_MS = 10000, OFFER_MS = 125000, RETRY_MS = 60000, FRESH_MS = 5000, MUTE_MS = 5000;
const CAMS_SET = ['camsFixed', 'camsRed', 'camsAvg', 'camsMobile', 'camsWarn'];
/** Which part does the work of a role. */
const PART = { rec: 'recorder', cams: 'cams', faults: 'faults' };
const plain = (o) => !!o && typeof o === 'object' && !Array.isArray(o);
const isInt = (v) => typeof v === 'number' && Math.floor(v) === v && v > 0 && v < 1e9;
const three = (f) => ROLES.reduce((o, r) => { o[r] = f(r); return o; }, {});

class Grant {
    /** o: dataDir, version, log, settings, neighbour; tests: base, mono, uptime, boot, timers false. */
    constructor(o) {
        this.log = o.log || null; this.settings = o.settings; this.neighbour = o.neighbour;
        this.grantedFile = path.join(o.dataDir, 'granted.json'); this.handedFile = path.join(o.dataDir, 'handed.json');
        this.timers = o.timers !== false;
        const b = o.base || base(), c = { mono: o.mono, uptime: o.uptime, boot: o.boot };
        this.out = new BoxOut(Object.assign({ app: 'cat_link', dir: path.join(b, 'cat-link'), name: 'state', log: this.log }, c));
        const theirs = (name, ttl) => new BoxIn(Object.assign({ app: 'cat_clusters', dir: path.join(b, 'cat-clusters'), name, ttl }, c));
        this.in = theirs('state', Infinity); this.hand = theirs('handover', OFFER_MS);
        this.mono = this.out.mono;
        const g = this._load(this.grantedFile);
        /** Ours: the roles, the number of the handover we ask by, what he said without Cat Clusters (null: not asked yet). */
        this.g = Object.assign(three((r) => !!g && g[r] === true), { v: 1, asked: g && isInt(g.asked) ? g.asked : null, alone: g && typeof g.alone === 'boolean' ? g.alone : null });
        this.handed = this._load(this.handedFile);
        this.word = null;                    // Cat Clusters' state.json, its last one
        this.age = null;
        this.holds = three(() => false);     // what state.json says
        this.now = three(() => false);       // what may run
        this.from = this.mono();
        this.heard = this.from;              // when its word was last a fresh one, or our start: by the clock that stands still in the night
        this.spoke = this.from;              // when our word was last written
        this.lookAt = -Infinity;
        this.retry = {};
        this.old = false; this.sweep = false;
        this.wish = false;                   // «Записывать поездки» switched on by hand after a «no»
        this.parts = {}; this.started = false; this.timer = null; this.inside = false;
        try { this.settings.onChange((k, v) => this._try('switch', () => { if (k === 'recOn' && !this.inside) { this.wish = v === true; this._wish(); } })); } catch (e) { /* no settings */ }
    }
    _say(level, text) { try { if (this.log) this.log[level]('grant: ' + text); } catch (e) { /* a log never stops anything */ } }
    _try(what, fn) { try { return fn(); } catch (e) { this._say('error', what + ': ' + (e && e.stack || e)); return undefined; } }

    /* ---------------- our flash ---------------- */

    _load(file) {
        let t = null, j = null;
        try { t = fs.readFileSync(file, 'utf8'); } catch (e) { if (e.code !== 'ENOENT') this._say('warn', path.basename(file) + ' is not readable: ' + e.code); return null; }
        try { j = JSON.parse(t); } catch (e) { j = null; }
        if (plain(j) && j.v === 1) return j;
        this._say('warn', path.basename(file) + ' is not whole: it counts as not there');
        return null;
    }
    /** One write, or null; after a failure not again for RETRY_MS (a full flash). */
    _keep(file, obj) {
        if (this.mono() < (this.retry[file] || -Infinity)) return false;
        const err = writeFileAtomicSync(file, JSON.stringify(obj));
        if (err) { this.retry[file] = this.mono() + RETRY_MS; this._say('warn', path.basename(file) + ' not written: ' + (err.code || 'error')); }
        return !err;
    }

    /* ---------------- the word ---------------- */

    may(role) { return this.now[role] === true; }

    _look() {
        const r = this.in.read();
        this.lookAt = this.mono();
        this.word = r.obj && plain(r.obj.has) ? r.obj : null;
        this.age = this.word ? r.age : null;
        const kind = this.neighbour.look(this.word, this.age);
        const old = kind === 'old';
        if (old !== this.old) this._say(old ? 'warn' : 'info', old ? 'Cat Clusters is older than 0.46: nothing is recorded here' : 'Cat Clusters knows Cat Link');
        this.old = old;
        if (this.word && this.age < FRESH_MS) this.heard = this.mono() - Math.max(0, this.age);
        // removed: its last word binds nobody any more
        else if (kind === 'none') { this.word = null; this.age = null; }
        // his press here is over: taken back over there, or pressed anew (the flash when it can; asking() goes by the word)
        if (this._over() && !this.g.rec) {
            const g = Object.assign({}, this.g, { asked: null });
            if (this._keep(this.grantedFile, g)) { this.g = g; this._say('info', 'taken back before it went over, or handed over anew: nothing is asked for'); }
        }
    }
    /** The press that we took is not the one that counts over there (a word of a smaller number was written before it). */
    _over() {
        const w = this.word, n = this.g.asked;
        return n !== null && !!w && isInt(w.hand) && (w.hand > n || (w.hand === n && w.ok === false));
    }
    /** What of a role is ours by the word read last. Letting go is done here and at once; -> true when a role was let go of. */
    _settle() {
        let gone = false;
        ROLES.forEach((r) => {
            const said = this.word ? this.word.has[r] : null;
            if (said === 'mine' || said === 'back') {
                if (this._drop(r)) gone = true;
                if (this.g[r]) {
                    const was = Object.assign({}, this.g);
                    this.g[r] = false;
                    if (r === 'rec') { this.g.asked = null; this.g.alone = null; }
                    // (not written: the flash still says yes, but this word is there to be read again)
                    if (!this._keep(this.grantedFile, this.g)) this.g = was; else {
                        this._say('info', r + ' is Cat Clusters\' again');
                        // taken back while we were dead: what our courier left in /dev/shm is still there, and nobody else may write there
                        if (r === 'faults') this.sweep = true;
                    }
                }
                return;
            }
            if (said === 'given' && !this.g[r] && this._kept()) {
                this.g[r] = true;
                if (!this._keep(this.grantedFile, this.g)) this.g[r] = false; else this._say('info', r + ' is ours');
            }
            const yes = !this.old && this.g[r] && this._can(r) && (!!this.word || this.mono() - this.from >= WAIT_MS);
            if (yes) this.holds[r] = true; else if (this._drop(r)) gone = true;
        });
        return gone;
    }
    /** He has pressed «Взять» here, in this installation. */
    _kept() { return this.g.asked !== null || (!!this.handed && this.handed.done === true); }
    /** A role without the part that does its work is held by nobody: Cat Clusters then says so. Before start() it is not known yet. */
    _can(r) { return !this.started || !!this.parts[PART[r]]; }
    /** The work ends first, only then is it said. */
    _drop(r) {
        const had = this.holds[r] || this.now[r];
        if (this.now[r]) { this.now[r] = false; this._changed(r); }
        this.holds[r] = false;
        return had;
    }
    _changed(r) {
        const p = this.parts;
        if (r === 'faults') { if (p.faults) this._try(r, () => p.faults(this.now.faults)); return; }
        const part = r === 'rec' ? p.recorder : p.cams;
        if (part) this._try(r, () => part.roles());
    }
    _speak() {
        const w = this.parts.wishes, rec = this.parts.recorder, cams = this.parts.cams, ask = this.asking(), paired = this._paired(), t = (this.parts.tell && this._try('tell', () => this.parts.tell())) || {};
        // the fault list and the cameras need our own key: the cameras a base and a place too, for Cat Clusters lets go of its own
        const done = this.out.put({ ready: !!rec && !this.old, paired, noshadow: !!cams && cams.low === true, trip: !!(rec && rec.trip),
            asks: { rec: ask, cams: ask && paired && !!cams && cams.ready(), faults: ask && paired }, holds: Object.assign({}, this.holds), waiting: t.waiting || 0, trouble: t.trouble || null, dead: t.dead === true,
            scan: w ? w.scan : null, log: w ? w.log : null, maps: w ? w.maps : null, took: { hand: this.handed && isInt(this.handed.n) ? this.handed.n : null, log: w ? w.took.log : null, maps: w ? w.took.maps : null } });
        if (done) this.spoke = this.mono();
        return done;
    }
    asking() { return !this.old && this.g.asked !== null && !this._over(); }
    _paired() { return this._try('paired', () => !!this.parts.paired && this.parts.paired() === true) === true; }

    /** Once a second: look, let go, say, look again, and only then begin. */
    step() {
        if (this.inside) return;
        this.inside = true;
        this._try('step', () => {
            this._look();
            this._alone();
            this._aloneFaults();
            this._adopt();
            this._follow();
            this._settle();
            this._speak();
            this._look();
            if (this._settle()) this._speak();
            ROLES.forEach((r) => { if (this.holds[r] && !this.now[r]) { this.now[r] = true; this._changed(r); } });
            if (this.sweep && this.parts.faults) { this.sweep = false; this._try('faults', () => this.parts.faults(false, true)); }
            if (this.parts.wishes) this.parts.wishes.step(this.word, this.age, this.holds.rec);
        });
        this.inside = false;
    }
    /** Before a row of a trip: this process may have been stopped for hours and the role taken back meanwhile. */
    glance() {
        if (this.inside || (this.mono() - this.lookAt < LOOK_MS && this.mono() >= this.lookAt)) return;
        this.inside = true;
        this._try('glance', () => { this._look(); if (this._settle()) this._speak(); });
        this.inside = false;
    }
    open() { this.step(); return this; }
    start(parts) {
        this.parts = parts || {}; this.started = true;
        this.step();
        if (this.timers && !this.timer) { this.timer = setInterval(() => this.step(), TICK_MS); if (this.timer.unref) this.timer.unref(); }
    }
    /** state.json stays, as Cat Clusters' does: our last word, which grows old. */
    stop() { if (this.timer) clearInterval(this.timer); this.timer = null; }

    /* ---------------- handed over ---------------- */

    /** What Cat Clusters lays down for us now, or null: { n, host: the server's address, host[:port][/prefix], car, settings }. It takes it away itself after two minutes, or when he takes all back. */
    offer() {
        const r = this._try('offer', () => this.hand.read()), o = r && r.state === 'ok' ? r.obj : null;
        if (!o || !isInt(o.n) || (this.handed && this.handed.n === o.n)) return null;
        const at = typeof o.host === 'string' && o.host.length <= 253 ? o.host + (isInt(o.port) && o.port !== 443 ? ':' + o.port : '') + (typeof o.prefix === 'string' ? o.prefix : '') : null;
        return { n: o.n, host: at, car: typeof o.car === 'string' ? o.car.slice(0, 32) : null, settings: plain(o.settings) ? o.settings : {} };
    }
    /** The press «Взять» -> null, or why not: 'gone' (the two minutes are over, or he took it back), 'old', 'flash', 'shm' (Cat Clusters could not hear of it). */
    take() {
        if (this.old) return 'old';
        const o = this.offer();
        if (!o) return 'gone';
        if (!this._speak()) return 'shm';
        // (the switch of a role that is ours already is not in it: what stands here stays)
        const h = { v: 1, n: o.n, host: o.host, car: o.car, settings: o.settings, done: false };
        this.retry[this.handedFile] = this.retry[this.grantedFile] = -Infinity;
        if (!this._keep(this.handedFile, h)) return 'flash';
        this.handed = h;
        this._say('info', 'taken over: ' + (h.host ? 'a server, ' : 'no server, ') + Object.keys(h.settings).length + ' settings');
        this.step();
        return null;
    }
    /** To their places; also after a crash in the middle. Until all is there nothing is asked for. */
    _adopt() {
        const h = this.handed;
        if (!h || h.done || !this.parts.adopt || this._try('adopt', () => this.parts.adopt(h)) !== true) return;
        const g = Object.assign({}, this.g, { asked: h.n });
        // (what was taken back while our flash was full is not ours: else this press would look like the one before)
        ROLES.forEach((r) => { if (this.word && this.word.has[r] === 'mine') g[r] = false; });
        if (!this._keep(this.grantedFile, g)) return;
        this.g = g;
        h.done = true;
        this._keep(this.handedFile, h);
    }
    /** While Cat Clusters still warns: by its switches, for he sets them there. */
    _follow() {
        const w = this.word, said = w ? w.has.cams : null;
        if (!this.asking() || this.g.cams || (said !== 'mine' && said !== 'off') || !this.handed || !this.handed.done) return;
        const now = { camsOn: said === 'mine' };
        if (plain(w.set)) CAMS_SET.forEach((k) => { now[k] = w.set[k]; });
        settle(this.settings, now);
    }

    /* ---------------- without Cat Clusters ---------------- */

    _aloneNow() { return !this.word && !this.g.rec && this.neighbour.kind === 'none'; }
    /** To be asked before anything is recorded. */
    question() { return this._aloneNow() && this.g.alone === null; }
    /** -> true when it lies on the flash. */
    answer(yes) {
        if (!this._aloneNow()) return false;
        const was = this.g.alone;
        this.g.alone = yes === true;
        this.retry[this.grantedFile] = -Infinity;
        if (!this._keep(this.grantedFile, this.g)) { this.g.alone = was; return false; }
        this.settings.set('recOn', yes === true);
        this.step();
        return true;
    }
    /** The switch in the settings after a «no» is a «yes»: at once, or as soon as it is known that nobody else is here, or that the flash takes it. */
    _wish() {
        if (this.g.alone !== false || !this._aloneNow()) return;
        if (!this.wish) { if (this.settings.get('recOn') === true) this.settings.set('recOn', false); return; }
        if (this.inside && this.mono() < (this.retry[this.grantedFile] || -Infinity)) return;
        if (this.answer(true)) this.wish = false;
    }
    _alone() {
        this._wish();
        if (!this._aloneNow() || this.g.alone !== true) return;
        this.g.rec = true;
        if (!this._keep(this.grantedFile, this.g)) this.g.rec = false; else this._say('info', 'he records here, without Cat Clusters');
    }
    /** Nobody else is here to carry the fault list: with our own key it is ours. Its word, should it come, says otherwise. */
    _aloneFaults() {
        if (this.word || this.neighbour.kind !== 'none' || this.g.alone !== true || !this.g.rec || this.g.faults || !this._paired()) return;
        this.g.faults = true;
        if (!this._keep(this.grantedFile, this.g)) this.g.faults = false;
    }

    /* ---------------- the page ---------------- */

    /**
     * { neighbour: 'new' | 'old' | 'none' | 'unknown', version (Cat Clusters'), offer: bool, taken: bool (taken and not in place yet: another car's trips are still
     * to be sent), waits: bool (asked for, not given yet), question: bool, holds, ours (by our flash: in the first WAIT_MS without a word not held yet), has (Cat Clusters' word or null), silent: ms since its last fresh word, or since our start,
     *   lost (given to a Cat Link that is no more: nobody works), mute (our word cannot be written: Cat Clusters hears nothing), asked, alone (what he said without Cat Clusters, null: not asked), was (something was handed over once), theirs: { ok, waiting, erased, why, shadow } as Cat
     *   Clusters says them; ok: the owner has pressed there and not taken it back; why: why no role may move now, null: it may; waiting: trips that it has yet to send }
     */
    view() {
        const h = this.handed;
        return { neighbour: this.neighbour.kind, version: this.neighbour.version, offer: !this.old && this.offer() !== null, taken: !!h && !h.done,
            waits: this.asking() && !this.holds.rec, question: this.question(), holds: Object.assign({}, this.holds), ours: three((r) => this.g[r]), has: this.word ? this.word.has : null, silent: Math.max(0, this.mono() - this.heard),
            lost: !!this.word && !this._kept() && ROLES.some((r) => this.word.has[r] === 'given'), mute: this.mono() - this.spoke > MUTE_MS, asked: this.g.asked !== null && !this._over(), alone: this.g.alone, was: !!h && h.done === true, theirs: this._theirs() };
    }
    _theirs() {
        const w = this.word, s = w && plain(w.shadow) ? w.shadow : null, n = (v) => (v === 0 || isInt(v) ? v : null);
        if (!w) return null;
        const e = plain(w.erased) ? w.erased : {};
        return { ok: w.ok === true, waiting: n(w.waiting) || 0, erased: { trips: n(e.trips) || 0, segs: n(e.segs) || 0 }, why: ['trip', 'notP', 'moving', 'demo', 'trial'].indexOf(w.why) >= 0 ? w.why : null,
            shadow: s && n(s.n) !== null && isInt(s.need) && s.n <= s.need ? { n: s.n, need: s.need, reset: s.reset === true } : null };
    }
}

Grant.TICK_MS = TICK_MS; Grant.LOOK_MS = LOOK_MS; Grant.WAIT_MS = WAIT_MS;
module.exports = Grant;
