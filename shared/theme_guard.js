'use strict';
/**
 * theme_guard.js - a theme of ours that restarted the instrument cluster does not come back by itself, and none is tried on the road (0.45.1).
 *
 * The cluster (the KOMBI) restarts itself when a picture is too heavy for it: 8 to 60 s without speed and warnings, and a row of faults
 * until the car has slept. A shader too large does that 1 to 3 s after it reaches the display. One of these for the process, over both
 * engines (hud.js: the cluster's 'panel', the 'hud'); built-in themes are kept here, the owner's own dashboards in user_dash.js, whose
 * refusals this one asks for (broke, lost).
 *
 *   const g = new ThemeGuard({ dataDir, version, log });  g.open();      // before the engines are made: reads the card
 *   g.attach('panel', hud);  g.attach('hud', hud);                       // engines made with ctx.guard = g
 *   process.on('exit', (code) => g.stop(code));
 *
 *   for the engine   gate(t, name) -> what may be drawn for the theme due: itself, the proved one that is up, or 'off'
 *                    may(t, what) -> may the phone's map ('map') or a holiday's art (its key) be drawn in the theme that is up
 *                    trialName(t); put(t, name): its layers are made next; none(t): nothing of ours is up; closed(t), back(t), gone(t),
 *                    shut(t, why): the renderer or the display went or came; vehicle(t); status(t, text); picked(t, key, v) -> true: it
 *                    began a trial; broke(t, name, code) -> true: that ended a trial; fine(t, name): may stand in; aside(): user_dash.js begins one
 *   for the page     view(); need(t, name) -> null | 'new' | 'refused' | 'full'; choose(t, key, name); putBack(); seen(); held(t); onChange(fn)
 *
 * What may be up:
 *   proved    it ran on a car as it is (theme_load.js, made by tools/theme_load.js), or lived or passed its trial here with the same
 *             fingerprint. It goes up like ever
 *   new       every other one, and a layout from the data folder: its first show is a trial of 60 s on the glass, in P. Chosen on the road
 *             or brought by a drive mode, it is not drawn: the proved theme that is up stays, else BMW's own cluster. One trial at a time, on
 *             whichever display: a second one takes the first one down
 *   full      it never lived here and the card takes no mark: not drawn until it does
 *   refused   the display went away under it once. Only his own press, in P, and a trial bring it back; no update of the app does
 *   held      after a loss nothing of ours goes up on either display, until he picks something in P. Kept over every restart
 *   bare      proved without the phone's map or a holiday's art: these join it only in P (may below), never for the first time on the road,
 *             and are its own after 60 s there, in one stop or in several
 *
 * A loss of the display is cluster-render saying that the display service went ('unavailable' after it had been there): the connections
 * stay open then, so a closed one is not the sign. It counts whenever something of ours is up, however long. At fault: the one on trial;
 * else the one engine whose picture changed within CLOSE_MS while the other's did not; else both. What was taken down less than PAST_MS
 * before is asked too, when it had itself changed within CLOSE_MS of that.
 *
 * The car's switching (vehicle_state.js: HOLD_MS before the loss; SOFT_MS after it, when no engine ran; a car that never says its state and
 * gives no sign that it is on) explains a loss only for what had been up unchanged for WINDOW_MS: that comes back by itself, 10 s later. A
 * theme younger than that may have done it, lived here or not: held until his press, not refused, and that doubt it has once in GRACE_MS;
 * the second time is a refusal. One on trial has no excuse.
 *
 * The head unit starting anew takes the display along too, and that says nothing against a theme that had been up for WINDOW_MS: when it took
 * our picture away first ('waiting: taken', TAKEN_MS), there is no verdict; and one after which the app itself died within FIRM_MS is taken
 * back at the next start (state.json "soft"), once in GRACE_MS. A theme younger than that comes back by itself only when the picture was taken
 * first and it had passed before, that too once in GRACE_MS (state.json "doubt", written before the app dies with the head unit). The phone's
 * map leaving is no change of a theme: it goes seconds before, as the head unit dies.
 *
 * The renderer alone going away (its sockets close) restarts no cluster. It counts within WINDOW_MS of a change, or twice in TWICE_MS; not
 * when it came back as another version (an update), when only one engine's connections closed (whatever restarts closes them all), or, for a
 * theme older than that, when the car switched; nor the first time in TURN_MS after a loss without a verdict (_turn). The verdict waits for its
 * return; until then nothing is sent again.
 *
 * On the card, <data>/guard/: state.json { v, hold, no, ok, doubt, parts, calm }, written whole and synced at a loss before anything else is
 * done; up.json, the theme put up less than LIVED_MS ago. Found at the start, the app died there: with a strike of cluster-render's against us
 * it was a loss. Without one, a theme that lived here goes up again at once, but not after two such deaths in a row; any other waits for P, the
 * second time it is a refusal; a trial cut so is refused, unless state.json has it as passed. state.json there but
 * unreadable: held, for nobody knows what it said. "calm" is there from the first start and taken away first at a loss, which a full card
 * allows as well: missing at a start, there was a loss that could not be written down, and both are held. A card that takes nothing: the
 * refusal holds in memory and is tried again, there is no trial, and only what lived here goes up.
 *
 * Nothing here throws to the engines. Log lines: 'guard: ', one a loss; no speed, no place. Plain Node 8 (the car's 8.16.2).
 */
const crypto = require('crypto');
const path = require('path');
const Atomic = require('./atomic');
const UserDash = require('./user_dash');
const LOAD = require('./theme_load');

const TRIAL_MS = UserDash.TRIAL_MS;   // on the glass, in P
const UNSEEN_MS = 60000;              // a trial not to be seen for this long is over
const LIVED_MS = 60000;               // up this long: it lives here, the mark goes
const CLOSE_MS = 10000;               // a change this shortly before a loss points at its engine (cluster-render's own window)
const PAST_MS = 3000;                 // a theme taken down this shortly before is asked too (a restart comes 1 to 3 s after)
const WINDOW_MS = 60000;              // the renderer alone going away counts this long after a change
const TWICE_MS = 600000;              // ... or at the second time in this long
const HOLD_MS = 10000;                // the car's switching explains a loss this long after it (hud.js OWN_HOLD_MS): of what had not changed for WINDOW_MS
const SOFT_MS = 20000;                // ... and this long before it was said, when no engine ran
const CAR_MS = 10000;                 // after such a loss nothing goes up for this long: the next one is not the car's any more
const SAME_MS = 5000;                 // one loss, heard on several connections
const ASK_MS = 3000;                  // the renderer's answer about strikes
const TAKEN_MS = 2000;                // the head unit took our picture away this shortly before
const FIRM_MS = 10000;                // the app outlived the loss by this much: the cluster went alone
const GRACE_MS = 7 * 86400000;        // a theme has the benefit of the doubt once in this long (_grace)
const CLOCK = 1.7e12;                 // the head unit's clock is set: before it no time is known
const BARE_MS = 20000;                // a theme is up this long in P, without what it never had here, before that joins it (may)
const WITH_MS = 30000;                // ... and in a trial it has that for this long
const TURN_MS = 120000;               // this long after an excused loss cluster-render may close our connections, to let the apps back one at a time
const SEEN_MS = 500;                  // ... which it does in the moment the display is back: a theme on the glass for longer than this says that moment is over
const FRESH_MS = 5000;                // a sign that the car is on, not older
const TICK_MS = 250, WATCH_MS = 1000, RETRY_MS = 30000, FILE_MS = 5000;
const CURRENT = '/var/opt/cluster-render/current';      // the installed version: a link, another one after an update
const OWN = /^(u_[a-z0-9]{6}|b_[a-z0-9_]{1,22})$/, NAME = /^[a-z0-9_-]{1,40}$/i;
const KEYS = UserDash.KEYS;
const SIDES = ['panel', 'hud'];
const MAX = 60;                       // themes remembered of a kind

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const isNum = (v) => typeof v === 'number' && isFinite(v);
const mono = () => { const t = process.hrtime(); return t[0] * 1000 + t[1] / 1e6; };
const secs = (ms) => (isFinite(ms) ? Math.round(ms / 1000) + ' s' : '-');

