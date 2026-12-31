'use strict';
/**
 * store.js - the receiver's files under RECV_DATA (API.md "Storage"):
 *
 *   keys.json                                         keys.js: cars, key hashes, pending pairings
 *   cars/<car>/trips/<trip>/seg/SSSSSS.csv.gz         the segment exactly as uploaded (never changed afterwards)
 *   cars/<car>/trips/<trip>/seg/SSSSSS.json           its summary (trips.js segSummary)
 *   cars/<car>/trips/<trip>/seg/SSSSSS~xxxxxxxx.*     another version of the same seq (other bytes), at most 3
 *   cars/<car>/trips/<trip>/trip.json                 derived, rebuilt from seg/*.json when missing or out of step
 *   cars/<car>/logs/<utc>_<name>.gz                   the car's app logs, the newest ones (pruneLogs())
 *   mine.json                                         keys.js: the cars with the flag «моя машина»
 *   tmp/                                              writes in progress (same file system: rename is atomic)
 *
 * Every file is written tmp ('wx', 0600) -> write -> fsync -> close -> rename -> fsync the folder. The data file goes
 * first, its summary second, trip.json last; a crash in between is repaired at the next start (a segment without its
 * summary gets one, a trip.json out of step is rebuilt, tmp/ is emptied). One lock per trip, so a car's retry that
 * overlaps its first try cannot race it. Folders 0700, files 0600.
 *
 * Disk: the bytes under cars/ are counted at start and on every write. full() says when RECV_MAX_BYTES is reached,
 * or a car has used up its part of it (capWhy), or the file system has less than RECV_MIN_FREE left; then the
 * receiver answers 507 and deletes nothing, unless
 * RECV_ON_FULL=prune (prune(): the oldest trips of the car that sends go; for the cap, never for a full disk).
 *
 * Copies: a car may have two apps that record (Cat Clusters and Cat Link), and both may have recorded one drive. T.copies() tells it from the
 * boot and the car's own clock (nearly all of it is in the longer one too); such a trip's view has `copy`: the id of the trip that is counted instead. It is found from what lies there each
 * time something changed and is written nowhere: a copy stays a trip like any other, and is one again when the longer one is deleted.
 */
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const zlib = require('zlib');
const util = require('util');
const crypto = require('crypto');
const F = require('./format');
const T = require('./trips');
const IO = require('./report_io');
const Files = require('./files');

const gunzip = util.promisify(zlib.gunzip);
const SEG_FILE_RE = /^(\d{6})(?:~([0-9a-f]{8}))?\.(csv\.gz|json)$/;
const LOG_FILE_RE = /^(\d{8}T\d{9}Z)_([A-Za-z0-9._-]{1,64})\.gz$/;
const DIR_MODE = 0o700;
const FILE_MODE = 0o600;
const JSON_MAX = 64 * 1024 * 1024;

const DAY = 86400000;

const pad6 = (n) => String(n).padStart(6, '0');
/** The time in a log's file name: 20261215T083012345Z, so the names sort by it. */
const logStamp = (ms) => new Date(ms).toISOString().replace(/[-:.]/g, '');
const segBase = (seq, variant) => pad6(seq) + (variant ? '~' + variant : '');

/** Of RECV_MAX_BYTES: from here on a car over its equal part waits, so the rest is there for the others (capWhy). */
const SHARE_FROM = 0.9;

class Store {
    constructor(cfg, log) {
        this.cfg = cfg;
        this.log = log;
        this.root = path.resolve(cfg.data);
        this.tmp = path.join(this.root, 'tmp');
        this.cars = path.join(this.root, 'cars');
        this.locks = new Map();
        this.index = new Map();          // 'car/trip' -> { car, trip, view, jsonBytes, spans (trips.js bootSpans) }
        this.stale = new Set();          // cars whose copies are to be found again
        this.logs = new Map();           // car -> bytes of its logs
        this.logsAt = 0;                 // the last sweepLogs()
        this.used = 0;                   // bytes under cars/
        this.statfs = { at: 0, free: null };
        this.health = { ok: false, why: 'starting', at: 0 };
        this.warnedAt = 0;
        this.k = 0;
    }

