'use strict';
/**
 * page.js - the page: a list on the left, a card on the right that says what the row is and what to do. Three views («Камеры» and «Настройки» behind their rows).
 * facts.js says what is so, lines.js what to say of it; here it is drawn, and here the buttons do what they say.
 *
 * The controller goes through the rows; a press on a row with an arrow brings it into the card, to its first button; back brings it back. The kit holds the controller and
 * draws its ring (kit/runtime/display.js): this page only tells it which places count at the moment (follow()).
 *
 * Where the head unit only gets a picture (cv.own false) the list and the card are there and its bar's three buttons do the work.
 * While driving no address and no code is shown, and what needs a hand for longer is grey. Plain Node 8 (the car's 8.16.2).
 */
const G = require('./kit/gauges');
const themes = require('./kit/themes');
const Steady = require('./kit/steady');
const S = require('./page_style');
const P = require('./pictures');
const M = require('./lines');
const facts = require('./facts');
const { L } = require('./words');

const { C } = S, B = { font: 'bold' };
const W = 1600, H = 520, X0 = 20, Y0 = 36, LW = 770, PX = 804, PW = 776, PIC = 366, LY = 102, STEP = 68;
const FPS = 2, MSG_MS = 9000, MIN = 20;
const PARKED = ['again', 'off'];
const TYPED = { latin: 'latin', format: 'format', https: 'https' };
Object.assign(themes.THEMES.m_tricolour, S.KIT_THEME);

class Page {
    /** ctx: the kit's; u: the parts (main.js). tests: o.facts() instead of facts.js */
    constructor(ctx, u, o) {
        this.ctx = ctx; this.u = u; this.o = o || {};
        this.stack = [{ v: 'main', f: null }];
        this.side = null;                    // the controller is in the card: 'acts' | 'opt'
        this.ask = null;                     // the question on top: { what, q }
        this.msg = null;                     // { text, until }: in the card, instead of its foot
        this.st = { sought: false, done: false }; this.coded = false;       // coded: a code was asked for while he looked
        this.unkept = false;                 // his answer did not reach the flash
        this.phase = null; this.seq = 0; this.on = false;
        this.w = null; this.rows = []; this.line = null; this.YB = 566;
        this.cuts = 0; this.cutList = [];
    }

    start() {
        const ctx = this.ctx, ui = ctx.ui;
        this.loop = ctx.loop('MAIN', FPS, () => this.render());
        if (ctx.onLayout) ctx.onLayout(() => this.kick());
        if (ctx.settings.onChange) ctx.settings.onChange(() => this.kick());
        ['BTN_TAKE', 'BTN_NO', 'BTN_SETTINGS'].forEach((b) => { if (ctx.hideButton) ctx.hideButton(b); });
        ui.onClick('BTN_TAKE', () => { const w = this.look(); if (w.question) this.answer(true); else if (w.phase === 'offer') this.run('take'); return this.render(); });
        ui.onClick('BTN_NO', () => { if (this.look().question) this.answer(false); return this.render(); });
        if (ctx.onBack) ctx.onBack(() => this.back());
        if (ui.onVisible) ui.onVisible((name, on) => { if (name === 'MAIN') this.shown(on); });
        this.follow(ctx.display);
        this.render();
    }
    shown(on) {
        this.on = on;
        this.st = { sought: false, done: false }; this.coded = false; this.phase = null; this.side = null; this.ask = null; this.msg = null; this.stack = [{ v: 'main', f: null }];
        const d = this.ctx.display;
        if (on && d) d.focusKey = null;
        this._try('pageOpen', () => { if (this.u.recorder) this.u.recorder.pageOpen(on); });
        this.kick();
    }
    kick() { if (this.loop && this.loop.kick) this.loop.kick(); }
    _try(what, fn) { try { return fn(); } catch (e) { try { this.ctx.log.error('page: ' + what, e); } catch (x) { /* a log never stops anything */ } return undefined; } }

    /* ---------------- the controller ---------------- */

