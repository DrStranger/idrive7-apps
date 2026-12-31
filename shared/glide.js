'use strict';
/**
 * glide.js - the pointers and running bars of the themes: quick and even. One per engine (hud.js):
 *
 *   const glide = new Glide(hud)
 *   glide.sample(data, now)    a new sample of the car: has hud._pointersNow() called, on the next turn of the event loop
 *                              or once the last such call is GAP_MS old
 *   glide.each(fn)             the widgets drawn at every sample (TYPES), among those put() has seen
 *   glide.fresh(now)           such a call was just now: a tick needn't draw them again
 *   glide.rpm(raw, now) -> the revs every reader uses (pointer, bars, shift lights, digits), null without any
 *   glide.put(x, name, vals, now, force, gone, span)     widget x's uniform `name` (1, 3 or 4 numbers) should be `vals` now.
 *                              force: at once (a layer just made). gone: the car gives no value, so what `vals` holds for it
 *                              shows at once, and so does the first value after it; a number below 0 says the same for
 *                              itself alone. span: the scale's size where it is not 0..1
 *   glide.refused(c)           cluster-render refused an animation: that connection goes on without them
 *   glide.stop()
 *
 * How it moves. Each new value starts one short straight run from where the pointer stands to that value, in place of the
 * last run, and ends exactly there: never past it, so there is nothing to swing back and a steady value sends nothing.
 *   - A service that replaces an animation cheaply (its hello has `curves` 1, cluster-render 0.8.5 and later) gets the run
 *     as an "animate" of the uniform and plays it at the display's own rate. A replacement plays from its own first key,
 *     so that key is where the run before it is at this moment (_at): the service and this file work out the same line.
 *     Every number has a line of its own (the speed's goes on undisturbed when only the revs changed); the keys stand at
 *     the lines' ends. Two or three keys of 8 bytes (20 for four numbers) about 30 times a second at most: 2 KB a second,
 *     where an eighth of the upload cap is hundreds.
 *   - Without it: the same line, as a uniform every STEP_MS while something moves.
 * A run lasts about as long as the values are apart (RUN_MIN_MS .. RUN_MAX_MS): ten a second join into one even motion,
 * forty a second are followed closely. 90 % of a jump shows within 120 ms of its sample (tools/smooth_check.js).
 *
 * The revs have one light filter: a change of RPM_BAND or more passes at once, a smaller one the slower the smaller it is,
 * so an idling engine's unevenness stands still and a pull is not held back.
 *
 * What happens to the runs elsewhere: a layer made again (another theme, a reconnect) starts at the value itself (force);
 * a connection that comes back without a rebuild gets the last value as a plain uniform (cluster_render_client.js, "rest");
 * a scene the service publishes again plays the last run once more, which ends at the same value.
 *
 * Plain Node 8 (the car's 8.16.2). No BMW and no cluster-render code: PROTOCOL.md's messages only.
 */
const Steady = require('./steady');
const RUN_MIN_MS = 45, RUN_MAX_MS = 100;       // how long a run takes
const GAP_MS = 30;                             // between two runs of one uniform, at least
const STEP_MS = 33;                            // without animations: a uniform this often while something moves
const FINE = 0.0003, REST = 0.001;             // the least change worth a run, of the scale: while moving, from a rest
const REST_AFTER_MS = 250;                     // not REST further for this long: at rest
const RPM_BAND = 80, RPM_SLOW_MS = 150;        // rpm: the filter's band, its time constant for the smallest changes

const REVS = 1, BOTH = 2;                      // drawn at each sample of the revs, or of the speed too
const TYPES = { rim: BOTH, sdash: BOTH, mview: BOTH, mtach: REVS, ribbon: REVS, revbar: REVS };

