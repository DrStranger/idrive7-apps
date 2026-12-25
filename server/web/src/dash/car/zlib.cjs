'use strict';
/**
 * zlib.cjs - inflate for the kit's glyph sheets (kit/runtime/fonts.js), which carry their pixels deflated. The browser
 * has a stream for that, but only an asynchronous one, and the engine asks in the middle of drawing a turn. Written
 * from RFC 1950 and 1951: the three kinds of block, canonical Huffman codes read bit by bit through a table of counts.
 * Slow beside zlib's own and quick enough: a sheet is inflated once.
 */
const LEN = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LEN_X = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DIST = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DIST_X = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
const ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

/** Code lengths -> { count: codes of each length, symbol: symbols in the order of their codes }. */
function codes(lengths) {
    const count = new Uint16Array(16), at = new Uint16Array(16), symbol = new Uint16Array(lengths.length);
    lengths.forEach((l) => { count[l]++; });
    count[0] = 0;
    for (let i = 1; i < 16; i++) at[i] = at[i - 1] + count[i - 1];
    lengths.forEach((l, s) => { if (l) symbol[at[l]++] = s; });
    return { count, symbol };
}
let fixed = null;
function fixedCodes() {
    if (!fixed) {
        const l = [];
        for (let i = 0; i < 288; i++) l.push(i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8);
        fixed = { lit: codes(l), dist: codes(new Array(30).fill(5)) };
    }
    return fixed;
}

function inflateRaw(src, from) {
    let pos = from, bit = 0, nbits = 0, out = new Uint8Array(Math.max(1024, src.length * 8)), n = 0;
    const need = (more) => { if (n + more > out.length) { const b = new Uint8Array(Math.max(out.length * 2, n + more)); b.set(out.subarray(0, n)); out = b; } };
    const bits = (k) => {
        while (nbits < k) { if (pos >= src.length) throw new Error('inflate: cut short'); bit |= src[pos++] << nbits; nbits += 8; }
        const v = bit & ((1 << k) - 1);
        bit >>>= k; nbits -= k;
        return v;
    };
    const read = (h) => {
        let code = 0, first = 0, index = 0;
        for (let len = 1; len < 16; len++) {
            code |= bits(1);
            const c = h.count[len];
            if (code - first < c) return h.symbol[index + code - first];
            index += c; first = (first + c) << 1; code <<= 1;
        }
        throw new Error('inflate: bad code');
    };
    for (let last = 0; !last;) {
        last = bits(1);
        const kind = bits(2);
        if (kind === 0) {
            bit = 0; nbits = 0;
            const len = src[pos] | (src[pos + 1] << 8);
            pos += 4;
            if (pos + len > src.length) throw new Error('inflate: cut short');
            need(len); out.set(src.subarray(pos, pos + len), n); n += len; pos += len;
            continue;
        }
        if (kind === 3) throw new Error('inflate: bad block');
        let lit, dist;
        if (kind === 1) { const f = fixedCodes(); lit = f.lit; dist = f.dist; } else {
            const nl = bits(5) + 257, nd = bits(5) + 1, nc = bits(4) + 4, cl = new Array(19).fill(0), all = [];
            for (let i = 0; i < nc; i++) cl[ORDER[i]] = bits(3);
            const h = codes(cl);
            while (all.length < nl + nd) {
                const s = read(h);
                if (s < 16) all.push(s);
                else {
                    const v = s === 16 ? all[all.length - 1] : 0;
                    for (let k = s === 16 ? 3 + bits(2) : s === 17 ? 3 + bits(3) : 11 + bits(7); k > 0; k--) all.push(v);
                }
            }
            lit = codes(all.slice(0, nl)); dist = codes(all.slice(nl, nl + nd));
        }
        for (;;) {
            const s = read(lit);
            if (s < 256) { need(1); out[n++] = s; continue; }
            if (s === 256) break;
            const len = LEN[s - 257] + bits(LEN_X[s - 257]), d = read(dist), back = DIST[d] + bits(DIST_X[d]);
            if (!(back <= n)) throw new Error('inflate: bad distance');
            need(len);
            for (let k = 0; k < len; k++, n++) out[n] = out[n - back];
        }
    }
    return out.slice(0, n);
}

module.exports = { inflateRaw, inflateSync: (b) => inflateRaw(b, 2) };
