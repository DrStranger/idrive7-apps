'use strict';
/**
 * link_desk.js - who records the trips, who decides on the speed cameras and who carries the fault list: Cat Clusters, or the coming app Cat Link
 * (0.46.0; the whole of it, with Cat Link's half of the bargain: docs/DEVELOPING.md «Cat Link»).
 *
 * While Cat Link has never been here, this file looks for a folder in /dev/shm once a second and does nothing else.
 *
 * A role ('rec', 'cams', 'faults') moves by a grant that lies on the flash, <data>/given.json, never by who seems to be alive:
 *   there    the owner's press here (give()), then for each role: Cat Link asks for it and has taken up this very press (took.hand), the car is parked, no trip is open, no trial and no demo runs;
 *            the cameras also only after cams_shadow.js has counted 20 warnings the same. given.json is written, ours stops, and only then does
 *            state.json say 'given': Cat Link begins at that word and not before
 *   back     the owner's press alone (back()), parked, no trial, no demo: on the flash the role is ours, and our word says 'back' until ours begins. Should he switch that part
 *            off then, it goes on saying 'back' until Cat Link has let go (left, _letGone()): on 'off' Cat Link changes nothing, and would record on
 *
 * MAY(role) IS THE ONE RULE OF WHO BEGINS. The recorder, the cameras' decider and the courier of the fault list begin here only by it, whatever the reason is: a start
 * of the app, his press on a switch, a taking back, a hand-over that did not come about. It says yes when
 *   1  the role is ours by what lies on the flash, and
 *   2  our word saying so ('back' or 'mine') lies in state.json and was read back from there, where Cat Link may be in the car (its folder is there, or he has handed
 *      something over once, or a start before had to wait for it), and
 *   3  Cat Link has let go: a word of its own, later than ours, says that it does not hold the role; or it is silent, or its last word says so, and ours has lain there for GLANCE_MS (it reads
 *      ours before every row, however long it has slept); or it says on and on that it holds it, and ours has lain there for LET_GO_MS.
 * While the answer is no, ours stands still, the reason is in wait[role] (and, where no word of ours can be written, on the flash: g.wait), and the pages say it.
 * What runs already goes on without 3, for its word lies there. Where no Cat Link has ever been, the answer is yes and nothing is written.
 *
 * Nothing is forgotten before what follows from it is kept: a press back stays in given.json (home) until the switches that lay off are on again in settings.json, and a
 * restart does what is left. The two minutes of a hand-over go by our own record of the press and of its being taken (took), not by Cat Link being awake.
 * A damaged given.json (no file is another thing: nothing was ever given): nobody knows any more, and nothing moves until he presses. What works here
 * goes on, what our last word or Cat Link says that it holds counts as given, the page says it (lost).
 *
 *   const d = new LinkDesk({ dataDir, version, log, settings });
 *   d.given(role)          asked by recorder.js, cams.js and cams_show.js: ours stands still
 *   d.hooks(recorder's)    the engine unit's hooks for hud.js: the recorder's and values_out.js together
 *   d.glance()             before each row of the recorder (main.js): one that wakes from a hang looks first
 *   d.open()               before anything records: our word stands in state.json first
 *   d.start(parts)         { recorder, up, store, cams, show, runs, helper, faults() -> a new FaultsJob, moment() -> why not now | null, trip(), quiet(),
 *                          running(), fesAge(), speed(), logPath }
 *   d.give()  d.back()     the owner's two presses -> null, or why not
 *   d.drawn()              the cameras are switched by camsDraw, not by camsOn        d.recPut(on)     his press on the recording's switch while it comes back and has not begun
 *   d.view()               for the pages; d.drive(ev) a drive's start and end
 *
 * Files of ours in /dev/shm/cat-clusters: state.json (once a second, only while Cat Link or Faults has a folder there), values.json, handover.json
 * (for 2 minutes after the press, or until he takes it back), log.gz and maps.gz (when Cat Link asks, until it has taken them). Never throws. Plain Node 8 (the car's 8.16.2).
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { BoxOut, BoxIn, base } = require('./shm_box');
const { writeFileAtomicSync } = require('./atomic');
const ValuesOut = require('./values_out');
const CamsRemote = require('./cams_remote');

const ROLES = ['rec', 'cams', 'faults'];
const TICK_MS = 1000, SHADOW_MS = 250, TTL_MS = 5000, LET_GO_MS = 10000, GLANCE_MS = 2000, SETTLE_MS = 12000;
const IDLE_MS = 10000, BLIND_MS = 10000;
const HAND_MS = 120000, SCAN_EVERY_MS = 30000, SERVE_MS = 600000, RETRY_MS = 60000, OWES_MS = 5000;
const LOG_MAX = 786432, GZ_MAX = 307200, NEED = 20;
/** The camera settings that Cat Link also hears of while both decide side by side (state.json set). */
const CAMS_SET = ['camsFixed', 'camsRed', 'camsAvg', 'camsMobile', 'camsWarn'];
/** What Cat Link may say of its troubles: it cannot write a trip, cannot send one. */
const TROUBLES = ['flash', 'store', 'key', 'server'];
/** What Cat Link starts with (handover.json). */
const HANDED = ['recOn', 'camsOn', 'camsFixed', 'camsRed', 'camsAvg', 'camsMobile', 'camsWarn', 'units', 'clock', 'uiLanguage', 'autoStart'];

const plain = (o) => !!o && typeof o === 'object' && !Array.isArray(o);
const isInt = (v) => typeof v === 'number' && Math.floor(v) === v && v > 0 && v < 1e9;
const count = (v) => (v === 0 || isInt(v) ? v : 0);
const three = (o, f) => { const out = {}; ROLES.forEach((r) => { out[r] = f(plain(o) ? o[r] : undefined); }); return out; };

