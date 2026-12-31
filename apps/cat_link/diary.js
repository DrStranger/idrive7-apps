'use strict';
/**
 * diary.js - what the page says of the trips that the recorder does not keep: how far this one is, how far and when the last one was, when the server was last heard,
 * and its address, so that «Подключить заново» finds it after «Отключить». Kept in data/diary.json: { v, at, km, seen, host, lost }. Kilometres are the speed by the time;
 * no place is written here. And since when pieces of trips had to be erased unsent (how many, shared/rec_store.js counts), and how many of them he has been told of.
 *
 *   d.step()  once a second      d.now()  { km, secs } | null      d.last  { at, km } | null      d.seen  ms | null      d.host
 *   d.lost  { segs, trips, since: ms | null, told: how many pieces he has said «Понятно» to, seen: [the store's own two counts] }      d.tell()  he has said it
 * Never throws. Plain Node 8 (the car's 8.16.2).
 */
const fs = require('fs');
const path = require('path');
const { writeFileAtomicSync } = require('./atomic');
const { hrMono } = require('./shm_box');

const GAP_MS = 5000, KEEP_MS = 60000, SET = Date.UTC(2026, 0, 1);       // SET: a wall clock before it was never set
const num = (v, lo, hi) => (typeof v === 'number' && v >= lo && v <= hi ? v : null);

class Diary {
    /** o: dataDir, recorder, up, store, standing; tests: mono, now. */
    constructor(o) {
        this.o = o; this.file = path.join(o.dataDir, 'diary.json');
        this.mono = o.mono || hrMono; this.clock = o.now || Date.now;
        let j = null;
        try { j = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch (e) { j = null; }
        if (!j || typeof j !== 'object' || j.v !== 1) j = {};
        this.last = num(j.at, 1, 1e14) !== null && num(j.km, 0, 1e5) !== null ? { at: j.at, km: j.km } : null;
        this.seen = num(j.seen, 1, 1e14);
        this.host = typeof j.host === 'string' && j.host.length < 300 ? j.host : null;
        const l = j.lost && typeof j.lost === 'object' ? j.lost : {}, n = (v) => num(v, 0, 1e9) || 0;
        this.lost = { segs: n(l.segs), trips: n(l.trips), since: num(l.since, SET, 1e14), told: n(l.told), seen: Array.isArray(l.seen) ? [n(l.seen[0]), n(l.seen[1])] : [0, 0] };
        this.none = !j.v;                    // no diary: pieces that are lost already went at a time nobody knows
        this.trip = null; this.km = 0; this.at = null; this.wrote = -Infinity; this.dirty = false;
    }
    step() {
        try {
            const t = this.mono(), id = this.o.recorder.trip ? this.o.recorder.trip.id || 'trip' : null, v = this.o.standing ? this.o.standing.speed : null;
            if (id !== this.trip) {
                if (this.trip !== null) { this.last = { at: this.clock(), km: Math.round(this.km * 10) / 10 }; this.dirty = true; this.wrote = -Infinity; }
                this.trip = id; this.km = 0;
            } else if (id !== null && typeof v === 'number' && this.at !== null && t - this.at < GAP_MS) this.km += v * (t - this.at) / 3600000;
            this.at = t;
            const u = this.o.up.view(), host = typeof u.url === 'string' && u.url ? u.url : u.host;
            if (host && host !== this.host) { this.host = host; this.dirty = true; }
            const ok = u.paired === true ? num(u.lastAt, 1, 1e14) : null;
            if (ok !== null && ok !== this.seen) { this.seen = ok; this.dirty = true; }
            this._erased();
            if (this.dirty && t - this.wrote >= KEEP_MS) { this.wrote = t; if (!writeFileAtomicSync(this.file, JSON.stringify({ v: 1, at: this.last && this.last.at, km: this.last && this.last.km, seen: this.seen, host: this.host, lost: this.lost }))) this.dirty = false; }
        } catch (e) { /* the page says less */ }
    }
    /** What the store has counted since the last look, once it has read its own file. That may say less than before: killed with the flash full, it could not write it. Ours never goes down. */
    _erased() {
        const s = this.o.store ? this.o.store.stats() : null, l = this.lost;
        if (!s || !s.ready) return;
        const more = Math.max(0, s.erasedSegs - l.seen[0]), trips = Math.max(0, s.erasedTrips - l.seen[1]), now = this.clock(), none = this.none;
        this.none = false;
        if (s.erasedSegs === l.seen[0] && s.erasedTrips === l.seen[1]) return;
        if (more && !l.segs && !none) l.since = now >= SET ? now : null;
        l.segs += more; l.trips += trips; l.seen = [s.erasedSegs, s.erasedTrips];
        this.dirty = true; this.wrote = -Infinity;
    }
    tell() { this.lost.told = this.lost.segs; this.dirty = true; this.wrote = -Infinity; }
    /** The server has answered just now (a code accepted). */
    heard() { this.seen = this.clock(); this.dirty = true; }
    now() { return this.trip === null ? null : { km: this.km }; }
}

module.exports = Diary;
