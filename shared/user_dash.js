'use strict';
/**
 * user_dash.js - the owner's own dashboards in the car (0.40.0): the files on the card, which of them may be drawn, and the
 * trial a new one goes through before it counts as good. Drawn on the owner's own server (the site's «Приборы»), fetched by
 * dash_job.js, drawn by the cluster's engine (hud.js) like a theme, chosen on the page (page_dash.js). The format itself,
 * its checker and its compiler are shared/dash/ (docs/DASH_FORMAT.md), the same files on the site and on the server.
 *
 *   const ud = new UserDash({ dataDir, version, log });   ud.open();     // before the engines are made: reads the card
 *   ud.attach(hud);                                                      // the cluster's engine, made with { ownDash: ud }
 *   process.on('exit', (code) => ud.stop(code));
 *
 *   for the engine   has(id) -> a good file is there; load(id) -> { layout }, throws; title(id); trialId() -> the one on trial, drawn
 *                    instead of the choice; broke(id, code, why): it could not be drawn, or the renderer went away under it;
 *                    lost(): the renderer went away under a trial as the car switched on or off; same(id): what is drawn is what load(id)
 *                    would give; picked(key): a theme was picked elsewhere; aside(rebuild): a built-in theme's trial begins (theme_guard.js); quiet:
 *                    a choice being written by us, not to be drawn anew
 *   for the page     view(); choose(key, id); again(id, key); back(); seen(); picture(id); onChange(fn)
 *   for the job      offer(list) -> the ones to fetch; take(item, body) -> null | a code; report() -> { h, e }; told(e)
 *
 * What a file goes through:
 *
 *   fetched   the sums were the job's to look at; here it is read, checked and compiled, all three (shared/dash). One that fails is
 *             never stored: its sum and the reason are remembered, so it is not fetched again and the site can say why
 *   new       <id>.new.json. Nothing draws it by itself. Chosen for the first time, parked, it gets a trial
 *   trial     60 s on the real cluster, counted only while it can be seen there (hud.js ownShown): the demo drive with a warning in the plate, or, when it is a newer version of the dashboard that is
 *             chosen anyway, the car's own data. Only with the lever in P: it ends as the lever leaves it, like a built-in theme's. The choice itself
 *             is not touched until the trial is passed, so whatever goes wrong (a fault, the app dying, «Вернуть») the theme from before is
 *             simply there again
 *   good      <id>.good.json: passed. From then on it is a theme like the others: also while driving, also by drive mode. Good as it was drawn
 *             then: state.json keeps a sum of its shaders, and an app that draws them otherwise makes it new again (_aged)
 *   refused   its sum is in state.json and no byte of it is drawn again, unless he presses «Попробовать ещё» while parked
 *
 * A trial is failed by: a throw while it is built or painted, a layer cluster-render can't draw, and one loss of the renderer.
 * One, not two: the renderer shuts an app out until the next ignition at the second loss in ten minutes, and the cluster is dark
 * for 8 to 60 s each time. A good one that is up at a loss is refused in the same way (hud.js _ownLost says when a loss
 * does not count: the car switching off or just on). The file stays, so one press and a trial bring it back.
 *
 * .loading is the breaker for the worst case, the app dying under a dashboard: { id, sha } written and synced before its first draw. Found
 * at the start, that file is refused, before anything is drawn: two crashes in a row and the car removes the app. It goes 10 s
 * after the first draw of a good one, and at the end of a trial (not after 10 s of it: a newer version's trial starts by itself, so
 * a crash at its 30th second would come again at the next start). A clean exit removes it, an exit after an uncaught error does not.
 * Without room for it on the card there is no trial («нет места»); a good one is drawn all the same.
 *
 * .checking is the same for the checker, which reads a file before anything else does: a file's sum lies there while this version of the
 * app looks at it for the first time (take(), or the first look after an update). Should the app die of it, the next start refuses it unread.
 *
 * The files: <data>/dash/<id>.good.json, <id>.new.json, state.json, .loading, .checking; at most 12 dashboards. Never in panel/layouts/: a file there is
 * a developer's override and is trusted. The names of the files are the truth, state.json knows the sums, the refusals and the
 * reasons. Each is written beside and renamed over, state.json before the file it speaks of, so after a power cut a file whose sum
 * nobody knows is a damaged one; with state.json itself gone or torn the files are taken for what their names say, checked
 * again. A `good` whose bytes no longer pass (a newer app may check more) is not drawn either.
 *
 * Log lines: 'dash: ' and an event, counts and codes; never a dashboard's name or a word of it. Nothing here throws to a caller but load(),
 * whose throw is the engine's way to know. Plain Node 8 (the car's 8.16.2).
 */
const Steady = require('./steady');
const crypto = require('crypto');
const path = require('path');
const Atomic = require('./atomic');
const AlertsDemo = require('./alerts_demo');
const DemoShow = require('./demo_script');
const Core = require('./dash/index');
const FxParts = require('./fx_parts');

const MAX = 12;                       // dashboards in the car (server/DASH.md)
const BYTES = 65536;                  // of one file
const TRIAL_MS = 60000;               // «Проба: 60 секунд»
const MARK_MS = 10000;                // .loading of a good one goes this long after its first draw
const TICK_MS = 250;                  // the trial's own clock
const STEP_MS = 1000;                 // the most one tick adds to it: a clock that stood says nothing of what was on the glass
const KEEP_MS = 8000;                 // less of a trial left than this: its demo drive does not go on
const GOES_ON = /^(a real BMW|the end$)/;      // demo_script.js `last`: what a drive goes on after
const DARK_MS = 1000;                 // unseen for this long: the page says so
const UNSEEN_MS = 60000;              // a trial that could not be seen for this long in all is over
const WATCH_MS = 1000;                // looking for a stop: a deleted one leaves, a newer version of the chosen one gets its trial
const ID = /^u_[a-z0-9]{6}$/, SHA = /^[0-9a-f]{64}$/;
const FILE = /^(u_[a-z0-9]{6})\.(good|new)\.json$/;
const BADS = 4;                       // refusals remembered of one dashboard
const KEYS = ['hudLayout', 'inComfort', 'inSport', 'inSportInd', 'inEco', 'inHybrid', 'inElectric'];
const keysOk = (l) => l.length > 0 && l.every((k) => KEYS.indexOf(k) >= 0);
// the refusals that say nothing against the file for ever: what drew it may have been at fault, so he may try again
const RETRY = { link: true, died: true, throw: true, draw: true };
// the checker's costs (shared/dash/cost.js); its other codes are 'check' for the site and the page
const HEAVY = ['layers', 'area', 'shader', 'moving', 'pixels', 'fonts', 'flow', 'big', 'elements', 'texts', 'bytes'];
// the warnings the plate shows in a trial's demo drive: BMW's demo's own (alerts_demo.js), an amber and a red one
const PLATE = [['ccAmber', 9000, 14000], ['car', 21000, 26000]];

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const isInt = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const mono = () => { const t = process.hrtime(); return t[0] * 1000 + t[1] / 1e6; };
const shaOf = (b) => crypto.createHash('sha256').update(b).digest('hex');
const nameOf = (v) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029\ud800-\udfff]/g, '').slice(0, 24) : '');

