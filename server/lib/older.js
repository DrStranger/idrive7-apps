'use strict';
/**
 * older.js - what no longer fits into one of his lists (server/KEEP.md «Nothing of his is dropped»). A list that every page reads has a bound; its oldest rows move
 * into a file of their year beside it, <base>.<year>.json { v: 1, rows: [...] }, and a full one is followed by <base>.<year>-2.json. Nobody reads these for a page:
 * «Скачать всё» takes them, an archive brings them, «Данные» counts them, and they go with the car, the trip or everything.
 *
 *   await put(dir, base, rows, o)     the rows into their years: o.year(row) -> ms, o.key(row) -> text: a row with the key of one that is there takes its place;
 *                                     o.tmp: the folder for the write, o.log. Rejects when a file cannot be read or written now: the caller then drops nothing.
 *                                     o.merge(old, row): the row that stands there from now on, when one of its key was there.
 *                                     The archive first, the list after it: a crash between the two leaves the rows in both, and the next time they fall together
 *   await drop(dir, base, fits, o)    the rows that fit go (his press) -> how many
 *   await change(dir, base, to, o)    each row as to(row) gives it; null: it goes
 *   await count(dir, base)            -> how many rows lie there; a file that cannot be read says nothing.   await any(dir, base): is there such a file?
 *   sound(check)                      -> (value) => is it such a file, each row good by check (keep_fit.js)
 *   RE                                what is behind the base in such a name (years more than sixty, or a hundred parts, no server has: keep_fit.js)
 */
const path = require('path');
const IO = require('./report_io');
const S = require('./shape');

const ROWS = 5000, MAX = 32 * 1024 * 1024, RE = '\\.\\d{4}(-\\d{1,2})?\\.json';
const fits = (v) => S.isObj(v) && v.v === 1 && Array.isArray(v.rows);
const yearOf = (ms) => { const y = new Date(Math.min(S.CLOCK_MAX - 1, Math.max(0, Number(ms) || 0))).getUTCFullYear(); return String(y); };
const named = (base) => new RegExp('^' + base.replace(/[.]/g, '\\.') + '\\.(\\d{4})(?:-(\\d{1,2}))?\\.json$');

/** The files of a year in their order, or of all years. */
async function files(dir, base, year) {
    const re = named(base), part = (f) => Number(re.exec(f)[2] || 1);
    return (await IO.listFiles(dir, re)).filter((f) => year === undefined || re.exec(f)[1] === year).sort((a, b) => (re.exec(a)[1] < re.exec(b)[1] ? -1 : re.exec(a)[1] > re.exec(b)[1] ? 1 : part(a) - part(b)));
}
async function read(file, o) { const v = (await IO.readOwn(file, { max: MAX, fits, log: o.log })).value; return v ? v.rows : []; }

async function put(dir, base, rows, o) {
    const by = new Map();
    rows.forEach((r) => { const y = yearOf(o.year(r)); if (!by.has(y)) by.set(y, new Map()); by.get(y).set(o.key(r), r); });
    // (a trip whose time was found out since belongs to another year now)
    const all = new Map(rows.map((r) => [o.key(r), yearOf(o.year(r))]));
    for (const f of await files(dir, base)) {
        const y = named(base).exec(f)[1], had = await read(path.join(dir, f), o), rest = had.filter((r) => { const now = all.get(o.key(r)); return now === undefined || now === y; });
        if (o.merge) had.forEach((r) => { const k = o.key(r), more = by.get(all.get(k)); if (more) more.set(k, o.merge(r, more.get(k))); });
        if (rest.length < had.length) await IO.writeJson(path.join(dir, f), { v: 1, rows: rest }, o.tmp);
    }
    for (const [year, more] of by) {
        const list = await files(dir, base, year);
        let last = null;
        for (const f of list) {
            const had = await read(path.join(dir, f), o);
            let other = false;
            const now = had.map((r) => { const k = o.key(r), n = more.get(k); if (n === undefined) return r; more.delete(k); if (JSON.stringify(n) === JSON.stringify(r)) return r; other = true; return n; });
            if (other) await IO.writeJson(path.join(dir, f), { v: 1, rows: now }, o.tmp);
            last = { f, rows: now };
        }
        const left = Array.from(more.values());
        for (let part = last ? Number(named(base).exec(last.f)[2] || 1) : 1; left.length; part++) {
            const f = base + '.' + year + (part > 1 ? '-' + part : '') + '.json', had = last && last.f === f ? last.rows : [];
            const take = left.splice(0, Math.max(0, ROWS - had.length));
            if (take.length) await IO.writeJson(path.join(dir, f), { v: 1, rows: had.concat(take) }, o.tmp);
        }
    }
}

async function drop(dir, base, gone, o) {
    let n = 0;
    for (const f of await files(dir, base)) {
        const had = await read(path.join(dir, f), o), rest = had.filter((r) => !gone(r));
        if (rest.length === had.length) continue;
        n += had.length - rest.length;
        await IO.writeJson(path.join(dir, f), { v: 1, rows: rest }, o.tmp);
    }
    return n;
}

async function change(dir, base, to, o) {
    for (const f of await files(dir, base)) {
        const had = await read(path.join(dir, f), o), now = had.map(to).filter(Boolean);
        if (JSON.stringify(now) !== JSON.stringify(had)) await IO.writeJson(path.join(dir, f), { v: 1, rows: now }, o.tmp);
    }
}

async function count(dir, base) {
    let n = 0;
    for (const f of await files(dir, base).catch(() => [])) { const v = await IO.readJson(path.join(dir, f), MAX); if (fits(v)) n += v.rows.length; }
    return n;
}

const any = async (dir, base) => (await files(dir, base).catch(() => [])).length > 0;

const sound = (check) => (v) => fits(v) && v.rows.length <= ROWS && v.rows.every((r) => check(r));

module.exports = { put, drop, change, count, any, sound, RE, ROWS };
