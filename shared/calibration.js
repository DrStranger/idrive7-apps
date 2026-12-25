'use strict';
/**
 * Calibration probes for the car photos (hud.js types "swatch" and "swatchimg", each app's grid layout).
 *
 * The same picture drawn two ways, so one photo settles the colour curve of each path:
 *   SWATCH        a GLSL ES 1.00 fragment shader for an "effect" layer (drawn by the car's GPU)
 *   swatchImage   the identical picture painted into a straight-RGBA Buffer for an "image" layer
 * Top half: u_n grey steps 0.0 .. 1.0, left to right, each a solid block. Bottom half: four test
 * colours, the M theme's navy and three dark greys, (0.014,0.027,0.05), (0.055,0.105,0.155),
 * (0.1,0.1,0.1), (0.25,0.25,0.25). If the two strips photograph differently, the effect and image
 * paths are not on the same curve (gamma, premultiplied alpha, or a colour-space conversion).
 *
 * 0.39.0, the test over BMW's dials (layout "bmwdials", DialsTest below): can the phone's map lie over the whole cluster
 * with BMW's own scales seen through it? Four green stripes over BMW's left dial, each with its left half made see-through
 * another way (PROBE draws the stripes and the masks):
 *   A  the shader writes alpha 0 there (a theme's map window is made so: the control)
 *   B  an opaque stripe with a mask layer over it that multiplies what lies under it by alpha 0 (custom blend factors)
 *   C  the same with a slope 0..1: the upper half multiplies colour and alpha, the lower half alpha only
 *   D  an opaque stripe with cluster-render's cut-outs in it (two, a step between them)
 * Only a photo of the car answers it: the bench has no BMW dials under the layers. A cluster-render whose hello has no
 * render_state / cutout is sent nothing for B, C / D, and the picture says "no" beside the letter.
 */
const TEST_COLOURS = [[0.014, 0.027, 0.05], [0.055, 0.105, 0.155], [0.1, 0.1, 0.1], [0.25, 0.25, 0.25]];

const SWATCH = `// Calibration swatch for a cluster-render "effect" layer (GLSL ES 1.00): u_n grey steps 0..1 across
// the top half, four dark test colours across the bottom half. v_uv (0,0) is the top-left.
precision mediump float;
varying vec2 v_uv;
uniform vec2 u_size;
uniform float u_n;

void main() {
    vec2 p = v_uv * u_size;
    if (p.y < u_size.y * 0.5) {
        float i = min(floor(p.x * u_n / u_size.x), u_n - 1.0);
        float g = u_n > 1.0 ? i / (u_n - 1.0) : 1.0;
        gl_FragColor = vec4(g, g, g, 1.0);
    } else {
        float i = min(floor(p.x * 4.0 / u_size.x), 3.0);
        vec3 c = vec3(0.25, 0.25, 0.25);
        if (i < 0.5) c = vec3(0.014, 0.027, 0.05);
        else if (i < 1.5) c = vec3(0.055, 0.105, 0.155);
        else if (i < 2.5) c = vec3(0.1, 0.1, 0.1);
        gl_FragColor = vec4(c, 1.0);
    }
}
`;

const PROBE = `// The test over BMW's dials (GLSL ES 1.00): u_color, its alpha times a slope from u_ends.x to u_ends.y
// between u_edge.x and u_edge.y of the width (the two edges together: a step there).
precision mediump float;
varying vec2 v_uv;
uniform vec4 u_color;
uniform vec2 u_ends;
uniform vec2 u_edge;

void main() {
    float k = clamp((v_uv.x - u_edge.x) / max(u_edge.y - u_edge.x, 0.002), 0.0, 1.0);
    gl_FragColor = vec4(u_color.rgb, u_color.a * mix(u_ends.x, u_ends.y, k));
}
`;

