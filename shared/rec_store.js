'use strict';
/**
 * rec_store.js - the trip recorder's segments on the flash (Cat Clusters 0.29.0 «Самописец»), under data/rec/:
 *
 *   car.json    {"car":"car-3f9a2c"}: the car id, from /etc/machine-id when it can be read (the same id after data/ is
 *               wiped), else random; kept here once made
 *   index.json  {"v":1,"next":124,"sent":40,"lastSentAt":...,"lost":{"segs":0,"bytes":0},"badVer":"0.29.0","fin":[..]}:
 *               a cache, rebuilt from the folders when missing or broken. 0.46.0: "refused" (numbers of pieces in q/ that could not be moved to bad/) only when
 *               there are any; "lost" is the sum for an older version, the count itself is lost.a and lost.b's
 *   lost.a, lost.b  (0.46.0) what was lost and why, which trip is under way (rec_keep.js Ledger)
 *   open/       (0.46.0) the piece being recorded, only while /dev/shm takes no copy of it (rec_keep.js OpenPieces)
 *   tmp/        writes in progress (emptied at start)
 *   q/          closed segments waiting to be sent, NNNNNNNN_<trip>_SSSSSS.csv.gz (rec_format NAME_RE)
 *   bad/        segments the server refused for good (sent again once after an app update)
 * A segment the server took is deleted (no sent/ folder: the car keeps no GPS history it has no use for).
 *
 * NOTHING LEAVES WITHOUT A WORD (0.46.0). A piece goes from this app in two ways: the server took it (markSent), he pressed «Стереть всё» (wipe), or else through
 * _letGo(), and nowhere else: the count is on the flash first, only then the piece goes. Where no count can be kept nothing goes, and it is tried again.
 *
 * Writes: one at a time, in order: gzip -> tmp/<name>.<pid> opened 'wx' 0600 -> write -> fsync -> close -> rename into q/ -> fsync q/ -> its copy
 * (rec_keep.js) goes. A write that failed stays here with its copy and is tried again every RETRY_MS and at the next piece; at most MAX_PENDING closed
 * ones wait in memory, then the oldest is let go of (reason 'full' or 'write', by what the write said). The ledger has a mark for each of their trips.
 * No room (ENOSPC / EDQUOT), and only then: the oldest unsent piece of q/ is let go of (reason 'room'), one, and the write tried again, and so on until what
 * was freed is what this write needs; if it still fails, erasing does not help (another program takes the room), and the next FUTILE pieces do not erase.
 * The app's own room (app.json "maxDiskUsage") ends as well, and the car says nothing when it does: capBytes, which the build makes as large as that leaves beside the
 * package and the app's other files (kit/tools/build.py room_for_trips). A piece that would go over it is treated as one for which the flash has no room: the oldest
 * unsent one goes, one at a time, by the same way and with the same count, until it fits; stats().tight says which room it was. Refused pieces are not erased for it, and where
 * they alone fill it nothing is. Nothing else erases: no age, no count. A piece the server refused is never erased; one that cannot be moved to bad/ stays in q/, marked.
 * The state is error 'no_space' or 'write' until a write succeeds.
 * (Until 0.45.3 capBytes was 32 MiB, and a full flash lowered it by 1 MiB for 10 minutes; what went was not said.)
 *
 * The next start: a piece whose copy is there and that is not in q/ is taken up. A trip that was under way (the ledger's mark) and did not end is said: with
 * its copy only the last seconds are missing (reason 'gap'), without it the end of the trip (reason 'end'). The count first, then the copy is closed, with the reason in it
 * (`cut`), and until a piece that was taken up lies in q/ the ledger has it in `hold`: this start may be cut off too, at any step.
 * At exit flushSync() writes the open segment, the waiting ones and the one being written, synchronously, under the
 * same names (a write cut by the exit leaves no partial file and no second copy).
 * car.json, index.json (and the uploader's server.json) are written by atomic.js: a hidden tmp next to the file,
 * 'wx' 0600, fsync, rename, so the file is always whole and always 0600.
 *
 *   const store = new RecStore({ dataDir, capBytes, version, log })   // touches no disk
 *   store.start() -> store.ready (a Promise, never rejects); store.add({ meta, body }); store.list(); store.read(name, cb)
 *   store.markSent(name); store.markBad(name, why); store.onQueue(fn); store.onChange(fn); store.stats(); store.wipe()
 *   store.flushSync(seg)   (at exit)
 * Nothing here throws to a caller: errors become the state (stats().state 'error', why 'no_space' | 'write') and a log
 * line (each kind at most once in 10 minutes). Plain Node 8 (the car's 8.16.2); core modules only.
 */
const path = require('path');
const crypto = require('crypto');
const F = require('./rec_format');
const Box = require('./shm_box');
const { writeFileAtomic, writeFileAtomicSync, TMP_SIBLING_RE, isInt, codeErr, call, writeAll, writeAllSync, syncDir, syncDirSync } = require('./atomic');

const { Ledger, OpenPieces, keyOf, MAX_PENDING } = require('./rec_keep');

const DEFAULT_CAP = 33554432;     // 32 MiB: where the build has not worked it out
const MIN_CAP = 1048576;
const RETRY_MS = 5000;            // a write that failed, and a count that could not be kept: again
const FUTILE = 10;                // erasing did not help: this many pieces do not erase for themselves
const BLOCK = 4096;
const MAX_BODY = 16777216;
const LOG_EVERY_MS = 600000;
const FILE_MODE = 0o600;
const DIR_MODE = 0o700;
const SUBDIRS = ['tmp', 'q', 'bad'];

/** Sorted insert by n (entries keep creation order). */
function insertByN(list, e) {
    let i = list.length;
    while (i > 0 && list[i - 1].n > e.n) i--;
    list.splice(i, 0, e);
}

const copyEntry = (e) => ({ name: e.name, n: e.n, trip: e.trip, seq: e.seq, bytes: e.bytes, final: e.final });
const sum = (list) => list.reduce((s, e) => s + e.bytes, 0);

const blocks = (n) => Math.ceil(n / BLOCK) * BLOCK;
const noRoom = (e) => !!e && (e.code === 'ENOSPC' || e.code === 'EDQUOT');

