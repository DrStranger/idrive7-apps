'use strict';
/**
 * keep_in.js - an archive of «Скачать всё» comes into an empty server (server/KEEP.md). Nobody is believed: the archive may have been made to
 * harm. It is unpacked while it arrives into RECV_DATA/keep/in/, which nothing else reads; only when every file is there with the size and the
 * sha256 that MANIFEST.json names is keep/job.json written, and the next start of the receiver (keep_job.js) puts all of it in its place.
 *
 *   await take({ root, cfg, chunks, bytes, keys, room, idleMs, now })  -> { files, bytes, n, unread: files that came for unread/, keys: { cars, phones }, settings } ; rejects with .code
 *     'archive' and .why:  format (no archive of ours, or a broken one), newer (its version), kind (a link, a folder), name (a path that is none of ours), twice,
 *                          big (a file, their number, or a JSON that would fill the memory), cut, sum (a file is not what the list says), list (the list and the files differ), content (a trip that is none), slow
 *                          and .file: at which file it stopped, when it is about one; .rule, .max: of 'big' (keep_fit.js; rule 'count': too many files)
 *     'disk'               no room for it; or an errno of the disk
 *     chunks: the request, or any async iterator of Buffers; bytes: how long it says it is, or null; room: free bytes it may use; keys: take keys.json too
 *     now(): the clock; no number of messages that comes in is above it
 * What of an archive is judged, and how, is keep_fit.js's word: the one that made the archive went by the same. A file in unread/ is judged by nobody, is put to the
 * other unread ones and is opened by nobody.
 * Whatever goes wrong, keep/in/ is gone afterwards and nothing else was touched.
 */
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const { StringDecoder } = require('string_decoder');
const IO = require('./report_io');
const Files = require('./files');
const F = require('./format');
const { whoseKey } = require('./keys');
const Map1 = require('./keep_map');
const Tar = require('./keep_tar');
const Out = require('./keep_out');
const Fit = require('./keep_fit');

const MiB = 1024 * 1024, SHA_RE = /^[0-9a-f]{64}$/, IDLE_MS = 60000;
const OWN = ['settings.json', 'keys.json', 'MANIFEST.json'];
const obj = (v) => !!v && typeof v === 'object' && !Array.isArray(v), isN = (v) => Number.isSafeInteger(v) && v >= 0;
const no = (why, more) => Tar.refuse(why, more);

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
    Object.keys(obj(v) && obj(v.cars) ? v.cars : {}).slice(0, 1000).forEach((car) => {
        const c = v.cars[car];
        if (!F.CAR_RE.test(car) || !obj(c) || !Array.isArray(c.keys)) return;
        cars[car] = { added: time(c.added), keys: c.keys.slice(0, 100).filter((k) => obj(k) && fresh(k.sha)).map((k) => Object.assign({ sha: k.sha, added: time(k.added), used: isN(k.used) ? k.used : null, app: app(k.app) }, whoseKey(k))) };
    });
    (obj(v) && Array.isArray(v.phones) ? v.phones : []).slice(0, 100).forEach((p) => {
        if (obj(p) && /^[0-9a-f]{16}$/.test(p.id) && typeof p.name === 'string' && fresh(p.sha)) phones.push({ id: p.id, sha: p.sha, name: p.name.slice(0, 40), app: app(p.app), added: time(p.added), used: isN(p.used) ? p.used : null });
    });
    return { cars, phones };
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
            if (!h || h.rel !== f.path || h.named) throw no('list', { file: obj(f) && typeof f.path === 'string' ? f.path : null });
            if (h.size !== f.size || h.sum !== Buffer.from(String(f.sha256), 'hex').toString('latin1')) throw no('sum', { file: h.rel });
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
    if (n !== have.size) throw no('list', { file: Array.from(have.values()).find((h) => !h.named).rel });
}

