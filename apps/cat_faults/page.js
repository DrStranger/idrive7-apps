'use strict';
/**
 * page.js - the app's page, in the look of Cat Clusters' (shared/page_style.js). The first one answers three questions at a
 * glance: is something wrong now, may I drive, what to do; what was there before is closed rows. Behind it: the old ones,
 * one entry, the confirmation, the clear as it goes, what came of it, and «Ещё»: the history, the settings, the whole list
 * for a workshop. Codes, addresses and the units' own numbers stand only behind «Для мастера». It draws model.js and
 * presses its buttons; it knows neither the transport nor the clear.
 *
 * Where the kit runs the screen (touch and the controller, cv.own) everything is there. Where the head unit only gets a
 * picture, only the list is: its bar's buttons read and turn pages, and nothing can be cleared (nothing can be held).
 *
 * The button that clears: a finger is followed on it by itself (follow(): the kit tells an app only about a tap), and a
 * tap on it is no press: it fills while it is held, and clears when a full one is let go (hold.js). It is never where the
 * finger was: the buttons that lead to it are in the left column, it is at the right end below.
 *
 * A list or a result that is of before (model.js: old) speaks in the past, with its time, and nothing in it is red.
 *
 * Long lists: a finger drags them; the controller's place on a row brings the row into view (the rows next to the edge
 * are places too, 2 px high, so the knob can go on to them).
 */
const G = require('./kit/gauges');
const themes = require('./kit/themes');
const S = require('./page_style');
const T = require('./text');
const M = require('./meaning');
const { statusWord } = require('./link');

const { C, SZ, X, X1, BW } = S, { L, N } = T;
const W = 1600, H = 520, TOP = 48, LX = 16, LW = 256;
/** So many entries of lost contact, and they stand together in one row. */
const LOST_MIN = 3;
/** What to do (meaning.js careOf()). */
const CARE = { soon: 'careSoon', show: 'careShow', ask: 'careAsk' };
/** There now, there at a check that is of before, not there. */
const CERTAIN = { is: ['isNow', 'isNowThen', 'isWas'], lost: ['lostNow', 'lostNowThen', 'lostWas'] };
/** Signs in others' texts that the kit's fonts have not: they would stand there as «?». */
const PLAIN = { '\u2019': "'", '\u2018': "'", '\u201c': '"', '\u201d': '"', '\u201e': '"', '\u2010': '-', '\u2011': '-', 'ä': 'ae', 'ö': 'oe', 'ü': 'ue', 'Ä': 'Ae', 'Ö': 'Oe', 'Ü': 'Ue', 'ß': 'ss' };
const drawable = (s) => s.replace(/[\u2010\u2011\u2018\u2019\u201c-\u201eäöüÄÖÜß]/g, (c) => PLAIN[c]);
const TAG = { now: C.red, nowLamp: C.red, asks: C.amber, seen: C.amber, open: C.dim, was: C.dim }, THEN = { now: C.amber, nowLamp: C.amber, asks: C.amber, seen: C.dim, open: C.dim, was: C.dim };
/** What stands at the end of an entry's row. */
const wordOf = (x) => { const t = statusWord(x.st); return M.lamp(x) ? (t === 'now' ? 'nowLamp' : 'asks') : t === 'was' && M.unchecked(x) ? 'open' : t; };
Object.assign(themes.THEMES.m_tricolour, S.KIT_THEME);

class Page {
    /** ctx: the kit's; model: model.js; o: { clock: car_clock.js | null, version } */
    constructor(ctx, model, o) {
        this.ctx = ctx;
        this.m = model;
        this.clock = (o && o.clock) || null;
        this.version = (o && o.version) || '';
        this.stack = [{ v: 'main' }];
        this.scroll = {};                 // by view: px scrolled
        this.listed = null;               // the time of the list that is on the first page
        this.area = null;                 // the list on the page now: { key, y0, y1, max }
        this.button2s = null;             // where the button to hold is, while it is there: { x, y, w, h, hold }
        this.finger = null;               // the finger on the page: { x, y, on: on that button, drag }
        this.tapped = 0;                  // when that button was only tapped
        this.focusWas = null;
        this.cuts = 0; this.cutList = [];
        this.own = false;
    }

    start() {
        const ctx = this.ctx;
        this.loop = ctx.loop('MAIN', 4, () => this.render());        // what changes calls kick()
        if (ctx.onLayout) ctx.onLayout(() => this.kick());
        if (ctx.settings.onChange) ctx.settings.onChange(() => this.kick());
        ['BTN_READ', 'BTN_PAGE', 'BTN_SETTINGS'].forEach((b) => { if (ctx.hideButton) ctx.hideButton(b); });
        ctx.ui.onClick('BTN_READ', () => { if (!this.m.cannotRead()) this.m.read('reading', true); });
        ctx.ui.onClick('BTN_PAGE', () => this.turn());
        if (ctx.onBack) ctx.onBack(() => this.back());
        if (ctx.ui.onFocus) ctx.ui.onFocus((name, on) => { if (!on) this.letGo(); this.kick(); });
        if (ctx.ui.onVisible) ctx.ui.onVisible((name, on) => { if (!on) { this.letGo(); if (this.top().v === 'confirm') this.stack.length = 1; } });
        this.follow(ctx.display);
        this.render();
    }
    kick() { if (this.loop && this.loop.kick) this.loop.kick(); }

    /* ---------------- the finger ---------------- */
    /** See every touch before the kit does: the button to hold, and a list that is dragged. */
    follow(display) {
        if (!display || typeof display._touch !== 'function') return;
        const kit = display._touch.bind(display);
        display._touch = (phase, x, y) => {
            let mine = false;
            try { mine = this.touch(phase, x, y, kit); } catch (e) { this.ctx.log.error('page: touch', e); }
            if (mine) return;
            this.inTouch = true;
            try { kit(phase, x, y); } finally { this.inTouch = false; }
        };
        // the controller went to another place: a list may have to follow at once, not with the next frame
        const knob = display._ccu.bind(display);
        display._ccu = (v) => { const was = display.focusKey; knob(v); if (display.focusKey !== was) this.kick(); };
    }
    /** True: the kit does not hear of it. */
    touch(phase, x, y, kit) {
        const b = this.button2s, on = !!b && x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h;
        if (phase === 1) {
            // a new finger, also when the last one's "up" was never told: whatever was held so far is over
            if (b) b.hold.cancel();
            this.finger = { x, y, last: y, on, drag: false };
            if (on) { b.hold.down(); this.beat(); }
        } else if (phase === 2 && this.finger) {
            const f = this.finger;
            if (f.on && !on) { f.on = false; if (b) b.hold.cancel(); }
            const a = this.area;
            if (!f.drag && !f.on && a && a.max > 0 && f.x >= X && f.y >= a.y0 && Math.abs(y - f.y) > 14) { f.drag = true; kit(3, -1e5, -1e5); }
            if (f.drag) { if (a) this.scrollBy(f.last - y); f.last = y; return true; }
            f.last = y;
        } else if (phase === 3 && this.finger) {
            const f = this.finger;
            this.finger = null;
            if (f.on && b && !on) b.hold.cancel();
            else if (f.on && b) {
                const full = b.hold.level() === 1;
                b.hold.up();
                if (!this.settle() && !full) { this.tapped = Date.now(); this.kick(); setTimeout(() => this.kick(), 3100); }
            }
            if (f.drag) return true;
        }
        return false;
    }
    /** Something came between: the button is let go, as if never pressed. */
    letGo() { if (this.button2s) this.button2s.hold.cancel(); this.finger = null; }
    /**
     * While the button is held, or the controller's second press is waited for, the page draws every 33 ms: its bar fills,
     * and only these steps count as time (hold.js). It clears nothing: settle() comes with the finger's "up" from the full
     * button (touch()) or with the controller's second press.
     */
    beat() {
        if (this.beating) return;
        this.beating = true;
        const go = () => {
            const b = this.button2s;
            if (!b || this.top().v !== 'confirm' || !b.hold.active()) { this.beating = false; this.kick(); return; }
            // something is in the way by now: what was held so far is as if it never was
            if (this.m.cannotClear()) b.hold.cancel(); else b.hold.step();
            this.kick();
            setTimeout(go, 33);
        };
        go();
    }
    /** Said yes: the clear starts and its page opens. */
    settle() {
        if (!this.m.confirmed()) return false;
        this.finger = null; this.button2s = null;
        this.stack = [{ v: 'main' }];
        this.kick();
        return true;
    }

