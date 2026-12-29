'use strict';
/**
 * dtc_texts.js - BMW's own words for the codes of the fault memory, when the owner has put his files on his server (server/CARDATA.md «The owner's own
 * texts»). They are BMW's: never in the repository, the image, a fixture, the documentation or a line of the log. Without the files: off, and nothing else changes.
 *
 *   <dir>/in/dtc_db.pack               the texts by unit type, by address, by code alone (the format: below). Without it there is nothing to look up
 *   <dir>/in/diagnostic-full.ru.json   the same texts in Russian: one flat object, { "<the pack's text>": "<in Russian>" }, 13.5 MB. Without it, or for a text that is not
 *                                      in it: the pack's own words, in English
 *   <dir>/ru.idx                       ours, made here: where in that file each text stands. Made again only when the file has changed
 *
 *   dirOf(env, root)                   RECV_DTC: empty: <root>/dtc; 'off': null; else a folder with its whole path
 *   const dtc = make({ dir, log, now });
 *   await dtc.refresh()                looks whether the files are there or have changed, and makes the index. One at a time, never rejects
 *   await dtc.of([{ key, unit, code, type }])  -> Map(key -> { ru, sure: 'known' | 'likely' } | { many: n }); a key that nothing is known of is not in it. Never rejects
 *                                      (list, looked): looked, a Set of the caller's, gets the keys whose unit has a table of its own type here, which was read: only of
 *                                      these is «not found» a word about the code
 *   dtc.tagOf([{ unit, type }])        -> which private pack (shared/faults_pack.js) a car with these units would get, 16 hex digits; null: none, the files have nothing for them;
 *                                      true: the files are there and cannot be read now. Another tag only with other units, other types or other files
 *   await dtc.pack([{ unit, type }])   -> { tag, bytes, units, n } | null: the texts of these very types, whole; nothing by the address or by the code alone. Kept nowhere. Never rejects
 *   dtc.state()                        { on, why, n }: n texts in Russian
 *   dtc.close()                        when what it is doing is done
 *
 * Which text: that of exactly this type of unit (type: what the unit answers to 22 F1 50, six hex digits; the car sends it), else the one that every type at this address
 * agrees on: both 'known'. Else one by the code alone: another unit's code can have the same digits and mean something else, so that is only 'likely'. A code with
 * several texts and nothing to choose by stays so: { many }.
 *
 * Memory: the server is small, the receiver has 256 MB. The Russian file is never parsed: it is read through once in pieces (requests go on in between), and of each text only
 * 16 bytes are kept: 8 of the SHA-1 of the English one, the place and the length. A lookup reads that one text from the file, and the English one before it must be the very
 * one that was looked for: a file that was changed under us, or two texts with one hash, give nothing and never a wrong meaning. Of the pack its table of contents is
 * kept; a lookup unpacks the parts that it needs one after another and keeps none. What was found is remembered (KEEP).
 *
 * The pack («MGUPACK1», the data pack of cauliflowermossgrape/idrive7-apps; this reader is our own): the 8 letters, the length of the table of contents (uint32, little endian),
 * that table (deflate, raw), then the parts (each deflate, raw, a JSON object). The table: { files: { <name>: [offset, length] }, split: { <name>: true } }; a split name
 * lies in parts, '<name>#<the first two characters of the key>'. Read here: sgbd_index.json ('<address> <type>' -> the type's name), tables/variant/<name>.json,
 * tables/addr/<address>.json, tables/codes.json (code -> text), tables/ambiguous.json (code -> how many texts).
 *
 * Every file here is somebody's: opened without following a link, bounded, and what does not fit is refused as a whole with a code (`why`): missing, link, not_file, too_big, shape, cut
 * (half of a file, as while it is being copied), an errno. Logged: that, and how many. Never a text, a code, a unit or a type.
 */
const fsp = require('fs').promises;
const path = require('path');
const zlib = require('zlib');
const util = require('util');
const crypto = require('crypto');
const Config = require('./config');
const IO = require('./report_io');
const Files = require('./files');
const Paper = require('./paper');
const Pack = require('../../shared/faults_pack');

