'use strict';
/**
 * Layouts ({ schemaVersion: 2, name, theme?, widgets[] }), for the HUD or the cluster. The built-in ones are
 * <target>/layouts/<name>.json: panel/ for the cluster, hud/ for the HUD (packed into panel.pack and hud.pack by
 * the build; the two have layouts of the same name, track, sport..., that are not the same). A file of the same
 * name in the engine's data folder, <data>/layouts/<name>.json, overrides it: that is
 * where scripts/deploy.sh pushes an edited layout, and the folder is watched, so
 * the engine picks it up without a restart. The engines have data folders of their own (data/panel, data/hud), so
 * an edit reaches only the one it is for. Which layout shows is the "hudLayout"
 * setting. Every layout is checked before use; a bad one is refused with the reason.
 *
 * Sized layouts (the F-series 480x240 HUD, docs/F_SERIES_HUD.md 5): <name>@<W>x<H>.json, hand-made in that target's
 * px, with "size": [W, H]; the data folder's wins over the built-in one. They are never theme names (a name has no
 * "@"): the engine asks for one by the layout's name and the HUD's size from cluster-render's hello (hud_fit.js).
 *   load(name)                the design-size layout (a file whose "size" is another one is refused)
 *   loadSized(name, size)     the <name>@WxH layout checked for that size, null when there is none
 *   sizedFile(name, size)     { where: 'data' | 'builtin', file: '<name>@WxH.json' } or null (not read)
 * Optional layout keys: "size" [W, H] (must be the size it is checked for) and "k" (0.25..2, the shaders' px scale).
 *
 * Own dashboards (0.40.0, the cluster; docs/DASH_FORMAT.md): the names isOwn() takes, "u_" + 6 and "b_...", are never files here. They
 * come from the hook `own` (hud.js ctx.ownDash) as compile()'s layouts, whose "theme" is the colour table itself.
 */
const fs = require('fs');
const path = require('path');
const hudData = require('./hud_data');
const visible = require('./visible');
const sensors = require('./sensors');
const { convex, roundable, SIDES, SHADES } = require('./stock_map');

const TYPES = {
    text: ['text', 'font'],
    scale: ['font'],
    stripe: [],
    shiftbar: [],
    arc: ['signal', 'min', 'max'],
    revbar: ['barH'],
    lights: [],
    badge: ['text', 'font', 'tone'],
    fill: [],
    box: [],
    grid: [],
    gridlabels: ['font'],
    segbar: ['signal', 'max'],
    mdash: ['gaugeL', 'gaugeR'],
    sdash: ['geo', 'k', 'band', 'ticks', 'fuelSeg', 'oilSeg', 'strip', 'topEnd'],
    mview: ['path', 'scale', 'dial', 'dialAng', 'line'],
    vdash: ['tach', 'segs'],
    rim: ['line', 'zero', 'top', 'glow', 'speed', 'rpmMax'],
    mtach: ['side', 'y0', 'y8', 'ym', 'xm', 'kTop', 'kBot', 'wBot', 'wTop'],
    icon: ['icon'],
    swatch: [],
    swatchimg: [],
    probe: ['color', 'ends'],
    boxes: ['boxes'],
    atext: ['text', 'font'],
    dial: ['measure'],
    meter: ['signal', 'min', 'max'],
    gmeter: [],
    tiles: ['tiles'],
    revarc: ['center', 'r', 'start', 'sweep'],
    ribbon: ['curve', 'span'],
    deco: [],
    nav: [],
    limit: [],
    camblock: ['sign', 'text', 'lines', 'fonts', 'shadow'],
    camglow: ['sign', 'bar', 'foot', 'soft', 'shade'],
    contour: ['outline', 'round', 'feather', 'under', 'cover', 'light', 'clear', 'hole', 'plate'],
};
const MAP_FRAME = [1088, 480];      // the phone's picture (hud.js MAP_SLOT's size)
const CLASSES = ['ambient', 'content', 'overlay', 'alert'];
// a layout's name: never an "@" (a sized file's suffix is ours, not part of the name)
const NAME = /^[a-z0-9_-]+$/i;
const OWN = /^(u_[a-z0-9]{6}|b_[a-z0-9_]{1,22})$/;      // shared/dash/elements.js DASH_ID
const ROLES = ['bg', 'panel', 'well', 'fg', 'dim', 'accent', 'hot', 'track', 'line', 'ink', 'arc', 'head'];      // what a colour table must have
const isRgb = (c) => Array.isArray(c) && (c.length === 3 || c.length === 4) && c.every((n) => Number.isInteger(n) && n >= 0 && n <= 255);
const sameSize = (a, b) => Array.isArray(a) && Array.isArray(b) && a[0] === b[0] && a[1] === b[1];