    /* ---------------- views ---------------- */
    top() { return this.stack[this.stack.length - 1]; }
    open(v) { this.stack.push(v); if (v.key) this.scroll[v.key] = 0; this.tapped = 0; this.kick(); }
    back() {
        const v = this.top(), m = this.m;
        if (m.busy === 'clearing' || m.busy === 'checking') return true;       // the clear goes on: its own Stop ends it
        if (m.result) { m.result = null; this.stack.length = 1; this.kick(); return true; }
        if (this.stack.length < 2) return false;
        if (v.v === 'confirm') { this.letGo(); m.cancel(); }
        this.stack.pop();
        this.kick();
        return true;
    }
    home() { this.m.result = null; this.stack.length = 1; this.kick(); }
    /** The question. The controller, if it is somewhere, stands on "Do not clear": never on the red button from the last time. */
    ask(target) {
        const d = this.ctx.display;
        if (d && d.focusKey) d.focusKey = 'tgt:keep';
        this.open({ v: 'confirm', target });
        this.m.ask(target);
    }

    time(ms) {
        let off = null;
        try { off = this.clock ? this.clock.offset(ms) : null; } catch (e) { off = null; }
        return T.when(ms, Date.now(), typeof off === 'number' ? off : null);
    }

    render() {
        this.seeFocus();
        const cv = this.ctx.canvas(W, H), m = this.m, bottom = G.pageBottom(cv);
        this.own = cv.own === undefined || cv.own === null ? !!cv.chrome : !!cv.own;
        this.cuts = 0; this.cutList = [];
        const held = this.button2s;
        this.area = null; this.button2s = null;
        cv.clear(C.bg);
        G.frame(cv, this.ctx.theme(), [], -1, m.demo ? [{ text: L('example'), color: '#ffb020' }] : []);
        const v = this.top();
        if (m.busy === 'clearing' || m.busy === 'checking') this.progress(cv, bottom);
        else if (!this.own) this.main(cv, bottom);
        else if (m.result) this.result(cv, bottom, m.result.run, m.result.out, null, m.result.old);
        else if (v.v === 'entry') this.entry(cv, bottom, v);
        else if (v.v === 'confirm') this.confirm(cv, bottom, v);
        else if (v.v === 'history') this.history(cv, bottom);
        else if (v.v === 'past') this.past(cv, bottom, v.item, v);
        else if (v.v === 'settings') this.settings(cv, bottom);
        else if (v.v === 'more') this.more(cv);
        else if (v.v === 'old') this.old(cv, bottom, v);
        else if (v.v === 'tech') this.tech(cv, bottom);
        else this.main(cv, bottom);
        // the button is gone from under the finger: it is let go, and needs a new press when it is back
        if (held && !this.button2s) { held.hold.cancel(); if (this.finger) this.finger.on = false; }
        return this.ctx.ui.image('MAIN_GFX', cv);
    }

    /* ---------------- the first page ---------------- */
    /**
     * The entries of a read as a driver asks for them: now: there now; asks: not there now, but the unit asks for a warning
     * lamp; lost: units that lost contact, when there are many such entries (LOST_MIN); past: all the others. Only what
     * neither is there now nor asks for a lamp is ever put away in lost or past.
     */
    sorted(r) {
        const now = [], asks = [], lost = [], past = [];
        r.list.forEach((x) => (x.st & 1 ? now : M.lamp(x) ? asks : M.lostContact(x, this.mean(x)) ? lost : past).push(x));
        // the airbags, the brakes, the steering first, then the engine, then what our table does not want put off
        const rank = (x) => { const i = M.SAFETY.concat(M.ENGINE).indexOf(x.a), c = M.careOf(x, this.mean(x)); return i >= 0 && i < M.SAFETY.length ? 0 : c === 'soon' ? 1 : i >= 0 ? 2 : c ? 3 : 4; };
        [now, asks].forEach((l) => l.sort((x, y) => rank(x) - rank(y) || x.a - y.a || (x.code < y.code ? -1 : 1)));
        return lost.length >= LOST_MIN ? { now, asks, lost, past } : { now, asks, lost: [], past: r.list.filter((x) => !(x.st & 0x81)) };
    }
    mean(x) { const m = M.meaning(x, T.lang(), this.m.demo ? this.m.demo.texts(T.lang()) : this.m.handoff.texts()); return m.text ? Object.assign({}, m, { text: drawable(m.text) }) : m; }
    unitName(a) { const u = M.unit(a, T.lang()); return u.name || L('unitOf', u.hex); }
    /** One line for an entry: what it is (BMW's own words as BMW's; whole: with the numbers that stand in some of them), or why nobody has said it yet. */
    sentence(x, mean, whole) { return !mean.text ? L('noText_' + this.m.noText(x)) : mean.of === 'bmw' ? L(mean.sure === 'likely' ? 'bmwOther' : 'bmwSays', whole ? mean.text : M.title(mean.text)) : mean.sure === 'likely' ? L('maybe', mean.text) : mean.text; }
    /** What is certain of an entry that only BMW's title is known of, or nothing: whose it is, and whether it is there. */
    certain(x, mean, old) { return L(CERTAIN[M.lostContact(x, mean) ? 'lost' : 'is'][!(x.st & 1) ? 2 : old ? 1 : 0], this.unitName(x.a)); }

    main(cv, bottom) {
        const m = this.m, r = m.shown, no = m.cannotRead(), reading = m.busy === 'reading' || m.busy === 'preparing';
        if (r) {
            const now = r.list.some((x) => x.st & 1), asks = r.list.some(M.lamp), clean = this.none(r).indexOf('noFaults') === 0;
            BIG[clean ? 'tick' : 'engine'](cv, LX + LW / 2, 110, now ? (r.old ? C.amber : C.red) : asks ? C.amber : clean && !r.old ? C.green : C.dim);
            this.note(cv, LX, 190, L('readAt', this.time(r.at)), LW, { size: 20, lines: 2 });
        }
        if (this.own) this.mainButtons(cv, bottom, r, no, reading);
        else this.note(cv, LX, bottom - 100, L('touchHint'), LW, { size: 20, lines: 4 });
        this.body(cv, bottom, r, reading);
    }
    mainButtons(cv, bottom, r, no, reading) {
        const m = this.m, h = 72, gap = 12;
        let y = bottom - 3 * h - 2 * gap - 10;
        const text = no === 'moving' ? L('notMoving') : reading ? L('reading') : r ? L('readAgain') : L('read');
        this.button(cv, LX, y, LW, h, text, () => m.read('reading', true), 'read', { primary: !no, disabled: !!no, size: 22 });
        y += h + gap;
        if (r && r.list.length) S.danger(this, cv, LX, y, LW, h, L(r.list.some((x) => x.st & 0x81) ? 'clearEvery' : 'clearAll'), () => this.ask('all'), 'clear', { disabled: !!m.busy || no === 'moving', size: 22 });
        else if (m.demo) this.button(cv, LX, y, LW, h, L('endExample'), () => { m.endDemo(); this.home(); }, 'endexample', { size: 22 });
        y += h + gap;
        this.button(cv, LX, y, LW, h, L('more'), () => this.open({ v: 'more' }), 'more', { size: 22 });
    }

    /** Why there is no new list: [title, what to do, the same in a few words (the line over a list)], or null. */
    trouble() {
        const m = this.m;
        if (m.busy) return null;
        if (!m.demo && m.car.standing() === false) return [L('notMoving'), L(m.want ? 'movingNote' : 'movingShort'), L(m.want ? 'movingNote' : 'movingShort')];
        const t = m.trouble;
        if (t === 'nobody') return [L('ignition'), L('ignitionNote'), L('ignitionShort')];
        if (t === 'speed') return [L('ignition'), L('speedNote'), L('ignitionShort')];
        if (t === 'asleep') return [L('asleep'), L('asleepNote'), L('ignitionShort')];
        if (t === 'link') return [L('noLink'), L('noLinkNote'), L('noLinkShort')];
        if (t === 'cut' || t === 'page' || t === 'busy') { const press = L('brokeNote', L(m.shown ? 'readAgain' : 'read')); return [L('broke'), press, press]; }
        if (t === 'moving') return [L('broke'), L('movingShort'), L('movingShort')];
        // the page has just been opened, or the car does not say its speed: with the ignition off it never does
        if (m.want && !m.demo) return m.beat > 4 ? [L('ignition'), L('speedNote'), L('ignitionShort')] : [L('waiting'), L('waitingNote'), L('waitingNote')];
        return null;
    }

