'use strict';
/**
 * plain_file.js - reading and writing files where every app of the car can put something (/dev/shm and the like): the one way to do it.
 * What holds, whatever stands at the name (a pipe, a device, a link, a folder, 50 MB, somebody else's file):
 *   - nothing here waits for it: an open never blocks;
 *   - a link at the name, or at the name of the temporary file, is never followed; only a plain file is opened, and one made here is new;
 *   - no more than max bytes are read;
 *   - at worst the file counts as not there, or this write is left out: its code comes back, and the caller writes again at its next turn.
 * What does not hold: the FOLDER is looked at first and the file is then opened by its path. An app that owns the folder (it made it before us:
 * bimmer-lab, mgu-hud) and puts a link in the folder's own place just between the two gets that one read or write somewhere else, where our user
 * may write and under our fixed names only (cluster.json, hud.json, <id>, <id>.standing and their .tmp). Folders of our own user are not open to it.
 *
 *   folder(dir, mode, { any, uid, fs })     -> null, or why not: 'notdir' (a link, a file), 'foreign' (another user's; any: that is all right), a code
 *   write(file, tmp, bytes, mode, { fs })   -> null, or the code. tmp: its own name beside the file. What stands there is taken away, never written to
 *   text()                                  -> the system's own words for the last write that failed
 *   read(file, max, { uid, folder, fs })    -> { buf, why }: buf null and why 'none' | 'link' | 'notfile' | 'foreign' | 'big' | a code.
 *                                              uid: only that user's file; folder: the folder it is in must be one, and no link
 *   readLater(file, max, cb, { folder })    -> cb({ buf, why }), the disk's work outside the main thread
 *   parse(buf)                              -> the JSON in it, or null
 *   new Skips(say).did(code)                -> true when code is null. Counts the writes left out: say(code, 0) at the first, say(null, n) when it is
 *                                              written again; not more than once in 10 minutes, for somebody may do and undo it all day
 * Nothing here throws. No other file is needed. Plain Node 8 (the car's 8.16.2).
 */
const fs0 = require('fs');
const path = require('path');

const C = fs0.constants || {}, NOFOLLOW = C.O_NOFOLLOW || 0;
const READ = C.O_RDONLY | NOFOLLOW | (C.O_NONBLOCK || 0) | (C.O_NOCTTY || 0), MAKE = C.O_WRONLY | C.O_CREAT | C.O_EXCL | NOFOLLOW;
const SAY_MS = 600000;
const codeOf = (e) => String((e && e.code) || 'error');
const whyOf = (e) => { const c = codeOf(e); return c === 'ENOENT' || c === 'ENOTDIR' ? 'none' : c === 'ELOOP' || c === 'EMLINK' ? 'link' : c; };
const myUid = () => (typeof process.getuid === 'function' ? process.getuid() : null);

function folder(dir, mode, o) {
    o = o || {};
    const fs = o.fs || fs0, uid = o.uid === undefined ? myUid() : o.uid;
    try {
        let st = null;
        try { st = fs.lstatSync(dir); } catch (e) { if (codeOf(e) !== 'ENOENT') throw e; }
        if (!st) {
            try { fs.mkdirSync(dir, mode); } catch (e) { if (codeOf(e) !== 'EEXIST') throw e; }      // (another app was quicker)
            st = fs.lstatSync(dir);
        }
        if (!st.isDirectory()) return 'notdir';
        if (uid !== null && st.uid !== uid) return o.any ? null : 'foreign';
        if ((st.mode & 0o1777) !== mode) fs.chmodSync(dir, mode);                                     // whatever the process's umask is
        return null;
    } catch (e) { return codeOf(e); }
}

