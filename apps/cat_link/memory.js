'use strict';
/**
 * memory.js - is there memory for a second camera base? While the cameras are compared, Cat Clusters and we both hold one. Linux says how much can be had without
 * swapping (MemAvailable of /proc/meminfo).
 *
 *   m.free()       MB, or null: not known            m.low()    under LOW_MB: nothing is compared while driving, Cat Clusters is told so (noshadow)
 *   m.short()      under STOP_MB: a comparison that runs is ended                      m.none()   under NONE_MB: not even the short look while parked
 * Not known is not low: a comparison is the safer way for the warnings. Read once in READ_MS. Never throws. Plain Node 8 (the car's 8.16.2).
 */
const fs = require('fs');
const { hrMono } = require('./shm_box');

const LOW_MB = 150, STOP_MB = 100, NONE_MB = 60, READ_MS = 5000;

class Memory {
    /** o: tests: file, mono. */
    constructor(o) {
        this.file = (o && o.file) || process.env.CAT_LINK_MEMINFO || '/proc/meminfo';
        this.mono = (o && o.mono) || hrMono;
        this.at = null; this.mb = null;
    }
    free() {
        const t = this.mono();
        if (this.at !== null && t >= this.at && t - this.at < READ_MS) return this.mb;
        this.at = t; this.mb = null;
        try {
            const text = fs.readFileSync(this.file, 'utf8'), kb = (k) => { const m = new RegExp('^' + k + ':\\s+(\\d{1,12}) kB', 'm').exec(text); return m ? Number(m[1]) : null; };
            const all = kb('MemAvailable');
            if (all !== null) this.mb = all / 1024;
        } catch (e) { /* not known */ }
        return this.mb;
    }
    _under(n) { const mb = this.free(); return mb !== null && mb < n; }
    low() { return this._under(LOW_MB); }
    short() { return this._under(STOP_MB); }
    none() { return this._under(NONE_MB); }
}

Object.assign(Memory, { LOW_MB, STOP_MB, NONE_MB });
module.exports = Memory;