    /** Which of the page's places it may go through now: the card's while it is in the card, else the list's; the finger may press all of them. */
    follow(display) {
        if (!display || typeof display._ring !== 'function') return;
        const ring = display._ring.bind(display), knob = display._ccu.bind(display);
        display._ring = () => ring().filter((p) => !p.tgt || this.ask || (/^(act|opt):/.test(p.tgt.key) === (this.side !== null)));
        display._ccu = (v) => { const was = display.focusKey; knob(v); if (display.focusKey !== was) this.kick(); };
    }
    put(key) { const d = this.ctx.display; if (d) { d.focusKey = key ? 'tgt:' + key : null; d.focusTab = null; d.focused = null; } }
    /** What the kit's controller has done since the last picture. */
    seeFocus() {
        const d = this.ctx.display, k = d && typeof d.focusKey === 'string' && d.focusKey.indexOf('tgt:') === 0 ? d.focusKey.slice(4) : null, v = this.top();
        if (this.ask) { if (k !== 'yes' && k !== 'no') this.put(this.ask.q.calm ? 'no' : 'yes'); return; }
        const own = /^(act|opt):/.test(k || '');
        if (this.side) { if (own) this.at = k; else this.put(this.at); return; }
        if (k && !own && this.places().indexOf(k) >= 0) v.f = k;
        if (!v.f || this.places().indexOf(v.f) < 0) v.f = this.places().filter((x) => x !== 'back')[0];
        if (d && (k !== v.f) && !(d.focusTab !== null && d.focusTab !== undefined)) this.put(v.f);
    }
    places() { return (this.top().v === 'main' ? (this.line && this.line.act ? ['line'] : []) : ['back']).concat(this.rows.map((r) => r.key)); }
    top() { return this.stack[this.stack.length - 1]; }

    back() {
        if (this.ask) { if (this.ask.what === 'rec') return false; this.ask = null; this.kick(); return true; }
        if (this.side) { this.side = null; this.kick(); return true; }
        if (this.stack.length < 2) return false;
        this.stack.pop(); this.msg = null; this.kick();
        return true;
    }

    /* ---------------- the presses ---------------- */