class Layouts {
    /**
     * size: the target's [w, h] (800x480 HUD, 1920x720 cluster); widgets must fit on it. target: 'panel' or 'hud',
     * whose built-in layouts these are (by the size when not given). own: { has(id), load(id) } of the own dashboards, or null.
     */
    constructor(dataDir, log, size, target, own) {
        this.own = own || null;
        this.size = size || [800, 480];
        this.target = target || (this.size[0] === 1920 ? 'panel' : 'hud');
        this.data = hudData.of(this.target);
        this.dir = path.join(dataDir, 'layouts');
        this.log = log;
        this.changeListeners = [];
        this._watch();
    }

    /** The layout called `name`, checked for the design size; throws with the reason when it can't be used. */
    load(name) {
        if (!NAME.test(String(name))) throw new Error('bad layout name "' + name + '"');
        if (OWN.test(String(name))) {
            const made = this.own ? this.own.load(name) : null;
            if (!made || !made.layout) throw new Error('there is no dashboard "' + name + '"');
            this._validate(made.layout, name);
            return made.layout;             // what the driver can't see in it was told in the editor (shared/dash/check.js)
        }
        const own = path.join(this.dir, name + '.json');
        let raw;
        if (fs.existsSync(own)) {
            try {
                raw = JSON.parse(fs.readFileSync(own, 'utf8'));
            } catch (e) {
                throw new Error('layouts/' + name + '.json is not valid JSON (' + e.message + ')');
            }
        } else {
            raw = this.data.json('layouts/' + name + '.json');
            if (!raw || !Object.keys(raw).length) throw new Error('there is no layout "' + name + '"');
        }
        this._validate(raw, name);
        // Warn (never refuse) about widgets the driver cannot see: under the hood, under BMW's
        // gear box or belt light on the cluster, outside the windshield window on the HUD.
        // once per warning per run: layouts are loaded again and again (previews, the page), and repeating the same
        // lines rotated the app's log away in seconds on the car (Nov 10 2026)
        if (!this._warned) this._warned = new Set();
        visible.check(raw.widgets, this.target).forEach((w) => {
            const line = 'layout "' + name + '": ' + w;
            if (this._warned.has(line)) return;
            this._warned.add(line);
            this.log.warn(line);
        });
        return raw;
    }

    /** Whether the data folder has its own <name>.json (an override of the design-size layout). */
    ownFile(name) {
        return !OWN.test(String(name)) && NAME.test(String(name)) && fs.existsSync(path.join(this.dir, name + '.json'));
    }

    /** '<name>@WxH.json' and where it is (the data folder's first), or null when neither has one. Not read. */
    sizedFile(name, size) {
        const key = visible.sizeKey(size);
        if (!NAME.test(String(name)) || !key) return null;
        const file = name + '@' + key + '.json';
        if (fs.existsSync(path.join(this.dir, file))) return { where: 'data', file };
        let builtin = false;
        try { builtin = this.data.has ? !!this.data.has('layouts/' + file) : false; } catch (e) { builtin = false; }
        return builtin ? { where: 'builtin', file } : null;
    }

