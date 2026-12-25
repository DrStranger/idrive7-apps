'use strict';
/**
 * cardata/keys.js - BMW's keys and our fields (server/CARDATA.md "The keys and fields"): the 31 names the cardata container asks BMW for,
 * and how a value of BMW's becomes one of the 31 fields of data/cardata/out/state.json. Pure: no file, no clock, no log line; the caller
 * (cardata/main.js) hands in the time and takes the notes.
 *
 *   const K = require('./keys');
 *   K.KEYS_V                      1: the version of LIST. Another list is another container of keys at BMW (catrec-state-<KEYS_V>)
 *   K.LIST                        BMW's 31 descriptors, in their order. None of them is a place
 *   K.FIELDS                      our 31 fields: { kind: 'lock' | 'part' | 'flag' | 'number' | 'list', and for a number min, max, dec, whole, ym }
 *   K.WATCH                       the lock and the ten things that can stand open: what the two warnings are about
 *   K.take(key, entry, now, say)  one value of BMW's -> { f, v, t } or null; the same for an API answer and a stream message
 *   K.services(entry, now)        BMW's list of services -> { f: 'cbs', v: [{ id, code, ym, km, status }], t } or null: beside the one value take() has of it
 *                                 (dtc_n has two more members: list: [[address, 'CODE'], ...] and whole, see faultsOf)
 *   K.merge(f, x)                 x into the fields f when it is newer than what f holds -> true when taken
 *   K.fromApi(json, now, say)     the answer of .../telematicData -> [{ f, v, t }]
 *   K.fromStream(obj, vin, now, say)    a stream message as parsed -> [{ f, v, t }], or null when it names another car
 *   K.valid(field, v)             is v what state.json may hold for that field
 *   K.badSince(f)                 since when the car is not locked or has something open, by BMW's times; null when neither
 *
 * A value of BMW's is { value, unit?, timestamp }, all three strings on the one car that was looked at. The rules:
 *   - only a key of the table is looked at, by its own name (hasOwnProperty): BMW's object is never walked, so a key we did not ask for
 *     (a place, an identifier) is dropped unseen;
 *   - a value without a usable time does not exist: the time is BMW's own, ISO 8601 with a zone, from 2020 to ten minutes ahead of us;
 *   - lock, part, flag: a word we do not know, null or '' is { v: null }: «BMW no longer knows» replaces an older «open»;
 *   - a number that is not one, has a unit we do not take or lies outside its range is nothing: what we had stays, with its own time;
 *   - the newest time of a field wins, whichever way it came (merge).
 * say(field, why, detail) is told what was not understood: why is 'word', 'unit', 'range', 'time' or 'long'; detail is BMW's word, and only
 * when it is one (capitals and underscores): the caller logs it, an identifier cannot pass.
 * Never kept: a description, a title or a text of a service, a unit, the text of the fault memory, anything of a key that is not ours. Of the fault memory's entries only a
 * control unit's address (0..255) and a code (six hex digits) are taken, by a pattern, 300 at most: faultsOf(), for out/faults.json.
 */

const Rows = require('../lib/health_rows');

const KEYS_V = 1;
const T2020 = 1577836800000;                      // 1.1.2020 UTC: nothing of BMW's is older
const AHEAD_MS = 10 * 60000;                      // BMW's clock and ours
const SHORT = 64;                                 // characters of a value, the two long keys aside
const LONG = 64 * 1024;                           // ... of any value
const SERVICES_MAX = 16 * 1024, SERVICES_LOOK = 40;
const DTC_LOOK = 512;
const STREAM_LOOK = 200;                          // entries of one stream message
const HEARD_RE = /^vehicle(\.[A-Za-z0-9]{1,48}){1,10}$/;      // the name of a key of BMW's, as heard.json may hold it
const PLACE_RE = /location|destination|position\.|latitude|longitude/i;      // where the car is: not even the name is noted
const FORM_RE = /^[A-Za-z_]{1,24}$/, FORM_LOOK = 24;
const MILE = 1.609344, PSI = 0.0689476;

