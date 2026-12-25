'use strict';
/**
 * client.cjs - where the engine's drawing goes on the page: it takes the calls hud.js makes to the cluster's renderer
 * and keeps what they describe, for the compositor (compositor.ts) to draw. In the car the same calls go over a socket.
 *
 * Our own code, written from the calls hud.js makes and from what it needs back (the events ready and hello, the
 * handles). The car's client is another project's under another licence (MPL-2.0) and never comes to the page:
 * vite-car.js refuses to build with it, and tools/dash_stage_check.js looks for it in the bundle.
 *
 * A "layer" here is { ref, kind: 'image' | 'effect' | 'asset', seq, o: { target, klass, z, x, y, w, h, visible, ... },
 * buf (its pixels: 4 bytes a pixel, 1 for an asset), patches: [{ x, y, w, h, px }] | null, uniforms, binds, stamp }.
 * patches are the pixels that changed since the compositor last took them (take()); null means all of them.
 *
 * Every message can be listened to: ClusterRender.tap = (connection, name, args) => {} (the check's hashes).
 */
let made = 0;                         // layers in the order they were made, over all connections (equal z: the later on top)

class ClusterRender {
    constructor(app) {
        this.app = app;
        this.no = 0;                  // the connection's number, for the tap (rig.cjs sets it)
        this.on_ = {};
        this.ready = false;
        this.backend = 'page';
        this.hostLayers = true;       // it can show the phone's map under a layer
        this.renderState = true;      // it masks one layer by another
        this.cuts = true;             // it leaves holes for BMW's own lamps
        this.quarantined = false;
        this.layers = new Map();      // ref -> layer (the assets too)
        this.hosts = new Map();       // target -> { into, x, y, w, h, src_x, src_y, src_w, src_h }
        this.holes = [];              // cut-outs: { x, y, w, h } or null, by their number
        this.next = 1;
        this.sent = 0;                // bytes of pixels sent, for the load
        this.changes = 0;             // messages so far: the same number means the same picture
    }

    on(name, fn) { (this.on_[name] || (this.on_[name] = [])).push(fn); return this; }
    emit(name, ...a) { (this.on_[name] || []).forEach((fn) => fn(...a)); }
    _tell(name, args) { this.changes++; if (ClusterRender.tap) ClusterRender.tap(this.no, name, args); }

    connect() {
        if (this.ready) return;
        this.emit('hello', { panel: [1920, 720] });
        this.ready = true;
        this.emit('ready');
    }
    close() { this.changes++; this.ready = false; this.layers.clear(); this.hosts.clear(); this.holes = []; }
    status() { /* its answer is for the car's log */ }

    _add(kind, o) {
        const ref = this.next++;
        this._tell(kind, [ref, o]);
        const depth = kind === 'asset' ? 1 : 4;
        const pw = kind === 'image' ? o.iw || o.w : o.w, ph = kind === 'image' ? o.ih || o.h : o.h;
        this.layers.set(ref, { ref, kind, seq: ++made, o: Object.assign({}, o), pw, ph, depth,
            buf: kind === 'effect' ? null : new Uint8Array(pw * ph * depth), patches: null, filled: false, uniforms: {}, binds: {}, stamp: 0, gl: null });
        return ref;
    }
    image(o) { return this._add('image', o); }
    effect(o) { return this._add('effect', o); }
    asset(o) { return this._add('asset', o); }

    /** Pixels for an image or an asset: rects null means all of it, else the rects' rows one after another in buf. */
    pixels(ref, rects, buf) {
        const l = this.layers.get(ref);
        if (!l || !l.buf) return false;
        this._tell('pixels', [ref, rects, buf]);
        this.sent += buf.length;
        l.filled = true;
        if (!rects) {
            l.buf.set(buf.length > l.buf.length ? buf.subarray(0, l.buf.length) : buf);
            l.patches = null; l.stamp++;
            return true;
        }
        const d = l.depth, whole = l.stamp === 0 || l.patches === null || l.patches.length > 60;
        let off = 0;
        rects.forEach((r) => {
            const n = r.w * d, px = whole ? null : new Uint8Array(n * r.h);
            for (let y = 0; y < r.h; y++, off += n) {
                const row = buf.subarray(off, off + n);
                l.buf.set(row, ((r.y + y) * l.pw + r.x) * d);
                if (px) px.set(row, y * n);
            }
            if (px) l.patches.push({ x: r.x, y: r.y, w: r.w, h: r.h, px });
        });
        if (whole) l.patches = null;
        l.stamp++;
        return true;
    }

    set(ref, o) {
        const l = this.layers.get(ref);
        if (!l) return false;
        this._tell('set', [ref, o]);
        Object.assign(l.o, o);
        return true;
    }
    uniform(ref, name, v, o) {
        const l = this.layers.get(ref);
        if (!l) return false;
        this._tell('uniform', [ref, name, v, o || null]);
        l.uniforms[name] = { v: Array.from(v), n: (l.uniforms[name] ? l.uniforms[name].n : 0) + 1 };
        return true;
    }
    bind(ref, name, asset) {
        const l = this.layers.get(ref);
        if (!l) return false;
        this._tell('bind', [ref, name, asset]);
        l.binds[name] = asset;
        return true;
    }
    drop(ref) { this._tell('drop', [ref]); return this.layers.delete(ref); }

    /** The phone's map under this connection's layers: its part src_* of the phone's picture over x, y, w, h. */
    host(into, o) {
        this._tell('host', [into, o]);
        this.hosts.set(o.target, Object.assign({ into }, o));
        return true;
    }
    unhost(target) { this._tell('unhost', [target]); return this.hosts.delete(target); }
    /** A hole no layer draws in (BMW's own lamps show there); r null closes hole number i. */
    cutout(target, r, i) {
        this._tell('cutout', [target, r, i || 0]);
        this.holes[i || 0] = r ? Object.assign({}, r) : null;
        return true;
    }

    /** The compositor has uploaded a layer's pixels: from here on only what changes. */
    static taken(l) { l.patches = []; }
}
ClusterRender.tap = null;

module.exports = { ClusterRender, DEFAULT_PATH: '' };
