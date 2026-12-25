'use strict';
/**
 * screen.js - is the page open and in front? Nothing is read or cleared when it is not. Each opening is a visit with a
 * number of its own: a clear asks for a read of the same visit.
 */
const NAME = 'MAIN';

class Screen {
    /** ui: the kit's (kit/runtime/mgu.js Ui). onChange(open): called when the page opens and closes. */
    constructor(ui, onChange) {
        this.ui = ui;
        this.n = 0;
        this.open = false;
        const set = (v) => {
            if (this.open === !!v) return;
            this.open = !!v;
            if (v) this.n++;
            if (onChange) onChange(this.open);
        };
        if (ui.onVisible) ui.onVisible((name, v) => { if (name === NAME) set(v); });
        this._first = () => set(ui.isVisible(NAME));
    }
    /** After everything is made: the page may be open already. */
    start() { this._first(); }
    /** Open, and nothing of the head unit's over it (a call, a warning). */
    front() { return this.open && this.ui.isVisible(NAME) === true && (typeof this.ui.hasFocus !== 'function' || this.ui.hasFocus(NAME) !== false); }
    visit() { return this.n; }
}

module.exports = { Screen };
