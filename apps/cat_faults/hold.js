'use strict';
/**
 * hold.js - "I mean it": a button held for 2 s with a finger, or chosen and then pressed twice with the controller.
 * No timer: the page asks take() as it draws. clear.js gives the token for a real clear, demo.js its make-believe one.
 */
const mono = require('./mono');

const HOLD_MS = 2000;
/** The controller's two presses: not one bounce, and not one now and one a minute later. */
const PRESS_MIN_MS = 400, PRESS_MAX_MS = 10000;

/** target: what it is about; make(): the token, called once at most. */
function hold(target, make) {
    let since = null, first = null, sure = false, given = false;
    const held = () => (since === null ? 0 : mono() - since);
    return Object.freeze({
        target,
        /** the finger is on the button */
        down: () => { first = null; if (since === null) since = mono(); },
        /** it left the button */
        up: () => { if (held() >= HOLD_MS) sure = true; since = null; },
        /** something came over the page, or the finger slid off: as if never pressed */
        cancel: () => { since = null; first = null; sure = false; },
        /** how far the hold has come, 0..1 */
        level: () => Math.max(0, Math.min(1, held() / HOLD_MS)),
        /** the controller pressed the button */
        press: () => {
            const t = mono();
            if (first !== null && t - first >= PRESS_MIN_MS && t - first <= PRESS_MAX_MS) sure = true;
            else if (first === null || t - first > PRESS_MAX_MS) first = t;
        },
        /** pressed once with the controller, waiting for the second press */
        armed: () => first !== null && mono() - first <= PRESS_MAX_MS,
        /** the token once it is sure, else null */
        take: () => {
            if (held() >= HOLD_MS) sure = true;
            if (!sure || given) return null;
            given = true;
            return make();
        },
    });
}

module.exports = { hold, HOLD_MS };
