'use strict';
/**
 * rec_keep.js - what of a trip must not go without a word (Cat Clusters 0.46.0; rec_store.js is its only user): the count of what was lost, and the copy
 * of the piece that is being recorded.
 *
 * Ledger: <rec>/lost.a and lost.b, SIZE bytes each from the day they are made, written over in place one after the other (a full flash refuses a new file, not
 * the bytes of one that is there), and a third copy beside the open pieces in /dev/shm, for a death of the app while the flash takes nothing. Each has a number
 * that grows and a checksum: the whole one with the largest number counts, so a write torn by a power cut leaves the one before. What either of the two did not
 * take is owed: the store tries that file again until both hold the same, for the other may be torn tomorrow. The one that is behind is written first, and the only
 * good one never in place while there is room to write it anew. In it, since he last cleared the line:
 *   n       reason -> { p: pieces, t: trips, last: { trip: pieces } }, the reasons kept apart:
 *             room   erased, for the flash had no room for the next piece        full   not written at all: no room
 *             write  not written though there was room (a write error)           end    the end of a trip, lost at a sudden death or power cut
 *             gap    the app died in a trip and the copy was there: only the last seconds are missing (no piece)
 *             old    what index.json counted before this file was there
 *   ends    when the trips of `end` began (utc ms or null), the last few
 *   all     { segs, bytes } ever lost, until «Стереть всё»
 *   open    the trips under way or not yet whole on the flash: [{ trip, utc, boot, bare: no copy of the piece being recorded can be kept, hold: [[seq,
 *           why, 1: it was the last, 1: it is counted already]] the closed pieces that wait because a write failed, told: the reason that is counted for it already,
 *           'part': a piece of it is counted, of which a part came to light }]
 *   going   [[key, reason, 1: only a part of it is there, and the count stands]] counted, and perhaps still there (the count is written before the piece goes): the next start looks, and takes back what is
 *
 * OpenPieces: a file for each piece that is not in q/ yet, <trip>_<seq>.open: '#open {meta}', the header, the rows as they come, '#end {meta}' once closed.
 * One that a start has closed for the last run has `cut` in that meta, the reason why rows of it are missing (never in the piece itself): should the count of it lie nowhere yet
 * when this run ends too, the next start counts by that.
 * In /dev/shm/<app>-open, 0700 and ours, each file 0600: a trip has positions, and every app of the car can read /dev/shm. Where that takes nothing, in
 * <rec>/open on the flash, without fsync. A folder that is somebody else's or a link is not used.
 *
 * Nothing here throws. Plain Node 8 (the car's 8.16.2); core modules only.
 */
const path = require('path');
const crypto = require('crypto');
const F = require('./rec_format');
const { writeFileAtomic, writeFileAtomicSync, call, isInt } = require('./atomic');

const SIZE = 4096, LAST = 12, ENDS = 3, GOING_MAX = 12;
// the marks of trips: as many as closed pieces may wait in memory (rec_store.js MAX_PENDING, each may be a trip of its own), the one being recorded and the one let go of.
// All of them, with the names this app gives (20 letters) and every reason, fit SIZE (rec_check.js 9)
const MAX_PENDING = 10, OPEN_MAX = MAX_PENDING + 2;
const REASONS = ['room', 'full', 'write', 'end', 'gap', 'old'];
const plain = (o) => !!o && typeof o === 'object' && !Array.isArray(o);
const num = (v) => (isInt(v, 0, 1e12) ? v : 0);
const keyOf = (trip, seq) => trip + '_' + seq;
const KEY_RE = /^([A-Za-z0-9][A-Za-z0-9-]{5,63})_(\d{1,6})$/;
const sumOf = (text) => crypto.createHash('sha1').update(text).digest('hex').slice(0, 8);

const empty = () => ({ v: 1, s: 0, n: {}, ends: [], all: { segs: 0, bytes: 0 }, open: [], going: [] });

