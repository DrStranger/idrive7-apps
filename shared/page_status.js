'use strict';
/**
 * page_status.js - the main screen's one line of state (ui_spec 3.2), the one task in it, and what the page keeps in
 * <data>/panel/checks.json.
 *
 *   const st = new PageStatus(page);  st.start();     // reads checks.json, runs the one-time "on" migration
 *   st.phrase({ tasks })  -> { tone, text, tail, run, task, key }   tone: fault | news | task | demo | wait | map | ok | off
 *   st.tasks()            -> [{ id: 'T4', text, run }]   while the F40 question is still to answer (0.36: the developer's
 *                            one-off tasks T1-T3 and the More button's dot are gone); after it one of 0.38's two
 *                            one-time cards, 'T5' or 'T6', never both (see "the two cards")
 *   st.get(k), st.mark(k, v)                                   checks.json's fields
 *
 * The phrase is worked out from the engines' own fields (activeName, vehHeld, claimBy, screen, problem, their
 * cluster-render client), waze.js info(), the signal probe's Light and VSM (sig_probe.js newState) and checks.json;
 * nothing in hud.js changes for it. A fault points to «Ещё» › «О приложении» (page_about.js), which says it in plain
 * words. The first that applies shows: 1 a fault (amber), 1a (0.36) Light or VSM hung: «Часть данных машины зависла —
 * вернётся после перезапуска iDrive» (amber: engine values, navigation and warnings wait for a restart), 1a* (0.45.3) the
 * settings not saved (amber, the flash full: it goes once they are; not over a demo), 1a' (0.38) a theme
 * that did not open and the one drawn instead (amber, hud.js fallback), 1b «Обновлено до …
 * · Что нового» after an update (blue, page.js newsPhrase(), page_news.js, 0.34: only where the page can be pressed,
 * never over a demo playing: the drive's, BMW's warnings' or the cameras' show), 2 a task (amber, a
 * press opens the view for it; "· 2 more" when there are more), 3 a demo, the drive or BMW's warnings (a press stops
 * both), 4 waiting (blue), 4a (0.38) BMW's warnings switched off in the themes while a theme covers BMW's own (red; before
 * 1a' unless the car is known to stand: never hidden by a theme drawn instead, a note or a question on the road), 5 the
 * map in the theme, or (0.38) on BMW's own cluster chosen with it (amber), 5b (0.34) the HUD map lost during a route while the HUD stepped aside for it (amber),
 * 6 all well (green), or BMW's own on both (grey).
 *
 * checks.json: { onMigrated, f40Asked, f40EngineAsked, track6Migrated, calPrev, news state of page_news.js, dev (0.36,
 * page_dev.js: { v, at } while the developer mode is on), mapShown (0.38: the version the phone's map has shown in),
 * oldApp ('later:<iso>' | 'gone'), comfortAsked (iso) }; the keys of the tasks that went (mirrorDone, probeDone,
 * positionSeen, ...) stay in an old file, unread. /run is emptied at every start of the head unit, so what was done is kept
 * here. Written through checks.json.tmp and a rename (a write cut short leaves the old file), only when something was
 * answered or happened for the first time.
 * The one-time migration (ui_spec 3.8): a HUD whose layout was "Off" with byMode off gets on = false and its layout back
 * to the default (daily), so the on / off switch says what the driver chose. 0.38: never the cluster: its "off" is a
 * choice of its own there («BMW с картой»), and a wiped checks.json must not undo it.
 *
 * The two cards (0.38, one_app 3.9), each a line and a question, one at a time, only while the car stands by the engines'
 * own rule and no demo plays; the question closes by itself when any of its conditions is gone (the car moves off):
 *   T5  the old map app is not needed any more. THE ORDER TRAP: taken off while nothing else requires Maps on cluster, it
 *       makes the Store offer to take that along, with all map settings and CarPlay's patch. So the page says nothing of
 *       removing it unless all four are known and so: the map has shown in this version (mapShown), Maps on cluster
 *       answers (waze.js's status), the Store's updater lists the old app as installed (store_link.js, asked once each time
 *       the screen comes up; and where the updater says what it would offer to take along, Maps on cluster is not in
 *       it), patchd says no driver has settings of his own (own_settings false, not older than the screen's last
 *       look). own_settings true: a card that asks to switch those off first and says nothing of removing. Gone from
 *       the Store's list: oldApp 'gone', the card never comes back. «Понятно»: away till the screen comes up again;
 *       «Позже»: for 7 days.
 *   T6  BMW with the map in COMFORT? Once (comfortAsked), with the themes by mode on, COMFORT not BMW's own yet and the
 *       map shown in this version and on for the cluster. «Да» sets the cluster's COMFORT to "off".
 * MapSeen: main.js's watch for "the map has shown", for the hours the page is not open.
 * Plain Node 8 (the car's 8.16.2).
 */
