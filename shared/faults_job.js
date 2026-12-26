'use strict';
/**
 * faults_job.js - the list of the car's fault memory, from the app Faults («Ошибки», apps/cat_faults) to the owner's own server and the
 * server's texts back: a low job on the trip recorder's link (rec_upload.js jobs), as the own dashboards'. Cat Clusters only carries it. It
 * asks the car nothing, and can't: this file knows no transport, and nothing in either file is a request.
 *
 *   /dev/shm/cat-faults/out.json            Faults writes, we read:   { v, at, scope, units, list, cleared }   (its handoff.js)
 *   POST /api/v1/faults                     the same members, made anew from what was checked here (server/API.md)
 *   /dev/shm/cat-clusters-faults/in.json    we write, Faults reads:   { v, at, texts: { '<address>:<CODE>': { ru, sure, care, by } } }
 *
 *   const job = new FaultsJob({ up, dataDir, log });  job.start();  job.stop()
 *
 * Without Faults, or without a paired server, nothing happens: one stat of a file that is not there, every 15 s.
 *
 * Another app's file is anybody's: the folder no link and nobody else's to write to, the file its owner's, plain, no link, at most 64 KiB, every
 * member of the kind and size it should be, else the file counts for nothing until it changes. No name, path or address in it is followed.
 *
 * Each `at` goes once, the newest only. It is kept in the data folder until then, for shared memory is gone with the next restart.
 *   2xx                                  done; its texts, for codes that were in the list, go into in.json (and are there again after a restart)
 *   400, 409, 411, 413, 415, 422         done: the same bytes would be refused again
 *   401, 403, 429, 5xx, no answer        the link's own trouble: it waits by itself; after six in a row an hour's rest
 *   anything else (404: an older server) kept, again in a day (its Retry-After, when that is said to be sooner)
 *
 * Log lines: 'faults: ' and counts and codes of answers, never what is stored in the car. Never throws. Plain Node 8 (the car's 8.16.2).
 */
const fs = require('fs');
const path = require('path');
const { writeFileAtomic } = require('./rec_store');

const BASE = '/dev/shm', OUT_DIR = 'cat-faults', IN_DIR = 'cat-clusters-faults';
const LOOK_MS = 15000, HOUR = 3600000, DAY = 86400000;
const MAX_OUT = 65536, MAX_ANSWER = 262144, MAX_TEXTS = 250000, MAX_KEPT = 524288, DEADLINE_MS = 60000;      // bytes; Faults takes 256 KiB
const FAILS = 6;
const NEVER = [400, 409, 411, 413, 415, 422];
const CODE = /^[0-9A-F]{6}$/, HOW = ['ok', 'refused', 'silent'];

const isInt = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
/** What a car's clock may say, as the server takes it: 2020 to 2100. It is a name for the read; the server finds the true time (a cold start is in 2023 until GPS comes). */
const isTime = (v) => isInt(v, 1577836800000, 4102444800000);
const plain = (o) => !!o && typeof o === 'object' && !Array.isArray(o);
const row = (x, n) => Array.isArray(x) && x.length === n;
const mono = () => { const t = process.hrtime(); return t[0] * 1000 + t[1] / 1e6; };

/** What out.json says, made anew member by member, or null when one of them is not what it should be. */
function listOf(j) {
    if (!plain(j) || j.v !== 1 || !isTime(j.at) || (j.scope !== 'stored' && j.scope !== 'all')) return null;
    if (!Array.isArray(j.units) || !j.units.length || j.units.length > 128 || !Array.isArray(j.list) || j.list.length > 1000) return null;
    const how = {}, seen = {}, units = [], list = [];
    for (const u of j.units) {
        if (!row(u, 3) || !isInt(u[0], 0, 255) || how[u[0]] || !(u[1] === null || (typeof u[1] === 'string' && CODE.test(u[1]))) || HOW.indexOf(u[2]) < 0) return null;
        how[u[0]] = u[2];
        units.push([u[0], u[1], u[2]]);
    }
    for (const x of j.list) {
        if (!row(x, 3) || !isInt(x[0], 0, 255) || how[x[0]] !== 'ok' || typeof x[1] !== 'string' || !CODE.test(x[1]) || !isInt(x[2], 0, 255) || seen[x[0] + ':' + x[1]]) return null;
        seen[x[0] + ':' + x[1]] = true;
        list.push([x[0], x[1], x[2]]);
    }
    const c = j.cleared;
    if (c !== null && (!plain(c) || !isTime(c.at) || c.at > j.at || !Array.isArray(c.units) || !c.units.length || c.units.length > 128 ||
        !c.units.every((a, i) => isInt(a, 0, 255) && c.units.indexOf(a) === i))) return null;
    return { v: 1, at: j.at, scope: j.scope, units, list, cleared: c ? { at: c.at, units: c.units.slice() } : null };
}

