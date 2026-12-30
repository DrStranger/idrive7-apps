'use strict';
/**
 * shm_box.js - one small JSON file in the head unit's memory (/dev/shm/<app>/<name>.json) by which one app of the car tells another something
 * (0.46.0: Cat Clusters and the coming app Cat Link; docs/DEVELOPING.md «Cat Link»). One writer, any readers, never a wait for an answer.
 *
 *   const w = new BoxOut({ app, dir, name, log });   w.put(fields) -> true when written;  w.remove()
 *   const r = new BoxIn({ app, dir, name, ttl });    r.read() -> { state, obj, age, same, uid }
 *
 * Each file begins { v: 1, app, boot, t_mono, t_up }: whose it is, which start of the head unit, and when, by two clocks. t_mono is
 * process.hrtime(), one clock for every process, which stands still while the head unit sleeps; t_up is /proc/uptime in ms, which goes on. The
 * older of the two ages counts: /dev/shm outlives the night, and by t_mono alone a value of the evening is two seconds old in the morning.
 *
 * state: 'ok' | 'none' (no file, no folder) | 'stale' (older than ttl, or from the future) | 'foreign' (a link, not a plain file, not the folder
 * owner's, a folder others may write to) | 'big' | 'broken' (torn, not such a file) | 'version' | 'other' (another app's name in it, another start of
 * the head unit). obj only with 'ok' and 'stale'. A file that did not change is not read again (same). Every app can write to /dev/shm: what is in obj
 * is anybody's word, and whoever reads it takes only the members he knows, of the kind and size that they should be.
 *
 * Every app of the car can read such a file as well: never a key, a coordinate, a name or a text of BMW's.
 * Written: <dir> 0755 of this process's own user, .<name>.<pid>.tmp, 0644, rename. Never throws. Plain Node 8 (the car's 8.16.2).
 */
const fs0 = require('fs');
const path = require('path');

const V = 1, MAX = 16384, FUTURE_MS = 1000;
const isNum = (x) => typeof x === 'number' && isFinite(x);

const hrMono = () => { const t = process.hrtime(); return t[0] * 1000 + t[1] / 1e6; };
function readUptime() {
    try { const s = parseFloat(String(fs0.readFileSync('/proc/uptime', 'utf8')).split(' ')[0]); return isFinite(s) ? s * 1000 : null; } catch (e) { return null; }
}
let bootNow;
/** This start of the head unit, or '' when it does not say. */
function readBoot() {
    if (bootNow === undefined) {
        try { bootNow = String(fs0.readFileSync('/proc/sys/kernel/random/boot_id', 'utf8')).trim().toLowerCase(); } catch (e) { bootNow = ''; }
        if (!/^[0-9a-f-]{1,64}$/.test(bootNow)) bootNow = '';
    }
    return bootNow;
}
/** The folder all of it is under (tests: another one). */
const base = () => process.env.CAT_LINK_SHM || '/dev/shm';
/** ms since { t_mono, t_up }: the older of the two; negative: from the future. */
function ageOf(o, mono, up) {
    const a = mono - o.t_mono;
    return isNum(o.t_up) && isNum(up) ? Math.max(a, up - o.t_up) : a;
}