    /* ---------------- paths ---------------- */

    carDir(car) { return path.join(this.cars, car); }
    tripDir(car, trip) { return path.join(this.cars, car, 'trips', trip); }
    segDir(car, trip) { return path.join(this.tripDir(car, trip), 'seg'); }
    segPath(car, trip, seq, variant, ext) { return path.join(this.segDir(car, trip), segBase(seq, variant) + '.' + ext); }
    logDir(car) { return path.join(this.cars, car, 'logs'); }
    keysPath() { return path.join(this.root, 'keys.json'); }

    /* ---------------- writes ---------------- */

    async mkdirs(dir) {
        await fsp.mkdir(dir, { recursive: true, mode: DIR_MODE });
    }

    async fsyncDir(dir) {
        let fh = null;
        try { fh = await fsp.open(dir, 'r'); await fh.sync(); } catch (e) { /* best effort */ } finally { if (fh) await fh.close().catch(() => {}); }
    }

    /** tmp/<random>.tmp 'wx' 0600 -> write -> fsync -> close -> rename to file -> fsync its folder. Rejects on failure (tmp removed). */
    async writeAtomic(file, data) {
        const tmp = path.join(this.tmp, process.pid + '.' + (++this.k) + '.' + crypto.randomBytes(4).toString('hex') + '.tmp');
        let fh = null;
        try {
            fh = await fsp.open(tmp, 'wx', FILE_MODE);
            await fh.writeFile(data);
            await fh.sync();
            await fh.close();
            fh = null;
            if (this.cfg.hooks && this.cfg.hooks.afterTmpWrite) await this.cfg.hooks.afterTmpWrite(tmp, file);
            await Files.renameOver(tmp, file);
            await this.fsyncDir(path.dirname(file));
        } catch (e) {
            if (fh) await fh.close().catch(() => {});
            await fsp.unlink(tmp).catch(() => {});
            throw e;
        }
    }

    /** fn() under the lock of key; the next one waits for it. */
    withLock(key, fn) {
        const prev = this.locks.get(key) || Promise.resolve();
        const run = prev.then(() => fn());
        const tail = run.then(() => {}, () => {});
        this.locks.set(key, tail);
        tail.then(() => { if (this.locks.get(key) === tail) this.locks.delete(key); });
        return run;
    }

    /* ---------------- start ---------------- */

    /**
     * Folders, a write test (refuses to start when RECV_DATA cannot be written: Error .code 'config'), tmp/ emptied,
     * every trip scanned: missing summaries made again, trip.json rebuilt when out of step, the bytes counted. No single thing that lies there stops it:
     * a file or a dead link in the place of tmp/ or cars/ is put aside (files.js setAside), a trip that cannot be read is logged and left out.
     */
    async open() {
        try {
            await this.mkdirs(this.root);
            for (const dir of [this.tmp, this.cars]) {
                // (tmp/ is emptied below: never what a link there leads to)
                const aside = await (dir === this.tmp ? Files.ownFolder : Files.folderAt)(dir);
                if (aside) this.log.error('odd_place', { name: path.basename(dir), result: aside });
            }
            await this.probe().catch(async () => { await Files.workFolder(this.tmp); await this.probe(); });
        } catch (e) {
            const err = new Error('RECV_DATA (' + this.root + ') is not writable for the receiver (uid ' +
                (process.getuid ? process.getuid() : '?') + '): ' + (e.code || e.message) + '. On the host: sudo chown 1000:1000 data');
            err.code = 'config';
            throw err;
        }
        let removed = 0;
        for (const f of await fsp.readdir(this.tmp)) {
            await fsp.rm(path.join(this.tmp, f), { recursive: true, force: true }).catch(() => {});
            removed++;
        }
        let rebuilt = 0, trips = 0;
        for (const car of await this.ls(this.cars)) {
            if (!F.CAR_RE.test(car)) continue;
            await this.withLogs(car, () => this.pruneLogs(car));
            for (const trip of await this.ls(path.join(this.cars, car, 'trips'))) {
                if (!F.TRIP_RE.test(trip)) continue;
                const r = await this.scanTrip(car, trip).catch((e) => { this.log.error('trip_scan', { car, trip, code: e.code || 'error' }); return { ok: false, rebuilt: false }; });
                if (r.rebuilt) rebuilt++;
                if (r.ok) trips++;
            }
        }
        this.logsAt = this.cfg.now();
        this.health = { ok: true, why: null, at: this.cfg.now() };
        await this.checkHealth(true);
        return { trips, rebuilt, removed, used: this.used };
    }

