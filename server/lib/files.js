'use strict';
/**
 * files.js - atomic files for the receiver's modules (lib/cams_web.js, lib/report_web.js) and the two outbound
 * processes (cams/main.js, the camera builder; tg/main.js, the Telegram bridge). The same discipline as store.js:
 * tmp 'wx' 0600 -> write -> fsync -> close -> rename -> fsync the folder; folders 0700. The difference: the caller
 * names its own tmp folder, inside the tree it owns, so that each process writes only under its own folder (the
 * builder sees only data/cams, the bridge only data/tg) and never into the receiver's data/tmp.
 *
 *   const Files = require('./files');                       // from cams/ or tg/: require('../lib/files')
 *   await Files.clearTmp(tmpDir);                           // at start: makes it, empties it; whatever odd thing lies there is put aside, and no link is followed
 *   await Files.read(file[, 'utf8'])                       // as fs.readFile, but only a plain file (code 'not_file'): a named pipe would make the reader wait for ever
 *   await Files.writeAtomic(file, data, tmpDir);            // rejects on failure; the tmp file is removed
 *   await Files.folderAt(dir), ownFolder(dir), setAside(p), renameOver(tmp, file)   the right thing in a place where something odd lies: that is put aside, never removed
 *   await Files.readJson(file)                              // -> the object, or null (missing, unreadable, broken)
 *   await Files.removeTree(dir)                            // a folder or a file with all in it, or nothing there; one after the other
 *
 * tmpDir must be on the same file system as file (same bind mount), else rename fails (EXDEV). Node 20 or later.
 */
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');

const DIR_MODE = 0o700;
const FILE_MODE = 0o600;
let k = 0;

async function mkdirs(dir) {
    await fsp.mkdir(dir, { recursive: true, mode: DIR_MODE });
}

async function fsyncDir(dir) {
    let fh = null;
    try { fh = await fsp.open(dir, 'r'); await fh.sync(); } catch (e) { /* best effort */ } finally { if (fh) await fh.close().catch(() => {}); }
}

/** What lies where something else has to be is put aside beside it, under a name that no part of the server reads («Данные» counts it as an unknown one). -> that name */
async function setAside(p) {
    const to = p + '.odd-' + Date.now() + '-' + (++k);
    await fsp.rename(p, to);
    return path.basename(to);
}
/** dir is a real folder afterwards, no link: for what belongs to the server alone. -> as folderAt() */
async function ownFolder(dir) {
    const st = await fsp.lstat(dir).catch((e) => { if (e.code === 'ENOENT') return null; throw e; });
    if (st && st.isDirectory()) return null;
    const to = st ? await setAside(dir) : null;
    await mkdirs(dir);
    return to;
}
/** tmp in the place of file; a folder that lies there does not stop it. */
async function renameOver(tmp, file) {
    try { await fsp.rename(tmp, file); } catch (e) {
        if (['EISDIR', 'ENOTEMPTY', 'EEXIST'].indexOf(e.code) < 0 || !(await fsp.lstat(file).then((st) => st.isDirectory(), () => false))) throw e;
        await setAside(file);
        await fsp.rename(tmp, file);
    }
}
/** dir is a folder afterwards, or a link to one. -> the name under which what lay there was put aside, or null */
async function folderAt(dir) {
    const st = await fsp.stat(dir).catch((e) => { if (e.code === 'ENOENT' || e.code === 'ELOOP') return null; throw e; });
    if (st && st.isDirectory()) return null;
    const to = st || (await fsp.lstat(dir).then(() => true, () => false)) ? await setAside(dir) : null;
    await mkdirs(dir);
    return to;
}

/** tmpDir/<random>.tmp 'wx' 0600 -> write -> fsync -> close -> rename to file -> fsync its folder. */
async function writeAtomic(file, data, tmpDir) {
    const tmp = path.join(tmpDir, process.pid + '.' + (++k) + '.' + crypto.randomBytes(4).toString('hex') + '.tmp');
    let fh = null;
    try {
        fh = await fsp.open(tmp, 'wx', FILE_MODE);
        await fh.writeFile(data);
        await fh.sync();
        await fh.close();
        fh = null;
        await fsp.rename(tmp, file);
        await fsyncDir(path.dirname(file));
    } catch (e) {
        if (fh) await fh.close().catch(() => {});
        await fsp.unlink(tmp).catch(() => {});
        throw e;
    }
}

/**
 * fs.rm({ recursive, force }) for a folder of any size: that one opens every folder and removes every file at once, and 200 000 of them are more than the
 * container's memory. What cannot be removed stops nothing; the first such error is thrown at the end.
 */
async function removeTree(dir) {
    let bad = null;
    const gone = (e) => { if (e.code !== 'ENOENT') bad = bad || e; };
    const one = async (p, isDir) => {
        if (!isDir) return fsp.unlink(p).catch(gone);
        // (a disk may leave names out of a list from which files go while it is read: then once more)
        for (let i = 0; ; i++) {
            const was = bad;
            try { for await (const d of await fsp.opendir(p)) await one(path.join(p, d.name), d.isDirectory()); } catch (e) { gone(e); }
            const e = await fsp.rmdir(p).then(() => null, (x) => x);
            if (!e) return null;
            if (e.code !== 'ENOTEMPTY' || bad !== was || i > 100) return gone(e);
        }
    };
    const st = await fsp.lstat(dir).catch((e) => { gone(e); return null; });
    if (st) await one(dir, st.isDirectory());
    if (bad) throw bad;
}

/** dir is a real folder afterwards in which the server can read and write; one that gives no rights is put aside. */
async function workFolder(dir) {
    const may = () => fsp.access(dir, fs.constants.R_OK | fs.constants.W_OK | fs.constants.X_OK).then(() => true, () => false);
    await ownFolder(dir);
    if (!(await may())) await fsp.chmod(dir, DIR_MODE).catch(() => {});
    if (!(await may())) { await setAside(dir); await ownFolder(dir); }
}

async function read(file, enc) {
    const fh = await fsp.open(file, fs.constants.O_RDONLY | (fs.constants.O_NONBLOCK || 0));
    try {
        if (!(await fh.stat()).isFile()) throw Object.assign(new Error('not a file: ' + path.basename(file)), { code: 'not_file' });
        return await fh.readFile(enc);
    } finally { await fh.close().catch(() => {}); }
}
async function readJson(file) {
    try { return JSON.parse(await read(file, 'utf8')); } catch (e) { return null; }
}

/** Makes tmpDir (0700) and removes whatever a crash left in it. */
async function clearTmp(tmpDir) {
    await workFolder(tmpDir);
    for (const f of await fsp.readdir(tmpDir)) await fsp.rm(path.join(tmpDir, f), { recursive: true, force: true }).catch(() => {});
}

module.exports = { setAside, ownFolder, workFolder, read, renameOver, folderAt, mkdirs, fsyncDir, writeAtomic, readJson, clearTmp, removeTree, DIR_MODE, FILE_MODE };
