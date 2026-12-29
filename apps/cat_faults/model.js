'use strict';
/**
 * model.js - what the page shows and what its buttons do: one read, one entry, the confirmation, the clear and the read
 * after it, the example. It draws nothing (page.js) and decides nothing about what may be sent (link.js, clear.js): a
 * button that they refuse gives a reason to show.
 *
 *   shown      the list on the page: a read, or the last one of the history until there is a new one. old: true: it is of
 *              before, and nobody knows what is there now (_age())
 *   busy       null | 'reading' | 'preparing' (the read before a clear) | 'clearing' | 'checking' (the read after it)
 *   trouble    why the last try gave no list, or null: link.js why(), 'nobody', 'cut'. A good list stays where it is.
 *   asked      the confirmation that is open: { target, hold: hold.js | null, saved: its list is on the disk, trouble }, or null
 *   progress   { step, a, n, of, stopping } while it clears
 *   result     { target, run, out, after, mono, old } afterwards, until the page is closed; one that came while it was
 *              closed waits for it
 */
const mono = require('./mono');
const { outcome } = require('./outcome');
const { Demo } = require('./demo');
const { ON } = require('./car_state');

const TICK_MS = 1000;
/** A list older than this is read again before a clear is asked for, and an open question goes stale at the second. */
const ASK_FRESH_MS = 120000, ASK_STALE_MS = 180000;
/** A list or a result on the page speaks of now for so long (clear.js trusts a read for the same time). */
const NOW_MS = 5 * 60000;
/** After a clear the units get a moment before they are read again. */
const SETTLE_MS = 1500;
/** A unit checks some things only while driving, so an empty list this soon after a clear is not yet «no defects». */
const ERASED_MS = 30 * 60000;
/** Reasons of link.js that pass by themselves: nothing was sent. */
const LATER = ['page', 'busy', 'speed', 'moving', 'asleep'];
/** Times before this app was made are of a clock that nobody had set yet. */
const CLOCK_OK_MS = Date.UTC(2026, 11, 1);
const wait = (ms) => new Promise((res) => setTimeout(res, ms));

class Model {
    /** o: { link, clear, history, handoff, car, screen, settings, log, changed(): the page draws again } */
    constructor(o) {
        Object.assign(this, { link: o.link, history: o.history, handoff: o.handoff, car: o.car, screen: o.screen, settings: o.settings, log: o.log, changed: o.changed || (() => {}) });
        this.real = { read: (x) => o.link.read(x), entry: (a, code) => o.link.entry(a, code), last: () => o.link.last(), clear: o.clear };
        this.demo = null;
        this.busy = null;
        this.heard = 0;
        this.trouble = null;
        this.want = false;
        this.asked = null;
        this.progress = null;
        this.result = null;
        this.entries = new Map();
        this.timer = null;
        this.beat = 0;
        this.from = 0;                           // the beat at which the page was opened
        const old = this.history.items.find((x) => x.k !== 'clear');
        this.shown = old ? Model.ofItem(old) : null;
    }
    /** A list of the history as the page shows one. */
    static ofItem(x) {
        return { at: x.at, scope: x.scope, state: x.s, old: true, units: x.u.map((u) => ({ a: u[0], type: u[1], how: u[2] })), list: x.l.map((e) => ({ a: e[0], code: e[1], st: e[2] })) };
    }
    engine() { return this.demo || this.real; }

