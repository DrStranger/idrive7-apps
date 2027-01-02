'use strict';
/**
 * neighbour.js - which Cat Clusters stands beside us: 'new' (0.46 or later: it says who records), 'old' (it knows nothing of Cat Link and records by its own
 * switch: beside it nothing may be recorded here), 'none', or 'unknown' (not known yet).
 *
 * An old one writes nothing for us, so it is known by two other signs:
 *   - the Store's list of what is installed: one question on the updater's socket, no request;
 *   - the beat of its two displays (/dev/shm/bimmer-lab, shared/screen.js, every 2 s) while no word for us comes. A 0.46 speaks once a second as soon as
 *     our folder is there.
 * 'none' only by the Store's list, or, without an updater, after NONE_MS with neither a word nor a beat. The list is asked for once in ten minutes: a word, or a beat,
 * that came later than its answer is newer than the list, which is then asked for again and binds nobody until it has answered.
 *
 *   const n = new Neighbour({ log, version });   n.look(word, age) -> kind      n.kind   n.version      n.seen()  when it last gave a sign of life, or our start (mono ms)
 * Never throws. Plain Node 8 (the car's 8.16.2).
 */
const fs = require('fs');
const net = require('net');
const path = require('path');
const { base, hrMono } = require('./shm_box');

const FIRST = [0, 46, 0];                    // the first Cat Clusters that hands over
const BEAT_MS = 5000, MUTE_MS = 5000, HELD_MS = 3000, NONE_MS = 60000;
const ASK_MS = 600000, SOON_MS = 30000, ANSWER_MS = 3000, LINE_MAX = 1048576;

/** Is this version before 0.46? Not a version: null. */
function older(v) {
    const m = /^(\d{1,4})\.(\d{1,4})(?:\.(\d{1,4}))?/.exec(typeof v === 'string' ? v : '');
    if (!m) return null;
    const a = [Number(m[1]), Number(m[2]), Number(m[3] || 0)];
    for (let i = 0; i < 3; i++) if (a[i] !== FIRST[i]) return a[i] < FIRST[i];
    return false;
}

class Neighbour {
    /** o: log, version (ours, for the updater's hello); tests: base, mono, sock, net. */
    constructor(o) {
        this.log = o.log || null; this.ours = o.version || '0';
        this.base = o.base || base(); this.mono = o.mono || hrMono;
        this.sock = o.sock || process.env.MGU_UPDATER_SOCK || path.join(this.base, 'mgu-updater', 'updater.sock');
        this.net = o.net || net;
        this.kind = 'unknown'; this.version = null;
        this.from = this.mono();
        this.keys = {}; this.beatAt = null; this.muteAt = null;
        this.store = null;                   // { installed: version | null } once the updater has said it
        this.storeAt = -Infinity;            // when that was
        this.wordAt = -Infinity;             // when its last word was written, by our clock
        this.askAt = null; this.asking = false;
    }
    seen() { return Math.max(this.from, this.beatAt === null ? this.from : this.beatAt, this.wordAt); }
    _beats() {
        ['cluster', 'hud'].forEach((n) => {
            let k = null;
            try { const st = fs.statSync(path.join(process.env.SCREEN_DIR || path.join(this.base, 'bimmer-lab'), n + '.json')); k = st.ino + '|' + st.mtimeMs; } catch (e) { k = null; }
            // a file that lies there is no beat; one that changes is
            if (k !== null && this.keys[n] !== undefined && this.keys[n] !== k) this.beatAt = this.mono();
            this.keys[n] = k;
        });
    }
    look(word, age) {
        try {
            const t = this.mono();
            this._beats();
            const beats = this.beatAt !== null && t - this.beatAt < BEAT_MS, speaks = !!word && age !== null && age < MUTE_MS;
            if (!beats || speaks) this.muteAt = null; else if (this.muteAt === null) { this.muteAt = t; if (this.askAt !== null) this.askAt = Math.min(this.askAt, t - ASK_MS); }
            const mute = this.muteAt !== null && t - this.muteAt >= HELD_MS;
            if (word && age !== null && age >= 0) this.wordAt = Math.max(this.wordAt, t - age); else if (!word) this.wordAt = -Infinity;
            // (its word, or its beat, is newer than the list: installed since)
            const late = !!this.store && !this.store.installed && Math.max(this.wordAt, this.beatAt === null ? -Infinity : this.beatAt) > this.storeAt;
            this._ask(t, late && !speaks);
            const s = late ? null : this.store, had = word && typeof word.ver === 'string' ? word.ver.slice(0, 16) : null;
            this.version = speaks ? had : s ? s.installed : had;
            if (speaks) this.kind = older(had) === true ? 'old' : 'new';
            else if (mute || (s && older(s.installed) === true)) this.kind = 'old';
            else if (s ? s.installed : word) this.kind = 'new';
            else if (s) this.kind = 'none';
            else this.kind = t - Math.max(this.from, late ? this.beatAt : this.from) >= NONE_MS && !beats ? 'none' : 'unknown';
        } catch (e) { /* as it was */ }
        return this.kind;
    }
    /** One line of the updater: is Cat Clusters installed, and which. Nothing is ever asked of it but its list. */
    _ask(t, soon) {
        if (this.asking || (this.askAt !== null && t - this.askAt < (!soon && (this.store || t - this.from > ASK_MS) ? ASK_MS : SOON_MS))) return;
        this.askAt = t; this.asking = true;
        let buf = '', sock = null, timer = null;
        const end = (list) => {
            if (!this.asking) return;
            this.asking = false;
            clearTimeout(timer);
            try { sock.destroy(); } catch (e) { /* gone */ }
            if (!list) return;
            const rows = list.filter((c) => c && typeof c === 'object' && c.id === 'cat_clusters').map((c) => c.installed).filter((v) => typeof v === 'string' && v);
            this.store = { installed: rows.length ? rows[0].slice(0, 16) : null };
            this.storeAt = this.mono();
        };
        timer = setTimeout(() => end(null), ANSWER_MS);
        if (timer.unref) timer.unref();
        try {
            sock = this.net.connect(this.sock);
            sock.setEncoding('utf8');
            sock.on('error', () => end(null));
            sock.on('close', () => end(null));
            sock.on('connect', () => { try { sock.write(JSON.stringify({ op: 'hello', id: 'cat_link', version: this.ours, language: 'en' }) + '\n'); } catch (e) { end(null); } });
            sock.on('data', (d) => {
                buf += d;
                let i;
                while (this.asking && (i = buf.indexOf('\n')) >= 0) {
                    let j = null;
                    try { j = JSON.parse(buf.slice(0, i)); } catch (e) { j = null; }
                    buf = buf.slice(i + 1);
                    if (j && j.type === 'state' && Array.isArray(j.components)) end(j.components);
                }
                if (buf.length > LINE_MAX) end(null);
            });
        } catch (e) { end(null); }
    }
}

Neighbour.older = older;
module.exports = Neighbour;
