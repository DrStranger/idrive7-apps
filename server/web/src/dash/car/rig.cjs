'use strict';
/**
 * rig.cjs - one car for one picture: the car's own engine (shared/hud.js) with made-up signals, driven by the minute of
 * shared/demo_script.js. The signals go in where the car's do, raw, so what is drawn went the whole way: the decoding
 * in kit/runtime/car.js, the smoothing, the readouts' own rounding, the 50 ms beat. engine.ts wraps this for the page,
 * tools/dash_stage_check.js runs it in Node; both get the same messages out of it.
 *
 * The clock is the caller's (world.cjs): step(ms) lets time go by, nothing else moves. The minute of the drive has its
 * own hand on that clock (at, seek), so the slider can jump while the clock only goes forward.
 */
const HudApp = require('../../../../../shared/hud');
const DemoShow = require('../../../../../shared/demo_script');
const CamsShow = require('../../../../../shared/cams_show');
const { THEMES } = require('../../../../../shared/hud_themes');
const sensors = require('../../../../../shared/sensors');
const app = require('../../../../../apps/cat_clusters/app.json');

/** The cluster's own settings and the shared ones, without the cluster's prefix (what shared/settings_view.js does). */
const SCHEMA = app.settings.filter((s) => !/^h_/.test(s.key)).map((s) => Object.assign({}, s, { key: s.key.replace(/^c_/, '') }));

const TICK = 50, SLOW = 1000;
const SETTLE = 700;                   // ms played unseen after a jump, for the smoothed needle to arrive
// the car's bus units (kit/runtime/car.js turns them back)
const RAW = {
    rpm: (v) => v / 0.25, speed: (v) => v / 0.015625, g: (v) => (v * 9.80665 + 65) / 0.002, temp: (v) => v + 48,
    torque: (v) => (v + 1023.5) / 0.5, boost: (v) => v / 0.01,
};
/** The drive modes by the ids of shared/dash (sources.js MODES), as the car numbers them. */
const MODE = { comfort: 4, comfortplus: 5, adaptive: 10, sport: 1, sportplus: 2, individual: 3, eco: 7, ecoplus: 8 };
/** A model for «Модель машины» on an own dashboard: without one chosen the car writes nothing there, and the picture would have nothing to place. */
const BADGE = 'M135i';
const V = 'de.bmw.infotainment.vehicle.', FES = 'de.bmw.infotainment.drivingexcitement.FES', KOMBI = 'de.bmw.infotainment.KombiIF';
const INFRA = 'de.bmw.infrastructure.', MEDIA = 'de.bmw.infotainment.hmi.hmimediastate.HmiMediaState';

/** What the plate shows while the editor's switch is on; the camera's are the car's own five steps (cams_show.js). */
const NOTES = {
    amber: { kind: 'cc', red: false, head: 'CHECK CONTROL', title: 'Низкий уровень омывателя', sub: 'Подробности в iDrive: Мой автомобиль' },
    red: { kind: 'cc', red: true, head: 'CHECK CONTROL', title: 'Двигатель: остановитесь', sub: 'Подробности в iDrive: Мой автомобиль' },
};
/** The run timer while the editor's switch is on: one run, over; its words are Runs.noteRu's and hudText's (tools/dash_stage_check.js compares). */
const RUN = { k: '0-100', t: 5.12, q: 'ok', best: null, prev: 4.98, bucket: null };
class RunTimer {
    constructor() { this.on = false; }
    card() { return this.on ? RUN : null; }
    shown() { return this.on ? { t: RUN.t, running: false } : null; }
    best() { return { t: RUN.prev }; }
    state() { return ''; }
    static noteRu() { return { kind: 'run', red: false, tone: 'run', head: 'РАЗГОН 0-100', title: '5,12 с', sub: 'Лучший: 4,98 с' }; }
    static hudText() { return '0-100 5.12 · BEST 4.98'; }
}