    /**
     * The layout `name` made for a target of `size` ([w, h]): <data>/layouts/<name>@WxH.json, else the built-in one,
     * checked for that size (it must say "size": [w, h]); null when there is none. Throws like load().
     */
    loadSized(name, size) {
        if (!NAME.test(String(name))) throw new Error('bad layout name "' + name + '"');
        const where = this.sizedFile(name, size);
        if (!where) return null;
        let raw;
        if (where.where === 'data') {
            try {
                raw = JSON.parse(fs.readFileSync(path.join(this.dir, where.file), 'utf8'));
            } catch (e) {
                throw new Error('layouts/' + where.file + ' is not valid JSON (' + e.message + ')');
            }
        } else {
            raw = this.data.json('layouts/' + where.file);
            if (!raw || !Object.keys(raw).length) return null;
        }
        this._validate(raw, name, size);
        if (!sameSize(raw.size, size)) throw new Error('layout "' + name + '": ' + where.file + ' needs "size": [' + size[0] + ', ' + size[1] + ']');
        if (!this._warned) this._warned = new Set();
        visible.check(raw.widgets, this.target, size).forEach((w) => {
            const line = 'layout "' + name + '" (' + where.file + '): ' + w;
            if (this._warned.has(line)) return;
            this._warned.add(line);
            this.log.warn(line);
        });
        return raw;
    }