const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const plain = (x) => typeof x === 'object' && x !== null && !Array.isArray(x);

/* ---------------- our fields ---------------- */

const PARTS = ['door_fd', 'door_fp', 'door_rd', 'door_rp', 'win_fd', 'win_fp', 'win_rd', 'win_rp', 'boot', 'hood'];
const WATCH = Object.freeze(['lock'].concat(PARTS));
/** What says that the car was still in use at that time: the ten minutes of a warning are counted from the newest of them. */
const CLOCKS = Object.freeze(['odo_km', 'moving', 'ignition', 'engine']);
const PART = Object.freeze({ kind: 'part' }), FLAG = Object.freeze({ kind: 'flag' });
/** dec: decimals kept; unit: which row of UNITS. */
const num = (min, max, dec, unit, more) => Object.freeze(Object.assign({ kind: 'number', min, max, dec, whole: dec === 0, unit: unit || null }, more || {}));
const TYRE = num(0.5, 5, 2, 'bar');
/** The 31 fields of state.json and no other name (the receiver has the same table: lib/bmw_state.js; a check holds the two together). */
const FIELDS = Object.freeze({
    lock: Object.freeze({ kind: 'lock' }),
    door_fd: PART, door_fp: PART, door_rd: PART, door_rp: PART,
    win_fd: PART, win_fp: PART, win_rd: PART, win_rp: PART,
    boot: PART, hood: PART,
    moving: FLAG, ignition: FLAG, engine: FLAG,
    fuel_l: num(0, 200, 1, 'l'), fuel_pct: num(0, 100, 0, 'pct'), range_km: num(0, 3000, 0, 'km'), odo_km: num(0, 2000000, 0, 'km'),
    tyre_fl: TYRE, tyre_fr: TYRE, tyre_rl: TYRE, tyre_rr: TYRE,
    tyre_fl_t: TYRE, tyre_fr_t: TYRE, tyre_rl_t: TYRE, tyre_rr_t: TYRE,
    volt: num(5, 20, 2, 'v'),
    service_km: num(-100000, 100000, 0, 'km'),
    service_ym: num(202001, 209912, 0, null, { ym: true }),          // YYYYMM, MM 01..12
    dtc_n: num(0, 999, 0, null),
    // the same list of BMW's as service_ym has its month from, an entry a service: for the table of the car's state (server/HEALTH.md)
    cbs: Object.freeze({ kind: 'list' })
});

/* ---------------- BMW's keys ---------------- */