/** Cat Link's state.json, made anew: anything that is not what it should be counts as not said. */
function wordOf(o) {
    const yes = (v) => v === true, n = (v) => (isInt(v) ? v : null), took = plain(o.took) ? o.took : {};
    return { ready: o.ready === true, paired: o.paired === true, noshadow: o.noshadow === true, trip: o.trip === true, asks: three(o.asks, yes), holds: three(o.holds, yes),
        waiting: count(o.waiting), trouble: TROUBLES.indexOf(o.trouble) >= 0 ? o.trouble : null, dead: yes(o.dead), off: three(o.off, yes), scan: n(o.scan), log: n(o.log), maps: n(o.maps), took: { hand: n(took.hand), log: n(took.log), maps: n(took.maps) } };
}

class LinkDesk {
    /** o: dataDir, version, log, settings; tests: base (instead of /dev/shm), mono, uptime, boot, now, timers false. */
    constructor(o) {
        this.dataDir = o.dataDir; this.version = o.version || ''; this.log = o.log || null; this.settings = o.settings;
        this.file = path.join(o.dataDir, 'given.json');
        this.base = o.base || base();
        this.now = o.now || Date.now;
        this.timers = o.timers !== false;
        const clocks = { mono: o.mono, uptime: o.uptime, boot: o.boot };
        this.clocks = clocks;
        const mine = (name) => new BoxOut(Object.assign({ app: 'cat_clusters', dir: path.join(this.base, 'cat-clusters'), name, log: this.log }, clocks));
        this.out = mine('state'); this.hand = mine('handover');
        this.in = new BoxIn(Object.assign({ app: 'cat_link', dir: path.join(this.base, 'cat-link'), name: 'state', ttl: TTL_MS }, clocks));
        this.own = new BoxIn(Object.assign({ app: 'cat_clusters', dir: path.join(this.base, 'cat-clusters'), name: 'state', ttl: Infinity }, clocks));      // our own word, as it lies there
        this.mono = this.out.mono;
        this.p = {};
        this.values = new ValuesOut({ out: mine('values'), live: () => this.live(), trip: () => this.word.trip, running: () => this._ask('running', false), fesAge: () => this._ask('fesAge', 0) });
        this.remote = new CamsRemote(Object.assign({ base: o.base, speed: () => this._ask('speed', null) }, clocks));
        this.g = this._load();
        this.kept = this._copy();        // given.json as it lies on the flash
        this.work = {};                  // role -> it runs here
        this.wants = {};                 // role -> his switch, as it was seen last
        this.wait = {};                  // role -> why it does not begin: 'letgo' | 'shm' | 'flash' | 'show' (a demo or a trial) | 'lost'
        this.waitAt = null;              // mono ms since when something waits
        this.none = {};                  // role -> mono ms since when nobody does it, here or there, whatever the reasons were (Cat Link's own switch among them)
        this.free = {};                  // role taken back (g.left) -> Cat Link: undefined: has not said that it let go; true: has; false: has, and holds it again all the same
        this.told = {};                  // role -> mono ms since when our word, read back, says 'back' or 'mine'; what it said before this start does not count (Cat Link may have taken us for removed)
        this.word = null;                // what Cat Link says now, null: nothing fresh
        this.seen = null;                // { why } of its fresh cams.json, null: none
        this.idleAt = null;              // mono ms since when the car drives and Cat Link, which has the recording, has not said that a trip is open
        this.camsWhy = null;             // why Cat Link, which has the cameras, warned of none when it last wrote a cams.json
        this.blindAt = null;             // mono ms since when it has the cameras and writes no cams.json
        this.seenAt = null;              // Date.now() of its last fresh word
        this.since = this.began = this.mono();        // when the roles last changed, or this app began; when it began
        this.shadow = null; this.job = null; this.timer = null; this.shadowTimer = null;
        this.handEnd = 0;
        this.mute = false;               // our word cannot be written
        this.owes = null;                // mono ms at which given.json is written again: it was not
        this.inside = false; this.up = false;              // in the middle of a look at the roles; started
        this.handOwed = null; this.gzOwed = null;       // what could not be written (another app has put something at its name): again each second
        this.scan = null; this.scanAt = null; this.busy = false;
        this.served = {}; this.retry = 0; this.on = false;
    }
    _say(level, text) { try { if (this.log) (this.log[level] || this.log.info).call(this.log, 'link: ' + text); } catch (e) { /* a log never stops anything */ } }
    _try(what, fn) { try { return fn(); } catch (e) { this._say('error', what + ': ' + (e && e.stack || e)); return undefined; } }
    _ask(name, no) { try { const f = this.p[name]; return typeof f === 'function' ? f() : no; } catch (e) { return no; } }
    _get(k) { try { return this.settings.get(k); } catch (e) { return undefined; } }
    _set(k, v) { if (this._get(k) !== v) this._try('setting ' + k, () => this.settings.set(k, v)); }

    /* ---------------- the grant on the flash ---------------- */