/** The answer's texts for codes of this list: plain lines of at most 300 characters, two words of ours beside each. */
const BY = ['table', 'bmw', 'claude'];       // whose words: the server's own table, BMW's description, Claude's search
function textsOf(j, list) {
    const out = {};
    let room = MAX_TEXTS;
    if (!plain(j) || j.v !== 1 || !plain(j.texts)) return out;
    list.forEach((x) => {
        const k = x[0] + ':' + x[1], t = Object.prototype.hasOwnProperty.call(j.texts, k) ? j.texts[k] : null;
        if (!plain(t) || typeof t.ru !== 'string' || !t.ru.trim() || t.ru.length > 300) return;
        const text = { ru: t.ru, sure: t.sure === 'known' ? 'known' : 'likely', care: t.care === 'soon' || t.care === 'show' ? t.care : null, by: BY.indexOf(t.by) >= 0 ? t.by : null };
        room -= Buffer.byteLength(JSON.stringify(text)) + k.length + 4;
        if (room > 0) out[k] = text;
    });
    return out;
}

/** The bytes of a plain file of this owner, or null: a link, not a file, somebody else's, empty, over max. */
function readPlain(file, max, uid) {
    let fd = null;
    try {
        fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0) | (fs.constants.O_NONBLOCK || 0));
        const st = fs.fstatSync(fd);
        if (!st.isFile() || st.uid !== uid || st.size < 2 || st.size > max) return null;
        const b = Buffer.alloc(st.size);
        let at = 0;
        while (at < b.length) { const n = fs.readSync(fd, b, at, b.length - at, at); if (!n) break; at += n; }
        return b.slice(0, at);
    } catch (e) { return null; } finally { if (fd !== null) try { fs.closeSync(fd); } catch (e) { /* closed */ } }
}
const parse = (b) => { try { return JSON.parse(b.toString('utf8')); } catch (e) { return null; } };

class FaultsJob {
    /** o: { up (rec_upload.js), dataDir (the app's), log; base (tests: instead of /dev/shm) } */
    constructor(o) {
        const base = o.base || BASE;
        this.up = o.up || null;
        this.log = o.log || null;
        this.outDir = path.join(base, OUT_DIR);
        this.inDir = path.join(base, IN_DIR);
        this.file = path.join(o.dataDir, 'faults.json');       // { v, done, out, back }: the last `at` that is settled, the list that waits, the last texts
        this.done = 0;
        this.out = null;
        this.back = null;
        this.stamp = null;
        this.until = 0;                                         // mono ms before which nothing is asked
        this.fails = 0;
        this.busy = false;
        this.said = null;
        this.timer = null;
        this.remove = null;
        this.writing = Promise.resolve();
    }

    _say(level, text) { try { if (this.log) (this.log[level] || this.log.info).call(this.log, 'faults: ' + text); } catch (e) { /* a log never stops anything */ } }
    /** An answer other than the last one: a day of the same is one line. */
    _once(text) { if (this.said !== text) { this.said = text; this._say('info', text); } }

    start() {
        if (this.remove || !this.up || typeof this.up.addJob !== 'function') return;
        this._load();
        this.remove = this.up.addJob({ name: 'faults', low: true, dueIn: () => this._dueIn(), run: (get) => this._run(get) });
        this.timer = setInterval(() => this._look(), LOOK_MS);
        if (this.timer.unref) this.timer.unref();
        this._look();
    }
    stop() {
        if (this.timer) clearInterval(this.timer);
        this.timer = null;
        if (this.remove) this.remove();
        this.remove = null;
    }

    _load() {
        const b = readPlain(this.file, MAX_KEPT, process.getuid()), j = b && parse(b);
        if (!plain(j) || j.v !== 1) return;
        if (isTime(j.done)) this.done = j.done;
        const out = listOf(j.out);
        if (out && out.at !== this.done) this.out = out;
        if (plain(j.back) && isTime(j.back.at) && plain(j.back.texts)) { this.back = { v: 1, at: j.back.at, texts: j.back.texts }; this._hand(); }
    }
    /** One write after another, each with what is true when its turn comes. */
    _save() {
        this.writing = this.writing.then(() => writeFileAtomic(this.file, JSON.stringify({ v: 1, done: this.done, out: this.out, back: this.back }), { mode: 0o600 }))
            .then((err) => { if (err) this._say('warn', 'not kept: ' + (err.code || 'error')); }, () => { /* never */ });
        return this.writing;
    }