class Rig {
    /**
     * o: { clock, name, layout, theme, settings, dataDir, put(name, text), log }. layout: a built-in one's object or what
     * shared/dash compile() gave (its colours are in it); theme: colours for a layout that only names them. put: where the
     * engine will find the layout, for the names it reads from its data folder.
     */
    constructor(o) {
        this.clock = o.clock;
        this.put = o.put;
        this.at0 = 0;                 // the minute's place when the clock said clock0
        this.clock0 = this.clock.now;
        this.rate = 1;                // 0: the drive stands still, the clock (and the shaders' u_time) goes on
        this.beats = 0;
        this.night = false;
        this.note = null;
        this.cam = null;
        this.state = { mode: '', media: true, cold: false, full: false, run: false };
        this.runs = new RunTimer();
        this.watched = new Map();     // interface -> [handlers]
        this.listeners = [];
        this.values = {};
        SCHEMA.forEach((s) => { this.values[s.key] = s.default; });
        Object.assign(this.values, { byMode: false, badge: 'none', autoStart: true, holiday: 'off' }, o.settings || {});
        this.items = new Map(SCHEMA.map((s) => [s.key, Object.assign({}, s)]));
        this.lines = [];
        const say = (lvl) => (...a) => { if (lvl !== 'info') this.lines.push(lvl + ' ' + a.join(' ')); if (this.lines.length > 200) this.lines.shift(); if (o.log) o.log(lvl, a.join(' ')); };
        this.log = { info: say('info'), warn: say('warn'), error: say('error'), debug: say('info') };
        this._name(o.name, o.layout, o.theme);
        this.hud = new HudApp({
            log: this.log,
            settings: {
                schema: SCHEMA,
                get: (k) => this.values[k],
                set: (k, v) => this.setting(k, v),
                item: (k) => this.items.get(k),
                display: (k) => String(this.values[k]),
                onChange: (fn) => { this.listeners.push(fn); },
            },
            signals: { watch: (iface, inst, handlers) => this._watch(iface, handlers) },
            spec: { id: 'cat_clusters', config: { target: 'panel', statusName: 'Cluster', tankLitres: 65, waze: {} } },
            dataDir: o.dataDir || '/data',
            // noon on the Greenwich meridian by day; the same hour at the other side of the world is the night
            clock: { offset: () => 0, place: () => ({ lat: 0, lon: this.night ? 180 : 0 }) },
            runs: this.runs,
            // an own dashboard (Cat Clusters 0.40.0) comes to the engine by this hook and not from a file; this one is always good:
            // check() has passed it before anybody draws it
            ownDash: { has: (id) => id === this.name, load: () => ({ layout: JSON.parse(this.text) }), title: () => '' },
        });
        const hud = this.hud;
        hud.dmeOff = true;
        hud.alerts.own = () => this.note || hud._runNote();
        hud.loadPeer = { fullLoadAt: () => (this.state.full ? this.clock.now - this.clock.start : null) };
        hud.cams = { note: () => this.cam, mapHead: () => '' };
        this._number();
        // before the engine's own timers, so each of its beats finds fresh signals
        this.timers = [];
    }

    /** The connections in order, numbered as they are made. */
    _number() { this.hud.clients.forEach((c, i) => { c.no = i; }); }

    /** Starts it: signals, the engine, the first beat. */
    start(io) {
        this._slow();
        this._fast();
        this.timers.push(io.setInterval(() => this._fast(), TICK), io.setInterval(() => this._slow(), SLOW));
        this.clearInterval = io.clearInterval;
        this.hud.start();
        this._number();
        this.step(TICK * 2);
    }

    stop() {
        this.timers.forEach((t) => this.clearInterval(t));
        this.timers = [];
        this.hud.stop();
        this.clock.clear();
    }

    /** The layout and its theme under a name the engine will ask for; the theme choice learns the name. */
    _name(name, layout, theme) {
        this.name = name;
        const it = this.items.get('hudLayout');
        if (!(it.options || []).some((x) => x[0] === name)) it.options = (it.options || []).concat([[name, name]]);
        if (theme && typeof layout.theme === 'string') THEMES[layout.theme] = theme;       // compile()'s layouts carry their colours themselves
        this.text = JSON.stringify(layout);
        this.put(name, this.text);
        this.values.hudLayout = name;
        this.values.on = true;
        if (!this.model) this.values.badge = layout.own === true ? BADGE : 'none';
    }

    /** Another layout (or the same one changed): the car's own rebuild, then one beat so every readout has its value. */
    show(name, layout, theme) {
        this._name(name, layout, theme);
        this.hud.broken.clear();
        this.hud._rebuild();
        this._number();
        this.hud._tick();
    }

    /** One of the app's settings, by the cluster's own name (units, warnOil, badge, ...). */
    setting(k, v) {
        if (k === 'badge') this.model = true;
        if (this.values[k] === v) return;
        this.values[k] = v;
        this.listeners.forEach((fn) => fn(k, v));
        this._number();
    }

    /* ---------- time ---------- */

