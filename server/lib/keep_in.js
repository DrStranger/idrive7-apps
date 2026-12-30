'use strict';
/**
 * keep_in.js - an archive of «Скачать всё» comes into an empty server (server/KEEP.md). Nobody is believed: the archive may have been made to
 * harm. It is unpacked while it arrives into RECV_DATA/keep/in/, which nothing else reads; only when every file is there with the size and the
 * sha256 that MANIFEST.json names is keep/job.json written, and the next start of the receiver (keep_job.js) puts all of it in its place.
 *
 *   await take({ root, cfg, chunks, bytes, keys, room, idleMs })  -> { files, bytes, n, keys: { cars, phones }, settings } ; rejects with .code
 *     'archive' and .why:  format (no archive of ours, or a broken one), newer (its version), kind (a link, a folder), name (a path that is none of ours), twice,
 *                          big (a file, their number, or a JSON that would fill the memory), cut, sum (a file is not what the list says), list (the list and the files differ), content (a trip that is none), slow
 *     'disk'               no room for it; or an errno of the disk
 *     chunks: the request, or any async iterator of Buffers; bytes: how long it says it is, or null; room: free bytes it may use; keys: take keys.json too
 * Whatever goes wrong, keep/in/ is gone afterwards and nothing else was touched.
 */
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const { StringDecoder } = require('string_decoder');
const IO = require('./report_io');
const Files = require('./files');
const T = require('./trips');
const F = require('./format');
const { whoseKey } = require('./keys');
const Map1 = require('./keep_map');
const Tar = require('./keep_tar');
const Out = require('./keep_out');

const MiB = 1024 * 1024, SHA_RE = /^[0-9a-f]{64}$/, IDLE_MS = 60000;
const FILE_MAX = 64 * MiB, SMALL_MAX = 4 * MiB;                 // one file; settings.json and keys.json
/**
 * A JSON is judged by what it is in memory, not by its length: 3 bytes of "[]," are some 40 there, and the container has 256 MB. Counted while it
 * arrives, roughly and rather too much: a byte, and for every list, object, value and name what V8 takes for one at the worst. One file at most HEAVY; HELD: all that the
 * receiver may hold at once (all but the trips, the reports, the dashboards and the RaceBox files, which are opened one by one).
 * (Ten thousand trips' index comes to about 20 MiB, the longest summary there can be to 6.)
 */
const HEAVY = 64 * MiB, HELD = 96 * MiB, COST = new Uint8Array(256).fill(1);
COST[0x5b] = 41; COST[0x7b] = 65; COST[0x2c] = 17; COST[0x3a] = 41;            // [ { , :
const isJson = (rel) => /\.json(\.(bad|broken))?$/.test(rel), alone = (rel) => /^(cars|racebox|dash)\//.test(rel) || /^reports\/[^/]+\/\d[^/]*\.json$/.test(rel);
function weigh(b) {
    let n = 0;
    for (let i = 0; i < b.length; i++) n += COST[b[i]];
    return n;
}
const OWN = ['settings.json', 'keys.json', 'MANIFEST.json'];
const obj = (v) => !!v && typeof v === 'object' && !Array.isArray(v), isN = (v) => Number.isSafeInteger(v) && v >= 0;
const no = (why) => Tar.refuse(why);

/** The pieces of a request; one that sends nothing for a minute is given up. */
async function* paced(chunks, idleMs) {
    const it = (chunks.iterator ? chunks.iterator({ destroyOnReturn: false }) : chunks)[Symbol.asyncIterator]();
    for (;;) {
        let timer = null;
        const slow = new Promise((_, reject) => { timer = setTimeout(() => reject(no('slow')), idleMs); });
        let r;
        try { r = await Promise.race([it.next(), slow]); } catch (e) { throw e.code === 'archive' ? e : no('cut'); } finally { clearTimeout(timer); }
        if (r.done) return;
        yield r.value;
    }
}

/** keys.json of an archive as the two files of the server; what is not a hash of a key is left out. */
function keysFrom(v) {
    const cars = {}, phones = [], seen = new Set(), time = (x) => (isN(x) ? x : 0), app = (x) => (typeof x === 'string' && /^[0-9.]{1,16}$/.test(x) ? x : null);
    const fresh = (sha) => typeof sha === 'string' && SHA_RE.test(sha) && !seen.has(sha) && !!seen.add(sha);
    Object.keys(obj(v) && obj(v.cars) ? v.cars : {}).slice(0, 100).forEach((car) => {
        const c = v.cars[car];
        if (!F.CAR_RE.test(car) || !obj(c) || !Array.isArray(c.keys)) return;
        cars[car] = { added: time(c.added), keys: c.keys.slice(0, 100).filter((k) => obj(k) && fresh(k.sha)).map((k) => Object.assign({ sha: k.sha, added: time(k.added), used: isN(k.used) ? k.used : null, app: app(k.app) }, whoseKey(k))) };
    });
    (obj(v) && Array.isArray(v.phones) ? v.phones : []).slice(0, 100).forEach((p) => {
        if (obj(p) && /^[0-9a-f]{16}$/.test(p.id) && typeof p.name === 'string' && fresh(p.sha)) phones.push({ id: p.id, sha: p.sha, name: p.name.slice(0, 40), app: app(p.app), added: time(p.added), used: isN(p.used) ? p.used : null });
    });
    return { cars, phones };
}

