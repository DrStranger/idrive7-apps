'use strict';
/**
 * wishes.js - what Cat Clusters does for us while the recording is ours: a scan of the Wi-Fi by its root helper (shared/wifi_seek.js) and, for the server, Maps on
 * cluster's log and its own, which it sends after a trip of its own only. A wish is a new number in our state.json, the answer the same number in Cat Clusters'
 * (shared/link_desk.js _serve). No answer in time: as if there were none.
 *
 *   w.wantScan() -> Promise<code>      w.wantMaps(), w.wantLog() -> Promise<{ gz, done } | null>
 *   w.scan  w.maps  w.log  w.took { log, maps }: for state.json
 *   w.step(word, age, holds) once a second
 * Never throws or rejects. Plain Node 8 (the car's 8.16.2).
 */
const fs = require('fs');
const path = require('path');
const { base, hrMono } = require('./shm_box');
const Plain = require('./plain_file');

const FRESH_MS = 5000, SCAN_MS = 12000, MAPS_MS = 30000, GZ_MAX = 307200;
const CODE_RE = /^[a-z]{1,16}$/;

class Wishes {
    /** o: tests: base, mono. */
    constructor(o) {
        this.dir = path.join((o && o.base) || base(), 'cat-clusters');
        this.mono = (o && o.mono) || hrMono;
        this.n = Math.floor(this.mono() / 1000) % 1e8 + 1;       // never a number of the process before
        this.scan = null; this.maps = null; this.log = null; this.took = { log: null, maps: null };
        this.open = {}; this.there = false;
    }
    _want(what, ms, none) {
        if (!this.there || this.open[what]) return Promise.resolve(none);
        this[what] = ++this.n;
        return new Promise((resolve) => { this.open[what] = { n: this.n, until: this.mono() + ms, none, resolve }; });
    }
    wantScan() { return this._want('scan', SCAN_MS, 'nohelper'); }
    wantMaps() { return this._want('maps', MAPS_MS, null); }
    wantLog() { return this._want('log', MAPS_MS, null); }
    _end(what, v) { const o = this.open[what]; delete this.open[what]; o.resolve(v); }
    step(word, age, holds) {
        this.there = holds === true && !!word && age !== null && age < FRESH_MS;
        ['scan', 'log', 'maps'].forEach((what) => {
            const o = this.open[what], a = o && word ? word[what] : null;
            if (!o) return;
            if (this.there && a && a.n === o.n && a.code !== 'asked') {
                if (what === 'scan') this._end(what, typeof a.code === 'string' && CODE_RE.test(a.code) ? a.code : 'nohelper');
                else this._end(what, a.bytes > 0 ? this._read(what, o.n) : null);
            } else if (!holds || this.mono() >= o.until) { this[what] = null; this._end(what, o.none); }
        });
    }
    _read(what, n) {
        try {
            const gz = Plain.read(path.join(this.dir, what + '.gz'), GZ_MAX, { uid: fs.lstatSync(this.dir).uid }).buf;
            if (!gz || !gz.length) return null;
            return { gz, done: () => { this.took[what] = n; return Promise.resolve(); } };
        } catch (e) { return null; }
    }
}

module.exports = Wishes;