    async ls(dir) {
        try { return (await fsp.readdir(dir)).sort(); } catch (e) { return []; }
    }

    /** A write test in tmp/. Rejects when it fails. */
    async probe() {
        const f = path.join(this.tmp, '.probe.' + process.pid + '.' + (++this.k));
        const fh = await fsp.open(f, 'wx', FILE_MODE);
        try { await fh.writeFile('ok'); await fh.sync(); } finally { await fh.close().catch(() => {}); await fsp.unlink(f).catch(() => {}); }
    }

    /**
     * One trip at start: summaries made for segments without one, trip.json rebuilt when it does not name what lies there, or when its sums are not those of its
     * minutes. The bytes are those of the files, whatever trip.json says: RECV_MAX_BYTES is held against them.
     */
    async scanTrip(car, trip) {
        const dir = this.segDir(car, trip), sizes = new Map(), names = (await this.ls(dir)).filter((f) => SEG_FILE_RE.test(f)), gz = new Map();
        for (let i = 0; i < names.length; i += 32) {
            await Promise.all(names.slice(i, i + 32).map(async (f) => { const st = await fsp.lstat(path.join(dir, f)).catch(() => null); if (st && st.isFile()) sizes.set(f, st.size); }));
        }
        for (const f of sizes.keys()) { const m = SEG_FILE_RE.exec(f); if (m[3] !== 'json') gz.set(m[1] + (m[2] ? '~' + m[2] : ''), { seq: Number(m[1]), variant: m[2] || null }); }
        let made = 0;
        for (const [base, g] of gz) {
            if (sizes.has(base + '.json')) continue;
            const json = await this.remakeSummary(car, trip, g.seq, g.variant);
            if (json) { sizes.set(base + '.json', json); made++; }
        }
        // what each minute takes, its other versions with it
        const real = new Map();
        for (const [base, g] of gz) {
            if (!sizes.has(base + '.json')) continue;
            const x = real.get(g.seq) || { bytes: 0, gz: 0, variants: 0, main: false }, one = sizes.get(base + '.csv.gz');
            x.bytes += one + sizes.get(base + '.json');
            if (g.variant) x.variants++; else { x.main = true; x.gz = one; }
            real.set(g.seq, x);
        }
        const mains = Array.from(real.values()).filter((x) => x.main).length, tripFile = path.join(this.tripDir(car, trip), 'trip.json');
        let t = await this.readJson(tripFile), rebuilt = false;
        const sum = (k) => t.segs.reduce((a, s) => a + (s[k] || 0), 0);
        const ok = T.tripSound(t, car, trip) && t.segs.length === mains && t.segs.every((s) => { const x = real.get(s.seq); return !!x && x.main && x.variants === (s.variants || 0); }) &&
            t.rows === sum('rows') && t.moving_ms === sum('moving_ms') && Math.abs(t.dist_m - sum('dist_m')) < 1 + t.segs.length * 0.06;
        if (!ok) {
            if (!mains) return { ok: false, rebuilt: false };
            t = await this.rebuildTrip(car, trip);
            rebuilt = true;
        }
        if (!t) return { ok: false, rebuilt };
        if (this.countBytes(t, real, Array.from(sizes.values()).reduce((a, n) => a + n, 0))) await this.writeAtomic(tripFile, JSON.stringify(t)).catch((e) => { this.log.warn('trip_scan', { car, trip, code: e.code || 'error' }); });
        const st = await fsp.stat(tripFile).catch(() => null);
        const jsonBytes = st ? st.size : 0;
        this.used += t.bytes + jsonBytes;
        this.enter(car, trip, t, jsonBytes);
        return { ok: true, rebuilt: rebuilt || made > 0 };
    }

