'use strict';
/**
 * kept_pack.js - the owner's private pack (shared/faults_pack.js), when his server gives this car one: BMW's texts for this car's own units, so that a new
 * entry has its words at once, without internet. It lies in the app's data folder and nowhere else. Of the file only the head is kept in memory; a
 * unit's part is unpacked when that unit has an entry, looked through and let go. What it says are words to show: nothing here asks the car anything.
 * At each start the file has to have its sum: one that the disk has spoiled is thrown away, and as this app then says that it has none, Cat Clusters
 * brings it again.
 *
 *   const p = new FaultPack({ dataDir, log });   p.tag() -> which one, or null
 *   p.take(file, owner, tag) -> bool             another app's file (handoff.js has looked at its folder): whole, and that very one, or not at all
 *   p.find({ address: type }, ['<address>:<CODE>', ...]) -> Promise of { '<address>:<CODE>': text as handoff.js has them }; never rejects
 *   p.drop()                                     away with it
 *
 * Only for a unit of the very type that the part is for: another unit's code may have the same digits and mean something else.
 */
const fs = require('fs');
const path = require('path');
const Pack = require('./faults_pack');
const { GRAVE } = require('./fault_table');
const { writeSafe } = require('./files');

const KEY = /^(\d{1,3}):([0-9A-F]{6})$/;

/** len bytes of a plain file from `at` (len null: all of it, at most max); null: it is not that. */
function bytesOf(file, at, len, max, owner) {
    let fd = null;
    try {
        fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0) | (fs.constants.O_NONBLOCK || 0));
        const st = fs.fstatSync(fd);
        if (!st.isFile() || st.size > max || (owner !== undefined && st.uid !== owner)) return null;
        const b = Buffer.alloc(len === null ? st.size - at : Math.min(len, st.size - at));
        for (let n = 0; n < b.length;) { const r = fs.readSync(fd, b, n, b.length - n, at + n); if (!r) return null; n += r; }
        return b;
    } catch (e) { return null; } finally { if (fd !== null) try { fs.closeSync(fd); } catch (e) { /* closed */ } }
}

class FaultPack {
    constructor(o) {
        this.file = path.join(o.dataDir, 'pack.bin');
        this.log = o.log;
        this.told = false;                       // a full disk is said once
        const b = bytesOf(this.file, 0, null, Pack.MAX);
        this.head = b && Pack.whole(b);
        if (b && !this.head) { this.drop(); this.log.warn('the pack is spoiled: thrown away'); }
    }
    tag() { return this.head ? this.head.tag : null; }

    take(file, owner, tag) {
        const b = bytesOf(file, 0, null, Pack.MAX, owner), h = b && Pack.whole(b);
        if (!h || h.tag !== tag) return false;
        try { writeSafe(this.file, b); } catch (e) { if (!this.told) this.log.warn('the pack is not kept: ' + (e && e.message || e)); this.told = true; return false; }
        this.head = h;
        this.log.info('the pack: ' + b.length + ' bytes, ' + h.units.length + ' units');
        return true;
    }
    drop() {
        this.head = null;
        try { fs.unlinkSync(this.file); } catch (e) { /* none there */ }
    }

    async find(types, keys) {
        const out = {}, h = this.head, by = new Map();
        if (!h) return out;
        keys.forEach((k) => {
            const m = KEY.exec(k), a = m && Number(m[1]), u = m && h.units.find((x) => x.unit === a && x.type === types[a]);
            if (u) by.set(u, (by.get(u) || []).concat(m[2]));
        });
        for (const [u, codes] of by) {
            const b = bytesOf(this.file, u.at, u.len, Pack.MAX), texts = b && await Pack.unpack(b, u);
            if (this.head !== h) return {};                          // another one, or none, meanwhile
            if (texts) codes.forEach((c) => { const ru = Pack.textOf(texts, c); if (ru) out[u.unit + ':' + c] = { ru, sure: 'known', care: GRAVE.indexOf(u.unit) >= 0 ? 'show' : null, by: 'bmw' }; });
        }
        return out;
    }
}

module.exports = { FaultPack };