class RecStore {
    /**
     * opts: dataDir (the app's data folder; the store lives in <dataDir>/rec) or dir (the rec folder itself),
     * capBytes (the room for q/ and bad/, whole blocks; 32 MiB), version (the app's, for bad/), log ({ info, warn, error }), id (the app's id: the open piece is kept in /dev/shm/<id>-open; without it
     * no piece is); tests only: fs, zlib, now, machineIdPaths, randomHex(bytes), pid, boot, openDirs, retryMs. Touches no disk.
     */
    constructor(opts) {
        const o = opts && typeof opts === 'object' ? opts : {};
        this.fs = o.fs || require('fs');
        this.zlib = o.zlib || require('zlib');
        this.dir = typeof o.dir === 'string' && o.dir ? o.dir : path.join(typeof o.dataDir === 'string' && o.dataDir ? o.dataDir : '.', 'rec');
        this.cap = isInt(o.capBytes, 4096, 1e12) ? o.capBytes : DEFAULT_CAP;
        this.version = typeof o.version === 'string' ? o.version : '';
        this.log = o.log && typeof o.log === 'object' ? o.log : null;
        this.now = typeof o.now === 'function' ? o.now : Date.now;
        this.pid = isInt(o.pid, 1, 1e9) ? o.pid : process.pid;
        this.machineIdPaths = Array.isArray(o.machineIdPaths) ? o.machineIdPaths.slice() : ['/etc/machine-id', '/var/lib/dbus/machine-id'];
        this.randomHex = typeof o.randomHex === 'function' ? o.randomHex : (n) => crypto.randomBytes(n).toString('hex');
        this.car = null;          // the car id, once start() has read or made it
        this.carFrom = null;      // 'file' | 'machine' | 'random'
        this._q = [];
        this._bad = [];
        this._pending = [];
        this._job = null;
        this._fin = new Set();
        this._lostTrip = new Map();
        this._late = new Map();   // name -> what was counted of a piece that was erased: the server may still say that it has it
        this._index = { sent: 0, lastSentAt: null, badVer: null, lost: 0, bytes: 0 };
        this.retryMs = isInt(o.retryMs, 1, 1e6) ? o.retryMs : RETRY_MS;
        this.boot = o.boot;
        const dirs = Array.isArray(o.openDirs) ? o.openDirs : typeof o.id === 'string' && /^[a-z0-9_-]{1,40}$/.test(o.id) ? [path.join(Box.base(), o.id.replace(/_/g, '-') + '-open'), path.join(this.dir, 'open')] : [];
        this.open = new OpenPieces({ fs: this.fs, dirs });
        this.ledger = new Ledger({ fs: this.fs, files: [path.join(this.dir, 'lost.a'), path.join(this.dir, 'lost.b')], pid: this.pid, third: (make) => { const d = this.open.first(make); return d && path.join(d, 'lost'); } });
        this._trip = null;        // the trip under way
        this._futile = 0;
        this._tight = null;       // 'flash' | 'cap': the last write of the trip under way had to erase, and for which room
        this._tail = [];          // copies of pieces that lie in q/, and the count of what is missing of them lies nowhere yet
        this._again = null;       // the timer of what is tried again
        this._next = 0;
        this._state = 'off';
        this._why = null;
        this._gen = 0;
        this._wiping = null;
        this._started = false;
        this._isReady = false;
        this._indexTaken = false;
        this._scannedSync = false;
        this._queueFns = [];
        this._changeFns = [];
        this._logged = Object.create(null);
        this._idx = { saving: false, dirty: false };
        this.ready = new Promise((res) => { this._readyRes = res; });
    }

    /* ---------------- paths and small helpers ---------------- */

    _p(sub, name) { return name ? path.join(this.dir, sub, name) : path.join(this.dir, sub); }

    _say(level, msg) {
        try { if (this.log && typeof this.log[level] === 'function') this.log[level](msg); } catch (e) { /* the log never stops the store */ }
    }

    /**
     * One log line per kind of trouble in 10 minutes: text, else the error's code, else a short message; never a
     * file's content.
     */
    _err(kind, e, text) {
        try {
            const t = this.now();
            const last = this._logged[kind];
            if (last !== undefined && t - last < LOG_EVERY_MS && t >= last) return;
            this._logged[kind] = t;
            const what = text || (e && e.code ? e.code : (e && e.message ? String(e.message).slice(0, 120) : String(e).slice(0, 120)));
            this._say('warn', 'rec store: ' + kind + ': ' + what);
        } catch (x) { /* never */ }
    }

    _fail(why, kind, e) {
        this._state = 'error';
        this._why = why === 'no_space' ? 'no_space' : 'write';
        this._err(kind, e);
        this._changed();
    }

    /**
     * THE ONE WAY a piece leaves this app without the server's 2xx. o: { trip, seq, bytes }. The count is made and kept first -> true: it may go now; false:
     * the count lies nowhere, and the piece stays. Its name stays in the ledger's `going` until the next one: a cut between the two is set right at the next start.
     */
    async _letGo(why, o) {
        this._count(why, o);
        const kept = await this.ledger.save();
        if (this.ledger.owed) this._owe();
        if (kept) { this._changed(); return true; }
        this._uncount(why, o);
        this._owe();
        return false;
    }
    _letGoSync(why, o) {
        this._count(why, o);
        if (this.ledger.saveSync()) return true;
        this._uncount(why, o);
        return false;
    }
    _count(why, o) {
        this.ledger.add(why, o.trip, o.bytes);
        this.ledger.going(keyOf(o.trip, o.seq), why);
        this._lostTrip.set(o.trip, (this._lostTrip.get(o.trip) || 0) + 1);
    }
    _uncount(why, o) {
        this.ledger.take(why, o.trip, o.bytes);
        this.ledger.gone(keyOf(o.trip, o.seq));
        const n = (this._lostTrip.get(o.trip) || 0) - 1;
        if (n > 0) this._lostTrip.set(o.trip, n); else this._lostTrip.delete(o.trip);
    }
    /** What could not be written (a piece, the count, index.json) is tried again in a while. */
    _owe() {
        if (this._again) return;
        this._again = setTimeout(() => {
            this._again = null;
            try {
                if (this.ledger.owed || this._tail.length) this.ledger.save().then((ok) => { if (ok) this._tail.splice(0).forEach((k) => this.open.drop(k)); if (this.ledger.owed || this._tail.length) this._owe(); });
                this._cover();
                if (this._idx.owed) this._saveIndex();
                this._pump();
            } catch (e) { this._err('again', e); }
        }, this.retryMs);
        if (this._again && this._again.unref) this._again.unref();
    }

    /* ---------------- the trip under way, for recorder.js ---------------- */

    /** A trip begins: a mark on the flash, so that one cut off by a loss of power is missed. */
    tripOpen(trip, utc) {
        this._trip = trip;
        this._tight = null;
        this.ledger.open(trip, utc, this._boot());
        this._keepLedger();
    }
    /** It ended without a piece left to write. */
    tripNone(trip) { if (this._trip === trip) this._trip = null; this._tight = null; if (this.ledger.close(trip)) this._keepLedger(); }
    /** The rows of the open piece so far (head(): its meta as it was opened): where a death of this app leaves them. Quick and at once. */
    keep(trip, seq, head, lines) {
        if (!this.open.dirs.length) return false;
        this._openOk = this.open.put(keyOf(trip, seq), head, lines);
        this._cover();
        return this._openOk;
    }
    /**
     * Every closed piece that waits has its copy too, as soon as one can be written. While writes fail, and for what the last run left, the mark of each trip names the pieces
     * that wait (hold): should all of it end now, the next start knows which of them are nowhere, and why.
     */
    _cover() {
        const all = (this._job && !this._job.done ? [this._job] : []).concat(this._pending), ill = this._state === 'error', hold = {};
        if (this.open.dirs.length) all.forEach((j) => { const k = keyOf(j.trip, j.seq); if (!this.open.full(k)) this.open.whole(k, this._endMeta(j), j.body); });
        all.filter((j) => ill || j.taken).forEach((j) => { (hold[j.trip] = hold[j.trip] || []).push([j.seq, j.why || (this._why === 'no_space' ? 'full' : 'write'), j.final ? 1 : 0, j.counted ? 1 : 0]); });
        let other = false;
        this.ledger.d.open.forEach((m) => {
            const bare = m.trip === this._trip ? this._openOk === false : m.bare, h = hold[m.trip] || [];
            if (m.bare !== bare) { m.bare = bare; other = true; }
            if (JSON.stringify(m.hold) !== JSON.stringify(h)) { m.hold = h; other = true; }
        });
        if (other) this._keepLedger();
    }
    _keepLedger() { if (this.ledger.loaded) this.ledger.save().then(() => { if (this.ledger.owed) this._owe(); }); }
    _boot() { try { return typeof this.boot === 'function' ? this.boot() : typeof this.boot === 'string' ? this.boot : Box.readBoot(); } catch (e) { return ''; } }
    /** What the copy of a closed piece says of it: its meta, and what is missing of it (rec_keep.js). */
    _endMeta(j) { return j.cut ? Object.assign({}, j.meta, { cut: j.cut }) : j.meta; }
    /** This piece lies in q/, or is counted: its trip waits for it no more, and after the last one the trip is done. -> true when the ledger changed. */
    _whole(job) {
        if (job.final === true) return this.ledger.close(job.trip);
        const m = this.ledger.mark(job.trip), n = m ? m.hold.length : 0;
        if (n) m.hold = m.hold.filter((h) => h[0] !== job.seq);
        return n > 0 && m.hold.length !== n;
    }

