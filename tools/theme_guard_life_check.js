'use strict';
/**
 * theme_guard_life_check.js - shared/theme_guard.js through whole lives of a car: a car, a cluster, a card and a driver round the real guard
 * and the real engines of the cluster and the HUD (shared/hud.js, without its drawing), and events in an order that nobody thought of.
 *
 *   node tools/theme_guard_life_check.js [--from N] [--seeds N] [--months N] [--show SEED | --month SEED]
 *
 * Two kinds of life, made of a seed, so that the same number is always the same life (--show, --month print one with all that happens in it):
 *   chaos   8 to 45 events in any order: drives, stops, ignition, nights, themes picked and tried, drive modes, the phone, iDrive, the renderer
 *           and the app dying, a full card, the power cut at a write, torn files, updates, a clock that jumps; and up to three themes that
 *           restart the cluster, after 0.1 to 200 s, always or only with the map, a holiday's art or a mode's colours
 *   month   30 days of a car on which nothing ever fails
 * What must be true at every moment of both, by a book of our own that is kept from outside the guard:
 *   1  a theme, or its map, or its art, that has not lived in this car is never up on the road, and in P only as a trial
 *   2  a theme that went down less than 60 s after it went up or changed does not come back by itself. The one exception: the head unit took
 *      the picture first, and the theme had passed before: then once in seven days
 *   3  no theme restarts the cluster a third time in seven days without a press in P between
 *   4  in a month without a failure what was chosen and has lived here is up whenever it is asked for: no hold, no trial again
 *   5  nothing throws, and no line of the log is an error
 *   6  what the page is told is what is up
 * Left out of the month on purpose, because the guard cannot tell them from the crash of a theme and stays on the safe side: iDrive that dies
 * without a word before, and iDrive or the app that dies less than 60 s after a theme went up or its map came in. M goes up anew when the phone's
 * map leaves it, so of two such ends in seven days the second takes it off.
 */
const path = require('path');
const DE = require('./dash_engine')();
const { clock, engine, SHARED, HudApp, ROOT } = DE;
const ThemeGuard = require(path.join(SHARED, 'theme_guard.js'));
const REAL = require(path.join(SHARED, 'theme_load.js'));
const crc = require(path.join(SHARED, 'cluster_render_client.js'));
const VC = 'de.bmw.infrastructure.VehicleCondition', V2 = 'de.bmw.infotainment.vehicle.Vehicle2', CDS = 'de.bmw.infotainment.vehicle.CDS';
const H = 3600000, D = 24 * H, WEEK = 7 * D, TARGETS = ['panel', 'hud'], PARTS = ['map', 'art'];
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

/* ---------------- time: the wall clock apart from the steady one ---------------- */
let wall = 0;
const virt = clock.now;
Date.now = () => virt() + wall;
const mono = () => virt() - clock.NOON;

/* ---------------- the engine without its drawing: which theme is up, its map, its art and its colours are what the guard sees ---------------- */
clock.light = true;
require(path.join(ROOT, 'kit', 'runtime', 'sim.js')).prototype.sample = function () { return this.d0 || (this.d0 = { rpm: 800, speed: 0, gear: 1 }); };
{
    const P = HudApp.prototype, info = {}, start = P.start;
    ['_status', '_statusSoon', '_startDme', '_update', '_dress', '_trip'].forEach((k) => { P[k] = function () {}; });
    P._hudClaim = function () { if (this._layoutName() !== this.askedName) this._rebuild(); };
    P._relook = function () { if (this.client.ready && this.widgets.size && this._modeLook() !== this.modeLook) this._themeSet(); };
    P._sunNight = function () { return !!this.isNight; };
    P._build = function (name) {
        const k = this.target + name;
        let i = own(info, k) ? info[k] : null;
        if (!i) {
            const l = this._resolveLayout(name).layout, map = (w) => typeof w.toggle === 'string' && w.toggle.indexOf('mapUp') >= 0;
            i = info[k] = {
                map: l.widgets.some((w) => w.holeWhen === 'mapUp'), strict: l.mapStrict === true, live: l.mapLive === true && !l.widgets.some(map),
                name: l.theme && typeof l.theme === 'object' ? l.theme.name : l.theme || null, table: l.theme && typeof l.theme === 'object' ? l.theme : null,
            };
        }
        this.resolved = { name, source: 'hand', size: this.size.slice() }; this.layoutK = 1;
        this.mapLayout = i.map; this.mapRect = null; this.mapLive = i.live; this.mapStrict = i.map && i.strict;
        this._wazeWant();
        this.mapShown = this.setting('mapUp'); this.layoutSlots = []; this.shown = [];
        this.ownUp = false; this.layoutTheme = i.name; this.themeName = this._themeName(); this.themeTable = i.table;
        this.hudHoliday = this._hudHoliday(); this.nightOn = this._nightDim();
        this._themeSet();
        ['a', 'b'].forEach((id) => this.widgets.set(id, { w: { id, type: 'fake' }, ci: 0, c: this.client, ref: 'fake_' + id }));
        this.unproven = true;
    };
    P._tick = function () {
        if (this.rebuildAtStop && !this._moving()) { this.rebuildAtStop = false; this._rebuild(); return; }
        if (!this._calCheck() && this.client.ready && this.unproven) this._firstTick(Date.now());
    };
    P.start = function () {
        if (this.waze) this.waze.start = function () {};
        this.screen.start = function () {};
        start.call(this);
        clearInterval(this.tickTimer); this.tickTimer = setInterval(() => this._guard('tick', () => this._tick()), 500);
        clearInterval(this.statusTimer);
    };
    // every theme that goes up, and every one that comes down, seen from outside the guard
    const build = P._build, down = P._takeDown, live = P._mapLive;
    P._build = function (n) { const r = build.call(this, n); if (this.world) this.world.built(this, n); return r; };
    P._takeDown = function () { const had = this.widgets.size > 0, r = down.call(this); if (had && this.world) this.world.down(this); return r; };
    P._mapLive = function () { const r = live.call(this); if (this.world) this.world.mapped(this); return r; };
}
let world = null;
(crc.ClusterRender || crc).prototype.status = function () { setImmediate(() => { if (this.ready && world) this._event({ ev: 'status', text: world.statusText() }); }); };