    /** The bytes of a trip (all: every file of it, one without its other half too) and of its minutes as they lie there. -> true when t said something else. */
    countBytes(t, real, all) {
        let other = false;
        t.segs.forEach((s) => {
            const x = real.get(s.seq);
            if (!x) return;
            if (s.bytes !== x.bytes || s.gz !== x.gz) { s.bytes = x.bytes; s.gz = x.gz; other = true; }
        });
        if (t.bytes !== all) { t.bytes = all; other = true; }
        return other;
    }

    /** null: not there, or no JSON. Never waits for a pipe, never follows a link. */
    readJson(file) { return IO.readJsonEx(file, JSON_MAX).then((r) => r.value); }

    /** A segment's summary made again from its .csv.gz (after a crash between the two writes). -> its bytes, 0: it could not be. */
    async remakeSummary(car, trip, seq, variant) {
        const file = this.segPath(car, trip, seq, variant, 'csv.gz');
        try {
            const buf = await Files.read(file);
            const st = await fsp.stat(file);
            const text = await gunzip(buf, { maxOutputLength: this.cfg.unzipMax });
            const p = F.parseSegment(text, { maxBytes: this.cfg.unzipMax });
            if (!p.ok) { this.log.warn('seg_unreadable', { car, trip, seq, code: p.error }); return 0; }
            const sum = T.segSummary(p, {
                seq, variant, sha: crypto.createHash('sha256').update(buf).digest('hex'), bytes: buf.length, received: Math.round(st.mtimeMs)
            });
            const json = JSON.stringify(sum);
            await this.writeAtomic(this.segPath(car, trip, seq, variant, 'json'), json);
            this.log.info('seg_summary_made', { car, trip, seq });
            return Buffer.byteLength(json);
        } catch (e) {
            this.log.warn('seg_unreadable', { car, trip, seq, code: e.code || 'error' });
            return 0;
        }
    }

    /** trip.json from every seg/*.json. -> the trip object or null. Each is opened, added and let go: a trip may have thousands. */
    async rebuildTrip(car, trip) {
        const dir = this.segDir(car, trip);
        const t = T.emptyTrip(car, trip), others = [];
        for (const f of await this.ls(dir)) {
            const m = SEG_FILE_RE.exec(f);
            if (!m || m[3] !== 'json') continue;
            let sum = await this.readJson(path.join(dir, f));
            // (one that is none of ours is made again from the minute itself)
            if (!T.segSound(sum, Number(m[1]), m[2] || null)) {
                if (!(await this.remakeSummary(car, trip, Number(m[1]), m[2] || null))) continue;
                sum = await this.readJson(path.join(dir, f));
                if (!sum) continue;
            }
            const gzSt = await fsp.stat(path.join(dir, f.replace(/\.json$/, '.csv.gz'))).catch(() => null);
            const jsSt = await fsp.stat(path.join(dir, f)).catch(() => null);
            if (!gzSt) continue;
            let size = jsSt ? jsSt.size : 0;
            if (!sum.variant) {
                const fits = T.fitNames(sum, t.n);
                if (fits !== sum) {
                    sum = fits;
                    const text = JSON.stringify(fits);
                    await this.writeAtomic(path.join(dir, f), text).then(() => { size = Buffer.byteLength(text); }, (e) => { this.log.warn('trip_scan', { car, trip, code: e.code || 'error' }); });
                }
            }
            const bytes = gzSt.size + size;
            if (sum.variant) others.push([sum.seq, bytes]); else T.tripMerge(t, sum, bytes);
        }
        if (!t.segs.length && !others.length) return null;
        others.forEach(([seq, bytes]) => T.tripVariant(t, seq, bytes));
        // (it is right in memory too: a disk that takes no writing now stops nobody, and the next start makes it again)
        await this.writeAtomic(path.join(this.tripDir(car, trip), 'trip.json'), JSON.stringify(t)).catch((e) => { this.log.warn('trip_scan', { car, trip, code: e.code || 'error' }); });
        this.log.info('trip_rebuilt', { car, trip, segs: t.segs.length });
        return t;
    }