const isNum = (v) => typeof v === 'number' && isFinite(v);
const short = (v) => Math.round(v * 1e5) / 1e5;
/** Where a line is at t; the ms it still runs. A clock set back (t before its start) finds it at its end. */
const at = (l, t) => (t >= l.t && t < l.t + l.ms ? l.a + (l.b - l.a) * (t - l.t) / l.ms : l.b);
const left = (l, t) => (t >= l.t ? Math.max(0, l.t + l.ms - t) : 0);

class Glide {
    constructor(hud) {
        this.hud = hud;
        this.xs = new Set();           // the widgets put() has seen
        this.f = null; this.fAt = 0;   // the filtered revs
        this.speed = undefined; this.rev = undefined;      // the last sample's
        this.ranAt = 0;
        this.soon = null; this.late = null;                // the call to come: an immediate, a timer
        this.moving = new Set();       // without animations: what is still on its way
        this.timer = null;
    }

    stop() {
        clearImmediate(this.soon); clearTimeout(this.late); clearTimeout(this.timer);
        this.soon = this.late = this.timer = null;
        this.moving.clear(); this.xs.clear();
    }

    /** Never draws inside the caller: that is the car's own callback. */
    sample(d, now) {
        const kind = d.rpm !== this.rev ? REVS : d.speed !== this.speed ? BOTH : 0;
        if (!kind) return;
        this.speed = d.speed; this.rev = d.rpm;
        if (this.soon || this.late) return;
        let any = false;
        this.xs.forEach((x) => { if (TYPES[x.w.type] >= kind) any = true; });
        if (!any) return;
        const wait = now >= this.ranAt ? GAP_MS - (now - this.ranAt) : 0;
        const go = () => { this.soon = this.late = null; this.ranAt = Steady.now(); this.hud._guard('pointers', () => this.hud._pointersNow()); };
        if (wait > 0) this.late = setTimeout(go, wait); else this.soon = setImmediate(go);
    }

    /** Drawn at a sample just now: a tick has nothing to add. */
    fresh(now) { return now >= this.ranAt && now - this.ranAt < GAP_MS - 4; }
    each(fn) { this.xs.forEach((x) => { if (!this._up(x)) this.xs.delete(x); else if (TYPES[x.w.type] && x.vis !== false) fn(x); }); }
    /** Its layer still there: not one of a theme that is gone. */
    _up(x) { return !!this.hud.widgets && this.hud.widgets.get(x.w.id) === x; }

    rpm(raw, now) {
        const dt = Math.max(0, Math.min(500, now - this.fAt));
        this.fAt = now;
        if (!isNum(raw)) return (this.f = null);
        if (this.f === null) return (this.f = raw);
        const d = raw - this.f, slow = RPM_SLOW_MS * (1 - Math.abs(d) / RPM_BAND);
        return (this.f = slow > 1 ? this.f + d * (1 - Math.exp(-dt / slow)) : raw);
    }