const AXLE = 'vehicle.chassis.axle.';
/** [BMW's descriptor, our field], in the order they are asked. The boot has two keys: the newer time wins. */
const ROWS = [
    ['vehicle.cabin.door.lock.status', 'lock'],
    ['vehicle.cabin.door.row1.driver.isOpen', 'door_fd'],
    ['vehicle.cabin.door.row1.passenger.isOpen', 'door_fp'],
    ['vehicle.cabin.door.row2.driver.isOpen', 'door_rd'],
    ['vehicle.cabin.door.row2.passenger.isOpen', 'door_rp'],
    ['vehicle.cabin.window.row1.driver.status', 'win_fd'],
    ['vehicle.cabin.window.row1.passenger.status', 'win_fp'],
    ['vehicle.cabin.window.row2.driver.status', 'win_rd'],
    ['vehicle.cabin.window.row2.passenger.status', 'win_rp'],
    ['vehicle.body.trunk.isOpen', 'boot'],
    ['vehicle.body.trunk.door.isOpen', 'boot'],
    ['vehicle.body.hood.isOpen', 'hood'],
    ['vehicle.isMoving', 'moving'],
    ['vehicle.drivetrain.engine.isIgnitionOn', 'ignition'],
    ['vehicle.drivetrain.engine.isActive', 'engine'],
    ['vehicle.drivetrain.fuelSystem.remainingFuel', 'fuel_l'],
    ['vehicle.drivetrain.fuelSystem.level', 'fuel_pct'],
    ['vehicle.drivetrain.lastRemainingRange', 'range_km'],
    ['vehicle.vehicle.travelledDistance', 'odo_km'],
    [AXLE + 'row1.wheel.left.tire.pressure', 'tyre_fl'],
    [AXLE + 'row1.wheel.right.tire.pressure', 'tyre_fr'],
    [AXLE + 'row2.wheel.left.tire.pressure', 'tyre_rl'],
    [AXLE + 'row2.wheel.right.tire.pressure', 'tyre_rr'],
    [AXLE + 'row1.wheel.left.tire.pressureTarget', 'tyre_fl_t'],
    [AXLE + 'row1.wheel.right.tire.pressureTarget', 'tyre_fr_t'],
    [AXLE + 'row2.wheel.left.tire.pressureTarget', 'tyre_rl_t'],
    [AXLE + 'row2.wheel.right.tire.pressureTarget', 'tyre_rr_t'],
    ['vehicle.electricalSystem.battery.voltage', 'volt'],
    ['vehicle.status.serviceDistance.next', 'service_km'],
    ['vehicle.status.conditionBasedServices', 'service_ym'],
    ['vehicle.electronicControlUnit.diagnosticTroubleCodes.raw', 'dtc_n']
];
const LIST = Object.freeze(ROWS.map((r) => r[0]));
const SERVICES = 'vehicle.status.conditionBasedServices';
const TABLE = Object.freeze(ROWS.reduce((o, r) => { o[r[0]] = r[1]; return o; }, {}));

/** The words of BMW that we know, capitals and letters only ('PARTIALLY_LOCKED' and 'PartiallyLocked' are one word). */
const WORDS = Object.freeze({
    lock: Object.freeze({ SECURED: 'locked', LOCKED: 'locked', UNLOCKED: 'unlocked', SELECTIVELOCKED: 'partly', PARTIALLYLOCKED: 'partly', PARTIALLOCKED: 'partly' }),
    part: Object.freeze({
        CLOSED: 'closed', FALSE: 'closed',
        OPEN: 'open', OPENED: 'open', TRUE: 'open', INTERMEDIATE: 'open', TILT: 'open', TILTED: 'open', OPENTILT: 'open', AJAR: 'open'
    }),
    flag: Object.freeze({ TRUE: true, FALSE: false })
});
/** A unit as BMW writes it -> what the number is multiplied by; '' is «no unit». Any other unit: the value is not taken. */
const UNITS = Object.freeze({
    // small letters: the stream spells units in its own way, not as the catalogue does (seen 24.12.2026: tyres and the tank's percent refused for it)
    l: Object.freeze({ '': 1, l: 1, liter: 1, liters: 1, litre: 1, litres: 1 }),
    pct: Object.freeze({ '': 1, '%': 1, percent: 1, percentage: 1, pct: 1 }),
    km: Object.freeze({ '': 1, km: 1, kilometer: 1, kilometers: 1, kilometre: 1, kilometres: 1, mi: MILE, mile: MILE, miles: MILE }),
    bar: Object.freeze({ kpa: 0.01, kilopascal: 0.01, kilopascals: 0.01, bar: 1, psi: PSI }),             // without a unit: by the size of the number (toBar)
    v: Object.freeze({ '': 1, v: 1, volt: 1, volts: 1 })
});
const TIME_RE = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d):(\d\d)(?:\.(\d{1,9}))?(?:Z|([+-])(\d\d):?(\d\d))$/;
const NUM_RE = /^-?\d{1,7}(\.\d{1,6})?$/;
const WORD_RE = /^[A-Z_]{2,24}$/;
const UNIT_RE = /^[a-z%/_]{1,16}$/;                               // a unit we do not know may be told: letters only
const YM_RE = /^20\d\d-(0[1-9]|1[0-2])$/;
/** An entry of the fault memory, whatever other attributes it has; how many there are, also of those that do not fit. */
const FAULT_RE = /<dtc\b([^<>]{0,200})>\s{0,20}([0-9A-Fa-f]{6})\s{0,20}<\/dtc>/g, FAULT_TAG = /<dtc\b/g, FAULT_AT = /(?:^|\s)ecuAddress="(\d{1,3})"/;
const FAULTS_MAX = 300;
const DTC_RE = /^\s*<dtcData\b[^>]{0,400}?\bdtcCount="(\d{1,3})"/;