    /** A summary without its series and points (what tripMerge needs), so a rebuild holds little. */
    slim(sum) {
        return Object.assign({}, sum, { series: null, gps: null, gg: null, gps_n: sum.gps_n || { pos: 0, gnss: 0 } });
    }

    /* ---------------- disk ---------------- */

    async freeBytes(fresh) {
        const now = this.cfg.now();
        if (!fresh && now - this.statfs.at < this.cfg.statfsEveryMs && this.statfs.at) return this.statfs.free;
        try {
            const s = await fsp.statfs(this.root);
            this.statfs = { at: now, free: Number(s.bavail) * Number(s.bsize) };
        } catch (e) { this.statfs = { at: now, free: null }; }
        return this.statfs.free;
    }

    /** Bytes under cars/ by car: Map(car -> { trips, all (its logs too) }). */
    usedBy() {
        const out = new Map(), of = (car) => { if (!out.has(car)) out.set(car, { trips: 0, all: 0 }); return out.get(car); };
        this.index.forEach((e) => { const u = of(e.car), n = e.view.bytes + e.jsonBytes; u.trips += n; u.all += n; });
        this.logs.forEach((n, car) => { of(car).all += n; });
        return out;
    }

    /**
     * Is there no room under RECV_MAX_BYTES for this car? cars: those that may send (keys.js senders()); one that has sent nothing yet
     * does not count. What the others left there (cars without a key) is not shared; the rest is, in equal parts. A car may go over its
     * part, but not into what another has not used of its own: so one alone has all of it, and none can take the place of the others.
     * Only the last tenth of the space is held back like this (SHARE_FROM): before that nobody is refused, and nothing is deleted, for the
     * sake of a car that may never need its part. less: as if so many bytes of this car were gone. -> null | 'cap' | 'share'.
     */
    capWhy(car, cars, less) {
        const cap = this.cfg.maxBytes, used = this.used - (less || 0);
        if (used >= cap) return 'cap';
        if (used < cap * SHARE_FROM) return null;
        const by = this.usedBy(), of = (c) => (by.has(c) ? by.get(c).all : 0) - (c === car && less ? less : 0);
        const all = Array.from(new Set((cars || []).filter((c) => of(c) > 0).concat(car)));
        if (all.length < 2) return null;
        const part = (cap - (used - all.reduce((a, c) => a + of(c), 0))) / all.length;
        if (of(car) < part) return null;
        return used + all.reduce((a, c) => a + (c === car ? 0 : Math.max(0, part - of(c))), 0) >= cap ? 'share' : null;
    }

    /** The cars that are refused for having used up their part (the site says so). cars: capWhy. */
    over(cars) { return (cars || []).filter((c) => this.capWhy(c, cars) === 'share').sort(); }

    /** For an upload of car (cars: capWhy) -> { full: bool, why: null | 'cap' | 'share' | 'disk' }. Warns in the log from 80 % of the cap (once an hour). */
    async full(fresh, car, cars) {
        const cap = this.cfg.maxBytes;
        const now = this.cfg.now();
        if (this.used >= cap * 0.8 && now - this.warnedAt > 3600000) {
            this.warnedAt = now;
            this.log.warn('disk_warn', { used: this.used, maxBytes: cap, pct: Math.round(this.used / cap * 100) });
        }
        const why = this.capWhy(car, cars);
        if (why) return { full: true, why };
        const free = await this.freeBytes(fresh);
        if (free !== null && free < this.cfg.minFree) return { full: true, why: 'disk' };
        return { full: false, why: null };
    }

    /** /healthz's answer, refreshed every healthEveryMs: data writable and the disk not below RECV_MIN_FREE. */
    async checkHealth(force) {
        const now = this.cfg.now();
        if (!force && now - this.health.at < this.cfg.healthEveryMs) return this.health;
        this.health.at = now;
        let ok = true, why = null;
        try { await this.probe(); } catch (e) { ok = false; why = 'not_writable'; }
        if (ok) {
            const free = await this.freeBytes(true);
            if (free !== null && free < this.cfg.minFree) { ok = false; why = 'disk'; }
        }
        if (ok !== this.health.ok) this.log[ok ? 'info' : 'warn']('health', { result: ok ? 'ok' : 'bad', reason: why });
        this.health = { ok, why, at: now };
        return this.health;
    }

