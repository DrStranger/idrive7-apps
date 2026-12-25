'use strict';
/**
 * files.js - small JSON files, written so that a power cut leaves either the old one or the new one: a temporary file
 * beside it, fsync, rename, fsync of the folder. And read as something anybody may have written: a regular file, no
 * link, not bigger than expected.
 */
const fs = require('fs');
const path = require('path');

/** Write bytes to file; throws when it did not get to the disk. mode: 0600 unless given. */
function writeSafe(file, text, mode) {
    const tmp = file + '.tmp', body = Buffer.isBuffer(text) ? text : Buffer.from(text, 'utf8');
    try { fs.unlinkSync(tmp); } catch (e) { /* none there */ }
    const fd = fs.openSync(tmp, 'wx', mode || 0o600);
    try {
        let at = 0;
        while (at < body.length) at += fs.writeSync(fd, body, at, body.length - at);
        if (mode) fs.fchmodSync(fd, mode);                      // whatever the process's umask is
        fs.fsyncSync(fd);
    } catch (e) {
        fs.closeSync(fd);
        try { fs.unlinkSync(tmp); } catch (x) { /* gone */ }
        throw e;
    }
    fs.closeSync(fd);
    fs.renameSync(tmp, file);
    try { const d = fs.openSync(path.dirname(file), 'r'); try { fs.fsyncSync(d); } finally { fs.closeSync(d); } } catch (e) { /* a file system without it */ }
}

/** The JSON in file, or null: not there, not a plain file, a link, over max bytes, not JSON. owner: only that uid's. */
function readJson(file, max, owner) {
    let fd = null;
    try {
        fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0) | (fs.constants.O_NONBLOCK || 0));
        const st = fs.fstatSync(fd);
        if (!st.isFile() || st.size < 2 || st.size > max || (owner !== undefined && st.uid !== owner)) return null;
        const b = Buffer.alloc(st.size);
        let at = 0;
        while (at < b.length) { const n = fs.readSync(fd, b, at, b.length - at, at); if (!n) break; at += n; }
        return JSON.parse(b.slice(0, at).toString('utf8'));
    } catch (e) { return null; } finally { if (fd !== null) try { fs.closeSync(fd); } catch (e) { /* closed */ } }
}

module.exports = { writeSafe, readJson };