/* ---------------- the card, in memory: the power's going loses what was not synced ---------------- */
const fail = (code) => Object.assign(new Error(code), { code });
class Card {
    constructor() { Object.assign(this, { f: new Map(), dirs: new Set(['/m']), safe: null, ops: [], fd: 0, fds: {}, full: false, dead: false, cutAt: 0, n: 0, most: 0 }); }
    _op() { if (this.dead) throw fail('EIO'); if (this.cutAt && ++this.n >= this.cutAt) { this.dead = true; this.cutAt = 0; throw fail('EIO'); } }
    _old() { while (this.ops.length && mono() - this.ops[0].at > 5000) this.safe = this.ops.shift().f; }
    _snap() { this._old(); this.ops.push({ at: mono(), f: new Map(this.f) }); }
    _has(p) { if (!this.f.has(p)) throw fail('ENOENT'); return this.f.get(p); }
    mkdirSync(p) { this._op(); if (this.dirs.has(p)) throw fail('EEXIST'); if (this.full) throw fail('ENOSPC'); this.dirs.add(p); }
    readdirSync(p) { if (!this.dirs.has(p)) throw fail('ENOENT'); return Array.from(this.f.keys()).filter((k) => path.dirname(k) === p).map((k) => path.basename(k)); }
    readFileSync(p, e) { const b = this._has(p).b; return e ? b.toString(e) : b; }
    statSync(p) { if (!this.dirs.has(p)) this._has(p); return { size: this.f.has(p) ? this.f.get(p).b.length : 0, isFile: () => this.f.has(p) }; }
    openSync(p, how) {
        const n = ++this.fd;
        if (this.dirs.has(p)) { this.fds[n] = { dir: p }; return n; }
        this._op();
        if (how === 'wx' && this.f.has(p)) throw fail('EEXIST');
        if (this.full) throw fail('ENOSPC');
        this.fds[n] = { x: { b: Buffer.alloc(0) } };
        this.f.set(p, this.fds[n].x);
        return n;
    }
    writeSync(n, buf, off, len) {
        const x = this.fds[n].x, from = off || 0, l = len === undefined ? buf.length : len;
        try { this._op(); } catch (e) { x.b = Buffer.concat([x.b, buf.slice(from, from + (l >> 1))]); throw e; }
        if (this.full) throw fail('ENOSPC');
        x.b = Buffer.concat([x.b, buf.slice(from, from + l)]);
        return l;
    }
    fsyncSync(n) { this._op(); if (this.fds[n].dir) { this.safe = new Map(this.f); this.ops = []; } }
    closeSync(n) { delete this.fds[n]; }
    renameSync(a, b) { this._op(); this.f.set(b, this._has(a)); this.f.delete(a); this._snap(); if (/state\.json$/.test(b)) this.most = Math.max(this.most, this.f.get(b).b.length); }
    unlinkSync(p) { this._op(); this._has(p); this.f.delete(p); this._snap(); }
    /** The power went: of what was not synced only the first changes are there, how many by the dice r (0..1). */
    lose(r) {
        this._old();
        if (!this.ops.length) return;
        const k = Math.floor(r * (this.ops.length + 1));
        this.f = new Map(k === 0 ? this.safe || [] : this.ops[k - 1].f);
        this.ops = []; this.safe = new Map(this.f);
    }
}

/* ---------------- the world ---------------- */
class World {
    /** o: { values, heavy: [{ t, name, when, ms, from, takes, back, dark }], start: the wall clock, calm: nothing ever fails, say(line) } */
    constructor(o) {
        world = this;
        Object.assign(this, {
            o, card: new Card(), version: '0.45.1', sig: 'r1', table: JSON.parse(JSON.stringify(REAL)), E: null, g: null,
            values: Object.assign({ c_hudLayout: 'track', h_hudLayout: 'daily', c_on: true, h_on: true, c_byMode: true, h_byMode: false, c_mapInTheme: true, holiday: 'off' }, o.values),
            car: { state: 7, lever: 'P', kmh: 0, rpm: 0, mode: 'comfort', variant: null }, phone: false, night: false,
            rend: true, dUp: true, dBack: 0, st: { panel: 'idle', hud: 'idle' }, quar: { panel: false, hud: false }, strikes: {},
            up: { panel: null, hud: null }, past: {}, bad: [], falls: [], press: { panel: -1, hud: -1 }, asked: 0, lastFeed: -1e9, lastOp: 0, leverAt: 0,
            // our own book: what lived here ('panel:gt3' -> its fingerprint) and with what ('panel:gt3:map'), what went down young, what is refused
            lived: {}, parts: {}, blame: {}, excused: {}, no: {}, kept: {}, keptParts: {},
        });
        wall = o.start - virt();
    }
    print(t, n) { const r = this.table[t][n]; return r ? r[0] : 'none'; }
    free(t, n) { const r = this.table[t][n]; return !!r && r[1] === 1 && (this.torn || !this.no[t + ':' + n]); }
    known(t, n) { return this.free(t, n) || this.lived[t + ':' + n] === this.print(t, n); }
    note(s) { if (this.o.say) this.o.say((mono() / 1000).toFixed(1) + ' ' + s); }
    fail(rule, what) { if (this.bad.length < 40) this.bad.push({ rule, what }); this.note('!! (' + rule + ') ' + what); }
    h(t) { const e = this.E && this.E[t === 'panel' ? 0 : 1]; return e ? e.h : null; }
    each(fn) { if (this.E) this.E.forEach(fn); }
    parked() { return this.car.lever === 'P' && this.car.kmh < 3; }
    settled() { return !TARGETS.some((t) => this.up[t] && mono() - this.up[t].chg < 70000); }
    statusText() { return Object.keys(this.strikes).filter((t) => mono() - this.strikes[t].at < 600000).map((t) => 'loss guard: ' + (t === 'panel' ? 'cat_clusters' : 'cat_clusters_hud') + ': ' + this.strikes[t].n + ' strike(s) of 2').join('\n') || 'nothing'; }