/** One word for what the checker found: the one the site and the page have a line for. */
function codeOf(errors) {
    const codes = (Array.isArray(errors) ? errors : []).map((e) => String(e && e.code));
    if (codes.indexOf('v') >= 0) return 'v';
    if (codes.indexOf('need') >= 0) return 'need';
    if (codes.indexOf('format') >= 0) return 'format';
    if (codes.length && codes.every((c) => HEAVY.indexOf(c) >= 0)) return codes[0];
    return 'check';
}

class UserDash {
    /** o: { dataDir (the app's), version (the app's), log, fs (tests), core (tests: shared/dash's stand-in) } */
    constructor(o) {
        o = o || {};
        this.dir = path.join(o.dataDir || '.', 'dash');
        this.version = String(o.version || '');
        this.log = o.log || null;
        this.fs = o.fs || require('fs');
        this.core = o.core || Core;
        this.hud = null;
        // id -> { id, good, fresh, bads, sums, skip, seen, gone, coming }. good, fresh: null or { id, sha, rev, name, body, proof (null: not
        // looked at in this run; else { code }, null when it may be drawn) }; bads: the refusals, the newest last { sha, rev, code,
        // name, app, told }; sums: [sha, rev, name, app, drawn] of the files we wrote, app: the version that has checked it to the end, drawn: the sum
        // of the shaders it passed its trial with ('': none, or before 0.45.1); skip: the sum he turned down with «Вернуть»; seen: the sum
        // he has seen in the list; coming: files on their way to the card
        this.items = new Map();
        this.noroom = new Map();         // id -> rev: fetched, and the card had no room for it
        this.checked = null;             // Date.now() of the server's last answer (dash_job.js), kept over restarts
        this.full = false;               // the card had no room at the last try
        this.trial = null;               // { id, file, key, auto, at (mono ms of its last tick), up and dark (ms on the glass and not), demo, plate }
        this.shaken = new Set();         // the sums under which the renderer went away without a verdict: no trial by itself in this run
        this.dead = null;                // the sum the last run died of while checking it
        this.quiet = false;
        this.leaving = false;
        this.drawnSha = null;            // the bytes the engine drew last
        this.drawnFp = '';               // ... and those with their shaders (theme_guard.js: what it was up with)
        this.lived = new Set();          // the sums that were up for MARK_MS in this run
        this.mark = null;                // the sum .loading names now
        this.markT = null;
        this.timer = null;
        this.io = Promise.resolve();     // the writes, one after another
        this.saves = 0;
        this.fns = [];
        this.said = {};
        this.last = null;                // what the last trial came to: { id, name, code (null: passed), at, seen }
        this.closed = false;
    }

    /* ---------------- the card ---------------- */

    _say(level, text) { try { if (this.log) (this.log[level] || this.log.info).call(this.log, 'dash: ' + text); } catch (e) { /* a log never stops anything */ } }
    /** A line once per run and per change of what it says. */
    _once(key, level, text) { if (this.said[key] === text) return; this.said[key] = text; this._say(level, text); }
    _path(id, kind) { return path.join(this.dir, id + '.' + kind + '.json'); }

    /**
     * Read the card, before anything is drawn: at most 24 small files, at once. Whatever lies there, it does not throw. The folder is not
     * made here: without a dashboard there is nothing on the card and no timer.
     */
    open() {
        try { this._open(); } catch (e) { this._say('error', 'the folder could not be read (' + (e && e.code || e && e.message) + '): no own dashboards in this run'); this.items.clear(); }
        this._clock();
    }
    _open() {
        let names = [];
        try { names = this.fs.readdirSync(this.dir).map(String); } catch (e) { if (e.code !== 'ENOENT') this._say('warn', 'the folder: ' + (e.code || e.message)); return; }
        names.filter((n) => Atomic.TMP_SIBLING_RE.test(n)).forEach((n) => this._unlink(path.join(this.dir, n)));     // a write cut short
        const halt = this._readMark('.checking');
        this.dead = halt && halt.sha;
        const st = this._readState();
        const read = (id, kind) => {
            const file = this._path(id, kind);
            let body;
            try {
                if (this.fs.statSync(file).size > BYTES) throw new Error('its size');
                body = this.fs.readFileSync(file);
            } catch (e) { this._say('warn', 'a file is not read: ' + (e.code || e.message)); if (!e.code) this._unlink(file); return null; }
            const sha = shaOf(body), known = st && st.items[id];
            const sum = known ? known.sums.find((x) => x[0] === sha) : null;
            if (known && !sum) { this._say('warn', 'a file is damaged, dropped'); this._unlink(file); return null; }
            const f = { id, sha, rev: sum ? sum[1] : 0, name: sum ? sum[2] : '', body, proof: null };
            if (!sum) this._proof(f);              // state.json is gone: its number and name from the file itself
            return f;
        };
        const ids = [];
        names.forEach((n) => { const m = FILE.exec(n); if (m && ids.indexOf(m[1]) < 0) ids.push(m[1]); });
        if (st) Object.keys(st.items).forEach((id) => { if (ids.indexOf(id) < 0) ids.push(id); });
        const known = (id) => (st && st.items[id] ? 0 : 1);
        ids.sort((a, b) => known(a) - known(b) || (a < b ? -1 : 1));
        ids.slice(0, MAX * 2).forEach((id) => {
            const k = st && st.items[id];
            // what a checker said may be otherwise with another version of the app
            const it = this._item(id, k ? { bads: k.bads.filter((b) => RETRY[b.code] || b.app === this.version), sums: k.sums, skip: k.skip, seen: k.seen, gone: k.gone } : null);
            if (names.indexOf(id + '.good.json') >= 0) it.good = read(id, 'good');
            if (names.indexOf(id + '.new.json') >= 0) it.fresh = read(id, 'new');
            // the trial was passed and the power went before the rename: the same bytes as `new`, a trial more does no harm
            if (it.good && it.fresh && it.good.sha === it.fresh.sha) { this._unlink(this._path(id, 'new')); it.fresh = null; }
            // state.json was gone: the sums of what lies here, or the next start would take these files for damaged ones
            [it.good, it.fresh].forEach((f) => { if (f && !it.sums.some((x) => x[0] === f.sha)) it.sums = it.sums.concat([[f.sha, f.rev, f.name, f.proof && !f.proof.code ? this.version : '', '']]); });
            if (it.good || it.fresh || it.bads.length) this.items.set(id, it);
        });
        if (st) this.checked = st.checked;
        this._halted(halt);
        this._died();
        const n = this._count();
        if (this.items.size) this._say('info', n.good + ' good, ' + n.fresh + ' new, ' + n.bad + ' refused' + (st ? '' : ', state.json gone or torn: the files checked again'));
    }

