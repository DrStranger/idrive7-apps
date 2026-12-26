'use strict';
/**
 * stock_map.js - the theme "BMW + map" (0.41.0, layout stockmap.json, made by design/make_stockmap.py): BMW's own dials,
 * pointers, glow, bottom row and lamps stay as they are, and the phone's map fills the space between them and melts into
 * them, up to the glow, BMW's numbers standing on it. We draw nothing over BMW's own: the map is cut out by cluster-render
 * itself, and in a band inside the outline laid as if it were under BMW's picture (its hello says host_contour 2); on the
 * map only stand the speed, a camera's limit, the next turn and the song.
 *
 * The rule the whole file is about: WHEN ANYTHING IS MISSING, BMW'S CLUSTER IS SIMPLY THERE, WHOLE.
 *   - The map is asked for only from a cluster-render that cuts it out (hello(), able; anything else: the layout's name is
 *     "off" for the engine, and the page says what to update). The client (cluster_render_client.js) keeps the same rule.
 *   - In this order: the hello with the flag, our own layer drawn (widget "contour", see-through), then the host with the
 *     contour. It starts shut: one hole over all of it. It opens, with our texts, once the map is in it and drawn
 *     (waze.js up, strict) and the car's speed is known: BMW's own digits lie under the map, ours stand for them.
 *   - Shut again at once (the same frame): the map gone, the speed gone, our layer not drawn, a collision or assistant
 *     warning of BMW. A Check Control message (a door...): only its place at the bottom is cut out. Both come back BACK_MS
 *     after it is over.
 *   - The end: the host ended first, then our layers. A mask refused: the host ended, nothing of ours shows.
 *   - No layer of ours at all while there is nothing to show (may()): a display of ours on the cluster, even an empty one,
 *     puts BMW's own media block out. So the layout comes up only with a map of the phone and the speed there, and goes
 *     again when it has stood shut for IDLE_MS; one that did not open in that time is tried again after REST_MS.
 * Opening and shutting change the host's own numbers and our layers' "visible": no layer is made, no gap, no other frame.
 *
 * The outline is ours, measured on photos of the dials (design/make_stockmap.py). "stockEdge": "as" (the map runs under BMW's
 * numbers to the glow), "near" and "far" (the same, the outline a little further out or in, for a car whose picture sits a
 * little elsewhere), "clear" (it ends in front of the numbers: the layout's second shape, with no band).
 * Two holes (_cuts()): the layout's "badge", always, where a car's lettering stands at the top (0.44.0: a wide soft one, above the outline: the
 * map's own edge gives way a little there, and there is no patch to see on a car without letters), and "plate", BMW's message, while one is up.
 *
 * hud.js has the hooks only: hello(), may() (from _layoutName), stop(), begin() before a layer is made, make() for the widget, end() first in _takeDown(),
 * layer(), refused(), lost(), want() (from _wazeWant), look() (the night), sync() on every tick and warning.
 */
const NAME = 'stockmap';
const BACK_MS = 1500;                   // the map comes back this long after a warning (or a missing speed) is over
const IDLE_MS = 10000;                  // shut for so long: our layers go, BMW's cluster has all of its own back
const REST_MS = 60000;                  // a map that is there but did not come into the theme: tried again after this
const BLIND_MS = 1500;                  // no sample of a moving car's speed for so long: the speed is not known
const LOOK_MS = 250;                    // how often may()'s answer is looked at again while the theme is the chosen one
const EDGE = { as: 0, near: 8, far: -12, clear: 0 };      // "stockEdge": px the outline moves out; clear: the layout's other shape
const SIDES = 16;                       // the outline's corners at most (cluster-render's and the shader's)
const SHADES = 2;                       // the sides with words of ours, each with the map darker round them (the shader's)
const CUTS = 2;                         // the holes in the map: the lettering's place, BMW's message (the shader's; cluster-render takes 4)
const SHADE_OUT = 42;                   // ... that much further than the words
const isNum = (v) => typeof v === 'number' && isFinite(v);
const mono = () => { const t = process.hrtime(); return t[0] * 1000 + t[1] / 1e6; };

