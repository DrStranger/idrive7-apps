'use strict';
/**
 * hold.js - "I mean it": a button held for 2 s with a finger and then let go, or chosen and then pressed twice with the
 * controller. No timer: the page calls step() as it draws, and only what it has seen counts. A step longer than 150 ms
 * counts as 150, and one longer than 300 ms starts the time anew: while the app stood still, nobody knows whether the
 * finger was there (its "up" may be waiting behind), nor whether two presses were one bounce.
 *
 * The finger says yes by leaving the button once it is full, not by staying on it: an "up" that is lost looks the same as
 * a finger that stays, and a mere tap must never clear. A full button that nobody lets go of is empty again after 10 s.
 * clear.js gives the token for a real clear, demo.js its make-believe one.
 */
const mono = require('./mono');

const HOLD_MS = 2000;
/** The controller's two presses: not one bounce, and not one now and one a minute later. */
const PRESS_MIN_MS = 400, PRESS_MAX_MS = 10000;
const STEP_MS = 150, GAP_MS = 300;
/** So long a full button waits to be let go. */
const FULL_MS = 10000;

/** target: what it is about; make(): the token, called once at most. */
function hold(target, make) {
    let on = false, held = 0, full = 0, first = null, waited = 0, at = 0, sure = false, given = false;
    const waiting = () => first !== null && mono() - first <= PRESS_MAX_MS;
    const none = () => { on = false; held = 0; first = null; waited = 0; sure = false; };
    const step = () => {
        if (!on && first === null) return;
        const t = mono(), d = t - at;
        at = t;
        const more = (n) => (d > GAP_MS ? 0 : n + Math.max(0, Math.min(d, STEP_MS)));
        if (!on) { waited = more(waited); return; }
        const was = held;
        held = more(held);
        if (held < HOLD_MS) return;
        if (was < HOLD_MS) full = t; else if (t - full > FULL_MS) none();
    };
    return Object.freeze({
        target,
        /** the finger came down on the button */
        down: () => { none(); on = true; at = mono(); },
        /** it was taken off the button: yes when the button was full, else nothing */
        up: () => { step(); const yes = on && held >= HOLD_MS; none(); sure = yes; },
        /** something came over the page, or the finger slid off: as if never pressed */
        cancel: () => { none(); },
        /** the page draws: the finger is still down, or the second press is waited for */
        step,
        /** there is something to draw for: a finger on it, or the second press waited for */
        active: () => on || waiting(),
        /** how far the hold has come, 0..1 (1: it can be let go) */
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