/** The swatch as straight RGBA (w*h*4 bytes): the same steps and colours as SWATCH. */
function swatchImage(w, h, n) {
    const steps = n > 1 ? Math.floor(n) : 1;
    const buf = Buffer.alloc(w * h * 4, 0);
    const half = Math.floor(h / 2);
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const o = (y * w + x) * 4;
            if (y < half) {
                const i = Math.min(Math.floor(x * steps / w), steps - 1);
                const g = Math.round(255 * (steps > 1 ? i / (steps - 1) : 1));
                buf[o] = g; buf[o + 1] = g; buf[o + 2] = g;
            } else {
                const c = TEST_COLOURS[Math.min(Math.floor(x * 4 / w), 3)];
                buf[o] = Math.round(255 * c[0]); buf[o + 1] = Math.round(255 * c[1]); buf[o + 2] = Math.round(255 * c[2]);
            }
            buf[o + 3] = 255;
        }
    }
    return buf;
}

const DIALS = 'bmwdials';
const DIALS_MS = 5 * 60 * 1000;     // the test's longest showing: photos take a minute, and it may not be forgotten over BMW's dials
const SILENT_MS = 5000;             // ... no speed and no revs from the car for so long: its P and 0 km/h may be old
const DIALS_RPM = 2500;             // ... revs of a car being driven (a cold idle is under 1500)
const mono = () => { const t = process.hrtime(); return t[0] * 1000 + t[1] / 1e6; };

/**
 * The test over BMW's dials on the cluster's engine h (hud.js): it stands in for the theme (h._layoutName) while it is on.
 * Never a setting, never on disk, off at every start. Only while the car stands with the lever in P and still sends its
 * speed or revs (parkedWhy() alone goes by the last lever and speed heard, however old). It ends by itself when the car
 * moves, revs as when driven or the lever leaves P, SILENT_MS after the last speed or revs from the car, on any warning
 * of BMW (an open door is one; with the setting for them off too), when a connection to cluster-render is lost, when
 * another app takes the screen or the car switches off, when a theme is picked, when the page's view closes (page_dev.js)
 * and after DIALS_MS. Then the driver's own theme is drawn again.
 */
class DialsTest {
    constructor(h) { this.h = h; this.on = false; this.last = null; this.at = 0; }
    /** Why it can't show now: 'off' (not connected), 'held' (the screen is not ours), 'moving', 'notP', 'silent' (nothing
     *  from the car now), 'real' (a warning of BMW is up); null: it can. */
    why() {
        const h = this.h;
        if (!h.client.ready) return 'off';
        if ((h.screen && h.screen.yielded) || h.claimBy || h.vstate.hold()) return 'held';
        try { return h.alertsDemo.parkedWhy() || this._car() || (h.alerts._real() ? 'real' : null); } catch (e) { return 'notP'; }
    }
    _car() {
        const car = this.h.alertsDemo.car, heard = Math.max(car.speedSampleAt || 0, car.rpmSampleAt || 0);
        if (!heard || mono() - heard > SILENT_MS) return 'silent';
        return (car.live || {}).rpm > DIALS_RPM ? 'moving' : null;
    }
    start() {
        if (this.on) return true;
        const h = this.h, why = this.why(), c = h.client;
        if (why) { h.log.info('dials test: not now (' + why + ')'); this.last = why; return false; }
        if (h.demo && h.demo.playing()) h.demo.stop('the dials test');
        this.on = true; this.last = null; this.at = mono();
        h._brokenForget();
        h._rebuild();
        if (h.activeName !== DIALS || h.problem) { this.stop('broken'); return false; }
        h.log.info('dials test: on (cluster-render ' + (c.backend || '-') + ', render_state ' + (c.renderState === true ? 1 : 0) + ', cutout ' + (c.cuts === true ? 1 : 0) + ')');
        return true;
    }
    /** Its layers and cut-outs go at once, whatever keeps a rebuild waiting; then the driver's theme is made again. */
    stop(why) {
        if (!this.on) return;
        this.on = false; this.last = why;
        this.h.log.info('dials test: off (' + why + ')');
        this.h._takeDown();
        this.h._rebuild();
    }
    /** Every tick: true when it just ended. */
    check() {
        const why = !this.on ? null : mono() - this.at > DIALS_MS ? 'time' : this.why();
        if (!why) return false;
        this.stop(why);
        return true;
    }
}

module.exports = { SWATCH, PROBE, swatchImage, TEST_COLOURS, DIALS, DialsTest };