class ThemeGuard {
    /** o: { dataDir (the app's), version, log, fs, table (tests: theme_load.js), sig (tests: () -> the renderer's version) } */
    constructor(o) {
        o = o || {};
        this.dir = path.join(o.dataDir || '.', 'guard');
        this.version = String(o.version || '');
        this.log = o.log || null;
        this.fs = o.fs || require('fs');
        this.table = o.table || LOAD;
        this.sigOf = o.sig || (() => { try { return this.fs.readlinkSync(CURRENT); } catch (e) { return ''; } });
        this.side = {};
        SIDES.forEach((t) => {
            this.side[t] = { t, h: null, hold: null, name: null, fp: '', firstAt: 0, putAt: 0, past: null, glass: 0, glassAt: 0, look: undefined, lookAt: -Infinity,
                map: false, mapAt: -Infinity, mapInAt: -Infinity, mode: '', modeAt: -Infinity, lost: null, closedAt: -Infinity, look5: 0, hits: [], ask: null, lived: new Set(),
                still: 0, open: false, joined: {}, stood: {}, marked: false, died: null };
        });
        // 'panel:mview' -> { fp, app, at, code }: refused ('lost', 'link', 'died', 'draw', 'throw'); { fp, app, at }: lived or passed here; the time of
        // its last doubt (_grace); { fp, map: true, xmas: true }: what it was up with here (may)
        this.no = {}; this.ok = {}; this.doubt = {}; this.parts = {};
        this.marks = {};                 // t -> { name, fp, trial }, as up.json has it
        this.trial = null;               // { t, key, name, fp, at, up, dark, demo, plate }
        this.last = null;                // what the last trial came to: { t, name, code (null: passed, 'left'), at, seen }
        this.incident = null;            // the last loss: { at, up, soft, undo, was: { t: the theme up then }, free: no verdict stands, turn: { t: _turn had it } }
        this.soft = null;                // { at, ok }: the last verdict while it may still be taken back at a start (FIRM_MS)
        this.sig = null;
        this.quiet = false;              // a choice being written by us
        this.unsaved = false;            // the card did not take the last state
        this.calm = false;               // the file "calm" is on the card; a loss takes it away, which works on a full card too
        this.armed = false;              // state.json says that it is there: missing at a start, there was a loss nobody could write down
        this.files = new Map();
        this.fns = [];
        this.said = {};
        this.timer = null;
        this.every = 0;
        this.closing = false;
    }

    /* ---------------- the card ---------------- */

    _say(level, text) { try { if (this.log) (this.log[level] || this.log.info).call(this.log, 'guard: ' + text); } catch (e) { /* a log never stops anything */ } }
    _once(key, level, text) { if (this.said[key] === text) return; this.said[key] = text; this._say(level, text); }
    _safe(what, fn, dflt) { try { return fn(); } catch (e) { this._once('x' + what, 'error', what + ': ' + (e && e.stack || e)); return dflt; } }
    _opts() { return { fs: this.fs, mode: 0o600 }; }
    _write(name, o) {
        try { this.fs.mkdirSync(this.dir, 0o700); } catch (e) { if (e.code !== 'EEXIST') return e; }
        return Atomic.writeFileAtomicSync(path.join(this.dir, name), JSON.stringify(o) + '\n', this._opts());
    }
    _unlink(name) { try { this.fs.unlinkSync(path.join(this.dir, name)); return null; } catch (e) { return e && e.code === 'ENOENT' ? null : e; } }
    /** { o } as read, {} when there is none, { bad } when it is there and can't be used. */
    _read(name) {
        let text;
        try { text = this.fs.readFileSync(path.join(this.dir, name), 'utf8'); } catch (e) { return e.code === 'ENOENT' ? {} : { bad: e.code || String(e.message) }; }
        try { const o = JSON.parse(text.slice(0, 65536)); return isObj(o) && o.v === 1 ? { o } : { bad: 'not ours' }; } catch (e) { return { bad: 'torn' }; }
    }