class BoxOut {
    /** o: app (whose word it is), dir, name, log; tests: mono, uptime (ms), boot. */
    constructor(o) {
        this.app = o.app; this.dir = o.dir; this.name = o.name; this.log = o.log || null;
        this.file = path.join(o.dir, o.name + '.json');
        this.tmp = path.join(o.dir, '.' + o.name + '.' + process.pid + '.tmp');
        this.mono = o.mono || hrMono; this.uptime = o.uptime || readUptime; this.boot = o.boot || readBoot;
        this.err = null;
    }
    /** Our own folder, made when it is not there; throws { code: 'foreign' } when it is somebody else's. */
    _dir() {
        let st = null;
        try { st = fs0.lstatSync(this.dir); } catch (e) { if (e.code !== 'ENOENT') throw e; }
        if (!st) { fs0.mkdirSync(this.dir, 0o755); st = fs0.lstatSync(this.dir); }
        if (!st.isDirectory() || st.uid !== process.getuid()) { const e = new Error('foreign'); e.code = 'foreign'; throw e; }
        if ((st.mode & 0o777) !== 0o755) fs0.chmodSync(this.dir, 0o755);
    }
    put(fields) {
        const up = this.uptime();
        return this.raw(this.file, JSON.stringify(Object.assign({ v: V, app: this.app, boot: this.boot(), t_mono: Math.round(this.mono()), t_up: up === null ? null : Math.round(up) }, fields)));
    }
    /** Any bytes into a file of our folder, whole or not at all. */
    raw(file, bytes) {
        try {
            this._dir();
            fs0.writeFileSync(this.tmp, bytes, { mode: 0o644 });
            fs0.chmodSync(this.tmp, 0o644);                        // whatever the process's umask is
            fs0.renameSync(this.tmp, file);
            this.err = null;
            return true;
        } catch (e) {
            const code = String((e && e.code) || 'error');
            if (code !== this.err) { this.err = code; try { if (this.log) this.log.warn('link: ' + this.name + ' not written: ' + code); } catch (x) { /* no log */ } }
            try { fs0.unlinkSync(this.tmp); } catch (x) { /* none */ }
            return false;
        }
    }
    remove() { try { fs0.unlinkSync(this.file); } catch (e) { /* none */ } }
}

class BoxIn {
    /** o: app (whose it must be), dir, name, ttl (ms), max (bytes); tests: mono, uptime, boot. */
    constructor(o) {
        this.app = o.app; this.dir = o.dir; this.file = path.join(o.dir, o.name + '.json');
        this.ttl = o.ttl; this.max = o.max || MAX;
        this.mono = o.mono || hrMono; this.uptime = o.uptime || readUptime; this.boot = o.boot || readBoot;
        this.key = null; this.last = null; this.bad = null; this.uid = null;
    }
    _open(dir) {
        let fd = null;
        try {
            const C = fs0.constants;
            fd = fs0.openSync(this.file, C.O_RDONLY | (C.O_NOFOLLOW || 0) | (C.O_NONBLOCK || 0));
            const st = fs0.fstatSync(fd);
            if (!st.isFile() || st.uid !== dir.uid) return 'foreign';
            if (st.size > this.max) return 'big';
            const b = Buffer.alloc(st.size);
            let at = 0;
            while (at < b.length) { const n = fs0.readSync(fd, b, at, b.length - at, at); if (!n) break; at += n; }
            const o = JSON.parse(b.slice(0, at).toString('utf8'));
            if (!o || typeof o !== 'object' || Array.isArray(o)) return 'broken';
            if (o.v !== V) return 'version';
            if (!isNum(o.t_mono) || !(o.t_up === null || isNum(o.t_up))) return 'broken';
            if (o.app !== this.app || typeof o.boot !== 'string' || o.boot !== this.boot()) return 'other';
            this.last = o; this.uid = st.uid;
            return null;
        } catch (e) { return e && e.code === 'ELOOP' ? 'foreign' : 'broken'; } finally { if (fd !== null) try { fs0.closeSync(fd); } catch (e) { /* closed */ } }
    }
    read() {
        const none = (state) => ({ state, obj: null, age: null, same: false, uid: null });
        let d, st;
        try { d = fs0.lstatSync(this.dir); st = fs0.lstatSync(this.file); } catch (e) { this.key = null; this.last = null; return none(e && (e.code === 'ENOENT' || e.code === 'ENOTDIR') ? 'none' : 'broken'); }
        const key = [d.ino, d.uid, d.mode, st.ino, st.size, st.mtimeMs, st.ctimeMs].join('|'), same = key === this.key;
        if (!same) {
            this.key = key; this.last = null;
            this.bad = !d.isDirectory() || (d.mode & 0o022) || !st.isFile() ? 'foreign' : this._open(d);
        }
        if (this.bad) return none(this.bad);
        const age = ageOf(this.last, this.mono(), this.uptime());
        return { state: age > this.ttl || age < -FUTURE_MS ? 'stale' : 'ok', obj: this.last, age, same, uid: this.uid };
    }
}

module.exports = { BoxOut, BoxIn, base, ageOf, hrMono, readUptime, readBoot };
