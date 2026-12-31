'use strict';
/**
 * preview_px.js - a theme's picture out of its file (<target>/previews/<layout>.json, tools/previews.py), for previews.js, simple_pics.js, the bench and
 * the checks. Nothing of the kit in it. Plain Node 8 (the car's 8.16.2).
 */
const zlib = require('zlib');

/**
 * The RGBA rows of a picture { w, h, c, z }, opaque, or null when it is not whole. c: its colours, base64 of r, g, b each; z: base64 of the deflated
 * number of each pixel's colour, a byte a pixel; with more than 256 colours the high bytes of all pixels come first, then the low ones. Every colour is
 * kept as it was: this is only the shorter way to write it down (0.47.0: 0.37 MB less in the package than deflated RGBA).
 */
function pixels(p) {
    const n = p.w * p.h, c = Buffer.from(p.c, 'base64'), m = c.length / 3, wide = m > 256;
    // one piece as long as the picture: nothing to put together
    const q = zlib.inflateSync(Buffer.from(p.z, 'base64'), { chunkSize: n * (wide ? 2 : 1) + 64 });
    if (!(n > 0) || q.length !== n * (wide ? 2 : 1)) return null;
    const px = Buffer.from(new ArrayBuffer(n * 4)), out = new Uint32Array(px.buffer), pal = Buffer.from(new ArrayBuffer(m * 4)), of = new Uint32Array(pal.buffer), low = wide ? n : 0;
    for (let i = 0; i < m; i++) { pal[i * 4] = c[i * 3]; pal[i * 4 + 1] = c[i * 3 + 1]; pal[i * 4 + 2] = c[i * 3 + 2]; pal[i * 4 + 3] = 255; }
    for (let i = 0; i < n; i++) { const k = wide ? q[i] << 8 | q[low + i] : q[i]; if (k >= m) return null; out[i] = of[k]; }
    return px;
}

module.exports = pixels;