    /** Checks a layout for a target of `size` (default the design size); throws with the reason. */
    _validate(p, name, size) {
        const sz = Array.isArray(size) && size.length >= 2 ? size : this.size;
        const bad = (why) => { throw new Error('layout "' + name + '": ' + why); };
        if (!p || typeof p !== 'object') bad('not an object');
        if (p.schemaVersion !== 2) bad('schemaVersion must be 2 (got ' + p.schemaVersion + ')');
        if (!Array.isArray(p.widgets)) bad('missing widgets array');
        if (p.theme && typeof p.theme === 'object') {
            const T = p.theme, z = T.bar || {};
            if (!NAME.test(String(T.name))) bad('"theme" has no name');
            const no = ROLES.find((k) => !isRgb(T[k])) || Object.keys(T).find((k) => Array.isArray(T[k]) && !isRgb(T[k]));
            if (no) bad('"theme": ' + no + ' is not a colour');
            if (!isRgb(z.low) || !isRgb(z.mid) || !isRgb(z.high) || !T.rev || !isRgb(T.rev.from) || !isRgb(T.rev.to)) bad('"theme" needs "bar" and "rev"');
            if (T.nightDim !== undefined && !(T.nightDim > 0 && T.nightDim <= 1)) bad('"theme": nightDim must be 0..1');
        }
        if (p.size !== undefined) {
            if (!(Array.isArray(p.size) && p.size.length === 2 && p.size.every((n) => Number.isInteger(n) && n > 0))) bad('"size" must be [width, height] in px');
            if (!sameSize(p.size, sz)) bad('this layout is for ' + p.size[0] + 'x' + p.size[1] + ', not the ' + sz[0] + 'x' + sz[1] + ' display');
        }
        if (p.k !== undefined && !(typeof p.k === 'number' && isFinite(p.k) && p.k >= 0.25 && p.k <= 2)) bad('"k" must be a number 0.25..2');
        if (p.slots !== undefined) {
            if (!Array.isArray(p.slots)) bad('"slots" must be a list');
            p.slots.forEach((sl, i) => {
                if (!sl || !sl.id) bad('slots[' + i + '] has no id');
                if (!sensors.get(sl.default)) bad('slot "' + sl.id + '": default "' + sl.default + '" is not a sensor (shared/sensors.js)');
                // 0.45.0, optional "else": the sensor shown while the default has never come (hud.js _neverCame)
                if (sl.else !== undefined && !sensors.get(sl.else)) bad('slot "' + sl.id + '": else "' + sl.else + '" is not a sensor (shared/sensors.js)');
            });
        }
        // windows through every app's layers (0.39.0, a calibration's only: hud.js _cutsOpen); cluster-render takes 8 a target
        if (p.cutouts !== undefined && !(Array.isArray(p.cutouts) && p.cutouts.length <= 8 && p.cutouts.every((r) => Array.isArray(r) && r.length === 4 && r.every((n) => Number.isInteger(n) && n >= 0)
            && r[2] > 0 && r[3] > 0 && r[0] + r[2] <= sz[0] && r[1] + r[3] <= sz[1]))) bad('"cutouts" must be up to 8 [x, y, w, h] on the display');
        const ids = {};
        p.widgets.forEach((w, i) => {
            const at = 'widgets[' + i + '] ("' + w.id + '")';
            if (!w.id) bad('widgets[' + i + '] has no id');
            if (ids[w.id]) bad('two widgets are called "' + w.id + '"');
            ids[w.id] = true;
            if (!TYPES[w.type]) bad(at + ' has unknown type "' + w.type + '"');
            ['x', 'y', 'w', 'h'].forEach((k) => { if (typeof w[k] !== 'number' || w[k] < 0) bad(at + ' needs a number ' + k); });
            if (w.x + w.w > sz[0] || w.y + w.h > sz[1]) bad(at + ' runs off the ' + sz[0] + 'x' + sz[1] + ' display');
            if (w.class && CLASSES.indexOf(w.class) < 0) bad(at + ' has unknown class "' + w.class + '"');
            if (w.exclusive) bad(at + ' sets exclusive, which would hide everything under it (the CarPlay / Android Auto map too)');
            if (w.conn !== undefined && !(Number.isInteger(w.conn) && w.conn >= 0 && w.conn <= 3)) bad(at + ' "conn" must be 0..3 (the connection to cluster-render)');
            if (w.toggle !== undefined && !/^!?[a-zA-Z0-9_]+(=[a-zA-Z0-9_]+)?$/.test(String(w.toggle))) bad(at + ' has a bad toggle "' + w.toggle + '"');
            if (w.hole !== undefined && !(Array.isArray(w.hole) && w.hole.length === 4 && w.hole.every((n) => typeof n === 'number'))) bad(at + ' "hole" must be [x, y, w, h]');
            // the part of the phone's picture a map window shows: inside the picture, of the window's shape (1 % off at most)
            if (w.holePart !== undefined) {
                const q = w.holePart, inset = typeof w.holeInset === 'number' ? w.holeInset : 6;
                if (!Array.isArray(w.hole)) bad(at + ' has "holePart" without a "hole"');
                if (!(Array.isArray(q) && q.length === 4 && q.every((n) => Number.isInteger(n) && n >= 0) && q[2] >= 64 && q[3] >= 32
                    && q[0] + q[2] <= MAP_FRAME[0] && q[1] + q[3] <= MAP_FRAME[1])) bad(at + ' "holePart" must be [x, y, w, h] inside the phone\'s ' + MAP_FRAME.join('x') + ' picture');
                const shape = (w.hole[2] - 2 * inset) / (w.hole[3] - 2 * inset), part = q[2] / q[3];
                if (!(Math.abs(shape / part - 1) < 0.01)) bad(at + ' "holePart" is not of the window\'s shape (' + part.toFixed(3) + ', the window ' + shape.toFixed(3) + ')');
            }
            if (w.type === 'rim') {      // hud.js RIM_SHADES; what the shader can't tell
                if (w.look !== undefined && !(w.look === 'map' && w.foot > 0 && w.reach > 0 && ['rule', 'progress'].every((k) => Array.isArray(w[k]) && w[k].length === 3 && w[k].every((v) => typeof v === 'number')))) bad(at + ' "look" is "map" alone, with "foot", "reach", "rule" and "progress" [x, y, w]');
                const whole = (st, n) => Array.isArray(st) && st.length >= n && st.length <= 5 && st.every((v) => Number.isInteger(v) && v >= 0) && st[0] > 0;
                const sp = w.speed || {};
                if (!['metric', 'us'].every((k) => sp[k] && Array.isArray(sp[k].marks) && sp[k].marks.length > 2 && sp[k].marks.every((v, j, a) => typeof v === 'number' && (!j || v > a[j - 1])) && whole(sp[k].steps, 3))) bad(at + ' "speed" must have metric and us: rising "marks" and "steps"');
                if (w.shades !== undefined && !(Array.isArray(w.shades) && w.shades.length <= 6 && w.shades.every((g) => g && Array.isArray(g.at) && g.at.length === 4 && g.at.every((v) => typeof v === 'number')))) bad(at + ' "shades" must be up to 6 { at: [x, y, w, h] }');
            }
            if (w.type === 'contour') {      // stock_map.js: what cluster-render would refuse, and what our shader can't tell
                const px = (v, hi) => Number.isInteger(v) && v >= 0 && v <= hi, part = (v) => typeof v === 'number' && v >= 0 && v <= 1;
                [w, w.clear || {}].forEach((s, i) => {      // the shape, and the one of "stockEdge" clear
                    const o = s.outline, of = i ? at + ' "clear":' : at;
                    if (!(Array.isArray(o) && o.length <= SIDES && o.every((q) => Array.isArray(q) && q.length === 2 && px(q[0], sz[0]) && px(q[1], sz[1])) && convex(o))) bad(of + ' "outline" must be 3 to ' + SIDES + ' corners [x, y] of a convex shape');
                    if (!px(s.round, 400) || !px(s.feather, 240)) bad(of + ' "round" 0..400, "feather" 0..240, whole px');
                    if (s.round && !roundable(o, s.round)) bad(of + ' "round" leaves nothing of a side of the "outline"');
                });
                if (w.holeFeather !== undefined && !px(w.holeFeather, 80)) bad(at + ' "holeFeather" 0..80, whole px');
                if (w.foot !== undefined && !(Array.isArray(w.foot) && w.foot.length === 4 && w.foot.every((v) => px(v, 1920)) && w.foot[2] && w.foot[3])) bad(at + ' "foot" must be [x, y, w, h], whole px');
                if (!px(w.under, 240) || !part(w.light) || !Array.isArray(w.cover) || w.cover.length !== 2 || !w.cover.every(part)) bad(at + ' "under" 0..240, whole px, "light" and "cover" [by day, by night] 0 to 1');
                if (!(Array.isArray(w.plate) && w.plate.length === 4 && w.plate.every((v) => px(v, 1920)))) bad(at + ' "plate" must be [x, y, w, h]');
                if (w.shades !== undefined && !(Array.isArray(w.shades) && w.shades.length <= SHADES && w.shades.every((l) => Array.isArray(l) && l.every((g) => g && Array.isArray(g.at) && g.at.length === 4 && g.at.every((v) => px(v, 1920)))))) bad(at + ' "shades" must be up to ' + SHADES + ' lists of { at: [x, y, w, h] }');
                if (w.shades !== undefined && !(Array.isArray(w.shade) && w.shade.length === 2 && w.shade.every(part))) bad(at + ' "shades" need "shade": [by day, by night], 0 to 1');
                const d = w.day, col = (c, n) => Array.isArray(c) && c.length === n && c.every((v) => px(v, 255));
                if (d !== undefined && !(d && col(d.color, 4) && d.shadow && px(d.shadow.r, 40) && part(d.shadow.a) && col(d.shadow.rgb, 3))) bad(at + ' "day" must be { color, shadow: { r, a, rgb } }');
            }
            TYPES[w.type].forEach((k) => { if (w[k] === undefined) bad(at + ' (' + w.type + ') needs "' + k + '"'); });
        });
    }

    /** cb() after <data>/layouts/ changes on disk. */
    onChange(cb) { this.changeListeners.push(cb); }

    _watch() {
        try { fs.mkdirSync(this.dir); } catch (e) { /* there already, or the data folder is read-only */ }
        try {
            fs.watch(this.dir, { persistent: false }, () => {
                // debounce: an rsync push touches several files in quick succession
                clearTimeout(this._timer);
                this._timer = setTimeout(() => {
                    this.log.info('layouts/ changed on disk, reloading');
                    this.changeListeners.forEach((cb) => { try { cb(); } catch (e) { this.log.warn('layouts listener: ' + e); } });
                }, 300);
            });
        } catch (e) {
            this.log.warn('layouts: cannot watch ' + this.dir + ' (' + e.message + '); a pushed layout shows after an app restart');
        }
    }
}

/** Whether `name` is an own dashboard's id. */
Layouts.isOwn = (name) => typeof name === 'string' && OWN.test(name);

module.exports = Layouts;