    _item(id, o) { return Object.assign({ id, good: null, fresh: null, bads: [], sums: [], skip: null, seen: null, gone: false, coming: 0 }, o); }

    /** What a mark on the card says: { id, sha, rev, name }, null when there is none; {} when it can't be read. */
    _readMark(name) {
        let m = null;
        try { m = JSON.parse(this.fs.readFileSync(path.join(this.dir, name), 'utf8').slice(0, 1000)); } catch (e) { if (e.code === 'ENOENT') return null; }
        return isObj(m) && ID.test(String(m.id)) && SHA.test(String(m.sha)) ? { id: m.id, sha: m.sha, rev: isInt(m.rev, 0, 999) ? m.rev : 0, name: nameOf(m.name) } : {};
    }
    /** .checking left by a run that died of a file while it was checked: refused, whether the file got onto the card or not. */
    _halted(m) {
        if (!m) return;
        if (m.id && (this.items.has(m.id) || this.items.size < MAX)) {
            const it = this.items.get(m.id) || this._item(m.id);
            this.items.set(m.id, it);
            if (!this._refused(it, m)) {
                this._say('error', 'the app died while a file was checked: refused');
                this._bad(it, m, 'died');
            }
            if (this._saveSync()) return;
        }
        this._unlink(path.join(this.dir, '.checking'));
    }

    /** .loading left by a run that died under a dashboard: that file is refused, on the card before anything is drawn. */
    _died() {
        const file = path.join(this.dir, '.loading'), m = this._readMark('.loading');
        if (!m) return;
        if (m.id) {
            const it = this.items.get(m.id);
            const f = it && [it.fresh, it.good].find((x) => x && x.sha === m.sha);
            if (f) {
                this._say('error', 'the app died under a dashboard: not drawn again');
                this._bad(it, f, 'died');
                this.last = { id: it.id, name: f.name, code: 'died', at: Steady.now() };
                // the refusal first, then the mark: cut in between, it is refused once more
                if (this._saveSync()) return;
            }
        }
        this._unlink(file);
    }

    _readState() {
        let o = null;
        try {
            const file = path.join(this.dir, 'state.json');
            if (this.fs.statSync(file).size > BYTES) return null;
            o = JSON.parse(this.fs.readFileSync(file, 'utf8'));
        } catch (e) { return null; }
        if (!isObj(o) || o.v !== 1 || !isObj(o.items)) return null;
        const st = { checked: isInt(o.checked, 1, 1e15) ? o.checked : null, items: {} };
        const sha = (v) => (typeof v === 'string' && SHA.test(v) ? v : null);
        Object.keys(o.items).slice(0, MAX * 2).forEach((id) => {
            const k = o.items[id];
            if (!ID.test(id) || !isObj(k)) return;
            const bads = (Array.isArray(k.bads) ? k.bads : []).filter((b) => isObj(b) && sha(b.sha) && typeof b.code === 'string' && /^[a-z0-9_-]{1,32}$/.test(b.code)).slice(-BADS)
                .map((b) => ({ sha: b.sha, rev: isInt(b.rev, 0, 999) ? b.rev : 0, code: b.code, name: nameOf(b.name), app: String(b.app || '').slice(0, 24), told: b.told === true }));
            st.items[id] = {
                sums: (Array.isArray(k.sums) ? k.sums : []).filter((x) => Array.isArray(x) && sha(x[0])).slice(-4).map((x) => [x[0], isInt(x[1], 0, 999) ? x[1] : 0, nameOf(x[2]), String(x[3] || '').slice(0, 24), String(x[4] || '').slice(0, 12)]),
                bads, skip: sha(k.skip), seen: sha(k.seen), gone: k.gone === true,
            };
        });
        return st;
    }
    _stateText() {
        const items = {};
        this.items.forEach((it) => { items[it.id] = { sums: it.sums, bads: it.bads, skip: it.skip, seen: it.seen, gone: it.gone }; });
        return JSON.stringify({ v: 1, checked: this.checked, items }) + '\n';
    }
    _opts() { return { fs: this.fs, mode: 0o600 }; }
    _dir() {
        try { this.fs.mkdirSync(this.dir, 0o700); } catch (e) { if (e.code !== 'EEXIST') return e; }
        return null;
    }
    _saveSync() { return this._dir() || Atomic.writeFileAtomicSync(path.join(this.dir, 'state.json'), this._stateText(), this._opts()); }
    /** state.json with everything as it is when its turn comes; -> Promise of null or the error. */
    _save() {
        return this._write(() => this._dir() || Atomic.writeFileAtomic(path.join(this.dir, 'state.json'), this._stateText(), this._opts()))
            .then((err) => { if (err) this._once('state', 'warn', 'state.json not saved: ' + (err.code || err.message)); else delete this.said.state; return err; });
    }
    /** One write after the ones before it; fn -> the error or null, or a Promise of it. Never rejects. */
    _write(fn) {
        const run = () => { try { return Promise.resolve(fn()).then((e) => e || null, (e) => e); } catch (e) { return Promise.resolve(e); } };
        const p = this.io.then(run, run);
        this.io = p;
        return p;
    }
    _unlink(file) {
        try { this.fs.unlinkSync(file); return null; } catch (e) { return e && e.code === 'ENOENT' ? null : e; }
    }

    /* ---------------- .loading ---------------- */