    body(cv, bottom, r, reading) {
        const m = this.m, t = this.trouble();
        let y = TOP;
        if (reading) y = this.banner(cv, y, L('reading'), m.heard ? N('heard', m.heard) : L('askingAll'), C.blueHi);
        else if (t && r) y = this.banner(cv, y, t[0], t[2], C.amber);
        else if (r && !r.old && r.list.length && M.heard(r).asleep) y = this.banner(cv, y, L('wasOff'), L('wasOffNote'), C.amber);
        if (!r) {
            if (reading) return;
            const w = t || [L('waiting'), L('waitingNote')];
            this.middle(cv, bottom, w[0], w[1], m.car.standing() === false ? 'car' : 'engine', m.demo ? null : [L('showExample'), () => m.startDemo(), 'example']);
            return;
        }
        if (!r.list.length) {
            this.nothing(cv, bottom + (y - TOP), r);
            return;
        }
        // a new list is shown from its top: that is where it says who was not read
        if (this.listed !== r.at) { this.listed = r.at; this.scroll.main = 0; }
        y = this.answer(cv, y, r);
        this.list(cv, 'main', y, bottom, this.plain(cv, r));
    }
    /**
     * The answer in one sentence; under it what to do and when to stop, once for all that has a card; then why there are no
     * words, when that is the same for all of them; and what the answer does not cover: what the units have not checked
     * again, what came and went, and who was not read. Returns the y of what comes next.
     */
    answer(cv, y, r) {
        const now = r.list.filter((x) => x.st & 1), asks = r.list.filter((x) => (x.st & 0x81) === 0x80), quiet = M.heard(r).unread, once = this.once(now.concat(asks)), then = r.old ? 'Then' : '';
        const title = now.length ? N('nowFaults' + then, now.length) : asks.length ? N('askUnits' + then, new Set(asks.map((x) => x.a)).size) : L(this.none(r));
        this.tx(cv, title, X, y + 40, 40, '#ffffff', { font: 'bold', maxW: BW, min: 30 });
        y += 74;
        const say = (s, c) => { this.tx(cv, s, X, y, SZ.note, c, { maxW: BW }); y += 30; };
        if (r.old) say(L('oldList', this.time(r.at)) + ' ' + L('unknownNow'), C.amber);
        if (now.length || asks.length) {
            const care = once.care ? this.tx(cv, L(CARE[once.care]), X, y, SZ.note, C.amber, { font: 'bold', maxW: BW }) + 10 : 0;
            this.tx(cv, L('drive'), X + care, y, SZ.note, C.text, { maxW: BW - care });
            y += 30;
        }
        if (once.why) say(L('noText_' + once.why), C.dim);
        const open = r.list.filter(M.unchecked).length, went = r.list.filter((x) => M.passing(x) && !M.unchecked(x)).length;
        if (went) say(L('passingLine', went), C.dim);
        if (open) say(L('openLine' + then, open), C.dim);
        if (this.m.erased(r) && !r.old) say(L('erasedLine'), C.dim);
        if (quiet.length) say(this.oneLine(cv, quiet), C.amber);
        return y - 13;
    }
    /** What the cards of these entries would all say alike, so that it is said once above them: { care, why }, null: they differ, or it is one card. */
    once(list) {
        const all = list.map((x) => { const mean = this.mean(x); return { care: M.careOf(x, mean), why: mean.text ? null : this.m.noText(x) }; });
        const same = (k) => (all.length > 1 && all.every((v) => v[k] === all[0][k]) ? all[0][k] : null);
        return { care: same('care'), why: same('why') };
    }
    /** Who was not read, in one line: as many names as it holds. */
    oneLine(cv, quiet) {
        let s = '';
        for (let max = 4; max > 0; max--) { s = this.unread('unread', quiet, max); if (cv.textWidth(s, SZ.note, { font: 'label', literal: true }) <= BW) break; }
        return s;
    }
    /** A line over the list: what happens, or what is in the way. */
    banner(cv, y, title, note, color) {
        S.card(cv, X, y, BW, 56);
        cv.roundRect(X + 14, y + 14, 5, 28, 2.5, color);
        const w = this.tx(cv, title, X + 34, y + 36, SZ.row, C.text, { font: 'bold', maxW: BW - 60 });
        if (note) this.tx(cv, note, X + 34 + w + 16, y + 36, SZ.note, C.dim, { maxW: BW - 34 - w - 16 - 20, min: 20 });
        return y + 66;
    }
    /**
     * What is said when nothing is there now: "no defects" only when nobody was silent, no unit slept, everything stored was
     * checked again and is gone, and it is not right after a clear; and in the past when the list is of before.
     */
    none(r) {
        const h = M.heard(r), empty = !r.list.length, then = r.old ? 'Then' : '';
        if (empty && h.unread.length) return 'notAll';
        if (!h.whole || !r.list.every(M.over)) return 'noneSeen' + then;
        return (!this.m.erased(r) ? 'noFaults' : empty ? 'erased' : 'noneSeen') + then;
    }
    /** The units by name, max of them, and how many more. */
    names(list, max) { return list.slice(0, max).map((a) => this.unitName(a)).join(', ') + (list.length > max ? ' ' + L('andMore', list.length - max) : ''); }
    /** Which units were not read, and that nobody knows what is in them; name: the words for several, name + 'One' for one. */
    unread(name, list, max) { return L(list.length === 1 ? name + 'One' : name, this.names(list, max)); }
    /** A list with nothing in it. When a unit did not answer, or some may have slept, or it is of before, that is not "no defects". */
    nothing(cv, bottom, r) {
        const h = M.heard(r), say = [N(r.old ? 'noneFoundThen' : 'noneFound', h.ok)];
        if (h.unread.length) say.push(this.unread('unread', h.unread, 5));
        if (h.asleep) say.push(L('sleepNote')); else if (!h.awake) say.push(L('stateNote'));
        if (r.old) say.push(L('unknownNow')); else if (this.m.erased(r)) say.push(L('erasedNote'));
        const none = this.none(r);
        this.middle(cv, bottom, L(none), say.join(' '), !h.whole ? 'engine' : none === 'noFaults' ? 'tick' : 'list', null);
    }
    /** Nothing to list: a drawing, a title, a few words, a button. */
    middle(cv, bottom, title, note, icon, act) {
        const cx = X + BW / 2, lines = this.wrap(cv, note, SZ.row, 860), h = 60 + 44 + lines.length * 32 + (act ? 96 : 0);
        let y = Math.max(TOP + 20, (TOP + bottom - h) / 2);
        DRAWN[icon](cv, cx, y + 22, icon === 'tick' ? C.green : C.dim);
        y += 92;
        this.tx(cv, title, cx, y, 32, '#ffffff', { align: 'center', font: 'bold', maxW: 1000 });
        y += 44;
        lines.forEach((s) => { this.tx(cv, s, cx, y, SZ.row, C.dim, { align: 'center', maxW: 900 }); y += 32; });
        if (act && this.own) this.button(cv, cx - 180, y + 8, 360, 64, act[0], act[1], act[2], {});
    }

