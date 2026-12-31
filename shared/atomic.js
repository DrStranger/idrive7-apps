'use strict';
/**
 * atomic.js - a file written whole or not at all, for the app's data folder (until 0.45.3 inside rec_store.js, which still hands both writers on
 * as RecStore.writeFileAtomic and RecStore.writeFileAtomicSync): the trip recorder's files, the server link's, the guard's, the own
 * dashboards', the cameras' and the fault list's. No other module of ours is needed for it.
 *
 *   writeFileAtomic(file, data, { fs, mode, pid }, cb) -> Promise of err | null      writeFileAtomicSync(file, data, opts) -> err | null
 *   TMP_SIBLING_RE       what a write cut short leaves beside the file (.<name>.<pid>.<k>.tmp): the owner of the folder clears it at its start
 *
 * mode is what the file is opened with, so the process's umask still takes bits away: for a file that another app must read, chmod it.
 * Plain Node 8 (the car's 8.16.2); core modules only.
 */
const path = require('path');

const FILE_MODE = 0o600;

const isInt = (v, lo, hi) => typeof v === 'number' && Math.floor(v) === v && v >= lo && v <= hi;

function codeErr(code, msg) {
    const e = new Error(msg || code);
    e.code = code;
    return e;
}

/** fs[name](...args, cb) as a Promise of { err, val }; never rejects (a sync throw is the err). */
function call(fs, name, args) {
    return new Promise((resolve) => {
        try {
            fs[name].apply(fs, args.concat([(err, val) => resolve({ err: err || null, val })]));
        } catch (e) { resolve({ err: e || codeErr('EIO'), val: undefined }); }
    });
}

function writeAll(fs, fd, buf) {
    return new Promise((resolve) => {
        let off = 0;
        const step = () => {
            if (off >= buf.length) { resolve(null); return; }
            try {
                fs.write(fd, buf, off, buf.length - off, null, (err, n) => {
                    try {
                        if (err) resolve(err);
                        else if (!(n > 0)) resolve(codeErr('EIO', 'short write'));
                        else { off += n; step(); }
                    } catch (e) { resolve(e); }
                });
            } catch (e) { resolve(e); }
        };
        step();
    });
}

function writeAllSync(fs, fd, buf) {
    let off = 0;
    while (off < buf.length) {
        const n = fs.writeSync(fd, buf, off, buf.length - off, null);
        if (!(n > 0)) throw codeErr('EIO', 'short write');
        off += n;
    }
}

/** fsync a folder so a rename into it lasts a power cut; best effort (some file systems refuse it). */
async function syncDir(fs, dir) {
    const r = await call(fs, 'open', [dir, 'r']);
    if (r.err) return;
    await call(fs, 'fsync', [r.val]);
    await call(fs, 'close', [r.val]);
}

function syncDirSync(fs, dir) {
    let fd = null;
    try { fd = fs.openSync(dir, 'r'); fs.fsyncSync(fd); } catch (e) { /* best effort */ }
    if (fd !== null) { try { fs.closeSync(fd); } catch (e) { /* best effort */ } }
}

let tmpCount = 0;
/** The hidden tmp sibling of an atomically written file: .<name>.<pid>.<k>.tmp */
function tmpSibling(file, pid) {
    tmpCount = (tmpCount + 1) % 1e9;
    return path.join(path.dirname(file), '.' + path.basename(file) + '.' + (isInt(pid, 1, 1e9) ? pid : process.pid) + '.' + tmpCount + '.tmp');
}
const TMP_SIBLING_RE = /^\..+\.(\d+)\.\d+\.tmp$/;

function toBuffer(data) {
    return Buffer.isBuffer(data) ? data : Buffer.from(typeof data === 'string' ? data : String(data), 'utf8');
}

/**
 * writeFileAtomic(file, data, { fs, mode: 0o600, pid }, cb(err)) -> Promise of err | null (never rejects).
 * A hidden tmp next to the file ('wx', mode) -> write -> fsync -> close -> rename -> fsync the folder. The file is
 * whole or not there, and has the mode even when it replaced one with another mode.
 */
function writeFileAtomic(file, data, opts, cb) {
    if (typeof opts === 'function') { cb = opts; opts = null; }
    const o = opts && typeof opts === 'object' ? opts : {};
    const fs = o.fs || require('fs');
    const mode = isInt(o.mode, 0, 0o777) ? o.mode : FILE_MODE;
    const run = async () => {
        let tmp = null, fd = null;
        try {
            const buf = toBuffer(data);
            tmp = tmpSibling(file, o.pid);
            const r = await call(fs, 'open', [tmp, 'wx', mode]);
            if (r.err) return r.err;
            fd = r.val;
            let err = await writeAll(fs, fd, buf);
            if (!err) err = (await call(fs, 'fsync', [fd])).err;
            const c = await call(fs, 'close', [fd]);
            fd = null;
            if (!err) err = c.err;
            if (!err) err = (await call(fs, 'rename', [tmp, file])).err;
            if (err) { await call(fs, 'unlink', [tmp]); return err; }
            await syncDir(fs, path.dirname(file));
            return null;
        } catch (e) {
            if (fd !== null) await call(fs, 'close', [fd]);
            if (tmp) await call(fs, 'unlink', [tmp]);
            return e || codeErr('EIO');
        }
    };
    return run().then((err) => {
        if (typeof cb === 'function') { try { cb(err); } catch (e) { /* the caller's own throw stays here */ } }
        return err;
    });
}

/** writeFileAtomicSync(file, data, { fs, mode, pid }) -> null or the error (never throws). */
function writeFileAtomicSync(file, data, opts) {
    const o = opts && typeof opts === 'object' ? opts : {};
    const fs = o.fs || require('fs');
    const mode = isInt(o.mode, 0, 0o777) ? o.mode : FILE_MODE;
    let tmp = null, fd = null;
    try {
        const buf = toBuffer(data);
        tmp = tmpSibling(file, o.pid);
        fd = fs.openSync(tmp, 'wx', mode);
        writeAllSync(fs, fd, buf);
        fs.fsyncSync(fd);
        const f = fd;
        fd = null;
        fs.closeSync(f);
        fs.renameSync(tmp, file);
        tmp = null;
        syncDirSync(fs, path.dirname(file));
        return null;
    } catch (e) {
        if (fd !== null) { try { fs.closeSync(fd); } catch (e2) { /* already failing */ } }
        if (tmp) { try { fs.unlinkSync(tmp); } catch (e2) { /* already failing */ } }
        return e || codeErr('EIO');
    }
}

module.exports = { writeFileAtomic, writeFileAtomicSync, TMP_SIBLING_RE, isInt, codeErr, call, writeAll, writeAllSync, syncDir, syncDirSync };