const Steady = require('./steady');
const fs = require('fs');
const path = require('path');
const PT = require('./page_text');
const PL = require('./page_link');
const sensors = require('./sensors');

const L = PT.L;
const DEBOUNCE_MS = 5000;        // the HUD waiting for the car: said once it has waited this long
// app.json's defaults (an X3 M40i: 65 L, the B58's 500 Nm / 285 kW and 7,000 rpm) and what the F40 question sets
const F40_X3 = { tankLitres: 65, engineNm: 500, engineKw: 285, redline: 7000 };
const F40_M135I = { tankLitres: 50, engineNm: 450, engineKw: 225, redline: 6500 };
// Track's six cells (0.27.0): what fills a new cell that would show a sensor twice, the old three first
const TRACK6_FILL = ['oil', 'coolant', 'boost', 'intake', 'gearboxOil', 'rearAxleTemp', 'oilPressure', 'chargeAirTemp', 'torque', 'power'];
// the two cards (0.38)
const ENGINE = 'waze-on-cluster', OLD_APP = 'robertn_waze_cluster';     // the Store's ids: Maps on cluster, the old map app
const LATER_MS = 7 * 86400000;   // «Позже»: the card stays away this long
const PATCHD_OLD_MS = 300000;    // patchd's status may be this old when the screen comes up (an older one is read anew then: woc_ctl.js peek)

const mono = () => { const t = process.hrtime(); return t[0] * 1000 + t[1] / 1e6; };

