'use strict';
/**
 * faults_pack.js - the private pack: the texts of BMW's list for the very units of one car, so that the app Faults has them without waiting for the
 * internet. The owner's server makes it out of his own files (server/lib/dtc_texts.js), Cat Clusters carries it (faults_job.js), Faults keeps it
 * (apps/cat_faults/kept_pack.js). The three know its form from here. No text of BMW's is in the repository, a package, a fixture or a log.
 *
 *   'CCFPACK1', the length of the head (uint32, little endian), the head (JSON), then the parts one after another to the end of the file.
 *   The head: { v: 1, tag, sum, units: [[address, type, n, len, size]] }: tag: which pack this is (16 hex digits); sum: the SHA-256 of the
 *   tag and the units as they stand there, and of all the parts;
 *   of each unit how many texts it has, how long its part is, and how long that is unpacked. A part: deflate, raw, a JSON object { '<CODE>': '<text>' }.
 *
 *   part(texts) -> Promise({ n, size, bytes })  join(tag, [{ unit, type, part }]) -> Buffer       (the server)
 *   head(bytes) -> { tag, units: [{ unit, type, n, at, len, size }], length } | null              of the first bytes of a file (HEAD_MAX of them are enough)
 *   whole(bytes) -> head() of a pack that is complete and has its sum, or null
 *   unpack(bytes, unit) -> Promise(the object | null)                                             never more than `size` says, whatever is in the bytes
 *   textOf(texts, code) -> a plain line, or null
 *
 * Whatever does not fit is no pack. Plain Node 8 (the car's 8.16.2); core modules only.
 */
const crypto = require('crypto');
const zlib = require('zlib');

const MAGIC = 'CCFPACK1', FRONT = MAGIC.length + 4;
const MAX_UNITS = 64, HEAD_MAX = 16384, MAX = 3 * 1024 * 1024;            // of the whole file, in bytes
const PART_MAX = 512 * 1024, SIZE_MAX = 2 * 1024 * 1024, TEXTS_MAX = 20000, TEXT_MAX = 300;
const HEX6 = /^[0-9A-F]{6}$/, TAG = /^[0-9a-f]{16}$/, SUM = /^[0-9a-f]{64}$/;

const plain = (o) => !!o && typeof o === 'object' && !Array.isArray(o);
const int = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const sumOf = (tag, units, body) => crypto.createHash('sha256').update(JSON.stringify([tag, units])).update(body).digest('hex');

function part(texts) {
    const b = Buffer.from(JSON.stringify(texts), 'utf8');
    return new Promise((done, no) => zlib.deflateRaw(b, { level: 9 }, (e, bytes) => (e ? no(e) : done({ n: Object.keys(texts).length, size: b.length, bytes }))));
}
/** null: too large a part, or too many units, for a pack. */
function join(tag, list) {
    const units = list.map((x) => [x.unit, x.type, x.part.n, x.part.bytes.length, x.part.size]), body = Buffer.concat(list.map((x) => x.part.bytes));
    const h = Buffer.from(JSON.stringify({ v: 1, tag, sum: sumOf(tag, units, body), units }), 'utf8'), front = Buffer.alloc(FRONT);
    front.write(MAGIC, 0, 'latin1');
    front.writeUInt32LE(h.length, MAGIC.length);
    const out = Buffer.concat([front, h, body]);
    return whole(out) ? out : null;
}

function headOf(b) {
    if (!Buffer.isBuffer(b) || b.length < FRONT || b.toString('latin1', 0, MAGIC.length) !== MAGIC) return null;
    const n = b.readUInt32LE(MAGIC.length);
    if (n < 2 || n > HEAD_MAX - FRONT || b.length < FRONT + n) return null;
    let h = null;
    try { h = JSON.parse(b.toString('utf8', FRONT, FRONT + n)); } catch (e) { return null; }
    if (!plain(h) || h.v !== 1 || typeof h.tag !== 'string' || !TAG.test(h.tag) || typeof h.sum !== 'string' || !SUM.test(h.sum) || !Array.isArray(h.units) || !h.units.length || h.units.length > MAX_UNITS) return null;
    const units = [], had = {};
    let at = FRONT + n;
    for (const u of h.units) {
        if (!Array.isArray(u) || u.length !== 5 || !int(u[0], 0, 255) || had[u[0]] || typeof u[1] !== 'string' || !HEX6.test(u[1]) || !int(u[2], 1, TEXTS_MAX) || !int(u[3], 2, PART_MAX) || !int(u[4], 2, SIZE_MAX)) return null;
        had[u[0]] = true;
        units.push({ unit: u[0], type: u[1], n: u[2], at, len: u[3], size: u[4] });
        at += u[3];
    }
    return at > MAX ? null : { tag: h.tag, sum: h.sum, units, said: h.units, from: FRONT + n, length: at };
}
const head = (b) => { const h = headOf(b); return h && { tag: h.tag, units: h.units, length: h.length }; };

function whole(b) {
    const h = headOf(b);
    return h && b.length === h.length && sumOf(h.tag, h.said, b.slice(h.from)) === h.sum ? head(b) : null;
}

/**
 * (Node 8's inflateRawSync has no limit of what comes out: so in pieces, and no further than `size`: 4 KiB in make 4 MiB out at most, thrown away
 * then. Closed only between two pieces: Node 8 falls over a stream that is closed out of its own `data`.)
 */
function unpack(b, u) {
    return new Promise((done) => {
        const z = zlib.createInflateRaw(), out = [], STEP = 4096;
        let n = 0, at = 0, over = false;
        const end = (v) => { if (over) return; over = true; try { z.close(); } catch (e) { /* closed */ } done(v); };
        z.on('error', () => end(null));
        const next = () => {
            if (over) return;
            if (n > u.size) { end(null); return; }
            const c = b.slice(at, at + STEP);
            at += STEP;
            if (c.length) z.write(c, next); else z.end();
        };
        z.on('data', (c) => { n += c.length; if (n <= u.size) out.push(c); });
        z.on('end', () => {
            let j = null;
            if (n === u.size) try { j = JSON.parse(Buffer.concat(out).toString('utf8')); } catch (e) { j = null; }
            end(plain(j) ? j : null);
        });
        next();
    });
}

const LINE = /^[^\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]+$/;
function textOf(texts, code) {
    const t = Object.prototype.hasOwnProperty.call(texts, code) ? texts[code] : null;
    return typeof t === 'string' && t.trim() && t.length <= TEXT_MAX && LINE.test(t) ? t : null;
}

module.exports = { part, join, head, whole, unpack, textOf, TAG, HEAD_MAX, MAX, MAX_UNITS, PART_MAX, SIZE_MAX, TEXT_MAX };
