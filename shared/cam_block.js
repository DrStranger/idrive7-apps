'use strict';
/**
 * cam_block.js - a speed camera large under the speed (0.42.0, the theme "BMW + map", layout stockmap.json): read in half a
 * second at arm's length. The sign of its limit is the largest thing there after the speed; beside it how far, a bar that
 * empties towards the camera, and in one or two words what it is. No plate and no frame: it stands on the map, as BMW's
 * own numbers do.
 *
 * Nothing is decided here. What there is, its tone, its rounding and its words are cams_show.js note()'s (its member
 * `block`), so this theme says what the box of every other one does, by the same settings:
 *   form 'dist'    how far, large, with its unit; the bar; what it is
 *        'avg'     inside a section: our average, large; the bar of the section; what is left of it
 *        'words'   inside a zone, a mobile spot: what it is; what is left
 *        'fault'   «КАМЕРЫ НЕ РАБОТАЮТ»: why, and where to read more; the sign: a camera struck out
 *   The sign is the limit, or without one the sign of what it is (cam_draw.js icon).
 *   Tone a (over the limit) and r (well over): the bar and the number the tone is worked out from: the speed before a
 *   camera and in a zone, our average inside a section. r: a red halo round the sign, that breathes (BREATH_MS).
 *
 * Two layers of its own (design/make_stockmap.py has their places):
 *   widget "camblock"  an image: the sign and the words, painted anew only when one of them changes
 *   widget "camglow"   an effect under it (shaders.js CAMGLOW): what the map loses round the words, so that no street name of the
 *                      phone's runs into them (slate by night, white by day), the red halo, the bar
 * They come and go by their opacity, FADE_MS long, and nothing else moves for them. "visible" stays stock_map.js's: under a
 * warning of BMW, or with no map, all of ours goes at once, this too.
 *
 * hud.js has the hooks only: update() for the two widgets, tone() and halo() for the speed's text.
 *
 * Plain Node 8 (the car's 8.16.2).
 */
const hudWords = require('./hud_words');
const camDraw = require('./cam_draw');
const { shade } = require('./hud_text');
const { Canvas } = require('./kit/canvas');

const FADE_MS = 250, STEP_MS = 25;
const BREATH_MS = 2400, BREATH = [1, 0.4];      // the red halo: once in so long, between these; under one in a second it does not flash
// over the limit, well over. On a map by day (white: dark ink), else (dark, or not known: light ink); at night dimmed as the theme is
const TONES = { day: { a: [196, 98, 0], r: [200, 16, 24] }, night: { a: [255, 176, 0], r: [255, 96, 80] } };
const HALO_A = { day: 0.92, night: 0.85 };      // amber and red need more of a halo than dark or white words do, on a map that is not of their hour
const isNum = (v) => typeof v === 'number' && isFinite(v);
const mono = () => { const t = process.hrtime(); return t[0] * 1000 + t[1] / 1e6; };
const part = (c) => [c[0] / 255, c[1] / 255, c[2] / 255];
/** One breath, as many short straight pieces of a cosine: no service needs to know another curve. */
const BREATH_KEYS = (() => {
    const n = 12, k = [];
    for (let i = 0; i <= n; i++) k.push([Math.round(BREATH_MS * i / n), Math.round(1000 * (BREATH[1] + (BREATH[0] - BREATH[1]) * (0.5 + 0.5 * Math.cos(2 * Math.PI * i / n)))) / 1000]);
    return k;
})();

class CamBlock {
    /** h: the cluster's engine (hud.js); one for each time a layout is made. */
    constructor(h) {
        this.h = h;
        this.img = null; this.glow = null;      // the two widgets as hud.js made them
        this.n = null;                          // the note that shows, or that goes
        this.on = false;
        this.now = { op: 0, halo: 0 };          // where the fade is
        this.at = 0; this.timer = null;
        this.breath = 0;                        // the halo's animation
        this.key = ''; this.look = '';
    }

    /**
     * The camera now, or null. Behind a message of BMW at the bottom (a door) it stays, as the speed and the song do; while a
     * warning is up there is nothing of ours at all. alerts.now() comes first: the fault's card is counted from there, once it can be seen.
     */
    _note() {
        const h = this.h, a = h.alerts, up = a ? a.now(!!(h.stock && h.stock.unseen())) : null;
        const n = !a ? null : up && up.kind === 'cam' ? up : a.raised().red ? null : a._cam(true);
        return n && n.block ? hudWords.noteIn(h, n) : null;
    }
    _day() { return (this.h.stock && this.h.stock.day) || null; }
    _tones() {
        const day = this._day(), t = day ? TONES.day : TONES.night, k = !day && this.h.nightOn ? this.h.nightK || 1 : 1;
        return { a: t.a.map((v) => Math.round(v * k)).concat([255]), r: t.r.map((v) => Math.round(v * k)).concat([255]) };
    }
    /** The colour of the speed, whose own is `role`: the tone's before a camera and in a zone. */
    tone(role) {
        const n = this.on ? this.n : null;
        return n && !n.fault && !n.block.byAvg && n.code !== 'n' ? this._tones()[n.code] : role;
    }
    /** The halo under a word in the colour `role`: o, denser under a tone's. */
    halo(o, role) { return Array.isArray(role) ? Object.assign({}, o, { a: Math.max(o.a, HALO_A[this._day() ? 'day' : 'night']) }) : o; }