/** What lies in one of the three files, or null: torn, not such a file, none. */
function decode(buf) {
    try {
        const t = buf.toString('utf8'), i = t.indexOf(' ');
        if (i !== 8) return null;
        const body = t.slice(9).replace(/\s+$/, '');
        if (sumOf(body) !== t.slice(0, 8)) return null;
        const j = JSON.parse(body);
        if (!plain(j) || j.v !== 1 || !isInt(j.s, 0, 1e15)) return null;
        const d = empty();
        d.s = j.s;
        REASONS.forEach((r) => {
            const x = plain(j.n) ? j.n[r] : null;
            if (!plain(x)) return;
            const last = {};
            if (plain(x.last)) Object.keys(x.last).filter((t2) => F.TRIP_RE.test(t2)).slice(-LAST).forEach((t2) => { last[t2] = num(x.last[t2]); });
            d.n[r] = { p: num(x.p), t: num(x.t), last };
        });
        if (Array.isArray(j.ends)) d.ends = j.ends.filter((x) => x === null || isInt(x, 0, 1e15)).slice(-ENDS);
        if (plain(j.all)) d.all = { segs: num(j.all.segs), bytes: num(j.all.bytes) };
        if (Array.isArray(j.open)) d.open = j.open.filter((x) => plain(x) && typeof x.trip === 'string' && F.TRIP_RE.test(x.trip)).slice(-OPEN_MAX)
            .map((x) => ({ trip: x.trip, utc: isInt(x.utc, 0, 1e15) ? x.utc : null, boot: typeof x.boot === 'string' ? x.boot : '', bare: x.bare === true,
                hold: Array.isArray(x.hold) ? x.hold.filter((h) => Array.isArray(h) && isInt(h[0], 0, F.MAX_SEQ) && (h[1] === 'full' || h[1] === 'write')).slice(-16) : [], told: REASONS.indexOf(x.told) >= 0 || x.told === 'part' ? x.told : null }));
        if (Array.isArray(j.going)) d.going = j.going.filter((x) => Array.isArray(x) && KEY_RE.test(x[0]) && REASONS.indexOf(x[1]) >= 0).slice(-GOING_MAX);
        return d;
    } catch (e) { return null; }
}
function encode(d) {
    for (let keep = LAST; ; keep = keep >> 1) {
        const c = Object.assign({}, d, { n: {} });
        Object.keys(d.n).forEach((r) => { const x = d.n[r], last = {}; (keep ? Object.keys(x.last).slice(-keep) : []).forEach((t) => { last[t] = x.last[t]; }); c.n[r] = { p: x.p, t: x.t, last }; });
        const body = JSON.stringify(c), text = sumOf(body) + ' ' + body;
        if (Buffer.byteLength(text) < SIZE || keep === 0) { const b = Buffer.alloc(SIZE, 32); b.write(text, 0, SIZE - 1); b[SIZE - 1] = 10; return b; }
    }
}

