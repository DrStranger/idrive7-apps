'use strict';
/**
 * keep_out.js - «Скачать всё» (server/KEEP.md): the owner's own things as one archive, format `catkeep-export` 1: a tar whose paths are those
 * under RECV_DATA, then settings.json, keys.json when he ticked it, and MANIFEST.json as the last file with the sha256 and the size of each.
 *
 *   await write({ root, cfg, version, keys, out, now })  -> { files, bytes, unknown, gone: files that went while it ran, missing: photos that a paper names and that are
 *                                                                 not in the archive, waiting: papers not read yet, keep_map.js, unread: how many no server would read, refused: [{ path, why, rule, max }],
 *                                                                 the first of them }
 *     out: async (Buffer) => void: the next piece, settled when more may come; it rejects when nobody listens any more
 *   await look({ root, cfg, version, keys, now, seen, stop, wait, most })     (most: another FILES_MAX, for a check; wait: () => a promise it stands still for before each file) the same without the archive, before its first byte: rejects when it would, and says what write() says. Every JSON is judged, nothing else is
 *                                                                 opened. seen: a Map kept for the next look (a trip that did not change is not read again); stop(): true: given up (code 'stopped')
 *
 * keep_fit.js judges every file as the import will. One that would be refused does not make the archive useless and is not left out in silence: it goes as plain bytes to
 * unread/<its path> (its line in the list has `why`), where no server opens it; so do the photos of papers whose list goes there, for a server without the list throws them away.
 *
 * What goes in is keep_map.js's word and nobody else's. One piece of one file is held at a time (a trip is read under no lock: a segment never
 * changes once it is there, trip.json is read first, so a minute that arrives meanwhile makes the archive's trip.json at most one behind its
 * folder, which the store mends at a start; the list of the papers goes before their photos, so one that arrives meanwhile is in neither or, its photo
 * only, in the archive without a line). A folder or a
 * file that cannot be read breaks the archive off: without its MANIFEST.json no server takes it. So does one that the archive must understand and cannot
 * (broken, too long, a link): the papers' list, the index and the history of the reports, the camera marks, the keys. Such an error has `file` and `code`.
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
const zlib = require('zlib');
const { Writable } = require('stream');
const { pipeline } = require('stream/promises');
const IO = require('./report_io');
const Map1 = require('./keep_map');
const F = require('./format');
const Tar = require('./keep_tar');
const Fit = require('./keep_fit');
const { hashesOf } = require('./keys');
const { roomy } = require('./turn');

/** A JSON longer than this takes a place in memory while it is looked through (turn.js): parsed it is many times as long. */
const HEAVY = 256 * 1024;
const FORMAT = 'catkeep-export', V = 1, PIECE = 64 * 1024, MiB = 1024 * 1024, JSON_MAX = 32 * MiB;
/** An archive holds at most so many files, and its list so many bytes: what the import takes (keep_in.js). */
const FILES_MAX = 200000, LIST_MAX = 40 * MiB, NAMES_MAX = 100;
const NONE = '0'.repeat(64);
/** The files of reports/<car>/ that are no trip's report. */
const NO_TRIP = /^(index|health|tyres|records|state|wheels|prices)\.json$/;
const obj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

const unread = (file, code) => Object.assign(new Error('cannot be read: ' + file), { code, file });
/** A JSON that the archive must have. -> the object; null: there is none. fits(v): is it one of ours? One that is too deep to be written again is none. */
async function must(root, rel, max, fits) {
    const r = await IO.readFileEx(path.join(root, rel), max), v = r.buf ? Fit.parse(r.buf) : null;
    if (r.why === 'missing') return null;
    if (r.why || !obj(v) || !fits(v)) throw unread(rel, r.why || 'broken');
    return v;
}
const hasTrips = (v) => obj(v.trips), hasRows = (v) => Array.isArray(v.trips), hasMarks = (v) => Array.isArray(v.marks);
const MARKS = 'cams/in/marks.json', MARKS_MAX = 16 * MiB, PAPERS = 'papers/index.json';

/** Is a source of cameras a bought one? (the table of the camera base; without it nothing that names a source goes out) */
function paid(source) {
    try { const S = require('../cams/settings'); return !S.SRC[source] || S.isPaid(source); } catch (e) { return true; }
}
/**
 * The car's marks without the names of records of a bought base, and without where such a camera stands (`hide_at`). `k` is such a name too: 31 bits of the id, and the ids are few enough to try them
 * all. Only next to a `hide` of an open base is it known whose it is; there it says nothing that `hide` does not.
 */
