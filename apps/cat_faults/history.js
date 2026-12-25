'use strict';
/**
 * history.js - what the app remembers: the last 20 reads and clears, which units this car has and their types. Codes,
 * addresses and times only: no VIN, no kilometres, no place. One file, faults.json in the app's data folder, written
 * whole and safely (files.js), at most 512 KiB.
 *
 *   { v: 1, units: { address: [type | null, last answered (ms)] }, cleared: { at, units } | null, items: [newest first] }
 *   an item: { k: 'read' | 'before' (kept because a clear was asked for), at, scope, u: [[address, type, how]],
 *              l: [[address, code, status]] }
 *            { k: 'clear', at, t: 'all' | address, stop, gone: [[address, code]], back: [[...]],
 *              kept: [[address, why, nrc | null, entries]] }
 *
 * savedBefore(read) is one of the clear's conditions (clear.js): true only for a read that saveBefore() has written to
 * the disk, fsync and all, in this run of the app.
 */
const path = require('path');
const { writeSafe, readJson } = require('./files');
const { isUnit, isCode } = require('./link');

const FILE = 'faults.json';
const MAX_ITEMS = 20, MAX_BYTES = 512 * 1024;
/** A unit that has not answered for so long is not of this car any more. */
const FORGET_MS = 60 * 86400000;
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
        return {
            k: x.k, at: x.at, scope: x.scope === 'all' ? 'all' : 'stored',
            u: listOf(x.u, 256, (u) => Array.isArray(u) && isUnit(u[0]) && isType(u[1]) && HOW.indexOf(u[2]) >= 0).map((u) => u.slice(0, 3)),
            l: listOf(x.l, 1000, (e) => Array.isArray(e) && isUnit(e[0]) && isCode(e[1]) && isStatus(e[2])).map((e) => e.slice(0, 3)),
        };
    }
    if (x.k === 'clear' && isTarget(x.t)) {
        const pair = (e) => Array.isArray(e) && isUnit(e[0]) && isCode(e[1]);
        return {
            k: 'clear', at: x.at, t: x.t, stop: typeof x.stop === 'string' ? x.stop.slice(0, 20) : null, checked: x.checked === true,
            gone: listOf(x.gone, 1000, pair).map((e) => e.slice(0, 2)), back: listOf(x.back, 1000, pair).map((e) => e.slice(0, 2)),
            kept: listOf(x.kept, 256, (e) => Array.isArray(e) && isUnit(e[0]) && typeof e[1] === 'string').map((e) => [e[0], e[1].slice(0, 20), isStatus(e[2]) ? e[2] : null, isMs(e[3]) ? e[3] : 0]),
        };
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
                if (isUnit(Number(a)) && Array.isArray(u) && isType(u[0]) && isMs(u[1])) this.units[Number(a)] = [u[0], u[1]];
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
        return { k, at: read.at, scope: read.scope, u: read.units.map((u) => [u.a, u.type, u.how]), l: read.list.map((x) => [x.a, x.code, x.st]) };
    }

    /**
     * A complete read: its units are of this car, and it is the newest item. A read that found the very same as the read
     * before it takes that one's place (twenty openings of the page are not twenty lines). False: not written.
     */
    addRead(read) {
        read.units.forEach((u) => { if (u.how === 'ok') this.units[u.a] = [u.type, read.at]; else if (u.how === 'refused' && !this.units[u.a]) this.units[u.a] = [u.type, read.at]; });
        Object.keys(this.units).forEach((a) => { if (read.at - this.units[a][1] > FORGET_MS) delete this.units[a]; });
        const item = History._of(read, 'read'), last = this.items[0];
        const what = (x) => JSON.stringify([x.scope, x.u.map((u) => [u[0], u[2]]), x.l]);
        if (last && last.k === 'read' && what(last) === what(item)) this.items.shift();
        this._add(item);
        return this._try('read');
    }
    _try(what) { try { this._write(); return true; } catch (e) { this.log.warn('history: ' + what + ' not written: ' + (e && e.message || e)); return false; } }

    /** The list as it is before a clear: on the disk when this returns true. */
    saveBefore(read) {
        if (!read || read.complete !== true) return false;
        if (this._before.has(read)) return true;
        const kept = this.items.slice(), item = History._of(read, 'before'), i = this.items.findIndex((x) => x.k === 'read' && x.at === read.at);
        if (i >= 0) this.items[i] = item; else this._add(item);
        if (!this._try('the list before the clear')) { this.items = kept; return false; }
        this._before.add(read);
        return true;
    }
    savedBefore(read) { return !!read && this._before.has(read); }

    /** A clear and what came of it (outcome.js). */
    addClear(run, out) {
        if (run.done.length) this.cleared = { at: run.at, units: run.done.slice(0, 128) };
        this._add({
            k: 'clear', at: run.at, t: run.target, stop: run.stop, checked: out.checked,
            gone: out.gone.map((x) => [x.a, x.code]), back: out.back.map((x) => [x.a, x.code]), kept: out.kept.map((x) => [x.a, x.why, x.nrc, x.n]),
        });
        return this._try('the clear');
    }
}

module.exports = { History, FILE, MAX_ITEMS, MAX_BYTES, cleanItem };