    look() {
        const w = this.o.facts ? this.o.facts() : facts(this.u, this.ctx.settings, this.st);
        // (after a start the server's file is read a moment later: that is no new pairing)
        if (this.on && this.coded && w.paired) { this.st.done = true; w.done = true; if (this.u.diary) this.u.diary.heard(); }
        if (w.prob === 'refused' || w.prob === 'off') this.st.done = false;
        this.coded = !w.paired && (this.coded || w.phase === 'opening' || w.phase === 'code');
        return w;
    }
    say(key) { this.msg = { text: L(key), until: Steady.now() + MSG_MS }; this.kick(); }
    into(side, i) { this.side = side; this.at = side === 'opt' ? 'opt:' + i : 'act:' + i; this.put(this.at); this.kick(); }
    /** A press on a row, or on the line. */
    press(key) {
        const v = this.top();
        this.side = null; this.msg = null;
        if (key === 'back') { this.back(); return; }
        v.f = key; this.put(key);
        const r = key === 'line' ? this.line : this.rows.filter((x) => x.key === key)[0];
        if (!r || r.grey) { this.kick(); return; }
        if (r.go) { this.run(r.go); return; }
        if (r.sw !== undefined) { this.flip(r); return; }
        if (r.view) { this.stack.push({ v: r.view, f: null }); this.put(null); this.kick(); return; }
        if (r.side) { this.into('opt', Math.max(0, M.options(r.side, this.w).list.findIndex((x) => x[0] === this.w[r.side]))); return; }
        const i = ((r.look && r.look.acts) || []).findIndex((a) => !a.grey);
        if (i >= 0) this.into('acts', i); else this.kick();
    }
    flip(r) {
        if (r.key === 'autoStart' && r.sw) this.question('auto');
        else this.set(r.key, !r.sw);
    }
    set(key, value) { this._try('setting', () => this.ctx.settings.set(key, value)); this.kick(); }
    question(what) { this.side = null; this.ask = { what, q: M.ask(what, this.w) }; this.put(this.ask.q.calm ? 'no' : 'yes'); this.kick(); }
    /** The answer of the question on top. */
    answer(yes) {
        const what = this.ask ? this.ask.what : 'rec', u = this.u, w = this.look();
        this.ask = null;
        // the car may have driven off since it was asked
        if (w.drive && PARKED.indexOf(what) >= 0) yes = false;
        // (the flash did not take it: the question stays, and says why)
        if (what === 'rec') this.unkept = this._try('answer', () => u.grant.answer(yes)) !== true;
        else if (yes && what === 'auto') this.set('autoStart', false);
        else if (yes && what === 'off') { this._try('forget', () => u.recorder.forget()); this.stack.length = 1; this.stack[0].f = 'line'; }
        else if (yes && what === 'again') {
            this.st.done = false;
            if (w.host) this._try('reconnect', () => u.recorder.reconnect());
            else if (w.lastHost) this.host(w.lastHost);
            else this.type();
            this.stack.length = 1; this.stack[0].f = 'server';
        }
        const f = this.top().f;
        this.put(f); this.kick();
    }
    /** A button of the card, or of the line. */
    run(id) {
        const u = this.u, w = this.look();
        this.side = null; this.msg = null;
        // what is grey while driving is not pressed by a finger that was faster than the picture
        if (w.drive && id !== 'base') { this.kick(); return; }
        if (id === 'take') {
            const no = this._try('take', () => u.grant.take());
            if (no) this.say({ flash: 'tookFlash', shm: 'tookShm' }[no] || 'tookGone'); else this.stack[0].f = 'server';
        } else if (id === 'addr') this.type();
        else if (id === 'again' || id === 'off') { this.w = w; this.question(id); return; }
        else if (id === 'seen') {
            // (the count goes only when that lies on the flash: else the line stays, and the press says why)
            this.stack[0].f = 'trips';
            Promise.resolve(this._try('clearLost', () => u.recorder.clearLost())).then((kept) => { if (kept === true) this._try('tell', () => u.diary.tell()); else this.say('gotNo'); this.kick(); }, () => this.say('gotNo'));
        }
        else if (id === 'net') { this.st.sought = true; this._try('wifiNow', () => u.recorder.wifiNow()); }
        else if (id === 'base') { const c = u.cams && u.cams.cams, a = c ? this._try('checkNow', () => c.checkNow()) : 'off'; if (a !== 'ok') this.say(a === 'wait' || a === 'busy' ? 'baseWait' : 'baseIdle'); }
        this.put(this.top().f); this.kick();
    }
    /** iDrive's own keyboard, then the address goes to the recorder. Left without typing: nothing happens. */
    type() {
        const n = ++this.seq, ctx = this.ctx;
        let asked = null;
        try { asked = typeof ctx.spell === 'function' ? Promise.resolve(ctx.spell(L('addr'))) : Promise.reject(new Error('no keyboard in this kit')); } catch (e) { asked = Promise.reject(e); }
        asked.then((text) => { if (n === this.seq && text !== null && text !== undefined && String(text).trim()) this.host(String(text)); },
            (e) => { this._try('keyboard', () => ctx.log.error('page: keyboard', e)); if (n === this.seq) this.say('keyboard'); });
    }
    host(text) {
        const u = this.u;
        if (this.look().drive) { this.say('typeParked'); return; }          // typed while standing, sent on the move
        Promise.resolve(this._try('setHost', () => u.recorder.setHost(text))).then((r) => { if (!r || r.ok !== true) this.say((r && TYPED[r.why]) || 'typeNo'); else { this._try('kept', () => { if (u.kept) u.kept(); }); this.kick(); } }, () => this.say('typeNo'));
    }

    /* ---------------- the picture ---------------- */

    /** A line of text that fits: smaller down to MIN, then cut (the check counts these). -> its width */
    tx(cv, s, x, y, size, c, o) {
        const opt = Object.assign({ literal: true }, o), max = opt.maxW || 1e9;
        let t = String(s), z = size;
        delete opt.maxW;
        while (z > MIN && cv.textWidth(t, z, opt) > max) z--;
        if (cv.textWidth(t, z, opt) > max) { this.cuts++; this.cutList.push(t); while (t.length > 1 && cv.textWidth(t + '…', z, opt) > max) t = t.slice(0, -1); t += '…'; }
        cv.text(t, x, y, z, c, opt);
        return cv.textWidth(t, z, opt);
    }