let said = '';
function write(file, tmp, bytes, mode, o) {
    const fs = (o && o.fs) || fs0;
    let fd = null, made = false;
    try {
        // O_EXCL: only a file made here and now; a link, a pipe, a folder of that name is EEXIST and is not opened
        try { fd = fs.openSync(tmp, MAKE, mode); } catch (e) {
            if (codeOf(e) !== 'EEXIST' && codeOf(e) !== 'ELOOP') throw e;
            if (fs.lstatSync(tmp).isDirectory()) fs.rmdirSync(tmp); else fs.unlinkSync(tmp);        // (a folder with something in it stays: ENOTEMPTY)
            fd = fs.openSync(tmp, MAKE, mode);
        }
        made = true;
        fs.writeFileSync(fd, bytes);
        fs.fchmodSync(fd, mode);
        const f = fd;
        fd = null;
        fs.closeSync(f);
        fs.renameSync(tmp, file);                                                                    // takes the place of a link or a pipe; a folder: EISDIR
        return null;
    } catch (e) {
        said = String((e && e.message) || e);
        if (fd !== null) try { fs.closeSync(fd); } catch (x) { /* failing already */ }
        if (made) try { fs.unlinkSync(tmp); } catch (x) { /* gone */ }
        return codeOf(e);
    }
}

/** Why a file of this stat is not read, or null. */
const refused = (st, max, uid) => (!st.isFile() ? 'notfile' : uid !== undefined && uid !== null && st.uid !== uid ? 'foreign' : st.size > max ? 'big' : null);

function read(file, max, o) {
    o = o || {};
    const no = (why) => ({ buf: null, why });
    let fd = null, fs = fs0;
    try {
        fs = o.fs || fs0;
        if (o.folder && !fs.lstatSync(path.dirname(file)).isDirectory()) return no('link');
        fd = fs.openSync(file, READ);
        const st = fs.fstatSync(fd), why = refused(st, max, o.uid);
        if (why) return no(why);
        const b = Buffer.alloc(st.size);
        let at = 0;
        while (at < b.length) { const n = fs.readSync(fd, b, at, b.length - at, at); if (!n) break; at += n; }
        return { buf: b.slice(0, at), why: null };
    } catch (e) { return no(whyOf(e)); } finally { if (fd !== null) try { fs.closeSync(fd); } catch (e) { /* closed */ } }
}

function readLater(file, max, cb, o) {
    const fs = fs0;
    let fd = null, over = false;
    const end = (why, buf) => {
        if (over) return;
        over = true;
        if (fd !== null) try { fs.close(fd, () => {}); } catch (e) { /* closed */ }
        cb({ buf: buf || null, why });
    };
    const guard = (fn) => (err, v) => { if (err) { end(whyOf(err)); return; } try { fn(v); } catch (e) { end(whyOf(e)); } };
    const begin = () => fs.open(file, READ, guard((f) => {
        fd = f;
        fs.fstat(fd, guard((st) => {
            const why = refused(st, max);
            if (why) { end(why); return; }
            const b = Buffer.alloc(st.size);
            let at = 0;
            const step = () => {
                if (at >= b.length) { end(null, b); return; }
                fs.read(fd, b, at, b.length - at, at, guard((n) => { if (!n) { end(null, b.slice(0, at)); return; } at += n; step(); }));
            };
            step();
        }));
    }));
    try {
        if (o && o.folder) fs.lstat(path.dirname(file), guard((st) => { if (st.isDirectory()) begin(); else end('link'); })); else begin();
    } catch (e) { end(whyOf(e)); }
}

const parse = (b) => { try { return b ? JSON.parse(b.toString('utf8')) : null; } catch (e) { return null; } };

const mono = () => { const t = process.hrtime(); return t[0] * 1000 + t[1] / 1e6; };
class Skips {
    constructor(say) { this.say = say; this.n = 0; this.total = 0; this.at = null; this.open = false; }
    _say(code, n) { try { this.say(code, n); } catch (e) { /* a log never stops anything */ } }
    did(code) {
        if (code) {
            this.n++; this.total++;
            if (!this.open && (this.at === null || mono() - this.at >= SAY_MS)) { this.open = true; this.at = mono(); this._say(code, 0); }
            return false;
        }
        if (this.open) { this.open = false; this._say(null, this.n); }
        this.n = 0;
        return true;
    }
}

module.exports = { folder, write, text: () => said, read, readLater, parse, Skips };