    put(x, name, vals, now, force, gone, span) {
        const all = x.glide || (x.glide = {}), was = all[name], n = vals.length;
        if (!was || force) {
            all[name] = { x, name, gone: !!gone, anim: 0, at: now, mark: vals, markAt: -1e9, lines: vals.map((v) => ({ a: v, b: v, t: now, ms: 0, gap: 0, last: 0 })) };
            this.xs.add(x);
            if (was) this.moving.delete(was);
            x.c.uniform(x.ref, name, vals.map(short));
            if (was && was.anim) x.c.stop(x.ref, was.anim);     // back to the uniform's own value, just set
            return;
        }
        const p = was, lines = p.lines, cut = !!gone || p.gone, size = span || 1;
        // at rest until it is REST away from where it came to rest; from then on every little step helps an even motion
        for (let i = 0; i < n; i++) if (Math.abs(vals[i] - p.mark[i]) >= REST * size) { p.mark = vals; p.markAt = now; break; }
        const least = (Math.abs(now - p.markAt) < REST_AFTER_MS ? FINE : REST) * size;
        let go = false, jump = false;
        for (let i = 0; i < n; i++) {
            const v = vals[i], b = lines[i].b;
            if (v === b) continue;
            if (cut || v < 0 || b < 0) jump = true;
            else if (v === 0 || Math.abs(v - b) >= least) go = true;
        }
        p.gone = !!gone;
        if (!jump && (!go || (now >= p.at && now - p.at < GAP_MS - 4))) return;     // 4: a timer's own slack
        for (let i = 0; i < n; i++) {
            const v = vals[i], l = lines[i];
            if (v === l.b) continue;
            const gap = now - l.last;
            if (gap > 0 && gap < REST_AFTER_MS) l.gap = l.gap ? l.gap + (gap - l.gap) * 0.25 : gap;      // evened out; a pause says nothing
            l.last = now;
            l.a = cut || v < 0 || l.b < 0 ? v : at(l, now);
            l.b = v; l.t = now;
            l.ms = l.a === v ? 0 : Math.max(RUN_MIN_MS, Math.min(RUN_MAX_MS, Math.round(l.gap)));
        }
        p.at = now;
        if (x.c.curves === true && !x.c.noGlide) this._animate(p, now);
        else if (jump || !this.timer || !this.moving.has(p)) this._step(p, now);      // else its next step shows the new way
    }

    /** What is left of every line as one animation: a key now, one at each line's end. */
    _animate(p, now) {
        const ends = [];
        p.lines.forEach((l) => { const e = left(l, now); if (e > 0 && ends.indexOf(e) < 0) ends.push(e); });
        if (ends.length > 1) ends.sort((a, b) => a - b);
        if (!ends.length) ends.push(1);        // a value that comes or goes: there from the first key on
        let keys = '';
        for (let k = -1; k < ends.length; k++) {
            const t = k < 0 ? 0 : ends[k];
            keys += (k < 0 ? '' : ' ') + t + ':';
            for (let i = 0; i < p.lines.length; i++) keys += (i ? ',' : '') + short(at(p.lines[i], now + t));
        }
        p.anim = p.x.c.animate(p.x.ref, { property: 'uniform', name: p.name, keys, anim: p.anim, rest: p.lines.map((l) => short(l.b)) });
        this.moving.delete(p);
    }

    /** Without animations: where the lines are a step from now, and again every STEP_MS until they are at their ends. */
    _step(p, now) {
        const c = p.x.c;
        c.uniform(p.x.ref, p.name, p.lines.map((l) => (left(l, now) > STEP_MS ? short(at(l, now + STEP_MS)) : short(l.b))));
        if (p.anim) { c.stop(p.x.ref, p.anim); p.anim = 0; }
        if (p.lines.some((l) => left(l, now) > STEP_MS)) this.moving.add(p); else this.moving.delete(p);
        if (this.moving.size && !this.timer) this.timer = setTimeout(() => { this.timer = null; this.hud._guard('pointers', () => this._run()); }, STEP_MS);
    }
    _run() {
        const now = Steady.now();
        Array.from(this.moving).forEach((p) => { if (p.x.glide[p.name] === p && this._up(p.x)) this._step(p, now); else this.moving.delete(p); });
    }

    /** One of ours refused: this connection goes on with uniforms until it is made again (another service, another hello). */
    refused(c) {
        if (c.noGlide) return;
        c.noGlide = true;
        c.once('disconnected', () => { c.noGlide = false; });
        const now = Steady.now();
        this.xs.forEach((x) => { if ((x.c.base || x.c) === c && this._up(x)) Object.keys(x.glide).forEach((k) => { if (x.glide[k].anim) this._step(x.glide[k], now); }); });
    }
}

Glide.TYPES = TYPES;
Glide.LIMITS = { RUN_MIN_MS, RUN_MAX_MS, GAP_MS, STEP_MS, FINE, REST, REST_AFTER_MS, RPM_BAND, RPM_SLOW_MS };
module.exports = Glide;
