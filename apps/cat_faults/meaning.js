'use strict';
/**
 * meaning.js - what an entry means, in this order: our own table (fault_table.js, the very file of the receiver:
 * server/lib/fault_table.js), then a text of the owner's paired server (handoff.js), else nothing: the page then says why
 * there is none (handoff.js why()). What the digits of a code look like is never given out as its meaning: neither in a
 * sentence nor in what stands together with what.
 */
const T = require('./fault_table');
const EN = require('./words_en');
const RU = require('./words_ru');

const hex = (n) => n.toString(16).toUpperCase().padStart(2, '0');
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
/** Airbags, brakes, steering: an entry here that is there now is for a workshop, and soon, whatever it says. */
const SAFETY = Object.freeze([1, 41, 48]);
/** The engine units: their clear also forgets the checks of the exhaust system. */
const ENGINE = Object.freeze([18, 19]);

/** { name, short } of unit a in lang ('ru' | 'en'); a unit not in the table: name null. */
function unit(a, lang) {
    const u = has(T.UNITS, a) ? T.UNITS[a] : null;
    return { name: u ? (lang === 'ru' ? (has(RU.UNITS, a) ? RU.UNITS[a] : u.ru) : EN.UNITS[a]) : null, short: u ? u.short : null, hex: '0x' + hex(a) };
}

/** The table's key for an entry: the second engine unit has the first one's codes. */
function keyOf(a, code) {
    const k = a + ':' + code;
    if (has(T.CODES, k)) return k;
    return a === 19 && has(T.CODES, '18:' + code) ? '18:' + code : null;
}

/**
 * What { a, code, st } means: { text | null, sure: 'known' | 'likely' | null, care: 'soon' | 'show' | null, by: 'table' |
 * 'server' | null, of: whose words the server sent: 'bmw' | 'claude' | 'table' | null }. texts: the receiver's, by
 * '<address>:<CODE>' (Russian only: its texts are).
 */
function meaning(e, lang, texts) {
    const k = keyOf(e.a, e.code), worry = e.st & 0x81 && SAFETY.indexOf(e.a) >= 0 ? 'soon' : null;
    if (k) { const c = T.CODES[k]; return { text: lang === 'ru' ? RU.say(c.ru) : EN.CODES[k], sure: c.sure, care: worry || c.care, by: 'table', of: null }; }
    const id = e.a + ':' + e.code, s = texts && has(texts, id) ? texts[id] : null;
    if (s) return { text: s.ru, sure: s.sure, care: worry || s.care, by: 'server', of: s.by || null };
    return { text: null, sure: null, care: worry, by: null, of: null };
}

/**
 * Is it an entry of the kind "this unit lost contact with another one" (a cluster that restarts, or a flat battery, leaves
 * many of them)? Only by what is known of this very code in this very unit: our table's line, or BMW's own title. A guess, a
 * title of another unit, a code without a text: no, whatever its digits look like (among BMW's own titles not half of the
 * codes with such digits are of the kind). m: meaning() of the entry. It says nothing of whether the fault is there now: the
 * page folds away only those that are not. Not of the kind, because they may be a defect: a signal that came but was wrong
 * (its checksum, its counter), a part on the unit's own small bus (LIN), and what is missing only by a word in a bracket.
 */
const LOST = Object.freeze(['24:CF0486']);
const LOST_WORDS = /(сообщени|message|отправител|получател|transmitter|sender|receiver).*(отсутств|не ?актуальн|не получен|устар|missing|absent|not received|not current|outdated|time-?out|тайм-?аут)|(отсутств|missing|absent|time-?out|тайм-?аут).*(сообщени|message)|(нет|потер[яи]\S*|прерв\S*|отсутств\S*) (\S+ )?(связ[ьи]|коммуникаци\S*)( |$|[:,.])|(no|lost|loss of|missing) (\S+ )?communication/i;
const NOT_LOST = /контрольн\S* сумм|сч[её]тчик|недостоверн|неверн|некорректн|недействит|checksum|counter|\balive\b|\bcrc\b|invalid|implausib|incorrect|wrong|(^|[^a-z])lin([^a-z]|$)/i;
function lostContact(e, m) {
    if (m.by === 'table') return LOST.indexOf(keyOf(e.a, e.code)) >= 0;
    if (!m.text || m.of !== 'bmw' || m.sure !== 'known' || NOT_LOST.test(m.text)) return false;
    let s = m.text;
    for (let t = null; t !== s;) { t = s; s = s.replace(/\([^()]*\)/g, ' '); }
    return LOST_WORDS.test(s);
}