    /** On the card, synced, before the first draw. -> null or the error. */
    _markOn(id, sha) {
        clearTimeout(this.markT); this.markT = null;
        if (this.mark === sha) return null;
        const err = this._dir() || Atomic.writeFileAtomicSync(path.join(this.dir, '.loading'), JSON.stringify({ v: 1, id, sha }), this._opts());
        if (!err) this.mark = sha;
        else this._once('mark', 'warn', 'no mark on the card before a first draw: ' + (err.code || err.message));
        return err;
    }
    _markOff() {
        clearTimeout(this.markT); this.markT = null;
        if (!this.mark) return;
        const err = this._unlink(path.join(this.dir, '.loading'));
        if (err) this._once('unmark', 'warn', 'the mark stays on the card: ' + (err.code || err.message));
        this.mark = null;
    }

    /* ---------------- what the engine asks (hud.js ctx.ownDash) ---------------- */

    attach(hud) { this.hud = hud || null; }

    /** f may be drawn: read, checked and compiled once in this run. The first time for this version of the app its sum is on the card
     *  meanwhile (.checking); a card that takes nothing is no reason not to look. */
    _proof(f) {
        if (f.proof) return f.proof.code;
        if (this.dead === f.sha) { f.proof = { code: 'died' }; return 'died'; }
        const it = this.items.get(f.id), sum = it && it.sums.find((x) => x[0] === f.sha), known = !!sum && sum[3] === this.version;
        const mark = path.join(this.dir, '.checking');
        const marked = !known && !this._dir() && !Atomic.writeFileAtomicSync(mark, JSON.stringify({ v: 1, id: f.id, sha: f.sha, rev: f.rev, name: f.name }), this._opts());
        let code = null;
        try {
            const p = this.core.parse(f.body.toString('utf8'));
            if (p.bad) code = p.bad.code === 'bytes' ? 'bytes' : 'json';
            else {
                const c = this.core.check(p.doc);
                if (!c.ok) code = codeOf(c.errors);
                else if (p.doc.id !== f.id) code = 'check';           // another dashboard's file under this one's name
                else {
                    const ws = this.core.compile(p.doc).layout.widgets;
                    f.drawn = shaOf(FxParts.drawn(ws)).slice(0, 12);
                    f.rim = ws.some((w) => w.type === 'rim');
                    f.rev = p.doc.rev; f.name = nameOf(p.doc.name);
                }
                if (code && typeof p.doc.name === 'string') f.name = nameOf(p.doc.name);
            }
        } catch (e) { code = 'checker'; this._once('checker', 'error', 'the checker threw: ' + (e && e.stack || e)); }
        if (marked) this._unlink(mark);
        if (sum && !code && !known) { sum[3] = this.version; this._save(); }
        f.proof = { code };
        return code;
    }
    /**
     * A good file passed its trial with other shaders than this app draws it with: it is new again, on the road the default theme shows, and its
     * trial comes by itself at the first stop in P, as a newer version's does. Up to 0.45.0 nobody wrote down what a trial had: all shaders an own
     * dashboard has are the same since, but the map's frame. -> true: it was one.
     */
    _aged(it) {
        const f = it.good, s = f && it.sums.find((x) => x[0] === f.sha), was = s && s[4];
        if (!f || !f.proof || f.proof.code || was === f.drawn) return false;
        if (!was && !f.rim) { if (s) { s[4] = f.drawn; this._save(); } return false; }
        this._say('info', 'a good one is drawn otherwise by this version of the app: its trial again');
        f.redrawn = true;
        it.good = null;
        if (!it.fresh || this._refused(it, it.fresh)) it.fresh = f;
        this._changed();
        return true;
    }
    /** The refusal of file f, or null. */
    _refused(it, f) { return (f && it.bads.find((b) => b.sha === f.sha)) || null; }
    /** The newest file that may be drawn (good or new), or null; and the newest version's refusal, when it is newer than that, or null
     *  (not the latest one: a version before may be refused after it, and the site asks about the one it sent). */
    _best(it) { return [it.good, it.fresh].filter((f) => f && !this._refused(it, f)).sort((a, b) => b.rev - a.rev)[0] || null; }
    _lastBad(it) { const b = it.bads.reduce((a, x) => (!a || x.rev >= a.rev ? x : a), null), f = this._best(it); return b && (!f || b.rev >= f.rev) ? b : null; }

    has(id) {
        const it = this.items.get(id);
        if (!it || !it.good || this._refused(it, it.good)) return false;
        const code = this._proof(it.good);
        if (!code) return !this._aged(it);
        // a good one this version of the app does not take any more
        this._bad(it, it.good, code);
        this._save();
        this._changed();
        return false;
    }
    trialId() { return this.trial ? this.trial.id : null; }
    title(id) {
        if (this.trial && this.trial.id === id) return this.trial.file.name;
        const it = this.items.get(id);
        return it ? this._title(it) : '';
    }
    _title(it) { const f = this._best(it) || it.good || it.fresh, b = this._lastBad(it); return (f && f.name) || (b && b.name) || ''; }

    load(id) {
        const t = this.trial && this.trial.id === id ? this.trial : null;
        const it = this.items.get(id), f = t ? t.file : it && it.good;
        if (!f || (!t && !this.has(id))) throw new Error('no good file');
        const code = this._proof(f);
        if (code) throw Object.assign(new Error('refused: ' + code), { dash: code });
        const p = this.core.parse(f.body.toString('utf8'));
        if (p.bad || p.doc.id !== id) throw Object.assign(new Error('not its file'), { dash: 'check' });
        const layout = this.core.compile(p.doc).layout;
        // the first draw of a good one in this run: the breaker (a trial's own is on the card already)
        if (!t && !this.lived.has(f.sha) && !this._markOn(id, f.sha)) {
            this.markT = setTimeout(() => { this.lived.add(f.sha); this._markOff(); }, MARK_MS);
            if (this.markT.unref) this.markT.unref();
        }
        this.drawnSha = f.sha;
        this.drawnFp = f.sha.slice(0, 8) + String(f.drawn || '').slice(0, 8);
        return { layout };
    }
    /** What is up is what load(id) would give now: a choice that names it needs no new layers. */
    same(id) {
        if (this.trial) return this.trial.id === id && this.drawnSha === this.trial.file.sha;
        const it = this.items.get(id);
        return !!(it && it.good && it.good.sha === this.drawnSha);
    }

