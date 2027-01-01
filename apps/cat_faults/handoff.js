'use strict';
/**
 * handoff.js - the last list for the owner's own server, and that server's texts back. This app has no network: it puts
 * out.json into a folder of its own in shared memory; Cat Clusters (shared/faults_job.js), if it is installed and paired
 * with a server, sends it and puts the answer's texts into in.json in a folder of its own. Without it nothing happens
 * and nothing is missing.
 *
 *   /dev/shm/cat-faults/out.json            this app writes, Cat Clusters reads
 *     { v: 1, at, scope, units: [[address, type | null, 'ok' | 'refused' | 'silent']], list: [[address, code, status]],
 *       cleared: { at, units } | null }
 *   /dev/shm/cat-faults/pack.json           which private pack this app has: { v: 1, tag: '<16 hex digits>' | null } (kept_pack.js)
 *   /dev/shm/cat-clusters-faults/in.json    Cat Clusters writes, this app reads
 *     { v: 1, at, texts: { '<address>:<CODE>': { ru, sure: 'known' | 'likely', care: 'soon' | 'show' | null, by } }, link, none, pack }
 *       by: whose words they are, 'table' (the server's own) | 'bmw' | 'claude' | null
 *       link (Cat Clusters 0.45.1): how it stands with the list of the time `at`: 'off' (no server is linked) | 'wait' (not
 *         sent yet: no internet) | 'late' (the server did not take it, it is asked again) | 'refused' (it did not
 *         take this list and never will: a new one is another matter) | 'done'
 *       none: { '<address>:<CODE>': 'bmw' (asked, and BMW's own list has no such code) | 'many' (it has several, and nothing
 *         to choose by) | 'soon' (the server is looking) | 'held' (it has one, and there was no room for it today) |
 *         'server' (it does not know) }: codes that got no text, and why
 *       pack: which private pack the owner's server has for this car, it lies beside in.json as pack.bin until this app has it;
 *         null: none (he has switched it off, or the car is not paired any more): the one that is here is thrown away
 *
 *   /dev/shm/cat-clusters-faults-2/         the same, there only while the first is left over from another app that has carried the list
 *     and died (Cat Clusters 0.46.0 and Cat Link take turns). Of the two the one written last counts
 *
 * One way each. What comes in is taken for anybody's: a folder that is no link and that only its owner can write to, a
 * file of that owner, at most 256 KiB, only texts for codes this app has asked about, only as plain text on the page.
 * There is no request, no command and no address in it, and this file knows neither the reader nor the clear.
 */
const fs = require('fs');
const path = require('path');
const mono = require('./mono');
const { writeSafe, readJson } = require('./files');
const { FaultPack } = require('./kept_pack');

const BASE = '/dev/shm', OUT_DIR = 'cat-faults', IN_DIR = 'cat-clusters-faults', IN_DIR_2 = 'cat-clusters-faults-2';
const MAX_OUT = 64 * 1024, MAX_IN = 256 * 1024, MAX_KEPT = 2048 * 1024;
const MAX_TEXTS = 1500, MAX_RU = 300;
const CLEAR_MS = 400 * 86400000;
const KEY = /^(\d{1,3}):([0-9A-F]{6})$/;
const TEXTS = 'texts.json';
const BY = ['table', 'bmw', 'claude'];
const LINK = ['off', 'wait', 'late', 'refused', 'done'], NONE = ['bmw', 'many', 'soon', 'held', 'server'];
/** So long after a list was put out Cat Clusters may not have looked yet (it does so every 15 s): nothing is wrong. */
const LOOK_MS = 40000;

const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const plain = (o) => !!o && typeof o === 'object' && !Array.isArray(o);

/** One text of the server, or null: a line of 1 to 300 characters and three words of ours, nothing else is taken over. */
function cleanText(t) {
    if (!plain(t) || typeof t.ru !== 'string') return null;
    const ru = t.ru.trim();
    if (!ru || ru.length > MAX_RU || /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u200b-\u200f\u202a-\u202e\u2066-\u2069]/.test(ru)) return null;
    return { ru, sure: t.sure === 'known' ? 'known' : 'likely', care: t.care === 'soon' || t.care === 'show' ? t.care : null, by: BY.indexOf(t.by) >= 0 ? t.by : null };
}
/** The texts of x that are texts, by key; wanted(key): false leaves one out. */
function cleanTexts(x, wanted) {
    const out = {};
    if (!plain(x) || x.v !== 1 || !plain(x.texts)) return out;
    Object.keys(x.texts).slice(0, 4000).forEach((k) => {
        const m = KEY.exec(k);
        if (!m || Number(m[1]) > 255 || String(Number(m[1])) !== m[1] || (wanted && !wanted(k))) return;
        const t = cleanText(x.texts[k]);
        if (t && Object.keys(out).length < MAX_TEXTS) out[k] = t;
    });
    return out;
}