class Ledger {
    /** o: fs, files (the two on the flash), third(make) -> the path of the copy in /dev/shm or null, pid. Touches no disk before load(). */
    constructor(o) {
        this.fs = o.fs; this.files = o.files; this.third = o.third || (() => null); this.pid = o.pid;
        this.d = empty(); this.loaded = false; this.found = false;
        this.at = [null, null];          // the number that lies in each of the two, null: none, or torn
        this.buf = null;                 // what was written last
        this.owed = false;               // what is counted here does not lie in both of them yet
        this.busy = null; this.again = null;
    }
    load() {
        if (this.loaded) return this;
        this.loaded = true;
        const now = this.d, third = this.third(false);
        let best = null;
        this.files.concat(third ? [third] : []).forEach((f, i) => { let d = null; try { d = decode(this.fs.readFileSync(f)); } catch (e) { d = null; } if (i < 2) this.at[i] = d ? d.s : null; if (d && (!best || d.s > best.s)) best = d; });
        this.found = !!best;
        if (best) {
            // (what was counted before this read)
            this.d = best;
            now.open.forEach((x) => { if (!this.mark(x.trip)) best.open.push(x); });
            REASONS.forEach((r) => { const x = now.n[r]; if (x) Object.keys(x.last).forEach((t) => this.add(r, t, 0, x.last[t])); });
        }
        return this;
    }
    /** The next number and the copy in /dev/shm -> { buf, s, there }. Nothing new, and one of the two did not take the last: the same again, for that one alone. */
    _next() {
        const d = this.d, third = this.third(true);
        if (!this.owed || !this.buf || !encode(d).equals(this.buf)) { d.s++; this.buf = encode(d); }
        const buf = this.buf;
        // (/dev/shm full: a new file is refused, the bytes of the one that is there are not)
        return { buf, s: d.s, there: !!third && (writeFileAtomicSync(third, buf, { fs: this.fs, pid: this.pid }) === null || this._overSync(third, buf)) };
    }
    /** Those of the two that do not hold the number s: the one that is further behind first, then by turns. */
    _turn(s) { const i = this._behind(0) ? 0 : this._behind(1) ? 1 : s % 2; return [i, 1 - i].filter((k) => this.at[k] !== s); }
    _behind(i) { const a = this.at[i], b = this.at[1 - i]; return b !== null && (a === null || a < b); }
    /** r: true: it is written, false: not touched, null: who knows. */
    _put(i, s, r) { this.at[i] = r ? s : r === null ? null : this.at[i]; }
    _done(s, there) { this.owed = this.at[0] !== this.d.s || this.at[1] !== this.d.s; return this.at.indexOf(s) >= 0 || there; }
    /** At the first start: both files at their full size, for a full flash refuses a new one later. */
    async make() {
        for (let i = 0; i < 2; i++) { const st = await call(this.fs, 'stat', [this.files[i]]); if (st.err ? st.err.code === 'ENOENT' : st.val.size !== SIZE) { const e = await writeFileAtomic(this.files[i], encode(this.d), { fs: this.fs, pid: this.pid }); this._put(i, this.d.s, e ? false : true); if (e) this.owed = true; } }
    }
    /** -> Promise of true when it lies on the flash, or else in /dev/shm. One write at a time; what changed meanwhile goes with one more. */
    save() {
        if (!this.loaded) return Promise.resolve(false);
        if (this.busy) { if (!this.again) this.again = this.busy.then(() => { this.again = null; return this.save(); }); return this.again; }
        const n = this._next(), run = async () => {
            // (the other one holds less: a new file in the place of this one, for a write in place that is cut short would be the end of both)
            for (const i of this._turn(n.s)) this._put(i, n.s, (this._behind(1 - i) && await writeFileAtomic(this.files[i], n.buf, { fs: this.fs, pid: this.pid }) === null) || await this._over(this.files[i], n.buf));
            this.busy = null;
            return this._done(n.s, n.there);
        };
        this.busy = run().then(null, () => { this.busy = null; this.owed = true; return n.there; });
        return this.busy;
    }
    async _over(file, buf) {
        const o = await call(this.fs, 'open', [file, 'r+']);
        // none yet: made once, at its full size
        if (o.err) return o.err.code !== 'ENOENT' ? false : await writeFileAtomic(file, buf, { fs: this.fs, pid: this.pid }) === null || null;
        let at = 0, err = null;
        while (!err && at < buf.length) { const w = await call(this.fs, 'write', [o.val, buf, at, buf.length - at, at]); err = w.err || (w.val > 0 ? null : new Error('short')); at += w.val || 0; }
        if (!err) err = (await call(this.fs, 'fsync', [o.val])).err;
        const c = await call(this.fs, 'close', [o.val]);
        return (!err && !c.err) || null;
    }
    /** At the exit. */
    saveSync() {
        if (!this.loaded) return false;
        const n = this._next();
        for (const i of this._turn(n.s)) this._put(i, n.s, (this._behind(1 - i) && writeFileAtomicSync(this.files[i], n.buf, { fs: this.fs, pid: this.pid }) === null) || this._overSync(this.files[i], n.buf));
        return this._done(n.s, n.there);
    }
    _overSync(file, buf) {
        let fd = null, open = false;
        try {
            fd = this.fs.openSync(file, 'r+'); open = true;
            let at = 0;
            while (at < buf.length) { const n = this.fs.writeSync(fd, buf, at, buf.length - at, at); if (!(n > 0)) throw new Error('short'); at += n; }
            this.fs.fsyncSync(fd);
            const f = fd; fd = null;
            this.fs.closeSync(f);
            return true;
        } catch (e) {
            if (fd !== null) { try { this.fs.closeSync(fd); } catch (x) { /* failing */ } }
            return open ? null : !e || e.code !== 'ENOENT' ? false : writeFileAtomicSync(file, buf, { fs: this.fs, pid: this.pid }) === null || null;
        }
    }