    /**
     * «Понятно» under the line of what was lost: he has read it. The sum stays for the developer's line; the next loss brings the line back. -> Promise of true
     * when that is kept.
     */
    clearLost() {
        try { this.ledger.clear(false); this._changed(); return this.ledger.save().then((ok) => { if (this.ledger.owed) this._owe(); return ok; }); } catch (e) { this._err('clearLost', e); return Promise.resolve(false); }
    }

    _changed() {
        this._changeFns.slice().forEach((fn) => { try { fn(); } catch (e) { this._err('onChange', e); } });
    }

    _emitQueue() {
        this._queueFns.slice().forEach((fn) => { try { fn(); } catch (e) { this._err('onQueue', e); } });
    }

    /* ---------------- start ---------------- */

    /** Read the folders (async), empty tmp/, make car.json; then writing begins. Returns this.ready. */
    start() {
        try {
            if (this._started) return this.ready;
            this._started = true;
            if (this._state === 'off') this._state = 'starting';
            let finished = false;
            const after = () => {
                if (finished) return;
                finished = true;
                try { this._afterStart(); } catch (e) { this._err('start', e); }
            };
            this._startup().then(after, (e) => { this._fail('write', 'start', e); after(); });
        } catch (e) {
            this._fail('write', 'start', e);
            this._afterStart();
        }
        return this.ready;
    }

    async _mkdirp(dir, depth) {
        const r = await call(this.fs, 'mkdir', [dir, DIR_MODE]);
        if (!r.err || r.err.code === 'EEXIST') return null;
        if (r.err.code === 'ENOENT' && (depth || 0) < 8 && path.dirname(dir) !== dir) {
            const up = await this._mkdirp(path.dirname(dir), (depth || 0) + 1);
            if (up) return up;
            const again = await call(this.fs, 'mkdir', [dir, DIR_MODE]);
            return !again.err || again.err.code === 'EEXIST' ? null : again.err;
        }
        return r.err;
    }

    async _startup() {
        let err = await this._mkdirp(this.dir);
        for (let i = 0; !err && i < SUBDIRS.length; i++) err = await this._mkdirp(this._p(SUBDIRS[i]));
        if (err) this._fail('write', 'mkdir', err);
        this.ledger.load();
        const idx = await this._loadIndex();
        await this._loadCar();
        await this._cleanTmp();
        const q = await this._scan('q');
        const bad = await this._scan('bad');
        // refused, and it could not be moved
        if (idx.badVer === this.version) idx.refused.forEach((n) => { const i = q.findIndex((e) => e.n === n); if (i >= 0) { const e = q.splice(i, 1)[0]; e.at = 'q'; insertByN(bad, e); } });
        // a newer app may be accepted: what the server refused goes back to q/ once per version
        if (idx.badVer !== this.version && bad.length) {
            let moved = 0;
            for (let i = 0; i < bad.length; i++) {
                const r = await call(this.fs, 'rename', [this._p('bad', bad[i].name), this._p('q', bad[i].name)]);
                if (!r.err) { insertByN(q, bad[i]); bad.splice(i, 1); i--; moved++; }
            }
            if (moved) this._say('info', 'rec store: ' + moved + ' refused segments queued again for app ' + this.version);
        }
        this._index.badVer = this.version;
        const maxN = q.concat(bad).reduce((m, e) => Math.max(m, e.n), -1);
        this._next = Math.max(this._next, maxN + 1, idx.next);
        const fin = new Set(idx.fin);
        q.concat(bad).forEach((e) => { e.final = fin.has(e.n) || this._fin.has(e.n); if (e.final) this._fin.add(e.n); });
        // the lists are what the disk holds now (a flushSync before this point wrote there too)
        this._q = q;
        this._bad = bad;
        await this.ledger.make();
        await this._takeUp();
        if (!await this.ledger.save() || this.ledger.owed) this._owe();
        await this._saveIndex();    // index.json is there once ready resolves
    }

    /** What the last run left: pieces that were counted and are there after all, copies of pieces that are not in q/, trips that did not end. */
    async _takeUp() {
        const L = this.ledger, here = new Map(), copies = this.open.list(), boot = this._boot();
        // (it may have died between a rename into q/ or an erasing there and the sync: what is seen in q/ has to last before a copy, a mark or a count goes by it)
        if (copies.length || L.d.open.length || L.d.going.length) await syncDir(this.fs, this._p('q'));
        this._q.concat(this._bad).forEach((e) => here.set(keyOf(e.trip, e.seq), e));
        // (an older version has counted more than this file knows)
        const more = this._index.lost - L.d.all.segs;
        if (more > 0) L.add('old', null, Math.max(0, this._index.bytes - L.d.all.bytes), more);
        const back = {}, known = {};     // known: a piece that an earlier start has counted, and of which a part was there
        L.d.going.forEach((g) => { back[g[0]] = true; if (g[2] === 1) { known[g[0]] = true; return; } if (here.has(g[0]) || copies.some((c) => c.key === g[0] && c.closed)) L.take(g[1], g[0].slice(0, g[0].lastIndexOf('_')), 0); });
        L.d.going = [];
        const mine = copies.filter((c) => {
            // (a trip without a mark is whole, and the server may have it: a copy that a loss of power has brought back. Without a ledger nobody knows: then it is taken up)
            if (!here.has(c.key) && (L.mark(c.trip) || back[c.key] || !L.found)) return c.trip !== this._trip;
            if (c.cut && L.mark(c.trip)) this._tell(L.mark(c.trip), c.cut, true);      // (it got to q/, and the count of what is missing of it did not get to the flash)
            this.open.drop(c.key);
            if (here.has(c.key) && c.closed && c.meta.final === true) L.close(c.trip);
            return false;
        });
        mine.forEach((c) => { if (!L.mark(c.trip)) L.open(c.trip, typeof c.meta.off_ms === 'number' && typeof c.meta.mono0 === 'number' ? Math.round(c.meta.off_ms + c.meta.mono0) : null, boot); if (known[c.key] || (back[c.key] && !c.closed)) L.mark(c.trip).told = 'part'; });      // (counted at the exit, and only a part of it is here: that is kept, and the count stands)
        for (const m of L.d.open.slice()) {
            if (m.trip === this._trip) continue;
            const of = mine.filter((c) => c.trip === m.trip), last = of[of.length - 1];
            // what waited for the flash then, and is neither on it nor whole in a copy
            m.hold.forEach((h) => { if (h[3] === 1) known[keyOf(m.trip, h[0])] = true; });
            const nowhere = m.hold.filter((h) => h[3] !== 1 && !here.has(keyOf(m.trip, h[0])) && !back[keyOf(m.trip, h[0])] && !of.some((c) => c.seq === h[0] && c.closed));
            nowhere.forEach((h) => { L.add(h[1], m.trip, 0); back[keyOf(m.trip, h[0])] = true; });
            const end = m.hold.some((h) => h[2] === 1);
            // (what was whole then waits again, and so does the part of a counted one: should this run end before it lies in q/, and /dev/shm with it, the next one knows of it, and of the count)
            of.forEach((c) => { if (back[c.key] && !c.closed) known[c.key] = true; });
            m.hold = of.filter((c) => c.closed || known[c.key]).map((c) => { const h = m.hold.find((x) => x[0] === c.seq); return [c.seq, h ? h[1] : 'write', c.meta.final === true || (end && c === last) ? 1 : 0, known[c.key] ? 1 : 0]; });
            // (a start that was cut off itself had closed this copy: what is missing of the piece is counted, unless that start got so far)
            if (last && last.closed && last.meta.final === true) { if (last.cut) this._tell(m, last.cut, true); continue; }
            // (the trip had ended, and each of its pieces is known)
            if (end) { if (last) { last.meta.final = true; delete last.meta.why; m.told = 'part'; } else L.close(m.trip); continue; }
            if (!last && await this._ended(m.trip)) { L.close(m.trip); continue; }
            const why = this.open.dirs.length && m.boot === boot && !m.bare ? 'gap' : 'end';
            this._tell(m, why, !!last);
            // (its mark stays until that piece lies in q/)
            if (last) { last.meta.final = true; delete last.meta.why; last.cut = why; } else L.close(m.trip);
        }
        const jobs = [];
        // (the count first, then the copies that say that they are whole)
        const kept = !mine.length || await L.save();
        mine.forEach((c) => { this.open.own(c); if (!c.closed && kept) this.open.close(c.key, this._endMeta(c)); });
        mine.forEach((c) => { if (this._validSeg(c)) jobs.push(Object.assign(this._job0(c), { taken: true, cut: c.cut, counted: known[c.key] === true })); else { this._err('copy', null, 'a copy that is no piece'); this.open.drop(c.key); L.close(c.trip); } });
        this._pending = jobs.concat(this._pending);
        if (jobs.length) this._say('info', 'rec store: ' + jobs.length + ' piece' + (jobs.length === 1 ? '' : 's') + ' of the last run taken up');
    }
    /** What is missing of a trip that was cut off is counted: once, and the larger reason in the place of the smaller. has: a piece of it is here. */
    _tell(m, why, has) {
        const L = this.ledger;
        if (m.told === why || m.told === 'end' || (m.told === 'part' && has)) return;
        if (m.told && m.told !== 'part') L.take(m.told, m.trip, 0, 0);
        if (why === 'end') L.end(m.trip, m.utc); else L.add(why, m.trip, 0, 0);
        m.told = why;
    }
    /** The last piece of this trip on the flash says that it was the last. */
    async _ended(trip) {
        const of = this._q.concat(this._bad).filter((e) => e.trip === trip).sort((a, b) => a.seq - b.seq), e = of[of.length - 1];
        if (!e) return false;
        if (e.final) return true;
        const r = await call(this.fs, 'readFile', [this._p(e.at || (this._bad.indexOf(e) >= 0 ? 'bad' : 'q'), e.name)]);
        try { const t = this.zlib.gunzipSync(r.val).toString('utf8'), m = F.parseMeta(t.slice(0, t.indexOf('\n'))); return m.ok && m.meta.final === true; } catch (x) { return false; }
    }

