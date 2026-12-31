'use strict';
/**
 * history.js - what the app remembers: the last 20 reads and clears, which units this car has and their types. Codes,
 * addresses and times only: no VIN, no kilometres, no place. One file, faults.json in the app's data folder, written
 * whole and safely (files.js), at most 512 KiB.
 *
 *   { v: 1, units: { address: [type | null, last answered (ms)], and of a unit that has kept quiet since: how often, and
 *     when that was last counted (ms) }, cleared: { at, units } | null, items: [newest first] }
 *   an item: { k: 'read' | 'before' (kept because a clear was asked for), at, f (when the first of the reads that found
 *              the very same was, if there were others before this one), scope, s: the car's state (link.js),
 *              u: [[address, type, how]], l: [[address, code, status]] }
 *            { k: 'clear', at, t: 'all' | address, open: true (begun, and its end was never written: the app or the
 *              power ended first), stop, gone: [[address, code, status]], back: [[...]], fresh: [[...]] (left out when empty),
 *              kept and unsure: [[address, why, nrc | null, entries]], unread: [address] (outcome.js) }
 *
 * savedBefore(read) is one of the clear's conditions (clear.js): true only for a read that saveBefore() has written to
 * the disk, fsync and all, in this run of the app.
 */
const path = require('path');
const { writeSafe, readJson } = require('./files');
const { isUnit, isCode } = require('./link');

const FILE = 'faults.json';
const MAX_ITEMS = 20, MAX_BYTES = 512 * 1024;
/**
 * A unit is not of this car any more when it kept quiet in so many reads that a unit answers when it is there (whole, the
 * car awake all the time), each so long after the one before: never by the time alone, for then the first read after a
 * long pause would lose it and say «Ошибок нет». The clock may jump (it is wrong until GPS comes): one jump is one of five.
 */
const MISSES = 5, MISS_MS = 10 * 86400000;
const HOW = ['ok', 'refused', 'silent'];

const isMs = (n) => typeof n === 'number' && isFinite(n) && n > 0 && n < 1e14;
const isType = (t) => t === null || isCode(t);
const isStatus = (n) => typeof n === 'number' && n >= 0 && n <= 255 && Math.floor(n) === n;
const listOf = (x, max, ok) => (Array.isArray(x) ? x.slice(0, max).filter(ok) : []);
const isTarget = (t) => t === 'all' || isUnit(t);

/** An item as it may be shown, from whatever the file holds; null: not one. */
function cleanItem(x) {
    if (!x || typeof x !== 'object' || !isMs(x.at)) return null;
    if (x.k === 'read' || x.k === 'before') {
        return Object.assign({ k: x.k, at: x.at }, isMs(x.f) && x.f < x.at ? { f: x.f } : {}, {
            scope: x.scope === 'all' ? 'all' : 'stored', s: isStatus(x.s) && x.s >= 1 && x.s <= 12 ? x.s : null,
            u: listOf(x.u, 256, (u) => Array.isArray(u) && isUnit(u[0]) && isType(u[1]) && HOW.indexOf(u[2]) >= 0).map((u) => u.slice(0, 3)),
            l: listOf(x.l, 1000, (e) => Array.isArray(e) && isUnit(e[0]) && isCode(e[1]) && isStatus(e[2])).map((e) => e.slice(0, 3)),
        });
    }
    if (x.k === 'clear' && isTarget(x.t)) {
        const codes = (l) => listOf(l, 1000, (e) => Array.isArray(e) && isUnit(e[0]) && isCode(e[1]) && isStatus(e[2])).map((e) => e.slice(0, 3));
        const units = (l) => listOf(l, 256, (e) => Array.isArray(e) && isUnit(e[0]) && typeof e[1] === 'string').map((e) => [e[0], e[1].slice(0, 20), isStatus(e[2]) ? e[2] : null, isMs(e[3]) ? e[3] : 0]);
        return Object.assign({ k: 'clear', at: x.at, t: x.t }, x.open === true ? { open: true } : {}, {
            stop: typeof x.stop === 'string' ? x.stop.slice(0, 20) : null, checked: x.checked === true,
            gone: codes(x.gone), back: codes(x.back), kept: units(x.kept), unsure: units(x.unsure), unread: listOf(x.unread, 128, isUnit),
        }, codes(x.fresh).length ? { fresh: codes(x.fresh) } : {});
    }
    return null;
}

class History {
    constructor(dir, log) {
        this.file = path.join(dir, FILE);
        this.log = log;
        this.units = {};
        this.cleared = null;
        this.items = [];
        this._before = new WeakSet();
        const x = readJson(this.file, MAX_BYTES * 2);
        if (x && x.v === 1) {
            Object.keys(x.units && typeof x.units === 'object' ? x.units : {}).slice(0, 256).forEach((a) => {
                const u = x.units[a];
                if (isUnit(Number(a)) && Array.isArray(u) && isType(u[0]) && isMs(u[1])) this.units[Number(a)] = [u[0], u[1]].concat(isStatus(u[2]) && u[2] > 0 && isMs(u[3]) ? [u[2], u[3]] : []);
            });
            if (x.cleared && isMs(x.cleared.at)) { const units = listOf(x.cleared.units, 128, isUnit); if (units.length) this.cleared = { at: x.cleared.at, units }; }
            this.items = listOf(x.items, MAX_ITEMS, () => true).map(cleanItem).filter(Boolean);
        }
    }