    /** { v, ok: null | 'shadow' | 'all' (the owner's press), hand: the number of that press, took: the number that Cat Link has taken up, lost: the file was damaged, rec, cams, faults: { at } | null, home: [roles taken back that have not begun yet, or whose switches do not lie in settings.json yet], still: he has put the recording off while it came back, left: [roles that he has taken back and not handed over since], wait: [roles that wait for our word to be written], shadow: n, reset: it went back to 0 } */
    _load() {
        let j = null, raw = null, lost = false;
        try { raw = fs.readFileSync(this.file, 'utf8'); } catch (e) { if (e.code !== 'ENOENT') { lost = true; this._say('warn', 'given.json is not readable: ' + e.code); } }
        if (raw !== null) {
            try { j = JSON.parse(raw); } catch (e) { j = null; }
            if (!plain(j) || j.v !== 1 || ROLES.some((r) => j[r] !== undefined && j[r] !== null && !plain(j[r]))) { j = null; lost = true; this._say('warn', 'given.json is not whole: nothing moves until he presses'); }
        }
        const list = (x) => (Array.isArray(x) ? ROLES.filter((r) => x.indexOf(r) >= 0) : []);
        const g = { v: 1, ok: j && (j.ok === 'shadow' || j.ok === 'all') ? j.ok : null, home: list(j && j.home), still: !!(j && j.still === true), left: list(j && j.left), wait: list(j && j.wait),
            shadow: j && isInt(j.shadow) ? j.shadow : 0, reset: !!(j && j.reset === true), hand: j && isInt(j.hand) ? j.hand : null, took: j && isInt(j.took) ? j.took : null, lost: lost || !!(j && j.lost === true) };
        ROLES.forEach((r) => { g[r] = j && plain(j[r]) ? { at: typeof j[r].at === 'number' ? j[r].at : 0 } : null; });
        return g;
    }
    /** -> true: it lies there. Not: it is owed, and tried again. (A refused press takes back only its own: what was owed before it goes on being owed.) */
    _save() {
        const err = writeFileAtomicSync(this.file, JSON.stringify(this.g));
        if (err && this.owes === null) this._say('warn', 'given.json not written: ' + (err.code || 'error'));
        this.owes = err ? this.mono() + OWES_MS : null;
        if (!err) this.kept = this._copy();
        return !err;
    }
    _copy() { return JSON.parse(JSON.stringify(this.g)); }
    /** Cat Link has it, or ours may not begin: ours stands still. */
    given(role) {
        // (his press on a switch: looked at before the part that asks here begins)
        if (!this.inside && this.up && this._wants(role) !== this.wants[role]) this._try('switch', () => this._roles());
        return !!this.g[role] || (this._wants(role) && !this.work[role]);
    }
    /** Whether this role is to run here, were it ours: his switch, or a taking back that is not done yet. */
    _wants(r) { return r === 'faults' ? true : (this.g.home.indexOf(r) >= 0 && !this.work[r]) || (r === 'rec' ? this._get('recOn') === true : this._get('camsOn') !== false); }
    /** Cat Link may be in this car. */
    _near(r) { return this.near || this.g.hand !== null || this.g.lost || this.g.wait.indexOf(r) >= 0; }