    /** One piece more (p 1), or only the word on a trip (p 0), for this reason. */
    add(why, trip, bytes, p) {
        const x = this.d.n[why] || (this.d.n[why] = { p: 0, t: 0, last: {} }), n = p === undefined ? 1 : p;
        x.p += n;
        if (typeof trip === 'string' && F.TRIP_RE.test(trip)) {
            if (!Object.prototype.hasOwnProperty.call(x.last, trip)) { x.t++; x.last[trip] = 0; }
            x.last[trip] += n;
            const ks = Object.keys(x.last);
            if (ks.length > LAST) delete x.last[ks[0]];
        }
        this.d.all.segs += n;
        this.d.all.bytes += num(bytes);
    }
    /** It was there after all. */
    take(why, trip, bytes, p) {
        const x = this.d.n[why], n = p === undefined ? 1 : p;
        if (!x) return;
        x.p = Math.max(0, x.p - n);
        if (Object.prototype.hasOwnProperty.call(x.last, trip)) { x.last[trip] -= n; if (x.last[trip] <= 0) { delete x.last[trip]; x.t = Math.max(0, x.t - 1); } }
        if (!x.p && !x.t) delete this.d.n[why];
        this.d.all.segs = Math.max(0, this.d.all.segs - n);
        this.d.all.bytes = Math.max(0, this.d.all.bytes - num(bytes));
    }
    going(key, why, part) { this.d.going = this.d.going.concat([part ? [key, why, 1] : [key, why]]).slice(-GOING_MAX); }
    gone(key) { this.d.going = this.d.going.filter((x) => x[0] !== key); }

    /* the trips under way */
    mark(trip) { return this.d.open.find((x) => x.trip === trip) || null; }
    open(trip, utc, boot) { if (!this.mark(trip)) this.d.open = this.d.open.concat([{ trip, utc: isInt(utc, 0, 1e15) ? utc : null, boot: boot || '', bare: false, hold: [], told: null }]).slice(-OPEN_MAX); }
    close(trip) { const was = this.d.open.length; this.d.open = this.d.open.filter((x) => x.trip !== trip); return this.d.open.length !== was; }
    end(trip, utc) { this.add('end', trip, 0); this.d.ends = this.d.ends.concat([utc]).slice(-ENDS); }

    /** He has read it. wiped: «Стереть всё», the sum goes as well. */
    clear(wiped) { this.d.n = {}; this.d.ends = []; if (wiped) { this.d.all = { segs: 0, bytes: 0 }; this.d.going = []; } }
    /** { room: { p, t }, full, write, end, gap, old: the same, ends: [utc], segs, trips (each once, as far as the last ones tell), all: { segs, bytes } } */
    view() {
        const d = this.d, out = { ends: d.ends.slice(), segs: 0, trips: 0, all: Object.assign({}, d.all) }, seen = {};
        REASONS.forEach((r) => {
            const x = d.n[r];
            out[r] = { p: x ? x.p : 0, t: x ? x.t : 0 };
            if (!x) return;
            out.segs += x.p;
            const ks = Object.keys(x.last);
            out.trips += Math.max(0, x.t - ks.length) + ks.filter((t) => !seen[t]).length;
            ks.forEach((t) => { seen[t] = true; });
        });
        return out;
    }
}