    /**
     * RECV_ON_FULL=prune, for the cap and the part of a car near it (capWhy; a full disk is filled by something else, and what we delete may free nothing): the oldest
     * trips (by start) of this very car go, except the one it is sending, until there is room for it and a tenth of its trips' bytes is gone.
     * None goes when all of them would not make room. -> how many went.
     */
    async prune(car, exceptTrip, cars) {
        const list = Array.from(this.index.values()).filter((e) => e.car === car && e.trip !== exceptTrip)
            .sort((a, b) => a.view.sortKey - b.view.sortKey);
        const size = (e) => e.view.bytes + e.jsonBytes, own = list.reduce((a, e) => a + size(e), 0), most = (this.usedBy().get(car) || { trips: 0 }).trips;
        if (this.capWhy(car, cars, own)) return 0;
        let n = 0, freed = 0;
        for (const e of list) {
            if (freed >= most / 10 && !this.capWhy(car, cars)) break;
            const key = e.car + '/' + e.trip;
            await this.withLock(key, async () => {
                await fsp.rm(this.tripDir(e.car, e.trip), { recursive: true, force: true });
                this.used -= size(e);
                freed += size(e);
                this.index.delete(key);
                this.stale.add(e.car);
            });
            this.log.warn('pruned', { car: e.car, trip: e.trip, bytes: e.view.bytes });
            if (++n >= 1000) break;
        }
        return n;
    }

    /* ---------------- segments ---------------- */

    /** The sha256 (hex) of a stored segment: of the file, not what its summary says (it decides whether the car may forget its own). null when it is not there. */
    async storedSha(car, trip, seq, variant) {
        try { return crypto.createHash('sha256').update(await Files.read(this.segPath(car, trip, seq, variant, 'csv.gz'))).digest('hex'); } catch (e) { return null; }
    }

    async exists(file) {
        try { await fsp.access(file); return true; } catch (e) { return false; }
    }

    /**
     * Stores one checked segment: { car, trip, seq, sha (hex), buf (the gzip bytes as uploaded), parsed, by (the app of the key, or none) }.
     * -> { stored: 'new' | 'duplicate' | 'variant' | 'too_many_variants', rows, warnings }. Under the trip's lock.
     */
    putSegment(s) {
        const key = s.car + '/' + s.trip;
        return this.withLock(key, async () => {
            const dir = this.segDir(s.car, s.trip);
            await this.mkdirs(dir);
            const main = this.segPath(s.car, s.trip, s.seq, null, 'csv.gz');
            let variant = null;
            if (await this.exists(main)) {
                if ((await this.storedSha(s.car, s.trip, s.seq, null)) === s.sha) {
                    await this.repairTrip(s.car, s.trip, s.seq);
                    return { stored: 'duplicate' };
                }
                const prefix = pad6(s.seq) + '~';
                const vs = (await this.ls(dir)).filter((f) => f.indexOf(prefix) === 0 && /\.csv\.gz$/.test(f));
                for (const f of vs) {
                    const m = SEG_FILE_RE.exec(f);
                    if (m && (await this.storedSha(s.car, s.trip, s.seq, m[2])) === s.sha) return { stored: 'duplicate' };
                }
                variant = s.sha.slice(0, 8);
                if (vs.length >= this.cfg.variantsMax || await this.exists(this.segPath(s.car, s.trip, s.seq, variant, 'csv.gz'))) {
                    return { stored: 'too_many_variants' };
                }
            }
            const received = this.cfg.now();
            const tripFile = path.join(this.tripDir(s.car, s.trip), 'trip.json');
            let sum = T.segSummary(s.parsed, { seq: s.seq, variant, sha: s.sha, bytes: s.buf.length, received, by: s.by }), t = await this.readJson(tripFile);
            if (!t || t.v !== 1 || !Array.isArray(t.segs)) t = null;
            if (!variant) sum = T.fitNames(sum, (t && t.n) || {});
            const json = JSON.stringify(sum);
            // the data first, its summary second, trip.json last (a crash in between is repaired at the next start)
            await this.writeAtomic(this.segPath(s.car, s.trip, s.seq, variant, 'csv.gz'), s.buf);
            await this.writeAtomic(this.segPath(s.car, s.trip, s.seq, variant, 'json'), json);
            const filesBytes = s.buf.length + Buffer.byteLength(json);
            if (!t) t = await this.rebuildTrip(s.car, s.trip);
            else {
                if (variant) T.tripVariant(t, s.seq, filesBytes);
                else T.tripMerge(t, this.slim(sum), filesBytes);
                await this.writeAtomic(tripFile, JSON.stringify(t));
            }
            this.account(key, t, tripFile);
            return { stored: variant ? 'variant' : 'new', rows: sum.rows, warnings: sum.warnings };
        });
    }