    /** THE RULE (see the top) -> null: this app may do it now; else why not. */
    may(r) {
        if (this.g[r] || !this.kept || this.kept[r]) return this.g[r] ? 'given' : 'flash';
        if (!this._near(r)) return null;
        const told = this.told[r];
        if (told === undefined) return 'shm';
        if (this.work[r] || !this.near) return null;
        const ago = this.mono() - told;
        if (this.word && this.wordAt > told && !this.word.holds[r]) return null;
        return ago >= (this.word && this.word.holds[r] ? LET_GO_MS : GLANCE_MS) ? null : 'letgo';
    }
    /**
     * Every role by the rule: our word first, as it must be for it, read back; then what may begin begins and what may not stands still; then our word as it is now.
     * The only place where a role of ours begins.
     */
    _roles() {
        if (this.inside) return;
        this.inside = true;
        this._try('roles', () => {
            // (by what ran until now: a role that begins and goes over in the same look has not been done)
            ROLES.forEach((r) => { if (this.work[r] || (this.g[r] ? this._does(r) : !this.wants[r])) delete this.none[r]; else if (this.none[r] === undefined) this.none[r] = this.mono(); });
            if (this.g.home.length) this._homeDone();
            // (one is about to begin, and when Cat Link's folder was looked for last, up to a second ago, it was not there)
            if (!this.near && ROLES.some((r) => !this.g[r] && !this.work[r] && this._wants(r))) this._look();
            ROLES.forEach((r) => { this.wants[r] = this._wants(r); if ((!this.wants[r] || this.g[r]) && this.work[r]) this.work[r] = false; });
            this._hear();
            this._letGone();
            this._speak();
            const was = Object.keys(this.wait).length, show = this._show(), before = JSON.stringify(this.g.wait);
            ROLES.forEach((r) => {
                const waited = this.wait[r] !== undefined;
                delete this.wait[r];
                if (!this.wants[r] || this.g[r]) return;
                let no = this.may(r);
                if (!no && r === 'faults' && this.g.lost && !this.work[r] && this.mono() - this.began <= SETTLE_MS) no = 'lost';
                if (!no && !this.work[r] && this.up && show && this.g.home.indexOf(r) >= 0) no = 'show';        // (nothing that was given comes back in a demo or a trial)
                if (no === 'lost') this.work[r] = false; else if (no) { this.wait[r] = no; if (!waited) this._rest(r); } else if (!this.work[r]) this._begin(r, waited);
            });
            const now = Object.keys(this.wait);
            if (now.length && !was) this.waitAt = this.mono(); else if (!now.length) this.waitAt = null;
            // what cannot be told waits over a restart too
            this.g.wait = now.filter((r) => this.wait[r] === 'shm');
            if (JSON.stringify(this.g.wait) !== before) this._save();
            if (this.g.home.length) this._homeDone();
            this._rows();
            this._speak();
        });
        this.inside = false;
    }
    /**
     * Taken back: has Cat Link let go of it? By a word of its own, later than ours. One that says so and then holds it again had no room to write it down, and goes by its own flash as
     * soon as our word is 'off' (docs/DEVELOPING.md, rule 2): from then on ours stays 'back'.
     */
    _letGone() {
        const w = this.word;
        ROLES.forEach((r) => {
            if (this.g.left.indexOf(r) < 0) delete this.free[r]; else if (!w) return;
            else if (w.holds[r]) { if (this.free[r]) this.free[r] = false; } else if (this.free[r] === undefined && this.told[r] !== undefined && this.wordAt > this.told[r]) this.free[r] = true;
        });
    }
    /** Ours stands still and waits. */
    _rest(r) {
        const had = this.work[r] === true;
        this.work[r] = false;
        if (r === 'faults') this._faults(false); else { if (r === 'cams') this._source(true); if (had || this.up) this._changed(r); }
    }
    /** What a taking back was to do is done once the role runs and its switch lies in settings.json. A switch that he has put off meanwhile is his. */
    _homeDone() {
        const left = this.g.home.filter((r) => !this.work[r] || (r !== 'faults' && this.settings.unsaved === true && (r === 'rec' ? this._get('recOn') === true : this._get('camsOn') !== false)));
        if (left.length !== this.g.home.length) { this.g.home = left; if (left.indexOf('rec') < 0) this.g.still = false; this._save(); }
    }
    /** Before a row of a trip: this process may have been stopped for a while, and the roles are looked at only once a second. */
    glance() { if (this.up && !this.inside && this.mono() - this.lookAt > GLANCE_MS) this.tick(); }
    any() { return ROLES.some((r) => this.given(r)); }
    /** The cameras are switched by camsDraw: Cat Link has them, or they come back and have not begun. While ours only waits for its leave, camsOn is his switch as ever. */
    drawn() { return !!this.g.cams || this._coming('cams'); }
    /** Taken back, and ours has not begun. */
    _coming(r) { return this.g.home.indexOf(r) >= 0 && !this.work[r]; }
    /** His press on the recording's switch while it comes back: recOn lies off until ours begins, and then goes by this. Cat Link hears 'back' all the same, or it would go on. */
    recPut(on) { if (this._coming('rec') && this.g.still !== !on) { this.g.still = !on; this._save(); } }
    /**
     * Cat Link has the recording, the car drives, and by its own word no trip is open: it does not record, whatever the reason is (its own switch is off, and it does not say so).
     * Until its trip opens, or the car stands parked. The time counts while its word is missing too; the pages say it only by a word (page_link.js).
     */
    _idle(w) {
        const v = this._ask('speed', null), go = this._ask('running', false) === true || (typeof v === 'number' && v > 3);
        if (!this.g.rec || (w && w.trip) || this._ask('moment', 'notP') === null) this.idleAt = null;
        else if (go && this.idleAt === null) this.idleAt = this.mono();
        if (!this.g.cams) this.camsWhy = null; else if (this.seen) this.camsWhy = this.seen.why;
        if (!this.g.cams || !w || !w.holds.cams || this.seen) this.blindAt = null; else if (this.blindAt === null) this.blindAt = this.mono();
    }
    /** By all that it says, Cat Link does what it has. */
    _does(r) {
        const w = this.word;
        return !!w && w.holds[r] && !(r === 'rec' && (w.off.rec || this._idles())) && !(r === 'cams' && (w.off.cams || w.dead || (this.camsWhy !== null && this.camsWhy !== 'law') || this.blindAt !== null));
    }
    _idles() { return this.idleAt !== null && this.mono() - this.idleAt >= IDLE_MS; }
    /** Cat Link records and says so: only then is a value asked for it. */
    live() { return !!this.g.rec && !!this.word && this.word.holds.rec; }

    hooks(rec) {
        const v = this.values;
        return { want: (id) => rec.want(id) || v.want(id), put: (id, val, t) => { rec.put(id, val, t); v.put(id, val); }, poll: (p) => { rec.poll(p); v.poller = p; } };
    }

    /* ---------------- the start ---------------- */

    /** Before anything records: what lies on the flash, then the rule. */
    open() {
        this._try('open', () => {
            this._look();
            // (damaged: what our last word says was given is given; camsDraw is there only while the cameras are)
            if (this.g.lost) {
                const o = this._said();
                ROLES.forEach((r) => { if (o && o.has[r] === 'given') this.g[r] = { at: 0 }; });
                if (this._get('camsOn') === false && this._get('camsDraw') !== undefined) this.g.cams = this.g.cams || { at: 0 };
            } else if (!this.drawn()) this._set('camsDraw', undefined);       // (left over: the next hand-over would go by it)
            // a crash between the two writes of a grant, or a hand on the switch under an older version: the flash's word counts
            if (this.g.rec) this._set('recOn', false);
            if (this.g.cams) this._silence('cams');
            this._roles();
            if (this.any()) this._rows();
        });
        return this;
    }
    start(parts) {
        this.p = parts || {};
        this._try('start', () => {
            this.up = true;
            if (this.given('cams')) this._source(true);
            if (this.work.faults) this._faults(true, this.mutes === true);
            ROLES.forEach((r) => { if (this.wait[r]) this._rest(r); });
        });
        if (this.timers && !this.timer) {
            this.timer = setInterval(() => this.tick(), TICK_MS);
            if (this.timer.unref) this.timer.unref();
        }
        this.tick();
    }
    /** At the exit state.json stays: Cat Link goes by our last word, also while we are dead or being updated. */
    stop() { if (this.timer) clearInterval(this.timer); this.timer = null; this._shadowOff(); }