class OpenPieces {
    /** o: fs, dirs (the one in /dev/shm first), pid. Touches no disk before the first call. */
    constructor(o) { this.fs = o.fs; this.dirs = o.dirs || []; this.at = {}; }
    /** A folder of ours that nobody else can look into: made, or set right. */
    _folder(dir, make) {
        const fs = this.fs;
        try {
            let st = null;
            try { st = fs.lstatSync(dir); } catch (e) { if (!make || e.code !== 'ENOENT') return false; fs.mkdirSync(dir, 0o700); st = fs.lstatSync(dir); }
            if (!st.isDirectory() || (process.getuid && st.uid !== process.getuid())) return false;
            if ((st.mode & 0o777) !== 0o700) fs.chmodSync(dir, 0o700);
            return true;
        } catch (e) { return false; }
    }
    /** The folder for the ledger's third copy, or null. */
    first(make) { return this.dirs.length > 1 && this._folder(this.dirs[0], make) ? this.dirs[0] : null; }
    _plain(file) { try { return this.fs.lstatSync(file).isFile(); } catch (e) { return false; } }
    _put(file, text, size) {
        const fs = this.fs;
        if (size !== null && !this._plain(file)) return null;
        let fd = null;
        try {
            if (size === null) { try { fs.unlinkSync(file); } catch (e) { /* none */ } fd = fs.openSync(file, 'wx', 0o600); } else fd = fs.openSync(file, 'r+');
            const b = Buffer.from(text, 'utf8');
            let at = 0;
            while (at < b.length) { const n = fs.writeSync(fd, b, at, b.length - at, (size || 0) + at); if (!(n > 0)) throw new Error('short'); at += n; }
            fs.closeSync(fd);
            return (size || 0) + b.length;
        } catch (e) {
            // half a row may be there: what was whole stays whole
            if (fd !== null) { try { fs.ftruncateSync(fd, size || 0); } catch (x) { /* failing */ } try { fs.closeSync(fd); } catch (x) { /* failing */ } }
            if (size === null) { try { fs.unlinkSync(file); } catch (x) { /* none */ } }
            return null;
        }
    }
    /** The rows so far: those not there yet are added. head(): the piece's meta. -> true when all of them lie somewhere. */
    put(key, head, lines) {
        if (!this.dirs.length || !KEY_RE.test(key)) return false;
        const st = this.at[key];
        if (st) {
            const more = lines.slice(st.n), size = more.length ? this._put(st.file, more.join('\n') + '\n', st.size) : st.size;
            if (size !== null) { st.n = lines.length; st.size = size; return true; }
        }
        const all = '#open ' + JSON.stringify(head()) + '\n' + F.segmentBody(F.KEYS, lines);
        for (let i = 0; i < this.dirs.length; i++) {
            const file = path.join(this.dirs[i], key + '.open');
            if (!this._folder(this.dirs[i], true) || (st && st.file === file && this._plain(file))) continue;
            const size = this._put(file, all, null);
            if (size === null) continue;
            if (st && st.file !== file) { try { this.fs.unlinkSync(st.file); } catch (e) { /* none */ } }
            this.at[key] = { file, n: lines.length, size };
            return true;
        }
        return false;
    }
    /** Closed: the whole meta behind the rows, when all of them are there. */
    close(key, meta) { const st = this.at[key]; if (!st || st.n !== meta.rows) return false; const size = this._put(st.file, '#end ' + JSON.stringify(meta) + '\n', st.size); if (size !== null) { st.size = size; st.closed = true; } return size !== null; }
    /** All of it lies there, with its whole meta. */
    full(key) { return !!this.at[key] && this.at[key].closed === true; }
    /** A closed piece that has no whole copy yet, from its text. */
    whole(key, meta, body) {
        const text = '#open ' + JSON.stringify(meta) + '\n' + body + '#end ' + JSON.stringify(meta) + '\n', was = this.at[key];
        if (was) {
            const size = this._put(was.file, body.split('\n').slice(1, -1).slice(was.n).map((l) => l + '\n').join('') + '#end ' + JSON.stringify(meta) + '\n', was.size);
            if (size !== null) { was.n = meta.rows; was.size = size; was.closed = true; return true; }
        }
        for (let i = 0; i < this.dirs.length; i++) {
            const file = path.join(this.dirs[i], key + '.open');
            if ((was && was.file === file) || !this._folder(this.dirs[i], true)) continue;
            const size = this._put(file, text, null);
            if (size === null) continue;
            if (was) { try { this.fs.unlinkSync(was.file); } catch (e) { /* none */ } }
            this.at[key] = { file, n: meta.rows, size, closed: true };
            return true;
        }
        return false;
    }
    /** One of list(): it is this run's now. Its meta becomes whole by close() or whole(), once what is missing of it is counted. */
    own(c) { this.at[c.key] = { file: c.file, n: c.rows, size: c.size, closed: c.closed }; }
    /** -> the folder on the flash when it lay there: its name must be gone for good (syncDir) before the server may have the piece. */
    drop(key) {
        const files = this.at[key] ? [this.at[key].file] : this.dirs.map((d) => path.join(d, key + '.open'));
        delete this.at[key];
        let flash = null;
        files.forEach((f) => { try { this.fs.unlinkSync(f); if (this.dirs.length > 1 && path.dirname(f) === this.dirs[1]) flash = this.dirs[1]; } catch (e) { /* none */ } });
        return flash;
    }
    dropAll() {
        Object.keys(this.at).forEach((k) => this.drop(k));
        this.dirs.forEach((d) => { if (!this._folder(d, false)) return; try { this.fs.readdirSync(d).filter((n) => /\.open$/.test(n)).forEach((n) => { try { this.fs.unlinkSync(path.join(d, n)); } catch (e) { /* so be it */ } }); } catch (e) { /* none */ } });
    }
    /** What lies there from before: [{ key, trip, seq, meta, body, closed, cut }], oldest first; the longer of two. A file that is none of ours is left. */
    list() {
        const out = {};
        this.dirs.forEach((dir) => {
            if (!this._folder(dir, false)) return;
            let names = [];
            try { names = this.fs.readdirSync(dir); } catch (e) { return; }
            names.forEach((name) => {
                const m = /^(.+)\.open$/.exec(name), k = m && KEY_RE.exec(m[1]), file = path.join(dir, name);
                if (!k || this.at[m[1]]) return;
                let p = null;
                try { const st = this.fs.lstatSync(file); if (st.isFile() && st.size <= F.DEFAULTS.maxBytes) p = this._read(this.fs.readFileSync(file, 'utf8')); } catch (e) { p = null; }
                if (!p || (out[m[1]] && out[m[1]].rows >= p.rows)) { if (!p || out[m[1]]) { try { this.fs.unlinkSync(file); } catch (e) { /* so be it */ } } return; }
                if (out[m[1]]) { try { this.fs.unlinkSync(out[m[1]].file); } catch (e) { /* so be it */ } }
                out[m[1]] = Object.assign(p, { key: m[1], trip: k[1], seq: Number(k[2]), file });
            });
        });
        return Object.keys(out).map((k) => out[k]).sort((a, b) => (a.trip === b.trip ? a.seq - b.seq : a.trip < b.trip ? -1 : 1));
    }
    _read(text) {
        const lines = text.slice(0, text.lastIndexOf('\n') + 1).split('\n');
        lines.pop();
        if (lines.length < 3 || lines[0].indexOf('#open ') !== 0 || lines[1] !== F.header(F.KEYS)) return null;
        let meta = JSON.parse(lines[0].slice(6)), closed = false;
        const end = lines.findIndex((l) => l.indexOf('#end ') === 0);
        if (end >= 0) { try { meta = JSON.parse(lines[end].slice(5)); closed = true; } catch (e) { /* as it was opened */ } }
        const rows = lines.slice(2, end >= 0 ? end : undefined), last = rows.length ? Number(rows[rows.length - 1].split(',')[1]) : NaN;
        if (!plain(meta) || !(last >= 0)) return null;
        if (!closed) Object.assign(meta, { rows: rows.length, mono1: last });
        const cut = closed && (meta.cut === 'gap' || meta.cut === 'end') ? meta.cut : null;
        delete meta.cut;
        return { meta, body: F.segmentBody(F.KEYS, rows), rows: rows.length, closed, cut, size: text.lastIndexOf('\n') + 1 };
    }
}

module.exports = { Ledger, OpenPieces, keyOf, REASONS, SIZE, MAX_PENDING, OPEN_MAX, decode, encode };
