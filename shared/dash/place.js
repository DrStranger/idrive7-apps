'use strict';
/**
 * Where an own dashboard may draw, in the cluster's px (1920x720, y down). The numbers were measured from car photos for
 * the built-in themes and live in shared/visible.js (HOOD, BELT, CAMERA) and design/genlib.py (GEAR_WIN); they are repeated here so that
 * this folder needs nothing from outside (the server and the site take it alone). tools/dash_check.js compares them.
 */
const SIZE = [1920, 720];
const FIELD_H = 660;                            // the dashboard's own field ends here; under it is the bottom strip
const HOOD = [
    [0, 273], [100, 138], [200, 85], [300, 57], [400, 36], [500, 21], [600, 18], [700, 12], [800, 3], [900, 2],
    [1000, 1], [1100, 2], [1200, 5], [1300, 10], [1400, 19], [1500, 37], [1600, 67], [1700, 84], [1800, 128], [1900, 196],
    [1920, 240],
];
const BELT = { x: 587, y: 663, w: 39, h: 37 };          // BMW's seat-belt lamp, drawn over us
const CAMERA = { x: 760, y: 0, w: 400, h: 110 };        // the driver attention camera of newer cars hides this; which car a file is for, it does not say
const GEAR = { x: 1380, y: 660, w: 80, h: 60 };         // the window left open over BMW's own gear letter

/** The first y the driver sees at x: the hood hides what is above. */
function hoodY(x) {
    if (x <= 0) return HOOD[0][1];
    for (let i = 1; i < HOOD.length; i++) {
        const a = HOOD[i - 1], b = HOOD[i];
        if (x <= b[0]) return a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]);
    }
    return HOOD[HOOD.length - 1][1];
}
/** How many px of a rectangle's top edge the hood hides, at its worst point (0: none). */
function underHood(r) {
    let d = 0;
    for (let i = 0; i <= 8; i++) d = Math.max(d, hoodY(r.x + r.w * i / 8) - r.y);
    return Math.ceil(Math.max(0, d));
}
const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const covers = (a, b) => a.x <= b.x && a.y <= b.y && a.x + a.w >= b.x + b.w && a.y + a.h >= b.y + b.h;
/** Whether b lies wholly inside a whose corners are rounded with radius r (a shape without a hollow: its four corners decide). */
function holds(a, r, b) {
    if (!covers(a, b)) return false;
    return !(r > 0) || [[b.x, b.y], [b.x + b.w, b.y], [b.x, b.y + b.h], [b.x + b.w, b.y + b.h]].every((p) => {
        const dx = Math.max(a.x + r - p[0], p[0] - (a.x + a.w - r), 0), dy = Math.max(a.y + r - p[1], p[1] - (a.y + a.h - r), 0);
        return dx * dx + dy * dy <= r * r;
    });
}

module.exports = { SIZE, FIELD_H, HOOD, BELT, GEAR, CAMERA, hoodY, underHood, hit, covers, holds };