    _afterStart() {
        this._isReady = true;
        if (this._state === 'starting') this._state = 'ok';
        const st = this.stats();
        this._say('info', 'rec store: ready, ' + st.unsentSegs + ' segments waiting (' + Math.round(st.unsentBytes / 1024) + ' KB), ' +
            st.badSegs + ' refused, car id ' + (this.car || '-') + ' (' + (this.carFrom || '-') + ')');
        try { this._readyRes(); } catch (e) { /* never */ }
        if (this._q.length) this._emitQueue();
        this._changed();
        this._pump();
    }

    /** index.json's fields, checked; its counters are taken into this._index once (a second read changes nothing). */
    _cleanIndex(raw) {
        const r = { next: 0, fin: [], badVer: null, refused: [] };
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return r;
        if (isInt(raw.next, 0, F.MAX_N)) r.next = raw.next;
        if (!this._indexTaken) {
            this._indexTaken = true;
            if (isInt(raw.sent, 0, 1e12)) this._index.sent += raw.sent;
            if (typeof raw.lastSentAt === 'number' && isFinite(raw.lastSentAt) && this._index.lastSentAt === null) this._index.lastSentAt = raw.lastSentAt;
            if (raw.lost && typeof raw.lost === 'object') {
                // (kept: the ledger knows of them; only an older version writes this without it)
                if (isInt(raw.lost.segs, 0, 1e12) && (raw.lost.kept !== 1 || !this.ledger.found)) this._index.lost = raw.lost.segs;
                if (isInt(raw.lost.bytes, 0, 1e15)) this._index.bytes = raw.lost.bytes;
            }
        }
        if (typeof raw.badVer === 'string' && raw.badVer.length <= 32) r.badVer = raw.badVer;
        if (Array.isArray(raw.refused)) r.refused = raw.refused.slice(0, 20000).filter((n) => isInt(n, 0, F.MAX_N));
        if (Array.isArray(raw.fin)) r.fin = raw.fin.slice(0, 20000).filter((n) => isInt(n, 0, F.MAX_N));
        return r;
    }

    async _loadIndex() {
        const r = await call(this.fs, 'readFile', [path.join(this.dir, 'index.json'), 'utf8']);
        let raw = null;
        if (!r.err) { try { raw = JSON.parse(r.val); } catch (e) { raw = null; } }
        if (r.err && r.err.code !== 'ENOENT') this._err('index', r.err);
        if (!r.err && !raw) this._say('info', 'rec store: index.json unreadable, rebuilt from the folders');
        return this._cleanIndex(raw);
    }

    _carFromText(text) {
        try {
            const j = JSON.parse(text);
            return j && typeof j.car === 'string' && F.CAR_RE.test(j.car) ? j.car : null;
        } catch (e) { return null; }
    }

    async _loadCar() {
        if (this.car) return;
        const r = await call(this.fs, 'readFile', [path.join(this.dir, 'car.json'), 'utf8']);
        const fromFile = r.err ? null : this._carFromText(r.val);
        if (fromFile) { this.car = fromFile; this.carFrom = 'file'; return; }
        for (let i = 0; i < this.machineIdPaths.length && !this.car; i++) {
            const m = await call(this.fs, 'readFile', [this.machineIdPaths[i], 'utf8']);
            const id = m.err ? null : F.carIdFromMachine(m.val);
            if (id) { this.car = id; this.carFrom = 'machine'; }
        }
        if (!this.car) { this.car = F.carId(this._random(3)); this.carFrom = 'random'; }
        const err = await writeFileAtomic(path.join(this.dir, 'car.json'), JSON.stringify({ car: this.car }), { fs: this.fs, pid: this.pid });
        if (err) this._err('car.json', err);
    }

    _loadCarSync() {
        if (this.car) return;
        let text = null;
        try { text = this.fs.readFileSync(path.join(this.dir, 'car.json'), 'utf8'); } catch (e) { text = null; }
        const fromFile = text === null ? null : this._carFromText(text);
        if (fromFile) { this.car = fromFile; this.carFrom = 'file'; return; }
        for (let i = 0; i < this.machineIdPaths.length && !this.car; i++) {
            let m = null;
            try { m = this.fs.readFileSync(this.machineIdPaths[i], 'utf8'); } catch (e) { m = null; }
            const id = m === null ? null : F.carIdFromMachine(m);
            if (id) { this.car = id; this.carFrom = 'machine'; }
        }
        if (!this.car) { this.car = F.carId(this._random(3)); this.carFrom = 'random'; }
        const err = writeFileAtomicSync(path.join(this.dir, 'car.json'), JSON.stringify({ car: this.car }), { fs: this.fs, pid: this.pid });
        if (err) this._err('car.json', err);
    }