const inflate = util.promisify(zlib.inflateRaw);
const PACK = 'dtc_db.pack', RU = 'diagnostic-full.ru.json', IDX = 'ru.idx';
const MAGIC = 'MGUPACK1', IDX_MAGIC = 'CCDTCRU1', IDX_HEAD = 40, REC = 16;
const MiB = 1024 * 1024;
const MAX = { pack: 64 * MiB, ru: 96 * MiB, toc: 8 * MiB, part: 2 * MiB, open: 16 * MiB, texts: 400000, pair: 16 * 1024, idx: 8 * MiB };
const CHUNK = 64 * 1024;                        // of the Russian file at a time: some 300 texts, a few milliseconds
const TEXT_MAX = 300;                           // of a text, in characters: what the car takes (shared/faults_job.js) and `text` of the app's answer holds
const KEEP = 2000;                              // what was found, or not, of so many entries
const LOG_MS = 10 * 60000;
const NAME_RE = /^[A-Za-z0-9_]{1,32}$/, TYPE_RE = /^[0-9A-F]{6}$/;

const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const plain = (x) => typeof x === 'object' && x !== null && !Array.isArray(x);
const isLen = (v, max) => Number.isSafeInteger(v) && v >= 0 && v <= max;
const hex2 = (n) => n.toString(16).toUpperCase().padStart(2, '0');
const refuse = (why) => Object.assign(new Error('refused: ' + why), { why });
const turn = () => new Promise((r) => setImmediate(r));
const hash8 = (bytes) => crypto.createHash('sha1').update(bytes).digest().subarray(0, 8);

function dirOf(env, root) {
    const v = String((env && env.RECV_DTC) || '').trim();
    if (v === '') return path.join(root, 'dtc');
    if (v.toLowerCase() === 'off') return null;
    if (!path.isAbsolute(v) || v.length > 1024 || /[\u0000-\u001f]/.test(v)) throw Config.cfgError('RECV_DTC must be a folder with its whole path, like /data/dtc, or off');
    return path.normalize(v);
}

/* ---------------- files ---------------- */

/** A plain file, opened; its fd is the caller's to close. Throws with .why. */
async function openPlain(file, max) {
    let fh;
    try { fh = await fsp.open(file, IO.READ_FLAGS); } catch (e) { throw refuse(e.code === 'ENOENT' ? 'missing' : e.code === 'ELOOP' || e.code === 'EMLINK' ? 'link' : e.code || 'error'); }
    try {
        const st = await fh.stat();
        if (!st.isFile()) throw refuse('not_file');
        if (st.size > max) throw refuse('too_big');
        return { fh, st };
    } catch (e) { await fh.close().catch(() => {}); throw e.why ? e : refuse(e.code || 'error'); }
}
/** Exactly len bytes from `at`; fewer there: 'cut'. */
async function bytesAt(fh, at, len) {
    const b = Buffer.allocUnsafe(len);
    for (let off = 0; off < len;) {
        const r = await fh.read(b, off, len - off, at + off);
        if (!r.bytesRead) throw refuse('cut');
        off += r.bytesRead;
    }
    return b;
}
async function unpack(b, max) {
    try { return JSON.parse((await inflate(b, { maxOutputLength: max })).toString('utf8')); } catch (e) { throw refuse('shape'); }
}
const sigOf = (st) => [st.dev, st.ino, st.size, st.mtimeMs].join();
/** Which file it is, without opening it; null: none. (Whatever else it is, is said when it is opened.) */
const lookAt = (file) => fsp.lstat(file).then(sigOf, () => null);

/* ---------------- the pack ---------------- */

/** One part of the pack; {} when there is none of the name. */
async function partOf(fh, P, name) {
    if (!own(P.files, name)) return {};
    const e = P.files[name], v = await unpack(await bytesAt(fh, P.base + e[0], e[1]), MAX.open);
    if (!plain(v)) throw refuse('shape');
    return v;
}