    open() { this._safe('open', () => this._open()); }
    _open() {
        try { this.fs.readdirSync(this.dir).map(String).filter((n) => Atomic.TMP_SIBLING_RE.test(n)).forEach((n) => this._unlink(n)); } catch (e) { /* none yet */ }
        const st = this._read('state.json'), up = this._read('up.json');
        try { this.fs.statSync(path.join(this.dir, 'calm')); this.calm = true; } catch (e) { this.calm = !!e && e.code !== 'ENOENT'; }
        this.armed = !!st.o && st.o.calm === true;
        const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : ''), at = (v) => (isNum(v) && v > 0 ? v : 0);
        const list = (o, fn) => { const out = {}; if (isObj(o)) Object.keys(o).filter((k) => /^(panel|hud):[a-z0-9_-]{1,40}$/i.test(k)).slice(0, MAX).forEach((k) => { const v = fn(o[k]); if (v) out[k] = v; }); return out; };
        if (st.o) {
            this.no = list(st.o.no, (v) => (isObj(v) ? { fp: str(v.fp, 40), app: str(v.app, 24), at: at(v.at), code: /^[a-z]{2,12}$/.test(v.code) ? v.code : 'lost' } : { fp: '', app: '', at: 0, code: 'lost' }));
            this.ok = list(st.o.ok, (v) => (isObj(v) && str(v.fp, 40) ? { fp: str(v.fp, 40), app: str(v.app, 24), at: at(v.at) } : null));
            this.doubt = list(st.o.doubt, (v) => at(v) || null);
            this.parts = list(st.o.parts, (v) => {
                if (!isObj(v)) return null;
                const p = { fp: str(v.fp, 40) };
                Object.keys(v).filter((x) => /^[a-z0-9]{2,12}$/.test(x) && x !== 'fp' && v[x] === true).slice(0, 12).forEach((x) => { p[x] = true; });
                return p;
            });
            SIDES.forEach((t) => {
                const h = isObj(st.o.hold) ? st.o.hold[t] : null;
                if (isObj(h) && h.wait === true) this.side[t].hold = { why: 'wait', kind: 'died', name: NAME.test(String(h.name)) ? h.name : null, until: 0, park: true };
                else if (h) this.side[t].hold = { why: 'lost', name: isObj(h) && NAME.test(String(h.name)) ? h.name : null, code: isObj(h) && /^[a-z]{2,12}$/.test(h.code) ? h.code : 'lost', wall: isObj(h) ? at(h.at) : 0, other: isObj(h) && h.other === true };
            });
        } else if (st.bad) {
            this._say('error', 'state.json can\'t be used (' + st.bad + '): nothing of ours until a press in P');
            SIDES.forEach((t) => { this.side[t].hold = { why: 'lost', name: null, code: 'file', wall: 0, other: false }; });
            this._save();
        }
        if (this.armed && !this.calm) {
            this._say('warn', 'a loss before this start was not written down (no room, or no power): nothing of ours until a press in P');
            SIDES.forEach((t) => { const s = this.side[t]; if (!s.hold || s.hold.why !== 'lost') s.hold = { why: 'lost', name: null, code: 'file', wall: 0, other: false }; });
            this._save();
        }
        // the app died with the display, under a theme that had been up for long: everything started anew, not the cluster alone
        const soft = st.o && isObj(st.o.soft) ? st.o.soft : null;
        if (soft && isObj(soft.ok) && isNum(soft.at)) {
            const back = Object.keys(this.no).filter((k) => this.no[k].at === soft.at);
            if (back.filter((k) => this._grace(k)).length === back.length) {
                back.forEach((k) => { delete this.no[k]; });
                Object.assign(this.ok, list(soft.ok, (v) => (isObj(v) && str(v.fp, 40) ? { fp: str(v.fp, 40), app: str(v.app, 24), at: at(v.at) } : null)));
                SIDES.forEach((t) => { const h = this.side[t].hold; if (h && h.wall === soft.at) this.side[t].hold = null; });
                this._say('info', 'the app died within ' + FIRM_MS / 1000 + ' s of that loss, everything started anew: the verdict is taken back (' + back.join(', ') + ')');
            }
            this._save();
        }
        const held = SIDES.filter((t) => this.side[t].hold);
        if (Object.keys(this.no).length || held.length) this._say('info', Object.keys(this.no).length + ' refused' + (held.length ? ', held: ' + held.join(', ') : ''));
        // the app died less than LIVED_MS after something went up
        SIDES.forEach((t) => {
            const m = up.o && isObj(up.o[t]) ? up.o[t] : null, s = this.side[t];
            if (!m || !NAME.test(String(m.name))) return;
            const k = t + ':' + m.name;
            if (m.trial === true && this._here(k, m.fp) && !this.no[k]) return;          // passed: the power went before the mark's end was on the card
            if (m.trial === true) { this._refuse(t, m.name, str(m.fp, 40), 'died'); this.last = { t, name: m.name, code: 'died', at: Date.now() }; }
            if (!s.hold || s.hold.why === 'wait') s.hold = { why: 'wait', kind: 'died', name: m.name, until: Infinity, park: true };
            s.ask = { name: m.name, fp: str(m.fp, 40), trial: m.trial === true, again: m.again === true, until: Infinity };
            this._say('warn', 'the app died with ' + m.name + ' (' + t + ') just put up' + (m.trial === true ? ', on trial: refused' : ''));
        });
        if (up.bad) this._say('warn', 'up.json can\'t be used: ' + up.bad);
        if (up.o || up.bad) { if (!this._save()) this._unlink('up.json'); }
        else if (!st.o && !st.bad) this._save();                                // the first start: "calm" is made while nothing is up
        this._clock();
    }

    /** Everything, whole and synced, now. -> null or the error. */
    _save() {
        const hold = {};
        SIDES.forEach((t) => { const h = this.side[t].hold; if (h && h.why === 'lost') hold[t] = { name: h.name, code: h.code, at: h.wall, other: !!h.other }; else if (h && h.park) hold[t] = { name: h.name, wait: true }; });
        if (!this.armed) this.armed = this.calm = !this._write('calm', { v: 1 });
        const o = { v: 1, hold, no: this.no, ok: this.ok, doubt: this.doubt, parts: this.parts, calm: this.armed };
        if (this.soft) o.soft = this.soft;
        let err = this._write('state.json', o);
        if (!err && this.armed && !this.calm) { err = this._write('calm', { v: 1 }); this.calm = !err; }
        this.unsaved = !!err;
        this.triedAt = mono();
        if (err) this._once('state', 'warn', 'state.json not saved: ' + (err.code || err.message)); else delete this.said.state;
        return err;
    }
    /** A loss: first the file whose missing says so, for taking one away needs no room. */
    _alarm() {
        if (!this.calm) return;
        this._unlink('calm');
        this.calm = false;
        try { const fd = this.fs.openSync(this.dir, 'r'); try { this.fs.fsyncSync(fd); } finally { this.fs.closeSync(fd); } } catch (e) { /* not every file system does */ }
    }
    /**
     * The benefit of the doubt, for a loss that may have been the car's, an app that died with the theme just put up, a verdict that a start
     * takes back: a theme has it once in GRACE_MS, whatever it did in between. -> false: it had it, that is a verdict now.
     */
    _grace(k) {
        const at = this.doubt[k], now = Date.now();
        this.doubt[k] = now;
        return !at || (at > CLOCK && now - at > GRACE_MS);
    }
    _markOn(t, m) {
        const was = this.marks[t];
        if (was && was.name === m.name && was.fp === m.fp && was.trial === m.trial) return null;
        const next = Object.assign({ v: 1 }, this.marks);
        next[t] = m;
        const err = this._write('up.json', next);
        if (!err) this.marks[t] = m; else { this.unsaved = true; this.triedAt = mono(); this._once('mark', 'warn', 'no mark on the card: ' + (err.code || err.message)); }
        return err;
    }
    _markOff(t) {
        if (!this.marks[t]) return;
        delete this.marks[t];
        const err = Object.keys(this.marks).length ? this._write('up.json', Object.assign({ v: 1 }, this.marks)) : this._unlink('up.json');
        if (err) this._once('unmark', 'warn', 'the mark stays on the card: ' + (err.code || err.message));
    }

    /* ---------------- which theme may be up ---------------- */

    attach(t, hud) { const s = this.side[t]; if (s) { s.h = hud || null; this._clock(); } }
    _free(t, name) { const h = this.side[t] && this.side[t].h; return !name || name === 'off' || name === 'same' || OWN.test(name) || !!(h && h.guardFree(name)); }

    /** The fingerprint of theme `name` as it would be drawn, and whether it is inside the figures. One from the data folder: by its bytes, never inside. */
    _load(t, name) {
        const h = this.side[t].h, k = t + ':' + name, now = mono(), old = this.files.get(k);
        if (old && now - old.at < FILE_MS) return old;
        const row = isObj(this.table[t]) && Object.prototype.hasOwnProperty.call(this.table[t], name) ? this.table[t][name] : null;
        let r = Array.isArray(row) ? { fp: String(row[0]), ok: row[1] === 1 } : { fp: 'none', ok: false };
        const file = h ? this._safe('file', () => h.guardFile(name), null) : null;
        if (file) {
            let sum = 'unread';
            try { sum = crypto.createHash('sha256').update(this.fs.readFileSync(file)).digest('hex').slice(0, 16); } catch (e) { /* the engine says what is wrong with it */ }
            r = { fp: 'file-' + sum, ok: false };
        }
        r.at = now;
        this.files.set(k, r);
        return r;
    }
    need(t, name) {
        if (!this.side[t] || this._free(t, name)) return null;
        const k = t + ':' + name;
        if (this.no[k]) return 'refused';
        const f = this._load(t, name);
        return this._here(k, f.fp) ? null : !f.ok ? 'new' : this.unsaved ? 'full' : null;
    }
    held(t) { return !!(this.side[t] && this.side[t].hold); }
    fine(t, name) { return !this.held(t) && !this.need(t, name); }
    trialName(t) { return this.trial && this.trial.t === t ? this.trial.name : null; }
    gate(t, name) {
        const s = this.side[t];
        if (!s || name === 'off') return name;
        if (s.hold) return 'off';
        if (this.trialName(t) === name || !this.need(t, name)) return name;
        // the one that is up stays, when it is proved
        return s.name && s.name !== name && !this.need(t, s.name) ? s.name : 'off';
    }

    /* ---------------- what is up ---------------- */

    /** Theme `name` is made next, or made anew. Before its first byte. -> false: not now, ask again what is due (no mark could be written). */
    put(t, name) {
        const s = this.side[t], now = mono(), fp = this._free(t, name) ? '' : this._load(t, name).fp;
        if (!s) return true;
        // own ones have their own mark; a trial's is there
        if (fp && !s.lived.has(name + fp) && this.trialName(t) !== name && this._markOn(t, { name, fp, trial: false, again: s.died === name }) && this.need(t, name)) return false;
        if (s.name !== name) {
            if (s.name) s.past = { name: s.name, fp: s.fp, at: now, up: now - this._changedAt(s) };
            s.name = name; s.firstAt = now; s.fp = fp;
            s.look = undefined;
            s.still = 0; s.open = false; s.joined = {}; s.stood = {}; s.marked = false;
        }
        s.putAt = now; s.glass = 0; s.glassAt = now;
        this._look(s, now);
        return true;
    }
    none(t) {
        const s = this.side[t];
        if (!s || !s.name) return;
        s.past = { name: s.name, fp: s.fp, at: mono(), up: mono() - this._changedAt(s) };
        s.name = null;
        s.still = 0; s.open = false; s.joined = {}; s.stood = {}; s.marked = false;
        if (!this.unsaved && (!this.trial || this.trial.t !== t)) this._markOff(t);
    }
    /** The colours, the drive mode, the map: when each last changed. The map's leaving takes from the picture and adds nothing: no change of it. */
    _look(s, now) {
        const h = s.h;
        if (!h) return;
        const mode = String(h.driveMode || '') + String(h.driveVariant || ''), map = !!h.mapShown && !!h.mapLayout;
        if (mode !== s.mode) { s.mode = mode; s.modeAt = now; }
        if (map !== s.map) { s.map = map; s.mapAt = now; if (map) s.mapInAt = now; }
        const look = h.modeLook || null;
        if (s.look !== undefined && look !== s.look) s.lookAt = now;
        s.look = look;
    }
    _changedAt(s) { return Math.max(s.putAt, s.lookAt, s.mapInAt); }

    /* ---------------- what joins a theme ---------------- */

    /**
     * May `what` be drawn in the theme that is up: 'map', the phone's in its window, or the key of a holiday whose art it has (Ribbon's:
     * other shaders)? A trial says nothing of what was not there: without the phone the theme passes without its map, and has none on the
     * road either. What it never was up with here joins it only in P, after BARE_MS without, and stays once it was in for LIVED_MS (in a
     * trial WITH_MS); the lever leaves P before that: out again.
     */
    may(t, what) {
        const s = this.side[t];
        return !s || !s.name || !what || s.open || this._had(s, what);
    }
    _fp(s) { return s.fp || (OWN.test(s.name) && s.h.ownDash ? String(s.h.ownDash.drawnFp || '') : ''); }
    _had(s, what) {
        if (s.name === 'stockmap' || (!s.fp && !OWN.test(s.name))) return true;      // nothing but the map; a calibration's
        const p = this.parts[s.t + ':' + s.name];
        // what ran on a car ran with the phone's map; not after a refusal here (_refuse)
        return p && p.fp === this._fp(s) ? p[what] === true : what === 'map' && !!s.fp && this._load(s.t, s.name).ok;
    }
    /** Every tick. ms: the theme was on the glass that long since the last one. */
    _join(s, ms) {
        const h = s.h, t = s.t, still = !!s.name && this._parked() === null;
        s.joined = {};
        if (!s.name) return;
        s.still = still ? s.still + ms : 0;
        const tried = this.trialName(t) === s.name || (t === 'panel' && this._ownTrial() === s.name);
        if (still) h.guardIn().filter((x) => !this._had(s, x)).forEach((x) => {
            if (!s.marked && s.fp && !tried) { s.marked = true; this._markOn(t, { name: s.name, fp: s.fp, trial: false }); }
            s.joined[x] = s.stood[x] = (s.stood[x] || 0) + ms;
            if (s.joined[x] < (tried ? WITH_MS : LIVED_MS)) return;
            const k = t + ':' + s.name, p = this.parts[k];
            this.parts[k] = Object.assign(p && p.fp === this._fp(s) ? p : { fp: this._fp(s) }, { [x]: true });
            delete s.joined[x]; delete s.stood[x];
            this._say('info', s.name + ' (' + t + ') was up with ' + (x === 'map' ? 'the phone\'s map' : 'the art of ' + x) + ' for ' + secs(tried ? WITH_MS : LIVED_MS) + ' in P: it has it from now on');
            this._save();
        });
        if (s.marked && !Object.keys(s.joined).length) { s.marked = false; if (s.lived.has(s.name + s.fp) && !this.unsaved) this._markOff(t); }
        const open = s.still >= BARE_MS && !this.unsaved;
        if (open !== s.open) { s.open = open; this._safe('what joins', () => h.guardParts()); this._changed(); }
    }

    /* ---------------- a loss ---------------- */

    /** Why it is the car's doing: it is off or switched less than HOLD_MS ago; it never says its state and shows no sign of being on. Else null. */
    _car() {
        const h = SIDES.map((t) => this.side[t].h).find(Boolean);
        if (!h) return null;
        if (h.vstate.hold() || mono() - h.ownHoldAt < HOLD_MS) return 'the car switched';
        return h.vstate.state === undefined && !this._runs() ? 'no sign that the car is on' : null;
    }
    /** Seconds since the head unit started, its sleep included, or null (no such file: a bench). The steady clock stands while it sleeps. */
    _uptime() { try { const v = parseFloat(String(this.fs.readFileSync('/proc/uptime', 'utf8'))); return isNum(v) && v >= 0 ? v : null; } catch (e) { return null; } }
    /** ms since x { at, up }, a sleep included. */
    _gap(x) { const up = this._uptime(), ms = mono() - x.at; return isNum(up) && isNum(x.up) ? Math.max(ms, (up - x.up) * 1000) : ms; }
    /** The engine runs or the car moves, by samples not older than FRESH_MS. */
    _runs() {
        const h = SIDES.map((t) => this.side[t].h).find(Boolean), car = h && h.demo && h.demo.real, now = mono();
        if (!car || !car.live) return false;
        const info = typeof car.speedInfo === 'function' ? car.speedInfo() : null;
        return (isNum(car.live.rpm) && car.live.rpm > 300 && isNum(car.rpmSampleAt) && now - car.rpmSampleAt < FRESH_MS) || (!!info && info.v > 0.5 && info.age < FRESH_MS);
    }
    /** One car for both: the cluster's engine hears the lever whatever is drawn. */
    _parked() { const h = SIDES.map((t) => this.side[t].h).find(Boolean); return h ? this._safe('parked', () => h.parkedWhy(), 'notP') : 'notP'; }

    /** The display service went away. Every connection of both engines hears it: the first one does the work. */
    gone(t) { this._loss(t, 'the display went away', false); }
    /** Should this very thing throw: both held, nameless. */
    _loss(t, what, shut) {
        try { this._gone(t, what, shut); } catch (e) {
            this._say('error', 'a loss: ' + (e && e.stack || e));
            SIDES.forEach((x) => { const s = this.side[x]; if (!s.hold || s.hold.why !== 'lost') s.hold = { why: 'lost', name: s.name, code: 'lost', wall: Date.now(), other: false }; });
            this._safe('the card', () => this._save());
            SIDES.forEach((x) => { const h = this.side[x].h; if (h) this._safe('taking down', () => h.guardDown()); });
            this._redraw();
        }
    }
    /** cluster-render shuts the app out: the display went away twice under it, whether we saw that or not. */
    shut(t) {
        const s = this.side[t];
        if (!s || (s.hold && (s.hold.why === 'lost' || s.hold.kind === 'car'))) return;      // we knew: its own word (till the next ignition) is enough
        this._loss(t, 'cluster-render shut the app out', true);
    }
    _gone(t, what, shut) {
        const now = mono(), sides = SIDES.map((x) => this.side[x]).filter((s) => s.h);
        if (!shut && this.incident && now - this.incident.at < SAME_MS) return;
        sides.forEach((s) => this._look(s, now));
        const up = (s) => (s.name && (s.h.guardUp() || s.lost) ? s.name : null);
        // what was taken down a moment ago is asked when it had itself just changed: a restart comes 1 to 3 s after that, not hours
        const past = (s) => (s.past && now - s.past.at < PAST_MS && s.past.up < CLOSE_MS && s.past.name !== s.name ? s.past : null);
        const asked = (shut ? sides.filter((s) => s.t === t) : sides).filter((s) => up(s) || past(s));
        const tr = this.trial, own = this._ownTrial(), young = asked.some((s) => now - (up(s) ? this._changedAt(s) : s.past.at) < WINDOW_MS);
        const taken = !shut && asked.some((s) => now - s.h.takenAt < TAKEN_MS), sw = shut ? null : this._car(), car = sw || (taken ? 'the head unit took our picture away first' : null);
        const onTrial = (s) => (tr && tr.t === s.t ? tr.name === s.name : !!own && s.t === 'panel' && s.name === own);
        const facts = sides.map((s) => s.t + ': ' + (up(s) ? s.name + (onTrial(s) ? ' on trial' : '') + ' (' + (s.fp || 'own') + ') up ' + secs(now - s.firstAt) + ', put up ' + secs(now - s.putAt) + ' ago' : past(s) ? past(s).name + ' taken down ' + secs(now - s.past.at) + ' ago' : 'nothing') +
            ', recoloured ' + secs(now - s.lookAt) + ', map ' + (s.map ? 'in' : 'out') + ' ' + secs(now - s.mapAt)).join('; ') +
            '; mode change ' + secs(now - Math.max.apply(null, sides.map((s) => s.modeAt))) + ' ago; ' + (this._parked() === null ? 'parked' : this._parked() === 'moving' ? 'moving' : 'not in P') + ', engine ' + (this._runs() ? 'on' : 'not heard') + '; app ' + this.version;
        if (!asked.length) {
            this._say('info', what + ', nothing of ours was up; ' + facts);
            if (shut) { this.side[t].hold = { why: 'lost', name: null, code: 'shut', wall: Date.now(), other: false }; this._save(); this._redraw(); }
            return;
        }
        // who: the one on trial; else the only engine whose picture has just changed; else each of them
        const close = asked.filter((s) => now - (up(s) ? this._changedAt(s) : s.past.at) < CLOSE_MS), tried = asked.filter(onTrial);
        const blamed = tried.length ? tried : close.length === 1 ? close : asked;
        const names = [];
        blamed.forEach((s) => {
            const p = past(s) && !onTrial(s) ? s.past : null;
            // a proved one that took the place of one that is not (its trial was left): that one alone
            if (up(s) && !(p && this.need(s.t, p.name) && !this.need(s.t, s.name))) names.push([s, s.name, s.fp]);
            if (p) names.push([s, p.name, p.fp, true]);
        });
        // the car's switching, and the head unit that took our picture first, excuse what had been up unchanged for WINDOW_MS. One younger has the
        // benefit of the doubt once (_grace): it waits for his press, or, the picture taken first and it had passed before, comes back by itself.
        // One on trial has none, nor one that never passed when all that speaks for it is the picture taken
        const ask = [], bad = [];
        let once = false;
        names.filter((x) => !car || x[3] || now - this._changedAt(x[0]) < WINDOW_MS).forEach((x) => {
            const s = x[0], passed = !x[3] && !onTrial(s) && !Object.keys(s.joined).length && !this.need(s.t, x[1]);
            const doubt = !!car && !(tr && tr.t === s.t && tr.name === x[1]) && (!!sw || passed) && this._grace(s.t + ':' + x[1]);
            if (doubt && taken && passed) { once = true; return; }
            ask.push(x);
            if (!doubt) bad.push(x);
        });
        const undo = { no: Object.assign({}, this.no), ok: Object.assign({}, this.ok), parts: Object.assign({}, this.parts), own: [] };
        const lost = ask.length > 0, wall = Date.now(), code = bad.length ? 'lost' : 'car', label = (x) => x[0].t + ' ' + x[1];
        // held first, so that whatever is drawn from here on is BMW's own
        sides.forEach((s) => {
            if (s.hold && s.hold.why === 'lost') { /* an earlier loss holds it: that one's word stands, whatever becomes of this one */ } else if (lost) { const x = bad.find((b) => b[0] === s) || (bad.length ? null : ask.find((b) => b[0] === s)); s.hold = { why: 'lost', name: x ? x[1] : up(s), code, wall, other: !x }; } else if (up(s) && !s.hold) {
                s.hold = { why: 'wait', kind: 'car', name: s.name, until: now + CAR_MS };
            } else if (s.hold && s.hold.kind === 'renderer') {
                // it waited for the renderer's return and that one's verdict (closed): this loss was the verdict, back() knows of nothing any more
                s.hold = { why: 'wait', kind: 'car', name: s.hold.name, until: now + CAR_MS };
            }
            s.lost = null; s.ask = null;
        });
        if (lost) this._alarm();
        const was = {};
        sides.forEach((s) => { if (up(s)) was[s.t] = s.name; });
        this.incident = { at: now, up: this._uptime(), wall, was, free: !lost, turn: {}, soft: lost && !shut && !young && !this._runs() ? now + SOFT_MS : 0, undo };
        this._say('warn', what + ': ' + facts + '; ' + (bad.length ? 'refused: ' + bad.map(label).join(', ') : lost ? car + ', a doubt: ' + ask.map(label).join(', ') + ' until a press in P' : 'no verdict: ' + car));
        const ownBad = bad.filter((x) => OWN.test(x[1]));
        bad.forEach((x) => this._refuse(x[0].t, x[1], x[2], 'lost', wall));
        const firm = !lost || shut || young || ownBad.length > 0;
        this.soft = firm ? null : { at: wall, ok: undo.ok };
        this.incident.firm = firm ? 0 : now + FIRM_MS;
        if (lost || once) this._save();                                        // the app dies with the head unit: "once" has to be on the card by then
        const err = this.unsaved, l = this.last;
        if (tr) { this._over(); this.last = { t: tr.t, name: tr.name, code: lost ? 'lost' : 'left', at: Date.now() }; }
        // a trial he had just left did it after all
        else if (l && l.code === 'left' && bad.some((x) => x[3] && x[0].t === l.t && x[1] === l.name)) this.last = { t: l.t, name: l.name, code: 'lost', at: Date.now() };
        if (!err) SIDES.forEach((x) => this._markOff(x));                       // else the next start finds the mark
        sides.forEach((s) => this._safe('taking down', () => s.h.guardDown()));
        // user_dash.js can't take a refusal back: one that was no trial waits till the car had its time to say that it switched
        const later = this.incident.soft && !own;
        ownBad.forEach((x) => { if (later) undo.own.push(x[1]); else this._safe('own', () => x[0].h._ownBroke(x[1], 'link')); });
        if (own && !ownBad.length) this._safe('own', () => this.side.panel.h.ownDash.lost());
        this._redraw();
    }
    _ownTrial() { const h = this.side.panel.h, d = h && h.ownDash; return d && typeof d.trialId === 'function' ? d.trialId() : null; }
    /** It lived or passed its trial here, as it is now. */
    _here(k, fp) { return !!this.ok[k] && this.ok[k].fp === fp; }
    _refuse(t, name, fp, code, wall) {
        const k = t + ':' + name;
        delete this.parts[k];
        if (this._free(t, name)) return;
        this._alarm();
        this.no[k] = { fp: fp || '', app: this.version, at: wall || Date.now(), code };
        this.parts[k] = { fp: fp || '' };
        delete this.ok[k];
        this.side[t].lived.delete(name + fp);
    }
    /** Both engines drawn as the gate says now. */
    _redraw(t) { SIDES.forEach((x) => { const s = this.side[x]; if (s.h && (!t || t === x)) this._safe('drawing', () => s.h.guardAgain()); }); this._clock(); this._changed(); }

    /** The renderer's connection closed (hud.js: the engine's first one). */
    closed(t) {
        this._safe('the renderer', () => {
            const s = this.side[t], now = mono(), h = s && s.h;
            if (!h) return;
            s.closedAt = now;
            if (!s.name || !h.guardUp() || s.hold) return;
            this._look(s, now);
            const recent = now - this._changedAt(s) < WINDOW_MS || this.trialName(t) === s.name || OWN.test(s.name);        // an own one: at the first loss, however old
            s.lost = { at: now, name: s.name, fp: s.fp, recent, size: h.size.join(), car: this._car(), turn: this._turn(s), ages: 'put up ' + secs(now - s.putAt) + ' ago, recoloured ' + secs(now - s.lookAt) + ', map ' + (s.map ? 'in' : 'out') + ' ' + secs(now - s.mapAt) };
            // its layers would be sent again by themselves as the renderer comes back
            if (recent) { s.hold = { why: 'wait', kind: 'renderer', name: s.name, until: Infinity }; h.guardDown(); this._clock(); this._changed(); }
        });
    }
    /**
     * After a loss cluster-render closes every connection but the first app's in the moment the display is back, and lets the apps in one at a time
     * (both our engines are one app). Of a loss that was excused this is a part: once for each engine, only of the theme that was up then, and only
     * while nothing of ours has been on the glass since: a renderer that goes under a theme that is seen is no turn. One on trial has no excuse here either.
     */
    _turn(s) {
        const i = this.incident;
        if (!i || !i.free || i.turn[s.t] || i.was[s.t] !== s.name || this._gap(i) > TURN_MS || SIDES.some((x) => this._seen(this.side[x].h, i.at)) || this.trialName(s.t) === s.name || (s.t === 'panel' && this._ownTrial() === s.name)) return false;
        i.turn[s.t] = true;
        return true;
    }
    /** Has engine h's picture been on the glass for SEEN_MS since the loss at `at`? */
    _seen(h, at) { return !!h && isNum(h.shownAt) && h.shownAt > at && mono() - h.shownAt > SEEN_MS; }
    /** ... and is there again. Before the engine draws. */
    back(t) {
        this._safe('the renderer', () => {
            const s = this.side[t], h = s && s.h, now = mono();
            if (!h) return;
            const sig = this.sigOf(), was = this.sig, g = s.lost;
            s.lost = null;
            if (s.ask) { s.ask.until = now + ASK_MS; h.client.status(); this._clock(); }
            const o = this.side[t === 'panel' ? 'hud' : 'panel'];
            // the other engine hears of the same return: the version is looked at by both
            const moved = was !== null && sig !== was;
            if (!g) { if (!o.lost) this.sig = sig; return; }
            const alone = !!(o.h && o.h.client.ready && Math.abs(o.closedAt - g.at) > SAME_MS);
            const why = (g.turn ? 'its apps come back one at a time after the loss before' : null) || (!g.recent && g.car) || (moved ? 'another version of it' : h.size.join() !== g.size ? 'the display has another size' : null);
            if (!o.lost) this.sig = sig;
            const counts = !why && !alone;              // a cluster that restarts, and a renderer that dies, close them all
            if (counts) s.hits = s.hits.filter((x) => this._gap(x) < TWICE_MS).concat([{ at: now, up: this._uptime() }]);
            const bad = counts && (g.recent || s.hits.length > 1);
            s.look5 = now + SAME_MS;                    // is the display there at all? (_tick)
            this._say(bad ? 'warn' : 'info', 'the renderer went away and came back after ' + secs(now - g.at) + ': ' + t + ': ' + g.name + ' (' + (g.fp || 'own') + ') ' + g.ages + '; ' + (bad ? 'refused' : 'no verdict: ' + (why || (alone ? 'it closed this one alone' : 'the first time in ten minutes'))) + '; app ' + this.version);
            const tr = this.trial && this.trial.t === t ? this.trial : null, own = t === 'panel' && this._ownTrial() === g.name;
            if (s.hold && s.hold.why === 'wait') s.hold = null;
            if (bad) {
                s.hold = { why: 'lost', name: g.name, code: 'link', wall: Date.now(), other: false };
                this._refuse(t, g.name, g.fp, 'link');
                this._save();
            }
            if (tr) { this._over(); this.last = { t, name: tr.name, code: bad ? 'link' : 'left', at: Date.now() }; }
            if (!this.unsaved && bad) this._markOff(t);
            if (OWN.test(g.name) && bad) { this._safe('own', () => { h.guardDown(); h._ownBroke(g.name, 'link'); }); } else if (own) this._safe('own', () => h.ownDash.lost());
            if (bad) this._safe('taking down', () => h.guardDown());
            this._clock();
            this._changed();
        });
    }

    /** The car said that it switches: the loss a moment ago was its doing, when no engine ran then. */
    vehicle(t) {
        this._safe('the car', () => {
            const i = this.incident, s = this.side[t], now = mono();
            if (!i || !i.soft || !s || !s.h || !s.h.vstate.hold() || now > i.soft) return;
            i.soft = 0; i.firm = 0; i.free = true; this.soft = null;
            this.no = i.undo.no; this.ok = i.undo.ok; this.parts = i.undo.parts;
            SIDES.forEach((x) => { const h = this.side[x].hold; if (h && h.why === 'lost' && h.wall === i.wall) this.side[x].hold = { why: 'wait', kind: 'car', name: h.name, until: now + CAR_MS }; });
            if (this.last && this.last.code === 'lost') this.last.code = 'left';
            this._say('info', 'the car switched off a moment after that loss: no verdict');
            this._save();
            this._redraw();
        });
    }

    /** cluster-render's status, asked for as the app died with something just put up: a strike against us says what happened. */
    status(t, text) {
        this._safe('status', () => {
            const s = this.side[t];
            if (!s || !s.ask || !isFinite(s.ask.until)) return;
            const id = String((s.h.ctx.spec || {}).id || '').replace(/[^\w-]/g, '');
            this._asked(s, new RegExp('^loss guard: ' + id + '(:| quarantined)', 'm').test(String(text)));
        });
    }
    _asked(s, struck) {
        const a = s.ask, k = s.t + ':' + a.name, here = !!a.fp && this._here(k, a.fp);
        s.ask = null;
        const twice = !struck && !a.trial && !!a.fp && !here && !this._grace(k);        // one that lived here: the app's deaths say nothing against it
        // ... and the renderer says that the display stayed: up at once, also on the road; not twice in a row, or the app would die there on and on
        const now = a.trial || (here && struck === false && !a.again);
        if (now && !a.trial) s.died = a.name;
        if (struck || twice) {
            s.hold = { why: 'lost', name: a.name, code: struck ? 'lost' : 'died', wall: Date.now(), other: false };
            this._refuse(s.t, a.name, a.fp, struck ? 'lost' : 'died');
            if (struck) SIDES.forEach((x) => { const o = this.side[x]; if (x !== s.t && !(o.hold && o.hold.why === 'lost')) o.hold = { why: 'lost', name: null, code: 'lost', wall: Date.now(), other: true }; });
        } else if (s.hold && s.hold.why === 'wait') s.hold = now ? null : { why: 'wait', kind: 'died', name: a.name, until: 0, park: true };
        this._say(struck ? 'warn' : 'info', a.name + ' (' + s.t + '), as the app died: ' + (struck ? 'the display went away under it: refused' : twice ? 'the second time in ' + GRACE_MS / 86400000 + ' days: refused' : 'the renderer knows of no loss'));
        this._save();
        this._redraw();
    }

    /* ---------------- the trial ---------------- */

    /**
     * He picked `name` for the setting `key` (0.47.0: or a list of them, the one that shows now first) of display t on the page. -> { ok, trial } or { why }: 'moving', 'notP' (a first show, and
     * anything after a loss, only in P), 'held' (another app has the display), 'notready', 'shut' (cluster-render until the next ignition), 'full'
     * (no room for the mark), 'nomap' ("BMW + map" without the phone's map), 'refused' (code: it failed at once).
     */
    choose(t, key, name) {
        return this._safe('choose', () => {
            const s = this.side[t], h = s && s.h, need = this.need(t, name), away = this._parked();
            if (!h) return { why: 'notready' };
            if (!need && (!s.hold || s.hold.why === 'wait' || !away || name === 'off')) {
                if (this.trial && this.trial.t === t) this._left('another choice', h.ctx.settings.get([].concat(key)[0]) === name);
                this._set(t, key, name);
                // the choice was that already: nobody heard of a press
                if (!away && name !== 'off' && this.held(t)) { this._release(t); this._redraw(t); }
                return { ok: true, trial: false };
            }
            if (away) return { why: away };
            return this._start(t, key, name);
        }, { why: 'notready' });
    }
    /** A choice written by someone else (the kit's list, a switch on the page). In P that is a press. -> true: a trial began for it. */
    picked(t, key, v) {
        if (this.quiet) return false;
        return this._safe('picked', () => {
            const s = this.side[t], tr = this.trial;
            if (!s || !s.h) return false;
            if (tr && tr.t === t) this._left('another choice', false);
            if (this._parked() !== null || v === 'off' || (key === 'on' && v === false)) { this._changed(); return false; }
            this._release(t);
            if (KEYS.indexOf(key) < 0 || !this.need(t, v) || s.h._chosenName() !== v) return false;
            return !!this._start(t, null, v).ok;
        }, false);
    }
    _release(t) {
        const s = this.side[t], h = s.hold;
        if (!h || h.kind === 'renderer') return;
        s.hold = null; s.ask = null;
        if (h.why === 'lost') this._say('info', t + ': a press in P, themes may show again');
        if (h.why === 'lost' || h.park) this._save();
        this._changed();
    }
    /** fn writes theme keys that change nothing on the display now: the engines draw nothing anew. */
    quietly(fn) { const was = this.quiet; this.quiet = true; try { fn(); } finally { this.quiet = was; } }
    _set(t, key, name) {
        const st = this.side[t].h.ctx.settings, put = (k) => { if (st.get(k) !== name) st.set(k, name); }, keys = [].concat(key);
        put(keys[0]);
        this.quietly(() => keys.slice(1).forEach(put));         // 0.47.0: the same theme for the other drive modes: nothing shown changes
        if (name !== 'off' && name !== 'same' && st.get('on') === false) st.set('on', true);
    }
    _start(t, key, name) {
        const s = this.side[t], h = s.h, fp = this._load(t, name).fp;
        if (h.client.quarantined) return { why: 'shut' };
        const away = h.ownHeld();
        if (away) return { why: away };
        const was = this.trial, own = this._ownTrial();
        if (was) this._left('another trial', was.t !== t);
        if (own) this.side.panel.h.ownDash.aside(t !== 'panel');
        if (this._markOn(t, { name, fp, trial: true })) { if ((was && was.t === t) || (own && t === 'panel')) this._redraw(t); return { why: 'full' }; }
        this._release(t);
        const tr = this.trial = { t, key, name, fp, at: mono(), up: 0, dark: 0, demo: false, plate: null };
        this._say('info', 'a trial begins: ' + name + ' (' + t + ', ' + fp + ')' + (key ? ', for ' + key : ''));
        h.ownAgain();
        if (this.trial !== tr) return { why: 'refused', code: (this.no[t + ':' + name] || {}).code || 'draw' };
        if (h.activeName !== name) { this._left('not drawn', true); return { why: name === 'stockmap' ? 'nomap' : 'notready' }; }
        UserDash.show(h, tr, this.log, () => this.trial === tr);
        this._clock();
        this._changed();
        return { ok: true, trial: true };
    }
    /** The trial's shows end while the theme is still up; then there is no trial. */
    _over() {
        const tr = this.trial;
        if (!tr) return;
        UserDash.hide(this.side[tr.t].h, tr, this.log);
        if (this.trial === tr) this.trial = null;
        this._clock();
    }
    /** Over without a verdict. rebuild: what was chosen before is drawn again (not when a new choice does it). */
    _left(why, rebuild) {
        const tr = this.trial;
        if (!tr) return;
        this._over();
        this._markOff(tr.t);
        this.last = { t: tr.t, name: tr.name, code: 'left', at: Date.now(), lever: this._parked() !== null };
        this._say('info', 'the trial of ' + tr.name + ' ends without a verdict at ' + Math.round(tr.up / 1000) + ' s: ' + why);
        if (rebuild) this._redraw(tr.t); else this._changed();
    }
    /** «Вернуть» on the page. */
    putBack() { if (this.trial) this._left('turned down', true); }
    /** The trial of an own dashboard begins on the cluster (user_dash.js): one trial at a time, or nobody could tell which of them did it. */
    aside() { if (this.trial) this._left('another trial', this.trial.t !== 'panel'); }
    /** Theme `name` could not be drawn (hud.js has taken its layers down). -> true: that was its trial, what was before is due again. */
    broke(t, name, code) {
        const tr = this.trial;
        if (!tr || tr.t !== t || tr.name !== name) return false;
        this._safe('broke', () => {
            this._over();
            this._refuse(t, name, tr.fp, code === 'throw' ? 'throw' : 'draw');
            this.last = { t, name, code: this.no[t + ':' + name].code, at: Date.now() };
            this._say('warn', 'the trial of ' + name + ' (' + t + ') failed: ' + this.last.code);
            if (!this._save()) this._markOff(t);
            this._changed();
        });
        return true;
    }
    _pass() {
        const tr = this.trial, k = tr.t + ':' + tr.name, s = this.side[tr.t];
        this._over();
        this._lives(s, tr.name, tr.fp);
        if (this.no[k] && !(this.parts[k] && this.parts[k].fp === tr.fp)) this.parts[k] = { fp: tr.fp };       // what it once ran with is no word any more
        delete this.no[k];
        this._save();
        this._markOff(tr.t);
        this._say('info', 'the trial of ' + tr.name + ' (' + tr.t + ', ' + tr.fp + ') is passed');
        this.last = { t: tr.t, name: tr.name, code: null, at: Date.now(), drive: tr.demo };
        this.quiet = true;
        try { if (tr.key) this._set(tr.t, tr.key, tr.name); } finally { this.quiet = false; }
        this._safe('passed', () => s.h.guardPassed());
        this._changed();
    }
    _lives(s, name, fp) {
        const k = s.t + ':' + name;
        s.lived.add(name + fp);
        const news = !this.ok[k] || this.ok[k].fp !== fp;
        this.ok[k] = { fp, app: this.version, at: Date.now() };
        return news;
    }

    /* ---------------- the clock ---------------- */

    _clock() {
        const ms = this.closing || !SIDES.some((t) => this.side[t].h) ? 0 : this.trial || SIDES.some((t) => this.side[t].hold && this.side[t].hold.why === 'wait') ? TICK_MS : WATCH_MS;
        if (ms === this.every) return;
        this.every = ms;
        clearInterval(this.timer); this.timer = null;
        if (!ms) return;
        this.timer = setInterval(() => this._safe('tick', () => this._tick()), ms);
        if (this.timer.unref) this.timer.unref();
    }
    _tick() {
        const now = mono();
        if (this.trial) this._trialTick(now);
        const i = this.incident;
        if (i && i.firm && now > i.firm) { i.firm = 0; this.soft = null; this._save(); }
        if (i && i.soft && now > i.soft) { i.soft = 0; i.undo.own.forEach((id) => this._safe('own', () => this.side.panel.h._ownBroke(id, 'link'))); this._changed(); }
        if (this.unsaved && now - this.triedAt > RETRY_MS && !this._save()) {
            SIDES.forEach((t) => {
                const s = this.side[t], m = this.marks[t];
                if (m && (this.no[t + ':' + m.name] || s.name !== m.name)) this._markOff(t);
                // up since the card was full, and its mark never got there
                else if (!m && s.name && s.fp && !s.lived.has(s.name + s.fp)) this._markOn(t, { name: s.name, fp: s.fp, trial: false, again: s.died === s.name });
            });
            // drawn anew only where something else may be up now ('full' is over): taking the same theme down and up again is a blink on the road
            SIDES.filter((t) => this.side[t].h && this._safe('what is due', () => this.side[t].h.guardDue(), true)).forEach((t) => this._redraw(t));
            this._changed();
        }
        SIDES.forEach((t) => {
            const s = this.side[t], h = s.h;
            if (!h) return;
            this._look(s, now);
            if (s.ask && now >= s.ask.until) this._asked(s, null);              // it did not say
            // the renderer is back and the display is not: the cluster went, and took the renderer along
            if (s.look5 && now >= s.look5) { s.look5 = 0; if (h.client.ready && h.targetState && h.targetState.state === 'unavailable') this._loss(t, 'the display went away with the renderer', false); }
            const w = s.hold;
            if (w && w.why === 'wait' && now >= w.until && !h.vstate.hold() && !(w.park && this._parked() !== null)) {
                s.hold = null;
                if (w.park) this._save();
                this._say('info', t + ': ' + (w.name || 'the theme') + ' may show again');
                this._redraw(t);
                return;
            }
            // it lives here once it was on the glass for LIVED_MS without being made anew
            const step = Math.min(WATCH_MS, now - s.glassAt), on = !!s.name && h.guardShown();
            s.glassAt = now;
            this._join(s, on ? step : 0);
            if (!on || !s.fp || this.trialName(t) || s.lived.has(s.name + s.fp)) return;
            s.glass += step;
            if (s.glass < LIVED_MS) return;
            const news = this._lives(s, s.name, s.fp);
            if ((!news || !this._save()) && !s.marked) this._markOff(t);
        });
    }
    /** What is left of the trial, ms: TRIAL_MS on the glass, WITH_MS of them with what joined. */
    _rest() { const tr = this.trial, j = this.side[tr.t].joined; return Math.max.apply(null, [0, TRIAL_MS - tr.up].concat(Object.keys(j).map((x) => WITH_MS - j[x]))); }
    _trialTick(now) {
        const tr = this.trial, h = this.side[tr.t].h, step = Math.min(WATCH_MS, now - tr.at), away = this._parked();
        tr.at = now;
        if (this.side[tr.t].lost) {                                             // the renderer is away: its return decides
            tr.dark += step;
            return tr.dark >= UNSEEN_MS ? this._left('the renderer did not come back', true) : undefined;
        }
        if (away) return this._left('the car is not in P any more', true);
        if (h.activeName !== tr.name || h.ownHeld() === 'held') return this._left('the display is not ours', true);
        UserDash.keep(h, tr, this.log, () => this.trial === tr, this._rest());      // the drive a BMW message stopped
        if (this.trial !== tr) return undefined;                                // the theme failed as the drive began
        if (h.guardShown()) { tr.up += step; tr.dark = 0; if (this._rest() <= 0) this._pass(); return undefined; }
        tr.dark += step;
        return tr.dark >= UNSEEN_MS ? this._left('it could not be seen', true) : undefined;
    }

    /* ---------------- what the page shows (page_guard.js) ---------------- */

    /**
     * { panel, hud, trial, last }. A display: { held: null | { name, code, other, at } (after a loss), waits: a wait that ends by itself, theme: the
     * one chosen that may not go up, need, nomap: the theme that is up has a window for the phone's map and never was up with it here, bare: and
     * the map is there and kept out, stand: ms in P until the map is the theme's for good, null when there is nothing to stand for }. code 'car':
     * the car was switching, the theme is held and not refused. trial: { t, name, key, left, demo: a drive runs, over: it
     * ran and is over, dark: the display does not show it now, the seconds stand, mapIn: ms until the phone's map comes in, 0: it
     * is in and tried too, null: there is none to come }.
     */
    view() {
        const out = { trial: null, last: this.last }, tr = this.trial;
        SIDES.forEach((t) => {
            const s = this.side[t], h = s.h, w = s.hold, chosen = h ? this._safe('chosen', () => h._chosenName(), null) : null, need = chosen && !tr ? this.need(t, chosen) : null;
            const up = !w && h && s.name === h.activeName ? s.name : null, map = up && !this._had(s, 'map') ? this._safe('its map', () => h.guardMap(up), null) : null;
            const stand = !tr && (map === true || s.joined.map !== undefined) ? Math.max(0, s.open ? 0 : BARE_MS - s.still) + LIVED_MS - (s.stood.map || 0) : null;
            out[t] = { held: w && w.why === 'lost' ? { name: w.name, code: w.code, other: !!w.other, at: w.wall } : null, waits: !!w && w.why === 'wait', theme: need ? chosen : null, need, nomap: map !== null, bare: map === true && !s.open, stand };
        });
        if (tr) {
            const s = this.side[tr.t], map = s.name === tr.name && !this._had(s, 'map') ? this._safe('its map', () => s.h.guardMap(tr.name), null) : null;
            out.trial = { t: tr.t, name: tr.name, key: tr.key, left: this._rest(), demo: tr.demo && s.h.demoPlaying(), over: UserDash.driveOver(s.h, tr), dark: UserDash.unseen(tr), mapIn: s.joined.map !== undefined ? 0 : map === true ? Math.max(0, BARE_MS - s.still) : null };
        }
        return out;
    }
    refusal(t, name) { return this.no[t + ':' + name] || null; }
    parked() { return this._parked(); }
    seen() { if (this.last && !this.last.seen) { this.last.seen = true; this._changed(); } }

    onChange(fn) { this.fns.push(fn); return () => { const i = this.fns.indexOf(fn); if (i >= 0) this.fns.splice(i, 1); }; }
    _changed() { this.fns.forEach((fn) => { try { fn(); } catch (e) { this._once('change', 'warn', 'a listener: ' + (e && e.message || e)); } }); }

    /** The process ends: a clean end is no death under a theme. */
    stop(code) {
        this.closing = true;
        this._clock();
        if (!code && !this.unsaved) SIDES.forEach((t) => this._markOff(t));
    }
}

ThemeGuard.TRIAL_MS = TRIAL_MS;
ThemeGuard.LIVED_MS = LIVED_MS;
ThemeGuard.CLOSE_MS = CLOSE_MS;
ThemeGuard.SOFT_MS = SOFT_MS;
ThemeGuard.SIDES = SIDES;
module.exports = ThemeGuard;
