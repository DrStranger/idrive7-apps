'use strict';
/**
 * exif.js - takes the place of the shot out of a picture (server/PAPERS.md "Privacy"). A photo sent to a bot as a photo comes without its
 * metadata; one sent as a file keeps them, and a phone writes there where it was taken. Claude does not get them, but the request holds them.
 *
 *   require('./exif').scrub(buf)       a JPEG, PNG or WebP, changed in place, its length kept -> false when nothing was
 *
 * JPEG: the GPS block of EXIF (its entries, their values, the entry that points to it), XMP and every other APP1, Photoshop's block (APP13),
 * and what follows the end of the picture (a phone puts a video there, or a second picture with metadata of its own). The orientation and the
 * rest of EXIF stay: Claude is to see the paper upright. An EXIF block that cannot be parsed is wiped whole.
 * PNG: eXIf and the texts (XMP, "Raw profile type"), WebP: EXIF and XMP: the whole chunk, under a name that every reader skips.
 * The picture itself is never touched. Never throws; the work is bounded by the length, whatever the offsets say.
 */
const SIZES = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8, 4];     // of a value by its TIFF type
const GPS = 0x8825, GPS_MAX = 64;                               // the standard has 32 fields

/** The GPS block out of a TIFF structure. -> false when it cannot be parsed */
function noGps(t) {
    const le = t.toString('latin1', 0, 4) === 'II*\0';
    if (!le && t.toString('latin1', 0, 4) !== 'MM\0*') return false;
    // past the end: throws, and is caught in jpeg()
    const u16 = (at) => (le ? t.readUInt16LE(at) : t.readUInt16BE(at)), u32 = (at) => (le ? t.readUInt32LE(at) : t.readUInt32BE(at));
    const ifd = u32(4), n = u16(ifd), end = ifd + 2 + 12 * n;
    if (end > t.length) return false;
    const at = Array.from({ length: n }, (v, i) => ifd + 2 + 12 * i).filter((e) => u16(e) === GPS);
    if (!at.length) return true;
    const gps = u32(at[0] + 8), k = u16(gps), wipe = [[gps, gps + 2 + 12 * k]];
    if (at.length > 1 || k > GPS_MAX || gps + 2 + 12 * k > t.length) return false;
    for (let e = gps + 2; e < gps + 2 + 12 * k; e += 12) {
        const size = (SIZES[u16(e + 2)] || Infinity) * u32(e + 4);
        if (size <= 4) continue;                                // it stands in the entry itself
        if (!(u32(e + 8) + size <= t.length)) return false;
        wipe.push([u32(e + 8), u32(e + 8) + size]);
    }
    wipe.forEach(([a, b]) => t.fill(0, a, b));
    // the entries after it move up, with the pointer to the next block: a list with one entry less, and still in order
    const last = Math.min(end + 4, t.length);
    t.copy(t, at[0], at[0] + 12, last);
    t.fill(0, last - 12, last);
    if (le) t.writeUInt16LE(n - 1, ifd); else t.writeUInt16BE(n - 1, ifd);
    return true;
}

function jpeg(b) {
    let any = false;
    const wipe = (from, to) => { any = any || to > from; b.fill(0, from, to); };
    for (let pos = 2; pos + 4 <= b.length && b[pos] === 0xff;) {
        const m = b[pos + 1];
        if (m === 0xff) { pos++; continue; }                    // a fill byte
        if (m === 0xd9) { wipe(pos + 2, b.length); break; }
        if (m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { pos += 2; continue; }
        const from = pos + 4, to = Math.min(b.length, pos + 2 + Math.max(2, b.readUInt16BE(pos + 2)));
        if (m === 0xe1) {
            let good = false;
            try { good = b.toString('latin1', from, Math.min(to, from + 5)) === 'Exif\0' && noGps(b.subarray(from + 6, to)); } catch (e) { good = false; }
            if (good) any = true; else wipe(from, to);
        } else if (m === 0xed) wipe(from, to);
        pos = to;
        // the picture itself, up to the next marker
        if (m === 0xda) while (pos + 1 < b.length && !(b[pos] === 0xff && b[pos + 1] !== 0 && !(b[pos + 1] >= 0xd0 && b[pos + 1] <= 0xd7))) pos++;
    }
    return any;
}

function crc32(b) {
    let c = -1;
    for (let i = 0; i < b.length; i++) { c ^= b[i]; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); }
    return (c ^ -1) >>> 0;
}

function png(b) {
    let any = false;
    for (let pos = 8; pos + 12 <= b.length;) {
        const to = pos + 8 + b.readUInt32BE(pos);               // the data's end; the CRC after it
        if (/^(eXIf|iTXt|tEXt|zTXt)$/.test(b.toString('latin1', pos + 4, pos + 8))) {
            any = true;
            b.fill(0, pos + 8, Math.min(to, b.length));
            b.write('noNe', pos + 4, 'latin1');                 // by its letters: not needed, private
            if (to + 4 <= b.length) b.writeUInt32BE(crc32(b.subarray(pos + 4, to)), to);
        }
        pos = to + 4;
    }
    return any;
}

function webp(b) {
    let any = false;
    for (let pos = 12; pos + 8 <= b.length;) {
        const name = b.toString('latin1', pos, pos + 4), size = b.readUInt32LE(pos + 4), to = pos + 8 + size;
        if (name === 'VP8X' && pos + 8 < b.length) b[pos + 8] &= ~0x0c;               // «has EXIF», «has XMP»
        if (name === 'EXIF' || name === 'XMP ') { any = true; b.fill(0, pos + 8, Math.min(to, b.length)); b.write('NONE', pos, 'latin1'); }
        pos = to + (size & 1);
    }
    return any;
}

function scrub(b) {
    const s = b.toString('latin1', 0, 12);
    return s.startsWith('\xff\xd8') ? jpeg(b) : s.startsWith('\x89PNG\r\n\x1a\n') ? png(b) : s.startsWith('RIFF') && s.endsWith('WEBP') ? webp(b) : false;
}

module.exports = { scrub };