/** The corners go clockwise on the screen. */
const clockwise = (pts) => pts.reduce((a, p, i) => { const q = pts[(i + 1) % pts.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0) > 0;
/** The outline's sides [nx, ny, d]: a point is nx * x + ny * y + d px inside of each. Either winding. */
function sidesOf(pts) {
    const s = clockwise(pts) ? 1 : -1;
    return pts.map((p, i) => {
        const q = pts[(i + 1) % pts.length], n = Math.hypot(q[0] - p[0], q[1] - p[1]);
        const nx = -s * (q[1] - p[1]) / n, ny = s * (q[0] - p[0]) / n;
        return [nx, ny, -(nx * p[0] + ny * p[1])];
    });
}

/** Every corner turns the same way. */
function convex(pts) {
    if (!Array.isArray(pts) || pts.length < 3) return false;
    let way = 0;
    return pts.every((a, i) => {
        const b = pts[(i + 1) % pts.length], c = pts[(i + 2) % pts.length];
        const t = Math.sign((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]));
        if (!t || (way && t !== way)) return false;
        way = t;
        return true;
    });
}

/** The outline with every side moved out by px (in: less than 0), its corners where the moved sides meet. */
function moved(pts, px) {
    const s = sidesOf(pts).map((e) => [e[0], e[1], e[2] + px]);
    return s.map((b, i) => {
        const a = s[(i + s.length - 1) % s.length], det = a[0] * b[1] - b[0] * a[1];
        return [(a[1] * b[2] - b[1] * a[2]) / det, (b[0] * a[2] - a[0] * b[2]) / det];
    });
}
/** The same in whole px, for the host. */
const grow = (pts, px) => (px ? moved(pts, px) : pts).map((p) => p.map(Math.round));
/** A radius that leaves something of every side: what the arcs do is plain then. */
function roundable(pts, r) {
    const q = moved(pts, -r);
    return pts.every((a, i) => {
        const k = (i + 1) % pts.length, b = pts[k];
        return (q[k][0] - q[i][0]) * (b[0] - a[0]) + (q[k][1] - q[i][1]) * (b[1] - a[1]) > 0;
    });
}

const smooth = (t) => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
/**
 * How far inside the outline x, y lies, px. c: { points, round }. Rounded, the outline is all that lies within round px of the outline moved
 * in by as much: inside that one the depth is round and the way to its nearest side, outside it round less the way to it.
 */
function depth(c, x, y) {
    const r = c.round || 0, q = moved(c.points, -r);
    const d = Math.min.apply(null, sidesOf(c.points).map((e) => e[0] * x + e[1] * y + e[2]));
    return d >= r ? d : r - Math.min.apply(null, q.map((a, i) => {
        const b = q[(i + 1) % q.length], ex = b[0] - a[0], ey = b[1] - a[1], k = Math.max(0, Math.min(1, ((x - a[0]) * ex + (y - a[1]) * ey) / (ex * ex + ey * ey)));
        return Math.hypot(x - a[0] - k * ex, y - a[1] - k * ey);
    }));
}
/**
 * The map at x, y as cluster-render lays it (its PROTOCOL.md, a host's contour), { show, cover, light }: show, how much of its colour is there
 * (0..1): 0 on the outline and outside, 1 feather px inside, smooth between, 0 in a hole; cover, how much it takes away of BMW's own picture:
 * as much as shows, but in the band under px wide inside the outline only c.cover of it at the outline, rising to all; light, the most the
 * brightest channel of its colour may have there, from c.light to 1. c: { points, round, feather, under, cover, light, holes, holeFeather }.
 * For the checks and the pictures; the shader of our own layer (shaders.js CONTOUR) says the same.
 */
function laid(c, x, y) {
    const d = depth(c, x, y), t = c.under ? smooth(d / c.under) : 1, part = (v) => v + (1 - v) * t;
    let show = smooth(d / Math.max(c.feather, 1));
    (c.holes || []).forEach((h) => {
        const dx = Math.max(h[0] - x, x - h[0] - h[2], 0), dy = Math.max(h[1] - y, y - h[1] - h[3], 0);
        show *= dx || dy ? smooth(Math.hypot(dx, dy) / Math.max(c.holeFeather || 0, 1)) : 0;
    });
    return { show, cover: show * part(c.under ? c.cover : 1), light: part(c.under ? c.light : 1) };
}
const shows = (c, x, y) => laid(c, x, y).show;

class StockMap {
    /** h: the cluster's engine (hud.js). */
    constructor(h) {
        this.h = h;
        this.able = null;               // what the last hello said: the renderer lays the map under BMW's numbers
        this.no = null;                 // the mask was refused: the reason (until the next hello)
        this.fine = null;               // whether the renderer enlarges the map smoothly: true, false (it can't now), null (it knows no such thing)
        this.timer = null;              // while the theme is the chosen one
        this.rest = -Infinity;          // not before this time again
        this.aliveAt = -Infinity;       // when the layout came up, or was open last
        this._forget();
    }
    _forget() {
        this.w = null; this.x = null;   // the widget "contour" of the layout up, and as hud.js made it
        this.day = null;                // our words by day (_byDay)
        this.wanted = false;            // the map is wanted in the theme (the setting)
        this.up = false;                // our layer was drawn: the host may go
        this.drawn = false;             // ... is drawn now
        this.sent = '';                 // which host cluster-render has ('' none)
        this.open = false;              // the map and our texts show
        this.why = '';                  // why not
        this.spoke = false;             // the car's speed was known since the layout came up
        this.plate = { on: false, until: -Infinity };        // a message of BMW at the bottom
        this.shut = { on: false, until: -Infinity };         // a warning over the middle, or the speed gone
    }

    /** hud.js 'ready': what this cluster-render can. */
    hello(c) {
        const able = c.hostLayers === true && c.hostContour >= 2;
        if (able !== this.able) this.h.log.info('BMW + map: cluster-render ' + (able ? 'lays the map under BMW\'s numbers' : 'can\'t lay the map under BMW\'s numbers: BMW\'s own cluster shows instead'));
        this.able = able;
        this.fine = c.hostFilterKnown ? c.hostFilter : null;
        this.no = null;
        this.rest = -Infinity;
    }

    /**
     * hud.js _layoutName: may the layout `name` be up now? Any other than ours: yes. Ours: only with everything it needs;
     * else the name is "off" and there is no layer of ours. While ours is the chosen one, looked at again by itself.
     */
    may(name) {
        if (name !== NAME) { this.stop(); return true; }
        if (!this.timer) {
            this.timer = setInterval(() => this.h._guard('BMW + map', () => this._look()), LOOK_MS);
            if (this.timer.unref) this.timer.unref();
        }
        return this._due();
    }
    stop() { clearInterval(this.timer); this.timer = null; }
    /** Ours is the chosen theme and BMW's own cluster is there instead: a note put up now would be seen by nobody. */
    unseen() { return !!this.timer && !this.open; }
    _look() {
        const h = this.h;
        if (!h.client || !h.client.ready || h.vstate.hold()) return;
        const name = h._layoutName();
        if (name === h.askedName) return;
        if (this.w && this._there()) this.rest = mono() + REST_MS;      // there was a map all the time, and it did not come in
        h._rebuild();
    }
    /** What must be there before a layer of ours is: a map of the phone, meant for the cluster, the speed, no warning up. */
    _there() {
        const h = this.h, s = h.waze && h.waze.st;
        return !!s && s.state === 'showing' && !(s.map && s.map.cluster === 0) && this._speed() && !(h.alerts && h.alerts.raised().red);
    }
    /** The car's speed is known now: BMW's own digits lie under the map, so a number that stands still by itself is none (its
     *  samples stopped on the move, or at a standstill while the gear says that it drives: hud.js _ownDrives). */
    _speed() {
        const h = this.h, car = h.demo && h.demo.real;
        if (!isNum(h._speedKmh())) return false;
        if (!car || typeof car.speedInfo !== 'function' || (h.car.data() || {}).demo) return true;
        const info = car.speedInfo();
        return !info || info.age < BLIND_MS || (info.v < 3 && !h._ownDrives(car, mono()));
    }
    _due() {
        if (this.able !== true || this.no || this.h.setting('mapInTheme') !== true) return false;
        return this.w ? mono() - this.aliveAt < IDLE_MS : mono() >= this.rest && this._there();
    }

    /** hud.js _build, before the map is asked for and before a layer is made. */
    begin(layout) {
        this._forget();
        const w = layout.widgets.find((x) => x.type === 'contour');
        if (!w) return;
        if (!this.able) throw new Error('this cluster-render can\'t lay the map under BMW\'s numbers');
        this.w = w;
        this.day = this._byDay();
        this.aliveAt = mono();
    }

    /** The widget made (hud.js _create): its shader's numbers. */
    make(x) {
        this.x = x;
        const w = x.w, c = x.c, r = w.rule || [0, 0, 0, 0];
        c.uniform(x.ref, 'u_size', [w.w, w.h]);
        c.uniform(x.ref, 'u_rule', [r[0] - w.x, r[1] - w.x, r[2] - w.y, r[3] / 2]);
        c.uniform(x.ref, 'u_on', [0]);
        this._cut(false);
        this._sides();
        this.look();
        this._shades();
    }
    /**
     * The map is a little darker round our words (the layout's "shades": a side each, its texts' places), only while they are there and
     * as wide as they are: a phone's map by day is white, and so are the words; nobody tells us which of the two it is.
     */
    _shades() {
        const x = this.x, h = this.h, w = x.w, u = [];
        (w.shades || []).forEach((side) => {
            const b = [Infinity, Infinity, -Infinity, -Infinity];
            side.forEach((g) => {
                if (g.showWhen && !h._shownNow(g)) return;
                let px = g.at[2];
                if (g.hug) {
                    px = Math.min(px, Math.max.apply(null, g.hug.map((id) => { const t = h.widgets.get(id); return (t && t.inkW) || 0; })));
                    if (!(px > 0)) return;
                }
                const x0 = g.at[0] + (g.at[2] - px) / 2;        // what hugs its texts has them in its middle
                b[0] = Math.min(b[0], x0); b[1] = Math.min(b[1], g.at[1]); b[2] = Math.max(b[2], x0 + px); b[3] = Math.max(b[3], g.at[1] + g.at[3]);
            });
            if (b[2] > b[0]) u.push((b[0] + b[2]) / 2 - w.x, (b[1] + b[3]) / 2 - w.y, 1 / ((b[2] - b[0]) / 2 + SHADE_OUT), 1 / ((b[3] - b[1]) / 2 + SHADE_OUT));
        });
        while (u.length < SHADES * 4) u.push(0);
        const key = u.join(' ');
        if (key === x.shadesAt) return;
        x.shadesAt = key;
        x.c.uniform(x.ref, 'u_shade', u, { type: 'vec4' });
    }
    _sides() {
        // the outline moved in by the corners' radius (depth()), clockwise
        const x = this.x, w = x.w, s = this._shape(), v = [], q = moved(this._points(), -s.round);
        x.c.uniform(x.ref, 'u_soft', [s.round, s.feather]);
        x.c.uniform(x.ref, 'u_band', s.under ? [s.under, this._cover(s)] : [0, 1]);
        if (!clockwise(q)) q.reverse();
        q.forEach((a, i) => { const b = q[(i + 1) % q.length]; v.push(a[0] - w.x, a[1] - w.y, b[0] - a[0], b[1] - a[1]); });
        const n = v.length / 4;
        while (v.length < SIDES * 4) v.push(0, 0, 1, 0);
        x.c.uniform(x.ref, 'u_side', v, { type: 'vec4' });
        x.c.uniform(x.ref, 'u_n', [n]);
    }
    /** What is left clear of the map while it shows, { holes, soft }: the lettering's place always, BMW's message's while one is up. The host
     *  has one softness for all its holes: the message's is a short one (a long one is a black slab over it), and then the first hole,
     *  above the outline, reaches nothing: the letters stand on the map as BMW's numbers do, until the message is over. */
    _cuts(plate) {
        const w = this.w, holes = w.badge ? [w.badge] : [];
        return plate ? { holes: holes.concat([w.plate]), soft: w.holeFeather || 0 } : { holes, soft: w.badgeFeather || 0 };
    }
    /** The same for our own layer: what lies on the map (the night's black, the veil) goes where the map goes. */
    _cut(plate) {
        const x = this.x, w = x.w, q = this._cuts(plate), v = [];
        for (let i = 0; i < CUTS; i++) { const h = q.holes[i]; if (h) v.push(h[0] - w.x, h[1] - w.y, h[2], h[3]); else v.push(0, 0, 0, 0); }
        x.c.uniform(x.ref, 'u_cut', v, { type: 'vec4' });
        x.c.uniform(x.ref, 'u_rim', [q.soft]);
    }
    /** The outline the setting asks for, and where it puts it. */
    _shape() { return this._edge() === 'clear' ? this.w.clear : this.w; }
    _points() { return grow(this._shape().outline, EDGE[this._edge()]); }
    _edge() { const v = this.h.setting('stockEdge'); return EDGE[v] === undefined ? 'as' : v; }

    /** How much of BMW's picture the map takes at the outline: a dark map needs less to be seen, and leaves BMW's numbers whiter. */
    _cover(s) { return s.under ? s.cover[this.day ? 0 : 1] : 1; }

    /** "stockEdge" or "stockSmooth" changed: the host's numbers change where it is, nothing is made anew. */
    moved() { this.no = null; this.sync(); }

    /**
     * With the sun up a phone's map is white, and our words are dark on it, as its own names are, with a light halo that is seen on a dark
     * map alone: the layout's "day" { color, shadow }. By night, and while the time is not known: null, white words as BMW's, their
     * halo dark. Nobody tells us what map the phone shows: either kind of words can be read on either.
     */
    _byDay() { const h = this.h; return (h._sunPlace() && !h._sunNight() && this.w.day) || null; }

    /** The night's share of black over the map ("mapNight"), inside the outline alone and only while the map is there (else it lay on BMW's
     *  dials), the words by day or by night (hud.js paints them anew by itself), and how much of the map goes under them: their white is a
     *  little grey at night. The band's cover follows with the next sync(). */
    look() {
        const x = this.x;
        if (!x) return;
        const day = this.day = this._byDay(), a = this.open ? this.h._mapNight() : 0, dark = day ? 0 : (x.w.shade || [0, 0])[this.h.nightOn ? 1 : 0];
        if (!!day !== x.day) { x.day = !!day; x.c.uniform(x.ref, 'u_day', [day ? 1 : 0]); }
        if (dark !== x.dark) { x.dark = dark; x.c.uniform(x.ref, 'u_dark', [dark]); }
        if (a === x.dimA) return;
        x.dimA = a;
        x.c.uniform(x.ref, 'u_dim', [a]);
    }

    /** hud.js _wazeWant: the setting, and this layout up. True: the host is ours to send. */
    want(on) {
        if (!this.w) return false;
        this.wanted = on;
        this.sync();
        return true;
    }

    /** A layer's state as cluster-render tells it. */
    layer(ci, ref, state) {
        const x = this.x;
        if (!x || ci !== x.ci || ref !== x.ref) return;
        this.drawn = state === 'shown';
        if (this.drawn) this.up = true;
        this.sync();
    }

    /** An op refused: the host's mask is, so there is no map, and BMW's cluster is whole. */
    refused(ci, op, reason) {
        if (op !== 'host' || !this.w || !this.x || ci !== this.x.ci || !this.sent) return;
        this.no = String(reason || 'refused');
        this.h.log.warn('BMW + map: the mask was refused (' + this.no + '): no map, BMW\'s own cluster');
        this.sync();
    }

    /** The connection went: nothing of it is sent again by itself (a rebuild does it all in order). */
    lost(ci) {
        if (!this.w || !this.x || ci !== this.x.ci) return;
        this._show(false, 'cluster-render is gone');
        if (this.sent) this._unhost();
        this.up = false; this.drawn = false;
    }

    /** hud.js _takeDown, before a layer goes. */
    end() {
        if (this.open) this._show(false, 'the theme goes');
        if (this.sent) this._unhost();
        this._forget();
    }

    /** One reason with its time after: held while on, and BACK_MS more. */
    _held(s, on, now) {
        if (on) s.on = true;
        else if (s.on) { s.on = false; s.until = now + BACK_MS; }
        return s.on || now < s.until;
    }

    /** What shows now: worked out anew at every tick (50 ms), at every change of the map, and at every warning as it comes. */
    sync() {
        if (!this.w || !this.x) return;
        const h = this.h, now = mono(), speed = this._speed();
        if (speed) this.spoke = true;
        const bmw = h.alerts ? h.alerts.raised() : { plate: false, red: false };
        const plate = this._held(this.plate, bmw.plate, now), shut = this._held(this.shut, bmw.red || (!speed && this.spoke), now);
        const why = !this.wanted ? 'the map is off in the themes' : this.no ? 'the mask was refused' : !this.up || !this.drawn ? 'our layer is not drawn'
            : !(h.waze && h.waze.up) ? 'no map' : !speed ? 'no speed' : bmw.red ? 'a warning of BMW' : shut ? 'just after a warning or a gap' : '';
        const may = this.wanted && !this.no && this.up;
        if (why) this._show(false, why);            // ours goes first, then the map; back the other way round
        if (may) this._host(!why, plate);
        else if (this.sent) this._unhost();
        if (!why && this.sent) { this._shades(); this._show(true, ''); this.aliveAt = now; }
    }

    /** The host as it should be now; sent only when that changed. */
    _host(open, plate) {
        const x = this.x, h = this.h, s = this._shape(), r = h.mapRect, cover = this._cover(s), edge = this._edge() + ' ' + cover;
        const fine = this._fine(), key = (open ? plate ? 'plate' : 'open' : 'shut') + ' ' + edge + (fine ? ' smooth' : '');
        if (!r || key === this.sent) return;
        if (!this.sent) { h.hostKey = NAME; h.hostCi = x.ci; h.waze.hostState(null); }
        const cut = this._cuts(plate), holes = !open ? [[r.x, r.y, r.w, r.h]] : cut.holes, was = this.sent;
        this.sent = key;
        const ok = x.c.host('panel', { target: 'map', x: r.x, y: r.y, w: r.w, h: r.h, src_x: r.src_x, src_y: r.src_y, src_w: r.src_w, src_h: r.src_h,
            contour: this._points().map((p) => p.join(',')).join(' '), contour_round: s.round, contour_feather: s.feather,
            contour_under: s.under || 0, contour_under_cover: cover, contour_under_light: s.light,
            contour_holes: holes.map((q) => q.join(',')).join(' '), contour_hole_feather: cut.soft, contour_filter: fine });
        if (!ok) { this.refused(x.ci, 'host', 'the client did not take it'); return; }
        if (!was) h.log.info('BMW + map: the map asked for at ' + r.x + ',' + r.y + ' ' + r.w + 'x' + r.h + ', cut out, shut until it is there');
        this._cut(plate);
        if (was && was.slice(was.indexOf(' ') + 1) !== key.slice(key.indexOf(' ') + 1)) this._sides();
    }
    /** 1: cluster-render enlarges the phone's picture smoothly ("stockSmooth", on by itself): asked for only where its hello has host_filter 1,
     *  and it says 0 when its display does not take that or went dark under it once. Everything else is the same without it. */
    _fine() { return this.h.setting('stockSmooth') !== false && this.x.c.hostFilter === true ? 1 : 0; }
    _unhost() {
        const h = this.h;
        this.x.c.unhost('map');
        this.sent = '';
        h.hostKey = ''; h.hostCi = null;
        h.waze.hostState(null);
    }

    /** Our texts (every layer of the layout but the one under the map) shown or hidden, all at once. */
    _show(on, why) {
        if (why !== this.why && (on !== this.open || !on)) this.h.log.info('BMW + map: ' + (on ? 'the map shows' : 'BMW\'s own cluster: ' + why));
        this.why = why;
        if (on === this.open) return;
        this.open = on;
        this.h.mapShown = on;
        const x = this.x;
        this.h.placed.forEach((p) => { if (p.ref !== x.ref || p.c !== x.c) p.c.set(p.ref, { visible: on }); });
        x.c.uniform(x.ref, 'u_on', [on ? 1 : 0]);
        this.look();
    }

    /** For the page, while this theme is the chosen one: 'old' (cluster-render has no mask), 'refused', 'off' (the map is off in the themes), or null. */
    trouble() { return this.able === false ? 'old' : this.no ? 'refused' : this.h.setting('mapInTheme') !== true ? 'off' : null; }
}

module.exports = Object.assign(StockMap, { NAME, BACK_MS, IDLE_MS, REST_MS, EDGE, SIDES, SHADES, convex, roundable, grow, laid, shows });
