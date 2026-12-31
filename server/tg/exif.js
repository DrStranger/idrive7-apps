'use strict';
/**
 * exif.js - takes the place of the shot out of a picture (server/PAPERS.md "Privacy"). A photo sent to a bot as a photo comes without its
 * metadata; one sent as a file keeps them, and a phone writes there where it was taken. Claude does not get them, but the request holds them.
 *
 *   require('./exif').scrub(buf)       a JPEG, PNG or WebP, changed in place, its length kept -> false when nothing was
 *
 * What is known stays, everything else goes: a phone finds ever new corners for the place (a second block, the maker's own, content credentials).
 * JPEG: the picture's own segments, the plain head (JFIF, Adobe), the colour profile, and of EXIF the fields of KEEP: the orientation (Claude is to
 * see the paper upright), the camera, the time, the exposure. Every other segment, comment and field is wiped, and so is what follows the end of the
 * picture (a phone puts a video there, or a second picture with metadata of its own). An EXIF block that cannot be parsed is wiped whole.
 * PNG and WebP: the chunks that draw the picture. The others are wiped, under a name that every reader skips.
 * The picture itself is never touched. Never throws; the work is bounded by the length, whatever the offsets say.
 */
const SIZES = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8, 4];     // of a value by its TIFF type
const EXIF = 0x8769, VALUE_MAX = 64;                            // the pointer to the Exif block; no field below needs a longer value
const KEEP = [
    // IFD0: camera, orientation, resolution, time
    new Set([0x010f, 0x0110, 0x0112, 0x011a, 0x011b, 0x0128, 0x0132, 0x0213, EXIF]),
    // the Exif block: exposure, time (without the zone), flash, focal length, colour space, size
    new Set([0x829a, 0x829d, 0x8822, 0x8827, 0x9000, 0x9003, 0x9004, 0x9101, 0x9201, 0x9202, 0x9203, 0x9204, 0x9205, 0x9207, 0x9208, 0x9209, 0x920a,
        0xa000, 0xa001, 0xa002, 0xa003, 0xa402, 0xa403, 0xa405, 0xa406])
];

/** A TIFF structure with the fields of KEEP alone, where they were, and zeros. Throws or -> null when it cannot be parsed */
function known(t) {
    const le = t.toString('latin1', 0, 4) === 'II*\0';
    if (!le && t.toString('latin1', 0, 4) !== 'MM\0*') return null;
    // past the end: throws, and is caught in jpeg()
    const u16 = (at) => (le ? t.readUInt16LE(at) : t.readUInt16BE(at)), u32 = (at) => (le ? t.readUInt32LE(at) : t.readUInt32BE(at));
    const out = Buffer.alloc(t.length), taken = [[0, 8]];
    const take = (from, to) => {                                // a range that lies on another one: refused
        if (to > t.length || taken.some(([a, b]) => from < b && to > a)) return false;
        taken.push([from, to]);
        return true;
    };
    t.copy(out, 0, 0, 8);
    const block = (ifd, no) => {
        const n = u16(ifd), seen = new Set(), list = [];
        if (!take(ifd, ifd + 2 + 12 * n)) return false;
        for (let e = ifd + 2; e < ifd + 2 + 12 * n; e += 12) {
            const tag = u16(e), size = (SIZES[u16(e + 2)] || Infinity) * u32(e + 4);
            if (!KEEP[no].has(tag) || seen.has(tag)) continue;
            seen.add(tag);
            if (tag === EXIF) {
                let good = false;
                try { good = block(u32(e + 8), 1); } catch (x) { good = false; }
                if (!good) continue;
            } else if (!(size <= VALUE_MAX)) continue;
            else if (size > 4) { const at = u32(e + 8); if (!take(at, at + size)) continue; t.copy(out, at, at, at + size); }
            list.push(e);
        }
        if (le) out.writeUInt16LE(list.length, ifd); else out.writeUInt16BE(list.length, ifd);
        list.forEach((e, i) => t.copy(out, ifd + 2 + 12 * i, e, e + 12));      // still in order; no next block: zeros
        return true;
    };
    return block(u32(4), 0) ? out : null;
}

function jpeg(b) {
    let any = false;
    const wipe = (from, to) => { any = any || to > from; b.fill(0, from, to); };
    const starts = (from, to, s) => b.toString('latin1', from, Math.min(to, from + s.length)) === s;
    for (let pos = 2; pos + 4 <= b.length;) {
        // a reader skips what stands between two segments, and so do we
        if (b[pos] !== 0xff) { any = true; b[pos++] = 0; continue; }
        const m = b[pos + 1];
        if (m === 0xff) { pos++; continue; }                    // a fill byte
        if (m === 0xd9) { wipe(pos + 2, b.length); break; }
        if (m <= 0x01 || (m >= 0xd0 && m <= 0xd8)) { pos += 2; continue; }
        const from = pos + 4, end = pos + 2 + Math.max(2, b.readUInt16BE(pos + 2)), to = Math.min(b.length, end);
        if (m === 0xe1) {
            let out = null;
            try { out = end <= b.length && starts(from, to, 'Exif\0') ? known(b.subarray(from + 6, to)) : null; } catch (e) { out = null; }
            if (!out) wipe(from, to);
            else if (!out.equals(b.subarray(from + 6, to))) { any = true; out.copy(b, from + 6); }
        } else if (m === 0xe0 && starts(from, to, 'JFIF\0')) { if (to > from + 14) wipe(from + 14, to); }        // (a small picture of its own)
        else if (m === 0xee && starts(from, to, 'Adobe')) { if (to > from + 12) wipe(from + 12, to); }
        else if (!((m >= 0xc0 && m <= 0xcf) || (m >= 0xda && m <= 0xdf) || (m === 0xe2 && starts(from, to, 'ICC_PROFILE\0')))) wipe(from, to);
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
        const name = b.toString('latin1', pos + 4, pos + 8);
        if (name === 'IEND') { if (to + 4 < b.length) { any = true; b.fill(0, to + 4); } break; }
        if (!/^(IHDR|PLTE|IDAT|tRNS|gAMA|cHRM|sRGB|iCCP|cICP|sBIT|pHYs|bKGD)$/.test(name)) {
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
    const riff = 8 + b.readUInt32LE(4);
    let any = false;
    if (riff > 12 && riff < b.length) { any = true; b.fill(0, riff); }
    for (let pos = 12; pos + 8 <= b.length && !(riff > 12 && pos >= riff);) {
        const name = b.toString('latin1', pos, pos + 4), size = b.readUInt32LE(pos + 4), to = pos + 8 + size;
        if (name === 'VP8X' && pos + 8 < b.length) b[pos + 8] &= ~0x0c;               // «has EXIF», «has XMP»
        if (!/^(VP8X|VP8 |VP8L|ALPH|ICCP|ANIM|ANMF)$/.test(name)) { any = true; b.fill(0, pos + 8, Math.min(to, b.length)); b.write('NONE', pos, 'latin1'); }
        pos = to + (size & 1);
    }
    return any;
}

function scrub(b) {
    const s = b.toString('latin1', 0, 12);
    return s.startsWith('\xff\xd8') ? jpeg(b) : s.startsWith('\x89PNG\r\n\x1a\n') ? png(b) : s.startsWith('RIFF') && s.endsWith('WEBP') ? webp(b) : false;
}

module.exports = { scrub };