    _there(dir) { try { return fs.lstatSync(path.join(this.base, dir)).isDirectory(); } catch (e) { return false; } }
    _look() {
        this.lookAt = this.mono();
        const link = this._there('cat-link'), r = link ? this.in.read() : null;
        this.near = link;
        this.on = link || ROLES.some((x) => !!this.g[x] || this.wait[x] !== undefined) || this.g.ok !== null || this.g.hand !== null || this.g.lost || this.g.left.length > 0 || this.g.wait.length > 0 || this._there('cat-faults');
        this.word = r && r.state === 'ok' ? wordOf(r.obj) : null;
        if (this.word) { this.seenAt = this.now() - Math.max(0, r.age); this.wordAt = r.obj.t_mono; }
        this.seen = link ? this.remote.seen() : null;
        return this.word;
    }
    /** Our own word as it lies there now, or null: none, torn, of another start, in somebody else's folder. */
    _said() {
        const r = this.own.read();
        return r.obj && plain(r.obj.has) && (typeof process.getuid !== 'function' || r.uid === process.getuid()) ? r.obj : null;
    }
    tick() {
        this._try('tick', () => {
            const w = this._look();
            if (this.owes !== null && this.mono() >= this.owes) this._save();
            if (this.g.lost) this._found(w);
            this._roles();
            // BMW's own list keeps both rows: a press there may not lie on the flash, where an older version would go by it
            if (this.g.rec) this._set('recOn', false);
            if (this.g.cams) this._set('camsOn', false);
            if (this.g.ok && w && this.g.took !== this.g.hand && this.g.hand !== null && w.took.hand === this.g.hand) { this.g.took = this.g.hand; this._save(); }
            if (this.g.ok && w && w.ready && this.mono() >= this.retry && this.why() === null) ROLES.forEach((r) => { if (this._due(r, w)) this._give(r); });
            this._idle(w);
            this._shadowRun(w);
            this._serve(w);
            this._speak();
            this.values.tick();
        });
    }

    /** given.json was damaged: what Cat Link says that it holds, and nobody does here, counts as given. The fault list waits for that word (_roles()). */
    _found(w) {
        ROLES.forEach((r) => { if (w && w.holds[r] && !this.given(r) && this._has(r) === 'off') { this.g[r] = { at: 0 }; this.since = this.mono(); this._silence(r); this._save(); } });
    }

    /* ---------------- there ---------------- */

    /** Why no role may move at this moment: 'trip', a demo's or a trial's word, 'moving', 'notP'; null: it may. */
    why() {
        if (this._ask('trip', true)) return 'trip';
        const m = this._ask('moment', 'notP');
        return m === undefined ? 'notP' : m;
    }
    /** 'demo' or 'trial' while one runs, else null: then no role moves, in either direction. */
    _show() { const m = this._ask('moment', null); return m === 'demo' || m === 'trial' ? m : null; }
    _due(r, w) {
        // (an ask answers one press: Cat Link says which one it has taken up)
        if (this.g[r] || !w.asks[r] || Object.keys(this.wait).length || this.g.hand === null || w.took.hand !== this.g.hand) return false;
        if (r === 'faults') return w.paired && !(this.job && this.job.busy);
        if (r === 'rec') return true;
        if (this._get('camsOn') === false || !this.remote.ready()) return false;
        return this.g.ok === 'all' || w.noshadow || !!(this.shadow && this.shadow.passed()) || this.g.shadow >= NEED;
    }
    _give(r) {
        // nobody would hear it: then nothing is given; nor when the moment passed meanwhile (this process may have been frozen)
        if (!this._speak() || this.why() !== null) return;
        const home = this.g.home, left = this.g.left, owed = this.owes;
        this.g[r] = { at: this.now() }; this.g.home = home.filter((x) => x !== r); this.g.left = left.filter((x) => x !== r);
        if (!this._save()) { this.g[r] = null; this.g.home = home; this.g.left = left; this.owes = owed; this.retry = this.mono() + RETRY_MS; return; }
        this.since = this.mono();
        const on = this._wants(r);
        this._silence(r);
        if (!this._speak()) { this.g.left = left; this._undo(r, on); return; }
        this._say('info', r + ' given to Cat Link');
    }
    /** Our word was not written after all: Cat Link has not heard of it, and nobody would work. It is ours again, by the rule. */
    _undo(r, on) {
        this.g[r] = null;
        if (on && this.g.home.indexOf(r) < 0) this.g.home.push(r);
        this._save();
        this.retry = this.mono() + RETRY_MS;
        this._roles();
    }
    /** «Все настройки» has a row for each of the two switches: a given one is not there to be pressed (BMW's own list can't drop a row: given() holds there). */
    _rows() {
        [['recOn', 'rec'], ['camsOn', 'cams']].forEach((x) => {
            const it = this._try('rows', () => (typeof this.settings.item === 'function' ? this.settings.item(x[0]) : null));
            if (it && this.given(x[1])) it.hidden = true; else if (it && it.hidden) delete it.hidden;
        });
    }
    /** Ours stands still: given. */
    _silence(r) {
        this.work[r] = false;
        if (r === 'rec') this._set('recOn', false);
        else if (r === 'cams') {
            // camsOn: what an older version reads; what the owner has set of the drawing goes on in camsDraw
            if (this._get('camsDraw') === undefined) this._set('camsDraw', this._get('camsOn') !== false);
            this._set('camsOn', false);
            this._source(true);
        } else this._faults(false);
        this._changed(r);
    }
    _changed(r) {
        this._rows();
        const part = r === 'rec' ? this.p.recorder : r === 'cams' ? this.p.cams : null;
        if (part && typeof part.roles === 'function') this._try(r, () => part.roles());
    }
    _source(link) {
        const show = this.p.show;
        if (!show) return;
        const now = link ? this.remote : this.p.cams || null;
        if (show.cams !== now) show.source(now);
    }
    /** mute: Cat Link has carried it meanwhile, and what our own flash says of the pack may be old: the server's word first. */
    _faults(on, mute) {
        if (on && !this.job && typeof this.p.faults === 'function') { this.job = this._try('faults', () => this.p.faults(mute === true)) || null; if (this.job) this._try('faults', () => this.job.start()); }
        if (!on && this.job) { this._try('faults', () => { this.job.stop(); this.job.leave(); }); this.job = null; }
    }

