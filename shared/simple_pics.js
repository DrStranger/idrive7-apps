'use strict';
/**
 * simple_pics.js - the pictures of the simple page (page_simple.js, 0.47.0), held only while the page shows them: the ones the app has already
 * (panel/previews, hud/previews; previews.js tells of them), and where one of them is not what the driver has (the themes' words in Russian, Track
 * with the map in it, the colour of SPORT), the parts that differ (panel/simple, hud/simple; tools/previews.py simple). The renderer has no word for
 * dropping a picture, so a few fixed ids are used again and again: one for the large picture, one for each small one.
 *
 *   const pics = new Pics(kick);                             // kick(): draw again (a large picture came)
 *   pics.small(target, names, o) -> { id, w, h, exact }      // names: 'previews/track', 'simple/track.ru': the first that exists; null: none
 *       o: { glass: black is see-through (a HUD on the road), fit: [w, h] the box in pixels of the screen: drawn down to it here, every pixel counted
 *       (exact: true), as the canvas only leaves pixels out }
 *   pics.big(target, names, o)   -> { id, w, h }             // the small one while the controller turns: the large one after REST_MS on one row
 *   pics.drop()                                              // the view is left or hidden: no timer, no pixels held
 * Plain Node 8 (the car's 8.16.2).
 */
const hudData = require('./hud_data');
const rec = require('./kit/record');
const pixels = require('./preview_px');

const BIG = 0x48600000, SMALL = 0x48600001;              // clear of previews.js's ids (0x485.....)
const REST_MS = 150, NOTHING = Buffer.alloc(4);

/**
 * File `name`'s picture of that size: { w, h, px }; null: none. Written as preview_px.js reads it; a simple/ one is laid over the one it names in `over`:
 * where it has the colour 0, 0, 1 the one under it shows. previews/<layout>.ru (0.46.0) is the picture without .ru with Russian words in it. The
 * file's text (100 KB) is not kept.
 */
function read(dir, name, size) {
    const all = hudData.of(dir).has(name + '.json') ? hudData.of(dir).json(name + '.json', true) : null, p = all && all[size];
    if (p && p.m) { const q = read(dir, name.replace(/\.ru$/, ''), size); return q && pixels.lay(q.px, p) ? q : null; }
    if (!p || !p.z) return null;
    const px = pixels(p);
    if (!px || !all.over) return px && { w: p.w, h: p.h, px };
    const under = read(dir, all.over, size) || (size === 'small' ? read(dir, all.over.replace(/^simple\/(.*)\.ru$/, 'previews/$1'), size) : null);
    if (!under || under.w !== p.w || under.h !== p.h) return null;
    // both start at 0 of a buffer of their own (preview_px.js): four bytes at once
    const a = new Uint32Array(px.buffer), b = new Uint32Array(under.px.buffer), stays = new Uint32Array(Uint8Array.of(0, 0, 1, 255).buffer)[0];
    for (let i = 0; i < a.length; i++) if (a[i] === stays) a[i] = b[i];
    return { w: p.w, h: p.h, px };
}
/** Down to w x h, each pixel the mean of what it covers. */
function shrink(q, w, h) {
    const out = Buffer.alloc(w * h * 4), kx = q.w / w, ky = q.h / h, a = q.px;
    for (let y = 0; y < h; y++) {
        const y0 = y * ky, y1 = Math.min(q.h, y0 + ky);
        for (let x = 0; x < w; x++) {
            const x0 = x * kx, x1 = Math.min(q.w, x0 + kx);
            let r = 0, g = 0, b = 0, s = 0;
            for (let j = Math.floor(y0); j < y1; j++) {
                const v = Math.min(j + 1, y1) - Math.max(j, y0);
                for (let i = Math.floor(x0); i < x1; i++) { const m = v * (Math.min(i + 1, x1) - Math.max(i, x0)), k = (j * q.w + i) * 4; r += a[k] * m; g += a[k + 1] * m; b += a[k + 2] * m; s += m; }
            }
            const o = (y * w + x) * 4;
            out[o] = r / s + 0.5; out[o + 1] = g / s + 0.5; out[o + 2] = b / s + 0.5; out[o + 3] = 255;
        }
    }
    return { w, h, px: out };
}
function load(id, target, names, size, o) {
    const dir = hudData.dirOf(target);
    for (let i = 0; i < names.length; i++) {
        try {
            let q = read(dir, names[i], size);
            if (!q) continue;
            const k = o.fit ? Math.min(o.fit[0] / q.w, o.fit[1] / q.h) : 1, exact = k < 1;
            if (exact) q = shrink(q, Math.max(1, Math.round(q.w * k)), Math.max(1, Math.round(q.h * k)));
            const px = q.px;
            // light on glass: as much of it as it is bright, its colour whole
            if (o.glass) for (let j = 0; j < px.length; j += 4) { const a = Math.max(px[j], px[j + 1], px[j + 2]); if (a) { px[j] = px[j] * 255 / a; px[j + 1] = px[j + 1] * 255 / a; px[j + 2] = px[j + 2] * 255 / a; } px[j + 3] = a; }
            rec.setImage(id, q.w, q.h, px);
            return { id, w: q.w, h: q.h, exact };
        } catch (e) { /* the next name */ }
    }
    return null;
}

class Pics {
    constructor(kick) { this.kick = kick; this.ids = new Map(); this.held = new Map(); this.now = null; this.want = null; this.timer = null; }
    small(target, names, o) {
        const key = target + ':' + names.join();
        if (this.held.has(key)) return this.held.get(key);
        if (!this.ids.has(key)) this.ids.set(key, SMALL + this.ids.size);
        const p = load(this.ids.get(key), target, names, 'small', o || {});
        this.held.set(key, p);
        return p;
    }
    big(target, names, o) {
        const key = target + ':' + names.join();
        if (this.now && this.now.key === key) { this._rest(); return this.now.pic || this.small(target, names, o); }
        const take = () => { this._rest(); this.now = { key, pic: load(BIG, target, names, 'big', { glass: !!o && o.glass }) }; };
        if (!this.now) { take(); return this.now.pic || this.small(target, names, o); }
        if (this.want !== key) { this._rest(); this.want = key; this.timer = setTimeout(() => { take(); this.kick(); }, REST_MS); }
        return this.small(target, names, o);
    }
    _rest() { if (this.timer) clearTimeout(this.timer); this.timer = null; this.want = null; }
    drop() {
        this._rest();
        this.held.forEach((p) => { if (p) rec.setImage(p.id, 1, 1, NOTHING); });
        this.held.clear();
        if (this.now) rec.setImage(BIG, 1, 1, NOTHING);
        this.now = null;
    }
    bytes() { let n = 0; this.held.forEach((p) => { if (p) n += p.w * p.h * 4; }); return n + (this.now && this.now.pic ? this.now.pic.w * this.now.pic.h * 4 : 0); }
}

module.exports = Pics;
