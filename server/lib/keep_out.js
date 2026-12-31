'use strict';
/**
 * keep_out.js - «Скачать всё» (server/KEEP.md): the owner's own things as one archive, format `catkeep-export` 1: a tar whose paths are those
 * under RECV_DATA, then settings.json, keys.json when he ticked it, and MANIFEST.json as the last file with the sha256 and the size of each.
 *
 *   await write({ root, cfg, version, keys, out, now })  -> { files, bytes, unknown, gone: files that went while it ran, missing: photos that a paper names and that are
 *                                                                 not in the archive, waiting: papers not read yet, keep_map.js }
 *     out: async (Buffer) => void: the next piece, settled when more may come; it rejects when nobody listens any more
 *
 * What goes in is keep_map.js's word and nobody else's. One piece of one file is held at a time (a trip is read under no lock: a segment never
 * changes once it is there, trip.json is read first, so a minute that arrives meanwhile makes the archive's trip.json at most one behind its
 * folder, which the store mends at a start; the list of the papers goes before their photos, so one that arrives meanwhile is in neither or, its photo
 * only, in the archive without a line). A folder or a
 * file that cannot be read breaks the archive off: without its MANIFEST.json no server takes it. So does one that the archive must understand and cannot
 * (broken, too long, a link): the papers' list, the index and the history of the reports, the camera marks, the keys. Such an error has `file` and `code`.
 *
 *   await look(root, keys)      before the first byte is sent: rejects with that error when a folder or one of those files cannot be read now
 *
 * The files of 'part' are made for the archive (history()): what the trips in it cannot give again.
 *   index.json     the entries of the trips that are here, their `calc` 0: the new server makes each report anew as after an update, without
 *                  sending a message a second time; whole ones of trips that are gone
 *   <trip>.json, health.json, tyres.json, state.json, records.json      of trips that are gone only
 */
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const IO = require('./report_io');
const Map1 = require('./keep_map');
const F = require('./format');
const Tar = require('./keep_tar');

const FORMAT = 'catkeep-export', V = 1, PIECE = 64 * 1024, MiB = 1024 * 1024, JSON_MAX = 32 * MiB;
/** An archive holds at most so many files, and its list so many bytes: what the import takes (keep_in.js). */
const FILES_MAX = 200000, LIST_MAX = 40 * MiB;
/** The files of reports/<car>/ that are no trip's report. */
const NO_TRIP = /^(index|health|tyres|records|state|wheels|prices)\.json$/;
const obj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

const unread = (file, code) => Object.assign(new Error('cannot be read: ' + file), { code, file });
/** A JSON that the archive must have. -> the object; null: there is none. fits(v): is it one of ours? */
async function must(root, rel, max, fits) {
    const r = await IO.readJsonEx(path.join(root, rel), max);
    if (r.why === 'missing') return null;
    if (r.why || !obj(r.value) || !fits(r.value)) throw unread(rel, r.why || 'broken');
    return r.value;
}
const hasTrips = (v) => obj(v.trips), hasRows = (v) => Array.isArray(v.trips), hasMarks = (v) => Array.isArray(v.marks);
const MARKS = 'cams/in/marks.json', MARKS_MAX = 16 * MiB, PAPERS = 'papers/index.json';

/** Is a source of cameras a bought one? (the table of the camera base; without it nothing that names a source goes out) */
function paid(source) {
    try { const S = require('../cams/settings'); return !S.SRC[source] || S.isPaid(source); } catch (e) { return true; }
}
/**
 * The car's marks without the names of records of a bought base. `k` is such a name too: 31 bits of the id, and the ids are few enough to try them
 * all. Only next to a `hide` of an open base is it known whose it is; there it says nothing that `hide` does not.
 */
function openMarks(v) {
    return Object.assign({}, v, { marks: v.marks.map((m) => {
        if (!obj(m) || (typeof m.hide === 'string' && !paid(m.hide.split(':')[0]))) return m;
        const x = Object.assign({}, m);
        delete x.hide;
        delete x.k;
        return x;
    }) });
}

/**
 * The files of reports/<car>/ that go in. -> [{ rel, value | none: as it lies }]. A trip is gone when it does not lie here, whatever the index says: the
 * index may have been lost, and then the history (health.json, tyres.json) and the reports are all that is left of it.
 */