    /** The press «Передать в Cat Link»: from now on each role goes when its moment comes. */
    give() {
        this._look();
        if (!this.word) return 'gone';
        const m = this._ask('moment', 'notP');
        if (m) return m;
        if (!this._speak()) return 'shm';
        const was = Object.assign({}, this.g), owed = this.owes;
        this.g.ok = this.word.noshadow ? 'all' : 'shadow';
        this.g.hand = Math.max(this.g.hand || 0, Math.floor(this.now() / 1000) % 1e8) + 1;       // (never one that was there before)
        this.g.lost = false; this.g.took = null;
        if (!this._save()) { this.g = was; this.owes = owed; return 'flash'; }
        this.retry = 0;
        this._try('handover', () => this._handover());
        this._say('info', 'the owner hands over' + (this.g.ok === 'all' ? ', the cameras without a count' : ''));
        this.tick();
        return null;
    }
    /**
     * What Cat Link starts with: the server (its address is host[:port][prefix]), whose car it is, the settings. Two minutes at most. The switch of a
     * part that is given lies false because of that, not by his wish: it is left out. The recording is on there, also when it is off here: that is what he presses for,
     * and the question before it says so (page_link.js ask()).
     */
    _handover() {
        const up = this.p.up, v = up && typeof up.view === 'function' ? up.view() : null, settings = {};
        HANDED.forEach((k) => { if ((k === 'recOn' && this.g.rec) || (k === 'camsOn' && this.g.cams)) return; const x = this._get(k); if (typeof x === 'string' || typeof x === 'number' || typeof x === 'boolean') settings[k] = x; });
        if (!this.g.rec) settings.recOn = true;
        this.handEnd = this.mono() + HAND_MS;
        const at = v && v.host && typeof v.url === 'string' && v.url.indexOf(v.host) === 0 ? /^(?::(\d{1,5}))?(\/.*)?$/.exec(v.url.slice(v.host.length)) : null;
        this._hand({ n: this.g.hand, host: (v && v.host) || null, port: at && at[1] ? Number(at[1]) : null, prefix: (at && at[2]) || '', car: (this.p.recorder && this.p.recorder.carId) || (this.p.store && this.p.store.car) || null, settings });
    }

    _hand(fields) { this.handOwed = this.hand.put(fields) ? null : fields; }
    _handOff() { this.hand.remove(); this.handEnd = Infinity; this.handOwed = null; }

    /* ---------------- back ---------------- */

    /** The press «Записывать снова здесь»: everything that was given. From here on it is ours on the flash; each role begins by the rule. */
    back() {
        const m = this._ask('moment', 'notP');
        const roles = ROLES.filter((r) => this.g[r] || this.g.lost), was = this._copy(), owed = this.owes;
        if (m && (roles.length || !this._show())) return m;             // (nothing given yet: only the press before is taken back)
        this._look();
        // (Cat Link must hear of it: one that is awake would go on by our last word)
        if (roles.length && !this._speak()) return 'shm';
        this.g.ok = null; this.g.took = null; this.g.lost = false;
        // (only an offer is taken back: the recording that he has put off meanwhile stays off)
        if (roles.indexOf('rec') >= 0) this.g.still = false;
        this.g.shadow = 0; this.g.reset = false;
        roles.forEach((r) => { this.g[r] = null; delete this.free[r]; });
        this.g.home = ROLES.filter((r) => roles.indexOf(r) >= 0 || this.g.home.indexOf(r) >= 0);
        this.g.left = ROLES.filter((r) => roles.indexOf(r) >= 0 || this.g.left.indexOf(r) >= 0);
        if (!this._save()) { this.g = was; this.owes = owed; return 'flash'; }
        this.shadow = null;
        this.since = this.mono();
        this._handOff();
        this._say('info', 'the owner takes back: ' + (roles.join(', ') || 'nothing was given'));
        this._roles();
        return null;
    }
    /** The work of a role begins. Called by _roles() alone, when the rule has said yes. */
    _begin(r, waited) {
        const home = this.g.home.indexOf(r) >= 0;
        this.work[r] = true;
        if (r === 'faults') { this.mutes = home; if (this.up) this._faults(true, home || waited); return; }
        if (r === 'cams') this._source(false); else if (home || waited) this.values.drop();
        if (home) this._switch(r);
        if (home || waited) { this._changed(r); this._say('info', r + ' is ours again'); }
    }
    /** The switches as they are when a role is ours: he has asked for the recording, unless he has put it off since; the cameras as he left them on our page (camsOn first: a death between the two loses nothing). */
    _switch(r) {
        if (r === 'rec') this._set('recOn', !this.g.still);
        else if (r === 'cams' && this._get('camsDraw') !== undefined) { this._set('camsOn', this._get('camsDraw') !== false); this._set('camsDraw', undefined); }
    }

    /* ---------------- our word ---------------- */