    /** hud.js _update, for either widget. */
    update(x, now, force) {
        const mine = x.w.type === 'camblock' ? 'img' : 'glow', fresh = this[mine] !== x;
        this[mine] = x;
        if (fresh && mine === 'glow') this._glowMade(x);
        if (fresh) x.c.set(x.ref, { opacity: this.now.op });
        if (!this.img || !this.glow || (mine === 'glow' && !fresh)) return;
        const n = this._note(), was = this.on;
        this.on = !!n;
        if (n) { this.n = n; this._draw(n, now, force || fresh || !was); }
        if (this.now.op !== this._to().op || this.now.halo !== this._to().halo) this._fade();
    }
    _glowMade(x) {
        const w = x.w, c = x.c, s = w.sign, b = w.bar;
        c.uniform(x.ref, 'u_size', [w.w, w.h]);
        c.uniform(x.ref, 'u_sign', [s[0] - w.x, s[1] - w.y, s[2] / 2]);
        c.uniform(x.ref, 'u_bar', [b[0] - w.x, b[1] - w.y, b[2], b[3]]);
        c.uniform(x.ref, 'u_foot', [w.foot[0] - w.y, w.foot[1] - w.y]);
        c.uniform(x.ref, 'u_soft', [w.soft]);
        c.uniform(x.ref, 'u_halo', [0]);
        c.uniform(x.ref, 'u_breath', [1]);
    }
    /** Where the fade goes. */
    _to() { return { op: this.on ? 1 : 0, halo: this.on && this.n.code === 'r' && !this.n.fault ? 1 : 0 }; }

    _draw(n, now, force) {
        const h = this.h, day = this._day(), x = this.img, g = this.glow, b = n.block;
        const night = h.nightOn ? h.nightK || 1 : 1, tones = this._tones(), ink = day ? day.color : h.theme.fg, tone = n.code !== 'n' && !n.fault ? tones[n.code] : ink;
        const mood = [day ? 'day' : '', night, ink.join(), tone.join()].join('|');
        const key = [n.sign, b.icon, b.form, b.big, b.unit, b.line, b.sub, b.byAvg, n.bar > 0, mood].join('|');
        if (force || key !== this.key) {
            this.key = key;
            h._blitDiff(x, this._paint(n, day, ink, b.byAvg ? tone : ink, night));
        }
        const bar = b.form === 'dist' || b.form === 'avg' || n.bar > 0 ? 1 : 0, wide = this.wide;
        const look = [mood, bar, wide].join('|');
        if (force || look !== this.look) {
            this.look = look;
            const s = g.w.sign, veil = g.w.shade[day ? 2 : h.nightOn ? 1 : 0], halo = day ? day.shadow : x.w.shadow;
            g.c.uniform(g.ref, 'u_ink', part(ink).concat([bar]));
            g.c.uniform(g.ref, 'u_tone', part(tone));
            g.c.uniform(g.ref, 'u_under', part(halo.rgb).concat([this.halo(halo, n.code !== 'n' ? tone : '').a]));
            g.c.uniform(g.ref, 'u_words', [s[0] - g.w.x, s[1] - s[2] * 0.35 - g.w.y, wide - s[2] * 0.15 - g.w.x, s[1] + s[2] * 0.35 - g.w.y]);
            g.c.uniform(g.ref, 'u_veil', part(halo.rgb).concat([veil]));
        }
        h.glide.put(g, 'u_val', [isNum(n.bar) ? Math.max(0, Math.min(1, n.bar)) : 0], now, force);
    }

