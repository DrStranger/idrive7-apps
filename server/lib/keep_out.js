'use strict';
/**
 * keep_out.js - «Скачать всё» (server/KEEP.md): the owner's own things as one archive, format `catkeep-export` 1: a tar whose paths are those
 * under RECV_DATA, then settings.json, keys.json when he ticked it, and MANIFEST.json as the last file with the sha256 and the size of each.
 *
 *   await write({ root, cfg, version, keys, out, now })  -> { files, bytes, unknown, gone: files that went while it ran }
 *     out: async (Buffer) => void: the next piece, settled when more may come; it rejects when nobody listens any more
 *
 * What goes in is keep_map.js's word and nobody else's. One piece of one file is held at a time (a trip is read under no lock: a segment never
 * changes once it is there, trip.json is read first, so a minute that arrives meanwhile makes the archive's trip.json at most one behind its
 * folder, which the store mends at a start). A folder or a
 * file that cannot be read breaks the archive off: without its MANIFEST.json no server takes it.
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
const Tar = require('./keep_tar');

const FORMAT = 'catkeep-export', V = 1, PIECE = 64 * 1024, MiB = 1024 * 1024, JSON_MAX = 32 * MiB;
/** An archive holds at most so many files, and its list so many bytes: what the import takes (keep_in.js). */
const FILES_MAX = 200000, LIST_MAX = 40 * MiB;
const obj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

/** Is a source of cameras a bought one? (the table of the camera base; without it nothing that names a source goes out) */
function paid(source) {
    try { const S = require('../cams/settings'); return !S.SRC[source] || S.isPaid(source); } catch (e) { return true; }
}
/** The car's marks without the names of records of a bought base. */
function openMarks(v) {
    if (!obj(v) || !Array.isArray(v.marks)) return v;
    return Object.assign({}, v, { marks: v.marks.map((m) => {
        if (!obj(m) || typeof m.hide !== 'string' || !paid(m.hide.split(':')[0])) return m;
        const x = Object.assign({}, m);
        delete x.hide;
        return x;
    }) });
}

/** The files of reports/<car>/ that go in. -> [{ rel, value | none: as it lies }] */
async function history(root, car) {
    const dir = path.join(root, 'reports', car), at = (f) => 'reports/' + car + '/' + f, read = (f) => IO.readJson(path.join(dir, f), JSON_MAX), out = [];
    const here = async (trip) => !!(await fsp.lstat(path.join(root, 'cars', car, 'trips', trip, 'seg')).catch(() => null));
    const ix = await read('index.json');
    if (!obj(ix) || !obj(ix.trips)) return out;
    const trips = {}, gone = [];
    for (const id of Object.keys(ix.trips)) {
        if (!Map1.taken(at(id + '.json')) || !obj(ix.trips[id])) continue;
        const e = ix.trips[id];
        if (await here(id)) trips[id] = Object.assign({}, e, obj(e.basis) ? { basis: Object.assign({}, e.basis, { calc: 0 }) } : {});
        else { trips[id] = e; gone.push(id); }
    }
    out.push({ rel: at('index.json'), value: Object.assign({}, ix, { trips }) });
    if (!gone.length) return out;
    const was = new Set(gone), only = async (f) => {
        const v = await read(f), list = obj(v) && Array.isArray(v.trips) ? v.trips.filter((h) => obj(h) && was.has(h.trip)) : [];
        if (list.length) out.push({ rel: at(f), value: Object.assign({}, v, { trips: list }) });
    };
    await only('health.json');
    await only('tyres.json');
    const st = await read('state.json');
    if (obj(st) && was.has(st.trip)) out.push({ rel: at('state.json') });
    if (gone.length === Object.keys(trips).length) out.push({ rel: at('records.json') });
    gone.forEach((id) => out.push({ rel: at(id + '.json') }));
    return out;
}