    render() {
        const cv = this.ctx.canvas(W, H), own = cv.own === undefined || cv.own === null ? !!cv.chrome : !!cv.own, w = this.w = this.look(), v = this.top();
        this.YB = G.pageBottom(cv) - 3; this.cuts = 0; this.cutList = [];
        // what a standing car is needed for goes when it drives off
        if (this.ask && w.drive && PARKED.indexOf(this.ask.what) >= 0) { this.ask = null; this.put(v.f); }
        // the offer comes while he looks at «how to»: the hand goes to «Взять», which waits two minutes only
        if (w.phase === 'offer' && this.phase !== 'offer' && this.phase !== null) { this.stack[0].f = 'line'; if (v.v === 'main') { this.side = null; this.put('line'); } }
        this.phase = w.phase;
        if (w.question && !this.ask) { this.ask = { what: 'rec', q: M.ask('rec', w, this.unkept) }; this.put('yes'); } else if (this.ask && this.ask.what === 'rec' && !w.question) this.ask = null;
        this.line = v.v === 'main' ? M.line(w) : null;
        this.rows = M.rows(w, v.v);
        if (this.msg && Steady.now() > this.msg.until) this.msg = null;
        const r0 = this.at0();
        if (this.side && !(r0 && (this.side === 'opt' ? r0.side : r0.look && r0.look.acts.some((a) => !a.grey)))) { this.side = null; this.put(v.f); }
        this.ringed = own;
        if (own) this.seeFocus(); else if (!v.f) v.f = this.places()[0];
        cv.clear(C.bg);
        G.frame(cv, this.ctx.theme(), [], -1, []);
        if (v.v === 'main') this.first(cv); else this.second(cv, v);
        const r = this.at0();
        if (r && r.side) this.options(cv, r.side); else if (r) this.panel(cv, r.look);
        if (this.ask) this.over(cv);
        return this.ctx.ui.image('MAIN_GFX', cv);
    }
    at0() { const f = this.top().f; return f === 'line' && this.line && this.line.act ? this.line : this.rows.filter((r) => r.key === f)[0] || this.rows[0]; }

    first(cv) {
        const l = this.line, x = X0, y = 30, h = 52, m = y + h / 2;
        if (!l.act) {
            cv.circle(x + 10, m, 7, l.tone);
            const a = this.tx(cv, l.text, x + 30, m + 9, 26, l.tone === C.amber ? C.amber : C.text, { font: 'bold', maxW: LW - 40 });
            if (l.dim) this.tx(cv, l.dim, x + 50 + a, m + 9, 22, C.dim, { maxW: LW - 56 - a });
        } else {
            cv.roundRect(x, y, LW, h, 14, S.alpha(l.tone, 0.12));
            // (under the hand the kit's ring lies there)
            if (!(this.ringed && this.top().f === 'line' && !this.side && !this.ask)) cv.strokeRoundRect(x, y, LW, h, 14, 2, S.alpha(l.tone, 0.85)); cv.circle(x + 26, m, 7, l.tone);
            const a = this.tx(cv, l.act, x + LW - 44, m + 9, 24, l.tone, { align: 'right', font: 'bold' });
            this.tx(cv, l.text, x + 46, m + 9, 26, l.tone, { font: 'bold', maxW: LW - 110 - a }); S.chevron(cv, x + LW - 24, m, l.tone, 9);
            cv.target(x, y, LW, h, () => this.press('line'), 'line', 14);
        }
        const room = this.YB - 90, k = Math.min(1, (room - 36) / 418), keep = M.keep(this.w);
        let yy = 90;
        this.rows.forEach((r, i) => { const rh = Math.round((r.low ? 58 : 90) * k); this.row(cv, r, yy, rh, i === this.rows.length - 1); yy += rh; });
        if (keep) this.tx(cv, keep, X0 + 22, this.YB - 20, 24, C.amber, { maxW: LW - 30 });
    }
    second(cv, v) {
        const t = M.title(this.w, v.v), n = this.rows.length, rh = Math.min(92, Math.floor((this.YB - LY) / n));
        cv.roundRect(X0, Y0, 176, 52, 18, '#ffffff17'); cv.strokeRoundRect(X0, Y0, 176, 52, 18, 1, '#ffffff26'); S.chevron(cv, X0 + 30, Y0 + 26, '#ffffff', 9, true);
        this.tx(cv, L('back'), X0 + 50, Y0 + 35, 24, '#ffffff', { font: 'bold', maxW: 116 });
        cv.target(X0, Y0, 176, 52, () => this.press('back'), 'back', 18);
        const a = this.tx(cv, t[0], X0 + 200, Y0 + 36, 28, '#ffffff', { font: 'bold', maxW: 300 });
        if (t[1]) this.tx(cv, t[1], X0 + 220 + a, Y0 + 36, 22, C.dim, { maxW: LW - 226 - a });
        this.rows.forEach((r, i) => this.row(cv, r, LY + i * rh, rh, i === n - 1));
    }
    row(cv, r, y, h, last) {
        const foc = this.top().f === r.key, m = y + h / 2, faint = r.grey || r.faint, c = faint ? '#66707e' : C.text, arrow = r.view || r.side || r.acts;
        let x = X0 + 14, right = X0 + LW - 18;
        if (foc) cv.roundRect(X0, y + 2, LW, h - 5, 12, this.side ? C.field : '#ffffff12');
        if (!last) cv.fillRect(X0 + 12, y + h - 1, LW - 24, 1, C.line);
        if (r.pic && r.key !== 'base' && r.key !== 'host') { const th = h - 16, tw = Math.min(th * 8 / 3, 176); P.thumb(cv, r.pic, x, y + 7, tw, th); x += tw + 20; } else x += 8;
        if (arrow) { S.chevron(cv, right - 6, m, foc ? '#ffffff' : C.dim, 9); right -= 28; }
        if (r.sw !== undefined) {
            const tx = right - 84, ty = m - 21;
            cv.roundRect(tx, ty, 84, 42, 21, r.sw ? (faint ? S.alpha(C.blue, 0.4) : C.blue) : C.edge); cv.circle(r.sw ? tx + 63 : tx + 21, ty + 21, 16, faint ? '#8a919b' : r.sw ? '#ffffff' : '#c9d1dc');
            right -= 104;
        }
        const a = this.tx(cv, r.label, x, m + 10, 28, c, { font: 'bold', maxW: right - x - 10 });
        if (r.value) this.tx(cv, r.value, right, m + 9, 24, faint ? '#66707e' : r.amber ? C.amber : C.off, { align: 'right', maxW: right - x - a - 16 });
        cv.target(X0 + 1, y + 2, LW - 2, h - 5, () => this.press(r.key), r.key, 12);
    }

