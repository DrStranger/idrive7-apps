'use strict';
/**
 * bad_files.js - the copies that are kept of a file that broke: <name>.json.bad, and .bad2, .bad3, ... beside it. Such a copy is for somebody who wants to mend
 * the file by hand. What the owner deletes must not live on in it, and one with papers or words in it is not kept for ever.
 *
 *   await Bad.drop(dir, name)            every copy of dir/<name> (name: 'me.json') goes. -> how many went. Rejects when one stays
 *   await Bad.blank(dir, name, key, values, stay)      the objects with "<key>": one of these values go out of every copy: blanks in their place, so that the rest,
 *                                        which may be nowhere else, can still be mended. A copy in which such an object cannot be told goes whole (stay: it is
 *                                        left as it is). -> how many were changed or went. Rejects when one cannot be read or written now
 *   await Bad.old(dir, names, now)       the copies of these files that are KEEP_MS old go. -> how many went. Never rejects
 *
 * Plain files only, never through a link. Nothing here logs.
 */
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const IO = require('./report_io');

const KEEP_MS = 60 * 86400000;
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

async function blank(dir, name, key, values, stay) {
    let n = 0;
    for (const f of await list(dir, [name])) {
        const r = await IO.readFileEx(f, READ_MAX);
        if (r.why === 'missing') continue;
        if (r.why) throw Object.assign(new Error('broken copy: ' + r.why), { code: r.why });
        const did = wipe(r.buf, key, values);
        if (did === 'none') continue;
        n++;
        if (did === 'lost') { if (!stay) await unlink(f); continue; }
        const fh = await fsp.open(f, fs.constants.O_RDWR | (fs.constants.O_NOFOLLOW || 0));       // (as long as it was, in its place)
        try { await fh.write(r.buf, 0, r.buf.length, 0); await fh.sync(); } finally { await fh.close(); }
    }
    return n;
}

/** Since when it has been a copy: a rename changes the inode's time and not the file's, so the later of the two; one ahead of the clock says nothing. */
const since = (st, now) => Math.max(st.mtimeMs, st.ctimeMs <= now ? st.ctimeMs : 0);

async function old(dir, names, now) {
    let n = 0;
    for (const f of await list(dir, names).catch(() => [])) {
        try { if (now - since(await fsp.lstat(f), now) > KEEP_MS) n += await unlink(f); } catch (e) { /* the next look */ }
    }
    return n;
}

module.exports = { drop, blank, old, KEEP_MS };