/* ---------------- one value ---------------- */

/** BMW's time of a value in ms, or null: a real date and time with a zone, from 2020 to ten minutes ahead of `now`. */
function timeOf(s, now) {
    if (typeof s !== 'string' || s.length > 40) return null;
    const m = TIME_RE.exec(s);
    if (!m) return null;
    const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]), h = Number(m[4]), mi = Number(m[5]), sec = Number(m[6]);
    const zh = m[8] ? Number(m[9]) : 0, zm = m[8] ? Number(m[10]) : 0;
    if (mo < 1 || mo > 12 || d < 1 || h > 23 || mi > 59 || sec > 59 || zh > 14 || zm > 59) return null;
    const utc = Date.UTC(y, mo - 1, d, h, mi, sec, Number(((m[7] || '') + '000').slice(0, 3)));
    if (new Date(utc).getUTCDate() !== d) return null;                // the 30th of February
    const t = utc - (m[8] === '-' ? -1 : 1) * (zh * 60 + zm) * 60000;
    return Number.isSafeInteger(t) && t >= T2020 && t <= now + AHEAD_MS ? t : null;
}

/** A tyre's pressure in bar: by the unit, or without one by its size (50..500 is kPa, 0.5..5 is bar). NaN: not taken. */
function toBar(x, unit) {
    if (unit !== '') return x * UNITS.bar[unit];
    return x >= 50 && x <= 500 ? x / 100 : x >= 0.5 && x <= 5 ? x : NaN;
}

/** The earliest month of the services BMW lists, as YYYYMM; null when there is none. Only the dates are read. */
function monthOf(text) {
    let list = null;
    try { list = JSON.parse(text); } catch (e) { return null; }
    if (!Array.isArray(list)) return null;
    let best = null;
    for (let i = 0; i < list.length && i < SERVICES_LOOK; i++) {
        const e = list[i];
        if (!plain(e) || !own(e, 'date') || typeof e.date !== 'string' || !YM_RE.test(e.date)) continue;
        const ym = Number(e.date.slice(0, 4)) * 100 + Number(e.date.slice(5, 7));
        if (best === null || ym < best) best = ym;
    }
    return best;
}

/**
 * The entries of the fault memory. n: the count its first tag gives. whole: it was not cut off and every entry of it was read, as many as n:
 * only then does an entry that is not there mean that it is gone. The same entry twice counts twice and is listed once.
 */
function faultsOf(text, n) {
    const list = [], had = new Set();
    let read = 0, over = false;
    for (const m of text.matchAll(FAULT_RE)) {
        const at = FAULT_AT.exec(m[1]), unit = at ? Number(at[1]) : 256, code = m[2].toUpperCase();
        if (unit > 255) continue;
        read++;
        if (had.has(unit + ':' + code)) continue;
        if (list.length >= FAULTS_MAX) { over = true; continue; }
        had.add(unit + ':' + code);
        list.push([unit, code]);
    }
    const tags = (text.match(FAULT_TAG) || []).length, closed = /<\/dtcData>\s*$/.test(text) || (n === 0 && /^\s*<dtcData\b[^<>]*\/>\s*$/.test(text));
    return { list, whole: closed && read === n && tags === n && !over };
}

/**
 * One value of BMW's. key: BMW's descriptor; entry: { value, unit?, timestamp }; now: our clock, ms.
 * -> { f: our field, v, t: BMW's time } or null (not ours, no usable time, not understood).
 */