    /** The place in the drive's minute, ms. */
    get at() { return (this.at0 + (this.clock.now - this.clock0) * this.rate) % DemoShow.SHOW_MS; }
    _pin(at) { this.at0 = at; this.clock0 = this.clock.now; }
    /** The drive goes on or stands; the clock goes on either way. */
    play(on) { const a = this.at; this.rate = on ? 1 : 0; this._pin(a); }
    /** Jumps to `at` ms: what the smoothing remembers is played over first, so the needle does not sweep there. */
    seek(at) {
        const to = ((at % DemoShow.SHOW_MS) + DemoShow.SHOW_MS) % DemoShow.SHOW_MS, was = this.rate;
        this.rate = 1;
        this._pin(Math.max(0, to - SETTLE));
        this._slow();
        this.step(Math.min(to, SETTLE));
        this.rate = was;
        this._pin(to);
        if (to < SETTLE || !was) this.step(TICK * 2);
    }
    step(ms) { this.clock.advance(ms); }
    /** Metres driven so far: the made-up map moves by them. */
    get way() { return this.hud.waze ? this.hud.waze.m : 0; }

    /* ---------- signals ---------- */

    _watch(iface, handlers) {
        if (!this.watched.has(iface)) this.watched.set(iface, []);
        const list = this.watched.get(iface);
        list.push(handlers);
        const sub = { shutdown: () => { const i = list.indexOf(handlers); if (i >= 0) list.splice(i, 1); } };
        // answered at once, not on a promise's turn: which beat sees it must not depend on the page
        const now = { then: (ok) => { if (ok) ok(sub); return now; }, catch: () => now };
        return now;
    }
    _feed(iface, field, v) {
        (this.watched.get(iface) || []).forEach((h) => { if (typeof h[field] === 'function') h[field](v); });
    }

    frame() {
        const v = this.values;
        if (!this.plan) this.plan = DemoShow.plan(v.redline, v.redline - v.shiftBefore);
        const f = DemoShow.frameAt(this.at, this.plan, v.warnOil);
        return this.state.cold ? Object.assign(f, { oil: 38, coolant: 46 }) : f;
    }

    _fast() {
        const f = this.frame(), V2 = V + 'Vehicle2', C2 = V + 'CDS2';
        this._feed(V + 'CDS', 'statusEngineSpeed2', { actualValueRPMEngineCrankshaft: RAW.rpm(f.rpm) });
        this._feed(V2, 'statusCarSpeed2', { speedVehicleCentreOfGravity: RAW.speed(f.speed) });
        this._feed(C2, 'statusLongitudinalAccelerationMassCenter', { longitudinalAccelerationCentreOfGravity: RAW.g(f.gLong) });
        this._feed(C2, 'statusLateralAccelerationMassCenter', { lateralAccelerationCentreOfGravity: RAW.g(f.gLat) });
        this._feed(FES, 'statusActualValueTorque2', { actualValueTorqueCrankshaft: RAW.torque(f.torque) });
        this._feed(FES, 'statusSwitchDriveDynamicSport2', { displayBoostPressure: RAW.boost(Math.max(0, f.boost)) });
        const gear = f.gear > 0;
        this._feed(INFRA + 'VehicleInformation', 'statusGearboxDrive', { statusActualGearDrive: gear ? 'G' + f.gear : 'N_OR_P', statusActualStageDrive: gear ? 'D' : f.stage || 'P' });
        this._feed('de.bmw.infotainment.misc.MDrive', 'dataDisplayGearbox', { displayProgramGearbox: f.program === 'S' ? 'S_MINUS_PROGRAMM' : f.program === 'M' ? 'M_MINUS_PROGRAMM' : 'D_PROGRAMM' });
        if (++this.beats % 5 === 0) this._units(f);
        if (this.hud && this.hud.waze) this.hud.waze.m += f.speed / 3.6 * TICK / 1000 * this.rate;
    }

    /**
     * The readouts the car's own units give over diagnostics (oil pressure, the gearbox's oil, the intake air...): there
     * is no diagnostics here, so the values the engine itself makes up for its demo drive (hud.js _demoSensor), put
     * where the diagnostics would have put them. The engine's allowed maximum is the redline: no cold-engine limit.
     */
    _units(f) {
        const h = this.hud, at = this.clock.now;
        if (!h) return;
        const vals = h.sensVals || (h.sensVals = {});
        sensors.LIST.forEach((s) => {
            const v = s.id === 'revLimit' ? this.values.redline : h._demoSensor(s.id, f);
            if (typeof v === 'number') vals[s.id] = { v, at, staleMs: 5000 };
        });
        h.intakeDme = 31; h.intakeDmeAt = at;
        h.hvSoc = 64; h.hvSocAt = at;
    }