    /* ---------------- the card ---------------- */

    frame(cv) { S.card(cv, PX, Y0, PW, this.YB - Y0); cv.strokeRoundRect(PX, Y0, PW, this.YB - Y0, 16, 1, C.edge); }
    panel(cv, p) {
        this.frame(cv);
        if (!p) return;
        const x = PX + 28, w = PW - 56, PH = this.YB - Y0, acts = p.acts || [];
        if (p.list) {
            const step = Math.min(62, Math.floor((PH - 82 - acts.length * STEP - (p.desc ? 44 : 0) - 8) / Math.max(1, p.lines.length)));
            this.tx(cv, p.list, x, Y0 + 56, 34, '#ffffff', { font: 'bold', maxW: w }); cv.fillRect(x, Y0 + 82, w, 1, C.edge);
            p.lines.forEach((l, i) => {
                const y = Y0 + 82 + i * step, a = this.tx(cv, l[0], x, y + step * 0.65, 26, C.off, { maxW: w * 0.62 });
                this.tx(cv, l[1], x + w, y + step * 0.65, 26, '#ffffff', { font: 'bold', align: 'right', maxW: w - a - 20 }); cv.fillRect(x, y + step - 1, w, 1, C.line);
            });
            if (this.msg) this.tx(cv, this.msg.text, x, this.YB - 26 - acts.length * STEP, 22, C.amber, { maxW: w }); else if (p.desc) this.tx(cv, p.desc, x, this.YB - 26, 22, C.dim, { maxW: w });
            this.buttons(cv, acts);
            return;
        }
        const foot = this.msg ? this.msg.text : p.foot, tone = this.msg ? C.amber : p.tone;
        const tall = 48 + p.desc.length * 36 + p.steps.length * 40 + (foot ? 48 : 12) + (acts.length ? 34 + acts.length * STEP : foot ? 32 : 20), ph = Math.min(PIC, PH - tall);
        if (p.pic && ph > 70) P.draw(cv, p.pic, PX + 10, Y0 + 10, PW - 20, ph - 10, 10);
        let y = Y0 + Math.max(10, ph) + 48;
        this.tx(cv, p.name, x, y, 34, '#ffffff', { font: 'bold', maxW: w }); y += 2;
        p.desc.forEach((t) => { y += 36; this.tx(cv, t, x, y, 24, C.off, { maxW: w }); });
        p.steps.forEach((t, i) => { y += 40; cv.text(String(i + 1), x, y, 24, C.blueHi, { font: 'bold', literal: true }); this.tx(cv, t, x + 28, y, 24, C.text, { maxW: w - 28 }); });
        if (foot) { y += 48; const dot = tone !== C.dim; if (dot) cv.circle(x + 7, y - 8, 6, tone); this.tx(cv, foot, x + (dot ? 24 : 0), y, 24, tone, { maxW: w - 24 }); }
        this.buttons(cv, acts);
    }
    /** What can be done, at the foot of the card: the main thing blue, the rest quiet, grey what must wait for the next stop. */
    buttons(cv, acts) {
        const x = PX + 20, w = PW - 40, y0 = this.YB - 12 - acts.length * STEP;
        acts.forEach((a, i) => {
            const y = y0 + i * STEP;
            cv.roundRect(x, y, w, 58, 16, a.blue ? C.blue : a.grey ? '#ffffff0a' : '#ffffff17'); if (!a.blue) cv.strokeRoundRect(x, y, w, 58, 16, 1, '#ffffff26');
            this.tx(cv, a.label, x + w / 2, y + 38, 24, a.grey ? '#66707e' : '#ffffff', { align: 'center', font: 'bold', maxW: w - 40 });
            if (!a.grey) cv.target(x, y, w, 58, () => this.run(a.id), 'act:' + i, 16);
        });
    }
    /** The choices of a row with a value, in the same card. */
    options(cv, k) {
        const o = M.options(k, this.w), cur = o.list.findIndex((q) => q[0] === this.w[k]), x = PX + 12, w = PW - 24, rh = o.pic ? 58 : 66, PH = this.YB - Y0, ph = PH - 20 - rh * o.list.length - 12;
        let y = Y0 + 78;
        this.frame(cv);
        if (o.pic) { P.draw(cv, o.pic, PX + 10, Y0 + 10, PW - 20, ph, 10); y = Y0 + 22 + ph; } else { this.tx(cv, o.title, PX + 28, Y0 + 50, 28, '#ffffff', { font: 'bold', maxW: PW - 56 }); cv.fillRect(PX + 28, Y0 + 72, PW - 56, 1, C.edge); }
        o.list.forEach((q, i) => {
            const yy = y + i * rh, m = yy + rh / 2;
            if (i < o.list.length - 1) cv.fillRect(x + 16, yy + rh - 1, w - 32, 1, C.line);
            this.tx(cv, q[1], x + 24, m + 9, 26, i === cur ? '#ffffff' : C.text, Object.assign({ maxW: w - 100 }, i === cur ? B : {})); if (i === cur) S.check(cv, x + w - 36, m, C.blueHi);
            cv.target(x + 3, yy + 3, w - 6, rh - 6, () => { this.side = null; this.set(k, q[0]); this.put(this.top().f); }, 'opt:' + i, 10);
        });
        if (!o.pic) this.tx(cv, L('pickHint'), PX + 28, this.YB - 26, 22, C.dim, { maxW: PW - 56 });
    }
    /** The question: nothing else can be pressed. */
    over(cv) {
        const q = this.ask.q, bw = 900, h = 192 + q.lines.length * 36, x = (W - bw) / 2, y = Math.min(296, (this.YB + 26) / 2) - h / 2, by = y + h - 84;
        cv.targets = [];
        cv.fillRect(-80, 26, 1760, this.YB, '#000000b8'); S.panel(cv, x, y, bw, h);
        this.tx(cv, q.title, x + 32, y + 56, 28, '#ffffff', { font: 'bold', maxW: bw - 64 });
        q.lines.forEach((t, i) => this.tx(cv, t, x + 32, y + 104 + i * 36, 24, C.off, { maxW: bw - 64 }));
        const b = (bx, w, t, key, blue) => { cv.roundRect(bx, by, w, 60, 18, blue ? C.blue : '#ffffff17'); this.tx(cv, t, bx + w / 2, by + 39, 24, '#ffffff', { align: 'center', font: 'bold', maxW: w - 24 }); cv.target(bx, by, w, 60, () => this.answer(key === 'yes'), key, 18); };
        b(x + 32, 260, q.no, 'no', false); b(x + bw - 332, 300, q.yes, 'yes', !q.calm);
    }
}

module.exports = function page(ctx, u, o) { const p = new Page(ctx, u, o); p.start(); return p; };
module.exports.Page = Page;