function take(key, entry, now, say) {
    if (typeof key !== 'string' || !own(TABLE, key)) return null;
    const f = TABLE[key], row = FIELDS[f];
    if (!plain(entry)) return null;
    const tell = (why, detail) => { if (typeof say === 'function') say(f, why, detail === undefined ? null : detail); };
    const raw = own(entry, 'value') ? entry.value : undefined;
    const stamp = own(entry, 'timestamp') ? entry.timestamp : undefined;
    const empty = raw === undefined || raw === null || raw === '';
    const t = timeOf(stamp, now);
    if (t === null) {
        if (!(empty && (stamp === undefined || stamp === null || stamp === ''))) tell('time');      // nothing at all is no news
        return null;
    }
    if (raw !== undefined && raw !== null && typeof raw !== 'string' && typeof raw !== 'boolean' && !(typeof raw === 'number' && isFinite(raw))) { tell('word'); return null; }
    if (typeof raw === 'string' && raw.length > LONG) { tell('long'); return null; }
    const text = typeof raw === 'string' ? raw.trim() : null;
    if (text !== null && text.length > (f === 'service_ym' ? SERVICES_MAX : f === 'dtc_n' ? LONG : SHORT)) { tell('long'); return null; }

    if (row.kind !== 'number') {
        const word = empty ? '' : String(text === null ? raw : text).toUpperCase().replace(/[^A-Z]/g, '');
        const known = own(WORDS[row.kind], word);
        if (!known && !empty && text !== '') tell('word', text !== null && WORD_RE.test(text) ? text : null);
        return { f, v: known ? WORDS[row.kind][word] : null, t };
    }
    if (empty || text === '') return null;                             // a number BMW did not give
    let x;
    if (f === 'service_ym') {
        x = text === null ? null : monthOf(text);
        if (x === null) { tell('word'); return null; }
    } else if (f === 'dtc_n') {
        const m = text === null ? null : DTC_RE.exec(text.slice(0, DTC_LOOK));
        if (!m) { tell('word'); return null; }
        x = Number(m[1]);
    } else {
        if (typeof raw === 'number') x = raw;
        else if (text !== null && NUM_RE.test(text)) x = Number(text);
        else { tell('word'); return null; }
        const u = own(entry, 'unit') ? entry.unit : undefined;
        const unit = u === undefined || u === null ? '' : typeof u === 'string' && u.length <= 16 ? u.trim().toLowerCase() : null;
        if (unit === null || (unit !== '' && !own(UNITS[row.unit], unit)) || (unit === '' && row.unit !== 'bar' && !own(UNITS[row.unit], ''))) { tell('unit', unit !== null && UNIT_RE.test(unit) ? unit : null); return null; }
        x = row.unit === 'bar' ? toBar(x, unit) : x * UNITS[row.unit][unit];
        const p = Math.pow(10, row.dec);
        x = Math.round(x * p) / p + 0;
    }
    if (!(x >= row.min && x <= row.max)) { tell('range'); return null; }
    return f === 'dtc_n' ? Object.assign({ f, v: x, t }, faultsOf(text, x)) : { f, v: x, t };
}

/**
 * BMW's list of services: of each its number, our word for it, the month, the kilometres left and OK, PENDING or OVERDUE (health_rows.js cbsOf).
 * An empty list is an answer too; what is no list, or has nothing that we know, leaves what we had.
 */
function services(entry, now) {
    const text = plain(entry) && own(entry, 'value') && typeof entry.value === 'string' ? entry.value.trim() : '', t = text ? timeOf(own(entry, 'timestamp') ? entry.timestamp : undefined, now) : null;
    if (t === null || text.length > SERVICES_MAX) return null;
    const v = Rows.cbsOf(text);
    return v.length || /^\[\s*\]$/.test(text) ? { f: 'cbs', v, t } : null;
}