    /* ---------------- the page opens and closes ---------------- */
    opened() {
        this.want = true;
        this.trouble = null;
        this.from = this.beat;
        this.handoff.opened();
        // shared memory is empty after a restart of the head unit, and nobody may have looked before it
        const last = this.history.items.find((i) => i.k !== 'clear');
        if (last && !this.handoff.there()) this.handoff.publish(Object.assign(Model.ofItem(last), { complete: true }), this.history.cleared);
        this._know();
        this._age(true);
        if (this.timer === null) this.timer = setInterval(() => this.tick(), TICK_MS);
        this.tick();
    }
    closed() {
        if (this.timer !== null) { clearInterval(this.timer); this.timer = null; }
        this.want = false;
        this.asked = null;
        if (!this.busy) { this.result = null; this.endDemo(); }
    }
    /**
     * What the page shows was so when it was read. It is not known any more, and is not said in the present, once the car
     * has moved, five minutes are over, the page was closed in between or a new read did not come through (of: sure).
     */
    _age(sure) {
        if (this.demo) return;
        const old = (x) => !!x && !x.old && (sure || this.car.standing() === false || mono() - x.mono > NOW_MS);
        if (old(this.shown)) this.shown = Object.assign({}, this.shown, { old: true });
        if (old(this.result)) this.result = Object.assign({}, this.result, { old: true });
    }
    /**
     * Once a second while the page is open: the car's speed and rpm (no request to a unit), new texts, the first read (it
     * waits a moment for the car's state, which a read keeps). A car that was locked and left is not asked anything.
     */
    tick() {
        this.beat++;
        if (!this.busy) this._age(false);
        if (this.link.asleep()) this.changed();
        else this.car.refresh().then(() => {
            if (this.want && !this.demo && !this.busy && this.screen.front() && this.car.standing() === true && (this.car.state() !== null || this.beat - this.from > 3)) this.read();
            this.changed();
        });
        if (this.beat % 3 === 1 && this.handoff.take((k) => this._asked(k))) this.changed();
    }
    /** Is '<address>:<CODE>' an entry that this app has read? */
    _asked(k) {
        const i = k.indexOf(':'), a = Number(k.slice(0, i)), code = k.slice(i + 1);
        return this.history.items.some((x) => (x.l || []).some((e) => e[0] === a && e[1] === code));
    }

    /** Why there are no words for an entry of the list on the page (Handoff why()), or 'example'. */
    noText(x) {
        if (this.demo) return 'example';
        const newest = this.history.items.find((i) => i.k !== 'clear');
        return this.handoff.why(x.a + ':' + x.code, newest ? newest.at : 0);
    }
    /** Was the list r read so soon after a clear that the units may not have checked everything again? */
    erased(r) {
        if (this.demo) return this.demo.erased;
        return this.history.items.some((i) => i.k === 'clear' && r.at >= i.at && r.at - i.at < ERASED_MS);
    }
    /** Since when the reads in a row have had this entry, when that is longer than an hour before the list on the page; else null. */
    since(x) {
        if (this.demo || !this.shown) return null;
        let at = null;
        for (const i of this.history.items) {
            if (i.k === 'clear' || (i.f || i.at) < CLOCK_OK_MS || !i.u.some((u) => u[0] === x.a && u[2] === 'ok')) continue;
            if (!i.l.some((e) => e[0] === x.a && e[1] === x.code)) break;
            at = i.f || i.at;
        }
        return at !== null && this.shown.at - at > 3600000 ? at : null;
    }

    /** The words that are in this app already, for everything that can be on the page: the list and the history. */
    _know() {
        if (this.demo) return;
        const keys = new Set();
        if (this.shown) this.shown.list.forEach((x) => keys.add(x.a + ':' + x.code));
        this.history.items.forEach((i) => { if (i.k !== 'clear') i.l.forEach((e) => keys.add(e[0] + ':' + e[1])); });
        this.handoff.know(this.history.known(), Array.from(keys), () => this.changed());
    }

    /* ---------------- reading ---------------- */
    /** Why the Read button does nothing now, or null. */
    cannotRead() { return this.busy ? 'busy' : this.demo ? null : this.car.standing() === false ? 'moving' : null; }

    async read(as) {
        if (this.busy) return false;
        const demo = this.demo;
        this.want = false;
        this.busy = as || 'reading';
        this.heard = 0;
        this.changed();
        const r = await this.engine().read({ scope: this.settings.get('scope'), known: this.history.known(), onUnit: (n) => { this.heard = n; this.changed(); } });
        this.busy = null;
        if (this.demo !== demo) { this.changed(); return false; }
        if (r.ok) this._good(r.read); else { this.trouble = r.why; this._age(true); }
        this.changed();
        return r.ok;
    }
    _good(read) {
        this.trouble = null;
        this.shown = read;
        this.entries.clear();
        if (this.demo) return;
        this.history.addRead(read);
        this.handoff.publish(read, this.history.cleared);
        this._know();
    }

    /** What the unit kept about an entry: { state: 'asking' | 'done', r }. Asked once per list; what was not allowed to be asked, again when it is. */
    entry(a, code) {
        const k = a + ':' + code, have = this.entries.get(k);
        if (have && !(have.r && LATER.indexOf(have.r.why) >= 0 && this.link.why() === null && !this.busy)) return have;
        const x = { state: 'asking', r: null };
        this.entries.set(k, x);
        this.engine().entry(a, code).then((r) => { x.state = 'done'; x.r = r; this.changed(); });
        return x;
    }

