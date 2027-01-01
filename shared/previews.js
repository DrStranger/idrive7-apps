'use strict';
/**
 * previews.js - the theme pictures the settings page shows (page.js). Made on the bench by
 * tools/previews.py into <target>/previews/<layout>.json (panel/ for the cluster: { big, small }; hud/ for the HUD:
 * { big, small, full }: w, h, z = base64 of the deflated RGBA rows), packed with the rest of that folder by the
 * build. The two folders have pictures of the same name (track, sport...) of different layouts, so a picture is
 * asked for with its target. Each one is inflated on first use and handed to
 * the kit as a pixel image (record.js setImage): the renderer gets it once as a pixmap (renderd.js).
 *
 * The pictures have English words. <layout>.ru.json (0.46.0) is the same picture with Russian ones, for the labels' setting at Russian
 * (hud_words.js): { big, small[, full]: { w, h, m, c } }, m = a bit a pixel (lowest first) that is set where the pixel is another one, c = those
 * pixels' RGB in turn, both deflated: only the words differ, so it takes little room.
 */
const zlib = require('zlib');
const hudData = require('./hud_data');
const rec = require('./kit/record');

const BASE = 0x48500000;            // our image ids ('HP' + n): clear of the kit's own; one count for both targets
const cache = Object.create(null);
let next = 0;

/** The English picture's bytes with the other pixels of <name>.ru.json; as they are when there is no such file, or it is another picture's. */
function inRussian(px, dir, name, size) {
    const p = (hudData.of(dir).json('previews/' + name + '.ru.json') || {})[size];
    if (!p || !p.m || !p.c) return px;
    const m = zlib.inflateSync(Buffer.from(p.m, 'base64')), c = zlib.inflateSync(Buffer.from(p.c, 'base64')), n = px.length / 4;
    if (p.w * p.h !== n || m.length !== Math.ceil(n / 8)) return px;
    for (let i = 0, at = 0; i < n; i++) if (m[i >> 3] & (1 << (i & 7))) { px[i * 4] = c[at++]; px[i * 4 + 1] = c[at++]; px[i * 4 + 2] = c[at++]; }
    return px;
}

/** { id, w, h } of `target`'s ('panel' or 'hud') layout `name`'s picture ('big', 'small', 'full'), or null when there is none; labels: 'ru' for Russian words. */
function get(name, size, target, labels) {
    const dir = hudData.dirOf(target);
    const key = dir + ':' + name + ':' + size + (labels === 'ru' ? ':ru' : '');
    if (cache[key] !== undefined) return cache[key];
    let out = null;
    try {
        const p = (hudData.of(dir).json('previews/' + name + '.json') || {})[size];
        if (p && p.z) {
            const px = zlib.inflateSync(Buffer.from(p.z, 'base64'));
            if (px.length === p.w * p.h * 4) {
                const id = BASE + next++;
                rec.setImage(id, p.w, p.h, labels === 'ru' ? inRussian(px, dir, name, size) : px);
                out = { id, w: p.w, h: p.h };
            }
        }
    } catch (e) { out = null; }
    cache[key] = out;
    return out;
}

module.exports = { get };