    /* seen from outside */
    built(h, name) {
        const t = h.target, k = t + ':' + name, now = mono(), trial = this.g.trialName(t) === name, p = this.past[t], prev = this.up[t] || (p && now - p.at < 50 ? p.u : null), again = !!prev && prev.name === name;
        const theme = String(h.themeName || ''), base = h.layoutTheme, art = base && theme.indexOf(base + '_') === 0 ? theme.slice(base.length + 1) : null;
        const u = this.up[t] = { name, at: now, print: this.print(t, name), chg: now, map: !!(h.mapShown && h.mapLayout), art, look: h.modeLook, trial, glass: again && trial && prev.trial ? prev.glass : 0, with: again ? prev.with : {} };
        this.note('UP ' + k + (trial ? ' (trial)' : '') + (u.map ? ' +map' : '') + (art ? ' +' + art : '') + ' ' + this.car.lever + ' ' + this.car.kmh);
        if (!this.known(t, name) && !(this.parked() && trial)) this.fail(1, k + ' never lived here and goes up ' + (this.parked() ? 'in P without a trial' : 'on the road'));
        this.joins(t, u);
        const b = this.blame[k];
        if (b && this.press[t] < b.at) this.fail(2, k + ' went down ' + b.age + ' s after it went up or changed and is up again by itself, ' + Math.round((now - b.at) / 1000) + ' s later');
        if (this.g.held(t)) this.fail(6, k + ' goes up while the guard holds ' + t);
    }
    lives(t, u, part) { return this.parts[t + ':' + u.name + ':' + part] === u.print || (part === 'map' && this.free(t, u.name)); }
    joins(t, u) { [u.map ? 'map' : null, u.art].filter(Boolean).forEach((x) => { if (!this.lives(t, u, x) && !this.parked()) this.fail(1, t + ':' + u.name + ' takes ' + x + ' for the first time on the road'); }); }
    mapped(h) {
        const t = h.target, u = this.up[t], m = !!(h.mapShown && h.mapLayout);
        if (!u || m === u.map) return;
        u.map = m;
        if (m) u.chg = mono();
        this.note('MAP ' + (m ? 'in ' : 'out ') + t + ':' + u.name);
        this.joins(t, u);
    }
    down(h) { const t = h.target, u = this.up[t]; if (!u) return; this.past[t] = { u, at: mono() }; this.up[t] = null; this.note('DOWN ' + t + ':' + u.name); }

    /* the display and the renderer */
    tell(e) { this.each((x) => x.h.clients.forEach((c) => { if (c.ready) c._event(Object.assign({}, e)); })); }
    set(t, state, reason) { if (this.st[t] === state) return; this.st[t] = state; this.tell({ ev: 'target', target: t, state, reason }); }
    /** The head unit took the picture first, from a theme that had passed with all that was on it: it may come back by itself, once in seven days. */
    excuse(t, u) {
        const k = t + ':' + u.name, w = this.excused[k], p = this.past[t];
        // it took the place of one that never passed, a moment ago: that one is blamed, alone
        if (p && mono() - p.at < 3000 && p.u.name !== u.name && !this.known(t, p.u.name) && this.known(t, u.name)) return true;
        if ((u.trial && this.g.trialName(t) === u.name) || !this.known(t, u.name) || (w && Date.now() - w < WEEK)) return false;
        if (![u.map ? 'map' : null, u.art].filter(Boolean).every((x) => this.lives(t, u, x))) return false;
        if (!this.card.full) this.excused[k] = Date.now();
        return true;
    }
    /** The display service goes. by: the theme that did it, or null. o: { why, dark, takes, back, taken, calm: no strike } */
    fall(by, o) {
        if (this.card.dead || !this.dUp) return;
        const now = mono(), seen = { panel: this.st.panel !== 'idle', hud: this.st.hud !== 'idle' }, mine = [], before = Object.assign({}, this.excused);
        this.note('*** THE DISPLAY GOES: ' + (by || o.why));
        TARGETS.filter((t) => this.up[t]).forEach((t) => {
            const u = this.up[t], age = now - u.chg, k = t + ':' + u.name;
            if (seen[t] && age < 60000 && !(o.taken && this.excuse(t, u))) { this.blame[k] = { at: now, age: ((now - u.at) / 1000).toFixed(1) }; mine.push(k); }
            // cluster-render's own guard: a change less than 10 s before is a strike, two in ten minutes shut the app out until the next ignition
            if (age >= 10000) return;
            const s = this.strikes[t];
            this.strikes[t] = { n: s && now - s.at < 600000 ? s.n + 1 : 1, at: now };
            if (this.strikes[t].n >= 2 && !o.calm) this.quar[t] = true;
        });
        this.dUp = false; this.dBack = now + (o.dark || 8000);
        TARGETS.forEach((t) => this.set(t, 'unavailable', 'display service not available'));
        if (by) {
            const t = by.split(':')[0];
            this.falls.push({ by, at: now, wall: Date.now() });
            const n = this.falls.filter((x) => x.by === by && x.wall > Date.now() - WEEK && x.at > this.press[t]).length;
            if (n > 2) this.fail(3, by + ' restarted the cluster ' + n + ' times without a press in 7 days');
        }
        TARGETS.forEach((t) => { if (this.quar[t] && this.h(t)) this.h(t).client._event({ ev: 'quarantine', reason: 'loss guard' }); });
        if (o.takes !== undefined) this.rendOff(o.takes, o.back || 18000);
        // the power went with the very write of the verdict: nobody could know
        if (this.card.dead) { this.excused = before; mine.forEach((k) => { delete this.blame[k]; }); }
        TARGETS.forEach((t) => { const h = this.h(t); if (h && h.widgets.size && seen[t]) this.fail(2, t + ' ' + h.activeName + ' is still sent right after the display went'); });
    }
    rendOff(inMs, forMs, sig) { this.rq = { off: mono() + inMs, on: mono() + inMs + forMs, sig }; }
    rendDown(which) {
        this.each((e) => {
            if (which && e.h.target !== which) return;
            e.h.clients.forEach((c) => { c.sock = null; c.ready = false; c.quarantined = false; c.connected = false; c.emit('disconnected'); });
            this.st[e.h.target] = 'idle';
        });
    }
    rendUp(which) { this.each((e) => { if (!which || e.h.target === which) e.h.clients.forEach((c) => c._open()); }); }
    step() {
        const now = mono(), q = this.rq;
        if (q && q.off !== null && now >= q.off) { q.off = null; this.rend = false; this.note('the renderer goes'); this.rendDown(); } else if (q && q.off === null && now >= q.on) { if (q.sig) this.sig = q.sig; this.rq = null; this.rend = true; this.note('the renderer is back'); this.rendUp(); }
        if (!this.dUp) { if (now < this.dBack) return; this.dUp = true; }
        for (const t of TARGETS) {
            const h = this.h(t);
            if (h && this.quar[t]) h.clients.forEach((c) => { if (c.ready && !c.quarantined) c._event({ ev: 'quarantine', reason: 'loss guard' }); });
            if (!h || !this.rend || !h.client.ready || this.quar[t] || !h.widgets.size) { this.set(t, 'idle'); continue; }
            if (this.st[t] !== 'shown') { this.set(t, 'acquiring'); this.set(t, 'shown'); }
            const u = this.up[t], is = { map: u && u.map, art: u && u.art, look: u && u.look, any: true };
            const r = u && (this.o.heavy || []).find((x) => x.t === t && x.name === u.name && !(x.from && now < x.from) && is[x.when] && now - u.chg >= x.ms);
            if (r) { this.fall(t + ':' + u.name, r); return; }
        }
    }