async function take(o) {
    const root = path.resolve(o.root), keep = path.join(root, 'keep'), into = path.join(keep, 'in'), idle = o.idleMs || IDLE_MS;
    // have: by the name in small letters (a disk may not tell them apart) -> { rel, size, sum: the sha256 as 32 letters, named } (with 200 000 files this is the biggest thing in memory)
    const have = new Map(), dirs = new Set(), small = {};
    let bytes = 0, list = false, at = null;
    const scale = new Fit.Scale(), now = (o.now || Date.now)();
    const flush = flusher();
    if (o.bytes !== null && o.bytes !== undefined && o.bytes > o.room) throw Object.assign(new Error('no room'), { code: 'disk' });
    await IO.ensureDir(keep);
    await Files.removeTree(into);
    await Files.mkdirs(into);
    try {
        const tar = new Tar.Reader(paced(o.chunks, idle));
        for (let x = await tar.next(); x; x = await tar.next()) {
            at = x.rel;
            if (list) throw no('format');                              // MANIFEST.json is the last
            const mine = OWN.indexOf(x.rel) >= 0;
            if (!mine && !Map1.taken(x.rel)) throw no('name');
            const low = x.rel.toLowerCase();
            if (have.has(low)) throw no('twice');
            const one = scale.on(x.rel, x.size), last = x.rel === 'MANIFEST.json';
            if (last ? x.size > Out.LIST_MAX + MiB : one.why) throw no('big', last ? { rule: 'size', max: Out.LIST_MAX + MiB } : one.why);
            if (have.size > Out.FILES_MAX || (!last && have.size === Out.FILES_MAX)) throw no('big', { rule: 'count', max: Out.FILES_MAX, file: null });
            if (bytes + x.size > o.room) throw Object.assign(new Error('no room'), { code: 'disk' });
            bytes += x.size;
            if (last) { await compare(tar.body, have); list = true; continue; }
            const sum = crypto.createHash('sha256'), look = (b) => { sum.update(b); if (one.add(b)) throw no('big', one.why); };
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
            if (one.end()) throw no('big', one.why);
            have.set(low, { rel: low === x.rel ? low : x.rel, size: x.size, sum: sum.digest('latin1'), named: false });
        }
        at = null;
        await flush.end();
        if (!list) throw no('format');
        // what a start of the receiver opens unasked has to be what it says: a trip, a file of RaceBox
        for (const { rel } of have.values()) {
            if (Fit.opens(rel) && !Fit.fits(rel, await IO.readJson(path.join(into, rel), Fit.FILE_MAX))) throw no('content', { file: rel });
        }
        const keys = o.keys ? keysFrom(small['keys.json']) : { cars: {}, phones: [] }, tmp = path.join(keep, 'tmp');
        await IO.clearTmp(tmp);
        if (Object.keys(keys.cars).length) await IO.writeJson(path.join(into, 'keys.json'), { v: 1, cars: keys.cars, pending: [] }, tmp);
        if (keys.phones.length) await IO.writeJson(path.join(into, 'phones.json'), { v: 1, phones: keys.phones }, tmp);
        // the bridge's numbers only grow: this server's may be further on already (papers taken and deleted here)
        await Merge.papers(root, into, tmp, now, Array.from(have.values(), (h) => h.rel).filter((rel) => /^reports\/[^/]+\/prices\.json$/.test(rel)));
        for (const d of dirs) await Files.fsyncDir(d);
        const n = { trips: 0, papers: 0, pages: 0, logs: 0 };
        let unread = 0;
        for (const { rel } of have.values()) if (/^unread\//.test(rel)) unread++; else if (/\/trip\.json$/.test(rel)) n.trips++; else if (/^papers\/files\//.test(rel)) n.pages++; else if (/\/logs\//.test(rel)) n.logs++;
        const p = await IO.readJson(path.join(into, 'papers', 'index.json'), 32 * MiB), s = small['settings.json'], word = (x) => (typeof x === 'string' && x.length <= 40 ? x : null);
        n.papers = obj(p) && Array.isArray(p.papers) ? p.papers.length : 0;
        return { files: have.size, bytes, n, unread, keys: { cars: Object.keys(keys.cars).length, phones: keys.phones.length }, settings: obj(s) ? { tz: word(s.tz), currency: word(s.currency) } : null };
    } catch (e) {
        await flush.end().catch(() => {});
        await Files.removeTree(into).catch(() => {});
        if (e.code === 'archive' && e.file === undefined && ['format', 'newer'].indexOf(e.why) < 0) e.file = at;
        throw e;
    }
}

/**
 * How far the bridge's papers and prices were taken over is a number under which every paper and every price that comes is passed over in silence: one that is too
 * high would switch both off for good. So the archive's word goes only as far as its own papers and prices bear it out, and none is ahead of the clock (the bridge
 * numbers by the time in ms). What this server had itself stays: its numbers do not go backwards.
 */
const Merge = {
    async papers(root, into, tmp, now, prices) {
        const rel = path.join('papers', 'index.json'), was = await IO.readJson(path.join(root, rel), 32 * MiB), had = await IO.readJson(path.join(into, rel), 32 * MiB), own = (v) => Math.min(isN(v) ? v : 0, now);
        const list = (v, k) => (obj(v) && Array.isArray(v[k]) ? v[k] : []), top = (l) => l.reduce((a, n) => (isN(n) && n <= now && n > a ? n : a), 0);
        if (obj(had) || (obj(was) && (isN(was.seen) || Array.isArray(was.gone)))) {
            const base = obj(had) ? had : { v: 1, seen: 0, done: [], gone: [], papers: [] }, borne = top([].concat(list(base, 'done'), list(base, 'gone'), ...list(base, 'papers').map((x) => (obj(x) ? [x.n, x.last] : []))));
            const seen = Math.max(obj(was) ? own(was.seen) : 0, isN(base.seen) ? Math.min(base.seen, borne) : 0), here = new Set(list(base, 'papers').map((x) => obj(x) && x.n));
            const before = list(was, 'gone').filter(isN), all = before.length ? Array.from(new Set(before.concat(list(base, 'gone').filter(isN)))).filter((x) => !here.has(x)).slice(-500) : base.gone;
            if (obj(had) ? seen !== base.seen || before.length : seen || before.length) { await Files.mkdirs(path.join(into, 'papers')); await IO.writeJson(path.join(into, rel), Object.assign({}, base, { seen, gone: all }), tmp); }
        }
        const p = path.join('reports', 'prices_seen.json'), a = await IO.readJson(path.join(root, p)), b = await IO.readJson(path.join(into, p)), nums = [];
        if (!obj(a) && !obj(b)) return;
        for (const f of prices) list(await IO.readJson(path.join(into, f), 32 * MiB), 'prices').forEach((x) => nums.push(obj(x) ? x.n : null));
        const n = Math.max(obj(a) ? own(a.n) : 0, obj(b) && isN(b.n) ? Math.min(b.n, top(nums)) : 0);
        if (!(obj(b) && b.n === n)) { await Files.mkdirs(path.join(into, 'reports')); await IO.writeJson(path.join(into, p), { v: 1, n }, tmp); }
    }
};

/** An archive that was taken and is not wanted after all. */
const drop = (root) => Files.removeTree(path.join(path.resolve(root), 'keep', 'in'));

module.exports = { take, drop, keysFrom };