    /**
     * It could not be drawn (the engine has taken its layers down): 'throw' (building or painting it), 'draw' (cluster-render can't draw
     * a part), 'link' (the renderer went away under it), or load()'s own code. Refused. -> true: it was on trial, the choice from before is
     * there again (and may be the version before of the same dashboard); else the engine takes one of its stand-ins.
     */
    broke(id, code) {
        const it = this.items.get(id), t = this.trial && this.trial.id === id ? this.trial : null;
        const f = it && (t ? t.file : it.good);
        if (!f || (!t && this._refused(it, f))) return false;
        if (t) this._over();
        this._bad(it, f, code);
        this._say('warn', (t ? 'the trial failed: ' : 'a good one is refused: ') + code);
        this.last = { id, name: f.name, code, at: Steady.now() };
        // the refusal is on the card before the mark goes; a card that takes nothing keeps the mark, and the next start refuses it
        this._save().then((err) => { if (!err && this.mark === f.sha) this._markOff(); });
        this._changed();
        return !!t;
    }
    _bad(it, f, code) {
        it.bads = it.bads.filter((b) => b.sha !== f.sha).concat([{ sha: f.sha, rev: f.rev, code, name: f.name, app: this.version, told: false }]);
        // the refusal of a file that lies on the card never falls out: without it that file would be drawn, or tried by itself, again
        const here = [it.good, it.fresh].map((x) => x && x.sha);
        while (it.bads.length > BADS) it.bads.splice(it.bads.findIndex((b) => here.indexOf(b.sha) < 0), 1);
    }

    /**
     * The renderer went away under the trial while the car was switching on or off (hud.js _ownLost): that says nothing against the file,
     * nor for it. The trial is over, and the file does not get the next one by itself in this run.
     */
    lost() {
        if (!this.trial) return;
        this.shaken.add(this.trial.file.sha);
        this._left('the renderer went away as the car switched on or off', true);
    }

    /** A theme, the switch or «по режимам» changed by someone else: that is the choice now, the trial is over without a word. */
    picked() { if (this.trial && !this.quiet) this._left('another choice', false); }
    /** The trial of a built-in theme begins: one at a time. rebuild: it is on the HUD, and nobody else draws the cluster anew. */
    aside(rebuild) { if (this.trial) this._left('another trial', rebuild); }

    /* ---------------- the trial ---------------- */

    /** The file a trial would take: the newer one, else a good one that was refused. */
    _candidate(it) { return it.fresh || (it.good && this._refused(it, it.good) ? it.good : null); }

    /**
     * He chose dashboard `id` for the setting `key` (hud.js THEME_KEYS; 0.47.0: or a list, the one that shows now first, as theme_guard.js). -> { ok: true, trial } or { why }: 'moving', 'notP', 'held',
     * 'notready' (hud.js ownAway: a first time only parked, and only while the cluster is ours), 'refused' (code: why; again() is the
     * way on), 'full' (no room for the breaker), 'none'.
     */
    choose(key, id) {
        try {
            const it = this.items.get(id), keys = [].concat(key);
            if (!it || !keysOk(keys)) return { why: 'none' };
            const good = this.has(id), f = it.fresh && !this._refused(it, it.fresh) ? it.fresh : null;
            const now = !!this.hud && this.hud.ctx.settings.get(keys[0]) === id;
            const away = f ? (this.hud ? this.hud.ownAway() : 'notready') : null;
            // the version before is good: it shows at once; the newer one has its trial parked, but not the one he turned down
            // unless he presses the dashboard that is up already
            if (good && (!f || away || (it.skip === f.sha && !now))) { this._set(key, id); return { ok: true, trial: false }; }
            if (!f) { const b = this._lastBad(it); return b ? { why: 'refused', code: b.code } : { why: 'none' }; }
            if (away) return { why: away };
            return this._start(it, f, key, false);
        } catch (e) { this._say('error', 'choose: ' + (e && e.stack || e)); return { why: 'none' }; }
    }
    /** «Попробовать ещё»: a trial of the refused one (only a refusal the file may not be to blame for). */
    again(id, key) {
        try {
            const it = this.items.get(id), f = it && this._candidate(it);
            if (!f || !keysOk([].concat(key)) || !this.canRetry(id)) return { why: 'none' };
            const away = this.hud ? this.hud.ownAway() : 'notready';
            if (!away && this.dead === f.sha) { this.dead = null; f.proof = null; }          // he asks for it: looked at once more, with the mark
            return away ? { why: away } : this._start(it, f, key, false);
        } catch (e) { this._say('error', 'again: ' + (e && e.stack || e)); return { why: 'none' }; }
    }
    canRetry(id) { const it = this.items.get(id), f = it && this._candidate(it), b = f && this._refused(it, f); return !!f && (!b || !!RETRY[b.code]); }

