'use strict';
/**
 * demo.js - the example: a made-up car with the same doors as the real one (read, entry, clear), so every page can be
 * seen on a bench or with the ignition off. It knows neither the transport nor clear.js: nothing it does can reach a
 * car, whatever is pressed. The page marks all of it «ПРИМЕР», nothing of it is kept or handed on. The codes are of our
 * own public table (fault_table.js) and a few that do not exist; they are nobody's readings, and the titles nobody's words.
 */
const mono = require('./mono');
const { hold } = require('./hold');

const wait = (ms) => new Promise((res) => setTimeout(res, ms));
const freeze = (list) => Object.freeze(list.map((x) => Object.freeze(x)));

const DME = 18, EGS = 24, DSC = 41, BDC = 64, FZD = 86, KOMBI = 96, HU = 99, SEAT = 109;
const UNITS = [1, 16, DME, EGS, DSC, 48, BDC, FZD, KOMBI, HU, SEAT, 120];
const SILENT = [67, 118];
const FAULTS = [
    [DME, '1D2008', 0x2F], [DME, '140210', 0x28], [DSC, '480A12', 0xAF], [BDC, '80402F', 0x28], [BDC, '804081', 0x28],
    [FZD, '801A55', 0x28], [HU, 'B1A2B3', 0x28], [SEAT, '802A1E', 0x24],
    // units that lost contact: one of our table, three made up, which are known to be of that kind by their titles
    [EGS, 'CF0486', 0x28], [KOMBI, 'C0FFE1', 0x28], [KOMBI, 'C0FFE2', 0x28], [SEAT, 'E0FFE3', 0x28],
];
const MISSING = { ru: 'Выдуманное сообщение {0} отсутствует', en: 'Made-up message {0} is missing' };
const TITLES = ['96:C0FFE1', '96:C0FFE2', '109:E0FFE3'];
const KEPT = {
    '18:1D2008': { counters: [0x01, 0x07, 0x02, 0x28], record: [0x01, 0x02, 0x40, 0x0A, 0x3C, 0x40, 0x0B, 0x51] },
    '18:140210': { counters: [0x01, 0x02, 0x02, 0x27], record: [0x01, 0x01, 0x40, 0x0C, 0x1A, 0xF8] },
    '41:480A12': { counters: [0x01, 0x15], record: null },
};
/** What stays after the example's clear: two come back, the head unit refuses. */
const BACK = ['18:1D2008', '41:480A12'], REFUSES = HU;

class Demo {
    /** screen: the page's (screen.js), for the visit of a read; speed: 1, or 0 for pictures (no waiting). */
    constructor(screen, speed) {
        this.screen = screen;
        this.speed = speed === undefined ? 1 : speed;
        this.faults = FAULTS.slice();
        this._last = null;
        this.erased = false;
        this._stop = false;
        this.clear = { why: (t) => (this._last && this._of(t).length ? null : 'nothing'), confirmation: (t) => hold(t, () => ({ example: true })), run: (t, target, on) => this._clear(target, on), stop: () => { this._stop = true; } };
    }
    last() { return this._last; }
    /** Titles as the owner's server has them, by '<address>:<CODE>'. */
    texts(lang) { const out = {}; TITLES.forEach((k, i) => { out[k] = { ru: MISSING[lang].replace('{0}', i + 1), sure: 'known', care: null, by: 'bmw' }; }); return out; }
    _wait(ms) { return this.speed ? wait(ms * this.speed) : Promise.resolve(); }
    _of(target) { return this.faults.filter((f) => target === 'all' || f[0] === target); }

    async read(o) {
        for (let n = 1; n <= UNITS.length; n++) { await this._wait(120); if (o && o.onUnit) o.onUnit(n); }
        await this._wait(400);
        this._last = Object.freeze({
            id: 0, visit: this.screen.visit(), at: Date.now(), mono: mono(), scope: 'stored', complete: true, over: false, state: 7, example: true,
            units: freeze(UNITS.map((a) => ({ a, type: null, how: 'ok' })).concat(SILENT.map((a) => ({ a, type: null, how: 'silent' }))).sort((x, y) => x.a - y.a)),
            list: freeze(this.faults.map((f) => ({ a: f[0], code: f[1], st: f[2] })).sort((x, y) => x.a - y.a || (x.code < y.code ? -1 : 1))),
        });
        return { ok: true, read: this._last };
    }

    async entry(a, code) {
        await this._wait(500);
        const k = KEPT[a + ':' + code], f = this.faults.find((x) => x[0] === a && x[1] === code);
        return { ok: true, why: null, st: f ? f[2] : null, counters: k ? k.counters : null, record: k ? k.record : null, none: !k };
    }

    async _clear(target, on) {
        this._stop = false;
        const todo = Array.from(new Set(this._of(target).map((f) => f[0]))), done = [], units = {};
        const tell = (step, a) => { if (on) on({ step, a, n: done.length, of: todo.length }); };
        todo.forEach((a) => { units[a] = { how: 'not_tried', nrc: null }; });
        const yes = (a) => { done.push(a); units[a] = { how: 'ok', nrc: null }; tell('heard', a); };
        if (target === 'all') {
            tell('all', null);
            todo.forEach((a) => { units[a] = { how: 'silent', nrc: null }; });
            for (const a of todo.filter((x) => x !== REFUSES)) { await this._wait(500); yes(a); }
        }
        for (const a of todo.filter((x) => done.indexOf(x) < 0)) {
            if (this._stop) break;
            tell('unit', a);
            await this._wait(1500);
            if (a === REFUSES) units[a] = { how: 'refused', nrc: 0x22 }; else yes(a);
        }
        this.erased = done.length > 0;
        this.faults = this.faults.filter((f) => done.indexOf(f[0]) < 0 || BACK.indexOf(f[0] + ':' + f[1]) >= 0);
        return { at: Date.now(), target, sent: 1, stop: this._stop ? 'stopped' : null, done: done.sort((x, y) => x - y), units, stuck: [] };
    }
}

module.exports = { Demo };
