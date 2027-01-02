'use strict';
/**
 * report_io.js - careful file access between the receiver and the Telegram bridge (server/REPORTS.md "Files"). Both
 * run as uid 1000; the bridge's container has data/tg mounted read-write, so it could put a link, a FIFO or a huge file
 * where the receiver reads or writes (srv review S-1, S-2). The rules, for both sides:
 *
 *   - a folder we write into, list or clear must be a real folder (lstat), never a link: else Error code 'unsafe_dir';
 *   - a file we read is opened O_NOFOLLOW | O_NONBLOCK (a link is refused, a FIFO never blocks), must be a plain file,
 *     at most `max` bytes (1 MiB by default), and broken JSON is null;
 *   - tmp folders hold only our own tmp files: clearTmp removes plain files named like them, never a folder, never
 *     recursively, never through a link;
 *   - the queue is listed as plain files only, and a file is removed by unlink (a link goes, never its target).
 *
 * Writes go through files.js writeAtomic (tmp 'wx' 0600 -> fsync -> rename -> fsync the folder), after the checks.
 *
 * readOwn is the one reader of a file of his that is about to be changed (data/reports, data/papers, data/cams/in, keys.json): what cannot be read is
 * never taken for an empty file and written over.
 * Node 20 or later; only core modules. Nothing here logs but readOwn, by the log that it is given.
 */
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const Files = require('./files');

const MAX_READ = 1024 * 1024;
const ASIDE_MAX = 99;
const TMP_RE = /^\d+\.\d+\.[0-9a-f]{8}\.tmp$/;
const C = fs.constants;
const READ_FLAGS = C.O_RDONLY | (C.O_NOFOLLOW || 0) | (C.O_NONBLOCK || 0);

function unsafe(dir) {
    return Object.assign(new Error('not a plain folder: ' + path.basename(dir)), { code: 'unsafe_dir' });
}

/** True when dir is a real folder (not a link, not missing). */
async function realDir(dir) {
    try { return (await fsp.lstat(dir)).isDirectory(); } catch (e) { return false; }
}

/** Makes dir (0700, with its parents) and checks it is a real folder. Rejects 'unsafe_dir' or the mkdir error. */
async function ensureDir(dir) {
    try {
        const st = await fsp.lstat(dir);
        if (!st.isDirectory()) throw unsafe(dir);
        return;
    } catch (e) {
        if (e.code !== 'ENOENT') throw e;
    }
    await Files.mkdirs(dir);
    if (!(await realDir(dir))) throw unsafe(dir);
}

/**
 * A big JSON is opened one at a time, into one place that stays: a page may open the hundreds of minutes of a trip, several pages do so at once, and the bytes that each
 * had read would lie outside the heap until it is next swept, more of them than the container has.
 */
const BIG = 256 * 1024, STAYS = 2 * 1024 * 1024;
let turn = Promise.resolve(), place = null;
function inTurn(fn) {
    const p = turn.then(fn);
    turn = p.catch(() => {});
    return p;
}

/** The bytes of a plain file. into(size): where to put them, else a Buffer of their own. -> { buf, why }: why null | 'missing' | 'link' | 'not_file' | 'too_big' | <errno code>. Never rejects. */
async function readFileEx(file, max, into) {
    const cap = max > 0 ? max : MAX_READ;
    let fh = null;
    try {
        fh = await fsp.open(file, READ_FLAGS);
        const st = await fh.stat();
        if (!st.isFile()) return { buf: null, why: 'not_file' };
        if (st.size > cap) return { buf: null, why: 'too_big' };
        const buf = into ? into(st.size) : Buffer.alloc(st.size);
        let off = 0;
        while (off < st.size) {
            const r = await fh.read(buf, off, st.size - off, off);
            if (!r.bytesRead) break;
            off += r.bytesRead;
        }
        return { buf: buf.slice(0, off), why: null };
    } catch (e) {
        if (e.code === 'ENOENT') return { buf: null, why: 'missing' };
        if (e.code === 'ELOOP' || e.code === 'EMLINK') return { buf: null, why: 'link' };
        return { buf: null, why: e.code || 'error' };
    } finally {
        if (fh) await fh.close().catch(() => {});
    }
}

/** -> { value, why }: why as readFileEx, or 'broken'. Never rejects. */
async function readJsonEx(file, max) {
    const size = await fsp.lstat(file).then((st) => st.size, () => 0);
    if (size > BIG) return inTurn(() => parsed(file, max, (n) => (n > STAYS ? Buffer.alloc(n) : (place = place || Buffer.alloc(STAYS)))));
    return parsed(file, max);
}
async function parsed(file, max, into) {
    const r = await readFileEx(file, max, into);
    if (r.why) return { value: null, why: r.why };
    try { return { value: JSON.parse(r.buf.toString('utf8')), why: null }; } catch (e) { return { value: null, why: 'broken' }; }
}