/** Can the store and the pages work with this trip.json? What it names becomes a path (store.js segPath). */
function tripFits(t, car, trip) {
    if (!obj(t) || t.v !== 1 || t.car !== car || t.trip !== trip || !Array.isArray(t.segs) || t.segs.length > 100000 || !isN(t.bytes)) return false;
    if (!t.segs.every((s) => obj(s) && isN(s.seq) && s.seq <= 999999 && (s.variants === undefined || isN(s.variants)))) return false;
    try { const v = T.tripView(t); return Number.isFinite(v.sortKey) && isN(v.bytes); } catch (e) { return false; }
}

/** fsync and close, a few files at once: a disk writes four in the time of one. The first failure is thrown by the next add() or by end(). */
function flusher() {
    const on = new Set();
    let bad = null;
    return {
        async add(fh) {
            const p = fh.sync().catch((e) => { bad = bad || e; }).then(() => fh.close()).catch((e) => { bad = bad || e; }).then(() => { on.delete(p); });
            on.add(p);
            while (on.size >= 4) await Promise.race(on);
            if (bad) throw bad;
        },
        async end() { await Promise.all(on); if (bad) throw bad; }
    };
}

/**
 * MANIFEST.json as it arrives: a line for the head, a line for each file, a line for the end (KEEP.md). With many years in it, it is bigger than
 * all the rest that is held, so it is never whole in memory; a JSON that is written otherwise is none of ours.
 */