    /** key: the setting it is for; null: a newer version of the one chosen anyway (auto), on the car's own data. */
    _start(it, f, key, auto) {
        const code = this._proof(f), h = this.hud, was = this.trial, other = !!(h.guard && h.guard.trial);
        if (code) { this._bad(it, f, code); this._save(); this._changed(); return { why: 'refused', code }; }
        if (h.guard) h.guard.aside();
        if (was) this._left('another trial', false);
        if (this._markOn(it.id, f.sha)) { this.full = true; if (was || other) h.ownAgain(); this._changed(); return { why: 'full' }; }      // whichever was on trial leaves the glass all the same
        this.full = false;
        const t = this.trial = { id: it.id, file: f, key, auto: !!auto, at: mono(), up: 0, dark: 0, demo: false, plate: null };
        it.seen = f.sha;
        this._say('info', 'a trial begins' + (auto ? ' (a newer version of the chosen one)' : '') + (key ? ', for ' + key : '') + ', ' + f.body.length + ' bytes');
        this._save();
        h.ownAgain();
        if (this.trial !== t) { const b = this._refused(it, f); return { why: 'refused', code: b ? b.code : 'draw' }; }       // it failed as it was built
        if (h.activeName !== it.id) { this._left('not drawn', true); return { why: 'notready' }; }
        if (!auto) this._demo(t);
        this._clock();
        this._changed();
        return { ok: true, trial: true };
    }
    /** The demo drive on engine h, and in its warning plate an amber and a red warning of BMW's demo; on(): trial t still runs. A built-in
     *  theme's trial has the same (theme_guard.js). at: ms into the script, when it goes on (keep()). */
    static show(h, t, log, on, at) {
        try {
            if (h.demoPlaying()) h.stopDemo();
            h.demo.last = null;           // what stopped a drive before this one says nothing of it
            const no = h.demoBlocked();
            if (!t.calm) { const a = UserDash.alertsOf(h); t.calm = a ? a.plates().filter((n) => a.ccShow.indexOf(n) < 0) : []; }
            t.demo = t.ran = h.playDemo(at) === true;
            if (!on()) { if (h.demoPlaying()) h.demo.stop('the trial is over'); return; }       // the theme failed as the drive began
            if (!t.demo) log.info('trial: no demo drive at ' + Math.round(t.up / 1000) + ' s: ' + (no || 'it did not start'));
            else if (at) log.info('trial: the demo drive goes on at ' + Math.round(t.up / 1000) + ' s, from ' + Math.round(at / 1000) + ' s of its script');
            if (!t.demo || !h.alerts) return;
            const steps = PLATE.map((p) => { const s = AlertsDemo.STEPS.find((x) => x.id === p[0]); return { id: p[0], from: p[1], to: p[2], note: s && s.note }; });
            t.plate = new AlertsDemo(h.alerts, h.demo.real, log, { why: () => (on() && h.demoPlaying() ? null : 'the drive is over') }, { name: 'dash plate', steps, showMs: TRIAL_MS });
            t.plate.start(at ? Math.max(0, at - DemoShow.START_MS) : 0);       // its clock is 0 as the drive begins
        } catch (e) { t.broken = true; try { log.error('dash: the demo of a trial: ' + (e && e.stack || e)); } catch (x) { /* a log never stops anything */ } }
    }
    /**
     * Each tick of a trial that is on the glass; rest: ms left of it. A drive that gave way to a BMW message, could not begin under one, or came to
     * the end of its script while the phone's map still has its own seconds, goes on at the script's time that matches: both end together, at a
     * standstill. Never after Stop, nor in the last KEEP_MS, nor while the car still lists a message that came since the pick: our box lets go of one after
     * 30 s, BMW's plate may stand on. t.calm: the numbers that stood there before the trial with nothing in our box, a door once left open, say.
     */
    static keep(h, t, log, on, rest) {
        if (t.auto) return;
        const runs = h.demoPlaying(), last = h.demo.last, a = UserDash.alertsOf(h);
        if (a && t.calm) t.calm = t.calm.filter((n) => a.listed.indexOf(n) >= 0 && a.ccShow.indexOf(n) < 0);      // each tick, a locked slot's too
        if (t.ran && !runs) log.info('trial: the demo drive is over at ' + Math.round(t.up / 1000) + ' s, ' + Math.round(rest / 1000) + ' s left: ' + last);
        t.ran = runs;
        if (runs || t.broken || rest < KEEP_MS || (last && !GOES_ON.test(last)) || !h.guardShown()) return;
        if (a && (a.realNow() || a.raised().red || a.plates().some((n) => t.calm.indexOf(n) < 0))) return;
        if (h.demoBlocked() !== null || h.alertsDemoPlaying() || h.camsDemoPlaying()) return;
        UserDash.show(h, t, log, on, DemoShow.SHOW_MS - rest);
    }
    /** BMW's messages for engine h: the cluster's (the HUD's engine sees none itself). */
    static alertsOf(h) { const p = h.guard && h.guard.side.panel.h; return (p && p.alerts) || h.alerts || null; }
    /** For the page: the display has not shown the trial for a second or more (BMW locks the slot, the renderer is away): its seconds stand. */
    static unseen(t) { return t.dark >= DARK_MS; }
    /** For the page: the trial's drive ran and is over (not one that waits for a BMW message to go). */
    static driveOver(h, t) { return t.demo && !h.demoPlaying() && !/^a real BMW/.test(h.demo.last || ''); }
    /** ... and their end. */
    static hide(h, t, log) {
        const ended = (fn) => { try { fn(); } catch (e) { try { log.error('dash: the end of a trial: ' + (e && e.stack || e)); } catch (x) { /* as above */ } } };
        if (t.plate) ended(() => t.plate.stop('the trial is over', 'drive'));
        if (t.demo && h.demoPlaying()) ended(() => h.demo.stop('the trial is over'));
    }
    _demo(t) { UserDash.show(this.hud, t, this.log, () => this.trial === t); }
    /** The trial's shows end while the dashboard is still up, so that nothing is built twice; then there is no trial. */
    _over() {
        const t = this.trial;
        if (!t) return;
        UserDash.hide(this.hud, t, this.log);
        if (this.trial === t) this.trial = null;
        this._clock();
    }
    /** Over without a verdict: the file stays new. rebuild: draw the choice again (not when a new choice does it itself). */
    _left(why, rebuild) {
        const t = this.trial;
        if (!t) return;
        this._over();
        this._markOff();
        this._say('info', 'the trial ends without a verdict at ' + Math.round(t.up / 1000) + ' s: ' + why);
        if (rebuild && this.hud) this.hud.ownAgain();
        this._changed();
    }
    /** 60 s on the glass without a fault. */
    _pass() {
        const t = this.trial, h = this.hud, it = t && this.items.get(t.id);
        if (!t || !it) return;
        this._over();
        this._markOff();                 // before the rest is written: a power cut from here on leaves it new, never refused
        this.lived.add(t.file.sha);
        it.bads = it.bads.filter((b) => b.sha !== t.file.sha && b.rev > t.file.rev);
        it.sums.filter((x) => x[0] === t.file.sha).forEach((x) => { x[4] = t.file.drawn; });
        t.file.redrawn = false;
        if (it.good !== t.file) {
            it.good = t.file;
            if (it.fresh === t.file) it.fresh = null;
            this._save();                // before the file: its sum is among the known ones, and stays
            // from the bytes that were on trial: a newer version may have taken the place of the `new` file meanwhile
            this._write(() => Atomic.writeFileAtomic(this._path(it.id, 'good'), t.file.body, this._opts()).then((err) => err || (it.fresh || it.coming ? null : this._unlink(this._path(it.id, 'new')))))
                .then((err) => { if (err) this._say('warn', 'a passed one stays new on the card: ' + (err.code || err.message)); });
        } else this._save();
        this._say('info', 'the trial is passed');
        this.last = { id: t.id, name: t.file.name, code: null, at: Steady.now(), drive: t.demo };
        // now it is the choice; the engine keeps what is up, or builds the theme that is due (hud.js ownPassed)
        this.quiet = true;
        try { if (t.key) this._set(t.key, t.id); } finally { this.quiet = false; }
        h.ownPassed();
        this._changed();
    }
    /** «Вернуть»: what was before; a newer version he turns down is not tried by itself again. */
    back() {
        const t = this.trial;
        if (!t) return;
        const it = this.items.get(t.id);
        if (it) it.skip = t.file.sha;
        this._left('turned down', true);
        this._save();
    }
    _set(key, id) {
        const s = this.hud && this.hud.ctx.settings;
        if (!s) return;
        const keys = [].concat(key), was = this.quiet;
        s.set(keys[0], id);
        // the same for the other drive modes: nothing shown changes
        this.quiet = true;
        try { keys.slice(1).forEach((k) => { if (s.get(k) !== id) s.set(k, id); }); } finally { this.quiet = was; }
        if (s.get('on') === false) s.set('on', true);
    }

