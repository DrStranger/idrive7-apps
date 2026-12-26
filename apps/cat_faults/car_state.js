'use strict';
/**
 * car_state.js - is the car standing, is its engine off, is the ignition on: what the reads (link.js) and above all the
 * clear (clear.js) ask before anything is sent. Every value keeps the moment it came from the car, and a value that is
 * not there, not filled in or old is "unknown", never "fine" (kit/parked.js takes unknown for parked: not used here).
 *
 *   speed   Vehicle2.statusCarSpeed2.speedVehicleCentreOfGravity (1/64 km/h; 65535: not filled in)
 *   rpm     CDS.statusEngineSpeed2.actualValueRPMEngineCrankshaft (1/4 rpm; 65535: not filled in)
 *   state   VehicleCondition, both copies (condition.js): 7 = ignition on, engine neither running nor starting
 *
 * A car that stands sends no new speed, so refresh() asks for speed and rpm again (the fields' getters): the page does
 * it once a second while it is open, and the clear before every single request. The state has no getter: its last
 * value counts while the car's service is there. When a service goes away, what it said is forgotten at that moment, and
 * once more when it is back (a value from before may be served late): it is unknown until the car says it anew.
 *
 * mark() goes up whenever the car is seen in any other way than "ignition on, engine off": another state, an unknown
 * one, any engine speed. A clear wants the mark of the read that it goes by (clear.js): what the units stored may have
 * changed, and units that slept have woken up. turns() goes up with every change of the state.
 */
const mono = require('./mono');
const { IFACE, FIELDS, stateOf } = require('./condition');

const SPEED = { iface: 'de.bmw.infotainment.vehicle.Vehicle2', field: 'statusCarSpeed2', part: 'speedVehicleCentreOfGravity' };
const RPM = { iface: 'de.bmw.infotainment.vehicle.CDS', field: 'statusEngineSpeed2', part: 'actualValueRPMEngineCrankshaft' };
/** A speed or rpm older than this is unknown. */
const FRESH_MS = 3000;
const UNFILLED = 65535;
/** The ignition on, the engine neither running nor starting: the state that a clear asks for. */
const ON = 7;

class CarState {
    constructor(signals, log) {
        this.signals = signals;
        this.log = log;
        this.v = { speed: null, rpm: null };      // { raw, at } of the last value; raw null: not filled in
        this.copies = {};                         // the car's state, by copy: 1..12 or null
        this.subs = {};
        this.marks = 0;
        this.turned = 0;
        this.was = null;                          // the state as it was last seen
    }
    mark() { return this.marks; }
    turns() { return this.turned; }
    _seen() {
        const s = this.state();
        if (s !== ON) this.marks++;
        if (s !== this.was) { this.was = s; this.turned++; }
    }
    /** A value of the car: { raw, at }. */
    _take(name, src, v) {
        const raw = v ? v[src.part] : undefined;
        const good = typeof raw === 'number' && isFinite(raw) && raw >= 0 && raw < UNFILLED;
        this.v[name] = { raw: good ? raw : null, at: mono() };
        if (name === 'rpm' && good && raw > 0) this.marks++;
    }
    /**
     * The kit keeps in sub.available whether the car's service is there: at the moment it goes, and when it comes, its
     * values are forgotten. (The kit says that it is there before it asks for the values, and before the car sends any.)
     */
    _watchGone(name, sub) {
        let there = sub.available;
        Object.defineProperty(sub, 'available', { configurable: true, enumerable: true, get: () => there, set: (v) => {
            const was = there !== false;
            there = v;
            if (v !== false && was) return;
            if (name === 'state') { this.copies = {}; this._seen(); } else this.v[name] = null;
        } });
    }

    /** Watch the three; never throws. */
    start() {
        const take = (name, src) => (v) => this._take(name, src, v);
        const watch = (name, iface, handlers) => Promise.resolve().then(() => this.signals.watch(iface, '1', handlers, this.log))
            .then((s) => { this.subs[name] = s || null; if (s) this._watchGone(name, s); if (name === 'state') this._seen(); }).catch((e) => { this.log.warn('car: ' + name + ': ' + (e && e.message || e)); });
        const states = {};
        FIELDS.forEach((f) => { states[f] = (v) => { this.copies[f] = stateOf(v); this._seen(); }; });
        return Promise.all([
            watch('speed', SPEED.iface, { [SPEED.field]: take('speed', SPEED) }),
            watch('rpm', RPM.iface, { [RPM.field]: take('rpm', RPM) }),
            watch('state', IFACE, states),
        ]).then(() => this);
    }

    /** Ask the car for speed and rpm now; resolves when both answered or after ms. Never throws. */
    refresh(ms) {
        const limit = ms || 1200;
        const ask = (name, src) => {
            const s = this.subs[name], p = s && s.proxy;
            if (!p || typeof p.getValue !== 'function') return Promise.resolve();
            return new Promise((resolve) => {
                const t = setTimeout(resolve, limit);
                const end = () => { clearTimeout(t); resolve(); };
                setImmediate(() => {
                    let r;
                    try { r = Promise.resolve(p.getValue(src.field, limit)); } catch (e) { end(); return; }
                    r.then((v) => this._take(name, src, v)).catch(() => {}).then(end);
                });
            });
        };
        return Promise.all([ask('speed', SPEED), ask('rpm', RPM)]).then(() => {});
    }

    _there(name) { const s = this.subs[name]; return !!s && s.available !== false; }
    /** The value's raw number read within maxMs, else null. */
    _fresh(name, maxMs) {
        const x = this.v[name];
        if (!x || x.raw === null || !this._there(name)) return null;
        const age = mono() - x.at;
        return age >= 0 && age <= maxMs ? x.raw : null;
    }
    /** Speed in km/h as read in the last 3 s, or null. */
    speed() { const r = this._fresh('speed', FRESH_MS); return r === null ? null : r / 64; }
    /** Engine speed in rpm as read in the last 3 s, or null. */
    rpm() { const r = this._fresh('rpm', FRESH_MS); return r === null ? null : r / 4; }
    /**
     * The car's state 1..12, or null when unknown: no copy known, the service gone, or the two copies not agreeing
     * (then nobody can say what the car is doing).
     */
    state() {
        if (!this._there('state')) return null;
        const known = FIELDS.map((f) => this.copies[f]).filter((n) => typeof n === 'number');
        return known.length && known.every((n) => n === known[0]) ? known[0] : null;
    }
    /**
     * For a read, which changes nothing: true (the last speed the car gave is 0, and its service is there), false (it
     * moves), null (no speed known). A standing car may keep quiet about its speed, so its age does not count here.
     */
    standing() {
        const x = this.v.speed;
        if (!x || x.raw === null || !this._there('speed')) return null;
        return x.raw === 0;
    }
}

module.exports = { CarState, FRESH_MS, SPEED, RPM, ON };