    /** The picture: the words on their halo, then the sign. */
    _paint(n, day, ink, big, night) {
        const w = this.img.w, W = w.w, H = w.h, T = this.h.text, b = n.block, x0 = w.text[0] - w.x, room = w.text[1], base = w.lines[b.form === 'words' && n.bar > 0 ? 'dist' : b.form] || w.lines.dist, F = w.fonts;
        const buf = Buffer.alloc(W * H * 4, 0);
        let end = 0;
        // one line of words: in the first of the fonts it fits in, the last one cut to fit
        const put = (s, x, y, fonts, col, spare) => {
            if (!s) return 0;
            const most = x0 + room - x - (spare || 0), font = fonts.find((f) => T.measure(s, f) <= most) || fonts[fonts.length - 1];
            let t = s;
            if (T.measure(t, font) > most) { while (t.length > 1 && T.measure(t.replace(/\s+$/, '') + '...', font) > most) t = t.slice(0, -1); t = t.replace(/\s+$/, '') + '...'; }
            const m = T.mask(W, H, t, { font, align: 'left', x, offsetY: y - w.y - T.loadFont(font).metrics.baseline });
            for (let i = 0; i < m.length; i++) if (m[i]) { const o = i * 4; buf[o] = col[0]; buf[o + 1] = col[1]; buf[o + 2] = col[2]; buf[o + 3] = Math.max(buf[o + 3], m[i]); }
            const px = Math.ceil(T.measure(t, font));
            end = Math.max(end, x + px);
            return px;
        };
        const loud = b.form === 'dist' || b.form === 'avg', lone = !loud && !b.line && !b.sub;
        const s = b.form === 'avg' ? 'Ø ' + b.big : b.big;
        const px = put(s, x0, lone ? w.lines.lone : base[0], loud ? F.big : b.form === 'fault' ? F.fault : F.words, big, b.unit ? T.measure(b.unit, F.unit) + 8 : 0);
        if (b.unit) put(b.unit, x0 + px + 8, base[0], [F.unit], big);
        put(b.line, x0, base[1], F.line, ink);
        if (b.sub) put(b.sub, x0, base[2], F.sub, ink);
        // the words' right end, and the bar's: what the map's veil lies under (in steps, so that a digit more moves nothing)
        const bar = this.glow.w.bar;
        this.wide = Math.max(bar[0] + bar[2], w.x + Math.ceil(end / 40) * 40);
        const out = shade(buf, W, H, Object.assign({}, this.halo(day ? day.shadow : w.shadow, big === ink ? '' : big), { r: w.shadow.r }));
        const d = w.sign[2], sx = w.sign[0] - d / 2 - w.x, cy = w.sign[1] - w.y;
        const sign = Buffer.alloc(W * d * 4, 0);
        camDraw.signInto(sign, W, d, sx, d, n.sign, { text: T, night: night < 1 ? night : 0, font: F.sign[n.sign > 99 ? 1 : 0], max: 72 });
        if (!(n.sign > 0)) {
            const cv = new Canvas(W, d), c = camDraw.INK.concat([255]), mid = sx + d / 2;
            cv.d = sign;
            camDraw.icon(cv, b.icon, mid - (b.icon === 'camera' ? d * 0.01 : 0), d / 2, d * (b.icon === 'light' ? 0.62 : 0.76), c);
            if (b.form === 'fault') {           // struck out, with a little of the disc on both sides of the stroke
                const r = d * 0.27, disc = camDraw.DISC.map((v) => Math.round(v * night)).concat([255]);
                cv.line(mid - r, d / 2 - r, mid + r, d / 2 + r, d * 0.13, disc);
                cv.line(mid - r, d / 2 - r, mid + r, d / 2 + r, d * 0.05, c);
            }
        }
        // the sign over the words' halo
        const top = Math.round(cy - d / 2);
        for (let y = 0; y < d; y++) for (let x = Math.max(0, Math.floor(sx)); x < Math.min(W, Math.ceil(sx + d)); x++) {
            const i = (y * W + x) * 4, o = ((y + top) * W + x) * 4, a = sign[i + 3];
            if (!a || y + top < 0 || y + top >= H) continue;
            const k = a / 255, u = out[o + 3] / 255 * (1 - k), t = k + u;
            for (let j = 0; j < 3; j++) out[o + j] = Math.round((sign[i + j] * k + out[o + j] * u) / t);
            out[o + 3] = Math.round(t * 255);
        }
        return out;
    }

    /* ---------------- coming and going ---------------- */

    /** Both layers still those of the layout that is up. */
    _there() { const h = this.h; return h.camBlock === this && [this.img, this.glow].every((x) => x && h.widgets.get(x.w.id) === x); }
    _fade() {
        if (this.timer) return;
        this.at = mono();
        this.timer = setTimeout(() => this.h._guard('camera block', () => this._step()), STEP_MS);
        if (this.timer.unref) this.timer.unref();
    }
    _step() {
        this.timer = null;
        if (!this._there()) return;
        const t = mono(), by = Math.min(1, Math.max(0, (t - this.at) / FADE_MS)), to = this._to(), was = this.now;
        const go = (a, b) => (a < b ? Math.min(b, a + by) : Math.max(b, a - by));
        this.at = t;
        this.now = { op: go(was.op, to.op), halo: go(was.halo, to.halo) };
        const g = this.glow, op = Math.round(this.now.op * 1000) / 1000;
        if (this.now.op !== was.op) [g, this.img].forEach((x) => x.c.set(x.ref, { opacity: op }));
        if (this.now.halo !== was.halo) g.c.uniform(g.ref, 'u_halo', [Math.round(this.now.halo * 1000) / 1000]);
        if (this.now.halo > 0 && !this.breath && g.c.curves === true && !g.c.noGlide) {
            this.breath = g.c.animate(g.ref, { property: 'uniform', name: 'u_breath', keys: BREATH_KEYS, loop: true });
        } else if (!(this.now.halo > 0) && this.breath) { g.c.stop(g.ref, this.breath); this.breath = 0; }
        if (this.now.op !== to.op || this.now.halo !== to.halo) this._fade(); else if (!this.on) { this.n = null; this.key = ''; }
    }
}

module.exports = Object.assign(CamBlock, { FADE_MS, BREATH_MS, BREATH_KEYS, TONES, HALO_A });