/** checks.json as an object, or null (none, unreadable, not an object). */
function readChecks(file) {
    try {
        const d = JSON.parse(fs.readFileSync(file, 'utf8'));
        return d && typeof d === 'object' && !Array.isArray(d) ? d : null;
    } catch (e) { return null; }
}
/** Written beside and renamed over; throws what the disk says. */
function writeChecks(file, data) {
    const tmp = file + '.tmp';
    try {
        const fd = fs.openSync(tmp, 'w');
        try { fs.writeSync(fd, JSON.stringify(data, null, 1)); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
        fs.renameSync(tmp, file);
    } catch (e) {
        try { fs.unlinkSync(tmp); } catch (x) { /* none */ }
        throw e;
    }
}
/** The phone's map is on a display now by Maps on cluster's status (waze.js st): on the cluster, or on the HUD without doubt. */
function mapUp(st) {
    const m = st && st.map;
    if (!m || st.state !== 'showing') return false;
    return m.cluster === 1 || (m.hud === 1 && (m.hud_why === '' || m.hud_why === 'shared'));
}
/** 'later:<iso>' of less than 7 days ago (or ahead: a clock set back); anything else is no answer. */
function putOff(v) {
    const m = /^later:(.+)$/.exec(typeof v === 'string' ? v : ''), t = m ? Date.parse(m[1]) : NaN;
    return isFinite(t) && Math.abs(Date.now() - t) < LATER_MS;
}

/**
 * Whether the phone's map has shown in this version while this process runs (0.38): main.js hands see() the status of the
 * cluster's waze.js every few seconds until shown, the page reads shown (page.mapSeen). Kept in checks.json at once,
 * once a version: through the page's own PageStatus when there is one, else into the file as it is; a file that is not
 * there or not readable is left alone (a page never opened yet: page_news.js tells a new install by that).
 */
class MapSeen {
    constructor(o) {
        this.file = o && o.dataDir ? path.join(o.dataDir, 'panel', 'checks.json') : null;
        this.version = String((o && o.version) || '');
        this.log = (o && o.log) || null;
        this.shown = false;
        this.status = null;              // the page's PageStatus once it started: the file's writer from then on
    }
    /** True once the map has been seen. */
    see(st) {
        if (this.shown || !mapUp(st)) return this.shown;
        this.shown = true;
        if (this.status) this.status.mapShown();
        else if (this.file && this.version) {
            const d = readChecks(this.file);
            if (d && d.mapShown !== this.version) {
                d.mapShown = this.version;
                try { writeChecks(this.file, d); } catch (e) { if (this.log) this.log.warn('page: cannot save ' + this.file + ' (' + e.message + ')'); }
            }
        }
        return true;
    }
}

class PageStatus {
    constructor(page) {
        this.p = page;
        const dir = page.ctx && page.ctx.dataDir;
        this.file = dir ? path.join(dir, 'panel', 'checks.json') : null;
        this.data = {};
        this.sockAt = 0; this.sockThere = true;
        this.waitSince = {};
        this.card = null;                // the open question of a card: { q, task, still() }
        this._visit();
    }

    start() {
        this.load();
        this.migrate();
        this.migrateTrack6();
        if (this.p.mapSeen) this.p.mapSeen.status = this;
        const ui = this.p.ctx.ui;
        if (ui && typeof ui.onVisible === 'function') ui.onVisible((name, v) => { if (name === 'MAIN' && v) this._visit(); });
    }
    /** The screen comes up: what was learnt of the old map app at the last look counts no more. */
    _visit() {
        this.visitAt = mono();
        this.old = null;                 // the Store's word on the old map app: null not asked yet, 'asked', 'unknown', 'there'
        this.oldDone = false;            // «Понятно» pressed
    }

    load() {
        if (!this.file) return;
        this.data = readChecks(this.file) || {};
    }
    save() {
        if (!this.file) return;
        try { writeChecks(this.file, this.data); } catch (e) {
            if (!this.saveWarned) { this.saveWarned = true; this.p.ctx.log.warn('page: cannot save ' + this.file + ' (' + e.message + ')'); }
        }
    }
    get(k) { return this.data[k]; }
    mark(k, v) {
        this.data[k] = v === undefined ? new Date().toISOString() : v;
        if (v === null) delete this.data[k];
        this.save();
        this.p.kick();
    }

    /** ui_spec 3.8: once, the HUD's "Off" with byMode off becomes on = false and the default layout (0.38: not the cluster's). */
    migrate() {
        if (this.data.onMigrated) return;
        const p = this.p;
        p.order.filter((id) => id !== 'cluster').forEach((id) => {
            const e = p.E[id];
            if (!e.settings || !e.settings.item || !e.settings.item('on')) return;
            const by = e.settings.get('byMode'), lay = e.settings.get('hudLayout');
            if (by === false && lay === 'off') {
                const def = (e.settings.item('hudLayout') || {}).default || 'daily';
                p.ctx.log.info('page: ' + id + ' was off: now the on switch is off and the theme ' + def);
                e.settings.set('on', false);
                e.settings.set('hudLayout', def);
            }
        });
        this.data.onMigrated = new Date().toISOString();
        this.save();
    }

    /**
     * 0.27.0, once: Track's right column went from three cells to six. Cells 1-3 are the old three rows (the left
     * column now), so a pick stays where it was; 4-6 are new. A new cell whose default a picked cell already shows
     * (cell 3 picked to intake, cell 4's default) gets the first of TRACK6_FILL that no cell shows: what a pick had
     * replaced comes back first (boost), then the rest. A data folder's own track.json without six cells is left alone.
     */
    migrateTrack6() {
        if (this.data.track6Migrated) return;
        const c = this.p.E.cluster, h = c && c.hud;
        if (!h || !h.slotsOf || !h.setSlot || !h.slotSensor) return;          // the cluster did not start: next time
        const slots = h.slotsOf('track'), picks = (h.slotPicks && h.slotPicks.track) || {};
        if (slots.length === 6 && ['1', '2', '3'].some((id) => picks[id])) {
            const shown = slots.map((s) => (h.slotSensor('track', s.id, slots, true) || {}).id);
            slots.forEach((s, i) => {
                if (['4', '5', '6'].indexOf(s.id) < 0 || picks[s.id]) return;
                if (shown.filter((x, j) => j !== i && x === shown[i]).length === 0) return;
                const fill = TRACK6_FILL.find((id) => shown.indexOf(id) < 0 && sensors.get(id));
                if (!fill) return;
                this.p.ctx.log.info('page: Track has six cells now; cell ' + s.id + ' showed ' + shown[i] + ' twice, now ' + fill);
                h.setSlot('track', s.id, fill);
                shown[i] = fill;
            });
        }
        this.data.track6Migrated = new Date().toISOString();
        this.save();
    }

    /* ---------------- the task ---------------- */
    /**
     * The F40 question (T4): an F-series HUD (480x240) while something is still at the X3 M40i's defaults (the 65 L
     * tank, no badge, the B58's 500 Nm / 285 kW, the 7,000 rpm cut-off). Asked once (f40Asked). Before 0.27.0 the
     * question set only the tank and the badge: asked once more (f40EngineAsked) while the engine is still the B58's.
     */
    f40() {
        const p = this.p, c = p.E.cluster, h = p.E.hud;
        if (!c || !c.hud || !h || !h.hud || this.data.f40EngineAsked) return false;
        const sz = h.hud.size;
        if (!(Array.isArray(sz) && sz[0] === 480 && sz[1] === 240)) return false;
        const engineX3 = p.sget('engineNm') === F40_X3.engineNm && p.sget('engineKw') === F40_X3.engineKw;
        if (this.data.f40Asked) return engineX3;
        return engineX3 || p.sget('tankLitres') === F40_X3.tankLitres || p.get(c, 'badge') === 'none' || p.sget('redline') === F40_X3.redline;
    }
    tasks() {
        const out = [];
        if (this.f40()) out.push({ id: 'T4', text: L('Is this a BMW M135i (F40)? Set the tank, badge, engine and cut-off'), run: () => this.askF40() });
        else {
            const c = this._cardNow();
            if (c) out.push(c);
        }
        return out;
    }

    /**
     * The F40 M135i's numbers (ADAC: 225 kW at 5,000 rpm, 450 Nm from 1,750 rpm, a 50 L tank; the B48 engine). The
     * cut-off goes to 6,500 only from the B58's default 7,000 (a cut-off the driver picked stays): BMW gives no B48
     * figure, so the question asks to check it against the stock rev counter; earlier lights are the safe side.
     */
    askF40() {
        const p = this.p;
        const cut = p.sitem('redline') && p.sget('redline') === F40_X3.redline;
        const nm = F40_M135I.engineNm, kw = F40_M135I.engineKw;
        p.ask({
            title: L('Is this a BMW M135i (F40)?'),
            lines: [cut
                ? L('I will set a 50 L tank, the M135i badge, {0} Nm and {1} kW for the engine and a {2} rpm cut-off. Check the cut-off against the stock rev counter.', nm, kw, PT.int(F40_M135I.redline))
                : L('I will set a 50 L tank, the M135i badge and {0} Nm and {1} kW for the engine. The cut-off stays at {2} rpm: check it against the stock rev counter.', nm, kw, PT.int(p.sget('redline')))],
            yes: L('Yes, set it'), no: L('No'),
            run: () => {
                p.sset('tankLitres', F40_M135I.tankLitres);
                const c = p.E.cluster;
                if (c && p.get(c, 'badge') === 'none') p.set(c, 'badge', 'M135i');
                if (p.sitem('engineNm')) p.sset('engineNm', nm);
                if (p.sitem('engineKw')) p.sset('engineKw', kw);
                if (cut) p.sset('redline', F40_M135I.redline);
                this.answered();
            },
            onNo: () => this.answered(),
        });
    }
    answered() {
        if (!this.data.f40Asked) this.data.f40Asked = new Date().toISOString();
        this.mark('f40EngineAsked');
    }

    /* ---------------- the two cards (0.38, see the top) ---------------- */
    /** The one to show now, or null. While its question is open: the same one. */
    _cardNow() {
        this._cardCheck();
        if (this.card) return this.card.task;
        const what = this._oldApp();
        if (what) return { id: 'T5', text: what === 'own' ? L('First turn off Own settings for this driver in the old app') : L('The old map app is not needed any more'), run: () => this.askOldApp() };
        if (this.old !== 'asked' && this._comfort()) return { id: 'T6', text: L('Show BMW with the map in COMFORT?'), run: () => this.askComfort() };
        return null;
    }
    /** An open question goes with its card: the car moved off, or a condition is not known any more. */
    _cardCheck() {
        const c = this.card, p = this.p;
        if (!c) return;
        if (p.confirm !== c.q) { this.card = null; return; }
        if (c.still()) return;
        p.confirm = null; this.card = null;
        p.kick();
    }
    _askCard(id, still, q) {
        const task = this._cardNow();
        if (!task || task.id !== id || !still()) return;
        this.card = { q, task, still };
        this.p.ask(q);
    }

    /** The car stands, by the engines' own rule on its own data (alerts_demo.js parkedWhy: every engine says so); not known: no. */
    parked() {
        const ds = this.p.live.map((e) => e.hud.camsDemo || e.hud.alertsDemo).filter((d) => d && typeof d.parkedWhy === 'function');
        try { return ds.length > 0 && ds.every((d) => d.parkedWhy() === null); } catch (e) { return false; }
    }
    _demoNow() {
        return this.p.live.some((e) => (e.hud.demoPlaying && e.hud.demoPlaying()) || (e.hud.alertsDemoPlaying && e.hud.alertsDemoPlaying()) || (e.hud.camsDemoPlaying && e.hud.camsDemoPlaying()));
    }
    /** Maps on cluster's status as the cluster's waze.js has it now (its file fresh: the render runs), or null. */
    _engine() {
        const c = this.p.E.cluster, w = c && c.hud && c.hud.waze, st = w && w.st;
        return st && st.state !== 'error' && st.state !== 'unsupported' ? st : null;
    }
    /** The phone's map has shown in this version: kept, or seen now by the page or before it by main.js (page.mapSeen). */
    mapShown() {
        const v = String((this.p.ctx.spec && this.p.ctx.spec.version) || ''), seen = this.p.mapSeen;
        if (!v) return false;
        if (this.data.mapShown === v) return true;
        if (!(seen && seen.shown === true) && !mapUp(this._engine())) return false;
        this.mark('mapShown', v);
        return true;
    }
    /** patchd's own_settings, true or false; null: not said, or said before the screen's last look at patchd. */
    _ownSettings() {
        const w = this.p.woc, ps = w && w.ps;
        if (!ps || typeof ps.own_settings !== 'boolean' || !(w.psAt >= this.visitAt - PATCHD_OLD_MS)) return null;
        return ps.own_settings || w.ownForced === true;
    }
    /** The old map app: 'remove' (all four known and so), 'own' (only the drivers' own settings in the way), else null. */
    _oldApp() {
        const kept = this.data.oldApp;
        if (kept === 'gone' || putOff(kept) || this.oldDone) return null;
        if (!this.parked() || this._demoNow() || !this.mapShown() || !this._engine()) return null;
        const own = this._ownSettings();
        if (own === null) return null;
        if (this.old === null) this._lookOld();
        return this.old === 'there' ? (own ? 'own' : 'remove') : null;
    }
    /** The Store's updater asked, once each time the screen comes up: is the old map app installed? No answer: not known. */
    _lookOld() {
        const sl = this.p.updater, at = this.visitAt;
        this.old = 'asked';
        if (!sl || typeof sl.status !== 'function') { this.old = 'unknown'; return; }
        try {
            sl.status((row, known) => {
                if (at !== this.visitAt) return;                                  // the screen has gone and come since
                this.old = 'unknown';
                if (known === true && !(row && row.installed)) {
                    this.p.ctx.log.info('page: the old map app is not installed (the Store\'s list)');
                    this.mark('oldApp', 'gone');
                } else if (known === true && !row.busy && !row.queued) {
                    // the Store would offer Maps on cluster along with it: not a word about removing it
                    if (row.alone && row.alone.indexOf(ENGINE) >= 0) this.p.ctx.log.warn('page: the old map app is the only one the Store sees needing Maps on cluster: nothing said of it');
                    else this.old = 'there';
                }
                this.p.kick();
            }, OLD_APP);
        } catch (e) { this.old = 'unknown'; this.p.ctx.log.warn('page: the Store\'s list: ' + e); }
    }
    askOldApp() {
        const what = this._oldApp();
        if (!what) return;
        const q = {
            title: what === 'own' ? L('The old map app') : L('The old map app is not needed any more'),
            lines: what === 'own' ? [L('First turn off Own settings for this driver in the old app'), L('While they are on, the map cannot be set from here')]
                : [L('The map\'s settings are here now, in Map.'), L('Only the old app has the settings of Android Auto and of each driver, and the screenshots: they go with it.'),
                    L('Not needed? Remove it: Store, Apps, Maps on cluster, Remove')],
            yes: L('Got it'), no: L('Later'),
            run: () => { this.oldDone = true; },
            onNo: () => this.mark('oldApp', 'later:' + new Date().toISOString()),
        };
        this._askCard('T5', () => this._oldApp() === what, q);
    }

    /** The COMFORT question is to be asked now. */
    _comfort() {
        const p = this.p, c = p.E.cluster, st = this._engine();
        if (this.data.comfortAsked || !c || !c.hud || !st || !st.map || st.map.cluster !== 1) return false;
        if (p.get(c, 'on') === false || p.get(c, 'byMode') !== true || p.get(c, 'inComfort') === 'off') return false;
        return this.parked() && !this._demoNow() && this.mapShown();
    }
    askComfort() {
        const p = this.p, c = p.E.cluster, still = () => this._comfort();
        // cameras shown on the cluster alone: BMW's own has none
        const cams = p.kget(PL.camsKey(p)) === true && p.kget('camsWhere') === 'cluster';
        this._askCard('T6', still, {
            title: L('Show BMW with the map in COMFORT?'),
            lines: [L('The cluster changes by itself with the drive mode button. {0} stays in SPORT', p.themeName(c, p.get(c, 'inSport')))]
                .concat(cams ? [L('No camera warnings in COMFORT then: they are set to show on the cluster only')] : []),
            yes: L('Yes'), no: L('No'),
            run: () => { if (!still()) return; p.set(c, 'inComfort', 'off'); this.mark('comfortAsked'); },
            onNo: () => this.mark('comfortAsked'),
        });
    }

    /* ---------------- the phrase ---------------- */
    /** BMW's warnings are off in the themes and one of ours covers BMW's own cluster: they would be seen nowhere. */
    _alertsOff() {
        const c = this.p.E.cluster, h = c && c.hud, a = h && h.alerts;
        if (!a || typeof a.enabled !== 'function' || this.p.get(c, 'on') === false || !h.activeName || h.activeName === 'off') return null;
        if (a.enabled() !== false || (h.stock && h.stock.w)) return null;      // 0.41.0: under "BMW + map" BMW shows its own
        // red: page.js's phraseRow
        return { tone: 'fault', red: true, text: L('BMW\'s warnings are off in the themes: they are not seen under a theme'), run: () => this.p.open({ v: 'clusterLook' }), key: 'alertsOff' };
    }
    _socketThere(h) {
        const now = Steady.now();
        if (now - this.sockAt > 2000) {
            this.sockAt = now;
            try { this.sockThere = !h.socketPath || fs.existsSync(h.socketPath); } catch (e) { this.sockThere = true; }
        }
        return this.sockThere;
    }
    /** Light or VSM hung now (sig_probe.js newState; no probe: no). */
    _hung() {
        const sig = this.p.sig;
        if (!sig || typeof sig.newState !== 'function') return false;
        try { const ns = sig.newState() || {}; return ns.Light === 'hung' || ns.VSM === 'hung'; } catch (e) { return false; }
    }
    _lost() { try { const v = this.p.rec ? this.p.rec.view() : null; return !!(v && v.store && PL.lostLine(v.store.lost, this.p)); } catch (e) { return false; } }
    _waited(key, on) {
        if (!on) { delete this.waitSince[key]; return false; }
        if (!this.waitSince[key]) this.waitSince[key] = Steady.now();
        return Steady.now() - this.waitSince[key] >= DEBOUNCE_MS;
    }

    phrase(opts) {
        const o = opts || {}, p = this.p, live = p.live;
        const isHud = (e) => e.id === 'hud';
        this._cardCheck();
        // 1. faults
        const offline = live.filter((e) => e.hud.client && !e.hud.client.ready);
        if (offline.length && !offline.some((e) => e.hud.client.quarantined) && !this._socketThere(offline[0].hud)) {
            return { tone: 'fault', text: L('Cluster renderer not found: install it from the Store and restart iDrive') };
        }
        const failed = p.order.map((id) => p.E[id]).filter((e) => !e.hud);
        if (failed.length) return { tone: 'fault', text: isHud(failed[0]) ? L('HUD did not start: details in More › About') : L('Cluster did not start: details in More › About') };
        // 0.45.1: the display went down under a theme, or a theme waits for its trial (page_guard.js): before "an error on the cluster", which
        // is what cluster-render's own word about the same thing would read as
        if (p.guardPage && p.guard) { let g = null; try { g = p.guardPage.line(p); } catch (e) { this._guardOops || p.ctx.log.warn('page: guard line: ' + e); this._guardOops = true; } if (g) return g; }
        const bad = live.find((e) => e.hud.problem || (e.hud.client && !e.hud.client.ready && e.hud.client.quarantined));
        if (bad) return { tone: 'fault', text: isHud(bad) ? L('Error on the HUD: details in More › About') : L('Error on the cluster: details in More › About') };
        // 1a. Light or VSM hung (the signal probe's lazy group, sig_probe.js newState): the native queue they hold makes
        //     engine values, navigation and warnings wait until iDrive restarts
        if (this._hung()) return { tone: 'fault', text: L('Part of the car\'s data is stuck: it comes back after an iDrive restart') };
        const demoNow = this._demoNow();
        // 0.38: BMW's warnings off in the themes, on the road: before all that may stay up (4a: the car standing)
        const noWarn = this._alertsOff();
        if (noWarn && !demoNow && !this.parked()) return noWarn;
        // 0.46.0: what he handed to Cat Link is not done, or ours waits for its leave: nobody records or warns, and why (page_link.js)
        const srv = demoNow ? null : PL.main(p);
        if (srv) return { tone: 'fault', text: srv, run: () => p.open({ v: 'server' }), key: 'link' };
        // 1a*. 0.45.3: what was set is not on the flash (full: the kit's store tries again by itself, mgu.js unsaved)
        if (p.ctx && p.ctx.settings && p.ctx.settings.unsaved === true && !demoNow) return { tone: 'fault', text: L('The settings were not saved: the old ones come back after a restart') };
        // 0.46.0: a part of a trip is lost and he has not read it yet (rec_keep.js; «Самописец» says what and why, and has the button)
        if (!demoNow && this._lost()) return { tone: 'fault', text: L('A part of a trip is lost: More › Recorder'), run: () => p.open({ v: 'rec' }), key: 'lost' };
        // 1a'. 0.38: a theme that can't be drawn and the one drawn instead of it (hud.js fallback); why: «О приложении»
        const other = live.find((e) => e.hud.fallback && e.hud.fallback.from && e.hud.fallback.to);
        if (other) {
            const t = L('{0} instead of {1}: the theme did not open', p.themeName(other, other.hud.fallback.to), p.themeName(other, other.hud.fallback.from));
            return { tone: 'fault', text: isHud(other) ? L('HUD: {0}', t) : t };
        }
        // 1a''. 0.40: an own dashboard that can't be up, a trial running (its drive is no demo of ours: before 3), page_dash.js
        const dash = p.dashPage && p.dash && p.E.cluster && p.E.cluster.hud ? p.dashPage : null;
        const own = (what) => { if (!dash) return null; try { return dash[what](p); } catch (e) { return null; } };
        const ownNow = own('fault') || own('trial');
        if (ownNow) return ownNow;
        // 1b. «Что нового» after an update (page_news.js): only where the page can be pressed, never over a demo playing
        //     (the drive's, BMW's warnings', the cameras' «Показать на приборке»: the same set as the header's DEMO chip)
        if (o.tasks !== false && !demoNow && typeof p.newsPhrase === 'function') {
            const n = p.newsPhrase();
            if (n) return n;
        }
        // 1c. 0.40: a dashboard came from the site
        const ownNew = o.tasks !== false && !demoNow ? own('news') : null;
        if (ownNew) return ownNew;
        // 2. tasks (only where the page can be pressed)
        if (o.tasks !== false) {
            const t = this.tasks();
            if (t.length) return { tone: 'task', text: t[0].text, tail: t.length > 1 ? L('· {0} more', t.length - 1) : '', run: t[0].run, task: t[0].id };
        }
        // 3. a demo: the drive, or BMW's warnings on the cluster (alerts_demo.js); a press stops both
        const demo = live.filter((e) => e.hud.demoPlaying && e.hud.demoPlaying());
        const warns = live.filter((e) => e.hud.alertsDemoPlaying && e.hud.alertsDemoPlaying());
        if (demo.length || warns.length) {
            const stopAll = () => { demo.forEach((e) => e.hud.stopDemo()); live.forEach((e) => { if (e.hud.alertsDemoPlaying && e.hud.alertsDemoPlaying()) e.hud.stopAlertsDemo(); }); p.kick(); };
            if (warns.length) {
                const left = Math.max.apply(null, warns.map((e) => e.hud.alertsDemoLeft()));
                return { tone: 'demo', text: L('BMW warnings demo · {0} s left: press to stop', Math.ceil(left / 1000)), run: stopAll };
            }
            const left = Math.max.apply(null, demo.map((e) => e.hud.demoLeft ? e.hud.demoLeft() : 0));
            return { tone: 'demo', text: L('Demo running · {0} s left: press to stop', Math.ceil(left / 1000)), run: stopAll };
        }
        // 4. waiting
        if (offline.length) return { tone: 'wait', text: L('Connecting to the cluster…') };
        if (live.some((e) => e.hud.activeName === 'off' && e.hud.vehHeld && !e.hud.wocHeld)) return { tone: 'wait', text: L('The car is off: the themes come back by themselves') };
        const held = live.find((e) => e.hud.activeName === 'off' && e.hud.claimBy);
        if (held) {
            const by = String(held.hud.claimBy), name = by.charAt(0).toUpperCase() + by.slice(1);
            return { tone: 'wait', text: isHud(held) ? L('The HUD is taken by {0}: it comes back by itself', name) : L('The cluster is taken by {0}: it comes back by itself', name) };
        }
        const waiting = live.find((e) => this._waited(e.id, !!(e.hud.activeName && e.hud.activeName !== 'off' && e.hud.targetState &&
            (e.hud.targetState.state === 'waiting' || e.hud.targetState.state === 'parked'))));
        if (waiting) return { tone: 'wait', text: isHud(waiting) ? L('The HUD is waiting for the car') : L('The cluster is waiting for the car') };
        // 4a. BMW's warnings off in the themes, the car standing (on the road it came first)
        if (noWarn) return noWarn;
        // 5. the map in the theme (0.38: not while the map is switched off for the cluster, nor under a theme without a window
        //    for it: his choices, no fault, nor on a car Maps on cluster does not support: nothing to repair, and mapInTheme
        //    is on by default now; the map's card says all three, in grey)
        const c = p.E.cluster, wst = c && c.hud && c.hud.waze && c.hud.waze.st;
        // 0.41.0: "BMW + map" chosen, and why BMW's own cluster stands there without it
        const cut = c && c.hud && c.hud.stock && p.get(c, 'on') !== false && p.chosen(c) === 'stockmap' ? c.hud.stock.trouble() : null;
        if (cut === 'old') return { tone: 'map', text: p.updateNote(c) };
        if (cut === 'refused') return { tone: 'map', text: L('{0}: Cluster renderer did not take the map\'s outline, BMW\'s own cluster shows', p.themeName(c, 'stockmap')) };
        if (cut === 'off') return { tone: 'map', text: L('{0}: the map in the themes is off: turn it on in {1}', p.themeName(c, 'stockmap'), PT.lang() === 'ru' ? '«' + L('Map') + '»' : L('Map')) };
        const noMap = !!(wst && wst.map && wst.map.cluster === 0);
        if (c && c.hud && p.get(c, 'mapInTheme') === true && p.get(c, 'on') !== false && !noMap) {
            const m = p.mapInfo();
            if (!m.ok && m.code !== 'noWindow' && m.code !== 'unsupported') return { tone: 'map', text: L('Everything works except the map: {0}', m.text) };
        }
        // 0.38: BMW's own cluster chosen with the phone's map on it: no theme wants the map, so mapInfo() has no word of its
        // faults; the map's own state has them
        const bmwMap = (e) => e.id === 'cluster' && e.hud.activeName === 'off' && p.get(e, 'on') !== false && p.chosen(e) === 'off' && p.clusterMap() === true;
        if (wst && bmwMap(c)) {
            const m = c.hud.waze.stateInfo();
            if (m && !m.ok) return { tone: 'map', text: L('Everything works except the map: {0}', PT.wazeText(m.code)) };
        }
        // 5b. 0.34 smart HUD: a HUD engine stepped aside for a route whose map went (stream_lost, slot_*, ...): BMW's own HUD
        //     is on the glass, not the map
        const lostOf = (e) => { const wm = e.hud.wocHeld === true && typeof e.hud.wocMapNow === 'function' ? e.hud.wocMapNow() : null; return wm && wm.now === 'lost' ? wm : null; };
        const lostHud = live.find((e) => e.hud.activeName === 'off' && lostOf(e));
        if (lostHud) { const wm = lostOf(lostHud); return { tone: 'map', text: L('Everything works except the map: {0}', PT.hudWhy(wm.why, wm.others)) }; }
        // 6. all well (0.34: a HUD engine stepped aside for Maps on cluster's map, up or coming, counts as shown: «HUD: карта»)
        const toMap = (e) => e.hud.activeName === 'off' && e.hud.wocHeld === true;
        // 0.38: BMW's own cluster with the map on it (bmwMap) counts as shown too, by its card's name
        // 0.41.0: and "BMW + map" that waits for the phone's map (BMW's cluster whole, as it should be)
        const waits = (e) => e.id === 'cluster' && p.get(e, 'on') !== false && p.stockWaits(e);
        const shown = live.filter((e) => (e.hud.activeName && e.hud.activeName !== 'off') || toMap(e) || bmwMap(e) || waits(e));
        if (!shown.length) return { tone: 'off', text: L('Showing BMW\'s own cluster and HUD') };
        const name = (e) => (toMap(e) ? L('the map') : p.themeName(e, waits(e) ? 'stockmap' : e.hud.activeName));
        const sc = shown.find((e) => e.id === 'cluster'), sh = shown.find((e) => e.id === 'hud');
        const tail = sc && sh ? L('· cluster: {0} · HUD: {1}', name(sc), name(sh)) : sc ? L('· cluster: {0}', name(sc)) : L('· HUD: {0}', name(sh));
        return { tone: 'ok', text: L('Everything works'), tail };
    }
}

PageStatus.MapSeen = MapSeen;
PageStatus.mapUp = mapUp;
module.exports = PageStatus;