/** Why codes have no text, by key: words of ours only, the same keys as the texts'. */
function cleanNone(x, wanted) {
    const out = {};
    if (!plain(x) || x.v !== 1 || !plain(x.none)) return out;
    Object.keys(x.none).slice(0, 4000).forEach((k) => {
        const m = KEY.exec(k);
        if (m && Number(m[1]) <= 255 && String(Number(m[1])) === m[1] && NONE.indexOf(x.none[k]) >= 0 && wanted(k) && Object.keys(out).length < MAX_TEXTS) out[k] = x.none[k];
    });
    return out;
}

class Handoff {
    /** o: { dataDir, log, base (tests: instead of /dev/shm) } */
    constructor(o) {
        const base = o.base || process.env.CAT_FAULTS_SHM || BASE;
        this.out = path.join(base, OUT_DIR);
        this.in = path.join(base, IN_DIR); this.in2 = path.join(base, IN_DIR_2);
        this.file = path.join(o.dataDir, TEXTS);
        this.log = o.log;
        this.stamp = null;
        this.warned = false;
        this._texts = cleanTexts(readJson(this.file, MAX_KEPT));
        this.pack = new FaultPack({ dataDir: o.dataDir, log: this.log });
        this._found = {};                        // of the pack: the texts of the entries that were asked about
        this._all = null;
        this.asked = null;                       // { types, keys, done } of know()
        this.coming = null;                      // the tag of a pack that is on its way here
        this.link = null;                        // what in.json says of the way: { at, state, none }, or null: nothing yet
        this.since = mono();                     // when the page was opened or a list was put out last
    }

    /** The server's texts, by '<address>:<CODE>'. */
    texts() { return this._all || (this._all = Object.assign({}, this._found, this._texts)); }

    /** Somebody looks at the page (again): Cat Clusters gets its time to answer. */
    opened() { this.since = mono(); this.stamp = null; this._tell(); }

    /** These entries are on the page (types: { address: type }): done() when the pack has words for some of them, now or when it comes. */
    know(types, keys, done) { this.asked = { types, keys, done }; this._find(); }
    _find() {
        const q = this.asked;
        if (!q || !this.pack.tag()) return;
        this.pack.find(q.types, q.keys).then((got) => {
            if (this.asked !== q || JSON.stringify(got) === JSON.stringify(this._found)) return;
            this._found = got;
            this._all = null;
            q.done();
        });
    }
    /** Which pack is here, for Cat Clusters. */
    _tell() {
        try { this._folder(); writeSafe(path.join(this.out, 'pack.json'), JSON.stringify({ v: 1, tag: this.pack.tag() }), 0o644); } catch (e) { /* then it brings none */ }
    }
    /** What in.json says of the pack; and one that is on its way: is it there yet? */
    _packs(x, dir) {
        if (x && x.pack === null && this.pack.tag()) { this.pack.drop(); this._found = {}; this._all = null; this._tell(); return true; }
        if (x) this.coming = typeof x.pack === 'string' && x.pack !== this.pack.tag() ? x.pack : null;
        if (!this.coming || !this.pack.take(path.join(this.from, 'pack.bin'), dir.uid, this.coming)) return false;
        this.coming = null;
        this._tell();
        this._find();
        return false;
    }

    /**
     * Why the entry k has no text now. at: the time of the newest list. 'wait' | 'late' | 'refused' | 'soon' | 'held' | 'off' | 'nobody' (no word
     * of Cat Clusters: it is not there, or older than 0.45.1; or its last word is of an older list: it was there once, for
     * it looks every 15 s) | 'bmw' | 'many' | 'server'.
     */
    why(k, at) {
        const l = this.link, none = l && has(l.none, k) ? l.none[k] : null;
        if (none === 'bmw' || none === 'many') return none;
        if (!l) return mono() - this.since < LOOK_MS ? 'wait' : 'nobody';
        if (l.state === 'off') return 'off';
        if (l.at < at) return mono() - this.since < LOOK_MS ? 'wait' : 'nobody';
        if (l.state === 'late' || l.state === 'wait') return l.state;
        return l.state === 'refused' ? 'refused' : none || 'server';
    }