    _ready() {
        const v = this.up.view();
        return !!(v && v.host && v.paired);
    }

    /** Has Faults read again? */
    _look() {
        try {
            if (!this._ready()) return;
            const dir = fs.lstatSync(this.outDir);
            if (!dir.isDirectory() || (dir.mode & 0o022)) return;
            const file = path.join(this.outDir, 'out.json'), st = fs.lstatSync(file), stamp = [st.ino, st.size, st.mtime.getTime()].join(':');
            if (stamp === this.stamp) return;
            this.stamp = stamp;
            const b = readPlain(file, MAX_OUT, dir.uid), out = b && listOf(parse(b));
            if (!out) return this._once('a list that is not one: left alone');
            if (out.at === this.done || (this.out && this.out.at === out.at)) return;
            this.out = out;
            this._save();
            this.up.nudge();
        } catch (e) { if (e.code !== 'ENOENT') this._once('no look: ' + (e.code || 'error')); }
    }

    _dueIn() {
        if (!this.out || this.busy || !this._ready()) return null;
        return Math.max(0, Math.round(this.until - mono()));
    }

    _run(get) {
        const out = this.out;
        if (!out) return Promise.resolve();
        this.busy = true;
        const over = () => { this.busy = false; };
        return get('/api/v1/faults', { post: Buffer.from(JSON.stringify(out), 'utf8'), max: MAX_ANSWER, deadlineMs: DEADLINE_MS })
            .then((a) => this._answer(a, out)).then(over, (e) => { this._say('error', 'the job: ' + (e && e.stack || e)); this.until = mono() + HOUR; over(); });
    }

    _answer(a, out) {
        const s = a && (!a.err || a.err.code === 'EMSGSIZE') ? a.status : 0;         // too long an answer is an answer: taken, without its texts
        if (s >= 200 && s < 300) {
            const texts = textsOf(a.json || (a.body && parse(a.body)), out.list);
            this.back = { v: 1, at: out.at, texts };
            this._hand();
            this._once('sent ' + out.list.length + ' of ' + out.units.length + ' units, ' + Object.keys(texts).length + ' texts back');
            return this._settle(out);
        }
        this._once(s === 0 && a && a.err ? 'no answer: ' + String(a.err.code || 'error').slice(0, 32) : 'answered ' + s);
        if (NEVER.indexOf(s) >= 0) return this._settle(out);
        if (s === 0 || s === 401 || s === 403 || s === 429 || s >= 500) {
            if (++this.fails >= FAILS) { this.fails = 0; this.until = mono() + HOUR; }
            return undefined;
        }
        const later = Number(a.retryAfter) || 0;
        this.until = mono() + (later ? Math.min(DAY, Math.max(HOUR, later)) : DAY);
        return undefined;
    }
    _settle(out) {
        this.done = out.at;
        this.fails = 0;
        this.until = 0;
        if (this.out && this.out.at === out.at) this.out = null;      // Faults may have read again meanwhile
        return this._save();
    }

    /** The texts into our own folder: made by us, no link, nobody else can write to it. */
    _hand() {
        try {
            let st = null;
            try { st = fs.lstatSync(this.inDir); } catch (e) { st = null; }
            if (!st) { fs.mkdirSync(this.inDir, 0o755); fs.chmodSync(this.inDir, 0o755); st = fs.lstatSync(this.inDir); }
            if (!st.isDirectory() || st.uid !== process.getuid() || (st.mode & 0o022)) return this._once('the folder for the texts is not ours');
            const file = path.join(this.inDir, 'in.json'), tmp = file + '.tmp';
            try { fs.unlinkSync(tmp); } catch (e) { /* none there */ }
            fs.writeFileSync(tmp, JSON.stringify(this.back), { flag: 'wx', mode: 0o644 });
            fs.chmodSync(tmp, 0o644);                              // whatever the process's umask is
            fs.renameSync(tmp, file);
        } catch (e) { this._once('the texts are not handed on: ' + (e.code || 'error')); }
        return undefined;
    }
}

FaultsJob.listOf = listOf;
FaultsJob.textsOf = textsOf;
module.exports = FaultsJob;