    /**
     * The entries that get a card, those of one unit that nobody has words for and that would all look alike as one:
     * [[entry, ...], ...], in the order of the list.
     */
    cards(list) {
        const by = new Map();
        list.forEach((x) => { const k = this.mean(x).text ? x.a + ':' + x.code : [x.a, x.st & 1, this.m.noText(x)].join(); by.set(k, (by.get(k) || []).concat(x)); });
        return Array.from(by.values());
    }
    /** The first page's rows: a card for what is there now or asks for a lamp, and one closed row for each kind of old ones. */
    plain(cv, r) {
        const s = this.sorted(r), out = [], w = BW - 14, shown = s.now.concat(s.asks), once = this.once(shown);
        this.cards(shown).forEach((l) => {
            const x = l[0], many = l.length > 1, mean = this.mean(x), ours = !!mean.text && mean.of !== 'bmw', all = l.map((e) => M.careOf(e, mean)), c = once.care ? null : all.indexOf('soon') >= 0 ? 'soon' : all[0];
            const care = [c ? L(CARE[c]) : '', l.some(M.lamp) ? L(r.old ? 'lampThen' : 'lamp') : ''].filter(Boolean).join(' ');
            const is = many ? L('ofUnit', this.unitName(x.a), N(x.st & 1 ? (r.old ? 'manyNowThen' : 'manyNow') : 'manyWas', l.length)) : this.certain(x, mean, r.old);
            // our own words: the unit small, what it is large; else what is certain, and under it BMW's title or why there is none
            const lines = this.wrap(cv, ours ? this.sentence(x, mean) : is, 26, w - 100, 'bold'), under = ours || once.why ? [] : this.wrap(cv, this.sentence(x, mean), SZ.note, w - 100);
            const top = ours ? 60 : 41, h = top - 21 + lines.length * 34 + under.length * 29 + (care ? 28 : 0) + 10;
            out.push({
                h: h + 8, key: 'e:' + x.a + ':' + x.code, run: this.own ? () => this.open(many ? { v: 'old', what: 'unit', codes: l.map((e) => e.a + ':' + e.code), key: 'old' } : { v: 'entry', a: x.a, code: x.code }) : null,
                draw: (y) => {
                    S.row(cv, X, y, w, h);
                    cv.roundRect(X + 14, y + 14, 5, h - 28, 2.5, r.old || !(x.st & 1) ? C.amber : C.red);
                    if (ours) this.tx(cv, this.unitName(x.a), X + 36, y + 29, 20, C.label, { maxW: w - 120 });
                    lines.forEach((t, i) => this.tx(cv, t, X + 36, y + top + i * 34, 26, '#ffffff', { font: 'bold', maxW: w - 100 }));
                    under.forEach((t, i) => this.tx(cv, t, X + 36, y + top - 3 + lines.length * 34 + i * 29, SZ.note, mean.text ? C.text : C.dim, { maxW: w - 100 }));
                    if (care) this.tx(cv, care, X + 36, y + top - 4 + lines.length * 34 + under.length * 29, SZ.note, C.amber, { maxW: w - 100 });
                    if (this.own) S.chevronSmall(cv, X1 - 40, y + h / 2, C.dim);
                },
            });
        });
        if (!this.own) {
            // the picture has no way behind a row: the old ones follow
            const old = s.lost.concat(s.past);
            if (old.length) out.push({ h: 46, draw: (y) => this.tx(cv, L(this.gone(r, old), old.length), X + 4, y + 34, SZ.row, C.text, { font: 'bold', maxW: BW }) });
            return out.concat(this.rows(cv, r, { live: false, only: old }));
        }
        const closed = (key, title, note, run) => {
            const h = note ? 74 : 58;
            out.push({ h: h + 8, key, run, draw: (y) => {
                S.row(cv, X, y, w, h);
                this.tx(cv, title, X + 24, y + (note ? 32 : 37), SZ.row, C.text, { font: 'bold', maxW: w - 90 });
                if (note) this.tx(cv, note, X + 24, y + 59, 20, C.dim, { maxW: w - 90 });
                S.chevronSmall(cv, X1 - 40, y + h / 2, C.dim);
            } });
        };
        if (s.lost.length) closed('lost', N('lostUnits', new Set(s.lost.map((x) => x.a)).size), L('lostNote'), () => this.open({ v: 'old', what: 'lost', key: 'old' }));
        if (s.past.length) closed('past', L(this.gone(r, s.past), s.past.length), '', () => this.open({ v: 'old', what: 'past', key: 'old' }));
        return out;
    }

    /** What is said of old entries: "not there now" only when the units have checked all of them again. */
    gone(r, list) { return list.some(M.unchecked) ? 'pastOpen' : r.old ? 'pastThen' : 'past'; }

    /** What was one row on the first page, opened: the entries by unit, in words; those that only their codes tell apart, with these. */
    old(cv, bottom, v) {
        const r = this.m.shown, unit = v.what === 'unit', list = !r ? [] : unit ? r.list.filter((x) => v.codes.indexOf(x.a + ':' + x.code) >= 0) : this.sorted(r)[v.what];
        if (!list.length) { this.stack.pop(); this.main(cv, bottom); return; }
        const hint = v.what === 'lost' ? 'lostNote' : list.some(M.unchecked) ? 'pastHintOpen' : r.old ? 'pastHintThen' : 'pastHint';
        this.side(cv, unit ? this.unitName(list[0].a) : L(v.what === 'lost' ? 'lostTitle' : 'pastTitle'), unit ? '' : L(hint));
        this.list(cv, 'old', TOP, bottom, this.rows(cv, r, { live: true, only: list, codes: unit }));
    }
    /** For a workshop: every entry with its unit, code and address. */
    tech(cv, bottom) {
        const r = this.m.shown;
        this.side(cv, L('master'), r ? L('readAt', this.time(r.at)) : '');
        if (!r || !r.list.length) { this.middle(cv, bottom, L(r ? this.none(r) : 'historyEmpty'), '', 'list', null); return; }
        this.list(cv, 'tech', TOP, bottom, this.rows(cv, r, { live: true, codes: true }));
    }
    /** «Ещё». */
    more(cv) {
        this.side(cv, L('more'), '');
        const tile = (i, name, note, v) => {
            const y = TOP + i * 116;
            S.row(cv, X, y, BW, 104);
            this.tx(cv, L(name), X + 24, y + 46, 26, '#ffffff', { font: 'bold', maxW: BW - 100 });
            this.tx(cv, L(note), X + 24, y + 78, 20, C.dim, { maxW: BW - 100 });
            S.chevronSmall(cv, X1 - 34, y + 52, C.dim);
            cv.target(X, y, BW, 104, () => this.open(v), v.v, 14);
        };
        tile(0, 'history', 'historyNote', { v: 'history', key: 'history' });
        tile(1, 'settings', 'settingsNote', { v: 'settings' });
        tile(2, 'master', 'masterNote', { v: 'tech', key: 'tech' });
    }

    /**
     * The rows of a list, by unit. o: { live: they open an entry, codes: with codes, addresses and who was not read (for a
     * workshop), only: these entries and no others }.
     */
    rows(cv, r, o) {
        const by = new Map(), out = [], live = !!o.live && this.own;
        (o.only || r.list).forEach((x) => { if (!by.has(x.a)) by.set(x.a, []); by.get(x.a).push(x); });
        const rankOf = (x) => (x.st & 1 ? 2 : M.lamp(x) ? 1 : 0), now = (l) => -Math.max.apply(null, l.map(rankOf));
        // who did not answer, by name: above the list when it is the airbags, the brakes, the steering or the engine, else below it
        const quiet = o.only ? [] : M.heard(r).unread, deaf = quiet.length ? this.wrap(cv, this.unread('unread', quiet, 6), SZ.note, BW - 60) : [], first = quiet.length > 0 && M.SAFETY.concat(M.ENGINE).indexOf(quiet[0]) >= 0;
        const line = { h: deaf.length * 29 + 30, draw: (y) => { cv.roundRect(X + 4, y + 8, 5, deaf.length * 29, 2.5, C.amber); deaf.forEach((s, i) => this.tx(cv, s, X + 24, y + 30 + i * 29, SZ.note, C.amber, { maxW: BW - 50 })); } };
        if (first) out.push(line);
        Array.from(by.keys()).sort((a, b) => now(by.get(a)) - now(by.get(b)) || a - b).forEach((a) => {
            const u = M.unit(a, T.lang()), l = by.get(a).slice().sort((x, y) => rankOf(y) - rankOf(x) || (x.code < y.code ? -1 : 1));
            out.push({ h: 46, draw: (y) => {
                const w = this.tx(cv, this.unitName(a), X + 4, y + 34, SZ.row, C.text, { font: 'bold', maxW: 800 });
                if (o.codes) this.tx(cv, [u.short, u.name ? u.hex : null].filter(Boolean).join(' · '), X + 4 + w + 14, y + 34, 20, C.label, { maxW: 300 });
            } });
            l.forEach((x) => {
                const mean = this.mean(x), tag = wordOf(x), word = o.codes || !o.only || tag !== 'was', rw = word ? 236 : 50;
                const lines = this.wrap(cv, this.sentence(x, mean, o.codes), SZ.note, BW - 20 - rw - 36), h = Math.max(74, 28 + lines.length * 29);
                out.push({
                    h: h + 8, key: (live ? 'e:' : 'p:') + a + ':' + x.code, run: live ? () => this.open({ v: 'entry', a, code: x.code, codes: !!o.codes }) : null,
                    draw: (y) => {
                        S.row(cv, X, y, BW - 14, h);
                        lines.forEach((s, i) => this.tx(cv, s, X + 20, y + (h - lines.length * 29) / 2 + 22 + i * 29, SZ.note, mean.text ? C.text : C.dim, { maxW: BW - 20 - rw - 30 }));
                        const tx = X1 - 14 - (live ? 44 : 20);
                        if (word) this.tx(cv, L(r.old ? tag + 'Then' : tag), tx, y + h / 2 + (o.codes ? -4 : 8), 20, (r.old ? THEN : TAG)[tag], { align: 'right', font: 'bold', maxW: rw - 10 });
                        if (o.codes) this.tx(cv, x.code, tx, y + h / 2 + 22, 20, C.label, { align: 'right', maxW: rw - 10 });
                        if (live) S.chevronSmall(cv, X1 - 34, y + h / 2, C.dim);
                    },
                });
            });
        });
        if (deaf.length && !first) out.push(line);
        return out;
    }