async function compare(body, have) {
    const json = (s) => { try { return JSON.parse(s); } catch (e) { throw no('format'); } };
    let rest = '', n = 0, state = 'head';
    const line = (s) => {
        if (state === 'head') {
            const h = /"files":\[$/.test(s) ? json(s + ']}') : null;
            if (!obj(h) || h.format !== Out.FORMAT || !isN(h.v)) throw no('format');
            if (h.v !== Out.V) throw no('newer');
            state = 'files';
        } else if (state === 'files' && s !== ']}') {
            const f = json(s.replace(/,$/, '')), h = obj(f) && typeof f.path === 'string' ? have.get(f.path.toLowerCase()) : null;
            if (!h || h.rel !== f.path || h.named) throw no('list');
            if (h.size !== f.size || h.sha !== f.sha256) throw no('sum');
            h.named = true;
            n++;
        } else if (state === 'files') state = 'end'; else throw no('format');
    };
    const dec = new StringDecoder('utf8');
    for await (const b of body) {
        const l = (rest + dec.write(b)).split('\n');
        rest = l.pop();
        if (rest.length > 4096) throw no('format');
        l.forEach(line);
    }
    if (rest) line(rest);
    if (state !== 'end') throw no('format');
    if (n !== have.size) throw no('list');
}

async function take(o) {
    const root = path.resolve(o.root), keep = path.join(root, 'keep'), into = path.join(keep, 'in'), idle = o.idleMs || IDLE_MS;
    // have: by the name in small letters (a disk may not tell them apart) -> { rel, size, sha, named }
    const have = new Map(), dirs = new Set(), small = {};
    let bytes = 0, list = false, held = 0;
    const flush = flusher();
    if (o.bytes !== null && o.bytes !== undefined && o.bytes > o.room) throw Object.assign(new Error('no room'), { code: 'disk' });
    await IO.ensureDir(keep);
    await fsp.rm(into, { recursive: true, force: true });
    await Files.mkdirs(into);
    try {
        const tar = new Tar.Reader(paced(o.chunks, idle));
        for (let x = await tar.next(); x; x = await tar.next()) {
            if (list) throw no('format');                              // MANIFEST.json is the last
            const mine = OWN.indexOf(x.rel) >= 0;
            if (!mine && !Map1.taken(x.rel)) throw no('name');
            const low = x.rel.toLowerCase();
            if (have.has(low)) throw no('twice');
            if (x.size > (x.rel === 'MANIFEST.json' ? Out.LIST_MAX + MiB : mine ? SMALL_MAX : FILE_MAX) || have.size > Out.FILES_MAX) throw no('big');
            if (bytes + x.size > o.room) throw Object.assign(new Error('no room'), { code: 'disk' });
            bytes += x.size;
            if (x.rel === 'MANIFEST.json') { await compare(tar.body, have); list = true; continue; }
            const sum = crypto.createHash('sha256'), json = isJson(x.rel), one = alone(x.rel);
            let heavy = 0;
            const look = (b) => {
                sum.update(b);
                if (!json) return;
                const w = weigh(b);
                heavy += w;
                if (!one) held += w;
                if (heavy > HEAVY || held > HELD) throw no('big');
            };
            if (mine) {
                const parts = [];
                for await (const b of tar.body) { look(b); parts.push(Buffer.from(b)); }
                try { small[x.rel] = JSON.parse(Buffer.concat(parts).toString('utf8')); } catch (e) { throw no('format'); }
            } else {
                const file = path.join(into, x.rel), dir = path.dirname(file);
                if (!dirs.has(dir)) { await Files.mkdirs(dir); dirs.add(dir); }
                const fh = await fsp.open(file, 'wx', Files.FILE_MODE);
                let whole = false;
                try {
                    for await (const b of tar.body) {
                        look(b);
                        for (let off = 0; off < b.length;) off += (await fh.write(b, off, b.length - off)).bytesWritten;
                    }
                    whole = true;
                } finally { if (!whole) await fh.close().catch(() => {}); }
                await flush.add(fh);
            }
            have.set(low, { rel: low === x.rel ? low : x.rel, size: x.size, sha: sum.digest('hex'), named: false });
        }
        await flush.end();
        if (!list) throw no('format');
        // what a start of the receiver opens unasked has to be what it says: a trip, a file of RaceBox
        for (const { rel } of have.values()) {
            const t = /^cars\/([^/]+)\/trips\/([^/]+)\/trip\.json$/.exec(rel), r = /^racebox\/[^/]+\/([^/]+)\/info\.json$/.exec(rel);
            if (!t && !r) continue;
            const v = await IO.readJson(path.join(into, rel), FILE_MAX);
            if (t ? !tripFits(v, t[1], t[2]) : !(obj(v) && v.v === 1 && v.id === r[1] && isN(v.t0) && isN(v.t1) && typeof v.name === 'string')) throw no('content');
        }
        const keys = o.keys ? keysFrom(small['keys.json']) : { cars: {}, phones: [] }, tmp = path.join(keep, 'tmp');
        await IO.clearTmp(tmp);
        if (Object.keys(keys.cars).length) await IO.writeJson(path.join(into, 'keys.json'), { v: 1, cars: keys.cars, pending: [] }, tmp);
        if (keys.phones.length) await IO.writeJson(path.join(into, 'phones.json'), { v: 1, phones: keys.phones }, tmp);
        // the bridge's numbers only grow: this server's may be further on already (papers taken and deleted here)
        await Merge.papers(root, into, tmp);
        for (const d of dirs) await Files.fsyncDir(d);
        const n = { trips: 0, papers: 0, pages: 0, logs: 0 };
        for (const { rel } of have.values()) if (/\/trip\.json$/.test(rel)) n.trips++; else if (/^papers\/files\//.test(rel)) n.pages++; else if (/\/logs\//.test(rel)) n.logs++;
        const p = await IO.readJson(path.join(into, 'papers', 'index.json'), 32 * MiB), s = small['settings.json'], word = (x) => (typeof x === 'string' && x.length <= 40 ? x : null);
        n.papers = obj(p) && Array.isArray(p.papers) ? p.papers.length : 0;
        return { files: have.size, bytes, n, keys: { cars: Object.keys(keys.cars).length, phones: keys.phones.length }, settings: obj(s) ? { tz: word(s.tz), currency: word(s.currency) } : null };
    } catch (e) {
        await flush.end().catch(() => {});
        await fsp.rm(into, { recursive: true, force: true }).catch(() => {});
        throw e;
    }
}

const Merge = {
    async papers(root, into, tmp) {
        const rel = path.join('papers', 'index.json'), was = await IO.readJson(path.join(root, rel), 32 * MiB), now = await IO.readJson(path.join(into, rel), 32 * MiB);
        if (obj(was) && (isN(was.seen) || Array.isArray(was.gone))) {
            const gone = (v) => (obj(v) && Array.isArray(v.gone) ? v.gone.filter(isN) : []), base = obj(now) ? now : { v: 1, seen: 0, done: [], gone: [], papers: [] };
            const seen = Math.max(isN(was.seen) ? was.seen : 0, isN(base.seen) ? base.seen : 0), here = new Set((Array.isArray(base.papers) ? base.papers : []).map((x) => obj(x) && x.n));
            const all = Array.from(new Set(gone(was).concat(gone(base)))).filter((x) => !here.has(x)).slice(-500);
            if (seen || all.length) { await Files.mkdirs(path.join(into, 'papers')); await IO.writeJson(path.join(into, rel), Object.assign({}, base, { seen, gone: all }), tmp); }
        }
        const p = path.join('reports', 'prices_seen.json'), a = await IO.readJson(path.join(root, p)), b = await IO.readJson(path.join(into, p));
        if (obj(a) && isN(a.n) && !(obj(b) && b.n >= a.n)) { await Files.mkdirs(path.join(into, 'reports')); await IO.writeJson(path.join(into, p), { v: 1, n: a.n }, tmp); }
    }
};

/** An archive that was taken and is not wanted after all. */
const drop = (root) => fsp.rm(path.join(path.resolve(root), 'keep', 'in'), { recursive: true, force: true });

module.exports = { take, drop, keysFrom, tripFits };