    /** 'off' tells Cat Link to change nothing: never of a part that he took back and that it has not let go of, whatever his switch says. */
    _has(r) {
        if (this.g[r]) return 'given';
        if (r === 'faults' && (this.work[r] ? this.up && !this.job : this.g.lost && !this.wait[r])) return 'off';
        return this._wants(r) ? (this.work[r] ? 'mine' : 'back') : this.g.left.indexOf(r) >= 0 && this.free[r] !== true ? 'back' : 'off';
    }
    _speak() {
        if (!this.on) return false;
        const st = this.p.store, s = st && typeof st.stats === 'function' ? this._try('store', () => st.stats()) : null, n = (k) => (s && s[k]) || 0;
        const has = { rec: this._has('rec'), cams: this._has('cams'), faults: this._has('faults') }, set = {};
        ROLES.forEach((r) => { if (has[r] !== 'back' && has[r] !== 'mine') delete this.told[r]; });
        CAMS_SET.forEach((k) => { const x = this._get(k); if (typeof x === 'string' || typeof x === 'number' || typeof x === 'boolean') set[k] = x; });
        const done = this.out.put({ ver: this.version, has, trip: this._ask('trip', false) === true, demo: this._show() !== null, why: typeof this.p.moment === 'function' ? this.why() : null, ok: this.g.ok !== null,
            shadow: { n: this._same(), need: NEED, reset: this.shadow ? this.shadow.reset : this.g.reset }, set: this.g.ok !== null ? set : null, diag: this._ask('quiet', false) === true ? 'quiet' : 'busy',
            waiting: n('unsentTrips'), erased: { trips: n('erasedTrips'), segs: n('erasedSegs') }, hand: this.g.hand, scan: this.scan, log: this._file('log'), maps: this._file('maps') });
        this.mute = !done;
        this._hear();
        return done;
    }
    /** What our word says as it lies there, not as it was to be written. */
    _hear() {
        const o = this.on ? this._said() : null;
        ROLES.forEach((r) => { const x = o ? o.has[r] : null; if (x !== 'back' && x !== 'mine') delete this.told[r]; else if (this.told[r] === undefined) this.told[r] = Math.max(o.t_mono, this.began); });
    }

    /* ---------------- the cameras side by side ---------------- */

    _same() { return this.shadow ? this.shadow.n : this.g.shadow; }
    _shadowRun(w) {
        const run = !!(w && this.g.ok === 'shadow' && !this.given('cams') && this.p.cams && this._get('camsOn') !== false && this.remote.fresh());
        if (!run) { this._shadowOff(); return; }
        if (!this.shadow) { const Shadow = require('./cams_shadow'); this.shadow = new Shadow(this.g.shadow, this.g.reset); }
        if (this.timers && !this.shadowTimer) {
            this.shadowTimer = setInterval(() => this.compare(), SHADOW_MS);
            if (this.shadowTimer.unref) this.shadowTimer.unref();
        }
    }
    _shadowOff() { if (this.shadowTimer) clearInterval(this.shadowTimer); this.shadowTimer = null; }
    compare() { if (this.shadow) this._try('shadow', () => this.shadow.feed(this.p.cams.status(), this.remote.status(), this.mono())); }
    drive(ev) {
        if (!this.shadow || typeof ev !== 'string' || ev.indexOf('end') !== 0) return;
        this._try('drive', () => {
            const line = this.shadow.drive();
            if (line) this._say('info', line);
            if (this.shadow.n !== this.g.shadow || this.shadow.reset !== this.g.reset) { this.g.shadow = this.shadow.n; this.g.reset = this.shadow.reset; this._save(); }
        });
    }

    /* ---------------- what Cat Link cannot do itself ---------------- */

    /** The map log is Cat Link's to bring while it asks for it: our own uploader then has none (main.js). */
    mapsTheirs() { return this.live() && this.word.maps !== null; }
    _serve(w) {
        // (after a start of this app, too: the two minutes do not begin anew)
        if (this.handEnd !== Infinity && this.g.hand !== null && (this.mono() >= this.handEnd || (w && w.took.hand === this.g.hand))) this._handOff();
        if (this.handOwed) this._hand(this.handOwed);
        if (this.gzOwed) this.gzOwed();
        ['log', 'maps'].forEach((k) => {
            const s = this.served[k];
            if (!s || !((w && w.took[k] === s.n) || this.mono() - s.at >= SERVE_MS)) return;
            try { fs.unlinkSync(this._gz(k)); } catch (e) { /* none */ }
            if (w && w.took[k] === s.n && s.done) this._try(k, () => s.done());
            this.served[k] = { n: s.n, bytes: 0, at: Infinity };
        });
        if (!this.live()) return;
        if (w.scan !== null && !(this.scan && this.scan.n === w.scan) && this.p.helper) {
            const n = w.scan, soon = this.scanAt !== null && this.mono() - this.scanAt < SCAN_EVERY_MS;
            this.scan = { n, code: soon ? 'soon' : 'asked' };
            if (!soon) { this.scanAt = this.mono(); this.p.helper.scan().then((code) => { this.scan = { n, code }; }, () => { this.scan = { n, code: 'nohelper' }; }); }
        }
        if (this.busy || this.why() !== null) return;
        const asked = (k) => w[k] !== null && w.took[k] !== w[k] && !(this.served[k] && this.served[k].n === w[k]);     // (taken already: asked before we began anew)
        if (asked('log')) this._bring('log', w.log, () => this._ownLog());
        else if (asked('maps') && this.p.helper) this._bring('maps', w.maps, () => this.p.helper.mapLog());
    }
    _gz(k) { return path.join(this.out.dir, k + '.gz'); }
    _file(k) { const s = this.served[k]; return s ? { n: s.n, bytes: s.bytes } : null; }
    _bring(k, n, get) {
        this.busy = true;
        get().then((m) => {
            const there = !!m && Buffer.isBuffer(m.gz) && m.gz.length > 0, till = this.mono() + SERVE_MS;
            this.gzOwed = () => {
                const good = there && this.out.raw(this._gz(k), m.gz);
                if (there && !good && this.live() && this.mono() < till) return;          // not said to be there before it is
                this.gzOwed = null; this.busy = false;
                this.served[k] = { n, bytes: good ? m.gz.length : 0, at: good ? this.mono() : Infinity, done: good ? m.done : null };
            };
            this.gzOwed();
        }).catch((e) => { this.busy = false; this.gzOwed = null; this.served[k] = { n, bytes: 0, at: Infinity }; this._say('warn', k + ' not brought: ' + (e && e.code || 'error')); });
    }
    /**
     * Our own log since the last one taken, whole lines, small enough for the server: the uploader's names (rec_upload.js _logPart), <log>.send before the
     * kit's rotated <log>.1 before the log, which begins anew. Deleted once Cat Link has it; else the next wish gets it again, or our own uploader once
     * the roles are back. All in one go: no line comes in between.
     */
    _ownLog() {
        return new Promise((resolve, reject) => {
            const f = this.p.logPath, send = f + '.send', old = f + '.1', tail = (b, n) => { if (b.length <= n) return b; const t = b.slice(b.length - n); return t.slice(t.indexOf(10) + 1); };
            if (!f) { resolve(null); return; }
            if (!fs.existsSync(send) && fs.existsSync(old)) fs.renameSync(old, send);
            if (!fs.existsSync(old) && fs.existsSync(f)) fs.renameSync(f, old);
            const ino = (x) => { try { return fs.lstatSync(x).ino; } catch (e) { return null; } };
            const parts = [send, old].filter((x) => fs.existsSync(x)).map((x) => ({ x, ino: ino(x), b: fs.readFileSync(x) }));
            const done = () => parts.forEach((p) => { if (ino(p.x) === p.ino) fs.unlinkSync(p.x); });
            const go = (b) => zlib.gzip(b, (e, gz) => { if (e) reject(e); else if (gz.length > GZ_MAX) go(tail(b, b.length >> 1)); else resolve({ gz, done }); });
            const all = Buffer.concat(parts.map((p) => p.b));
            if (all.length) go(tail(all, LOG_MAX)); else resolve(null);
        });
    }