function openMarks(v) {
    return Object.assign({}, v, { marks: v.marks.map((m) => {
        if (!obj(m) || (typeof m.hide === 'string' && !paid(m.hide.split(':')[0]))) return m;
        const x = Object.assign({}, m);
        delete x.hide;
        delete x.hide_at;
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
async function keysOf(root, now) {
    const k = await must(root, 'keys.json', 4 * MiB, (v) => obj(v.cars)), p = await must(root, 'phones.json', 4 * MiB, (v) => Array.isArray(v.phones));
    return Object.assign({ v: 1 }, hashesOf({ cars: k ? k.cars : {}, phones: p ? p.phones : [] }, now));
}

/**
 * Does this recording end in the middle? The last four bytes of a whole one say how long it is unpacked, which is never more than 1032 times its own
 * length: in one that was cut they are anything, and all but a few of a hundred say too much. Only those that look so are unpacked to be sure.
 */
async function cutOff(fh, size) {
    const b = Buffer.alloc(4);
    if (size >= 18) await fh.read(b, 0, 4, size - 4);
    if (size >= 18 && b.readUInt32LE(0) <= size * 1032) return false;
    const from = fh.createReadStream({ start: 0, autoClose: false });
    try { await pipeline(from, zlib.createGunzip(), new Writable({ write: (x, e, next) => next() })); return false; } catch (e) { return true; }
}

async function write(o) {
    const root = path.resolve(o.root), rows = [], r = { files: 0, bytes: 0, unknown: 0, gone: 0, missing: 0, waiting: await Map1.waiting(root), unread: 0, refused: [], cut: [] }, pages = new Set(), dry = !!o.dry;
    let listBytes = 0;
    const piece = Buffer.allocUnsafeSlow(PIECE);          // one for all: a new one each time lay about by the hundred megabytes until V8 looked
    const n = { trips: 0, papers: 0, pages: 0, logs: 0 };
    const full = () => Object.assign(new Error('too many files for one archive'), { code: 'too_many' });

    /** why: of a file in unread/, for him who opens the archive by hand. */
    function row(rel, size, sha, why) {
        const line = JSON.stringify(Object.assign({ path: rel, size, sha256: sha }, why ? { why: why.why } : {}));
        listBytes += line.length + (r.files ? 2 : 0);
        if (r.files >= (o.most || FILES_MAX) || listBytes > LIST_MAX) throw full();
        if (!dry) rows.push(line);
        r.files++;
        r.bytes += size;
        if (/^unread\//.test(rel)) return;
        if (/\/trip\.json$/.test(rel)) n.trips++; else if (/^papers\/(files|unread)\/.*\.(?!json)/.test(rel)) n.pages++; else if (/\/logs\//.test(rel)) n.logs++;
    }

    /* ---- would a server take it, and where does it go? ---- */

    const now = o.now || Date.now();
    const scale = new Fit.Scale(), low = new Set(), there = (rel) => fsp.lstat(path.join(root, rel)).then(() => true, () => false);
    let listless = false;                                 // the papers' list goes to unread/, and the photos after it
    const small = (rel) => rel.toLowerCase();
    /** Its place in unread/. (There may be one of that path from the time before, or two whose names differ in capitals only) */
    async function spot(rel) {
        const was = Map1.inner(rel) || rel;
        for (let i = 1; i < 1000; i++) {
            const to = 'unread/' + (i > 1 ? i + '/' : '') + was;
            if (!low.has(small(to)) && (to === rel || !(await there(to)))) return to;
        }
        throw full();
    }
    /** -> { to, why }. minute: a file of a trip's folder, whose names are told apart by the folder; judge: async () => null | { why, rule, max }. */
    async function aim(rel, twin, judge) {
        const minute = /^cars\/[^/]+\/trips\//.test(rel);
        const why = twin || (!minute && low.has(small(rel))) ? { why: 'twice' } : listless && /^papers\/files\//.test(rel) ? { why: 'list' } : await judge();
        const to = why ? await spot(rel) : rel;
        if (why || !minute) low.add(small(to));
        if (why) {
            r.unread++;
            if (why.why !== 'list' && r.refused.length < NAMES_MAX) r.refused.push(Object.assign({ path: rel }, why));
            if (rel === PAPERS) listless = true;
        }
        return { to, why };
    }

    /** What this module made itself, or the papers' list: judged while nothing else big is in memory (turn.js), then written. value: the same, parsed. */
    async function judged(rel, buf, value) {
        const own = rel === 'settings.json' || rel === 'keys.json';
        const { to, why } = await aim(rel, false, async () => { const one = scale.on(rel, buf.length); one.add(buf); return one.end(value); });
        // (marks that are no marks: openMarks() cannot know what in them names a record of a base that he bought)
        if (why && (own || (rel === MARKS && (why.why === 'content' || why.rule === 'deep')))) throw unread(rel, why.why === 'content' || why.rule === 'deep' ? 'broken' : 'too_big');
        return { buf, to, why };
    }
    async function bytes({ buf, to, why }) {
        if (dry) return row(to, buf.length, NONE, why);
        await o.out(Tar.header(to, buf.length, o.now));
        await o.out(buf);
        await o.out(Tar.pad(buf.length));
        return row(to, buf.length, crypto.createHash('sha256').update(buf).digest('hex'), why);
    }
    const ready = (rel, v) => judged(rel, Buffer.from(JSON.stringify(v)), v), json = async (rel, v) => bytes(await ready(rel, v));

    function headOf(rel, to, size, at) {
        try { return Tar.header(to, size, at); } catch (e) { throw unread(rel, e.code === 'size' ? 'over' : e.code || 'error'); }
    }

    /** A file as it lies. The size is that of the open file: one put in its place meanwhile is another file. */
    async function file(rel, twin) {
        if (o.wait) await o.wait();
        if (o.stop && o.stop()) throw Object.assign(new Error('stopped'), { code: 'stopped' });
        let fh = null;
        try { fh = await fsp.open(path.join(root, rel), IO.READ_FLAGS); } catch (e) { if (e.code === 'ENOENT') { r.gone++; return; } throw unread(rel, e.code || 'error'); }
        pages.delete(rel);
        try {
            const st = await fh.stat();
            if (!st.isFile()) throw unread(rel, 'not_file');
            /** All of it, piece by piece. */
            const read = async (each) => {
                for (let off = 0; off < st.size;) {
                    const got = (await fh.read(piece, 0, Math.min(PIECE, st.size - off), off).catch((e) => { throw unread(rel, e.code || 'error'); })).bytesRead;
                    if (!got) throw unread(rel, 'short');
                    if (await each(piece.subarray(0, got)) === false) return;
                    off += got;
                }
            };
            const big = (fn) => (/\.json$/.test(rel) && st.size > HEAVY ? roomy(fn) : fn());
            const { to, why } = await aim(rel, twin, () => big(async () => {
                const one = scale.on(rel, st.size), parts = [];
                if (one.why || !one.json) return one.why;
                await read((b) => { if (one.add(b)) return false; parts.push(Buffer.from(b)); return true; });
                if (one.why) return one.why;
                return one.end(Fit.parse(parts.length === 1 ? parts.pop() : Buffer.concat(parts.splice(0))));
            }));
            // (a head that no tar can have: longer than its length can say, or its name)
            const head = headOf(rel, to, st.size, st.mtimeMs);
            if (dry) {
                // the first and the last of it are read, so that a disk that gives neither is known before the archive is promised
                if (why || !/\.json$/.test(rel)) for (const at of new Set([0, Math.max(0, st.size - 1)])) if (st.size) await fh.read(piece, 0, 1, at).catch((e) => { throw unread(rel, e.code || 'error'); });
                if (/\.gz$/.test(rel) && r.cut.length < NAMES_MAX && await cutOff(fh, st.size)) r.cut.push(rel);
                row(to, st.size, NONE, why);
                return;
            }
            const sum = crypto.createHash('sha256');
            await o.out(head);
            await read((b) => { sum.update(b); return o.out(b); });
            await o.out(Tar.pad(st.size));
            row(to, st.size, sum.digest('hex'), why);
        } finally { await fh.close().catch(() => {}); }
    }

    const names = async (rel) => { try { return (await fsp.readdir(path.join(root, rel))).sort(); } catch (e) { if (e.code === 'ENOENT') return []; throw unread(rel, e.code || 'error'); } };
    /** A trip: trip.json first, then its minutes. */
    async function trip(dir) {
        const top = await names(dir), segs = await names(dir + '/seg'), twin = low.has(small(dir)), was = r.unread + r.cut.length;
        low.add(small(dir));
        for (const f of top) if (f !== 'trip.json' && f !== 'seg') r.unknown++;
        const list = (top.includes('trip.json') ? ['trip.json'] : []).concat(segs.map((f) => 'seg/' + f)).filter((f) => { const ok = Map1.taken(dir + '/' + f); if (!ok) r.unknown++; return ok; });
        // (a look: the same files as last time, and all of them were good then)
        const sum = o.seen ? crypto.createHash('sha256') : null, sizes = [];
        if (sum) for (const f of list) { const st = await fsp.lstat(path.join(root, dir, f)).catch(() => null); sizes.push(st ? st.size : 0); sum.update([f, st && st.ino, st && st.size, st && st.mtimeMs, st && st.ctimeMs].join() + ';'); }
        const key = sum && !twin ? sum.digest('base64') : null;
        const had = key ? o.seen.get(dir) : null, held = scale.held;
        if (had && had.key === key && held + had.held <= Fit.HELD) {
            scale.held += had.held;
            o.now1.set(dir, had);
            list.forEach((f, i) => row(dir + '/' + f, sizes[i], NONE));
            return;
        }
        for (const f of list) await file(dir + '/' + f, twin);
        if (key && r.unread + r.cut.length === was) o.now1.set(dir, { key, held: scale.held - held });
    }

    // the papers' list first, whole and as it lies: what it names was on the disk before it
    const LIST = PAPERS, ix = await roomy(async () => {
        const ix = await IO.readFileEx(path.join(root, LIST), JSON_MAX);
        if (!ix.buf) return ix;
        const v = Fit.parse(ix.buf);
        // (one that is too deep to be parsed at all goes to unread/: bytes() below)
        if (v !== undefined && (!obj(v) || !Array.isArray(v.papers))) throw unread(LIST, 'broken');
        const papers = v ? v.papers : [];
        papers.forEach((p) => (obj(p) && Array.isArray(p.files) ? p.files : []).forEach((f) => { if (typeof f === 'string' && Map1.taken('papers/files/' + f)) pages.add('papers/files/' + f); }));
        const one = await judged(LIST, ix.buf, v);
        if (!listless) n.papers = papers.length;
        return { one };
    });
    if (ix.why === 'too_big') await file(LIST); else if (ix.one) { await bytes(ix.one); ix.one = null; } else if (ix.why !== 'missing') throw unread(LIST, ix.why);

    const cars = new Set();
    const isTrip = (rel) => /^cars\/[^/]+\/trips\/[^/]+\/$/.test(rel) && Map1.taken(rel + 'trip.json'), trips = [];
    // the trips' folders are only noted here, not listed: a list of every minute of every year would be the one thing that grows
    const folder = (rel) => {
        if (isTrip(rel)) { trips.push(rel.slice(0, -1)); return true; }
        // (a folder where a file of his is expected: that file is gone, and he should hear of it)
        const was = Map1.sideOf(rel.slice(0, -1));
        if (was && was.side === 'in' && !/^unread\//.test(rel)) throw unread(rel.slice(0, -1), 'not_file');
        return false;
    };
    for await (const x of Map1.walk(root, folder)) {
        while (trips.length) await trip(trips.shift());
        if (x.why) throw unread(x.rel, x.why);      // better no archive than one with a hole
        if (x.side === null) { r.unknown++; continue; }
        if (x.side === 'part') { cars.add(x.rel.split('/')[1]); continue; }
        if (x.side !== 'in') continue;
        if (x.rel === MARKS) { const one = await roomy(async () => { const v = await must(root, MARKS, MARKS_MAX, hasMarks); return v && ready(MARKS, openMarks(v)); }); if (one) await bytes(one); continue; }
        if (x.rel === LIST) continue;            // (it is in, or it came just now: the next archive has it)
        await file(x.rel);
    }
    while (trips.length) await trip(trips.shift());
    for (const car of cars) for (const x of await roomy(() => history(root, car))) if (x.value) await bytes(await roomy(() => ready(x.rel, x.value))); else await file(x.rel);
    r.missing = pages.size;
    await json('settings.json', { v: 1, server: o.version, tz: o.cfg.tz, currency: o.cfg.currency });
    if (o.keys) await json('keys.json', await keysOf(root, now));
    if (dry) return r;
    const head = JSON.stringify({ format: FORMAT, v: V, made: new Date(o.now).toISOString(), server: o.version, n, unknown: r.unknown, missing: r.missing, waiting: r.waiting, unread: r.unread });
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

async function look(o) {
    const seen = o.seen || null, now1 = new Map(), r = await write(Object.assign({}, o, { dry: true, seen, now1, now: o.now || 0, out: null }));
    if (seen) { seen.clear(); now1.forEach((v, k) => seen.set(k, v)); }
    return r;
}

module.exports = { write, look, FORMAT, V, FILES_MAX, LIST_MAX, openMarks };
