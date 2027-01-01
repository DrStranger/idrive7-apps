'use strict';
/**
 * faults_job.js - the list of the car's fault memory, from the app Faults («Ошибки», apps/cat_faults) to the owner's own server and the
 * server's texts back: a low job on the trip recorder's link (rec_upload.js jobs), as the own dashboards'. Cat Clusters only carries it. It
 * asks the car nothing, and can't: this file knows no transport, and nothing in either file is a request.
 *
 *   /dev/shm/cat-faults/out.json            Faults writes, we read:   { v, at, scope, units, list, cleared }   (its handoff.js)
 *   POST /api/v1/faults                     the same members, made anew from what was checked here (server/API.md)
 *   /dev/shm/cat-clusters-faults/in.json    (…-faults-2 while the first is another app's: _place()) we write, Faults reads:   { v, at, texts: { '<address>:<CODE>': { ru, sure, care, by } }, link, none,
 *                                          n: when it was written, by the head unit's steady clock, one for every app: of two folders Faults takes the later }
 *       link (0.45.1): how it stands with the list of the time `at`: 'off' (no paired server) | 'wait' (not sent yet) | 'late' (the server
 *       did not take it, or the one before it: again later) | 'refused' (it did not take it and never will) | 'done'. none: { '<address>:<CODE>': why the server has no text for it (WHY) }
 *
 *   const job = new FaultsJob({ up, dataDir, log });  job.start();  job.stop()
 *
 * 0.46.0, for the app Cat Link, which takes this job over (shared/link_desk.js): o.mute: silent towards Faults until the server knows this car, and no
 * member `pack` until the server has said that it has none, for Faults throws its own away at pack: null. leave(): our folder goes, the other app makes its own.
 *
 * Without Faults nothing happens: one stat of a folder that is not there, every 15 s. Without a paired server its list is not looked at: the
 * page there is told `off`, and that is all.
 *
 * Another app's file is anybody's: the folder no link and nobody else's to write to, the file its owner's, plain, no link, at most 64 KiB, every
 * member of the kind and size it should be, else the file counts for nothing until it changes. No name, path or address in it is followed.
 *
 * Each `at` goes once, the newest only. It is kept in the data folder until then, for shared memory is gone with the next restart.
 *   2xx                                  done; its texts, for codes that were in the list, go into in.json (and are there again after a restart)
 *   400, 409, 411, 413, 415, 422         done: the same bytes would be refused again
 *   401, 403, 429, 5xx, no answer        the link's own trouble: it waits by itself; after six in a row an hour's rest
 *   anything else (404: an older server) kept, again in a day (its Retry-After, when that is said to be sooner)
 * A text that the server is still looking for, or had no room for ('soon', 'held'): the same list is asked about again, AGAIN later each.
 *
 * The private pack (faults_pack.js), when the owner's server offers one: the answer's `pack` is which one ('<tag>'; `true`: none is to be had now, what is there stays).
 *   GET /api/v1/faults/pack              fetched when Faults has another one or none: /dev/shm/cat-faults/pack.json { v, tag } says so
 *   /dev/shm/cat-clusters-faults/pack.bin  for Faults, and faults_pack.bin in the data folder, both only until it has it. in.json has `pack` too: null (none is
 *   offered, or no server is paired any more) and Faults throws its own away
 *
 * Log lines: 'faults: ' and counts and codes of answers, never what is stored in the car. Never throws. Plain Node 8 (the car's 8.16.2).
 */
const fs = require('fs');
const path = require('path');
const { writeFileAtomic } = require('./atomic');
const Pack = require('./faults_pack');
const Plain = require('./plain_file');

const BASE = '/dev/shm', OUT_DIR = 'cat-faults', IN_DIR = 'cat-clusters-faults', IN_DIR_2 = 'cat-clusters-faults-2';
const LOOK_MS = 15000, HOUR = 3600000, DAY = 86400000;
const MAX_OUT = 65536, MAX_ANSWER = 262144, MAX_TEXTS = 230000, MAX_KEPT = 524288, DEADLINE_MS = 60000;      // bytes; Faults takes 256 KiB
const FAILS = 6;
const AGAIN = [20 * 60000, 2 * HOUR, 12 * HOUR];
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