/** One key of an answer or a message, by its own name: what it is for us, one field or two. */
function each(key, entry, now, say) {
    return [take(key, entry, now, say), key === SERVICES ? services(entry, now) : null].filter(Boolean);
}

/** An entry of `cbs` as state.json may hold it: these five members and no other. */
function service(x) {
    const has = (k, lo, hi) => x[k] === null || (Number.isSafeInteger(x[k]) && x[k] >= lo && x[k] <= hi);
    return plain(x) && Object.keys(x).sort().join() === 'code,id,km,status,ym' && has('id', 0, 9999) && has('km', -100000, 200000) && has('ym', 202001, 209912) && (x.ym === null || (x.ym % 100 >= 1 && x.ym % 100 <= 12)) &&
        (x.code === null || (typeof x.code === 'string' && Rows.row(x.code) !== null)) && (x.status === null || ['OK', 'PENDING', 'OVERDUE'].indexOf(x.status) >= 0);
}

/** x ({ f, v, t }) into the fields f: taken only when f holds nothing of that field or something older. An equal time changes nothing. */
function merge(f, x) {
    const cur = own(f, x.f) ? f[x.f] : null;
    if (cur && !(x.t > cur.t)) return false;
    f[x.f] = { v: x.v, t: x.t };
    return true;
}

/** Is v what state.json may hold for that field (section «The files»: state.json). */
function valid(field, v) {
    if (typeof field !== 'string' || !own(FIELDS, field)) return false;
    const row = FIELDS[field];
    if (row.kind === 'list') return Array.isArray(v) && v.length <= SERVICES_LOOK && v.every(service);
    if (row.kind === 'lock') return v === null || v === 'locked' || v === 'unlocked' || v === 'partly';
    if (row.kind === 'part') return v === null || v === 'closed' || v === 'open';
    if (row.kind === 'flag') return v === null || v === true || v === false;
    if (typeof v !== 'number' || !isFinite(v) || v < row.min || v > row.max) return false;
    const p = Math.pow(10, row.dec);
    if (Math.round(v * p) / p !== v) return false;
    return !row.ym || (v % 100 >= 1 && v % 100 <= 12);
}

/* ---------------- an answer, a message ---------------- */

/** The answer of GET .../telematicData: { telematicData: { '<key>': { value, unit, timestamp } } }. Only our 31 names are looked up. */
function fromApi(json, now, say) {
    const out = [];
    const td = plain(json) && own(json, 'telematicData') ? json.telematicData : null;
    if (!plain(td)) return out;
    LIST.forEach((key) => {
        if (own(td, key)) out.push(...each(key, td[key], now, say));
    });
    return out;
}

/**
 * A stream message as parsed. Its JSON is not confirmed by BMW's documents, so both forms that are known are read and all else is dropped:
 *   (a) { vin?, data: { '<key>': { value, unit?, timestamp } } }
 *   (b) { name, value, unit?, timestamp }, a list of such, or { vin?, data: [such] }: at most 200 entries are looked at
 * -> [{ f, v, t }] ([]: nothing of ours in it), or null: it names a car that is not `vin`, and nothing of it is taken.
 */
function fromStream(obj, vin, now, say) {
    const out = [];
    const other = (o) => plain(o) && own(o, 'vin') && typeof o.vin === 'string' && o.vin !== vin;
    const one = (e) => {
        if (!plain(e) || !own(e, 'name') || typeof e.name !== 'string') return;
        out.push(...each(e.name, e, now, say));
    };
    const list = (l) => {
        const n = Math.min(l.length, STREAM_LOOK);
        for (let i = 0; i < n; i++) if (other(l[i])) return false;
        for (let i = 0; i < n; i++) one(l[i]);
        return true;
    };
    if (Array.isArray(obj)) return list(obj) ? out : null;
    if (!plain(obj)) return out;
    if (other(obj)) return null;
    const data = own(obj, 'data') ? obj.data : undefined;
    if (plain(data)) {
        LIST.forEach((key) => {
            if (own(data, key)) out.push(...each(key, data[key], now, say));
        });
    } else if (Array.isArray(data)) {
        if (!list(data)) return null;
    } else one(obj);
    return out;
}