/** The table of contents and the types' names: { sig, base, files, split, types }. Throws with .why. */
async function openPack(file) {
    const { fh, st } = await openPlain(file, MAX.pack);
    try {
        if (st.size < 12) throw refuse('cut');
        const head = await bytesAt(fh, 0, 12), len = head.readUInt32LE(8);
        if (head.toString('latin1', 0, 8) !== MAGIC) throw refuse('shape');
        if (len > MAX.part) throw refuse('shape');
        const toc = await unpack(await bytesAt(fh, 12, len), MAX.toc), base = 12 + len;
        if (!plain(toc) || !plain(toc.files) || !plain(toc.split)) throw refuse('shape');
        let end = base;
        for (const k of Object.keys(toc.files)) {
            const e = toc.files[k];
            if (!Array.isArray(e) || e.length !== 2 || !isLen(e[0], MAX.pack) || !isLen(e[1], MAX.part)) throw refuse('shape');
            end = Math.max(end, base + e[0] + e[1]);
        }
        if (end > st.size) throw refuse('cut');
        const P = { sig: sigOf(st), base, files: toc.files, split: toc.split, types: {} }, types = await partOf(fh, P, 'sgbd_index.json');
        P.types = types;
        return P;
    } finally { await fh.close().catch(() => {}); }
}

/* ---------------- the Russian file ---------------- */

const WS = (c) => c === 0x20 || c === 0x0a || c === 0x0d || c === 0x09;

/**
 * Reads { "text": "text", ... } through once, a piece at a time. onPair(at, len, key): where the pair stands in the file (from the quote of the first text to that of the
 * second), and the bytes of the first as they are read. Anything else than such an object: 'shape'; no end to it: 'cut'.
 */
async function walk(fh, size, onPair) {
    let buf = Buffer.alloc(0), base = 0, read = 0, p = 0, begun = false, done = false, n = 0;
    const skip = () => { while (p < buf.length && WS(buf[p])) p++; return p < buf.length; };
    /** The end of the text that begins at i (after its last quote), -1 when it goes on in the next piece. */
    const endOf = (i) => {
        for (let j = i + 1; ; j++) {
            j = buf.indexOf(0x22, j);
            if (j < 0) return -1;
            let k = j;
            while (buf[k - 1] === 0x5c && k - 1 > i) k--;
            if ((j - k) % 2 === 0) return j + 1;
        }
    };
    while (!done) {
        if (read >= size) throw refuse('cut');
        const piece = await bytesAt(fh, read, Math.min(CHUNK, size - read));
        base += p;
        buf = p < buf.length ? Buffer.concat([buf.subarray(p), piece]) : piece;
        read += piece.length;
        p = 0;
        if (!begun) {
            if (buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) p = 3;
            if (!skip()) continue;
            if (buf[p] !== 0x7b) throw refuse('shape');
            begun = true;
            p++;
        }
        for (;;) {
            const from = p;                                                    // a pair that is not here to its end: from here again with the next piece
            if (!skip()) break;
            if (n === 0 && buf[p] === 0x7d) { p++; done = true; break; }
            if (buf[p] !== 0x22) throw refuse('shape');
            const a = p, aEnd = endOf(a);
            let b = -1, bEnd = -1;
            if (aEnd > 0) {
                p = aEnd;
                if (skip()) {
                    if (buf[p] !== 0x3a) throw refuse('shape');
                    p++;
                    if (skip()) {
                        if (buf[p] !== 0x22) throw refuse('shape');
                        b = p;
                        bEnd = endOf(b);
                    }
                }
            }
            let next = 0;
            if (bEnd > 0) { p = bEnd; if (skip()) next = buf[p++]; }
            if (!next) {
                if (buf.length - from > MAX.pair + CHUNK) throw refuse('shape');   // a text without an end
                p = from;
                break;
            }
            if (next !== 0x2c && next !== 0x7d) throw refuse('shape');
            if (bEnd - a > MAX.pair || ++n > MAX.texts) throw refuse('shape');
            let key = buf.subarray(a + 1, aEnd - 1);
            if (key.indexOf(0x5c) >= 0) { try { key = Buffer.from(JSON.parse(buf.toString('utf8', a, aEnd)), 'utf8'); } catch (e) { throw refuse('shape'); } }
            onPair(base + a, bEnd - a, key);
            if (next === 0x7d) { done = true; break; }
        }
        await turn();
    }
    // nothing but white space may follow
    for (;;) {
        if (skip()) throw refuse('shape');
        if (read >= size) return n;
        buf = await bytesAt(fh, read, Math.min(CHUNK, size - read));
        read += buf.length;
        p = 0;
    }
}