/** Why codes of this list have no text: BMW has no such code, or several texts for it; the server is looking, has no room today, does not know. */
const WHY = ['bmw', 'many', 'soon', 'held', 'server'];
function noneOf(j, list, texts) {
    const out = {};
    if (!plain(j) || j.v !== 1 || !plain(j.none)) return out;
    list.forEach((x) => {
        const k = x[0] + ':' + x[1], w = Object.prototype.hasOwnProperty.call(j.none, k) ? j.none[k] : null;
        if (WHY.indexOf(w) >= 0 && !Object.prototype.hasOwnProperty.call(texts, k)) out[k] = w;
    });
    return out;
}

/** The bytes of a plain file of this owner, or null: a link, not a file, somebody else's, empty, over max. */
function readPlain(file, max, uid) {
    const b = Plain.read(file, max, { uid }).buf;
    return b && b.length > 1 ? b : null;
}
const parse = Plain.parse;

/** Which plain file of ours stands at that name, or ''. */
function stampOf(file) {
    try { const st = fs.lstatSync(file); return st.isFile() && st.uid === process.getuid() ? [st.ino, st.size, st.mtime.getTime()].join(':') : ''; } catch (e) { return ''; }
}

/** The head unit's steady clock, ms: the same for every process, and nobody sets it. */
function steady() { const t = process.hrtime(); return Math.round(t[0] * 1000 + t[1] / 1e6); }

class FaultsJob {
    /** o: { up (rec_upload.js), dataDir (the app's), log; base (tests: instead of /dev/shm) } */
    constructor(o) {
        const base = o.base || BASE;
        this.up = o.up || null;
        this.mute = o.mute === true;
        this.told = !this.mute;                                 // the server has said which pack it has, or that it has none
        this.over = false;                                      // stopped: an answer still on its way writes nothing any more
        this.log = o.log || null;
        this.outDir = path.join(base, OUT_DIR);
        this.dirs = [IN_DIR, IN_DIR_2].map((d) => path.join(base, d));
        this.inDir = this.dirs[0];
        this.file = path.join(o.dataDir, 'faults.json');       // { v, done, out, back, more, pack }: the last `at` that is settled, the list that waits, the last answer, the list to ask about again, the pack's tag
        this.done = 0;
        this.out = null;
        this.back = null;                                       // { v, at, texts, none, refused }
        this.more = null;                                       // { out, n: how often it was asked again, until: mono ms }
        this.late = false;                                      // the server did not take the list that waits
        this.off = 0;                                           // looks in a row without a paired server
        this.handed = null;
        this.lies = {};                                         // what we have put into our folder: name -> its stamp
        this.owed = false;                                      // the last word could not be put there: again at the next look
        this.skips = new Plain.Skips((code, n) => this._say('warn', code ? 'not handed on: ' + code : 'handed on again, ' + n + ' left out'));
        this.pack = null;                                       // the tag of the pack that the server offers
        this.packFile = path.join(o.dataDir, 'faults_pack.bin');
        this.held = null;                                       // the tag of the pack in that file
        this.theirs = undefined;                                // the tag of the one that Faults has (null: none); undefined: it has not said
        this.packUntil = 0;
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
        this.over = true;
    }
    leave() {
        ['in.json', 'in.json.tmp', 'pack.bin', 'pack.bin.tmp'].forEach((f) => { try { fs.unlinkSync(path.join(this.inDir, f)); } catch (e) { /* none there */ } });
        try { fs.rmdirSync(this.inDir); } catch (e) { /* not ours, or none */ }
    }