async function history(root, car) {
    const dir = path.join(root, 'reports', car), at = (f) => 'reports/' + car + '/' + f, out = [];
    const here = async (trip) => !!(await fsp.lstat(path.join(root, 'cars', car, 'trips', trip, 'seg')).catch((e) => { if (e.code === 'ENOENT' || e.code === 'ENOTDIR') return null; throw unread('cars/' + car + '/trips/' + trip, e.code); }));
    const ix = await must(root, at('index.json'), JSON_MAX, hasTrips), trips = {}, gone = [], seen = new Map();
    const isGone = async (id) => { if (!F.isTrip(id)) return false; if (!seen.has(id)) seen.set(id, !(await here(id))); return seen.get(id); };
    for (const id of Object.keys(ix ? ix.trips : {})) {
        if (!F.isTrip(id) || !obj(ix.trips[id])) continue;
        const e = ix.trips[id];
        if (await isGone(id)) { trips[id] = e; gone.push(id); }
        else trips[id] = Object.assign({}, e, obj(e.basis) ? { basis: Object.assign({}, e.basis, { calc: 0 }) } : {});
    }
    if (ix) out.push({ rel: at('index.json'), value: Object.assign({}, ix, { trips }) });
    const only = async (f) => {
        const v = await must(root, at(f), JSON_MAX, hasRows), list = [];
        for (const h of v ? v.trips : []) if (obj(h) && await isGone(h.trip)) list.push(h);
        if (list.length) out.push({ rel: at(f), value: Object.assign({}, v, { trips: list }) });
    };
    await only('health.json');
    await only('tyres.json');
    const st = await must(root, at('state.json'), JSON_MAX, () => true);
    if (st && await isGone(st.trip)) out.push({ rel: at('state.json') });
    if (gone.length && gone.length === Object.keys(trips).length) out.push({ rel: at('records.json') });
    for (const f of (await fsp.readdir(dir)).sort()) {
        const m = /^(.+)\.json$/.exec(f);
        if (m && !NO_TRIP.test(f) && await isGone(m[1])) out.push({ rel: at(f) });
    }
    return out;
}

/** keys.json of the archive: the hashes of the cars' and the phones' keys, nothing that waits. */
async function keysOf(root) {
    const k = await must(root, 'keys.json', 4 * MiB, (v) => obj(v.cars)), p = await must(root, 'phones.json', 4 * MiB, (v) => Array.isArray(v.phones));
    return { v: 1, cars: k ? k.cars : {}, phones: p ? p.phones : [] };
}

/** (one after the other, nothing of them is kept. The papers' list may be too long to be understood: then it goes as it lies) */
async function look(o, withKeys) {
    const root = path.resolve(o), cars = new Set();
    for await (const x of Map1.walk(root)) {
        if (x.why) throw unread(x.rel, x.why);
        if (x.side === 'part') cars.add(x.rel.split('/')[1]);
    }
    await must(root, PAPERS, JSON_MAX, (v) => Array.isArray(v.papers)).catch((e) => { if (e.code !== 'too_big') throw e; });
    await must(root, MARKS, MARKS_MAX, hasMarks);
    for (const car of cars) await history(root, car);
    if (withKeys) await keysOf(root);
}

