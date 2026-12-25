'use strict';
/**
 * faults.js - what the entries in the car's fault memory are (server/CARDATA.md "The saved faults"): the receiver's half. BMW gives a control
 * unit's address and a six-digit code, nothing else; here they get names, first and last times, and a meaning where there is one.
 *
 *   Pure:
 *   cleanList(value, now)        data/cardata/out/faults.json as parsed -> { at, n, whole, car, list: [{ unit, code }] } | null
 *   cleanLedger(value, now)      our own data/reports/bmw_faults.json -> the ledger (an empty one for anything else)
 *   merge(ledger, got, now)      the ledger after that reading: a new object; the same one when nothing changed
 *   cleanWord(value)             one entry of the bridge's dictionary -> { ru, text, care, src } | { ru: null } (looked for, not found) | { ru: null, part: true }
 *                                (the search did not work: nobody has properly looked) | null
 *   odd(words)                   what a meaning may not have in it: 'contact' | 'advice' | null
 *   careOf(answer)               the most that its items ask for: 'soon' | 'show' | null
 *   entriesOf(ledger)            what the table of the car's state must know of the memory (health.js count(): faults): the entries that are there now and
 *                                ask for a work of the table or are not to be put off -> [{ row | null, ru, at, old, sure, care }], ours alone, never Claude's
 *   why(status, now)             why the bridge explains nothing now (a key of WHY_RU), or null
 *   answer(o)                    the answer of GET /api/app/v1/faults (its shape: server/APP.md)
 *   With files:
 *   make({ cfg, log, rs, readOut, trouble, dirs, series })  -> { view(n, changed), entries(), step() }; report_bmw.js makes it
 *
 * Where a meaning comes from, the first that has one: our own table (fault_table.js; `by: 'table'`), else the dictionary that the bridge keeps
 * (tg/faults.js: Claude, with the pages it found; `by: 'claude'`, never surer than 'likely', never 'soon', and in the
 * units of GRAVE never without 'show'), else none: title null, and at
 * most a line about the kind of entry in `text`. A family is never given out as a meaning.
 *
 * Files:
 *   cardata/out/faults.json     the cardata container's: { v, at, n, whole, car, list: [[unit, 'CODE'], ...] }
 *   reports/bmw_faults.json     ours: { v, car, at, n, whole, base, seen: { '<unit>:<CODE>': { first, last, gone, old?, back?, backs? } } }
 *   tg/in/faults.json           ours, for the bridge: { v, series, ask: ['<unit>:<CODE>', ...] }: the codes and nothing else; no time, no count, no car
 *   tg/out/faults.json          the bridge's: { v, dict: { '<unit>:<CODE>': { at, ru, text, care, src, part?, next? } }, ... }
 * The first and the third are other processes' files: refused as a whole or member by member, never walked by a name that is not ours.
 *
 * The rules of the ledger:
 *   - first: BMW's own time of the reading that brought the entry. Those that came up to a car's first whole reading (`base`) are `old`:
 *     nobody knows since when they are there, so they are never «новая»;
 *   - gone only by a reading that came whole; one that was cut off adds and removes nothing;
 *   - an entry that comes back within the 30 days keeps its `first`: `back` is the time of the reading that brought it again, `backs` how often that was;
 *   - another `car` (the container's mark of it, which tells nothing about the car) begins a new ledger;
 *   - a reading older than the last one changes nothing.
 * Never logged: a code, a unit. Only how many.
 */
const path = require('path');
const IO = require('./report_io');
const Paper = require('./paper');
const Rows = require('./health_rows');
const T = require('./fault_table');
const { dateRu } = require('./report_text');