    /* the car */
    feed(force) {
        const n = mono();
        if (!this.E || (!force && n - this.lastFeed < 2000)) return;
        this.lastFeed = n;
        this.each((e) => { if (this.car.state >= 7) e.signals.feed(V2, 'statusCarSpeed2', { speedVehicleCentreOfGravity: Math.round(this.car.kmh / 0.015625) }); if (this.car.rpm) e.signals.feed(CDS, 'statusEngineSpeed2', { actualValueRPMEngineCrankshaft: this.car.rpm }); });
    }
    lever(v) { this.car.lever = v; this.each((e) => { e.h.demo.real.live.stage = v; }); this.leverAt = mono(); }
    state(n) { this.car.state = n; this.note('the car: state ' + n); this.each((e) => e.signals.feed(VC, 'VehicleCondition', { statusConditionVehicle: n })); }
    async wait(ms) {
        const end = mono() + ms;
        while (mono() < end) {
            if (this.card.dead && this.E) await this.kill(true, 0.5);
            this.feed(); this.step();
            const near = mono() - this.lastOp < 6000 || TARGETS.some((t) => this.up[t] && mono() - this.up[t].chg < 12000);
            await clock.tick(Math.min(near ? 250 : 1000, end - mono()));
            this.look();
        }
    }
    /** After every step: what the guard says against what is up, and our own book of what lived. */
    look() {
        const now = mono(), dt = now - (this.lookAt === undefined ? now : this.lookAt), g = this.g;
        this.lookAt = now;
        if (!g) return;
        const v = g.view();
        TARGETS.forEach((t) => {
            const h = this.h(t), u = this.up[t], tr = v.trial && v.trial.t === t ? v.trial : null, k = u && t + ':' + u.name;
            if (!h || !u) return;
            if (h.modeLook !== u.look) { u.look = h.modeLook; u.chg = now; }
            if (v[t].held) this.fail(6, 'the page is told that ' + t + ' is held, ' + u.name + ' is up');
            if (u.trial && !this.lived[k] && !this.parked() && this.car.kmh > 0 && now - this.leverAt > 1000) this.fail(1, 'the trial of ' + k + ' is still up on the road');
            if (tr && tr.name !== u.name) this.fail(6, 'the page counts the trial of ' + tr.name + ', ' + u.name + ' is up');
            const need = g.trialName(t) === u.name ? null : g.need(t, u.name);
            if (need && need !== 'full') this.fail(6, k + ' is up, need() says ' + need);
            if (!(this.dUp && this.rend && this.st[t] === 'shown' && h.client.ready)) return;
            u.glass += dt;
            if (u.glass >= 59000 && (!u.trial || (g.trialName(t) !== u.name && g.last && g.last.code === null))) {
                this.lived[k] = u.print;
                if (u.trial) delete this.no[k];
                if (this.blame[k] && this.press[t] > this.blame[k].at) delete this.blame[k];
            }
            if (this.parked()) [['map', u.map ? 'map' : null], ['art', u.art]].forEach((x) => { if (x[1] && (u.with[x[0]] = (u.with[x[0]] || 0) + dt) >= (u.trial ? 29000 : 59000)) this.parts[k + ':' + x[1]] = u.print; });
        });
        // what the guard refuses has not lived here any more, until it takes that back
        Object.keys(g.no).filter((k) => !this.no[k]).forEach((k) => {
            this.no[k] = g.unsaved || this.card.dead || this.card.full ? 'not on the card' : true;
            this.note('refused: ' + k + ' (' + g.no[k].code + ')');
            this.kept[k] = this.lived[k];
            delete this.lived[k];
            Object.keys(this.parts).filter((x) => x.indexOf(k + ':') === 0).forEach((x) => { this.keptParts[x] = this.parts[x]; delete this.parts[x]; });
        });
    }
    /** A verdict on k that does not stand: what had lived here has lived here again. */
    pardon(k) {
        delete this.no[k];
        if (this.kept[k]) this.lived[k] = this.kept[k];
        delete this.kept[k];
        Object.keys(this.keptParts).filter((x) => x.indexOf(k + ':') === 0).forEach((x) => { this.parts[x] = this.keptParts[x]; delete this.keptParts[x]; });
    }