/** keys.json of the archive: the hashes of the cars' and the phones' keys, nothing that waits. */
async function keysOf(root) {
    const k = await IO.readJson(path.join(root, 'keys.json'), 4 * MiB), p = await IO.readJson(path.join(root, 'phones.json'), 4 * MiB);
    return { v: 1, cars: obj(k) && obj(k.cars) ? k.cars : {}, phones: obj(p) && Array.isArray(p.phones) ? p.phones : [] };
}

async function write(o) {
    const root = path.resolve(o.root), rows = [], r = { files: 0, bytes: 0, unknown: 0, gone: 0 };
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
        try { fh = await fsp.open(path.join(root, rel), IO.READ_FLAGS); } catch (e) { if (e.code === 'ENOENT') { r.gone++; return; } throw e; }
        try {
            const st = await fh.stat(), sum = crypto.createHash('sha256');
            if (!st.isFile()) return;
            await o.out(Tar.header(rel, st.size, st.mtimeMs));
            for (let off = 0; off < st.size;) {
                const got = (await fh.read(piece, 0, Math.min(PIECE, st.size - off), off)).bytesRead;
                if (!got) throw Object.assign(new Error('a file got shorter'), { code: 'short' });
                const part = piece.subarray(0, got);
                sum.update(part);
                await o.out(part);
                off += got;
            }
            await o.out(Tar.pad(st.size));
            row(rel, st.size, sum.digest('hex'));
        } finally { await fh.close().catch(() => {}); }
    }

    const names = async (rel) => { try { return (await fsp.readdir(path.join(root, rel))).sort(); } catch (e) { if (e.code === 'ENOENT') return []; throw e; } };
    /** A trip: trip.json first, then its minutes. */
    async function trip(dir) {
        if (await fsp.lstat(path.join(root, dir, 'trip.json')).catch(() => null)) await file(dir + '/trip.json');
        for (const f of await names(dir)) if (f !== 'trip.json' && f !== 'seg') r.unknown++;
        for (const f of await names(dir + '/seg')) if (Map1.taken(dir + '/seg/' + f)) await file(dir + '/seg/' + f); else r.unknown++;
    }

    const cars = new Set();
    const isTrip = (rel) => /^cars\/[^/]+\/trips\/[^/]+\/$/.test(rel) && Map1.taken(rel + 'trip.json'), trips = [];
    // the trips' folders are only noted here, not listed: a list of every minute of every year would be the one thing that grows
    for await (const x of Map1.walk(root, (rel) => { if (!isTrip(rel)) return false; trips.push(rel.slice(0, -1)); return true; })) {
        while (trips.length) await trip(trips.shift());
        if (x.why) throw Object.assign(new Error('a folder that cannot be read'), { code: x.why });      // better no archive than one with a hole
        if (x.side === null) { r.unknown++; continue; }
        if (x.side === 'part') { cars.add(x.rel.split('/')[1]); continue; }
        if (x.side !== 'in') continue;
        if (x.rel === 'cams/in/marks.json') { const v = await IO.readJson(path.join(root, x.rel), 16 * MiB); if (v) await json(x.rel, openMarks(v)); else r.unknown++; continue; }
        if (x.rel === 'papers/index.json') { const v = await IO.readJson(path.join(root, x.rel), JSON_MAX); n.papers = v && Array.isArray(v.papers) ? v.papers.length : 0; }
        await file(x.rel);
    }
    while (trips.length) await trip(trips.shift());
    for (const car of cars) for (const x of await history(root, car)) if (x.value) await json(x.rel, x.value); else await file(x.rel);
    await json('settings.json', { v: 1, server: o.version, tz: o.cfg.tz, currency: o.cfg.currency });
    if (o.keys) await json('keys.json', await keysOf(root));
    const head = JSON.stringify({ format: FORMAT, v: V, made: new Date(o.now).toISOString(), server: o.version, n, unknown: r.unknown });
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

module.exports = { write, FORMAT, V, FILES_MAX, LIST_MAX, openMarks };