    /* ---------------- the clock: only while there is something to look after ---------------- */

    _clock() {
        const ms = this.closed ? 0 : this.trial ? TICK_MS : this.items.size ? WATCH_MS : 0;
        if (ms === this.every) return;
        this.every = ms;
        clearInterval(this.timer); this.timer = null;
        if (!ms) return;
        this.timer = setInterval(() => { try { this._tick(); } catch (e) { this._once('tick', 'error', 'tick: ' + (e && e.stack || e)); } }, ms);
        if (this.timer.unref) this.timer.unref();
    }
    _tick() {
        const h = this.hud, t = this.trial;
        if (!h) return;
        if (t) {
            const away = h.ownAway();
            if (away === 'moving' || away === 'notP') return this._left('the car is not in P any more', true);
            if (h.activeName !== t.id || away === 'held') return this._left('the cluster is not ours', true);
            // its seconds count only while it is really on the glass: passed unseen, it would come again at every start
            const now = mono(), step = Math.min(STEP_MS, now - t.at), up = h.ownShown();
            t.at = now;
            UserDash.keep(h, t, this.log, () => this.trial === t, TRIAL_MS - t.up);
            if (this.trial !== t) return;                       // it failed as the drive began
            if (up) { t.up += step; t.dark = 0; if (t.up >= TRIAL_MS) this._pass(); return; }
            t.dark += step;
            if (t.dark >= UNSEEN_MS) this._left('it could not be seen', true);
            return;
        }
        // one file looked at per tick, so that the page has the names and the refusals ready
        // (not a refused one: the app may have died of it)
        const open = (it) => [it.good, it.fresh].filter((f) => f && !f.proof && !this._refused(it, f)), lazy = Array.from(this.items.values()).find((it) => open(it).length);
        if (lazy) {
            open(lazy).forEach((f) => {
                const code = this._proof(f);
                if (code) { this._bad(lazy, f, code); this._save(); }
            });
            this._aged(lazy);
            this._changed();
            return;
        }
        this._leave();
        // a newer version of what he chose: its trial at the first stop with the lever in P
        const id = h.ownWanted(), it = id ? this.items.get(id) : null, f = it && it.fresh;
        // (0.45.1: never by itself while the guard holds the cluster back after a loss or tries a theme he picked, theme_guard.js)
        if (f && !this._refused(it, f) && it.skip !== f.sha && !it.gone && !this.shaken.has(f.sha) && h.ownAway() === null && !(h.guard && (h.guard.trial || h.guard.held(h.target)))) this._start(it, f, null, true);
    }
    /** Deleted on the site: they go while the car stands, and what they were chosen for gets its default theme. */
    _leave() {
        const gone = Array.from(this.items.values()).filter((it) => it.gone);
        const h = this.hud;
        if (!gone.length || !h || h.ownMoving()) return;
        const s = h.ctx.settings;
        this.leaving = true;             // 0.45.1: a choice written by us is no press of his (theme_guard.js)
        try {
            gone.forEach((it) => {
                this.items.delete(it.id);
                KEYS.forEach((k) => { const o = s.item(k); if (o && s.get(k) === it.id) s.set(k, o.default); });
            });
        } finally { this.leaving = false; }
        this._say('info', gone.length + ' deleted on the site left the car');
        this._save();
        this._write(() => { gone.forEach((it) => { ['good', 'new'].forEach((k) => this._unlink(this._path(it.id, k))); }); return null; });
        this._clock();
        this._changed();
    }

    /* ---------------- what the job asks (dash_job.js) ---------------- */

    /** The server's list, whole: what is missing from it leaves at the next stop. -> the items to fetch now. */
    offer(list) {
        const ids = {}, want = [];
        let news = false;
        list.forEach((x) => { ids[x.id] = x; });
        // one there was no room for, deleted on the site since: nothing waits for room any more
        Array.from(this.noroom.keys()).forEach((id) => { if (!ids[id]) { this.noroom.delete(id); this.full = this.noroom.size > 0; } });
        this.items.forEach((it) => {
            const gone = !ids[it.id];
            if (gone && !it.good && !it.fresh) { this.items.delete(it.id); news = true; return; }     // only a refusal was left of it
            if (it.gone !== gone) { it.gone = gone; news = true; }
        });
        list.forEach((x) => {
            const it = this.items.get(x.id);
            if (!it) { if (this.items.size + want.length < MAX) want.push(x); return; }
            if ([it.good, it.fresh].concat(it.bads).some((f) => f && f.sha === x.sha)) return;       // here, or refused once: never twice
            want.push(x);
        });
        const wall = Date.now(), old = this.checked;
        this.checked = wall;
        if (news || !old || Math.abs(wall - old) > 21600000) this._save();                   // the time alone is written every 6 h
        this._clock();
        this._changed();
        return want;
    }

    /**
     * A file with the right sum. -> Promise of null (stored as new), a code (refused, not stored), or 'full' (no room: what is there stays).
     */
    take(x, body) {
        const f = { id: x.id, sha: x.sha, rev: x.rev, name: nameOf(x.name), body, proof: null };
        let code = this._proof(f);
        if (!code) { try { const d = this.core.parse(body.toString('utf8')).doc; if (d.rev !== x.rev) code = 'check'; } catch (e) { code = 'json'; } }
        f.rev = x.rev;
        const was = this.items.get(x.id);
        const it = was || this._item(x.id);
        if (code) {
            f.proof = { code };
            this.items.set(x.id, it);
            this._bad(it, f, code);
            this._say('warn', 'a file is refused: ' + code);
            this._save();
            this._clock();
            this._changed();
            return Promise.resolve(code);
        }
        const sums = it.sums, next = sums.concat([[f.sha, f.rev, f.name, this.version, '']]).filter((s, i, a) => i === a.length - 1 || s[0] !== f.sha).slice(-4);
        // the good one's sum never falls out of the last four
        if (it.good && !next.some((s) => s[0] === it.good.sha)) next[0] = [it.good.sha, it.good.rev, it.good.name, it.good.proof && !it.good.proof.code ? this.version : '', (sums.find((s) => s[0] === it.good.sha) || [])[4] || ''];
        it.sums = next;
        if (!was) this.items.set(x.id, it);
        it.coming++;
        return this._save().then((err) => err || this._write(() => Atomic.writeFileAtomic(this._path(x.id, 'new'), body, this._opts()))).then((err) => {
            it.coming--;
            if (err) {
                it.sums = sums;
                if (!was && !it.good && !it.fresh && !it.bads.length) this.items.delete(x.id);
                this.noroom.set(x.id, x.rev);
                this._once('full', 'warn', 'a file is not stored: ' + (err.code || err.message));
                this.full = true;
                this._changed();
                return 'full';
            }
            delete this.said.full;
            this.noroom.delete(x.id);
            this.full = this.noroom.size > 0;
            // the trial of the version before it goes on: that one is in memory, and is good or refused by its own sum
            it.fresh = f;
            this._say('info', 'a new file, ' + body.length + ' bytes' + (it.good ? ', a newer version' : ''));
            this._clock();
            this._changed();
            return null;
        });
    }

