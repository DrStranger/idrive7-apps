'use strict';
/**
 * hold.js - "I mean it": a button held for 2 s with a finger, or chosen and then pressed twice with the controller.
 * No timer: the page calls step() as it draws, and only what it has seen counts. A step longer than 150 ms counts as
 * 150, and one longer than 300 ms starts the time anew: while the app stood still, nobody knows whether the finger was
 * there (its "up" may be waiting behind), nor whether two presses were one bounce. clear.js gives the token for a real
 * clear, demo.js its make-believe one.
 */
const mono = require('./mono');

const HOLD_MS = 2000;
/** The controller's two presses: not one bounce, and not one now and one a minute later. */
const PRESS_MIN_MS = 400, PRESS_MAX_MS = 10000;
const STEP_MS = 150, GAP_MS = 300;

/** target: what it is about; make(): the token, called once at most. */
function hold(target, make) {
    let on = false, held = 0, first = null, waited = 0, at = 0, sure = false, given = false;
    const waiting = () => first !== null && mono() - first <= PRESS_MAX_MS;
    const none = () => { on = false; held = 0; first = null; waited = 0; sure = false; };
    return Object.freeze({
        target,
        /** the finger came down on the button */
        down: () => { none(); on = true; at = mono(); },
        /** it left the button: what was not taken by now is nothing */
        up: () => { none(); },
        /** something came over the page, or the finger slid off: as if never pressed */
        cancel: () => { none(); },
        /** the page draws: the finger is still down, or the second press is waited for */
        step: () => {
            if (!on && first === null) return;
            const t = mono(), d = t - at;
            at = t;
            const more = (n) => (d > GAP_MS ? 0 : n + Math.max(0, Math.min(d, STEP_MS)));
            if (on) { held = more(held); if (held >= HOLD_MS) sure = true; } else waited = more(waited);
        },
        /** how far the hold has come, 0..1 */
        level: () => (on ? Math.min(1, held / HOLD_MS) : 0),
        /** the controller pressed the button */
        press: () => {
            if (waiting()) { if (waited >= PRESS_MIN_MS) sure = true; return; }
            none();
            first = at = mono();
        },
        /** pressed once with the controller, waiting for the second press */
        armed: waiting,
        /** the token once it is sure, else null */
        take: () => {
            if (!sure || given) return null;
            given = true;
            return make();
        },
    });
}

module.exports = { hold, HOLD_MS };
