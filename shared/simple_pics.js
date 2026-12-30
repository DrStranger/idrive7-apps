'use strict';
/**
 * simple_pics.js - the pictures of the simple page (page_simple.js, 0.47.0): the ones the app has already (panel/previews, hud/previews; previews.js
 * tells of them), held only while the page shows them. The renderer has no word for dropping a picture, so a few fixed ids are used again and again:
 * one for the large picture, one for each small one.
 *
 *   const pics = new Pics(kick);                         // kick(): draw again (a large picture came)
 *   pics.small(target, names, glass) -> { id, w, h }     // names: the first that exists; null: none. glass: black is see-through (a HUD on the road)
 *   pics.big(target, names, glass)   -> { id, w, h }     // the small one while the controller turns: the large one after REST_MS on one row
 *   pics.drop()                                          // the page is left or hidden: no timer, no pixels held
 * Plain Node 8 (the car's 8.16.2).
 */
const zlib = require('zlib');
const hudData = require('./hud_data');
const rec = require('./kit/record');

const BIG = 0x48600000, SMALL = 0x48600001;              // clear of previews.js's ids (0x485.....)
const REST_MS = 150, NOTHING = Buffer.alloc(4);

function load(id, target, names, size, glass) {
    const dir = hudData.dirOf(target);
    for (let i = 0; i < names.length; i++) {
        try {
            const p = (hudData.of(dir).json('previews/' + names[i] + '.json') || {})[size], px = p && p.z ? zlib.inflateSync(Buffer.from(p.z, 'base64')) : null;
            if (px && px.length === p.w * p.h * 4) {
                // light on glass: as much of it as it is bright, its colour whole
                if (glass) for (let k = 0; k < px.length; k += 4) { const a = Math.max(px[k], px[k + 1], px[k + 2]); if (a) { px[k] = px[k] * 255 / a; px[k + 1] = px[k + 1] * 255 / a; px[k + 2] = px[k + 2] * 255 / a; } px[k + 3] = a; }
                rec.setImage(id, p.w, p.h, px);
                return { id, w: p.w, h: p.h };
            }
        } catch (e) { /* the next name */ }
    }
    return null;
}

class Pics {
    constructor(kick) { this.kick = kick; this.ids = new Map(); this.held = new Map(); this.now = null; this.want = null; this.timer = null; }
    small(target, names, glass) {
        const key = target + ':' + names.join() + (glass ? ':glass' : '');
        if (this.held.has(key)) return this.held.get(key);
        if (!this.ids.has(key)) this.ids.set(key, SMALL + this.ids.size);
        const p = load(this.ids.get(key), target, names, 'small', glass);
        this.held.set(key, p);
        return p;
    }
    big(target, names, glass) {
        const key = target + ':' + names.join() + (glass ? ':glass' : '');
        if (this.now && this.now.key === key) { this._rest(); return this.now.pic || this.small(target, names, glass); }
        const take = () => { this._rest(); this.now = { key, pic: load(BIG, target, names, 'big', glass) }; };
        if (!this.now) { take(); return this.now.pic || this.small(target, names, glass); }
        if (this.want !== key) { this._rest(); this.want = key; this.timer = setTimeout(() => { take(); this.kick(); }, REST_MS); }
        return this.small(target, names, glass);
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