/** The object (only a plain object or array), or null. */
async function readJson(file, max) {
    const r = await readJsonEx(file, max);
    return r.value !== null && typeof r.value === 'object' ? r.value : null;
}

/** Out of the way, beside itself, over no older copy: <file>.bad, then .bad2, .bad3, ... -> the name; null: it is not there any more. Rejects when it stays. */
async function putAside(file) {
    for (let n = 1; n <= ASIDE_MAX; n++) {
        const to = file + '.bad' + (n > 1 ? n : '');
        try { await fsp.lstat(to); continue; } catch (e) { if (e.code !== 'ENOENT') throw e; }
        try { await fsp.rename(file, to); } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
        return path.basename(to);
    }
    throw Object.assign(new Error('too many broken copies'), { code: 'aside_full' });
}

const reading = new Map();              // file -> the read under way: two at once must not both put aside what the first has made anew
/**
 * A file of his before it is changed: { max, fits(value): is it one of ours?, log }. -> { value, aside }: value null when there is none, or when it was
 * broken: then it lies beside (putAside) and is said in the log. Rejects with .code (an errno, 'too_big', 'link', 'not_file') when it is there and
 * cannot be read now: nothing may be written over it then.
 */
function readOwn(file, o) {
    if (!reading.has(file)) {
        reading.set(file, (async () => {
            const r = await readJsonEx(file, o.max), name = path.basename(path.dirname(file)) + '/';
            if (r.why === 'missing') return { value: null, aside: null };
            if (r.why && r.why !== 'broken') throw Object.assign(new Error(name + path.basename(file) + ': ' + r.why), { code: r.why });
            if (!r.why && r.value !== null && typeof r.value === 'object' && o.fits(r.value)) return { value: r.value, aside: null };
            const aside = await putAside(file);
            if (aside && o.log) o.log.error('file_broken', { name: name + aside });
            return { value: null, aside };
        })().finally(() => { reading.delete(file); }));
    }
    return reading.get(file);
}

/** data into file, atomically through tmpDir; both folders must be real. Rejects on failure. */
async function writeFile(file, data, tmpDir) {
    if (!(await realDir(path.dirname(file)))) throw unsafe(path.dirname(file));
    if (!(await realDir(tmpDir))) throw unsafe(tmpDir);
    await Files.writeAtomic(file, data, tmpDir);
}
const writeJson = (file, obj, tmpDir) => writeFile(file, JSON.stringify(obj), tmpDir);

/** Makes tmpDir (a real folder) and removes the tmp files a crash left in it. -> how many went. */
async function clearTmp(tmpDir) {
    await ensureDir(tmpDir);
    let n = 0;
    for (const d of await fsp.readdir(tmpDir, { withFileTypes: true })) {
        if (!d.isFile() || !TMP_RE.test(d.name)) continue;
        await fsp.unlink(path.join(tmpDir, d.name)).then(() => { n++; }, () => {});
    }
    return n;
}

/** The plain files of dir whose names match re, sorted by name. Rejects 'unsafe_dir' for a link; [] when missing. */
async function listFiles(dir, re) {
    let st;
    try { st = await fsp.lstat(dir); } catch (e) { if (e.code === 'ENOENT') return []; throw e; }
    if (!st.isDirectory()) throw unsafe(dir);
    const out = [];
    for (const d of await fsp.readdir(dir, { withFileTypes: true })) if (d.isFile() && (!re || re.test(d.name))) out.push(d.name);
    return out.sort();
}

/** True when name (a plain name) is in dir as anything (a link included); never follows it. */
async function has(dir, name) {
    if (!/^[A-Za-z0-9._-]{1,200}$/.test(name) || name === '.' || name === '..') return false;
    try { await fsp.lstat(path.join(dir, name)); return true; } catch (e) { return false; }
}

/** Removes dir/name (a link itself, never its target). -> true when it went. Rejects 'unsafe_dir' for a linked dir. */
async function removeFile(dir, name) {
    if (!/^[A-Za-z0-9._-]{1,200}$/.test(name) || name === '.' || name === '..') return false;
    if (!(await realDir(dir))) throw unsafe(dir);
    try { await fsp.unlink(path.join(dir, name)); return true; } catch (e) { return false; }
}

module.exports = { realDir, ensureDir, readFileEx, readJsonEx, readJson, readOwn, putAside, writeFile, writeJson, clearTmp, listFiles, has, removeFile, MAX_READ, TMP_RE, READ_FLAGS };