async function write(o) {
    const root = path.resolve(o.root), rows = [], r = { files: 0, bytes: 0, unknown: 0, gone: 0, missing: 0, waiting: await Map1.waiting(root) }, pages = new Set();
    let listBytes = 0;
    const piece = Buffer.allocUnsafeSlow(PIECE);          // one for all: a new one each time lay about by the hundred megabytes until V8 looked
    const n = { trips: 0, papers: 0, pages: 0, logs: 0 };
    const full = () => Object.assign(new Error('too many files for one archive'), { code: 'too_many' });

    function row(rel, size, sha) {
        const line = JSON.stringify({ path: rel, size, sha256: sha });
        listBytes += line.length + (rows.length ? 2 : 0);
        if (rows.length >= FILES_MAX || listBytes > LIST_MAX) throw full();
        rows.push(line);
        r.files++;
        r.bytes += size;
        if (/\/trip\.json$/.test(rel)) n.trips++; else if (/^papers\/files\//.test(rel)) n.pages++; else if (/\/logs\//.test(rel)) n.logs++;
    }
    async function bytes(rel, buf) {
        await o.out(Tar.header(rel, buf.length, o.now));
        await o.out(buf);
        await o.out(Tar.pad(buf.length));
        row(rel, buf.length, crypto.createHash('sha256').update(buf).digest('hex'));
    }
    const json = (rel, v) => bytes(rel, Buffer.from(JSON.stringify(v)));

    /** A file as it lies. The size is that of the open file: one put in its place meanwhile is another file. */
    async function file(rel) {
        let fh = null;
        try { fh = await fsp.open(path.join(root, rel), IO.READ_FLAGS); } catch (e) { if (e.code === 'ENOENT') { r.gone++; return; } throw unread(rel, e.code || 'error'); }
        pages.delete(rel);
        try {
            const st = await fh.stat(), sum = crypto.createHash('sha256');
            if (!st.isFile()) throw unread(rel, 'not_file');
            await o.out(Tar.header(rel, st.size, st.mtimeMs));
            for (let off = 0; off < st.size;) {
                const got = (await fh.read(piece, 0, Math.min(PIECE, st.size - off), off).catch((e) => { throw unread(rel, e.code || 'error'); })).bytesRead;
                if (!got) throw unread(rel, 'short');
                const part = piece.subarray(0, got);
                sum.update(part);
                await o.out(part);
                off += got;
            }
            await o.out(Tar.pad(st.size));
            row(rel, st.size, sum.digest('hex'));
        } finally { await fh.close().catch(() => {}); }
    }

    const names = async (rel) => { try { return (await fsp.readdir(path.join(root, rel))).sort(); } catch (e) { if (e.code === 'ENOENT') return []; throw unread(rel, e.code || 'error'); } };
    /** A trip: trip.json first, then its minutes. */
    async function trip(dir) {
        const top = await names(dir);
        if (top.includes('trip.json')) await file(dir + '/trip.json');
        for (const f of top) if (f !== 'trip.json' && f !== 'seg') r.unknown++;
        for (const f of await names(dir + '/seg')) if (Map1.taken(dir + '/seg/' + f)) await file(dir + '/seg/' + f); else r.unknown++;
    }

    // the papers' list first, whole and as it lies: what it names was on the disk before it
    const ix = await IO.readFileEx(path.join(root, PAPERS), JSON_MAX), LIST = PAPERS;
    if (ix.buf) {
        let v = null;
        try { v = JSON.parse(ix.buf.toString('utf8')); } catch (e) { v = null; }
        if (!obj(v) || !Array.isArray(v.papers)) throw unread(LIST, 'broken');
        const papers = v.papers;
        n.papers = papers.length;
        papers.forEach((p) => (obj(p) && Array.isArray(p.files) ? p.files : []).forEach((f) => { if (typeof f === 'string' && Map1.taken('papers/files/' + f)) pages.add('papers/files/' + f); }));
        await bytes(LIST, ix.buf);
        ix.buf = null;
    } else if (ix.why !== 'missing' && ix.why !== 'too_big') throw unread(LIST, ix.why);

    const cars = new Set();
    const isTrip = (rel) => /^cars\/[^/]+\/trips\/[^/]+\/$/.test(rel) && Map1.taken(rel + 'trip.json'), trips = [];
    // the trips' folders are only noted here, not listed: a list of every minute of every year would be the one thing that grows
    for await (const x of Map1.walk(root, (rel) => { if (!isTrip(rel)) return false; trips.push(rel.slice(0, -1)); return true; })) {
        while (trips.length) await trip(trips.shift());
        if (x.why) throw unread(x.rel, x.why);      // better no archive than one with a hole
        if (x.side === null) { r.unknown++; continue; }
        if (x.side === 'part') { cars.add(x.rel.split('/')[1]); continue; }
        if (x.side !== 'in') continue;
        if (x.rel === MARKS) { const v = await must(root, MARKS, MARKS_MAX, hasMarks); if (v) await json(MARKS, openMarks(v)); continue; }
        if (x.rel === LIST && ix.why !== 'too_big') continue;            // (it is in, or it came just now: the next archive has it)
        await file(x.rel);
    }
    while (trips.length) await trip(trips.shift());
    for (const car of cars) for (const x of await history(root, car)) if (x.value) await json(x.rel, x.value); else await file(x.rel);
    r.missing = pages.size;
    await json('settings.json', { v: 1, server: o.version, tz: o.cfg.tz, currency: o.cfg.currency });
    if (o.keys) await json('keys.json', await keysOf(root));
    const head = JSON.stringify({ format: FORMAT, v: V, made: new Date(o.now).toISOString(), server: o.version, n, unknown: r.unknown, missing: r.missing, waiting: r.waiting });
    // (a file a line, each written as it is: with many years in it this list is the biggest thing in memory)
    const first = Buffer.from(head.slice(0, -1) + ',"files":[\n'), last = Buffer.from('\n]}'), size = first.length + listBytes + last.length;
    await o.out(Tar.header('MANIFEST.json', size, o.now));
    await o.out(first);
    for (let i = 0; i < rows.length; i += 500) await o.out(Buffer.from((i ? ',\n' : '') + rows.slice(i, i + 500).join(',\n')));
    await o.out(last);
    await o.out(Tar.pad(size));
    await o.out(Tar.END);
    return r;
}

module.exports = { write, look, FORMAT, V, FILES_MAX, LIST_MAX, openMarks };