    _random(bytes) {
        try { return String(this.randomHex(bytes)); } catch (e) { return ''; }
    }

    /** Empty tmp/ and the hidden tmp files other processes left in data/rec (this process's own are in use). */
    async _cleanTmp() {
        const mine = new RegExp('\\.' + this.pid + '(\\.s)?$');
        const t = await call(this.fs, 'readdir', [this._p('tmp')]);
        if (!t.err && Array.isArray(t.val)) {
            for (const name of t.val) if (!mine.test(name)) await call(this.fs, 'unlink', [this._p('tmp', name)]);
        }
        const d = await call(this.fs, 'readdir', [this.dir]);
        if (!d.err && Array.isArray(d.val)) {
            for (const name of d.val) {
                const m = TMP_SIBLING_RE.exec(name);
                if (m && Number(m[1]) !== this.pid) await call(this.fs, 'unlink', [path.join(this.dir, name)]);
            }
        }
    }

    /** The segments in q/ or bad/, oldest first; anything else there is deleted (an empty file of a piece's name is a piece lost). */
    async _scan(sub) {
        const out = [];
        const d = await call(this.fs, 'readdir', [this._p(sub)]);
        if (d.err || !Array.isArray(d.val)) return out;
        for (const name of d.val) {
            const pn = F.parseName(name);
            const st = await call(this.fs, 'stat', [this._p(sub, name)]);
            if (st.err || !st.val || typeof st.val.isFile !== 'function' || !st.val.isFile()) continue;
            if (!pn) { await call(this.fs, 'unlink', [this._p(sub, name)]); continue; }
            if (!(st.val.size > 0)) { if (await this._letGo('write', { trip: pn.trip, seq: pn.seq, bytes: 0 })) { await call(this.fs, 'unlink', [this._p(sub, name)]); this.ledger.gone(keyOf(pn.trip, pn.seq)); } continue; }
            insertByN(out, { name, n: pn.n, trip: pn.trip, seq: pn.seq, bytes: st.val.size, final: false });
        }
        return out;
    }

    _scanSyncDir(sub) {
        const out = [];
        let names = [];
        try { names = this.fs.readdirSync(this._p(sub)); } catch (e) { return out; }
        if (!Array.isArray(names)) return out;
        names.forEach((name) => {
            const pn = F.parseName(name);
            if (!pn) return;
            try {
                const st = this.fs.statSync(this._p(sub, name));
                if (st.isFile() && st.size > 0) insertByN(out, { name, n: pn.n, trip: pn.trip, seq: pn.seq, bytes: st.size, final: false });
            } catch (e) { /* gone */ }
        });
        return out;
    }

    /** flushSync before start() finished: the folders, the counter, the car id and the sizes, synchronously. */
    _scanSync() {
        if (this._isReady || this._scannedSync) return;
        this._scannedSync = true;
        let idx = { next: 0, fin: [], badVer: null, refused: [] };
        this.ledger.load();
        try { idx = this._cleanIndex(JSON.parse(this.fs.readFileSync(path.join(this.dir, 'index.json'), 'utf8'))); } catch (e) { /* rebuilt */ }
        if (this._index.badVer === null) this._index.badVer = idx.badVer;   // bad/ was not looked at: keep its version
        this._loadCarSync();
        const q = this._scanSyncDir('q'), bad = this._scanSyncDir('bad');
        const maxN = q.concat(bad).reduce((m, e) => Math.max(m, e.n), -1);
        this._next = Math.max(this._next, maxN + 1, idx.next);
        const fin = new Set(idx.fin);
        q.concat(bad).forEach((e) => { e.final = fin.has(e.n); if (e.final) this._fin.add(e.n); });
        this._q = q;
        this._bad = bad;
    }

    _mkdirsSync() {
        const mk = (dir, depth) => {
            try { this.fs.mkdirSync(dir, DIR_MODE); } catch (e) {
                if (e && e.code === 'ENOENT' && depth < 8 && path.dirname(dir) !== dir) { mk(path.dirname(dir), depth + 1); mk(dir, depth + 1); } else if (!e || e.code !== 'EEXIST') throw e;
            }
        };
        mk(this.dir, 0);
        SUBDIRS.forEach((s) => mk(this._p(s), 0));
    }

    /* ---------------- index.json ---------------- */

    _indexJson() {
        const have = new Set(this._q.concat(this._bad).map((e) => e.n)), l = this.ledger.d.all, stay = this._bad.filter((e) => e.at === 'q').map((e) => e.n);
        return JSON.stringify(Object.assign({
            v: 1, next: this._next, sent: this._index.sent, lastSentAt: this._index.lastSentAt,
            lost: l.segs ? { segs: l.segs, bytes: l.bytes, kept: 1 } : { segs: 0, bytes: 0 }, badVer: this._index.badVer,
            fin: Array.from(this._fin).filter((n) => have.has(n)).sort((a, b) => a - b)
        }, stay.length ? { refused: stay } : {}));
    }

    /**
     * Write index.json soon (one write at a time; changes meanwhile make one more). Returns a Promise that settles
     * (never rejects) when this write, or the one it joined, is done.
     */
    _saveIndex() {
        try {
            if (!this._started && !this._scannedSync) return Promise.resolve();
            if (this._idx.saving) {
                this._idx.dirty = true;
                if (!this._idx.again) this._idx.again = new Promise((res) => { this._idx.againRes = res; });
                return this._idx.again;
            }
            this._idx.saving = true;
            this._idx.dirty = false;
            return writeFileAtomic(path.join(this.dir, 'index.json'), this._indexJson(), { fs: this.fs, pid: this.pid }).then((err) => {
                try {
                    if (err) this._err('index', err);
                    this._idx.owed = !!err;
                    if (err) this._owe();
                    this._idx.saving = false;
                    if (this._idx.dirty) {
                        const res = this._idx.againRes;
                        this._idx.again = null;
                        this._idx.againRes = null;
                        const next = this._saveIndex();
                        if (res) next.then(res);
                    }
                } catch (e) { this._idx.saving = false; }
            });
        } catch (e) { this._idx.saving = false; this._err('index', e); return Promise.resolve(); }
    }

    _saveIndexSync() {
        const err = writeFileAtomicSync(path.join(this.dir, 'index.json'), this._indexJson(), { fs: this.fs, pid: this.pid });
        if (err) this._err('index', err);
    }

    /* ---------------- writing ---------------- */