    /**
     * Rows ({ h, draw(y), key, run }) from y0 down to the page's end, scrolled by this.scroll[key]. The rows just outside are places of 2 px at the edge, for the controller.
     */
    list(cv, key, y0, bottom, rows) {
        if (!this.own) { this.sheet(cv, key, y0, bottom, rows); return; }
        const y1 = bottom - 6, room = y1 - y0, all = rows.reduce((s, r) => s + r.h, 0), max = Math.max(0, all - room);
        this.area = { key, y0, y1, max, room };
        const top = this.scroll[key] = Math.max(0, Math.min(max, this.scroll[key] || 0));
        cv.clip(X - 4, y0, BW + 8, room);
        let y = y0 - top;
        const places = [];
        rows.forEach((r) => {
            r.y = y;
            if (y + r.h > y0 && y < y1) r.draw(y);
            if (r.run) places.push(r);
            y += r.h;
        });
        cv.noclip();
        const seen = (r) => r.y + r.h - 8 > y0 + 12 && r.y < y1 - 12, first = places.findIndex(seen);
        let last = -1;
        places.forEach((r, i) => { if (seen(r)) last = i; });
        places.forEach((r, i) => {
            if (seen(r)) { const a = Math.max(y0, r.y), b = Math.min(y1, r.y + r.h - 8); cv.target(X, a, BW - 14, b - a, r.run, r.key, 14); } else if (i === first - 1) cv.target(X, y0, BW - 14, 2, r.run, r.key, 1);
            else if (i === last + 1 && first >= 0) cv.target(X, y1 - 2, BW - 14, 2, r.run, r.key, 1);
        });
        this.places = places;
        if (max > 0) {
            const h = Math.max(40, room * room / all);
            cv.roundRect(X1 - 5, y0, 5, room, 2.5, '#ffffff10');
            cv.roundRect(X1 - 5, y0 + (room - h) * top / max, 5, h, 2.5, '#ffffff50');
        }
    }
    /** The same on the picture (it cannot clip): whole rows, page by page; a unit's name is never the last line of one. */
    sheet(cv, key, y0, bottom, rows) {
        const y1 = bottom - 2, starts = [0];
        let y = y0;
        rows.forEach((r, i) => {
            if (y + r.h - 8 > y1) { const s = rows[i - 1] && !rows[i - 1].key ? i - 1 : i; starts.push(s); y = y0 + (s < i ? rows[s].h : 0); }
            y += r.h;
        });
        const n = Math.min(this.scroll[key] || 0, starts.length - 1);
        this.area = { key, pages: starts.length };
        y = y0;
        rows.slice(starts[n], starts[n + 1]).forEach((r) => { r.draw(y); y += r.h; });
        if (starts.length > 1) this.tx(cv, L('pageOf', n + 1, starts.length), LX, bottom - 130, 20, C.dim, { maxW: LW });
    }
    scrollBy(d) {
        const a = this.area;
        if (!a) return;
        const at = this.scroll[a.key] || 0, to = Math.max(0, Math.min(a.max, at + d));
        if (to !== at) { this.scroll[a.key] = to; this.kick(); }
    }
    /** The picture's bar button: the next page of the list, then the first again. */
    turn() {
        const a = this.area;
        if (!a) return;
        this.scroll[a.key] = ((this.scroll[a.key] || 0) + 1) % (a.pages || 1);
        this.kick();
    }
    /** Before a frame: the controller came to a row that is not wholly in view, so the list is scrolled to it. */
    seeFocus() {
        const key = this.ctx.display && this.ctx.display.focusKey, a = this.area;
        if (key === this.focusWas) return;
        this.focusWas = key;
        const r = a && key && (this.places || []).find((p) => 'tgt:' + p.key === key);
        if (!r) return;
        // the first and the last one with all that stands above and below: the controller comes to nothing beyond them
        const first = r === this.places[0], last = r === this.places[this.places.length - 1];
        if (r.y < a.y0) this.scrollBy(first ? -a.max : r.y - a.y0 - 46);
        else if (r.y + r.h > a.y1 || last) this.scrollBy(last ? a.max : r.y + r.h - a.y1 + 20);
    }

    /* ---------------- one entry ---------------- */
    /** What it is, what to do, when it was seen; the unit's code and numbers only behind «Для мастера» (v.codes). */
    entry(cv, bottom, v) {
        const m = this.m, x = m.shown && m.shown.list.find((e) => e.a === v.a && e.code === v.code), u = M.unit(v.a, T.lang());
        if (!x) { this.stack.pop(); this.main(cv, bottom); return; }
        const mean = this.mean(x), tag = statusWord(x.st), kept = m.entry(x.a, x.code), old = !!m.shown.old;
        this.side(cv, this.unitName(x.a), v.codes ? [u.short, u.name ? u.hex : null].filter(Boolean).join(' · ') : '');
        if (v.codes) S.danger(this, cv, LX, bottom - 82, LW, 72, L('clearUnit'), () => this.ask(x.a), 'clear', { disabled: !!m.busy || m.cannotRead() === 'moving', size: 22 });
        const card = (y, title, lines, code) => {
            const size = title ? 30 : 0, head = title ? this.wrap(cv, title, size, BW - 48 - (code ? 200 : 0), 'bold') : [], h = 28 + head.length * 38 + lines.length * 32;
            S.card(cv, X, y, BW, h);
            head.forEach((s, i) => this.tx(cv, s, X + 24, y + 48 + i * 38, size, mean.text ? '#ffffff' : C.text, { font: 'bold', maxW: BW - 40 - (code ? 200 : 0) }));
            if (code) this.tx(cv, code, X1 - 24, y + 46, SZ.row, C.label, { align: 'right', font: 'bold', maxW: 180 });
            lines.forEach((s, i) => this.tx(cv, s[0], X + 24, y + 40 + head.length * 38 + i * 32, s[3] || SZ.note, s[1], { font: s[2] || 'label', maxW: BW - 48 }));
            return y + h + 12;
        };
        // what it is and what to do
        const say = [], why = mean.text ? null : m.noText(x), ours = !!mean.text && mean.of !== 'bmw', care = M.careOf(x, mean);
        const wrapped = (s, c) => this.wrap(cv, s, SZ.note, BW - 60).forEach((t) => say.push([t, c]));
        if (!ours) wrapped(this.sentence(x, mean, v.codes), C.text);
        if (care) say.push([L(CARE[care]), C.amber, 'bold', SZ.row]);
        if (x.st & 0x81) wrapped(L('drive'), C.text);
        if (!ours && mean.text) wrapped(L('onlyTitle'), C.dim);
        if (why) wrapped(L('more_' + why), C.dim);
        if (mean.sure === 'likely') say.push([L(mean.of === 'bmw' ? 'guessOther' : mean.of === 'claude' ? 'guessClaude' : 'guess'), C.dim]);
        if (v.codes && mean.by === 'server' && ours) say.push([L('fromServer'), C.dim]);
        let y = card(TOP, ours ? mean.text : this.certain(x, mean, old), say, v.codes ? x.code : null);
        // when it was seen
        const what = tag === 'now' ? 'whatNow' : M.unchecked(x) ? 'whatOpen' : tag === 'seen' ? 'whatSeen' : 'whatWas', since = m.since(x), when = [[old ? L(what + 'Then', this.time(m.shown.at)) : L(what), (old ? THEN : TAG)[tag], 'bold']];
        if (M.lamp(x)) when.push([L(old ? 'lampThen' : 'lamp'), C.amber]);
        if (since) when.push([L('since', this.time(since)), C.dim]);
        if (M.passing(x)) when.push([L('bitDrive'), C.amber]);
        if (v.codes) {
            if (x.st & 0x10) when.push([L('bitUntested'), C.dim]); else if (tag === 'was' && (x.st & 0x20)) when.push([L('bitSince'), C.dim]);
        }
        y = card(y, null, when, null);
        if (!v.codes) { this.button(cv, X, bottom - 82, 300, 72, L('master'), () => { v.codes = true; this.kick(); }, 'master', { size: 22 }); return; }
        // the unit's own numbers
        const r = kept.r, h3 = bottom - 10 - y;
        if (h3 < 70) return;
        S.card(cv, X, y, BW, h3);
        this.tx(cv, L('unitKept'), X + 24, y + 34, SZ.label, C.label, { font: 'bold', spacing: 2, maxW: BW - 48 });
        y += 66;
        const line = (s, c) => { if (y < bottom - 16) this.tx(cv, s, X + 24, y, SZ.note, c || C.dim, { maxW: BW - 48 }); y += 30; };
        if (kept.state === 'asking') line(L('asking'));
        else if (!r.ok) line(L(r.why === 'silent' ? 'unitQuiet' : 'unitLater'));
        else if (r.none) line(L('unitNothing'));
        else {
            const row = (name, b) => { if (y < bottom - 16) { const w = this.tx(cv, L(name), X + 24, y, SZ.note, C.dim, { maxW: 200 }); this.tx(cv, bytes(b), X + 24 + Math.max(w + 20, 130), y, SZ.note, C.text, { maxW: BW - 200 }); } y += 30; };
            if (r.counters) row('counters', r.counters);
            if (r.record) row('record', r.record);
            line(L('forWorkshop'));
        }
    }