    /* the app */
    heard(level, x) {
        const pass = /the trial of (\S+) \((panel|hud), .*is passed/.exec(x);
        if (pass) { this.lived[pass[2] + ':' + pass[1]] = this.print(pass[2], pass[1]); delete this.no[pass[2] + ':' + pass[1]]; }
        if (/a moment after that loss: no verdict|the verdict is taken back/.test(x)) Object.keys(this.kept).forEach((k) => { this.pardon(k); delete this.blame[k]; });
        if (/^guard/.test(x) || level === 'error') this.note('   [' + level + '] ' + String(x).slice(0, 330));
        if (level === 'error' && !/can't be used/.test(x)) this.fail(5, 'an error in the log: ' + String(x).slice(0, 300));
    }
    async boot() {
        if (this.E) return;
        const log = {};
        ['info', 'warn', 'error', 'debug'].forEach((l) => { log[l] = (x) => this.heard(l, x); });
        this.note('the app starts (' + this.version + ')');
        const g = this.g = new ThemeGuard({ dataDir: '/m', version: this.version, log, fs: this.card, table: this.table, sig: () => this.sig });
        g.open();
        // a card that took nothing, or no power at that write: what was refused is not known any more, only that something was ("calm")
        Object.keys(this.no).filter((k) => this.no[k] === 'not on the card' && !g.no[k]).forEach((k) => this.pardon(k));
        this.up = { panel: null, hud: null }; this.st = { panel: 'idle', hud: 'idle' }; this.lookAt = undefined;
        // each engine is watched from its first byte on
        const start = HudApp.prototype.start, self = this;
        HudApp.prototype.start = function () {
            this.world = self;
            self.E = (this.target === 'panel' ? [] : self.E).concat({ h: this, signals: { feed() {} } });
            const error = this.log.error;
            this.log.info = this.log.debug = () => {};
            this.log.error = (x) => { self.fail(5, 'an error of the engine: ' + String(x).slice(0, 300)); error(x); };
            return start.call(this);
        };
        try {
            const a = await engine({ values: Object.assign({}, this.values), guard: g, dash: null }), b = await engine({ hud: true, store: a.store, guard: g });
            this.store = a.store; this.E = [a, b];
        } finally { HudApp.prototype.start = start; }
        this.store.onChange((k, v) => { this.values[k] = v; });
        this.lever(this.car.lever); this.each((e) => { e.h.isNight = this.night; });
        this.state(this.car.state); this.each((e) => { e.h.ownHoldAt = -Infinity; });
        this.feed(true); this.setPhone(); this.setMode();
        if (!this.rend) this.rendDown();
        if (!this.dUp) this.tell({ ev: 'target', target: 'panel', state: 'unavailable', reason: 'display service not available' });
        await clock.tick(50);
    }
    setPhone() {
        const h = this.h('panel');
        if (!h || !h.waze) return;
        Object.assign(h.waze, { _poll() {}, hostState() {}, _sync() {}, hostMode: true, host: { state: 'live', reason: '' }, lineAt: Date.now() + 1e12 });
        h.waze._update(this.phone ? { state: 'showing', target: 'panel', hosted: true, reason: '', hud: null, map: null } : null);
    }
    setMode() { this.each((e) => e.h._driveMode(this.car.mode, this.car.variant, 'x', null)); }
    _gone() { this.each((e) => { e.h.world = null; e.stop(); }); this.E = null; this.g = null; this.up = { panel: null, hud: null }; clock.clearAll(); }
    async kill(power, r) {
        if (!this.E) return;
        this.note(power ? 'THE POWER GOES' : 'the app is killed');
        this.g.closing = true; clearInterval(this.g.timer);
        this._gone();
        this.card.dead = false;
        if (power) this.card.lose(r);
    }
    end() { if (!this.E) return; this.note('the app ends'); this.g.stop(0); this._gone(); }
    setWall(ms) { wall = ms - virt(); }
    done() {
        this.end();
        world = null;
        const t = clock.thrown.splice(0), s = this.card.f.get('/m/guard/state.json');
        if (t.length) this.fail(5, 'thrown: ' + String(t[0]).slice(0, 400));
        if (s && !this.torn) try { JSON.parse(s.b.toString()); } catch (e) { this.fail(5, 'state.json is not JSON: ' + s.b.toString().slice(0, 80)); }
        if (this.card.most > 20000) this.fail(5, 'state.json grew to ' + this.card.most + ' bytes');
    }
    /** A theme picked by the driver on the page (page_guard.js), or in the kit's own list (list: true). */
    pick(t, name, list) {
        if (!this.g || !this.h(t)) return;
        const p = t === 'panel' ? 'c_' : 'h_', k = this.values[p + 'byMode'] && this.car.mode ? { comfort: 'inComfort', sport: 'inSport', eco: 'inEco' }[this.car.mode] : 'hudLayout';
        this.lastOp = mono();
        if (this.parked()) this.press[t] = mono();
        const need = list || name === 'off' ? null : this.g.need(t, name);
        this.note('picked: ' + t + ':' + name + (list ? ' in the list' : '') + (need ? ', needs ' + need : ''));
        if (list || name === 'off' || !(need || this.g.view()[t].held)) this.store.set(p + k, name);
        else if (!this.g.parked() && need !== 'full') this.g.choose(t, k, name);
    }
}

/* ---------------- what happens, one after another ---------------- */
const EVENT = {
    async drive(w, ms) { w.lever('D'); w.car.kmh = 50; w.feed(true); await w.wait(ms); },
    async rev(w, ms) { w.lever('R'); w.car.kmh = 4; w.feed(true); await w.wait(ms); },
    async stand(w, ms) { w.car.kmh = 0; w.feed(true); await w.wait(ms); },
    async park(w, ms) { w.car.kmh = 0; w.feed(true); await w.wait(700); w.lever('P'); await w.wait(ms); },
    async on(w, o) {
        if (w.car.state === 10) return;
        if (w.car.state !== 8) w.state(8);
        await w.wait(o.gap);
        w.car.rpm = 800; w.quar = { panel: false, hud: false }; w.state(10); w.feed(true);
        await w.wait(o.then);
    },
    /** o: { phone: ms before the car's word that the phone's map leaves, or null, eng: ms the engine is off before it, disp: ms after it that the display goes (less than 0: before it), or null, then } */
    async off(w, o) {
        if (w.car.state <= 5) return;
        await EVENT.park(w, 1500);
        if (o.phone !== null && w.phone) { w.phone = false; w.setPhone(); await w.wait(o.phone); }
        w.car.rpm = 0; await w.wait(o.eng);
        if (o.disp !== null && o.disp < 0) { w.fall(null, { why: 'the car goes off', dark: 30000 }); await w.wait(-o.disp); }
        w.state(12); await w.wait(200); w.state(5); w.phone = false; w.setPhone();
        if (o.disp !== null && o.disp >= 0) { await w.wait(o.disp); w.fall(null, { why: 'the car goes off', dark: 20000 }); }
        await w.wait(o.then);
    },
    /** A night with the head unit asleep: the app lives on, the steady clock stands. */
    async sleep(w, ms) { if (w.car.state > 5) return; wall += ms; w.dUp = true; w.note('slept ' + (ms / H).toFixed(1) + ' h'); await w.wait(1500); },
    /** The head unit off for good, and started: the power goes, and the clock may begin in 1970 for a while (o.y70 ms). */
    async reboot(w, o) {
        if (w.car.state > 5) return;
        const t = Date.now() + o.ms;
        await w.kill(true, o.r);
        wall += o.ms; w.dUp = !o.late; w.dBack = mono() + o.late; w.rend = true; w.rq = null;
        if (o.y70) w.setWall(20000);
        await w.wait(3000); await w.boot(); await w.wait(o.y70 || 100);
        if (o.y70) w.setWall(t + o.y70);
        await w.wait(500);
    },
    async pick(w, o) { w.pick(o.t, o.name, o.list); await w.wait(o.then || 1000); },
    async trial(w, o) { if (!w.g) return; if (!w.parked()) await EVENT.park(w, 1000); w.pick(o.t, o.name); await w.wait(o.stay); },
    async mode(w, o) { w.car.mode = o.m; w.car.variant = o.v; w.setMode(); w.lastOp = mono(); await w.wait(o.then || 500); },
    /** A setting changed: a press of the driver's when it is one that puts a theme up. */
    async set(w, o) {
        if (!w.store) return;
        w.note('set ' + o.k + ' = ' + o.v);
        if (w.parked() && /byMode|_on$|_in[A-Z]/.test(o.k) && !(/_on$/.test(o.k) && !o.v) && o.v !== 'off') w.press[o.k[0] === 'c' ? 'panel' : 'hud'] = mono();
        if (w.E) w.store.set(o.k, o.v); else w.values[o.k] = o.v;
        w.lastOp = mono();
        await w.wait(1000);
    },
    async phone(w, o) { if (w.car.state <= 5) return; w.phone = o.on; w.setPhone(); w.note('the phone ' + (o.on ? 'comes' : 'goes')); await w.wait(o.then || 1000); },
    async night(w, on) { w.night = on; w.each((e) => { e.h.isNight = on; }); await w.wait(1000); },
    async rend(w, o) { if (w.rq) return; w.rendOff(0, o.ms, o.sig); await w.wait(o.ms + 1500); },
    /** The renderer closes one engine's connection alone. */
    async one(w, o) { if (!w.E || !w.rend) return; w.note('the renderer closes ' + o.t + ' alone'); w.rendDown(o.t); await w.wait(o.ms); if (w.rend) w.rendUp(o.t); await w.wait(1000); },
    async fall(w, o) { w.fall(null, Object.assign({ why: 'nobody knows' }, o)); await w.wait(o.then); },
    /** iDrive starts anew: the map goes (or not), the picture is taken (or not), the display goes, the app dies, all is back some time later. */
    async idrive(w, o) {
        while (w.E && w.o.calm && !w.settled()) await w.wait(1000);
        if (!w.E) return;
        // (a theme with another layout for the map goes up anew as the map goes: young again, see above)
        if (w.phone && o.phone && !(w.o.calm && !w.h('panel').mapLive)) { w.phone = false; w.setPhone(); w.note('the phone goes: iDrive dies'); await w.wait(o.phone); }
        if (o.taken) { TARGETS.forEach((t) => { if (w.up[t]) w.tell({ ev: 'target', target: t, state: 'waiting', reason: 'taken: fetch removed' }); }); await clock.tick(150); }
        const t = Date.now();
        w.fall(null, { why: 'iDrive restarts', dark: 40000, calm: true, taken: o.taken });
        await clock.tick(o.dies);
        await w.kill(true, o.r);
        w.rend = false; w.phone = false; await w.wait(o.ms); w.rend = true; w.strikes = {}; w.quar = { panel: false, hud: false };
        if (o.y70) w.setWall(30000);
        await w.boot(); await w.wait(o.y70 || 100);
        if (o.y70) w.setWall(t + o.ms + o.y70);
        await w.wait(1000);
    },
    async end(w, ms) { w.end(); await w.wait(ms); await w.boot(); await w.wait(500); },
    async kill(w, ms) { while (w.E && w.o.calm && !w.settled()) await w.wait(1000); await w.kill(false); await w.wait(ms); await w.boot(); await w.wait(500); },
    async full(w, on) { w.card.full = on; w.note('the card is ' + (on ? 'full' : 'free')); await w.wait(500); },
    async cut(w, n) { w.card.cutAt = n; w.card.n = 0; w.note('the power goes at write ' + n); await w.wait(1000); },
    async tear(w, o) {
        const x = w.card.f.get('/m/guard/' + o.f), was = !!w.E;
        await w.kill(false);
        if (x) { w.note(o.f + ' is torn'); w.torn = true; w.excused = {}; x.b = o.half ? x.b.slice(0, x.b.length >> 1) : Buffer.alloc(0); }
        if (was) { await w.wait(1000); await w.boot(); await w.wait(500); }
    },
    /** A new version of the app; o.name: this theme is drawn otherwise in it. */
    async update(w, o) {
        if (!w.E) return;
        w.end(); w.vn = (w.vn || 0) + 1; w.version = '0.46.' + w.vn;
        if (o.name) { const r = w.table.panel[o.name]; w.table.panel[o.name] = [('up' + w.vn + r[0]).slice(0, 16), r[1]]; w.note(o.name + ' is drawn otherwise now'); }
        await w.wait(3000); await w.boot(); await w.wait(500);
    },
    async clock(w, ms) { wall += ms; w.note('the clock jumps ' + Math.round(ms / 60000) + ' min'); await w.wait(500); },
    async back(w) { if (w.g) { w.note('put back'); w.g.putBack(); } await w.wait(500); },
    async wait(w, ms) { await w.wait(ms); },
    /** What he chose and what lived here must be up now (4). */
    async ask(w) {
        const can = () => w.E && w.car.state === 10 && w.dUp && w.rend && !w.card.full;
        if (!can()) return;
        await w.wait(13000);
        if (!can()) return;
        const v = w.g.view();
        TARGETS.filter((t) => !(v.trial && v.trial.t === t)).forEach((t) => {
            const h = w.h(t), c = h._chosenName();
            w.asked++;
            if (v[t].held) w.fail(4, t + ' is held (' + v[t].held.code + ')');
            else if (c !== 'off' && w.known(t, c) && w.g.need(t, c)) w.fail(4, t + ':' + c + ' lived here and is asked for a trial again: ' + w.g.need(t, c));
            else if (c !== 'off' && w.known(t, c) && h.activeName !== c) w.fail(4, t + ':' + c + ' lived here and is not up');
        });
    },
};

/* ---------------- the two kinds of life ---------------- */
function dice(seed) {
    let s = (seed * 2654435761) >>> 0 || 1;
    const r = () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
    for (let i = 0; i < 8; i++) r();
    // p: true so often; i: a whole number; of: one of them; lg: a time, short ones as often as long ones
    return { r, p: (x) => r() < x, i: (a, b) => a + Math.floor(r() * (b - a + 1)), of: (l) => l[Math.floor(r() * l.length)], lg: (a, b) => Math.round(Math.exp(Math.log(a) + r() * (Math.log(b) - Math.log(a)))) };
}
const PT = ['bigmap', 'gt3', 'm', 'mview', 'vector', 'sport', 'minimal', 'drag', 'ribbon', 'cruise', 'dyno', 'retro80s'], HT = ['daily', 'cruise', 'sport', 'minimal', 'track', 'auto', 'boost', 'retro'];

function month(seed) {
    const k = dice(seed), ops = [], phone = k.p(0.75), like = [];
    const cfg = { calm: true, start: Date.UTC(2027, k.of([1, 4, 10, 11]), k.i(1, 20), 6), values: { h_on: k.p(0.6), h_hudLayout: k.of(['daily', 'cruise']), c_byMode: k.p(0.7), h_byMode: k.p(0.2), holiday: k.of(['off', 'off', 'auto', 'newyear', 'xmas']), h_inSport: 'daily', h_inEco: 'daily' } };
    const tried = (t, name) => { if (phone && k.p(0.5)) ops.push(['phone', { on: true }]); ops.push(['trial', { t, name, stay: k.i(62000, 200000) }]); };
    for (let i = k.i(0, 3); i > 0; i--) like.push(k.of(PT));
    ops.push(['on', { gap: k.i(20, 2500), then: 2000 }]);
    for (let d = 0; d < 30; d++) {
        for (let j = k.of([0, 1, 2, 2, 3]); j > 0; j--) {
            ops.push(['on', { gap: k.i(20, 2500), then: k.of([500, 3000, 20000, 90000]) }]);
            if (phone && k.p(0.8)) ops.push([k.of(['wait', 'drive']), k.lg(1000, 60000)], ['phone', { on: true }]);
            if (like.length && k.p(0.4)) tried('panel', like.shift()); else if (k.p(0.05)) tried('hud', k.of(HT));
            for (let s = k.i(1, 6); s > 0; s--) {
                const x = k.r();
                ops.push(['drive', k.lg(5000, 400000)]);
                if (x < 0.15) ops.push(['park', k.lg(1000, 40000)]);
                else if (x < 0.25) ops.push(['stand', k.lg(1000, 60000)]);
                else if (x < 0.45) ops.push(['mode', { m: k.of(['comfort', 'sport', 'eco']), v: k.of([null, null, 'plus', 'individual']) }]);
                else if (x < 0.52 && phone) ops.push(['phone', { on: false, then: k.lg(500, 60000) }], ['phone', { on: true }]);
                else if (x < 0.56) ops.push(['night', k.p(0.5)]);
                else if (x < 0.59) ops.push(['rend', { ms: k.i(500, 6000), sig: 'r' + d + '.' + j + '.' + s }]);
                else if (x < 0.62) ops.push([k.of(['kill', 'end']), k.lg(1000, 60000)]);
                else if (x < 0.65) ops.push(['idrive', { phone: k.of([0, k.i(2000, 20000)]), taken: true, dies: k.lg(50, 8000), ms: k.i(20000, 70000), y70: k.p(0.3) ? k.i(1000, 40000) : 0, r: k.r() }]);
                else if (x < 0.68) ops.push(['clock', k.of([-1, 1]) * k.lg(1000, 7200000)]);
                else if (x < 0.70) ops.push(['rev', k.lg(2000, 20000)]);
                else if (x < 0.72) ops.push(['set', { k: 'h_on', v: k.p(0.7) }]);
                else if (x < 0.75) ops.push(['pick', { t: 'panel', name: 'track' }]);
            }
            ops.push(['drive', 15000], ['ask'], ['off', { phone: k.of([null, null, k.i(500, 15000)]), eng: k.lg(100, 60000), disp: k.p(0.5) ? k.lg(20000, 90000) : null, then: k.lg(2000, 60000) }]);
            if (k.p(0.8)) ops.push(k.p(0.8) ? ['sleep', k.lg(600000, 12 * H)] : ['reboot', { ms: k.lg(600000, 12 * H), late: k.p(0.4) ? k.i(500, 15000) : 0, y70: k.p(0.4) ? k.i(1000, 60000) : 0, r: k.r() }]);
        }
        ops.push(['sleep', 8 * H]);
    }
    return { cfg, ops };
}

function chaos(seed) {
    const k = dice(seed ^ 0x5bd1e995), ops = [], heavy = [], C = ['track', 'track'].concat(PT);
    const cfg = { heavy, start: Date.UTC(2027, k.of([1, 6, 10, 11]), k.i(1, 28), 6), values: {
        h_on: k.p(0.6), h_hudLayout: k.of(HT), c_hudLayout: k.of(C), c_byMode: k.p(0.5), h_byMode: k.p(0.3), holiday: k.of(['off', 'auto', 'newyear', 'xmas']),
        c_inComfort: k.of(C), c_inSport: k.of(PT), c_inEco: k.of(PT), h_inSport: k.of(HT), h_inComfort: k.of(HT), h_inEco: k.of(HT) } };
    for (let i = k.of([0, 1, 1, 2, 3]); i > 0; i--) {
        const t = k.p(0.8) ? 'panel' : 'hud', x = { t, name: k.of(t === 'panel' ? C : HT), when: k.of(['any', 'any', 'map', 'art', 'look']), ms: k.lg(100, 200000), dark: k.lg(3000, 60000) };
        if (k.p(0.4)) x.from = k.i(60000, 1500000);
        if (k.p(0.5)) { x.takes = k.i(500, 5000); x.back = k.i(3000, 40000); }
        heavy.push(x);
    }
    const T = () => (k.p(0.75) ? 'panel' : 'hud'), mode = () => k.of(['comfort', 'sport', 'eco']), sets = () => k.p(0.6);
    const name = (t) => { const h = heavy.find((x) => x.t === t); return h && k.p(0.5) ? h.name : k.of((t === 'panel' ? C : HT).concat(['off'])); };
    const EVENTS = [
        [6, () => ['drive', k.lg(500, 120000)]], [4, () => ['park', k.lg(500, 120000)]], [1, () => ['stand', k.lg(500, 60000)]], [1, () => ['rev', k.lg(500, 20000)]],
        [3, () => ['on', { gap: k.i(20, 2500), then: k.lg(300, 90000) }]],
        [2, () => ['off', { phone: k.of([null, k.i(500, 15000)]), eng: k.lg(100, 30000), disp: k.of([null, -k.lg(50, 25000), k.lg(50, 60000)]), then: k.lg(500, 60000) }]],
        [2, () => ['sleep', k.lg(600000, 3 * D)]], [2, () => ['reboot', { ms: k.lg(60000, 3 * D), late: k.p(0.4) ? k.i(500, 15000) : 0, y70: k.p(0.4) ? k.i(1000, 60000) : 0, r: k.r() }]],
        [6, () => { const t = T(); return ['pick', { t, name: name(t), list: k.p(0.3), then: k.lg(200, 90000) }]; }], [3, () => { const t = T(); return ['trial', { t, name: name(t), stay: k.lg(500, 120000) }]; }],
        [3, () => ['mode', { m: mode(), v: k.of([null, 'plus', 'individual']), then: k.lg(200, 60000) }]],
        [1, () => ['set', { k: k.of(['c_byMode', 'h_byMode']), v: k.p(0.5) }]], [2, () => { const t = T(); return ['set', { k: (t === 'panel' ? 'c_' : 'h_') + k.of(['inSport', 'inEco', 'inComfort']), v: name(t) }]; }],
        [2, () => ['set', { k: k.of(['c_on', 'h_on', 'c_on', 'h_on', 'c_mapInTheme', 'c_modeLook']), v: sets() }]], [1, () => ['set', { k: 'holiday', v: k.of(['off', 'auto', 'newyear', 'xmas', 'july4']) }]],
        [4, () => ['phone', { on: sets(), then: k.lg(200, 90000) }]], [1, () => ['night', k.p(0.5)]],
        [2, () => ['rend', { ms: k.lg(300, 90000), sig: k.p(0.2) ? 'r' + k.i(2, 99) : undefined }]], [1, () => ['one', { t: k.of(TARGETS), ms: k.lg(100, 20000) }]],
        [2, () => ['fall', Object.assign({ dark: k.lg(7000, 60000), then: k.lg(200, 60000) }, k.p(0.5) ? { takes: k.i(300, 6000), back: k.i(2000, 40000) } : {})]],
        [1, () => ['idrive', { phone: k.of([0, k.i(2000, 20000)]), taken: k.p(0.7), dies: k.lg(20, 20000), ms: k.i(5000, 70000), y70: k.p(0.3) ? k.i(1000, 40000) : 0, r: k.r() }]],
        [2, () => [k.of(['kill', 'end']), k.lg(200, 60000)]], [1, () => ['full', k.p(0.5)]], [1, () => ['cut', k.i(1, 14)]], [1, () => ['tear', { f: k.of(['state.json', 'up.json', 'calm']), half: k.p(0.5) }]],
        [1, () => ['update', k.p(0.6) ? { name: k.of(PT.concat(['track'])) } : {}]], [1, () => ['clock', k.of([-1, 1]) * k.lg(1000, 10 * D)]], [1, () => ['back']],
    ], sum = EVENTS.reduce((a, e) => a + e[0], 0);
    if (k.p(0.7)) ops.push(['on', { gap: 300, then: 1000 }]);
    for (let n = k.i(8, 45); n > 0; n--) { let x = k.r() * sum; ops.push(EVENTS.find((e) => { x -= e[0]; return x < 0; })[1]()); }
    return { cfg, ops };
}

async function live(sc, say) {
    const w = new World(Object.assign({ say }, sc.cfg));
    try {
        await w.boot(); await w.wait(1000);
        for (const op of sc.ops) { if (say) say('# ' + JSON.stringify(op)); await EVENT[op[0]](w, op[1]); }
        await w.wait(500);
    } catch (e) { w.fail(5, 'thrown: ' + e.stack); }
    w.done();
    return w;
}

(async () => {
    const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i < 0 ? d : Number(process.argv[i + 1]); };
    for (const s of [['show', chaos], ['month', month]]) if (arg(s[0], null) !== null) { const w = await live(s[1](arg(s[0])), (l) => console.log(l)); console.log(w.bad.length + ' broken'); process.exit(w.bad.length ? 1 : 0); }
    const from = arg('from', 1), SEEDS = arg('seeds', 1000), MONTHS = arg('months', 10), t0 = clock.realNow();
    let bad = 0;
    for (const [what, make, n] of [['chaos', chaos, SEEDS], ['month', month, MONTHS]]) {
        const broken = new Map();
        let asked = 0, lives = 0;
        for (let s = from; s < from + n; s++) {
            const w = await live(make(s));
            asked += w.asked;
            if (w.bad.length) lives++;
            // the same words, numbers aside, once
            new Set(w.bad.map((b) => '(' + b.rule + ') ' + b.what.replace(/\d+(\.\d+)?/g, 'N').slice(0, 220))).forEach((k) => broken.set(k, (broken.get(k) || []).concat(s)));
        }
        if (lives) bad++;
        console.log((lives ? 'FAIL ' : 'ok   ') + what + ': ' + n + ' lives (seeds ' + from + ' to ' + (from + n - 1) + ')' + (asked ? ', asked ' + asked + ' times for what he chose' : '') + ', ' + lives + ' broke a rule');
        Array.from(broken).sort((a, b) => b[1].length - a[1].length).slice(0, 12).forEach((x) => console.log('       ' + x[1].length + ' x ' + x[0] + '; seeds ' + x[1].slice(0, 5).join(' ')));
    }
    console.log('theme_guard_life_check: ' + (2 - bad) + ' of 2 (' + ((clock.realNow() - t0) / 1000).toFixed(1) + ' s)');
    process.exit(bad ? 1 : 0);
})();