const sumOf = (b) => crypto.createHash('sha256').update(b.subarray(8, 28)).update(b.subarray(IDX_HEAD)).digest().subarray(0, 12);

/** The index as bytes: IDX_MAGIC, the file's size and time (doubles), how many (uint32), a sum of 12 bytes, then 16 bytes a text by its hash: 8 of the hash, the place, the length. */
async function indexOf(fh, size, mtime) {
    let recs = Buffer.allocUnsafe(1024 * REC), used = 0;
    const many = new Uint32Array(257);                                          // how many begin with each byte, then where each begins
    const n = await walk(fh, size, (at, len, key) => {
        if (used === recs.length) { const more = Buffer.allocUnsafe(recs.length * 2); recs.copy(more); recs = more; }
        hash8(key).copy(recs, used);
        many[recs[used] + 1]++;
        recs.writeUInt32LE(at, used + 8);
        recs.writeUInt32LE(len, used + 12);
        used += REC;
    });
    for (let i = 0; i < 256; i++) many[i + 1] += many[i];
    const out = Buffer.alloc(IDX_HEAD + n * REC), next = many.slice(0, 256);
    for (let r = 0; r < used; r += REC) recs.copy(out, IDX_HEAD + next[recs[r]]++ * REC, r, r + REC);
    recs = null;
    for (let i = 0; i < 256; i++) {
        const bucket = out.subarray(IDX_HEAD + many[i] * REC, IDX_HEAD + many[i + 1] * REC), l = [];
        for (let r = 0; r < bucket.length; r += REC) l.push(Buffer.from(bucket.subarray(r, r + REC)));
        l.sort((a, b) => a.compare(b, 0, 8, 0, 8)).forEach((r, k) => r.copy(bucket, k * REC));
        if (i % 16 === 15) await turn();
    }
    out.write(IDX_MAGIC, 0, 'latin1');
    out.writeDoubleLE(size, 8);
    out.writeDoubleLE(mtime, 16);
    out.writeUInt32LE(n, 24);
    sumOf(out).copy(out, 28);
    return out;
}

/** Is it whole, and of this very file? */
function fits(b, size, mtime) {
    return b.length >= IDX_HEAD && b.toString('latin1', 0, 8) === IDX_MAGIC && b.readDoubleLE(8) === size && b.readDoubleLE(16) === mtime &&
        b.length === IDX_HEAD + b.readUInt32LE(24) * REC && sumOf(b).equals(b.subarray(28, IDX_HEAD));
}

/** The places of a text by its hash: more than one only when two have the same. */
function placesOf(idx, h) {
    let lo = 0, hi = (idx.length - IDX_HEAD) / REC;
    const cmp = (i) => idx.compare(h, 0, 8, IDX_HEAD + i * REC, IDX_HEAD + i * REC + 8);
    while (lo < hi) { const m = (lo + hi) >> 1; if (cmp(m) < 0) lo = m + 1; else hi = m; }
    const out = [];
    for (let i = lo; i < (idx.length - IDX_HEAD) / REC && out.length < 4 && cmp(i) === 0; i++) out.push([idx.readUInt32LE(IDX_HEAD + i * REC + 8), idx.readUInt32LE(IDX_HEAD + i * REC + 12)]);
    return out;
}

/** The Russian for this text, or null. The file says it itself: the text before it must be this one. */
async function russianOf(fh, idx, text) {
    for (const [at, len] of placesOf(idx, hash8(Buffer.from(text, 'utf8')))) {
        if (len > MAX.pair) continue;
        let pair = null;
        try { pair = JSON.parse('{' + (await bytesAt(fh, at, len)).toString('utf8') + '}'); } catch (e) { continue; }
        if (own(pair, text) && typeof pair[text] === 'string') return pair[text];
    }
    return null;
}