    /* ---------------- the confirmation ---------------- */
    confirm(cv, bottom, v) {
        const m = this.m, q = m.asked;
        if (!q) { this.stack.pop(); this.main(cv, bottom); return; }
        const lang = T.lang(), all = q.target === 'all', r = m.shown, list = r ? r.list.filter((x) => all || x.a === q.target) : [];
        const units = new Set(list.map((x) => x.a)), u = all ? null : M.unit(q.target, lang);
        this.side(cv, L(all ? 'askAll' : 'askUnit'), all ? '' : u.name || L('unitOf', u.hex));
        const live = list.filter((x) => x.st & 1).length, hw = this.tx(cv, [all ? N('units', units.size) : u.short || u.hex, N('faults', list.length)].join(', '), X, 90, 30, '#ffffff', { font: 'bold', maxW: BW });
        if (live) this.tx(cv, N(r.old ? 'liveTooThen' : 'liveToo', live), X + hw + 26, 90, SZ.row, C.amber, { font: 'bold', maxW: BW - hw - 26 });
        const why = m.cannotClear(), active = M.SAFETY.filter((a) => list.some((x) => x.a === a && x.st & 1));
        const all1 = [], say = (s, c, bold) => all1.push({ l: this.wrap(cv, s, SZ.row, BW - 40, bold ? 'bold' : 'label'), c, bold });
        const old = !!r && !!r.old;
        if (active.length) say(L(old ? 'dangerThen' : 'danger', active.map((a) => L(a === 1 ? 'ofAirbags' : a === 41 ? 'ofBrakes' : 'ofSteering')).reduce((s, x) => L('and', s, x))), old ? C.amber : C.red, true);
        if (all) say(L('everyUnit'));
        // the clear goes to them too, and nobody has seen what they have stored
        const quiet = all && r ? M.heard(r).unread : [];
        if (quiet.length && (q.hold || !old)) say(this.unread('unreadToo', quiet, 4), C.amber);
        if (q.saved) say(L('saved'));
        say(L('noCure'));
        say(L('notBeforeService'));
        if (M.ENGINE.some((a) => units.has(a))) say(L('notBeforeTest'));
        const bh = 84, by = bottom - bh - 14, bw = 620, bx = X1 - bw;
        const lines = all1.reduce((s, x) => s + x.l.length, 0), pitch = Math.min(34, (by - 26 - 138 - 6 * (all1.length - 1)) / Math.max(1, lines - 1));
        let y = 138;
        all1.forEach((x) => {
            cv.circle(X + 8, y - 8, 4, x.c || C.dim);
            x.l.forEach((t) => { this.tx(cv, t, X + 28, y, SZ.row, x.c || C.text, { font: x.bold ? 'bold' : 'label', maxW: BW - 36 }); y += pitch; });
            y += 6;
        });
        this.button(cv, X, by, 340, bh, L('keep'), () => this.back(), 'keep', { size: 24 });
        if (m.busy) { this.tx(cv, L('preparing') + (m.heard ? ' ' + N('heard', m.heard) + '.' : ''), bx, by + bh / 2 + 8, SZ.note, C.dim, { maxW: bw }); return; }
        if (why) {
            // what is in the way, instead of the button; it comes back by itself when it is gone
            const again = why === 'read_old' || why === 'no_read' || why === 'link', words = this.wrap(cv, L('no_' + why), SZ.note, again ? bw - 280 : bw - 40);
            if (words.length > 3) { this.cuts++; this.cutList.push(L('no_' + why)); }
            words.slice(0, 3).forEach((s, i, l) => this.tx(cv, s, bx + 20, by + bh / 2 + 8 + (i - (l.length - 1) / 2) * 28, SZ.note, C.amber, { maxW: bw - 40 }));
            if (again) this.button(cv, X1 - 250, by, 250, bh, L('readAgain'), () => m.ask(q.target), 'again', { size: 22 });
            return;
        }
        this.holdButton(cv, bx, by, bw, bh, q.hold);
    }
    /** The button that clears: a bar fills while it is held, and a full one is let go; the controller presses it twice. */
    holdButton(cv, x, y, w, h, hold) {
        const level = hold.level(), armed = hold.armed();
        cv.roundRect(x, y, w, h, 18, S.alpha(C.red, armed ? 0.22 : 0.08));
        if (level > 0) { cv.clip(x, y, Math.max(1, w * level), h); cv.roundRect(x, y, w, h, 18, S.alpha(C.red, 0.55)); cv.noclip(); }
        cv.strokeRoundRect(x, y, w, h, 18, 2, C.red);
        const tap = !level && !armed && Date.now() - this.tapped < 3000;
        this.tx(cv, L(level === 1 ? 'letGo' : level > 0 ? 'holding' : armed ? 'pressAgain' : tap ? 'tapHint' : 'hold'), x + w / 2, y + h / 2 + 9, 26, level > 0.45 ? '#ffffff' : C.red, { align: 'center', font: 'bold', maxW: w - 40 });
        this.button2s = { x, y, w, h, hold };
        // the kit calls this for a tap too: only the controller's press counts, a finger has to hold (touch())
        cv.target(x, y, w, h, () => { if (!this.inTouch) { hold.press(); if (!this.settle()) this.beat(); this.kick(); } }, 'hold', 18);
    }

    /* ---------------- while it clears, and what came of it ---------------- */
    progress(cv, bottom) {
        const m = this.m, p = m.progress || { step: 'all', a: null, n: 0, of: 0, stopping: false }, check = m.busy === 'checking';
        this.tx(cv, L(check ? 'checking' : 'clearing'), X, 150, 40, '#ffffff', { font: 'bold', maxW: BW });
        const u = p.a === null ? null : M.unit(p.a, T.lang());
        this.tx(cv, check ? (m.heard ? N('heard', m.heard) : L('askingAll')) : u ? L('toUnit', u.name || L('unitOf', u.hex)) : L('toAll'), X, 200, 26, C.dim, { maxW: BW });
        cv.roundRect(X, 240, BW, 18, 9, C.field);
        const k = check ? 1 : p.of ? p.n / p.of : 0;
        if (k > 0) cv.roundRect(X, 240, Math.max(18, BW * k), 18, 9, C.blue);
        if (!check) this.tx(cv, L('confirmed', p.n, p.of), X, 300, 26, C.text, { font: 'bold', maxW: BW });
        this.tx(cv, L('leaveOn'), X, 372, SZ.row, C.amber, { maxW: BW });
        if (this.own && !check) this.button(cv, LX, bottom - 82, LW, 72, L(p.stopping ? 'stopping' : 'stop'), () => m.stop(), 'stop', { disabled: p.stopping });
    }