    /** { address: type | null } of the units that have answered this car's reads. */
    known() { const out = {}; Object.keys(this.units).forEach((a) => { out[a] = this.units[a][0]; }); return out; }

    _write() {
        const body = () => JSON.stringify({ v: 1, units: this.units, cleared: this.cleared, items: this.items });
        let text = body();
        // too big: the oldest go first, never the newest one
        while (text.length > MAX_BYTES && this.items.length > 1) { this.items.pop(); text = body(); }
        writeSafe(this.file, text);
    }
    _add(item) {
        this.items.unshift(item);
        this.items.length = Math.min(this.items.length, MAX_ITEMS);
    }
    static _of(read, k) {
        return { k, at: read.at, scope: read.scope, s: read.state, u: read.units.map((u) => [u.a, u.type, u.how]), l: read.list.map((x) => [x.a, x.code, x.st]) };
    }

    /**
     * A complete read: its units are of this car, and it is the newest item. A read that found the very same as the read
     * before it takes that one's place (twenty openings of the page are not twenty lines). False: not written.
     */
    addRead(read) {
        read.units.forEach((u) => {
            const have = this.units[u.a];
            // a refusal is an answer: the unit is there
            if (u.how !== 'silent') this.units[u.a] = [u.type || (have ? have[0] : null), read.at];
            else if (have && (read.state === 7 || read.state === 10)) this._missed(u.a, have, read.at);
        });
        const item = History._of(read, 'read'), last = this.items[0];
        const what = (x) => JSON.stringify([x.scope, x.s, x.u.map((u) => [u[0], u[2]]), x.l]);
        if (last && last.k === 'read' && what(last) === what(item)) { item.f = Math.min(last.f || last.at, item.at); this.items.shift(); }
        this._add(item);
        return this._try('read');
    }
    /** A unit that this car had kept quiet in a read of an awake car: counted, and forgotten at the fifth time. */
    _missed(a, u, at) {
        const n = u[2] || 0;
        if (n && at - u[3] < MISS_MS) return;
        if (n + 1 >= MISSES) delete this.units[a]; else this.units[a] = [u[0], u[1], n + 1, at];
    }
    _try(what) { try { this._write(); return true; } catch (e) { this.log.warn('history: ' + what + ' not written: ' + (e && e.message || e)); return false; } }

    /** The list as it is before a clear: on the disk when this returns true. */
    saveBefore(read) {
        if (!read || read.complete !== true) return false;
        if (this._before.has(read)) return true;
        const kept = this.items.slice(), item = History._of(read, 'before'), i = this.items.findIndex((x) => x.k === 'read' && x.at === read.at);
        if (i >= 0 && this.items[i].f) item.f = this.items[i].f;
        if (i >= 0) this.items[i] = item; else this._add(item);
        if (!this._try('the list before the clear')) { this.items = kept; return false; }
        this._before.add(read);
        return true;
    }
    savedBefore(read) { return !!read && this._before.has(read); }

    /** A clear begins (clear.js, before its first request): its line is on the disk when this returns true. */
    begin(run) {
        const kept = this.items.slice();
        this._add({ k: 'clear', at: run.at, t: run.target, open: true, stop: null, checked: false, gone: [], back: [], kept: [], unsure: [], unread: [] });
        if (this._try('the start of a clear')) return true;
        this.items = kept;
        return false;
    }
    /** The line that begin() wrote for this clear is taken out: true when it was there. */
    _begun(run) {
        const x = this.items[0], is = !!x && x.k === 'clear' && x.open === true && x.at === run.at;
        if (is) this.items.shift();
        return is;
    }
    /** Nothing of it was sent after all. */
    drop(run) { if (this._begun(run)) this._try('the end of a clear'); }

    /** A clear and what came of it (outcome.js), in the place of the line that it began with. */
    addClear(run, out) {
        const codes = (l) => l.map((x) => [x.a, x.code, x.st]), units = (l) => l.map((x) => [x.a, x.why, x.nrc, x.n]);
        if (run.done.length) this.cleared = { at: run.at, units: run.done.slice(0, 128) };
        this._begun(run);
        const fresh = codes(out.fresh || []);
        this._add(Object.assign({
            k: 'clear', at: run.at, t: run.target, stop: run.stop, checked: out.checked,
            gone: codes(out.gone), back: codes(out.back), kept: units(out.kept), unsure: units(out.unsure), unread: out.unread.slice(0, 128),
        }, fresh.length ? { fresh } : {}));
        return this._try('the clear');
    }
}

module.exports = { History, FILE, MAX_ITEMS, MAX_BYTES, cleanItem };
