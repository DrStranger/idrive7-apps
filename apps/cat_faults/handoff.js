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
 *   /dev/shm/cat-clusters-faults/in.json    Cat Clusters writes, this app reads
 *     { v: 1, at, texts: { '<address>:<CODE>': { ru, sure: 'known' | 'likely', care: 'soon' | 'show' | null, by } } }
 *       by: whose words they are, 'table' (the server's own) | 'bmw' | 'claude' | null
 *
 * One way each. What comes in is taken for anybody's: a folder that is no link and that only its owner can write to, a
 * file of that owner, at most 256 KiB, only texts for codes this app has asked about, only as plain text on the page.
 * There is no request, no command and no address in it, and this file knows neither the reader nor the clear.
 */
const fs = require('fs');
const path = require('path');
const { writeSafe, readJson } = require('./files');

const BASE = '/dev/shm', OUT_DIR = 'cat-faults', IN_DIR = 'cat-clusters-faults';
const MAX_OUT = 64 * 1024, MAX_IN = 256 * 1024, MAX_KEPT = 2048 * 1024;
const MAX_TEXTS = 1500, MAX_RU = 300;
const CLEAR_MS = 400 * 86400000;
const KEY = /^(\d{1,3}):([0-9A-F]{6})$/;
const TEXTS = 'texts.json';
const BY = ['table', 'bmw', 'claude'];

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

class Handoff {
    /** o: { dataDir, log, base (tests: instead of /dev/shm) } */
    constructor(o) {
        const base = o.base || process.env.CAT_FAULTS_SHM || BASE;
        this.out = path.join(base, OUT_DIR);
        this.in = path.join(base, IN_DIR);
        this.file = path.join(o.dataDir, TEXTS);
        this.log = o.log;
        this.stamp = null;
        this.warned = false;
        this._texts = cleanTexts(readJson(this.file, MAX_KEPT));
    }

    /** The server's texts, by '<address>:<CODE>'. */
    texts() { return this._texts; }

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
            return true;
        } catch (e) {
            if (!this.warned) this.log.warn('the list is not handed on: ' + (e && e.message || e));
            this.warned = true;
            return false;
        }
    }
    /** Our own folder: made by us, no link, nobody else can write to it. */
    _folder() {
        let st = null;
        try { st = fs.lstatSync(this.out); } catch (e) { st = null; }
        if (!st) { fs.mkdirSync(this.out, 0o755); fs.chmodSync(this.out, 0o755); st = fs.lstatSync(this.out); }
        if (!st.isDirectory() || st.uid !== process.getuid() || (st.mode & 0o022)) throw new Error(this.out + ' is not ours');
    }

    /**
     * Look whether Cat Clusters has put texts there; wanted(key): is it about an entry this app has read? True when there
     * are new ones. Never throws.
     */
    take(wanted) {
        try {
            const dir = fs.lstatSync(this.in);
            if (!dir.isDirectory() || (dir.mode & 0o002)) return false;
            const file = path.join(this.in, 'in.json'), st = fs.lstatSync(file), stamp = [st.ino, st.size, st.mtime.getTime()].join(':');
            if (stamp === this.stamp) return false;
            this.stamp = stamp;
            if (!st.isFile() || st.uid !== dir.uid) return false;
            const got = cleanTexts(readJson(file, MAX_IN, dir.uid), wanted);
            const fresh = Object.keys(got).filter((k) => !has(this._texts, k) || JSON.stringify(this._texts[k]) !== JSON.stringify(got[k]));
            if (!fresh.length) return false;
            const all = Object.assign({}, this._texts, got), keys = Object.keys(all);
            keys.slice(0, Math.max(0, keys.length - MAX_TEXTS)).forEach((k) => { delete all[k]; });
            this._texts = all;
            try { writeSafe(this.file, JSON.stringify({ v: 1, texts: all })); } catch (e) { this.log.warn('the texts are not kept: ' + (e && e.message || e)); }
            this.log.info('texts from the server: ' + fresh.length + ' new');
            return true;
        } catch (e) { return false; }
    }
}

module.exports = { Handoff, cleanTexts, cleanText, OUT_DIR, IN_DIR };
