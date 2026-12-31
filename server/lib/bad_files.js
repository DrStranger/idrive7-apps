'use strict';
/**
 * bad_files.js - the copies that are kept of a file that broke: <name>.json.bad, and .bad2, .bad3, ... beside it. Such a copy may be all there is of what was in the
 * file, so none goes by itself, by no clock and with nothing else: «Данные» names each with its day and has a button that deletes it (keep_web.js). What the owner deletes
 * is taken out of it as far as that can be told.
 *
 *   await Bad.drop(dir, name)            every copy of dir/<name> (name: 'me.json') goes. -> how many went. Rejects when one stays
 *   await Bad.blank(dir, name, key, values)      the objects with "<key>": one of these values go out of every copy: blanks in their place, so that the rest,
 *                                        which may be nowhere else, can still be mended. A copy in which such an object cannot be told is left as it is: with it
 *                                        all the others would go. -> how many were changed. Rejects when one cannot be read or written now
 *   await Bad.list(dir, names)           -> [paths] of the copies of these files
 *   Bad.since(st)                        since when it has been a copy, by its lstat
 *
 * Plain files only, never through a link. Nothing here logs.
 */
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const IO = require('./report_io');

const BAD_RE = /^([A-Za-z0-9._-]{1,80}\.json)\.bad\d{0,3}$/;
const READ_MAX = 64 * 1024 * 1024;

async function list(dir, names) {
    return (await IO.listFiles(dir, BAD_RE)).filter((f) => names.indexOf(BAD_RE.exec(f)[1]) >= 0).map((f) => path.join(dir, f));
}

async function unlink(file) {
    try { await fsp.unlink(file); return 1; } catch (e) { if (e.code === 'ENOENT') return 0; throw e; }
}

async function drop(dir, name) {
    let n = 0;
    for (const f of await list(dir, [name])) n += await unlink(f);
    return n;
}

/** The innermost object around the byte `at` of a JSON text that may break off: [from, to), or null. */
function around(b, at) {
    const open = [];
    let str = false;
    for (let i = 0; i < b.length; i++) {
        const c = b[i];
        if (str) { if (c === 0x5c) i++; else if (c === 0x22) str = false; continue; }
        if (c === 0x22) str = true;
        else if (c === 0x7b) { if (i < at) open.push(i); else open.push(-1); } else if (c === 0x7d) {
            if (!open.length) return null;
            const from = open.pop();
            if (from >= 0 && i > at) return [from, i + 1];
        }
        if (i >= at && !open.some((x) => x >= 0)) return null;
    }
    const from = open.filter((x) => x >= 0).pop();
    return from === undefined ? null : [from, b.length];
}

/** The objects of these values out of b, in place. -> 'none' (there was none), 'done', or 'lost' (one could not be told from the rest) */
function wipe(b, name, values) {
    let did = 'none';
    for (const v of values) {
        const key = Buffer.from(JSON.stringify(name) + ':' + JSON.stringify(v));
        for (let at = b.indexOf(key); at >= 0; at = b.indexOf(key, at)) {
            const next = b[at + key.length];
            if (typeof v === 'number' && next >= 0x30 && next <= 0x39) { at += key.length; continue; }          // (12 is not 123)
            const r = around(b, at);
            // (the outermost object is no object of a list: the text is broken before the place)
            if (!r || r[0] === 0) return 'lost';
            b.fill(0x20, r[0], r[1]);
            did = 'done';
        }
    }
    return did;
}

async function blank(dir, name, key, values) {
    let n = 0;
    for (const f of await list(dir, [name])) {
        const r = await IO.readFileEx(f, READ_MAX);
        if (r.why === 'missing') continue;
        if (r.why) throw Object.assign(new Error('broken copy: ' + r.why), { code: r.why });
        const did = wipe(r.buf, key, values);
        if (did !== 'done') continue;
        n++;
        const fh = await fsp.open(f, fs.constants.O_RDWR | (fs.constants.O_NOFOLLOW || 0));       // (as long as it was, in its place)
        try { await fh.write(r.buf, 0, r.buf.length, 0); await fh.sync(); } finally { await fh.close(); }
    }
    return n;
}

/** Since when it has been a copy: a rename changes the inode's time and not the file's. */
const since = (st) => Math.max(st.mtimeMs, st.ctimeMs);

module.exports = { drop, blank, list, since };