    _slow() {
        const f = this.frame();
        this._units(f);
        this._feed(V + 'CDS', 'statusEngineTemperature', { temperatureEngineDrive: RAW.temp(f.coolant), temperatureEngineOilDrive: RAW.temp(f.oil) });
        // the owner's own scale of the minute: the first half in COMFORT, the second in SPORT (demo_script.js); or the mode he looks at
        const S = this.state;
        this._feed(FES, 'statusFESVehicleDynamicSwitchHMI', { actualValueModeDrivingExperience: MODE[S.mode] || (this.at < DemoShow.SHOW_MS / 2 ? MODE.comfort : MODE.sport) });
        this._feed(KOMBI, 'statusRangeTankStatus', { fluidLevelFuelTank: 38, range: 310 });
        this._feed(INFRA + 'EnvironmentalInformation', 'ExteriorTemperature', { temperatureExterior: (18 + 40) / 0.5 });
        this._feed(V + 'Vehicle', 'statusNewCurrentUnitsStatusExt', { unitOfMeasurementAirPressure: 1, unitOfMeasurementTemperature: 1 });
        this._feed(V + 'TPMS', 'statusTyrePressure', { actualValuePressureTyreFLH: 24, actualValuePressureTyreFRH: 24, actualValuePressureTyreRLH: 26, actualValuePressureTyreRRH: 26 });
        this._feed(V + 'TPMS', 'statusTyreTemperature', { actualValueTemperatureTyreFLH: 70, actualValueTemperatureTyreFRH: 70, actualValueTemperatureTyreRLH: 73, actualValueTemperatureTyreRRH: 73 });
        this._feed(MEDIA, 'playerMetadata', { sink: 'FRONT', menuEntry: 1, trackId: 7, uiType: 'TWO_LINES', firstLineText: S.media ? 'Название песни' : '', firstLineType: 'TITLE',
            secondLineText: S.media ? 'Исполнитель' : '', secondLineType: 'ARTIST', threeRowText: '' });
        this._feed(MEDIA, 'trackProgress', { sink: 'FRONT', menuEntry: 1, trackId: 7, elapsed: Math.round(this.at) + 60000, total: 214000, hasProgress: true, isSeekable: true });
    }

    /* ---------- the editor's switches ---------- */

    setMap(on) { this.hud.waze.set(!!on); this._number(); this.hud._tick(); }
    /** 'amber', 'red', or '' for none. */
    setWarning(k) { this.note = NOTES[k] || null; this.hud._tick(); }
    /** The camera ahead: true for one under the limit, or one of the steps' ids (point, amber, red, avg, redLight). */
    setCamera(k) {
        const id = k === true ? 'point' : k;
        const s = id ? CamsShow.prototype.demoNotes.call({ lang: () => 'ru' }, 'ru').find((x) => x.id === id) : null;
        this.cam = s ? s.note : null;
        this.hud._tick();
    }
    /**
     * What the car is doing, for the conditions of shared/dash (sources.js MODES and IS): { mode: one of the eight or '' (as the drive goes),
     * media, cold, full (throttle), run (the run timer's card) }. What is left out is as it is without a switch.
     */
    setState(s) {
        const was = this.state, h = this.hud;
        this.state = { mode: MODE[s && s.mode] ? s.mode : '', media: !(s && s.media === false), cold: !!(s && s.cold), full: !!(s && s.full), run: !!(s && s.run) };
        this.runs.on = this.state.run;
        // an engine that was warm once in a drive is not cold again in it: another drive
        if (was.cold !== this.state.cold) h.driveSeq++;
        h.autoAt = -Infinity;                 // what the conditions ask is worked out four times a second: now
        this._slow(); this._fast();
        h._tick();
    }
    setNight(on) {
        if (this.night === !!on) return;
        this.night = !!on;
        this.hud._rebuild(); this._number(); this.hud._tick();
    }

    /** What went wrong with the layout, in the engine's own words, or '' (it falls back to another one in the car). */
    problem() {
        const h = this.hud;
        return h.fallback ? String(h.fallback.why || '') || 'fallback' : h.problem ? String(h.problem) : '';
    }
}
Rig.SHOW_MS = DemoShow.SHOW_MS;
Rig.SCHEMA = SCHEMA;

module.exports = Rig;