    /**
     * add({ meta, body }): queue a closed segment. meta: the segment's meta (rec_format §2.3) without n; the store
     * sets n (the global counter), car (its car id) and lost (segments of this trip lost so far) in a copy
     * (the caller's object is never written). body: rec_format.segmentBody(keys, rows): the header and >= 1 row.
     * Returns true when queued; false (and nothing written) for a malformed segment. Never throws.
     */
    add(seg) {
        try {
            if (!this._validSeg(seg)) { this._err('add', null, 'a malformed segment refused'); return false; }
            if (seg.meta.final === true && this._trip === seg.meta.trip) this._trip = null;
            this.open.close(keyOf(seg.meta.trip, seg.meta.seq), seg.meta);
            while (this._pending.length >= MAX_PENDING) this._over();
            if (this._futile > 0) this._futile--;
            this._pending.push(this._job0(seg));
            this._openOk = true;              // (of the next piece nothing is known yet)
            this._cover();
            this._pump();
            return true;
        } catch (e) { this._err('add', e); return false; }
    }
    _job0(seg) { return { meta: seg.meta, body: seg.body, trip: seg.meta.trip, seq: seg.meta.seq, final: seg.meta.final === true, gen: this._gen, superseded: false, done: false, n: null, name: null, text: null, gz: null, tmp: null, freed: 0, why: null, cut: null }; }
    /** More wait than memory is to hold: the oldest goes. Its copy stays until the count lies somewhere. */
    _over() {
        const old = this._pending.shift();
        this._err('pending', null, 'a closed segment let go of: the flash does not take it');
        const go = () => (old.counted ? Promise.resolve(true) : this._letGo(old.why || 'write', { trip: old.trip, seq: old.seq, bytes: old.gz ? old.gz.length : 0 })).then((ok) => {
            if (this._aborted(old)) return;
            if (!ok) { const t = setTimeout(go, this.retryMs); if (t && t.unref) t.unref(); return; }
            const flash = this.open.drop(keyOf(old.trip, old.seq)), done = () => { if (this._whole(old)) this._keepLedger(); };
            // (on the flash its name goes for good before the next start forgets that it is counted)
            if (flash) syncDir(this.fs, flash).then(done, done); else done();
        });
        go();
    }

    _validSeg(seg) {
        if (!seg || typeof seg !== 'object') return false;
        const m = seg.meta, b = seg.body;
        if (!m || typeof m !== 'object' || typeof m.trip !== 'string' || !F.TRIP_RE.test(m.trip) || !isInt(m.seq, 0, F.MAX_SEQ)) return false;
        if (typeof b !== 'string' || b.length > MAX_BODY) return false;
        const lead = F.LEAD_COLS.join(','), start = b.slice(0, lead.length + 1);
        if (start !== lead + ',' && start !== lead + '\n') return false;
        const nl = b.indexOf('\n');
        return nl > 0 && nl < b.length - 1;   // a header and at least one row
    }

    _pump() {
        try {
            if (!this._isReady || this._job || this._wiping || !this._pending.length) return;
            const job = this._pending.shift();
            job.superseded = false; job.done = false;
            this._job = job;
            job.promise = this._write(job).then(null, (e) => { this._fail('write', 'write', e); job.why = job.why || 'write'; return false; }).then((ok) => {
                job.done = true;
                if (this._job === job) this._job = null;
                if (ok || this._aborted(job)) { this._pump(); return; }
                // it stays, with its copy, and the order with it
                this._pending.unshift(job);
                while (this._pending.length > MAX_PENDING) this._over();
                this._cover();
                this._owe();
            });
        } catch (e) { this._job = null; this._err('pump', e); }
    }

    /** Give a job its n, name and text (once; the exit flush reuses them, so the name never changes). */
    _prepare(job) {
        if (job.name) return true;
        const meta = Object.assign({}, job.meta);
        if (meta.v === undefined) meta.v = F.VERSION;
        meta.n = this._next;
        if (this.car) meta.car = this.car;
        meta.lost = this._lostTrip.get(meta.trip) || 0;
        const name = F.segmentName(meta.n, meta.trip, meta.seq);
        if (!name) return false;
        this._next++;
        job.n = meta.n;
        job.name = name;
        job.trip = meta.trip;
        job.seq = meta.seq;
        job.final = meta.final === true;
        const body = job.body.charCodeAt(job.body.length - 1) === 10 ? job.body : job.body + '\n';
        job.text = F.metaLine(meta) + '\n' + body;
        return true;
    }

    _gzip(text) {
        return new Promise((resolve) => {
            try {
                this.zlib.gzip(Buffer.from(text, 'utf8'), { level: 6 }, (err, buf) => resolve({ err: err || null, val: buf }));
            } catch (e) { resolve({ err: e, val: null }); }
        });
    }

    _aborted(job) { return job.superseded || job.gen !== this._gen; }

    /** -> true: it lies in q/. false: it does not, job.why says why. */
    async _write(job) {
        if (this._aborted(job)) return false;
        if (!this._prepare(job)) { job.why = 'write'; this._fail('write', 'name', codeErr('EINVAL', 'no name')); return false; }
        if (!job.gz) {
            const gz = await this._gzip(job.text);
            if (this._aborted(job)) return false;
            if (gz.err || !Buffer.isBuffer(gz.val)) { job.why = 'write'; this._fail('write', 'gzip', gz.err); return false; }
            job.gz = gz.val;
        }
        let erased = null;
        while (this._capped(job.gz.length) && !this._aborted(job)) { if (!await this._erase(job, 'cap')) break; erased = 'cap'; }
        if (this._aborted(job)) return false;
        job.freed = 0;
        let err = await this._writeFile(job);
        const need = blocks(job.gz.length) + 2 * BLOCK;
        while (noRoom(err) && !this._futile && job.freed < need && this._q.length && !this._aborted(job)) {
            if (!await this._erase(job, 'flash')) break;
            erased = 'flash';
            err = await this._writeFile(job);
        }
        if (this._aborted(job)) return false;
        if (err) {
            if (noRoom(err) && job.freed >= need) this._futile = FUTILE;
            job.why = noRoom(err) ? 'full' : 'write';
            if (!noRoom(err)) this._tight = null;
            this._fail(noRoom(err) ? 'no_space' : 'write', noRoom(err) ? 'no_space' : 'write', err);
            return false;
        }
        insertByN(this._q, { name: job.name, n: job.n, trip: job.trip, seq: job.seq, bytes: job.gz.length, final: job.final });
        if (job.final) this._fin.add(job.n);
        this._tight = job.final && !this._trip && !this._pending.length ? null : erased;         // (the trip has ended: nothing is erased any more)
        this._futile = 0;
        this._state = 'ok';
        this._why = null;
        const key = keyOf(job.trip, job.seq), kept = !this._whole(job) || await this.ledger.save();
        if (this.ledger.owed) this._owe();
        if (!kept && job.cut) { this._tail.push(key); this._owe(); } else { const copyOn = this.open.drop(key); if (copyOn) await syncDir(this.fs, copyOn); }
        this._saveIndex();
        this._emitQueue();
        this._changed();
        return true;
    }

    /** What q/ and bad/ take of the flash. */
    _used() { return this._q.concat(this._bad).reduce((s, e) => s + blocks(e.bytes), 0); }
    /** A piece of so many bytes goes over the app's own room, and erasing what is not sent yet makes it fit. */
    _capped(bytes) { const n = blocks(bytes); return this._q.length > 0 && this._used() + n > this.cap && this._bad.reduce((s, e) => s + blocks(e.bytes), 0) + n <= this.cap; }
    /** No room (why: 'flash' | 'cap'): the oldest unsent piece goes. -> false: none went. */
    async _erase(job, why) {
        const v = this._q[0], o = { trip: v.trip, seq: v.seq, bytes: v.bytes };
        this._err('no_space', null, (why === 'cap' ? 'the room of this app is used up' : 'the flash is full') + ': the oldest unsent piece goes');
        if (!await this._letGo('room', o)) return false;
        const i = this._q.indexOf(v);
        if (i < 0) { this._uncount('room', o); this._keepLedger(); this._saveIndex(); return true; }        // (sent meanwhile)
        this._q.splice(i, 1);
        const r = await call(this.fs, 'unlink', [this._p('q', v.name)]);
        if (r.err && r.err.code !== 'ENOENT') {
            this._err('erase', r.err);
            this._uncount('room', o);
            this._keepLedger();
            insertByN(this._q, v);
            this._saveIndex();
            return false;
        }
        await syncDir(this.fs, this._p('q'));
        // (a file system that needs a new block for a write in place had none for the count before: there is one now)
        if (this.ledger.owed) { await this.ledger.save(); if (this.ledger.owed) this._owe(); }
        this._late.set(v.name, o);
        if (this._late.size > 32) this._late.delete(this._late.keys().next().value);
        this._fin.delete(v.n);
        job.freed += blocks(v.bytes);
        this._tight = why;
        this._saveIndex();
        this._changed();
        return true;
    }