    /** run: { target, stop, at }, out: outcome.js's or null (nothing was sent); past: an item of the history; old: it is of before. */
    result(cv, bottom, run, out, past, old) {
        const lang = T.lang(), unit = (a) => { const u = M.unit(a, lang); return u.name || L('unitOf', u.hex); };
        const title = run.stop && out ? L('halted') : out && !out.checked ? L('notChecked') : out && out.fresh.length ? L('freshTitle') : out && out.gone.length + out.back.length ? L('done') : out && out.unsure.length && !out.kept.length ? L('unsure') : L('nothingDone');
        if (past) this.side(cv, run.target === 'all' ? L('hClear') : L('hClearUnit', unit(run.target)), this.time(past.at));
        else {
            this.tx(cv, title, LX, 92, 34, '#ffffff', { font: 'bold', maxW: LW, min: 22 });
            this.note(cv, LX, 126, this.time(run.at), LW, { size: 20, lines: 2 });
            this.button(cv, LX, bottom - 82, LW, 72, L('toList'), () => this.home(), 'tolist', { primary: true });
        }
        let y = TOP;
        if (run.stop) y = this.banner(cv, y, T.WORDS['no_' + run.stop] ? L('no_' + run.stop) : L('halted'), '', C.amber);
        // (it may have ended with a unit in its other session: nobody has told that one to come back)
        if (past && past.open) { y = this.banner(cv, y, L('cutOff'), L('cutOffNote'), C.amber); this.banner(cv, y, L('stuckMaybe'), L('stuckNote'), C.amber); return; }
        if (!out) return;
        if (!out.checked) y = this.banner(cv, y, L('unchecked'), '', C.amber);
        if (run.stuck && run.stuck.length) y = this.banner(cv, y, L('stuck', this.names(run.stuck, 2)), L('stuckNote'), C.amber);
        if (out.unread.length) y = this.banner(cv, y, L('unreadCleared', this.names(out.unread, 2)), L('unreadClearedNote'), C.amber);
        const count = (list) => { const by = new Map(); list.forEach((x) => by.set(x.a, (by.get(x.a) || 0) + 1)); return Array.from(by.keys()).map((a) => [unit(a), String(by.get(a))]); };
        const active = out.back.filter((x) => x.st & 1).length, why = (l) => l.map((k) => [unit(k.a), String(k.n), T.keptWhy(k)]), sum = (l) => l.reduce((s, k) => s + k.n, 0);
        const then = (name) => (old ? name + 'Then' : name);
        const groups = [
            { n: out.gone.length, name: 'gone', note: 'goneNote', color: C.green, rows: count(out.gone) },
            { n: out.back.length, name: 'cameBack', note: !active && !out.back.every(M.over) ? 'backOpenNote' : then(!active ? 'backWasNote' : active < out.back.length ? 'backSomeNote' : 'backNote'), arg: active, color: active && !old ? C.red : C.amber, rows: out.back.map((x) => [this.mean(x).text || unit(x.a), '', x.st & 1 ? '' : L(then(M.lamp(x) ? 'asks' : M.unchecked(x) ? 'backOpen' : 'backWas'))]) },
            { n: sum(out.kept), name: 'kept', note: 'keptNote', color: C.amber, rows: why(out.kept) },
        ].concat(out.unsure.length ? [{ n: sum(out.unsure), name: 'unsure', note: 'unsureNote', color: C.amber, rows: why(out.unsure) }] : []);
        // a defect that the list before did not have stands first; a card with nothing in it makes room for it
        if (out.fresh.length) groups.splice(0, groups.length, ...[{ n: out.fresh.length, name: 'fresh', note: then('backNote'), color: old ? C.amber : C.red, rows: out.fresh.map((x) => [this.mean(x).text || unit(x.a), '', '']) }].concat(groups.filter((g) => g.n)));
        const w = Math.floor((BW - 16 * (groups.length - 1)) / groups.length), h = bottom - 10 - y;
        groups.forEach((g, i) => {
            const x = X + i * (w + 16);
            S.card(cv, x, y, w, h);
            const nw = this.tx(cv, String(g.n), x + 22, y + 58, 44, g.n ? g.color : C.dim, { font: 'bold', maxW: 120 });
            this.tx(cv, L(g.name), x + 22 + nw + 14, y + 56, SZ.head, C.text, { font: 'bold', maxW: w - 50 - nw, min: 20 });
            let ry = y + 96;
            if (!g.n) return;
            ry = this.note(cv, x + 22, ry, L(g.note, g.arg), w - 44, { size: 20, lines: 4 }) + 14;
            const wrapped = g.rows.map((r) => ({ t: this.wrap(cv, r[0], 20, w - 44 - (r[1] ? 90 : 0)), k: r[1], sub: r[2] ? this.wrap(cv, r[2], 20, w - 44) : [] }));
            let left = wrapped.length;
            for (const r of wrapped) {
                const rh = (r.t.length + r.sub.length) * 25 + 10;
                if (ry + rh > y + h - (left > 1 ? 34 : 4)) { this.tx(cv, L('andMore', left), x + 22, ry + 12, 20, C.dim, { maxW: w - 44 }); break; }
                r.t.forEach((s, j) => this.tx(cv, s, x + 22, ry + 12 + j * 25, 20, C.text, { maxW: w - 44 - (r.k ? 84 : 0) }));
                r.sub.forEach((s, j) => this.tx(cv, s, x + 22, ry + 12 + (r.t.length + j) * 25, 20, C.amber, { maxW: w - 44 }));
                if (r.k) this.tx(cv, r.k, x + w - 22, ry + 12, 20, C.label, { align: 'right', font: 'bold', maxW: 84 });
                ry += rh; left--;
            }
        });
    }

    /* ---------------- the history ---------------- */
    history(cv, bottom) {
        const m = this.m, items = m.history.items, lang = T.lang();
        this.side(cv, L('history'), L('historyHint'));
        if (!items.length) { this.middle(cv, bottom, L('historyEmpty'), '', 'list', null); return; }
        const rows = items.map((x, i) => ({
            h: 82, key: 'h:' + i, run: () => this.open({ v: 'past', item: x, key: 'past' }),
            draw: (y) => {
                S.row(cv, X, y, BW - 14, 74);
                const u = x.k === 'clear' && x.t !== 'all' ? M.unit(x.t, lang) : null;
                const name = x.k === 'read' ? L('hRead') : x.k === 'before' ? L('hBefore') : u ? L('hClearUnit', u.name || L('unitOf', u.hex)) : L('hClear');
                this.tx(cv, name, X + 20, y + 32, SZ.row, C.text, { font: 'bold', maxW: 820 });
                const total = (l) => l.reduce((s, k) => s + k[3], 0), open = total(x.unsure || []);
                const sum = x.open ? L('cutOff') : x.k === 'clear' ? L('hSums', x.gone.length, x.back.length, total(x.kept)) + (x.fresh ? ' · ' + L('hFresh', x.fresh.length) : '') + (open ? ' · ' + L('hUnsure', open) : '') + (x.stop ? ' · ' + L('hStopped') : '')
                    : x.l.length ? N('faults', x.l.length) + ' ' + N('inUnits', new Set(x.l.map((e) => e[0])).size) : L(this.none(m.constructor.ofItem(x)));
                this.tx(cv, sum, X + 20, y + 60, 20, C.dim, { maxW: 820 });
                this.tx(cv, this.time(x.at), X1 - 58, y + 46, SZ.note, C.text, { align: 'right', maxW: 340 });
                S.chevronSmall(cv, X1 - 34, y + 37, C.dim);
            },
        }));
        this.list(cv, 'history', TOP, bottom, rows);
    }
    /** One line of the history, whole. */
    past(cv, bottom, x, v) {
        if (x.k === 'clear') {
            const e = (l) => l.map((y) => ({ a: y[0], code: y[1], st: y[2] })), u = (l) => l.map((k) => ({ a: k[0], why: k[1], nrc: k[2], n: k[3] }));
            this.result(cv, bottom, { target: x.t, stop: x.stop, at: x.at }, { gone: e(x.gone), back: e(x.back), fresh: e(x.fresh || []), kept: u(x.kept), unsure: u(x.unsure), unread: x.unread, checked: x.checked }, x, true);
            return;
        }
        const r = this.m.constructor.ofItem(x);
        this.side(cv, L(x.k === 'before' ? 'hBefore' : 'hRead'), this.time(x.at));
        if (!r.list.length) { this.nothing(cv, bottom, r); return; }
        this.button(cv, LX, bottom - 82, LW, 72, L(v.codes ? 'masterHide' : 'master'), () => { v.codes = !v.codes; this.kick(); }, 'master', { size: 22 });
        this.list(cv, 'past', TOP, bottom, this.rows(cv, r, { codes: !!v.codes }));
    }