    _load() {
        const b = readPlain(this.file, MAX_KEPT, process.getuid()), j = b && parse(b);
        if (!plain(j) || j.v !== 1) return;
        if (isTime(j.done)) this.done = j.done;
        const out = listOf(j.out);
        if (out && out.at !== this.done) this.out = out;
        if (typeof j.pack === 'string' && Pack.TAG.test(j.pack)) { this.pack = j.pack; this.told = !this.mute; } else if (j.told === false) this.told = false;
        const held = this.pack && readPlain(this.packFile, Pack.MAX, process.getuid()), h = held && Pack.whole(held);
        if (h && h.tag === this.pack) this.held = h.tag;
        const more = plain(j.more) && isInt(j.more.n, 0, AGAIN.length - 1) ? listOf(j.more.out) : null;
        if (more) this.more = { out: more, n: j.more.n, until: mono() + AGAIN[j.more.n] };
        if (plain(j.back) && isTime(j.back.at) && plain(j.back.texts)) { this.back = { v: 1, at: j.back.at, texts: j.back.texts, none: plain(j.back.none) ? j.back.none : {}, refused: j.back.refused === true }; this._hand(); }
    }
    /** One write after another, each with what is true when its turn comes. */
    _save() {
        this.writing = this.writing.then(() => writeFileAtomic(this.file, JSON.stringify({ v: 1, done: this.done, out: this.out, back: this.back, more: this.more && { out: this.more.out, n: this.more.n }, pack: this.pack, told: this.told ? undefined : false }), { mode: 0o600 }))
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
            const dir = fs.lstatSync(this.outDir);
            if (!dir.isDirectory() || (dir.mode & 0o022)) return;
            this._place();
            if (this.owed || (this.handed !== null && !this._there('in.json'))) this._hand();
            if (!this._ready()) {
                if (this.mute && !this.told && !this.back) return;
                // (right after a start the link has not read yet which server it has)
                if (++this.off === 2) { if (this.pack || this.held) { this._offered(null); this._save(); } this._hand(); }
                return;
            }
            const was = this.off;
            this.off = 0;
            if (was > 1) this._hand();
            this._packs(dir);
            const file = path.join(this.outDir, 'out.json'), st = fs.lstatSync(file), stamp = [st.ino, st.size, st.mtime.getTime()].join(':');
            if (stamp === this.stamp) return;
            this.stamp = stamp;
            const b = readPlain(file, MAX_OUT, dir.uid), out = b && listOf(parse(b));
            if (!out) return this._once('a list that is not one: left alone');
            if (out.at === this.done || (this.out && this.out.at === out.at)) return;
            this.out = out;
            this.more = null;
            this.late = this.fails > 0 || this.until > mono();      // the server did not take the last one, and this one waits for the same: no word about internet
            this._save();
            this._hand();
            this.up.nudge();
        } catch (e) { if (e.code !== 'ENOENT') this._once('no look: ' + (e.code || 'error')); }
    }

    _dueIn() {
        if (this.busy || !this._ready()) return null;
        const at = this.out ? this.until : Math.min(this.more ? Math.max(this.until, this.more.until) : Infinity, this._wants() ? this.packUntil : Infinity);
        return at === Infinity ? null : Math.max(0, Math.round(at - mono()));
    }

    _run(get) {
        if (!this.out && this._wants() && this.packUntil <= mono()) return this._fetch(get);
        const again = this.out ? null : this.more, out = this.out || (again && again.out);
        if (!out) return Promise.resolve();
        this.busy = true;
        const over = () => { this.busy = false; };
        return get('/api/v1/faults', { post: Buffer.from(JSON.stringify(out), 'utf8'), max: MAX_ANSWER, deadlineMs: DEADLINE_MS })
            .then((a) => (again ? this._second(a, again) : this._answer(a, out))).then(over, (e) => { this._say('error', 'the job: ' + (e && e.stack || e)); this.until = mono() + HOUR; over(); });
    }

    _answer(a, out) {
        const s = a && (!a.err || a.err.code === 'EMSGSIZE') ? a.status : 0;         // too long an answer is an answer: taken, without its texts
        if (s >= 200 && s < 300) {
            const j = a.json || (a.body && parse(a.body)), texts = textsOf(j, out.list);
            this.back = { v: 1, at: out.at, texts, none: noneOf(j, out.list, texts), refused: false };
            this._once('sent ' + out.list.length + ' of ' + out.units.length + ' units, ' + Object.keys(texts).length + ' texts back');
            this.more = this._open() ? { out, n: 0, until: mono() + AGAIN[0] } : null;
            if (plain(j) && j.v === 1) this._offered(j.pack);
            return this._settle(out);
        }
        this._once(s === 0 && a && a.err ? 'no answer: ' + String(a.err.code || 'error').slice(0, 32) : 'answered ' + s);
        if (NEVER.indexOf(s) >= 0) {
            // (the texts of the list before it stay; why it had none is of that list)
            this.back = { v: 1, at: out.at, texts: this.back ? this.back.texts : {}, none: {}, refused: true };
            return this._settle(out);
        }
        if (!this.late) { this.late = true; this._hand(); }
        if (s === 0 || s === 401 || s === 403 || s === 429 || s >= 500) {
            if (++this.fails >= FAILS) { this.fails = 0; this.until = mono() + HOUR; }
            return undefined;
        }
        const later = Number(a.retryAfter) || 0;
        this.until = mono() + (later ? Math.min(DAY, Math.max(HOUR, later)) : DAY);
        return undefined;
    }
    /** Is there a text that may come yet? */
    _open() { const n = this.back.none; return Object.keys(n).some((k) => n[k] === 'soon' || n[k] === 'held'); }
    /** The answer to a list that is known there already: its new texts, beside those that came before. Whatever went wrong: the next time, and then no more. */
    _second(a, again) {
        const s = a && !a.err ? a.status : 0, out = again.out;
        if (this.more !== again) return undefined;                    // Faults has read again meanwhile
        if (s >= 200 && s < 300 && this.back && this.back.at === out.at) {
            const j = a.json || (a.body && parse(a.body)), texts = textsOf(j, out.list), had = Object.keys(this.back.texts).length;
            const all = Object.assign({}, this.back.texts, texts), none = noneOf(j, out.list, all);
            this.back = { v: 1, at: out.at, texts: textsOf({ v: 1, texts: all }, out.list), none, refused: false };
            this._once('asked again, ' + (Object.keys(this.back.texts).length - had) + ' more texts');
        }
        const n = again.n + 1;
        this.more = n < AGAIN.length && this._open() ? { out, n, until: mono() + AGAIN[n] } : null;
        this._hand();
        return this._save();
    }
    _settle(out) {
        this.late = false;
        this.done = out.at;
        this.fails = 0;
        this.until = 0;
        if (this.out && this.out.at === out.at) this.out = null;      // Faults may have read again meanwhile
        else this.more = null;
        this._hand();
        return this._save();
    }

    /* ---------------- the private pack ---------------- */
    /** The server's word: a tag, true (as it is), anything else: none. */
    _offered(tag) {
        // (true: there is one and it cannot be told which: nothing is said of it, and Faults keeps what it has)
        if (tag === true) { if (!this.pack) this.told = false; return; }
        this.told = true;
        const now = typeof tag === 'string' && Pack.TAG.test(tag) ? tag : null;
        if (now === this.pack) return;
        this.pack = now;
        this.packUntil = 0;
        this._dropPack();
    }
    _dropPack() {
        this.held = null;
        [this.packFile, path.join(this.inDir, 'pack.bin')].forEach((f) => { try { fs.unlinkSync(f); } catch (e) { /* none there */ } });
    }
    _wants() { return !!this.pack && this.held !== this.pack && this.theirs !== undefined && this.theirs !== this.pack; }
    /** What has Faults? It gets the pack that is here; once it has it, ours goes. */
    _packs(dir) {
        const b = readPlain(path.join(this.outDir, 'pack.json'), 200, dir.uid), j = b && parse(b);
        this.theirs = plain(j) && j.v === 1 ? (typeof j.tag === 'string' && Pack.TAG.test(j.tag) ? j.tag : null) : undefined;
        if (!this.held) return;
        if (this.theirs === this.held) { this._dropPack(); return; }
        if (this.theirs === undefined || this.held !== this.pack || this._there('pack.bin')) return;
        const bytes = readPlain(this.packFile, Pack.MAX, process.getuid());
        if (!bytes || !Pack.whole(bytes)) { this._dropPack(); return; }
        this._hand();
        this._put('pack.bin', bytes);
    }
    _fetch(get) {
        const tag = this.pack;
        this.busy = true;
        this.packUntil = mono() + HOUR;
        return get('/api/v1/faults/pack', { max: Pack.MAX, deadlineMs: 2 * DEADLINE_MS }).then((a) => {
            const s = a && !a.err ? a.status : 0, h = s === 200 && Buffer.isBuffer(a.body) ? Pack.whole(a.body) : null;
            if (this.pack !== tag) return undefined;               // the server has offered another one, or none, meanwhile
            if (!h || h.tag !== tag) {
                if (s === 200) this.packUntil = mono() + DAY;
                else if (s && s < 500) this.packUntil = mono() + Math.min(DAY, Math.max(HOUR, Number(a.retryAfter) || DAY));
                return this._once('the pack: ' + (s === 200 ? 'not one, or another' : s || 'no answer'));
            }
            return writeFileAtomic(this.packFile, a.body, { mode: 0o600 }).then((err) => {
                if (err) return this._say('warn', 'the pack is not kept: ' + (err.code || 'error'));
                this.held = tag;
                this._say('info', 'the pack: ' + a.body.length + ' bytes, ' + h.units.length + ' units');
                return this._look();
            });
        }).then(() => { this.busy = false; }, (e) => { this._say('error', 'the pack: ' + (e && e.stack || e)); this.packUntil = mono() + DAY; this.busy = false; });
    }

    /**
     * The other app has carried the list and died before it could take its folder away: nobody but it may write there or remove it. Then the second name
     * until the first one is free again: Faults takes of the two what was written last (its handoff.js).
     */
    _place() {
        const free = (d) => { try { const st = fs.lstatSync(d); return st.isDirectory() && st.uid === process.getuid(); } catch (e) { return e.code === 'ENOENT'; } };
        const want = free(this.dirs[0]) ? this.dirs[0] : this.dirs[1];
        if (want === this.inDir) return;
        if (this.inDir === this.dirs[1]) this.leave();
        this.inDir = want;
        this.lies = {};
        this.owed = this.owed || this.handed !== null;
        this.handed = null;
    }
    /** The texts, and how it stands with the rest, into our own folder: made by us, no link, nobody else can write to it. */
    _hand() {
        if (this.over) return undefined;
        this.owed = true;
        try {
            const back = this.back || { at: this.done, texts: {}, none: {} }, link = this.off > 1 ? 'off' : this.out ? (this.late ? 'late' : 'wait') : back.refused ? 'refused' : 'done';
            const text = JSON.stringify({ v: 1, at: this.out ? this.out.at : back.at, texts: back.texts, link, none: back.none, pack: this.told ? this.pack : undefined });
            let st = null;
            try { st = fs.lstatSync(this.inDir); } catch (e) { st = null; }
            if (!st) { fs.mkdirSync(this.inDir, 0o755); fs.chmodSync(this.inDir, 0o755); st = fs.lstatSync(this.inDir); }
            if (!st.isDirectory() || st.uid !== process.getuid() || (st.mode & 0o022)) return this._once('the folder for the texts is not ours');
            if (text === this.handed && this._there('in.json')) this.owed = false;
            else if (this._put('in.json', text.slice(0, -1) + ',"n":' + steady() + '}')) { this.handed = text; this.owed = false; }
        } catch (e) { this._once('the texts are not handed on: ' + (e.code || 'error')); }
        return undefined;
    }
    /** Is what we put there still there? After a new start: is there a plain file of ours? */
    _there(name) {
        const now = stampOf(path.join(this.inDir, name));
        return !!now && (!this.lies[name] || this.lies[name] === now);
    }
    /** (After _hand(), which has looked whose folder it is.) -> written */
    _put(name, bytes) {
        if (this.over) return false;
        const st = fs.lstatSync(this.inDir), file = path.join(this.inDir, name);
        if (!st.isDirectory() || st.uid !== process.getuid() || (st.mode & 0o022)) return false;
        const done = this.skips.did(Plain.write(file, file + '.tmp', bytes, 0o644));
        this.lies[name] = done ? stampOf(file) : null;
        return done;
    }
}

FaultsJob.listOf = listOf;
FaultsJob.textsOf = textsOf;
FaultsJob.noneOf = noneOf;
FaultsJob.AGAIN = AGAIN;
module.exports = FaultsJob;