    /** One try: tmp/<name>.<pid> 'wx' 0600, write, fsync, close, rename into q/, fsync q/. null when done (or aborted). */
    async _writeFile(job) {
        const fs = this.fs;
        const tmp = this._p('tmp', job.name + '.' + this.pid);
        job.tmp = tmp;            // known before the open: an exit flush removes it whatever step the exit caught
        let r = await call(fs, 'open', [tmp, 'wx', FILE_MODE]);
        if (r.err && r.err.code === 'EEXIST') {
            await call(fs, 'unlink', [tmp]);
            r = await call(fs, 'open', [tmp, 'wx', FILE_MODE]);
        }
        if (r.err) { job.tmp = null; return r.err; }
        const fd = r.val;
        let err = await writeAll(fs, fd, job.gz);
        if (!err) err = (await call(fs, 'fsync', [fd])).err;
        const c = await call(fs, 'close', [fd]);
        if (!err) err = c.err;
        if (!err && this._aborted(job)) { if (!job.superseded) await call(fs, 'unlink', [tmp]); return null; }
        if (!err) err = (await call(fs, 'rename', [tmp, this._p('q', job.name)])).err;
        if (err) {
            if (!job.superseded) await call(fs, 'unlink', [tmp]);
            job.tmp = null;
            return err;
        }
        job.tmp = null;
        await syncDir(fs, this._p('q'));
        return null;
    }

    /**
     * flushSync(seg): at exit. Writes, synchronously and in order, the segment being written (under its name), the
     * waiting ones, then seg ({ meta, body } as for add(); null for none). Returns { written, error: null | 'no_space' |
     * 'write' }. Never throws. The store stays usable after it.
     */
    flushSync(seg) {
        const out = { written: 0, error: null };
        try {
            const items = [];
            const job = this._job;
            if (job && !job.done && !this._aborted(job)) { job.superseded = true; items.push(job); }
            this._pending.forEach((p) => items.push(p));
            this._pending = [];
            if (seg && this._validSeg(seg)) { this.open.close(keyOf(seg.meta.trip, seg.meta.seq), seg.meta); items.push(this._job0(seg)); }
            else if (seg) out.error = 'write';
            if (!items.length) {
                if (this._isReady) this._saveIndexSync();
                return out;
            }
            this._mkdirsSync();
            this._scanSync();
            if (!this.car) this._loadCarSync();
            items.forEach((it) => {
                const e = this._writeSync(it);
                if (e) out.error = out.error || e; else out.written++;
            });
            syncDirSync(this.fs, this._p('q'));
            this.ledger.saveSync();
            this._saveIndexSync();
            this._changed();
        } catch (e) {
            this._err('flush', e);
            out.error = out.error || 'write';
        }
        return out;
    }

    /** At the exit there is no other time: what the flash does not take now is counted, and its copy stays (the next start of this app may find it, and takes the count back). */
    _writeSync(it) {
        const fs = this.fs;
        let tmp = null, fd = null;
        const clean = () => {
            if (fd !== null) { try { fs.closeSync(fd); } catch (e) { /* failing */ } fd = null; }
            if (tmp) { try { fs.unlinkSync(tmp); } catch (e) { /* failing */ } tmp = null; }
        };
        try {
            if (!this._prepare(it)) throw codeErr('EINVAL', 'no name');
            const gz = it.gz || this.zlib.gzipSync(Buffer.from(it.text, 'utf8'), { level: 6 });
            const once = () => {
                try {
                    tmp = this._p('tmp', it.name + '.' + this.pid + '.s');
                    try { fd = fs.openSync(tmp, 'wx', FILE_MODE); } catch (e) {
                        if (!e || e.code !== 'EEXIST') throw e;
                        fs.unlinkSync(tmp);
                        fd = fs.openSync(tmp, 'wx', FILE_MODE);
                    }
                    writeAllSync(fs, fd, gz);
                    fs.fsyncSync(fd);
                    const f = fd;
                    fd = null;
                    fs.closeSync(f);
                    fs.renameSync(tmp, this._p('q', it.name));
                    tmp = null;
                    return null;
                } catch (e) { clean(); return e || codeErr('EIO'); }
            };
            const erase = () => {
                const v = this._q[0], o = { trip: v.trip, seq: v.seq, bytes: v.bytes };
                if (!this._letGoSync('room', o)) return false;
                try { fs.unlinkSync(this._p('q', v.name)); } catch (e) { if (!e || e.code !== 'ENOENT') { this._uncount('room', o); return false; } }
                syncDirSync(fs, this._p('q'));
                this._q.shift();
                this._fin.delete(v.n);
                it.freed = (it.freed || 0) + blocks(v.bytes);
                return true;
            };
            while (this._capped(gz.length) && erase()) { /* the next one */ }
            it.freed = 0;
            let err = once();
            const need = blocks(gz.length) + 2 * BLOCK;
            while (noRoom(err) && !this._futile && it.freed < need && this._q.length && erase()) err = once();
            if (err) throw err;
            // the async write's own tmp file, if the exit caught it half way
            if (it.tmp) { try { fs.unlinkSync(it.tmp); } catch (e) { /* not there */ } it.tmp = null; }
            if (!this._q.some((x) => x.name === it.name)) insertByN(this._q, { name: it.name, n: it.n, trip: it.trip, seq: it.seq, bytes: gz.length, final: it.final });
            if (it.final) this._fin.add(it.n);
            this._whole(it);
            this.open.drop(keyOf(it.trip, it.seq));
            return null;
        } catch (e) {
            clean();
            // (one that was counted at the exit before is not counted again)
            if (it.counted) this.ledger.going(keyOf(it.trip, it.seq), noRoom(e) ? 'full' : 'write', true); else this._count(noRoom(e) ? 'full' : 'write', { trip: it.trip, seq: it.seq, bytes: 0 });
            this._whole(it);
            this._state = 'error';
            this._why = noRoom(e) ? 'no_space' : 'write';
            this._err('flush', e);
            return this._why;
        }
    }

    /* ---------------- the uploader's side ---------------- */

    /** The segments waiting in q/, oldest first: [{ name, n, trip, seq, bytes, final }] (copies). */
    list() {
        try { return this._q.map(copyEntry); } catch (e) { return []; }
    }

    /**
     * read(name, cb(err, buf)) -> also a Promise of { err, buf }: the gzip bytes of a waiting segment. err.code ENOENT
     * when it is not (or no longer: the ring took it) in q/, EINVAL for a name that is not a segment's.
     */
    read(name, cb) {
        return new Promise((resolve) => {
            const done = (err, buf) => {
                if (typeof cb === 'function') { try { cb(err, buf); } catch (e) { this._err('read callback', e); } }
                resolve({ err, buf });
            };
            try {
                if (!F.parseName(name)) { setImmediate(() => done(codeErr('EINVAL', 'not a segment name'))); return; }
                if (!this._q.some((x) => x.name === name)) { setImmediate(() => done(codeErr('ENOENT', 'not waiting'))); return; }
                this.fs.readFile(this._p('q', name), (err, buf) => done(err || null, err ? undefined : buf));
            } catch (e) { setImmediate(() => done(e)); }
        });
    }

