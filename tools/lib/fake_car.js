'use strict';
/**
 * fake_car.js - a car on the bench for apps/cat_faults: control units that answer over the head unit's diagnostic
 * transport the way real ones do and do not, the car's speed, rpm and state, and a clock that the test moves. The app's
 * own modules run on it unchanged (tools/faults_clear_check.js, tools/faults_app_check.js).
 *
 *   const clock = require('./lib/fake_car').clock();          // before the app's modules load: no real time passes
 *   const car = new FakeCar({ units: [{ a: 0x12, type: '0F2A10', dtcs: { 140110: 0x09 } }, ...] });
 *   car.signals                                               // the kit's signals module, for the app
 *   car.sent                                                  // every request that reached the transport: 'DF 14 FF FF FF'
 *   car.speed = 12; car.rpm = 800; car.state = 10;            // the car's values from now on (null: not filled in)
 *
 * A unit: { a, type, dtcs: { code: status }, delay (ms), and how it takes each request, 'ok' when not given:
 *   read:    'ok' | 'refused' | 'silent' | 'pending' (78, then the answer) | 'late' (after the reader gave up)
 *   ident:   'ok' | 'refused' | 'silent'
 *   clearAll, clear:  'ok' | 'silent' | 'late' | a refusal's number (0x22, 0x7E, 0x7F, 0x33 ...) | 'pending' | 'wait'
 *            (78 and nothing more) | 'busy' (21 every time) | 'busy1' (21 once, then ok)
 *   leave:   how it takes 10 01: 'ok' | 'silent' | a refusal's number | 'late1' (nothing the first time, then ok)
 *   session: 'ok' | 'silent' | a refusal's number;     in the extended session the clear is taken unless inSession says
 *            otherwise (the same words)
 *   back:    { code: status } entries that are there again at once after a clear
 *   on(request, reply):  the test's own answer (true: taken) }
 */
const RealTimeout = global.setTimeout, realNow = Date.now;
let installed = null;

/** The clock: Date.now, process.hrtime and the timers, moved only by tick(ms). creep(true): hrtime also moves by a microsecond with every look at it, for a real one never says the same twice. */
function clock() {
    if (installed) return installed;
    const START = Date.UTC(2026, 11, 25, 19, 10, 0);
    let now = START, seq = 0, wall = 0, creeps = false, looks = 0;
    const q = new Map();
    class Handle { constructor(id) { this.id = id; } ref() { return this; } unref() { return this; } hasRef() { return false; } }
    const add = (fn, ms, args, every) => { const id = ++seq, d = Math.max(1, Number(ms) || 0); q.set(id, { at: now + d, ms: d, fn, args, every }); return new Handle(id); };
    const clear = (h) => { if (h) q.delete(h.id === undefined ? Number(h) : h.id); };
    global.setTimeout = (fn, ms, ...a) => add(fn, ms, a, false);
    global.setInterval = (fn, ms, ...a) => add(fn, ms, a, true);
    global.clearTimeout = clear; global.clearInterval = clear;
    Date.now = () => now + wall;
    process.hrtime = (prev) => {
        const ms = now - START + 1e6 + (creeps ? ++looks : looks) / 1000, s = Math.floor(ms / 1000), ns = Math.round((ms - s * 1000) * 1e6);
        if (!prev) return [s, ns];
        const ds = s - prev[0], dns = ns - prev[1];
        return dns < 0 ? [ds - 1, dns + 1e9] : [ds, dns];
    };
    const flush = () => new Promise((res) => setImmediate(() => setImmediate(() => setImmediate(() => setImmediate(res)))));
    installed = {
        START, flush, now: () => now,
        /** the head unit's time set by GPS: only Date.now jumps */
        setWall(ms) { wall = ms; },
        creep(on) { creeps = on; },
        timers: () => q.size,
        /** the event loop stands still for ms: time passes, no timer and no event is served */
        stall(ms) { now += ms; },
        async tick(ms) {
            const end = now + ms;
            await flush();
            for (let guard = 0; guard < 200000; guard++) {
                let best = null, id = 0;
                q.forEach((t, k) => { if (t.at <= end && (!best || t.at < best.at || (t.at === best.at && k < id))) { best = t; id = k; } });
                if (!best) break;
                now = Math.max(now, best.at);
                if (best.every) best.at = now + best.ms; else q.delete(id);
                best.fn.apply(null, best.args);
                await flush();
            }
            now = Math.max(now, end);                    // (a stall inside a timer has moved it further)
            await flush();
        },
        /** Move on until p is settled (or ms are over: then it throws). Returns p's value. */
        async until(p, ms, step) {
            let done = false, value, error = null;
            p.then((v) => { done = true; value = v; }, (e) => { done = true; error = e || new Error('rejected'); });
            const end = now + (ms || 180000);
            await flush();
            while (!done && now < end) await installed.tick(step || 50);
            if (!done) throw new Error('nothing after ' + (ms || 180000) + ' ms');
            if (error) throw error;
            return value;
        },
    };
    return installed;
}

