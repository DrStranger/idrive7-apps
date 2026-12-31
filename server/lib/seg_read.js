'use strict';
/**
 * seg_read.js - a stored segment read piece by piece, for the downloads of a trip (trips.js writeCsv, writeGpx): some 32 KiB of its text and their rows are in
 * memory at a time, whatever it weighs. A minute may unpack to 16 MiB, and its rows then take ten times as much: two of them ended the server.
 *
 *   await pieces(src, max, each)      src: a readable of its .csv.gz, or its bytes; max: the most that it may unpack to
 *                                     each(p): { meta, cols, rows } as rec_format.js parseSegment gives them, row after row; it is that very function that checks each
 *                                     piece. A promise that it gives is waited for, false ends it. It must not be an async function: whoever waits for a slow reader
 *                                     with the rows in his hands keeps them in memory, and twenty of them the server's whole heap.
 *                                     -> false: ended by each(). Rejects with .code 'bad_segment' where the whole one would be refused, or with what the stream says
 *   await whole(src, max)                           -> true: every piece of it is good; false: it is none, or damaged. Rejects when the disk cannot be read now
 */
const zlib = require('zlib');
const { Readable } = require('stream');
const { pipeline } = require('stream');
const F = require('./format');

const CHUNK = 32768;
const bad = () => Object.assign(new Error('not a segment'), { code: 'bad_segment' });

function* cut(buf) { for (let i = 0; i < buf.length; i += CHUNK) yield buf.subarray(i, i + CHUNK); }

async function pieces(src, max, each) {
    const unzip = zlib.createGunzip({ chunkSize: CHUNK });
    pipeline(Buffer.isBuffer(src) ? Readable.from(cut(src)) : src, unzip, () => {});         // (what goes wrong comes out of `unzip` below)
    let total = 0, count = 0, head = null, last = '', rest = [], held = 0;
    /** Whole lines. The last row of the piece before goes along: a time that cannot be read is the one of the row above it. */
    function rowsOf(b) {
        let from = 0;
        if (head === null) {
            const nl = b.indexOf(10, b.indexOf(10) + 1);
            if (nl < 0) throw bad();
            from = nl + 1;
            head = b.toString('utf8', 0, from);
            if (from === b.length) return null;
        }
        const p = F.parseSegment(head + last + b.toString('utf8', from), { maxBytes: 4 * max });
        if (!p.ok) throw bad();
        if (last) p.rows.shift();
        count += p.rows.length;
        if (count > F.DEFAULTS.maxRows) throw bad();
        last = p.rows[p.rows.length - 1].join(',') + '\n';
        return p;
    }
    const give = (b) => { const p = rowsOf(b); return p ? each(p) : undefined; };
    for await (const b of unzip) {
        total += b.length;
        if (total > max) throw bad();
        const nl = b.lastIndexOf(10);
        // (of the first piece the two lines that say what it is have to be there)
        const enough = nl >= 0 && (head !== null || Buffer.concat(rest.concat(b)).filter((c) => c === 10).length > 1);
        if (!enough) {
            rest.push(b);
            held += b.length;
            if (held > 8 * (F.DEFAULTS.maxLine + CHUNK)) throw bad();
            continue;
        }
        const wait = give(Buffer.concat(rest.concat(b.subarray(0, nl + 1))));
        rest = nl + 1 < b.length ? [Buffer.from(b.subarray(nl + 1))] : [];
        held = b.length - nl - 1;
        if (wait === false || (wait && (await wait) === false)) return false;
    }
    if (held) { const wait = give(Buffer.concat(rest)); if (wait === false || (wait && (await wait) === false)) return false; }
    if (!count) throw bad();
    return true;
}

async function whole(src, max) {
    try { await pieces(src, max, () => undefined); } catch (e) {
        if (/^E[A-Z]/.test(String(e && e.code)) && !/^(ERR_|ENOENT$)/.test(e.code)) throw e;
        return false;
    }
    return true;
}

module.exports = { pieces, whole };