    /* ---------------- the pages ---------------- */

    /**
     * null while Cat Link has never been here; else { here (a fresh word of it now), given: [roles], back (something of ours waits), home: [roles taken back that have not begun], still (the recording is one, and he has put it off since),
     * maybe (the recording waits here, and Cat Link does not say that it has let go of it: it may go on), ok (the owner's press), why (why not now), silent (something is given, and Cat Link
     * does not say that it does it, whatever of ours waits), idle (it has the recording, the car drives, and no trip is open), sees (its cams.json is fresh, also when it says nothing
     * else), warns (and the cameras work there), lost (given.json was damaged), taken (Cat Link has taken this press up, by our own record), wait (role -> why it does not begin here), long (that is worth a word on the main screen: after his press back, or for longer than it should take), off (role -> Cat Link's own
     * switch of it is off), late (it has not, and the two minutes are over), mute (our word cannot be written: nothing moves), full (nor the flash), waiting, trouble, dead (Cat Link's own word: trips it has yet to send; what is wrong; it warns of no camera, by its word or by its cams.json), seenAt (Date.now() of its last word, null: not since this start), shadow, need, noshadow, show (a demo or a trial: no press counts now) }.
     */
    view() {
        const given = ROLES.filter((r) => this.g[r]), here = !!this.word, waits = Object.keys(this.wait), back = waits.length > 0;
        if (!here && !given.length && !this.g.ok && !back && !this.g.lost) return null;
        const w = this.word, taken = this.g.hand !== null && (this.g.took === this.g.hand || (!!w && w.took.hand === this.g.hand));
        const doing = given.every((r) => w && w.holds[r]), t = this.mono(), none = (l) => l.some((r) => this.none[r] !== undefined && t - this.none[r] > SETTLE_MS);
        const why = !this.g.cams ? null : this.seen ? this.seen.why : this.camsWhy, home = this.g.home.filter((r) => !this.work[r]), off = Object.assign(three(null, () => false), w ? w.off : null);
        if (why === 'off') off.cams = true;
        return { here, given, back, home, still: this.g.still, maybe: (home.indexOf('rec') >= 0 || this.wait.rec !== undefined) && !(w && !w.holds.rec), ok: this.g.ok !== null, why: here ? this.why() : null,
            silent: !doing && (t - this.since > SETTLE_MS || none(given)), starting: !doing, idle: this._idles(), sees: !!this.seen, warns: !!this.seen && this.seen.why === null,
            wait: Object.assign({}, this.wait), long: (back && t - this.waitAt > SETTLE_MS) || none(waits) || home.length > 0, off,
            seenAt: this.seenAt, holds: this.word ? this.word.holds : three(null, () => false), shadow: this._same(), need: NEED, noshadow: !!(this.word && this.word.noshadow),
            show: this._show(), waits: given.length < 3 && this.g.ok !== null, lost: this.g.lost, taken, late: this.g.ok !== null && !taken && !given.length && (this.handEnd === Infinity || this.mono() >= this.handEnd),
            mute: this.mute, full: this.mono() < this.retry || this.owes !== null, waiting: w ? w.waiting : 0, trouble: w ? w.trouble : null, dead: !!this.g.cams && ((!!w && w.dead && w.holds.cams) || why === 'base' || why === 'pos' || (this.blindAt !== null && t - this.blindAt >= BLIND_MS)) };
    }
}

LinkDesk.ROLES = ROLES;
LinkDesk.TTL_MS = TTL_MS;
LinkDesk.LET_GO_MS = LET_GO_MS;
LinkDesk.GLANCE_MS = GLANCE_MS;
module.exports = LinkDesk;