const DAY = 86400000, MIN = 60000, T2020 = 1577836800000, AHEAD = 10 * MIN;
const FRESH_MS = 7 * DAY, GONE_MS = 30 * DAY;
const LIST_MAX = 300, SEEN_MAX = 900, ASK_MAX = 60, SRC_MAX = 3;
const STALE_MS = 15 * MIN;                      // the bridge pulses every 5 min (bmw_state.js STALE_MS)
const MAX = { list: 32 * 1024, ledger: 256 * 1024, dict: 4 * 1024 * 1024 };
const CANNOT = /^(E[A-Z0-9]+|error)$/;
const CODE_RE = /^[0-9A-F]{6}$/, KEY_RE = /^(0|[1-9]\d{0,2}):([0-9A-F]{6})$/, CAR_RE = /^[0-9a-f]{16}$/;
const SERIES_RE = /^[A-Z]{1,2}\d{2,3}$/;
/** A page of the open web: https, a name with a dot, no user, no port. */
const SRC_RE = /^https:\/\/([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}(\/[A-Za-z0-9\/_.~%?=&+:,;@!$'()*#-]{0,300})?$/;

/** Why nothing is looked up while there are codes without a meaning; bridge: off, silent, or an older one that knows nothing of faults. */
const WHY_RU = Object.freeze({
    bridge: 'Новые коды расшифровывает Claude через мост Telegram, а он сейчас не работает.',
    off: 'Новые коды пока без расшифровки: искать их в интернете через Claude платно, и на сервере это выключено.',
    no_key: 'Новые коды расшифровывать некому: на сервере не задан ключ Claude.',
    key: 'Новые коды пока без расшифровки: ключ Claude на сервере не подошёл.',
    money: 'Новые коды пока без расшифровки: на счёте Claude кончились деньги.',
    model: 'Новые коды пока без расшифровки: модель Claude недоступна этому ключу.',
    limit: 'Новые коды пока без расшифровки: лимит Claude на этот месяц исчерпан.',
    small: 'Новые коды пока без расшифровки: месячный лимит Claude на сервере для этого слишком мал.',
    again: 'Расшифровать новые коды пока не вышло, сервер попробует ещё.'
});
const OTHER_RU = 'BMW рассказывает о той машине, на которой ездили последней.', NONE_RU = 'BMW ещё не прислал список ошибок.';

/** What Claude found of these units is always for a mechanic, whatever it thought of it. */
const GRAVE = T.GRAVE;

const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const plain = (x) => typeof x === 'object' && x !== null && !Array.isArray(x);
const int = Number.isSafeInteger;
const time = (v, now) => int(v) && v >= T2020 && v <= now + AHEAD;
const keyOf = (unit, code) => unit + ':' + code;
const keyOk = (k) => { const m = typeof k === 'string' ? KEY_RE.exec(k) : null; return !!m && Number(m[1]) <= 255; };

/* ---------------- what comes in ---------------- */

function cleanList(x, now) {
    if (!plain(x) || x.v !== 1 || !time(x.at, now) || !int(x.n) || x.n < 0 || x.n > 999 || typeof x.car !== 'string' || !CAR_RE.test(x.car) || !Array.isArray(x.list)) return null;
    const list = [], had = new Set();
    let odd = x.list.length > LIST_MAX;
    x.list.slice(0, LIST_MAX).forEach((e) => {
        const fine = Array.isArray(e) && e.length === 2 && int(e[0]) && e[0] >= 0 && e[0] <= 255 && typeof e[1] === 'string' && CODE_RE.test(e[1]);
        if (!fine) { odd = true; return; }
        const k = keyOf(e[0], e[1]);
        if (!had.has(k)) { had.add(k); list.push({ unit: e[0], code: e[1] }); }
    });
    return { at: x.at, n: x.n, whole: x.whole === true && !odd, car: x.car, list };
}

const empty = () => ({ v: 1, car: null, at: null, n: null, whole: false, base: false, seen: {} });

function cleanLedger(x, now) {
    const L = empty();
    if (!plain(x) || x.v !== 1 || typeof x.car !== 'string' || !CAR_RE.test(x.car) || !time(x.at, now) || !int(x.n) || !plain(x.seen)) return L;
    Object.assign(L, { car: x.car, at: x.at, n: x.n, whole: x.whole === true, base: x.base === true });
    Object.keys(x.seen).slice(0, SEEN_MAX).forEach((k) => {
        const e = x.seen[k];
        if (!keyOk(k) || !plain(e) || !time(e.first, now) || !time(e.last, now) || !(e.gone === null || time(e.gone, now))) return;
        L.seen[k] = Object.assign({ first: e.first, last: e.last, gone: e.gone }, e.old === true ? { old: true } : {},
            time(e.back, now) ? { back: e.back, backs: int(e.backs) && e.backs > 0 && e.backs < 10000 ? e.backs : 1 } : {});
    });
    return L;
}

/** The ledger after a reading (got: cleanList() | null) and the 30 days. Never changes what it is given. */
function merge(L0, got, now) {
    let L = L0, changed = false;
    const touch = () => { if (!changed) { changed = true; L = Object.assign({}, L, { seen: Object.assign({}, L.seen) }); } };
    if (got && got.car !== L.car) { L = Object.assign(empty(), { car: got.car }); changed = true; }
    // the same time again is news only when the list came whole this time
    if (got && (L.at === null || got.at > L.at || (got.at === L.at && got.whole && !L.whole))) {
        touch();
        const here = new Set();
        got.list.forEach((e) => {
            const k = keyOf(e.unit, e.code), was = own(L.seen, k) ? L.seen[k] : null;
            here.add(k);
            L.seen[k] = !was ? Object.assign({ first: got.at, last: got.at, gone: null }, L.base ? {} : { old: true })
                : Object.assign({}, was, { last: got.at, gone: null }, was.gone === null ? {} : { back: got.at, backs: (was.backs || 0) + 1 });
        });
        if (got.whole) Object.keys(L.seen).forEach((k) => { if (!here.has(k) && L.seen[k].gone === null) L.seen[k] = Object.assign({}, L.seen[k], { gone: got.at }); });
        Object.assign(L, { at: got.at, n: got.n, whole: got.whole, base: L.base || got.whole });
    }
    Object.keys(L.seen).forEach((k) => { if (L.seen[k].gone !== null && now - L.seen[k].gone > GONE_MS) { touch(); delete L.seen[k]; } });
    // a list that changes wildly for a month: those gone longest go first
    const over = Object.keys(L.seen).length - SEEN_MAX;
    if (over > 0) {
        touch();
        Object.keys(L.seen).filter((k) => L.seen[k].gone !== null).sort((a, b) => L.seen[a].gone - L.seen[b].gone).slice(0, over).forEach((k) => { delete L.seen[k]; });
    }
    return L;
}

/** https pages only, as they may be opened from a phone; three at most. */
const cleanSrc = (v) => (Array.isArray(v) ? v.slice(0, 20).filter((u, i, l) => typeof u === 'string' && SRC_RE.test(u) && l.indexOf(u) === i).slice(0, SRC_MAX) : []);
/** One line of Russian of ours to show, without addresses and control characters; null: nothing of the kind. */
const cleanRu = (v, max) => { const s = Paper.line(v, max); return s !== null && /[а-яё]{3}/i.test(s) ? s : null; };

/**
 * The words are made from strangers' pages, and a page can be written to be repeated. What a meaning may not have:
 *   contact   a way to somebody: a telephone number, an @name, an address of the web however bare, a messenger; or letters of two alphabets in one word,
 *             which is how such a thing is hidden
 *   advice    a verdict or a call: «исправны», «бояться нечего», «не нужно», «проверьте». What to do is the receiver's to say (care), never a page's
 */
const CONTACT = [
    /@/, /\+\s*\d[\d\s().-]{6,}/, /(?:\d[\s().\u2013\u2014-]{0,2}){9,}/, /(?<!\d)\d{2,3}[\s-]\d\d-\d\d(?!\d)/,
    /[\p{L}\d]\.[a-z]{2,}/u, /\s?\.\s?(ru|su|com|net|org|info|io|me|de|biz|shop|club|pro|online|site|рф|рус|укр|бел)(?![\p{L}\d])/u, /(?<![а-я])точка\s+(ру|ком|рф|нет)(?![а-я])/,
    /telegram|whatsapp|viber|instagram|телеграм|в[ао][тц]с?ап|вайбер|инстаграм|(?<![а-я])сайт/, /[a-z][а-я]|[а-я][a-z]/
];
const ADVICE = [
    /(?<![а-я])исправ(ен|н)/, /(?<![а-я])не\s*опасн|(?<![а-я])безопасн(?!ост)/, /(?<![а-я])(боять|боит|бойт|страшн|беспоко|пережива|волнуй|волноват)/,
    /(?<![а-я])не\s+(нужно|надо|требует|стоит|обращ|срочн)|незачем|(?<![а-я])можно\s+(\S+\s+)?(ездить|ехать|продолж|не(?![а-я]))/, /игнорир|(?<![а-я])в\s+(\S+\s+)?порядке(?![а-я])|это\s+нормально/,
    /срочн|немедленн|(?<![а-я])нельзя/, /(?<![а-я])(по|на)?(звони|пиши)(?![а-я])|(?<![а-я])(купи|закажи)(?![а-я])/,
    // «проверьте», «обратитесь»; not «в защите»
    /(?<![а-я])(?!(защ|электрол|магн|электромагн|лим|дефиц|транз|композ|орб|гран)ите(?![а-я])|(са|ба)йте(?![а-я])|(пу|во|килово|асфа)льте(?![а-я]))[а-я]{2,}(ите|йте|ьте)(сь)?(?![а-я])/
];
function odd(v) {
    if (typeof v !== 'string') return null;
    // as it would be read: one form of each letter, nothing invisible between them, no accents
    const s = v.replace(/№/g, ' ').normalize('NFKC').replace(/[\p{Cf}\p{M}]/gu, (c) => (/\u0306|\u0308/.test(c) ? c : '')).normalize('NFC').toLowerCase().replace(/ё/g, 'е');
    return CONTACT.some((r) => r.test(s)) ? 'contact' : ADVICE.some((r) => r.test(s)) ? 'advice' : null;
}

/** ru null: asked, and no page explains it. A meaning without a page to show for it is none, nor is one with a contact or a call in it; a detail with a call goes alone. */
function cleanWord(x) {
    if (!plain(x)) return null;
    if (x.ru === null && int(x.part) && x.part > 0) return { ru: null, part: true };
    const src = cleanSrc(x.src), of = odd(x.text), ru = src.length && of !== 'contact' && odd(x.ru) === null ? cleanRu(x.ru, 160) : null;
    return ru === null ? { ru: null } : { ru, text: of ? null : cleanRu(x.text, 300), care: x.care === 'show' ? 'show' : null, src };
}

/* ---------------- what is said ---------------- */

/** Our own table; an engine's second unit has the codes of the first. */
function known(k) {
    const m = KEY_RE.exec(k), alt = m[1] === '19' ? keyOf(18, m[2]) : k;
    return own(T.CODES, k) ? T.CODES[k] : own(T.CODES, alt) ? T.CODES[alt] : null;
}
function family(unit, code) {
    const f = T.FAMILIES.find((x) => (x.units === null || x.units.indexOf(unit) >= 0) && x.match.test(code));
    return f ? f.ru : null;
}
const hex = (unit) => '0x' + unit.toString(16).toUpperCase().padStart(2, '0');

/**
 * One entry as it is shown. word: cleanWord() of the dictionary | null. wait: neither the table nor the dictionary has a word on it, so nobody has looked yet (or the search did not work).
 * done: the day of the work that the entry asks for, when that was after it (health.js count(): done), or null: then it was perhaps only not erased.
 */
function item(k, e, word, now, done) {
    const at = k.indexOf(':'), unit = Number(k.slice(0, at)), code = k.slice(at + 1), t = known(k), w = !t && word && word.ru !== null ? word : null;
    const u = own(T.UNITS, String(unit)) ? T.UNITS[unit] : null;
    return {
        id: k, unit, unit_name: u ? u.ru : 'Блок ' + hex(unit), unit_short: u ? u.short : null, code,
        title: t ? t.ru : w ? w.ru : null, text: t ? (done ? 'По вашим записям это уже сделано ' + dateRu(done) + ' (' + Rows.row(t.row).short + '), запись могла остаться с того времени.' : null) : w ? w.text : family(unit, code),
        care: t ? (done && t.care === 'soon' ? 'show' : t.care) : w ? (GRAVE.indexOf(unit) >= 0 ? 'show' : w.care) : null, sure: t ? t.sure : w ? 'likely' : null, by: t ? 'table' : w ? 'claude' : null,
        src: t ? t.src.slice(0, SRC_MAX) : w ? w.src : [], first: e.first, back: e.back || null, backs: e.backs || 0, fresh: e.gone === null && !e.old && now - e.first < FRESH_MS,
        wait: e.gone === null && !t && (!word || word.part === true)
    };
}

function why(st, now) {
    if (!plain(st) || st.on !== true || !(now - st.at <= STALE_MS) || !plain(st.faults)) return 'bridge';
    const w = st.faults.why;
    return w === null ? null : typeof w === 'string' && own(WHY_RU, w) ? w : 'again';
}

const none = (n, words) => ({ v: 1, at: null, n, whole: false, busy: false, why: words, items: [], gone: [] });
const RANK = { soon: 0, show: 1 };

/** o: { L: the ledger, n: the count of state.json | null, word(key) -> cleanWord() | null, status: the bridge's status.json, now, done: { <row>: day } of health.js count() } */
function answer(o) {
    const L = o.L, now = o.now, done = o.done || {}, doneOf = (k) => { const t = known(k); return t && t.row && own(done, t.row) ? done[t.row] : null; };
    if (L.at === null) return none(o.n, NONE_RU);
    const all = Object.keys(L.seen).map((k) => { const e = L.seen[k], word = known(k) ? null : o.word(k); return { e, x: item(k, e, word, now, e.gone === null ? doneOf(k) : null) }; });
    const rank = (x) => (x.care === null ? 2 : RANK[x.care]), best = {};
    all.forEach((a) => { if (a.e.gone === null) best[a.x.unit] = Math.min(best[a.x.unit] === undefined ? 9 : best[a.x.unit], rank(a.x)); });
    const items = all.filter((a) => a.e.gone === null).map((a) => a.x)
        .sort((a, b) => best[a.unit] - best[b.unit] || a.unit - b.unit || rank(a) - rank(b) || (a.title === null) - (b.title === null) || (a.code < b.code ? -1 : 1));
    const gone = all.filter((a) => a.e.gone !== null).sort((a, b) => b.e.gone - a.e.gone || (a.x.id < b.x.id ? -1 : 1)).map((a) => Object.assign(a.x, { last: a.e.last }));
    const open = items.some((x) => x.wait), w = open ? why(o.status, now) : null;
    return { v: 1, at: L.at, n: L.n, whole: L.whole, busy: open && w === null, why: w === null ? null : WHY_RU[w], items, gone };
}

function entriesOf(L) {
    return Object.keys(L.seen).filter((k) => L.seen[k].gone === null).sort().map((k) => ({ e: L.seen[k], t: known(k) })).filter((x) => x.t && (x.t.row || x.t.care === 'soon'))
        // (one that came back is news of that day, however old the first one is)
        .map((x) => ({ row: x.t.row || null, ru: x.t.ru, at: x.e.back || x.e.first, old: !!x.e.old && !x.e.back, sure: x.t.sure, care: x.t.care }));
}

const careOf = (a) => (a ? ['soon', 'show'].find((c) => a.items.some((x) => x.care === c)) || null : null);

/**
 * What the bridge is asked: entries that are in the memory now and that our own table does not know. In a fixed order, so that the file changes
 * only with them. More than fit: those nobody has looked at first, then those not found, then the found (the bridge asks these again one day), so that each gets its turn.
 */
function askOf(L, word) {
    const all = Object.keys(L.seen).filter((k) => L.seen[k].gone === null && !known(k)).sort();
    if (all.length <= ASK_MAX) return all;
    const rank = (k) => { const w = word(k); return w === null ? 0 : w.part ? 1 : w.ru === null ? 2 : 3; };
    return all.map((k) => [rank(k), k]).sort((a, b) => a[0] - b[0] || (a[1] < b[1] ? -1 : 1)).slice(0, ASK_MAX).map((x) => x[1]);
}

/* ---------------- the files ---------------- */

function make(o) {
    const { cfg, log, rs } = o;
    const ledgerFile = path.join(rs.rep, 'bmw_faults.json'), askFile = path.join(rs.tgIn, 'faults.json');

    /** { L: the ledger with the newest reading in it, was: as it lies on the disk (as text), cannot } */
    async function look(now) {
        const r = await o.readOut('faults.json', MAX.list), got = r.why ? null : cleanList(r.value, now);
        if (r.why ? r.why !== 'missing' : got === null) o.trouble('faults', r.why || 'refused');
        const f = await IO.readJsonEx(ledgerFile, MAX.ledger);
        if (f.why && f.why !== 'missing') o.trouble('faults_ledger', f.why);
        const was = cleanLedger(f.value, now);
        return { got, was, L: merge(was, got, now), off: r.why === 'missing', cannot: !!f.why && CANNOT.test(f.why) };
    }

    async function dictOf() {
        const r = (await IO.realDir(rs.tgOut)) ? await IO.readJsonEx(path.join(rs.tgOut, 'faults.json'), MAX.dict) : { value: null, why: 'missing' };
        if (r.why && r.why !== 'missing') o.trouble('faults_dict', r.why);
        const d = plain(r.value) && r.value.v === 1 && plain(r.value.dict) ? r.value.dict : {};
        return (k) => (own(d, k) ? cleanWord(d[k]) : null);
    }

    /**
     * n: the count beside it (state.json's), or null. changed() -> health.js count(): done, asked only when an entry speaks of a work of the table.
     * BMW disconnected: the container has taken its file away, and nothing is shown.
     */
    async function view(n, changed) {
        const now = cfg.now(), s = await look(now);
        if (s.got === null) return none(n, NONE_RU);
        const done = changed && entriesOf(s.L).some((x) => x.row) ? await changed() : null;
        return answer({ L: s.L, n, word: await dictOf(), status: await rs.readTgStatus(), now, done });
    }

    async function entries() {
        const s = await look(cfg.now());
        return s.got === null ? [] : entriesOf(s.L);
    }

    let asked = null;
    /** At the end of a sweep: the ledger, then the bridge's question. */
    async function step() {
        const now = cfg.now(), s = await look(now);
        if (s.cannot) return;                                              // it is there and cannot be read now: never written over
        // BMW was disconnected a month ago: nothing of the car is kept
        if (s.off && s.L.at !== null && now - s.L.at > GONE_MS) await IO.removeFile(rs.rep, 'bmw_faults.json');
        else if (s.L !== s.was) {
            const count = (L) => Object.keys(L.seen).filter((k) => L.seen[k].gone === null).length;
            await rs.write(ledgerFile, s.L);
            log.info('bmw_faults', { result: s.L.whole ? 'ok' : 'cut', n: count(s.L), left: Object.keys(s.L.seen).length - count(s.L) });
        }
        if (!o.dirs().tg) return;
        const ask = s.got === null ? [] : askOf(s.L, await dictOf()), text = JSON.stringify(ask);
        if (asked === null) {                                              // after a start: what lies there
            const f = await IO.readJson(askFile);
            asked = plain(f) && f.v === 1 && (f.series || null) === o.series ? JSON.stringify(f.ask) : '';
        }
        if (text === asked || (asked === '' && !ask.length)) return;
        await IO.writeJson(askFile, { v: 1, series: o.series, ask }, rs.tmp);
        asked = text;
    }

    return { view, entries, step };
}

module.exports = {
    cleanList, cleanLedger, cleanWord, cleanSrc, cleanRu, odd, merge, why, answer, careOf, entriesOf, askOf, known, none, make, keyOk,
    WHY_RU, OTHER_RU, SERIES_RE, CODE_RE, LIST_MAX, ASK_MAX, SEEN_MAX, FRESH_MS, GONE_MS, MAX
};