/** The Russian of many texts: Map(text -> Russian), without those that have none. The file is gone through once, from the first place to the last, a piece at a time. */
async function russianOfAll(fh, idx, size, texts) {
    const out = new Map(), at = [];
    texts.forEach((t) => placesOf(idx, hash8(Buffer.from(t, 'utf8'))).forEach((p) => { if (p[1] <= MAX.pair && p[0] + p[1] <= size) at.push([p[0], p[1], t]); }));
    at.sort((a, b) => a[0] - b[0]);
    let buf = Buffer.alloc(0), from = 0;
    for (const [pos, len, t] of at) {
        if (pos < from || pos + len > from + buf.length) { from = pos; buf = await bytesAt(fh, pos, Math.min(CHUNK, size - pos)); }
        let pair = null;
        try { pair = JSON.parse('{' + buf.toString('utf8', pos - from, pos - from + len) + '}'); } catch (e) { continue; }
        if (own(pair, t) && typeof pair[t] === 'string') out.set(t, pair[t]);
    }
    return out;
}

/* ---------------- all of it ---------------- */

function make(o) {
    const { dir, log } = o, now = o.now || Date.now;
    const inDir = dir && path.join(dir, 'in'), packFile = dir && path.join(inDir, PACK), ruFile = dir && path.join(inDir, RU), idxFile = dir && path.join(dir, IDX);
    let cur = null;                             // { pack, ru: { sig, idx } | null }
    let sigs = null, why = dir ? 'missing' : 'off', busy = null, swept = false, lookedOnce = false;
    let found = new Map();                      // '<unit>:<CODE>:<type>' -> what of() says of it, or null
    const said = new Map();

    /** One line in ten minutes a reason. */
    function trouble(name, reason) {
        const t = now(), k = name + ' ' + reason, was = said.get(k);
        if (was !== undefined && t >= was && t - was < LOG_MS) return;
        said.set(k, t);
        log.warn('dtc_texts', { name, result: 'off', why: reason });
    }

    async function russian() {
        const { fh, st } = await openPlain(ruFile, MAX.ru);
        try {
            const kept = await IO.readFileEx(idxFile, MAX.idx);
            if (!kept.why && fits(kept.buf, st.size, st.mtimeMs)) return { sig: sigOf(st), idx: kept.buf, made: false };
            const idx = await indexOf(fh, st.size, st.mtimeMs);
            // kept on the disk for the next start; a folder that cannot be written costs only that
            try {
                if (!swept) { await IO.clearTmp(dir); swept = true; }
                await Files.writeAtomic(idxFile, idx, dir);
            } catch (e) { trouble('index', e.code || 'error'); }
            return { sig: sigOf(st), idx, made: true };
        } finally { await fh.close().catch(() => {}); }
    }

    async function look() {
        if (!dir || !(await IO.realDir(dir)) || !(await IO.realDir(inDir))) { cur = null; sigs = null; why = dir ? 'missing' : 'off'; return; }
        const next = JSON.stringify([await lookAt(packFile), await lookAt(ruFile)]);
        if (next === sigs) return;
        const t0 = Date.now();
        let pack = null, ru = null;
        try { pack = await openPack(packFile); } catch (e) { why = e.why || e.code || 'error'; if (why !== 'missing') trouble('pack', why); }
        if (pack) {
            why = null;
            try { ru = await russian(); } catch (e) { const r = e.why || e.code || 'error'; if (r !== 'missing') trouble('ru', r); }
        }
        cur = pack ? { pack, ru } : null;
        found = new Map();
        sigs = next;
        if (cur) log.info('dtc_texts', { result: 'ok', n: ru ? ru.idx.readUInt32LE(24) : 0, why: !ru ? 'no_ru' : ru.made ? 'made' : 'kept', ms: Date.now() - t0 });
    }

    function refresh() {
        if (!busy) busy = look().catch((e) => { cur = null; sigs = null; why = e.why || e.code || 'error'; trouble('dir', why); }).then(() => { busy = null; lookedOnce = true; });
        return busy;
    }

    /** For each of the list its text: { text, sure } | { many } | null; into tabled, a Set, the ids whose unit has a table of its own type. A part of the pack is unpacked once, and none is kept. */
    async function inPack(P, list, tabled) {
        const { fh, st } = await openPlain(packFile, MAX.pack);
        try {
            if (sigOf(st) !== P.sig) throw refuse('changed');
            const out = new Map(), nameOf = (x) => { const k = hex2(x.unit) + ' ' + x.type; return x.type !== null && own(P.types, k) && typeof P.types[k] === 'string' && NAME_RE.test(P.types[k]) ? P.types[k].toLowerCase() : null; };
            const tableOf = (x) => { const v = nameOf(x); return v && 'tables/variant/' + v + '.json'; };
            const text = (sure) => (v) => (typeof v === 'string' && v.trim() ? { text: v, sure } : null);
            const steps = [
                [tableOf, text('known')],
                [(x) => 'tables/addr/' + hex2(x.unit) + '.json', text('known')],
                [() => 'tables/codes.json', text('likely')],
                [() => 'tables/ambiguous.json', (v) => (Number.isSafeInteger(v) && v > 0 && v < 10000 ? { many: v } : null)]
            ];
            for (const [fileOf, take] of steps) {
                const parts = new Map();
                for (const x of list) {
                    const f = out.has(x.id) ? null : fileOf(x);
                    if (!f) continue;
                    const part = own(P.split, f) ? f + '#' + x.code.slice(0, 2) : f;
                    if (own(P.files, part)) parts.set(part, (parts.get(part) || []).concat(x));
                }
                for (const [name, xs] of parts) {
                    const v = await partOf(fh, P, name);
                    xs.forEach((x) => { const got = own(v, x.code) ? take(v[x.code]) : null; if (got) out.set(x.id, got); });
                }
            }
            list.forEach((x) => { const f = tableOf(x); if (f && (own(P.files, f) || own(P.split, f))) tabled.add(x.id); });
            return out;
        } finally { await fh.close().catch(() => {}); }
    }

    /** The found texts in Russian where there is Russian, each one line. */
    async function inRussian(ru, got) {
        let fh = null;
        if (ru) {
            try {
                const f = await openPlain(ruFile, MAX.ru);
                fh = f.fh;
                if (sigOf(f.st) !== ru.sig) throw refuse('changed');
            } catch (e) { trouble('ru', e.why || 'error'); if (fh) await fh.close().catch(() => {}); fh = null; }
        }
        try {
            const out = new Map();
            for (const [id, g] of got) {
                if (g.many) { out.set(id, g); continue; }
                const line = (fh && Paper.line(await russianOf(fh, ru.idx, g.text), TEXT_MAX)) || Paper.line(g.text, TEXT_MAX);
                if (line) out.set(id, { ru: line, sure: g.sure });
            }
            return out;
        } finally { if (fh) await fh.close().catch(() => {}); }
    }

    /** The units that the pack has a table of their own type for: [{ unit, type, file }], each address once, in order. */
    function typed(P, units) {
        const had = new Set(), out = [];
        units.slice().sort((a, b) => a.unit - b.unit).forEach((x) => {
            const k = hex2(x.unit) + ' ' + x.type, name = typeof x.type === 'string' && TYPE_RE.test(x.type) && !had.has(x.unit) && own(P.types, k) ? P.types[k] : null;
            if (typeof name !== 'string' || !NAME_RE.test(name) || out.length >= Pack.MAX_UNITS) return;
            const file = 'tables/variant/' + name.toLowerCase() + '.json';
            if (own(P.files, file) || own(P.split, file)) { had.add(x.unit); out.push({ unit: x.unit, type: x.type, file }); }
        });
        return out;
    }
    const tagFor = (c, list) => crypto.createHash('sha256').update(JSON.stringify([1, c.pack.sig, c.ru && c.ru.sig, list.map((x) => [x.unit, x.type])])).digest('hex').slice(0, 16);
    function tagOf(units) {
        if (!cur) return why === 'off' || (lookedOnce && why === 'missing') ? null : true;
        const l = typed(cur.pack, units);
        return l.length ? tagFor(cur, l) : null;
    }
    async function pack(units) {
        let fh = null, rh = null;
        try {
            if (busy) await refresh();
            const c = cur, list = c ? typed(c.pack, units) : [];
            if (!list.length) return null;
            const P = c.pack, f = await openPlain(packFile, MAX.pack), split = new Map();
            fh = f.fh;
            if (sigOf(f.st) !== P.sig) throw refuse('changed');
            let size = 0;
            if (c.ru) { const r = await openPlain(ruFile, MAX.ru); rh = r.fh; size = r.st.size; if (sigOf(r.st) !== c.ru.sig) throw refuse('changed'); }
            Object.keys(P.files).forEach((k) => { const i = k.indexOf('#'); if (i > 0) split.set(k.slice(0, i), (split.get(k.slice(0, i)) || []).concat(k)); });
            const parts = [];
            let room = Pack.MAX - Pack.HEAD_MAX, n = 0;
            for (const x of list) {
                const en = {}, texts = {};
                for (const name of own(P.split, x.file) ? split.get(x.file) || [] : [x.file]) {
                    const v = await partOf(fh, P, name);
                    Object.keys(v).forEach((code) => { if (TYPE_RE.test(code) && typeof v[code] === 'string' && v[code].trim()) en[code] = v[code]; });
                }
                const ru = rh ? await russianOfAll(rh, c.ru.idx, size, new Set(Object.keys(en).map((k) => en[k]))) : new Map();
                Object.keys(en).sort().forEach((code) => { const line = (ru.has(en[code]) && Paper.line(ru.get(en[code]), TEXT_MAX)) || Paper.line(en[code], TEXT_MAX); if (line && Pack.textOf({ [code]: line }, code)) texts[code] = line; });
                if (!Object.keys(texts).length) continue;
                const p = await Pack.part(texts);
                // (too large a table goes the other way, one entry at a time)
                if (p.bytes.length > room || p.bytes.length > Pack.PART_MAX || p.size > Pack.SIZE_MAX) continue;
                room -= p.bytes.length;
                n += p.n;
                parts.push({ unit: x.unit, type: x.type, part: p });
                await turn();
            }
            const tag = tagFor(c, list), bytes = parts.length ? Pack.join(tag, parts) : null;
            return bytes && { tag, bytes, units: parts.length, n };
        } catch (e) {
            trouble('pack', e.why || e.code || 'error');
            sigs = null;
            refresh();
            return null;
        } finally { for (const h of [fh, rh]) if (h) await h.close().catch(() => {}); }
    }

    async function of(list, looked) {
        const out = new Map();
        try {
            if (busy || (cur === null && sigs === null && dir)) await refresh();
            const c = cur, kept = found;
            if (!c || !list.length) return out;
            const xs = list.map((x) => { const type = typeof x.type === 'string' && TYPE_RE.test(x.type) ? x.type : null; return { key: x.key, unit: x.unit, code: x.code, type, id: x.key + ':' + type }; });
            const did = (x, k) => { if (looked && k.table) looked.add(x.key); if (k.g) out.set(x.key, k.g); };
            xs.forEach((x) => { if (kept.has(x.id)) did(x, kept.get(x.id)); });
            const todo = xs.filter((x) => !kept.has(x.id));
            if (!todo.length) return out;
            const tabled = new Set(), got = await inRussian(c.ru, await inPack(c.pack, todo, tabled));
            if (kept.size + todo.length > KEEP) kept.clear();
            todo.forEach((x) => { const k = { g: got.get(x.id) || null, table: tabled.has(x.id) }; kept.set(x.id, k); did(x, k); });
        } catch (e) {
            // the files were changed or taken away meanwhile: looked at anew at once, this answer goes without them
            trouble('pack', e.why || e.code || 'error');
            sigs = null;
            refresh();
        }
        return out;
    }

    return { refresh, of, tagOf, pack, close: () => busy || Promise.resolve(), state: () => ({ on: cur !== null, why, n: cur && cur.ru ? cur.ru.idx.readUInt32LE(24) : 0 }), dir };
}

module.exports = { make, dirOf, TEXT_MAX, PACK, RU, IDX, MAX };