    /**
     * After a duplicate: when the first try stored the segment but failed before trip.json (a disk error, a crash),
     * trip.json lacks it; it is rebuilt now rather than at the next start.
     */
    async repairTrip(car, trip, seq) {
        const key = car + '/' + trip;
        const tripFile = path.join(this.tripDir(car, trip), 'trip.json');
        const t = await this.readJson(tripFile);
        if (t && Array.isArray(t.segs) && t.segs.some((x) => x.seq === seq)) return;
        if (!(await this.exists(this.segPath(car, trip, seq, null, 'json')))) await this.remakeSummary(car, trip, seq, null);
        const nt = await this.rebuildTrip(car, trip);
        if (nt) this.account(key, nt, tripFile);
    }

    /** The index and the byte count after trip.json changed (t: the trip as written). */
    account(key, t, tripFile) {
        if (!t) return;
        let jsonBytes = 0;
        try { jsonBytes = fs.statSync(tripFile).size; } catch (e) { jsonBytes = 0; }
        const old = this.index.get(key);
        this.used += (t.bytes - (old ? old.view.bytes : 0)) + (jsonBytes - (old ? old.jsonBytes : 0));
        const i = key.indexOf('/');
        this.enter(key.slice(0, i), key.slice(i + 1), t, jsonBytes);
    }

    enter(car, trip, t, jsonBytes) {
        this.index.set(car + '/' + trip, { car, trip, view: T.listView(t), jsonBytes, spans: T.bootSpans(t.segs) });
        this.stale.add(car);
    }

    /** `copy` in the views of the cars where a trip came, grew or went. */
    findCopies() {
        if (!this.stale.size) return;
    /** The same as a stream, for a download. Only a plain file. */
    async openSegGz(car, trip, seq) {
        const file = this.segPath(car, trip, seq, null, 'csv.gz'), fh = await fsp.open(file, fs.constants.O_RDONLY | (fs.constants.O_NONBLOCK || 0)).catch((e) => { if (e.code === 'ENOENT') return null; throw e; });
        if (!fh) return Buffer.alloc(0);                         // (no segment: it is left out)
        if (!(await fh.stat()).isFile()) { await fh.close(); return Buffer.alloc(0); }
        return fh.createReadStream({ highWaterMark: 65536 });
    }
        const of = new Map();
        this.index.forEach((e) => { if (this.stale.has(e.car)) { if (!of.has(e.car)) of.set(e.car, []); of.get(e.car).push(e); } });
        this.stale.clear();
        of.forEach((list) => {
            const copies = T.copies(list);
            list.forEach((e) => { if (copies.has(e.trip)) e.view.copy = copies.get(e.trip); else delete e.view.copy; });
        });
    }

    /** The trip that is counted instead of this one, or null: this one is no copy. */
    copyOf(car, trip) {
        this.findCopies();
        const e = this.index.get(car + '/' + trip);
        return (e && e.view.copy) || null;
    }

    /** The trips of the same drive that are not counted because this one is. */
    copiesOf(car, trip) {
        this.findCopies();
        return Array.from(this.index.values()).filter((e) => e.car === car && e.view.copy === trip).map((e) => e.trip);
    }

