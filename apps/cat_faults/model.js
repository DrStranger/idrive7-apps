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
/** Reasons of link.js that pass by themselves: nothing was sent. 'link' (another app had the transport): asked again no sooner than LINK_MS after it. */
const LATER = ['page', 'busy', 'speed', 'moving', 'asleep', 'link'], LINK_MS = 15000;
/** Reasons why a read gave no list that end when the driver switches the ignition on: it is read again by itself then. */
const TILL_ON = ['nobody', 'speed', 'asleep'];
/** Ready to drive (condition.js); the units get so many beats to wake up after the ignition came on. */
const READY = 10, WAKE_BEATS = 3;
/** What is in the way of an open question and goes by itself: when it is gone the question is asked anew, with a new read. */
const PASSES = ['speed', 'moving', 'asleep'];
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
        this.until = null;                       // car.turns() of a read that nobody answered: the next one waits for the ignition to come on
        this.onAt = null;                        // the beat at which it was seen on since
        this.asked = null;
        this.progress = null;
        this.result = null;
        this.monos = new Map();                  // of this run's reads and clears: their time (at) -> the same on the clock that nobody sets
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
        this.until = null;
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
     * waits a moment for the car's state, which a read keeps), another one when the last gave nothing for want of the
     * ignition and it is on now (_on()), and an open question again when what was in its way is gone. A car that was locked
     * and left is not asked anything.
     */
    tick() {
        this.beat++;
        if (!this.busy) this._age(false);
        if (this.link.asleep()) this.changed();
        else this.car.refresh().then(() => {
            const q = this.asked, may = !this.demo && !this.busy && this.screen.front() && this.car.standing() === true;
            if (may && q) { if (PASSES.indexOf(q.trouble) >= 0 && this.link.why() === null) this.ask(q.target); } else if (this._on() && may && this.want && (this.car.state() !== null || this.beat - this.from > 3)) this.read();
            this.changed();
        });
        if (this.beat % 3 === 1 && this.handoff.take((k) => this._asked(k))) this.changed();
    }
    /**
     * May it read by itself? After a read that nobody answered not again and again: once the ignition has come on since (and
     * the units had a moment), or the car has driven.
     */
    _on() {
        if (this.until === null) return true;
        if (this.car.standing() === false) { this.until = null; return true; }
        const s = this.car.state();
        if ((s !== ON && s !== READY) || this.car.turns() === this.until) { this.onAt = null; return false; }
        if (this.onAt === null) this.onAt = this.beat;
        return this.beat - this.onAt >= WAKE_BEATS;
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
    /**
     * Was the list r read so soon after a clear that the units may not have checked everything again? The car's clock may have
     * been set in between (it is wrong after a flat battery): within this run of the app a clock that nobody sets counts, else
     * the history's order says which came first; of a clear dated far after the read nobody knows how long ago it was.
     */
    erased(r) {
        if (this.demo) return this.demo.erased;
        const items = this.history.items, own = items.findIndex((x) => x.k !== 'clear' && x.at === r.at), m = r.mono === undefined ? this.monos.get(r.at) : r.mono;
        return items.some((i, n) => {
            if (i.k !== 'clear' || !this._wiped(i)) return false;
            const c = this.monos.get(i.at), d = r.at - i.at;
            if (m !== undefined && c !== undefined) return m >= c && m - c < ERASED_MS;
            return own >= 0 ? n > own && Math.abs(d) < ERASED_MS : d >= 0 && d < ERASED_MS;
        });
    }
    /** May this clear of the history have erased anything: a unit confirmed it, nobody can say it of one, or it was cut off? One that every unit refused has not. */
    _wiped(i) {
        const c = this.history.cleared;
        return !!i.open || i.gone.length + i.back.length + i.unsure.length + i.unread.length > 0 || (!!c && c.at === i.at);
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

    /** as: what busy says meanwhile; pressed: the driver asked for it with the button: the units' types are asked again too. */
    async read(as, pressed) {
        if (this.busy) return false;
        const demo = this.demo, turns = this.car.turns();
        this.want = false;
        this.until = null;
        this.busy = as || 'reading';
        this.heard = 0;
        this.changed();
        const r = await this.engine().read({ scope: this.settings.get('scope'), known: this.history.known(), types: !!pressed, onUnit: (n) => { this.heard = n; this.changed(); } });
        this.busy = null;
        if (this.demo !== demo) { this.changed(); return false; }
        if (r.ok) this._good(r.read);
        else {
            this.trouble = r.why;
            this._age(true);
            if (!demo && TILL_ON.indexOf(r.why) >= 0 && this.screen.front()) { this.want = true; this.onAt = null; this.until = r.why === 'speed' ? null : turns; }
        }
        // the page was closed while the example was loading
        if (demo && !this.screen.front()) this.endDemo();
        this.changed();
        return r.ok;
    }
    _good(read) {
        this.trouble = null;
        this.shown = read;
        this.entries.clear();
        if (this.demo) return;
        this.monos.set(read.at, read.mono);
        this.history.addRead(read);
        this.handoff.publish(read, this.history.cleared);
        this._know();
    }

    /** What the unit kept about an entry: { state: 'asking' | 'done', r }. Asked once per list; what was not allowed to be asked, again when it is. */
    entry(a, code) {
        const k = a + ':' + code, have = this.entries.get(k);
        if (have && !(have.r && LATER.indexOf(have.r.why) >= 0 && this.link.why() === null && !this.busy && (have.r.why !== 'link' || mono() - have.mono > LINK_MS))) return have;
        const x = { state: 'asking', r: null, mono: 0 };
        this.entries.set(k, x);
        this.engine().entry(a, code).then((r) => { x.state = 'done'; x.r = r; x.mono = mono(); if (this.entries.get(k) === x) this._status(a, code, r); this.changed(); });
        return x;
    }
    /** The unit has just said how the entry stands: the list on the page says the same. A list of before keeps what was true then. */
    _status(a, code, r) {
        const s = this.shown;
        if (!r.ok || r.st === null || !s || s.old || !s.list.some((e) => e.a === a && e.code === code && e.st !== r.st)) return;
        this.shown = Object.assign({}, s, { list: s.list.map((e) => (e.a === a && e.code === code ? Object.assign({}, e, { st: r.st }) : e)) });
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
            // before the read that follows: this clock never stands still, and erased() asks which came first
            if (!demo) this.monos.set(run.at, mono());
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
        this.until = null;
        this.changed();
    }
}

module.exports = { Model };