const hex = (n) => n.toString(16).toUpperCase().padStart(2, '0');
const three = (code) => { const n = parseInt(code, 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };

const TASU = 'com.harman.infotainment.systemfunctions.tasu.tasu.InternalTasu';
const SPEED = 'de.bmw.infotainment.vehicle.Vehicle2', RPM = 'de.bmw.infotainment.vehicle.CDS';
const STATE = 'de.bmw.infrastructure.VehicleCondition', POWER = 'de.bmw.infotainment.lifecycle.lifecycle.Lifecycle', KOMBI = 'de.bmw.infotainment.KombiIF';

class FakeCar {
    constructor(o) {
        o = o || {};
        this.units = new Map();
        (o.units || []).forEach((u) => this.units.set(u.a, Object.assign({ type: null, dtcs: {}, delay: 40 + this.units.size * 15 }, u, { dtcs: Object.assign({}, u.dtcs) })));
        this.sent = [];                       // 'DF 19 02 0C'
        this.log = [];                        // [ms, 'DF 19 02 0C']
        this.inSession = new Set();
        this.busyFor = 0;                     // so many requests are turned away as "busy" first
        this.refuse = null;                   // the transport's verdict for every request, when set
        this.noLink = !!o.noLink;
        this.zone = o.zone === undefined ? null : o.zone;     // minutes east of UTC the cluster shows; null: it shows no time
        this.getters = o.getters !== false;   // the car answers when asked for speed and rpm
        this.onSend = null;                   // fn(text, n): the test's own doing as a request leaves
        this.mute = null;                     // fn(text): true: the request goes out, but the transport's word never comes (its call fails after 8 s)
        this._speed = o.speed === undefined ? 0 : o.speed;
        this._rpm = o.rpm === undefined ? 0 : o.rpm;
        this._copies = { VehicleCondition: o.state === undefined ? 7 : o.state, vehicleConditionNoCrc: o.state === undefined ? 7 : o.state };
        this._power = 'FULL_ON_USER_ON';
        this.watches = [];
        this.frames = [];                     // listeners of sendTasuResponse
        const self = this;
        this.signals = {
            watch(iface, inst, handlers) {
                const w = { iface, inst: String(inst), handlers, sub: null };
                w.sub = { iface, available: !(o.missing || []).includes(iface), proxy: null, error: null };
                w.sub.proxy = { getValue: (f) => (self.getters && w.sub.available ? Promise.resolve(self._value(iface, f)) : new Promise(() => {})) };
                self.watches.push(w);
                setImmediate(() => { if (w.sub.available) Object.keys(handlers).forEach((f) => { const v = self._value(iface, f); if (v !== undefined) handlers[f](v); }); });
                return Promise.resolve(w.sub);
            },
            proxy: (iface) => (iface !== TASU || self.noLink ? Promise.reject(new Error('no such interface here')) : Promise.resolve({ tasu: true })),
            on: (p, name, fn) => { if (name === 'sendTasuResponse') self.frames.push(fn); return Promise.resolve(); },
            onAvailable: (p, fn) => { fn(true); return Promise.resolve(); },
            call: (p, method, x) => self._call(method, x),
            loadConfig: () => null, hasNative: () => true, set: () => Promise.reject(new Error('this app writes no field')),
        };
    }

    _value(iface, f) {
        if (iface === SPEED) return { speedVehicleCentreOfGravity: this._speed === null ? 65535 : Math.round(this._speed * 64) };
        if (iface === RPM) return { actualValueRPMEngineCrankshaft: this._rpm === null ? 65535 : Math.round(this._rpm * 4) };
        if (iface === STATE) return { statusConditionVehicle: this._copies[f] === null ? 15 : this._copies[f] };
        if (iface === POWER) return this._power;
        if (iface === KOMBI && this.zone !== null) {
            const d = new Date(Date.now() + this.zone * 60000);
            return { displayHour: d.getUTCHours(), displayMinute: d.getUTCMinutes(), displaySecond: d.getUTCSeconds(), displayDateDay: d.getUTCDate(), displayDateWeekDay: d.getUTCDay(), displayDateMonth: d.getUTCMonth() + 1, displayDateYear: d.getUTCFullYear(), statusDisplayClockTimeDate: 1 };
        }
        return undefined;
    }
    /** Tell every watch of iface its values. */
    tell(iface) { this.watches.forEach((w) => { if (w.iface === iface && w.sub.available) Object.keys(w.handlers).forEach((f) => w.handlers[f](this._value(iface, f))); }); }
    set speed(v) { this._speed = v; this.tell(SPEED); }
    set rpm(v) { this._rpm = v; this.tell(RPM); }
    set state(v) { this._copies = { VehicleCondition: v, vehicleConditionNoCrc: v }; this.tell(STATE); }
    /** one copy of the state alone */
    copy(name, v) { this._copies[name] = v; this.tell(STATE); }
    set power(v) { this._power = v; this.tell(POWER); }
    /** a service of the car gone, or there again: then the kit asks for the fields that can be asked (speed, rpm), and only for them */
    service(iface, on) {
        this.watches.forEach((w) => {
            if (w.iface !== iface) return;
            w.sub.available = !!on;
            if (on && this.getters && (iface === SPEED || iface === RPM)) Object.keys(w.handlers).forEach((f) => w.handlers[f](this._value(iface, f)));
        });
    }
    /** the car says nothing more by itself and answers no question about iface: its last value gets old */
    quiet() { this.getters = false; }

    /* ---------------- the transport ---------------- */
    _call(method, x) {
        if (method !== 'sendTasuRequest') return Promise.reject(new Error('no method ' + method));
        if (x.sourceAddress !== 0xF2 || x.subroutineID !== 0 || x.udsDataLength !== x.udsData.length) return Promise.reject(new Error('a malformed request'));
        const text = [x.targetAddress, x.serviceID].concat(Array.from(x.udsData)).map(hex).join(' ');
        this.log.push([Date.now(), text]);
        if (this.refuse) return Promise.resolve({ TasuErrorEnum: this.refuse });
        if (this.busyFor > 0) { this.busyFor--; return Promise.resolve({ TasuErrorEnum: 'APP_REQUEST_TEMPORARILY_NOT_ACCEPTED' }); }
        this.sent.push(text);
        const n = this.sent.length;
        if (this.onSend) this.onSend(text, n);
        const uds = [x.serviceID].concat(Array.from(x.udsData));
        (x.targetAddress === 0xDF ? Array.from(this.units.values()) : [this.units.get(x.targetAddress)]).filter(Boolean).forEach((u) => this._unit(u, uds, x.targetAddress === 0xDF));
        if (this.mute && this.mute(text)) return new Promise((res, rej) => setTimeout(() => rej(new Error('timeout')), 8000));
        return Promise.resolve({ TasuErrorEnum: 'NO_ERROR' });
    }
    /** A frame of unit a, ms from now, for every app that listens. */
    frame(a, uds, ms) {
        const go = () => { const b = Buffer.from([0, 0, 0, 0, 0, 0, a, 0xF2, 0].concat(uds)); this.frames.forEach((fn) => fn({ udsResponse: b, errorCode: 'NO_ERROR' })); };
        if (ms) setTimeout(go, ms); else go();
    }
    _unit(u, r, all) {
        const reply = (uds, ms) => this.frame(u.a, uds, ms === undefined ? u.delay : ms), no = (nrc, ms) => reply([0x7F, r[0], nrc], ms);
        if (u.on && u.on(r, reply, all)) return;
        const say = (how, yes) => {
            if (how === undefined || how === 'ok') yes(u.delay);
            else if (how === 'refused') no(0x31);
            else if (how === 'pending') { no(0x78); no(0x78, u.delay + 6000); yes(u.delay + 12000); } else if (how === 'wait') no(0x78);
            else if (how === 'late') yes(9000);
            else if (typeof how === 'number') no(how);
        };
        if (r[0] === 0x19 && r[1] === 0x02) {
            say(u.read, (ms) => setTimeout(() => {
                const mask = r[2], out = [0x59, 0x02, 0xFF];
                Object.keys(u.dtcs).forEach((c) => { if (u.dtcs[c] & mask) out.push.apply(out, three(c).concat(u.dtcs[c])); });
                this.frame(u.a, out);
            }, ms));
        } else if (r[0] === 0x22 && r[1] === 0xF1 && r[2] === 0x50) {
            say(u.type ? u.ident : 'refused', (ms) => reply([0x62, 0xF1, 0x50].concat(three(u.type)), ms));
        } else if (r[0] === 0x19 && (r[1] === 0x06 || r[1] === 0x04)) {
            const code = r.slice(2, 5).map(hex).join(''), have = u.dtcs[code] !== undefined, rec = u.records && u.records[code];
            if (!have || !rec || (r[1] === 0x04 && rec.at !== undefined && rec.at !== r[5])) no(0x31);
            else reply([0x59, r[1]].concat(three(code), u.dtcs[code], r[1] === 0x06 ? rec.counters : rec.record));
        } else if (r[0] === 0x14) {
            let how = this.inSession.has(u.a) ? (u.inSession === undefined ? 'ok' : u.inSession) : all ? u.clearAll : u.clear;
            if (how === 'busy') how = 0x21;
            if (how === 'busy1') { how = 0x21; u.clear = 'ok'; }
            say(how, (ms) => setTimeout(() => { u.dtcs = Object.assign({}, u.back); this.frame(u.a, [0x54]); }, ms));
        } else if (r[0] === 0x10) {
            let how = r[1] === 0x03 ? u.session : u.leave;
            if (how === 'late1') { how = 'silent'; u.leave = 'ok'; }
            say(how, (ms) => { if (r[1] === 0x03) this.inSession.add(u.a); else this.inSession.delete(u.a); reply([0x50, r[1], 0, 0x32, 1, 0xF4], ms); });
        } else no(0x11);
    }
}

/** A log that keeps its lines. */
function fakeLog() {
    const lines = [], out = { lines };
    ['info', 'warn', 'error', 'debug'].forEach((k) => { out[k] = function () { lines.push(k + ' ' + Array.prototype.map.call(arguments, (x) => (x && x.stack) || String(x)).join(' ')); }; });
    return out;
}

module.exports = { clock, FakeCar, fakeLog, TASU, SPEED, RPM, STATE, POWER, realNow, RealTimeout };