    /** What the car has, for the index's question: { h, e } (server/DASH.md); e: null or the latest refusal not told yet. */
    report() {
        const out = [], chosen = this.chosen();
        let e = null;
        const add = (id, letter, rev) => { if (out.length < MAX) out.push(id.slice(2) + letter + rev); };
        this.items.forEach((it) => {
            const best = this._best(it), b = this._lastBad(it);
            if (this.noroom.has(it.id)) return;
            if (b) add(it.id, 'r', b.rev); else if (best) add(it.id, best === it.good && chosen[it.id] ? 's' : 'o', best.rev);
            if (b && !b.told && !e) e = it.id.slice(2) + '.' + b.code;
        });
        this.noroom.forEach((rev, id) => { add(id, 'r', rev); if (!e) e = id.slice(2) + '.full'; });
        return { h: out.join('.'), e };
    }
    told(e) {
        this.items.forEach((it) => { const b = this._lastBad(it); if (b && !b.told && it.id.slice(2) + '.' + b.code === e) { b.told = true; this._save(); } });
    }

    /* ---------------- what the page shows (page_dash.js) ---------------- */

    /** id -> the settings that hold it. */
    chosen() {
        const s = this.hud && this.hud.ctx.settings, out = {};
        if (s) KEYS.forEach((k) => { const v = s.get(k); if (typeof v === 'string' && ID.test(v)) (out[v] = out[v] || []).push(k); });
        return out;
    }
    _count() {
        const n = { good: 0, fresh: 0, bad: 0 };
        this.items.forEach((it) => { if (it.good && !this._refused(it, it.good)) n.good++; if (it.fresh && !this._refused(it, it.fresh)) n.fresh++; if (this._lastBad(it)) n.bad++; });
        return n;
    }
    /**
     * { items: [{ id, name, state, code, newer }], news, trial, last, full, checked }. state: 'good'; 'new' (needs its trial); 'refused' (code). newer:
     * null, or what is with the version after the good one: 'new', 'refused'. waits: a new one whose trial does not begin by itself (he turned it
     * down, or the renderer went away under it in this run). news: the name of a new one he has not seen in the list yet.
     */
    view() {
        const items = [];
        let news = null;
        this.items.forEach((it) => {
            if (it.gone && !this.chosen()[it.id]) return;
            const good = !!it.good && !this._refused(it, it.good) && !(it.good.proof && it.good.proof.code);
            const fresh = !!it.fresh && !this._refused(it, it.fresh);
            const state = good ? 'good' : fresh ? 'new' : 'refused', b = this._lastBad(it);
            items.push({ id: it.id, name: this._title(it), state, code: b ? b.code : null, newer: good ? (fresh ? 'new' : b ? 'refused' : null) : null, waits: fresh && (it.skip === it.fresh.sha || this.shaken.has(it.fresh.sha)) });
            if (fresh && it.seen !== it.fresh.sha && it.skip !== it.fresh.sha) news = it.fresh.name;
        });
        items.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : a.id < b.id ? -1 : 1));
        const t = this.trial;
        return {
            items, news, full: this.full, checked: this.checked, last: this.last,
            trial: t ? { id: t.id, name: t.file.name, key: t.key, auto: t.auto, left: Math.max(0, TRIAL_MS - t.up), demo: t.demo && !!this.hud && this.hud.demoPlaying(), over: !!this.hud && UserDash.driveOver(this.hud, t), dark: UserDash.unseen(t), redrawn: !!t.file.redrawn } : null,
        };
    }
    /** He looked at the list: the main screen's lines are done (the news, and what the last trial came to). */
    seen() {
        let n = 0;
        if (this.last) this.last.seen = true;
        this.items.forEach((it) => { if (it.fresh && it.seen !== it.fresh.sha) { it.seen = it.fresh.sha; n++; } });
        if (n) { this._save(); this._changed(); }
    }
    /** The document's own little picture for its card: { sha, png (a Buffer) } or null. */
    picture(id) {
        const it = this.items.get(id), f = it && (this.trial && this.trial.id === id ? this.trial.file : it.good || it.fresh);
        if (!f) return null;
        try {
            const t = this.core.parse(f.body.toString('utf8')).doc.thumb;
            return typeof t === 'string' ? { sha: f.sha, png: Buffer.from(t.slice(t.indexOf(',') + 1), 'base64') } : null;
        } catch (e) { return null; }
    }
    /** The sum of the bytes its card shows (page_dash.js keeps a picture by it). */
    sum(id) { const it = this.items.get(id), f = it && (it.good || it.fresh); return f ? f.sha : null; }

    onChange(fn) { this.fns.push(fn); return () => { const i = this.fns.indexOf(fn); if (i >= 0) this.fns.splice(i, 1); }; }
    _changed() { this.fns.forEach((fn) => { try { fn(); } catch (e) { this._once('change', 'warn', 'a listener: ' + (e && e.message || e)); } }); }

    /** The process ends: a clean end is no death under a dashboard. */
    stop(code) {
        this.closed = true;
        this._clock();
        if (!code) this._markOff();
    }
}

UserDash.MAX = MAX;
UserDash.BYTES = BYTES;
UserDash.TRIAL_MS = TRIAL_MS;
UserDash.MARK_MS = MARK_MS;
UserDash.KEYS = KEYS;
UserDash.RETRY = RETRY;
UserDash.codeOf = codeOf;
module.exports = UserDash;