    /* ---------------- clearing ---------------- */
    /**
     * The confirmation for target ('all' or an address) is open: a fresh list first, and it is saved. A list read with the
     * ignition off is not: nothing can be cleared by it, and the gate asks for another one when the ignition is on.
     */
    async ask(target) {
        if (this.busy) return;
        const asked = this.asked = { target, hold: null, saved: false, trouble: null }, e = this.engine(), last = e.last(), why = e.clear.why(target);
        if (why === 'no_read' || why === 'read_old' || !last || mono() - last.mono > ASK_FRESH_MS || !this.shown || this.shown.old) {
            const good = await this.read('preparing');
            if (this.asked !== asked) return;
            if (!good) { asked.trouble = this.trouble === 'moving' || this.trouble === 'asleep' || this.trouble === 'speed' || this.trouble === 'link' ? this.trouble : 'no_read'; this.changed(); return; }
        }
        const fit = this.demo || e.last().state === ON;
        if (fit && !this.demo && !this.history.saveBefore(e.last())) asked.trouble = 'not_saved';
        else { asked.saved = fit && !this.demo; asked.hold = e.clear.confirmation(target); }
        this.changed();
    }
    /** Why the open question cannot be answered with yes now (a reason of clear.js), or null. */
    cannotClear() {
        const q = this.asked;
        if (!q) return 'token';
        if (q.trouble) return q.trouble;
        if (this.busy || !q.hold) return 'busy';
        const e = this.engine(), last = e.last();
        if (last && mono() - last.mono > ASK_STALE_MS) return 'read_old';
        return e.clear.why(q.target);
    }
    cancel() { if (this.asked && this.asked.hold) this.asked.hold.cancel(); this.asked = null; this.changed(); }
    /** The page asks as it draws: held long enough? Then the clear starts; true once. */
    confirmed() {
        const q = this.asked;
        if (!q || !q.hold) return false;
        // something is in the way: what was held or pressed so far is as if it never was
        if (this.cannotClear()) { q.hold.cancel(); return false; }
        const token = q.hold.take();
        if (!token) return false;
        this.asked = null;
        this._clear(token, q.target).catch((e) => { this.log.error('clear: ' + (e && e.stack || e)); this.busy = null; this.changed(); });
        return true;
    }
    stop() { if (this.busy === 'clearing' && this.progress) { this.progress.stopping = true; this.engine().clear.stop(); this.changed(); } }

    async _clear(token, target) {
        const e = this.engine(), demo = this.demo, before = e.last();
        this.result = null;
        this.busy = 'clearing';
        this.progress = { step: target === 'all' ? 'all' : 'unit', a: target === 'all' ? null : target, n: 0, of: new Set(before.list.filter((x) => target === 'all' || x.a === target).map((x) => x.a)).size, stopping: false };
        this.changed();
        const run = await e.clear.run(token, target, (p) => {
            if (p.step !== 'heard') { this.progress.step = p.step; this.progress.a = p.a; }
            this.progress.n = Math.min(p.n, p.of); this.progress.of = p.of;
            this.changed();
        });
        let after = null, out = null;
        if (run.sent) {
            this.busy = 'checking';
            this.heard = 0;
            this.changed();
            await wait(SETTLE_MS * (demo ? demo.speed : 1));
            const r = await e.read({ scope: before.scope, known: this.history.known(), onUnit: (n) => { this.heard = n; this.changed(); } });
            after = r.ok ? r.read : null;
            out = outcome(before, run, after);
            if (!demo) this.history.addClear(run, out);
            // no new list: the one on the page is of before the clear
            if (after) this._good(after); else this._age(true);
        }
        this.result = { target, run, out, after, mono: mono(), old: false };
        this.progress = null;
        this.busy = null;
        if (demo && !this.screen.front()) this.endDemo();
        this.changed();
    }

    /* ---------------- the example ---------------- */
    startDemo(speed) {
        if (this.busy || this.demo) return;
        this.keep = { shown: this.shown, trouble: this.trouble };
        this.demo = new Demo(this.screen, speed);
        this.shown = null; this.trouble = null; this.result = null; this.want = false;
        this.entries.clear();
        return this.read();
    }
    endDemo() {
        if (!this.demo) return;
        this.demo = null; this.asked = null; this.result = null; this.progress = null;
        this.shown = this.keep.shown; this.trouble = this.keep.trouble;
        this.entries.clear();
        this.want = this.screen.front();
        this.changed();
    }
}

module.exports = { Model };