    /**
     * Put a complete read (never a demo) where Cat Clusters finds it. cleared: the last clear this app knows, or null.
     * A clear that the clock puts after this read, or years before it, was made while the clock was wrong: it is left
     * out (the server keeps the one it was told), for a list that contradicts itself is refused as a whole.
     */
    publish(read, cleared) {
        if (!read || read.complete !== true || read.over) return false;
        const body = JSON.stringify({
            v: 1, at: read.at, scope: read.scope,
            units: read.units.map((u) => [u.a, u.type, u.how]), list: read.list.map((x) => [x.a, x.code, x.st]),
            cleared: cleared && cleared.units.length && cleared.at <= read.at && read.at - cleared.at <= CLEAR_MS ? { at: cleared.at, units: cleared.units } : null,
        });
        if (body.length > MAX_OUT) return false;
        try {
            this._folder();
            writeSafe(path.join(this.out, 'out.json'), body, 0o644);
            this.since = mono();
            return true;
        } catch (e) {
            if (!this.warned) this.log.warn('the list is not handed on: ' + (e && e.message || e));
            this.warned = true;
            return false;
        }
    }
    /** Is there a list of ours for Cat Clusters? */
    there() { try { return fs.lstatSync(path.join(this.out, 'out.json')).isFile(); } catch (e) { return false; } }
    /** Our own folder: made by us, no link, nobody else can write to it. */
    _folder() {
        let st = null;
        try { st = fs.lstatSync(this.out); } catch (e) { st = null; }
        if (!st) { fs.mkdirSync(this.out, 0o755); fs.chmodSync(this.out, 0o755); st = fs.lstatSync(this.out); }
        if (!st.isDirectory() || st.uid !== process.getuid() || (st.mode & 0o022)) throw new Error(this.out + ' is not ours');
    }

    /**
     * Look whether Cat Clusters has put something there; wanted(key): is it about an entry this app has read? True when there
     * are new texts, or a new word on why there are none. Never throws.
     */
    take(wanted) {
        try {
            const there = [this.in, this.in2].map((d) => { try { const s = fs.lstatSync(d); return s.isDirectory() && !(s.mode & 0o002) ? { d, s, t: fs.lstatSync(path.join(d, 'in.json')).mtime.getTime() } : null; } catch (e) { return null; } }).filter(Boolean);
            if (!there.length) return false;
            // (of the two the one written last, by the number in it; the time of a file goes by a clock that GPS sets. One without a number is an older version's)
            if (there.length > 1) there.forEach((q) => { const y = readJson(path.join(q.d, 'in.json'), MAX_IN, q.s.uid); q.n = plain(y) && typeof y.n === 'number' ? y.n : null; });
            const both = there.length > 1 && there[0].n !== null && there[1].n !== null, one = there.length > 1 && (both ? there[1].n >= there[0].n : there[1].t >= there[0].t) ? there[1] : there[0], dir = one.s;
            this.from = one.d;
            const file = path.join(this.from, 'in.json'), st = fs.lstatSync(file), stamp = [st.ino, st.size, st.mtime.getTime()].join(':');
            if (stamp === this.stamp) return this._packs(null, dir);
            this.stamp = stamp;
            if (!st.isFile() || st.uid !== dir.uid) return false;
            const x = readJson(file, MAX_IN, dir.uid), got = cleanTexts(x, wanted), was = JSON.stringify(this.link);
            if (plain(x) && x.v === 1 && LINK.indexOf(x.link) >= 0) this.link = { at: typeof x.at === 'number' ? x.at : 0, state: x.link, none: cleanNone(x, wanted) };
            const gone = plain(x) && x.v === 1 && this._packs(x, dir);
            const fresh = Object.keys(got).filter((k) => !has(this._texts, k) || JSON.stringify(this._texts[k]) !== JSON.stringify(got[k]));
            if (!fresh.length) return gone || JSON.stringify(this.link) !== was;
            const all = Object.assign({}, this._texts, got), keys = Object.keys(all);
            keys.slice(0, Math.max(0, keys.length - MAX_TEXTS)).forEach((k) => { delete all[k]; });
            this._texts = all;
            this._all = null;
            try { writeSafe(this.file, JSON.stringify({ v: 1, texts: all })); } catch (e) { this.log.warn('the texts are not kept: ' + (e && e.message || e)); }
            this.log.info('texts from the server: ' + fresh.length + ' new');
            return true;
        } catch (e) { return false; }
    }
}

module.exports = { Handoff, cleanTexts, cleanText, cleanNone, OUT_DIR, IN_DIR };
