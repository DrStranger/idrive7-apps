'use strict';
/** screen.cjs - the screen this engine shares with nobody on the page (shared/screen.js talks to the HUD's engine through files). */
class Screen {
    constructor() { this.yielded = false; this.otherName = ''; }
    start() {}
    stop() {}
    beat() {}
    claim() {}
    release() {}
    together() { return true; }
    otherOn() { return false; }
}
module.exports = Screen;