    /**
     * markSent(name): the server has it (2xx): out of list() at once, counted, lastSentAt = now, then deleted.
     * A name not waiting (the ring took it meanwhile, or sent twice) changes nothing: false, no error.
     */
    markSent(name) {
        try {
            if (!F.parseName(name)) return Promise.resolve(false);
            const i = this._q.findIndex((x) => x.name === name), late = this._late.get(name);
            if (i < 0 && late) {          // erased while it was on its way, and the server has it: no loss
                this._late.delete(name);
                this._uncount('room', late);
                this._index.sent++;
                this._keepLedger();
                this._saveIndex();
                this._changed();
                return Promise.resolve(true);
            }
            if (i < 0) return Promise.resolve(false);
            const e = this._q.splice(i, 1)[0];
            this._fin.delete(e.n);
            this._index.sent++;
            this._index.lastSentAt = this.now();
            this._changed();
            // (the name first, then index.json: its sync takes the name along, and a loss of power does not bring back a piece that the server has)
            return call(this.fs, 'unlink', [this._p('q', name)]).then((r) => {
                if (r.err && r.err.code !== 'ENOENT') this._err('unlink', r.err);
                this._saveIndex();
                return true;
            });
        } catch (x) { this._err('markSent', x); return Promise.resolve(false); }
    }

    /** markBad(name, why): the server refused it for good: into bad/ (out of list() at once); where that fails it stays in q/, marked, and is kept all the same. */
    markBad(name, why) {
        try {
            if (!F.parseName(name)) return Promise.resolve(false);
            const i = this._q.findIndex((x) => x.name === name);
            if (i < 0) return Promise.resolve(false);
            const e = this._q.splice(i, 1)[0];
            insertByN(this._bad, e);
            const code = String(why === undefined || why === null ? '' : why).replace(/[^A-Za-z0-9_]/g, '').slice(0, 32) || '-';
            this._say('info', 'rec store: the server refused segment ' + e.n + ' for good (' + code + ')');
            this._saveIndex();
            this._changed();
            return call(this.fs, 'rename', [this._p('q', name), this._p('bad', name)]).then((r) => {
                if (!r.err) return true;
                this._err('markBad', r.err);
                e.at = 'q';
                this._saveIndex();
                this._changed();
                return false;
            });
        } catch (x) { this._err('markBad', x); return Promise.resolve(false); }
    }

    /** onQueue(fn): fn() when a segment lands in q/ (and once after start when q/ is not empty). Returns an unsubscribe. */
    onQueue(fn) { return this._listen(this._queueFns, fn); }

    /** onChange(fn): fn() after anything stats() shows changed. Returns an unsubscribe. */
    onChange(fn) { return this._listen(this._changeFns, fn); }

    _listen(list, fn) {
        if (typeof fn !== 'function') return () => {};
        list.push(fn);
        return () => { const i = list.indexOf(fn); if (i >= 0) list.splice(i, 1); };
    }

    /**
     * stats() -> { state: 'off' | 'starting' | 'ok' | 'error', why: null | 'no_space' | 'write', ready, bytes, cap, capEff,
     *   segs, trips, unsentSegs, unsentBytes, sentSegs, badSegs, badBytes, lostSegs, lostBytes, lastSentAt, pending, car;
     *   0.46.0: unsentTrips; erasedSegs, erasedTrips (all that was lost since he last cleared the line, each trip once), lost: { room, full, write, end, gap, old: { p, t }, ends: [utc ms] }
     *   (rec_keep.js view()), full (the last write of the trip under way had to erase), tight (null | 'flash' | 'cap': for which room), used (the blocks of q/ and bad/, of cap) }.
     *   lostSegs: the sum, until «Стереть всё»
     */
    stats() {
        try {
            const all = this._q.concat(this._bad);
            const trips = new Set(all.map((e) => e.trip));
            const qb = sum(this._q), bb = sum(this._bad), l = this.ledger.view();
            return {
                state: this._state, why: this._why, ready: this._isReady,
                bytes: qb + bb, used: this._used(), cap: this.cap, capEff: this.cap, full: this._tight !== null, tight: this._tight,
                segs: all.length, trips: trips.size,
                unsentSegs: this._q.length, unsentBytes: qb,
                sentSegs: this._index.sent, badSegs: this._bad.length, badBytes: bb,
                lostSegs: l.all.segs, lostBytes: l.all.bytes, unsentTrips: new Set(this._q.map((e) => e.trip)).size,
                erasedSegs: l.segs, erasedTrips: l.trips, lost: l,
                lastSentAt: this._index.lastSentAt,
                pending: this._pending.length + (this._job && !this._job.done ? 1 : 0),
                car: this.car
            };
        } catch (e) {
            return { state: 'error', why: 'write', ready: false, bytes: 0, used: 0, cap: this.cap, capEff: this.cap, segs: 0, trips: 0, unsentSegs: 0, unsentBytes: 0,
                sentSegs: 0, badSegs: 0, badBytes: 0, lostSegs: 0, lostBytes: 0, unsentTrips: 0, erasedSegs: 0, erasedTrips: 0, lost: null, full: false, tight: null, lastSentAt: null, pending: 0, car: null };
        }
    }

    /**
     * wipe() -> Promise of { ok, error }: the owner's «Стереть всё». Drops what waits in memory, lets the write in
     * progress finish, then deletes everything in q/, bad/ and tmp/. car.json, server.json and the counters stay.
     */
    wipe() {
        try {
            if (this._wiping) return this._wiping;
            this._gen++;
            this._pending = [];
            const job = this._job;
            const run = async () => {
                if (this._started) await this.ready;
                if (job && job.promise) await job.promise;
                let failed = null;
                for (const sub of ['q', 'bad', 'tmp']) {
                    const d = await call(this.fs, 'readdir', [this._p(sub)]);
                    if (d.err) { if (d.err.code !== 'ENOENT') failed = d.err; continue; }
                    if (!Array.isArray(d.val)) continue;
                    for (const name of d.val) {
                        const r = await call(this.fs, 'unlink', [this._p(sub, name)]);
                        if (r.err && r.err.code !== 'ENOENT') failed = r.err;
                    }
                }
                this._q = [];
                this._bad = [];
                this._fin.clear();
                this._lostTrip.clear();
                this._late.clear();
                this.open.dropAll();
                this.ledger.clear(true);
                this.ledger.d.open = this.ledger.d.open.filter((m) => m.trip === this._trip);
                this._tight = null;
                this._tail = [];
                this._futile = 0;
                await this.ledger.save();
                if (this.ledger.owed) this._owe();
                if (this._state === 'error') { this._state = this._isReady ? 'ok' : this._state; this._why = null; }
                this._saveIndex();
                if (failed) { this._err('wipe', failed); return { ok: false, error: 'write' }; }
                this._say('info', 'rec store: wiped');
                return { ok: true, error: null };
            };
            this._wiping = run().then(null, (e) => { this._err('wipe', e); return { ok: false, error: 'write' }; }).then((r) => {
                this._wiping = null;
                this._changed();
                this._pump();
                return r;
            });
            return this._wiping;
        } catch (e) {
            this._err('wipe', e);
            return Promise.resolve({ ok: false, error: 'write' });
        }
    }
}

RecStore.DEFAULT_CAP = DEFAULT_CAP;
RecStore.MIN_CAP = MIN_CAP;
RecStore.RETRY_MS = RETRY_MS;
RecStore.MAX_PENDING = MAX_PENDING;
RecStore.SUBDIRS = SUBDIRS;
RecStore.writeFileAtomic = writeFileAtomic;
RecStore.writeFileAtomicSync = writeFileAtomicSync;
RecStore.TMP_SIBLING_RE = TMP_SIBLING_RE;

module.exports = RecStore;