/** Does the unit ask for a warning lamp (the entry's status bit 7)? It may also when the fault is not there at this moment. */
const lamp = (e) => !!(e.st & 0x80);
/** Not there now as far as the unit knows, but it has not checked that again yet: not since it was switched on (bit 6), or not since the last clear (bit 4). */
const unchecked = (e) => !(e.st & 0x01) && !!(e.st & 0x50);
/** Not there now, but it was, after the ignition was switched on (bit 1). */
const passing = (e) => (e.st & 0x03) === 0x02;
/** Checked again, and gone: only of such entries, or of none at all, may be said that there is no defect. */
const over = (e) => !(e.st & 0xD3);

/**
 * What to do about an entry: 'soon' | 'show' (at the next visit) | 'ask' (show it to a workshop: nobody can say whether it
 * may wait) | null. That it may wait is only said where our own table has judged the very code. Any other one is 'soon'
 * when its unit asks for a warning lamp, and 'ask' when it is there now.
 */
function careOf(e, m) {
    if (m.care === 'soon' || m.by === 'table' || m.of === 'table') return m.care;
    return lamp(e) ? 'soon' : e.st & 1 || m.care ? 'ask' : null;
}

/**
 * BMW's title as a driver reads it: of a bracket with a hex number in it only the numbers go, its words stay: they are often
 * all that tells two titles apart. The whole of it stands behind «Для мастера».
 */
const HEX_IN = /\b0x[0-9a-f]+/gi, LETTER = /[A-Za-zА-Яа-яЁё]/, LABEL = /^[A-Za-zА-Яа-яЁё]{1,4}\s*:\s*$/;
function title(s) {
    return s.replace(/\s*\(([^()]*\b0x[^()]*)\)/gi, (all, inner) => {
        // ("ID: 0x1F" goes whole: a label of nothing)
        const left = inner.split(/\s*[,;]\s*/).map((x) => x.replace(HEX_IN, '')).filter((x) => LETTER.test(x) && !LABEL.test(x)).map((x) => x.replace(/^[\s:–-]+|[\s:–-]+$/g, '').replace(/\s+/g, ' '));
        return left.length ? ' (' + left.join(', ') + ')' : '';
    }).trim() || s;
}

/**
 * How much of the car a read has heard: { ok: units that answered, unread: [addresses that did not, the airbags, the
 * brakes, the steering and the engine first], awake: the ignition was on (7) or the car ready to drive (10) all the time,
 * so no unit slept; asleep: the ignition was off, whole: awake and everybody answered: only then "nothing found" means
 * that there is nothing }.
 */
function heard(r) {
    const ok = r.units.filter((u) => u.how === 'ok').length, rank = (a) => { const i = SAFETY.concat(ENGINE).indexOf(a); return i < 0 ? 9 : i; };
    const unread = r.units.filter((u) => u.how !== 'ok').map((u) => u.a).sort((a, b) => rank(a) - rank(b) || a - b);
    const awake = r.state === 7 || r.state === 10;
    return { ok, unread, awake, asleep: [1, 2, 3, 5].indexOf(r.state) >= 0, whole: awake && !unread.length };
}

module.exports = { unit, meaning, careOf, lamp, unchecked, passing, over, title, heard, lostContact, SAFETY, ENGINE };