    /* ---------------- the settings ---------------- */
    settings(cv, bottom) {
        const m = this.m, st = this.ctx.settings, old = st.get('scope') === 'all', lang = st.get('uiLanguage') || 'auto';
        this.side(cv, L('settings'), '');
        let y = TOP;
        S.row(cv, X, y, BW, 92);
        this.tx(cv, L('oldToo'), X + 20, y + 40, SZ.row, C.text, { maxW: BW - 160 });
        this.tx(cv, L('oldTooNote'), X + 20, y + 70, 20, C.dim, { maxW: BW - 160 });
        toggle(cv, X1 - 20 - 84, y + 25, 84, 42, old);
        cv.target(X, y, BW, 92, () => { st.set('scope', old ? 'stored' : 'all'); this.kick(); }, 'old', 14);
        y += 104;
        S.row(cv, X, y, BW, 76);
        this.tx(cv, L('language'), X + 20, y + 46, SZ.row, C.text, { maxW: 300 });
        const items = [['auto', L('langAuto')], ['ru', 'Русский'], ['en', 'English']].map((o) => ({ text: o[1], on: lang === o[0], run: () => { st.set('uiLanguage', o[0]); this.kick(); }, key: 'lang:' + o[0] }));
        const total = items.reduce((s, it) => s + cv.textWidth(it.text, 22, { font: 'bold', literal: true }) + 36, 0);
        S.seg(this, cv, X1 - 12 - total, y + 12, items, {});
        y += 92;
        this.button(cv, X, y, 400, 64, m.demo ? L('endExample') : L('showExample'), () => { if (m.demo) m.endDemo(); else m.startDemo(); this.home(); }, 'example', { disabled: !!m.busy });
        this.note(cv, X + 424, y + 26, L('exampleNote'), BW - 440, { size: 20, lines: 2 });
        const own = Object.keys(require('./fault_table').CODES).length, server = Object.keys(m.handoff.texts()).length;
        this.tx(cv, L('knows', own, server), X + 4, bottom - 54, 20, C.dim, { maxW: BW });
        this.tx(cv, L('version', this.version), X + 4, bottom - 24, 20, C.dim, { maxW: BW });
    }

    /* ---------------- pieces ---------------- */
    /** The left column of a page behind the first one: Back, the title, a hint; returns the y under them. */
    side(cv, title, hint) {
        const w = LW, h = 64;
        cv.roundRect(LX, 56, w, h, h / 2, '#ffffff14');
        cv.strokeRoundRect(LX, 56, w, h, h / 2, 1, '#ffffff24');
        S.chevron(cv, LX + 26, 56 + h / 2, C.text, 9, true);
        this.tx(cv, L('back'), LX + 50, 56 + h / 2 + 8, SZ.row, C.text, { font: 'bold', maxW: w - 64 });
        cv.target(LX, 56, w, h, () => this.back(), 'back', h / 2);
        let y = 162;
        this.wrap(cv, title, 26, w, 'bold').slice(0, 5).forEach((s) => { this.tx(cv, s, LX, y, 26, '#ffffff', { font: 'bold', maxW: w }); y += 32; });
        return hint ? this.note(cv, LX, y + 6, hint, w, { size: 20, lines: 5 }) : y;
    }
    /** Text at its baseline y; too wide for o.maxW: smaller down to o.min (20 at least), then cut, and counted. */
    tx(cv, s, x, y, size, color, o) {
        o = o || {};
        let str = s === null || s === undefined ? '' : String(s), sz = size;
        const opt = { font: o.font || 'label', literal: true, spacing: o.spacing || 0, align: o.align };
        if (o.maxW > 0 && str) {
            const min = o.min !== undefined ? o.min : Math.min(size, Math.max(20, size - 4));
            while (sz > min && cv.textWidth(str, sz, opt) > o.maxW) sz -= 1;
            if (cv.textWidth(str, sz, opt) > o.maxW) {
                this.cuts++;
                if (this.cutList.length < 40) this.cutList.push(str);
                while (str.length > 1 && cv.textWidth(str + '…', sz, opt) > o.maxW) str = str.slice(0, -1);
                str = str.replace(/\s+$/, '') + '…';
            }
        }
        cv.text(str, x, y, sz, color, opt);
        return cv.textWidth(str, sz, opt);
    }
    wrap(cv, s, size, w, font) {
        const opt = { font: font || 'label', literal: true }, out = [];
        let line = '';
        String(s === null || s === undefined ? '' : s).split(' ').forEach((word) => {
            const t = line ? line + ' ' + word : word;
            if (!line || cv.textWidth(t, size, opt) <= w) line = t; else { out.push(line); line = word; }
        });
        if (line || !out.length) out.push(line);
        return out;
    }
    /** Grey words in lines; returns the next line's baseline. */
    note(cv, x, y, s, w, o) {
        o = o || {};
        const size = o.size || SZ.note, lines = this.wrap(cv, s, size, w), max = o.lines || 6;
        if (lines.length > max) { this.cuts++; this.cutList.push(String(s)); }
        lines.slice(0, max).forEach((t, i) => this.tx(cv, t, x, y + i * (size + 6), size, o.color || C.dim, { maxW: w }));
        return y + Math.min(lines.length, max) * (size + 6);
    }
    button(cv, x, y, w, h, text, run, key, o) {
        o = o || {};
        const off = !!o.disabled, r = Math.min(h / 2, 18);
        cv.roundRect(x, y, w, h, r, off ? '#ffffff0a' : o.primary ? C.blue : '#ffffff17');
        if (!o.primary || off) cv.strokeRoundRect(x, y, w, h, r, 1, off ? '#ffffff12' : '#ffffff26');
        this.tx(cv, text, x + w / 2, y + h / 2 + 8, o.size || SZ.row, off ? '#ffffff66' : '#ffffff', { align: 'center', font: 'bold', maxW: w - 24 });
        if (run && !off) cv.target(x, y, w, h, run, key, r);
    }
}

/** A switch (Cat Clusters' page draws the same). */
function toggle(cv, x, y, w, h, on) {
    cv.roundRect(x, y, w, h, h / 2, on ? C.blue : C.field);
    if (!on) cv.strokeRoundRect(x, y, w, h, h / 2, 1, C.edge);
    const r = h / 2 - 5;
    cv.circle(on ? x + w - r - 5 : x + r + 5, y + h / 2, r, '#ffffff');
}
/** The engine of a warning lamp, about 70 x 44 px at k = 1, centred on (x, y). */
function engine(cv, x, y, k, c) {
    const p = [[-22, -10], [-14, -10], [-14, -16], [10, -16], [16, -8], [24, -8], [24, 0], [30, 0], [30, -7], [35, -7], [35, 18], [30, 18], [30, 10], [24, 10], [24, 18], [-8, 18], [-16, 10], [-22, 10], [-22, 2], [-30, 2], [-30, 12], [-35, 12], [-35, -10], [-30, -10], [-30, -2], [-22, -2], [-22, -10]];
    cv.polyline(p.map((q) => [x + q[0] * k, y + q[1] * k]), 3 * k, c);
    cv.line(x - 2 * k, y - 16 * k, x - 2 * k, y - 23 * k, 3 * k, c);
    cv.line(x - 11 * k, y - 23 * k, x + 7 * k, y - 23 * k, 3 * k, c);
}
/** The sign of the first page: large. */
const BIG = {
    engine: (cv, x, y, c) => engine(cv, x, y, 1.9, c),
    tick(cv, x, y, c) { cv.arc(x, y, 45, 51, 0, 360, c); cv.polyline([[x - 22, y + 2], [x - 6, y + 18], [x + 24, y - 16]], 6.5, c); },
};
/** The drawings of a page with nothing on it, about as large as the engine. */
const DRAWN = {
    engine: (cv, x, y, c) => engine(cv, x, y, 1, c),
    tick(cv, x, y, c) {
        cv.arc(x, y, 25, 28, 0, 360, c);
        cv.polyline([[x - 12, y + 1], [x - 3, y + 10], [x + 13, y - 9]], 3.6, c);
    },
    car(cv, x, y, c) {
        cv.polyline([[x - 21, y + 12], [x - 35, y + 12], [x - 35, y - 2], [x - 21, y - 6], [x - 12, y - 21], [x + 14, y - 21], [x + 24, y - 6], [x + 35, y - 2], [x + 35, y + 12], [x + 23, y + 12]], 3, c);
        cv.line(x - 5, y + 12, x + 7, y + 12, 3, c);
        [-13, 15].forEach((d) => cv.arc(x + d, y + 13, 5, 8, 0, 360, c));
    },
    list: (cv, x, y, c) => { [-15, 0, 15].forEach((d) => { cv.circle(x - 25, y + d, 2.6, c); cv.line(x - 13, y + d, x + 27, y + d, 3, c); }); },
};
const bytes = (b) => { const s = b.slice(0, 24).map((x) => x.toString(16).toUpperCase().padStart(2, '0')).join(' '); return b.length > 24 ? s + ' …' : s; };

module.exports = { Page, engine };