/** The message has one of the two forms, though perhaps nothing of ours: a key of BMW's, or an entry with the name of one. */
function knownForm(obj) {
    const key = (n) => typeof n === 'string' && /^vehicle\.[A-Za-z]/.test(n), entry = (e) => plain(e) && own(e, 'name') && key(e.name);
    const data = plain(obj) && own(obj, 'data') ? obj.data : obj;
    return Array.isArray(data) ? data.slice(0, STREAM_LOOK).some(entry) : plain(data) && (Object.keys(data).some(key) || entry(data));
}

/** May heard.json hold this name. */
const heardName = (n) => typeof n === 'string' && n.length <= 200 && HEARD_RE.test(n) && !PLACE_RE.test(n);

/**
 * What a message is made of, for out/heard.json: NAMES only, never a value, a unit or a time of BMW's.
 *   names: the BMW keys in it, ours or not ('vehicle.' and letters, digits, dots), each once, of the first 200 entries; none about the car's place
 *   form:  its own members and their kinds, and those of its first entry ('data:map vin:text / timestamp:text value:number'). A member whose name has a digit is only 'other': a VIN or
 *          an account's number could stand there
 */
function names(obj) {
    const kind = (v) => (v === null ? 'null' : Array.isArray(v) ? 'list' : typeof v === 'object' ? 'map' : typeof v === 'string' ? 'text' : typeof v);
    const formOf = (o) => Object.keys(o).slice(0, FORM_LOOK).map((n) => (HEARD_RE.test(n) ? 'key:' : FORM_RE.test(n) ? n + ':' : 'other:') + kind(o[n])).sort()
        .filter((x, i, l) => x !== l[i - 1]).join(' ');
    const out = [], add = (n) => { if (heardName(n) && out.indexOf(n) < 0) out.push(n); };
    const list = (l) => l.slice(0, STREAM_LOOK).forEach((e) => { if (plain(e) && own(e, 'name')) add(e.name); });
    const data = plain(obj) && own(obj, 'data') ? obj.data : obj;
    if (Array.isArray(data)) list(data);
    else if (plain(data)) { Object.keys(data).slice(0, STREAM_LOOK).forEach(add); if (own(data, 'name')) add(data.name); }
    const first = Array.isArray(data) ? data[0] : plain(data) && data !== obj ? data[Object.keys(data)[0]] : null;
    return { names: out, form: (Array.isArray(obj) ? 'list' : plain(obj) ? formOf(obj) : kind(obj)) + (plain(first) ? ' / ' + formOf(first) : '') };
}

/**
 * Since when the car stands not locked or with something open, by BMW's own times: the newest time among the lock (when it is
 * 'unlocked' or 'partly') and the parts that are 'open', and not before the times of CLOCKS (he drove on with a window down, or
 * unlocked it an hour ago and has just switched the engine off: the minutes count from where the car stopped). null when the lock
 * is fine and nothing is open.
 */
function badSince(f) {
    let T = null;
    const at = (name) => (own(f, name) && plain(f[name]) ? f[name] : null);
    const lock = at('lock');
    if (lock && (lock.v === 'unlocked' || lock.v === 'partly')) T = lock.t;
    PARTS.forEach((p) => { const x = at(p); if (x && x.v === 'open' && (T === null || x.t > T)) T = x.t; });
    if (T === null) return null;
    CLOCKS.forEach((n) => { const x = at(n); if (x && x.t > T) T = x.t; });
    return T;
}

module.exports = { FAULTS_MAX, faultsOf, KEYS_V, LIST, FIELDS, WATCH, PARTS, CLOCKS, heardName, knownForm, names, take, services, merge, fromApi, fromStream, valid, badSince, timeOf, T2020 };
