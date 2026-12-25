'use strict';
/**
 * meaning.js - what an entry means, in this order: our own table (fault_table.js, the very file of the receiver:
 * server/lib/fault_table.js), then a text that came back from the owner's paired server (handoff.js), else nothing: the
 * page then says that there is no explanation and shows the unit and the code. A guess about the kind of an entry is
 * never given out as its meaning.
 */
const T = require('./fault_table');
const EN = require('./words_en');

const hex = (n) => n.toString(16).toUpperCase().padStart(2, '0');
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
/** Airbags, brakes, steering: an entry here that is there now is worth a workshop whatever it says. */
const SAFETY = Object.freeze([1, 41, 48]);
/** The engine units: their clear also forgets the checks of the exhaust system. */
const ENGINE = Object.freeze([18, 19]);

/** { name, short } of unit a in lang ('ru' | 'en'); a unit not in the table: name null. */
function unit(a, lang) {
    const u = has(T.UNITS, a) ? T.UNITS[a] : null;
    return { name: u ? (lang === 'ru' ? u.ru : EN.UNITS[a]) : null, short: u ? u.short : null, hex: '0x' + hex(a) };
}

/** The table's key for an entry: the second engine unit has the first one's codes. */
function keyOf(a, code) {
    const k = a + ':' + code;
    if (has(T.CODES, k)) return k;
    return a === 19 && has(T.CODES, '18:' + code) ? '18:' + code : null;
}

/**
 * What { a, code, st } means: { text | null, sure: 'known' | 'likely' | null, care: 'soon' | 'show' | null, by: 'table' |
 * 'server' | null }. texts: the receiver's, by '<address>:<CODE>' (Russian only: its texts are).
 */
function meaning(e, lang, texts) {
    const k = keyOf(e.a, e.code), now = !!(e.st & 0x01), worry = now && SAFETY.indexOf(e.a) >= 0 ? 'show' : null;
    if (k) { const c = T.CODES[k]; return { text: lang === 'ru' ? c.ru : EN.CODES[k], sure: c.sure, care: c.care || worry, by: 'table' }; }
    const id = e.a + ':' + e.code, s = texts && has(texts, id) ? texts[id] : null;
    if (s) return { text: s.ru, sure: s.sure, care: s.care || worry, by: 'server' };
    return { text: null, sure: null, care: worry, by: null };
}

module.exports = { unit, meaning, SAFETY, ENGINE };