    /** The trip.json of a trip (rebuilt when missing). null when the trip is not here. */
    async getTrip(car, trip) {
        if (!F.CAR_RE.test(car) || !F.TRIP_RE.test(trip)) return null;
        const t = await this.readJson(path.join(this.tripDir(car, trip), 'trip.json'));
        if (t && t.v === 1 && Array.isArray(t.segs)) return t;
        if (!this.index.has(car + '/' + trip)) return null;
        return this.withLock(car + '/' + trip, () => this.rebuildTrip(car, trip));
    }

    readSegGz(car, trip, seq) { return Files.read(this.segPath(car, trip, seq, null, 'csv.gz')); }
    readSegSummary(car, trip, seq) { return this.readJson(this.segPath(car, trip, seq, null, 'json')); }

    /** The index: every trip's view, newest first. */
    list() {
        this.findCopies();
        return Array.from(this.index.values()).map((e) => e.view).sort((a, b) => b.sortKey - a.sortKey);
    }

    /* ---------------- the car's logs ---------------- */

    /** One write or sweep of a car's logs at a time (no trip's key has a ':'). */
    withLogs(car, fn) { return this.withLock('logs:' + car, fn); }

    /** Keeps buf as cars/<car>/logs/<utc>_<name>.gz; the oldest go (pruneLogs). */
    async putLog(car, name, buf) {
        return this.withLogs(car, async () => {
            await this.mkdirs(this.logDir(car));
            const file = logStamp(this.cfg.now()) + '_' + name + '.gz';
            try { await this.writeAtomic(path.join(this.logDir(car), file), buf); } finally { await this.pruneLogs(car); }
            return file;
        });
    }

    /**
     * What is kept of a car's logs: the newest logsKeep files, logsMaxBytes in all, none over RECV_LOGS_DAYS old by the time in
     * its name. The oldest go; a file whose name is not a log's stays, and is not counted. Then the bytes are counted again.
     * Inside withLogs().
     */
    async pruneLogs(car) {
        const files = [];
        for (const f of await this.ls(this.logDir(car))) {                  // by name: the oldest first
            if (!LOG_FILE_RE.test(f)) continue;
            const st = await fsp.stat(path.join(this.logDir(car), f)).catch(() => null);
            if (st && st.isFile()) files.push({ f, bytes: st.size });
        }
        const before = logStamp(this.cfg.now() - this.cfg.logsDays * DAY);
        let n = files.length, sum = files.reduce((a, x) => a + x.bytes, 0), kept = 0, gone = 0;
        for (const x of files) {
            const go = n > this.cfg.logsKeep || sum > this.cfg.logsMaxBytes || x.f < before;
            if (go && await fsp.unlink(path.join(this.logDir(car), x.f)).then(() => true, () => false)) gone++; else kept += x.bytes;
            if (go) { n--; sum -= x.bytes; }
        }
        this.used += kept - (this.logs.get(car) || 0);
        this.logs.set(car, kept);
        if (gone) this.log.info('app_logs_pruned', { car, n: gone, bytes: kept });
    }

    /** Once a day, for a car that sends nothing any more (receiver.js, every minute). */
    async sweepLogs() {
        if (this.cfg.now() - this.logsAt < DAY) return;
        this.logsAt = this.cfg.now();
        for (const car of await this.carsOnDisk()) await this.withLogs(car, () => this.pruneLogs(car));
    }

    /** [{ name, bytes }] newest first. */
    async listLogs(car) {
        const out = [];
        for (const f of await this.ls(this.logDir(car))) {
            const m = LOG_FILE_RE.exec(f);
            if (!m) continue;
            const st = await fsp.stat(path.join(this.logDir(car), f)).catch(() => null);
            if (st) out.push({ name: f, bytes: st.size });
        }
        return out.reverse();
    }

    logFile(car, name) {
        if (!F.CAR_RE.test(car) || !LOG_FILE_RE.test(name)) return null;
        return path.join(this.logDir(car), name);
    }

    /** Car folders on disk (with trips or logs). */
    async carsOnDisk() {
        return (await this.ls(this.cars)).filter((c) => F.CAR_RE.test(c));
    }
}

module.exports = { Store, SEG_FILE_RE, LOG_FILE_RE, segBase };
