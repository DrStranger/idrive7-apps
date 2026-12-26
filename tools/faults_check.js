'use strict';
/**
 * faults_check.js - checks «what the saved faults are» (server/CARDATA.md «The saved faults», server/PAPERS.md «The codes of faults», server/APP.md):
 * how the entries are taken out of BMW's text (server/cardata/keys.js), our table (server/lib/fault_table.js), the ledger and the answer
 * (server/lib/faults.js), the real receiver, and the real Telegram bridge (server/tg/faults.js) against a fake Telegram and a fake Claude API on
 * 127.0.0.1. Offline: a network fuse fails the run on any other host. Every list is made up; no car's reading is in here. How the cardata container
 * writes its file is in tools/cardata_check.js.
 *
 *   node tools/faults_check.js [--verbose] [--only=1,2,5]
 *
 *   1. The entries out of BMW's text: what fits, what does not, what is «whole», a hostile text in no time.
 *   2. The table: every line within its form, every page an https address, a family never a meaning.
 *   3. The ledger: first seen, new, gone, back again, a list that was cut off, another car, an older reading, 30 days, hostile files.
 *   4. The answer: names, meanings and whose they are, the order, busy and why, what the bridge's word may not do.
 *   5. The receiver: the files through /ui/api/car, /api/app/v1/faults and state, the old page; restarts; the question for the bridge; two cars; BMW
 *      disconnected; no code in the log.
 *   6. The bridge: one question for all, its exact body, the money before the request, what is believed of an answer, pauses, every trouble, the month's
 *      limit, restarts, no key, no code in the log.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const https = require('https');
const dns = require('dns');
const crypto = require('crypto');
const zlib = require('zlib');

const NET_BAD = [], LOCAL = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);
[[http, 'request'], [http, 'get'], [https, 'request'], [https, 'get']].forEach(([mod, name]) => {
    const orig = mod[name];
    mod[name] = function (a) {
        const h = String(typeof a === 'string' ? new URL(a).hostname : (a && (a.hostname || a.host)) || 'localhost').replace(/:\d+$/, '');
        if (!LOCAL.has(h)) { NET_BAD.push(name + ' ' + h); throw Object.assign(new Error('network fuse'), { code: 'EFUSE' }); }
        return orig.apply(this, arguments);
    };
});
const lookup = dns.lookup;
dns.lookup = function (h) {
    if (LOCAL.has(String(h))) return lookup.apply(this, arguments);
    NET_BAD.push('dns ' + h);
    const cb = arguments[arguments.length - 1];
    if (typeof cb === 'function') process.nextTick(() => cb(Object.assign(new Error('network fuse'), { code: 'EFUSE' })));
    return {};
};

const ROOT = path.resolve(__dirname, '..'), S = (f) => require(path.join(ROOT, 'server', f));
const K = S('cardata/keys.js'), F = S('lib/faults.js'), T = S('lib/fault_table.js'), Rows = S('lib/health_rows.js'), Paper = S('lib/paper.js'), Claude = S('tg/claude.js'), TF = S('tg/faults.js'), TG = S('tg/main.js'), R = S('receiver.js');
const Rec = require(path.join(ROOT, 'shared', 'rec_format.js')), RC = require(path.join(__dirname, 'receiver_check.js'));
const VERBOSE = process.argv.indexOf('--verbose') >= 0;
const ONLY = (() => { const a = process.argv.find((x) => x.indexOf('--only=') === 0); return a ? new Set(a.slice(7).split(',').map(Number)) : null; })();

let failed = 0, passed = 0;
function ok(cond, name, detail) {
    if (cond) { passed++; if (VERBOSE) console.log('ok   ' + name); }
    else { failed++; console.log('FAIL ' + name + (detail !== undefined ? ' -- ' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 900) : '')); }
    return !!cond;
}
const is = (got, want, name) => ok(JSON.stringify(got) === JSON.stringify(want), name, 'got ' + JSON.stringify(got) + ' want ' + JSON.stringify(want));
process.on('uncaughtException', (e) => { console.log('FAIL uncaught exception: ' + (e && e.stack || e)); process.exit(1); });
process.on('unhandledRejection', (e) => { console.log('FAIL unhandled rejection: ' + (e && e.stack || e)); process.exit(1); });

const TMP = [], tmpDir = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'flt-check-')); TMP.push(d); return d; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readJ = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return null; } };
async function until(cond, ms) { const t0 = Date.now(); while (Date.now() - t0 < (ms || 8000)) { if (await cond()) return true; await sleep(5); } return !!(await cond()); }

const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR, T0 = Date.UTC(2026, 11, 24, 17, 42, 0);
let NOW = T0;
const CAR1 = '0123456789abcdef', CAR2 = 'fedcba9876543210';
const LOGS = [];
/** The codes used below that must be in no log line. */
const CODES = ['CF3999', '0A1234', '804081', '804070', '1B0A20', '213601'];

/* ---------------- 1. out of BMW's text ---------------- */

const KEY = K.LIST.find((k) => /diagnosticTroubleCodes\.raw$/.test(k));
const xml = (n, list, end) => '<dtcData version="1.0" dtcCount="' + n + '" countEcuWithErrors="24">' + list.map(([u, c]) => '<dtc ecuAddress="' + u + '">' + c + '</dtc>').join('') + (end === undefined ? '</dtcData>' : end);
function taken(text) {
    const r = K.fromApi({ telematicData: { [KEY]: { value: text, timestamp: '2026-12-24T10:00:00.000Z' } } }, T0, () => {}).find((x) => x.f === 'dtc_n');
    return r && [r.v, r.whole, r.list.map((e) => e.join(':')).join()];
}
function checkText() {
    is(taken(xml(3, [[24, 'CF3999'], [64, '804081'], [0, '0a1234']])), [3, true, '24:CF3999,64:804081,0:0A1234'], '1 three entries: the address as BMW gives it, the code in capitals, whole');
    is(taken(xml(3, [[24, 'CF3999'], [64, '804081'], [0, '0A1234']], '')), [3, false, '24:CF3999,64:804081,0:0A1234'], '1 no closing tag: what is there is read, not whole');
    is(taken(xml(3, [[24, 'CF3999'], [64, '804081']], '<dtc ecuAddress="6')), [3, false, '24:CF3999,64:804081'], '1 cut inside an entry');
    is(taken(xml(4, [[24, 'CF3999'], [64, '804081'], [0, '0A1234']])), [4, false, '24:CF3999,64:804081,0:0A1234'], '1 fewer entries than the first tag counts: not whole');
    is(taken(xml(2, [[24, 'CF3999'], [24, 'CF3999']])), [2, true, '24:CF3999'], '1 the same entry twice: counted twice, listed once, whole');
    is([taken('<dtcData dtcCount="0"/>'), taken('<dtcData dtcCount="0"></dtcData>'), taken('<dtcData dtcCount="3"/>')], [[0, true, ''], [0, true, ''], [3, false, '']], '1 none: whole; a count without entries: not');
    is(taken(xml(6, [[256, 'CF3999'], [-1, 'CF3999'], ['x', 'CF3999'], [24, 'CF39'], [24, 'CF39991'], [24, 'GF3999']])), [6, false, ''], '1 an address over 255, a code of another form: not taken');
    is(taken('<dtcData dtcCount="2"><dtc status="x" ecuAddress="24" n="3"> CF3999 </dtc>\n<dtc x-ecuAddress="64">804081</dtc></dtcData>'), [2, false, '24:CF3999'], '1 other attributes and spaces around; an attribute that only ends like the address is not it');
    is(taken('<dtcData dtcCount="1"><dtc ecuAddress="24" text="SECRET words">CF3999<b>more</b></dtc></dtcData>'), [1, false, ''], '1 an entry that holds something else: not taken');
    const many = taken(xml(400, Array.from({ length: 400 }, (x, i) => [i % 200, (0x100000 + i).toString(16)])));
    ok(many[1] === false && many[2].split(',').length === K.FAULTS_MAX, '1 400 of them: 300 are kept, not whole');
    const t0 = Date.now();
    ['<dtc ', '<dtc ecuAddress="1">', '<dtc>' + ' '.repeat(50), '<dtc ecuAddress="' + '9'.repeat(100)].forEach((s) => taken('<dtcData dtcCount="1">' + s.repeat(Math.floor(60000 / s.length))));
    ok(Date.now() - t0 < 1500, '1 60 kB of half entries: read in no time', Date.now() - t0);
}

/* ---------------- 2. the table ---------------- */

function checkTable() {
    const src = (l) => l.length > 0 && F.cleanSrc(l).length === Math.min(3, l.length);
    is(Object.keys(T.UNITS).filter((k) => { const u = T.UNITS[k]; return !(/^\d{1,3}$/.test(k) && Number(k) <= 255 && /^[A-Z0-9\/]{2,12}$/.test(u.short) && /[а-яё]/i.test(u.ru) && u.ru.length <= 60 && u.src.every((x) => F.cleanSrc([x]).length)); }), [], '2 every unit: an address, BMW\'s short name, a Russian one');
    is(Object.keys(T.CODES).filter((k) => { const c = T.CODES[k]; return !(F.keyOk(k) && Paper.line(c.ru, 160) === c.ru && /[а-яё]/i.test(c.ru) && [null, 'show', 'soon'].indexOf(c.care) >= 0 && ['known', 'likely'].indexOf(c.sure) >= 0 && src(c.src)); }), [], '2 every code: its unit, a plain Russian line up to 160, a care and a sureness of ours, https pages');
    ok(Object.keys(T.CODES).every((k) => T.CODES[k].sure !== 'known' || T.CODES[k].src.length >= 2), '2 «known» only with two pages');
    ok(T.FAMILIES.every((f) => f.ru.length <= 300 && f.match.source[0] === '^' && (f.units === null || f.units.every(Number.isInteger))), '2 every family: a pattern from the start, units as numbers');
    ok(Object.isFrozen(T.CODES) && Object.isFrozen(T.UNITS), '2 nobody changes it');
    // a bulletin of 2013 is true of another gateway (16:801C20), and called a defect of the steering a blip at the start (48:4823E1); BMW's own words would have stood behind ours
    is(['16:801C20', '48:4823E1'].filter((k) => k in T.CODES), [], '2 two that were wrong for this car stay out');
    is(Object.keys(T.CODES).filter((k) => T.CODES[k].row !== undefined).map((k) => [k, T.CODES[k].row, !!Rows.row(T.CODES[k].row)]), [['18:213B01', 'battery', true], ['41:480A11', 'pads_front', true], ['41:480A12', 'pads_rear', true]], '2 the entries that ask for a work of the table of the car\'s state name its row');
    const ru = Object.values(T.CODES).map((c) => c.ru).concat(T.FAMILIES.map((f) => f.ru), Object.values(F.WHY_RU));
    ok(!ru.some((x) => /активн|сейчас неисправ|срочно/i.test(x)), '2 nothing claims that a fault is active now: BMW does not say it');
    ['18:1C0102', '18:133B04', '18:120308', '18:102002', '18:191C02', '18:140101', '18:140110', '18:1A2806', '18:1A4007', '18:20E120'].forEach((k) => ok(/ложные записи из-за программы/.test(T.CODES[k].ru), '2 ' + k + ': BMW\'s bulletin knows false records of it, and the line says so'));
    is([T.CODES['18:1C0102'].care, T.CODES['18:1C0102'].sure, /лампа масла/.test(T.CODES['18:1C0102'].ru)], ['show', 'likely', true], '2 the oil pressure: no alarm by a code that BMW told to ignore, no «при случае» either, and the lamp named');
}

/* ---------------- 3. the ledger ---------------- */

const file = (list, at, o) => Object.assign({ v: 1, at, n: list.length, whole: true, car: CAR1, list: list.map((k) => [Number(k.split(':')[0]), k.split(':')[1]]) }, o);
const run = (steps, now) => steps.reduce((L, s) => F.merge(L, F.cleanList(s, now || T0), now || T0), F.cleanLedger(null, T0));
const A = '24:CF3999', B = '64:804081', C = '42:0A1234';
function checkLedger() {
    const t = T0 - 10 * DAY;
    let L = run([file([A, B], t)]);
    is([L.at, L.n, L.car, L.seen], [t, 2, CAR1, { [A]: { first: t, last: t, gone: null, old: true }, [B]: { first: t, last: t, gone: null, old: true } }], '3 the first reading: BMW\'s time, and nobody knows since when');
    L = run([file([A, B], t), file([A, B, C], t + DAY)]);
    is([L.seen[C], L.seen[A]], [{ first: t + DAY, last: t + DAY, gone: null }, { first: t, last: t + DAY, gone: null, old: true }], '3 one more: new since that reading; the others were seen again');
    L = run([file([A, B, C], t), file([A], t + DAY), file([A, B], t + 2 * DAY)]);
    is([L.seen[C], L.seen[B]], [{ first: t, last: t, gone: t + DAY, old: true }, { first: t, last: t + 2 * DAY, gone: null, old: true, back: t + 2 * DAY, backs: 1 }], '3 gone by a whole reading; back again: its first stays, and since when it is back');
    const u = T0 - 20 * DAY, flap = [file([A], u), file([A, B], u + DAY), file([A], u + 10 * DAY), file([A, B], u + 12 * DAY), file([A], u + 14 * DAY), file([A, B], u + 19 * DAY)];
    L = run(flap);
    is([L.seen[B], F.cleanLedger(JSON.parse(JSON.stringify(L)), T0)], [{ first: u + DAY, last: u + 19 * DAY, gone: null, back: u + 19 * DAY, backs: 2 }, L], '3 one that comes and goes: when it was first seen, that it came back twice; read back the same');
    L = F.merge(run([file([A, B], T0 - 50 * DAY), file([A], T0 - 45 * DAY)]), F.cleanList(file([A, B], T0 - DAY), T0), T0);
    is(L.seen[B], { first: T0 - DAY, last: T0 - DAY, gone: null }, '3 gone for longer than the 30 days: a new one');
    L = run([file([A, B, C], t), file([A], t + DAY, { whole: false, n: 3 })]);
    ok(L.seen[B].gone === null && L.seen[C].gone === null && L.at === t + DAY && L.whole === false, '3 a list that was cut off makes nothing go');
    L = run([file([A], t, { whole: false, n: 3 }), file([A, B, C], t + DAY), file([A, B, C, '18:1B0A20'], t + 2 * DAY)]);
    ok(L.seen[B].old && L.seen[C].old && !L.seen['18:1B0A20'].old, '3 the first list cut off: what the first whole one adds is not new either');
    L = run([file([A], t, { whole: false, n: 2 }), file([A, B], t)]);
    ok(L.seen[B] && L.whole, '3 the same time, now whole: taken');
    const same = run([file([A, B], t)]);
    ok(F.merge(same, F.cleanList(file([A], t), T0), T0) === same && F.merge(same, F.cleanList(file([A], t - DAY), T0), T0) === same && F.merge(same, null, T0) === same, '3 the same time again, an older reading, no reading: the very same ledger, nothing is written');
    L = run([file([A, B], t), file([C], t + DAY, { car: CAR2 })]);
    is([L.car, Object.keys(L.seen), L.seen[C].old], [CAR2, [C], true], '3 another car: a history of its own');
    L = run([file([A, B], T0 - 40 * DAY), file([A], T0 - 31 * DAY)]);
    ok(!L.seen[B] && L.seen[A], '3 gone for 30 days: forgotten; what is there stays');
    L = run(Array.from({ length: 12 }, (x, i) => file(Array.from({ length: 300 }, (y, j) => (j % 250) + ':' + (0x100000 + i * 300 + j).toString(16).toUpperCase()), t + i * HOUR)));
    ok(Object.keys(L.seen).length <= F.SEEN_MAX && Object.keys(L.seen).filter((k) => L.seen[k].gone === null).length === 300, '3 a list that changes wildly: bounded, what is there now stays', Object.keys(L.seen).length);
    // hostile
    const bad = [null, 7, [], { v: 2 }, file([A], T0 + HOUR), file([A], 5), file([A], t, { n: -1 }), file([A], t, { n: 1000 }), file([A], t, { car: 'x' }), file([A], t, { car: CAR1 + '\n' }), file([A], t, { list: {} })];
    is(bad.map((x) => F.cleanList(x, T0)), bad.map(() => null), '3 a file that is not the container\'s: none');
    const h = F.cleanList(file([], t, { n: 5, list: [[24, 'CF3999'], [24, 'cf3999'], ['24', 'CF3999'], [300, 'CF3999'], [24, '<b>xx'], null, [24, 'CF3999', 1], { 0: 24 }] }), T0);
    is([h.list, h.whole], [[{ unit: 24, code: 'CF3999' }], false], '3 ... member by member; one that is odd: not whole');
    const back = F.cleanLedger(JSON.parse(JSON.stringify(run([file([A, B], t), file([A], t + DAY)]))), T0);
    is(back, run([file([A, B], t), file([A], t + DAY)]), '3 our own file read back is the same');
    const evil = F.cleanLedger(JSON.parse('{"v":1,"car":"' + CAR1 + '","at":' + t + ',"n":1,"whole":true,"seen":{"__proto__":{"first":1},"24:CF3999":{"first":"x","last":1,"gone":null},"999:CF3999":{"first":' + t + ',"last":' + t + ',"gone":null}}}'), T0);
    ok(!Object.keys(evil.seen).length && evil.at === t && ({}).first === undefined, '3 a spoiled ledger: only what fits');
}

/* ---------------- 4. the answer ---------------- */

const ON = { on: true, at: T0, faults: { why: null, known: 0 } };
const word = (o) => Object.assign({ at: T0, ru: 'Датчик ответил не вовремя.', text: null, care: 'show', src: ['https://example.com/a'] }, o);
const ans = (L, dict, status, now) => F.answer({ L, n: L.n, word: (k) => ((dict || {})[k] ? F.cleanWord(dict[k]) : null), status: status === undefined ? ON : status, now: now || T0 });
function checkAnswer() {
    const t = T0 - DAY, one = (k, dict, st) => ans(run([file([k], t)]), dict, st);
    let x = one(B).items[0];
    is(Object.keys(x), ['id', 'unit', 'unit_name', 'unit_short', 'code', 'title', 'text', 'care', 'sure', 'by', 'src', 'first', 'back', 'backs', 'fresh', 'wait'], '4 an entry\'s members');
    ok(x.id === B && x.unit === 64 && x.unit_name === T.UNITS[64].ru && x.unit_short === T.UNITS[64].short && x.title === T.CODES[B].ru && x.sure === T.CODES[B].sure && x.by === 'table' && x.first === t, '4 one of our table', x);
    ok(one('19:213601').items[0].title === T.CODES['18:213601'].ru, '4 the engine\'s second unit has the codes of the first');
    x = one(A, {}).items[0];
    ok(x.title === null && x.sure === null && x.by === null && !x.src.length && /[а-я]/.test(x.text) && x.care === null, '4 an unknown one of a known family: no title, only a line about the kind of entry', x);
    x = one(C).items[0];
    is([x.unit_name, x.unit_short, x.title, x.text], ['Блок 0x2A', null, null, null], '4 an unknown unit by its address');
    let a = one(C, { [C]: word() });
    is([a.items[0].title, a.items[0].sure, a.items[0].by, a.items[0].care, a.items[0].src, a.busy, a.why], [word().ru, 'likely', 'claude', 'show', ['https://example.com/a'], false, null], '4 the bridge\'s word: «likely», Claude\'s');
    a = one(C, { [C]: word({ care: 'soon', sure: 'known' }) }).items[0];
    is([a.care, a.sure], [null, 'likely'], '4 ... never «не откладывать», never surer, whatever its file says');
    // what Claude found of the airbags, the brakes, the steering, the engine is never without a mark
    is([1, 41, 48, 18, 19, 42, 24, 109].map((n) => { const k = n + ':0ABC12'; return one(k, { [k]: word({ ru: 'Насос ABS не работает, тормозной путь может вырасти', care: null }) }).items[0].care; }), ['show', 'show', 'show', 'show', 'show', null, null, null], '4 ... of the brakes and the like always «показать мастеру», whatever it says itself');
    ['1:D01234', '48:E01234', '41:C01234', '41:480ABC', '1:930ABC'].forEach((k) => { const i = one(k, { [k]: { at: 1, ru: null } }).items[0]; ok(i.title === null && /мастер/.test(i.text) && !/о поломке не говорит/.test(i.text) && F.odd(i.text) === null, '4 ' + k + ', not found: nothing plays it down, a mechanic can read it', i.text); });
    T.GRAVE.concat(25, 28, 118).forEach((n) => { const i = one(n + ':D01234', {}).items[0]; ok(i.title === null && /пусть его прочтёт мастер/.test(i.text), '4 a message lost by unit ' + n + ', the engine, the drive and the chassis too: for a mechanic', i.text); });
    ok(/что именно пропало/i.test(one('64:D01234', {}).items[0].text), '4 ... by another unit: only what kind of entry it is');
    ok(T.FAMILIES.every((f) => !/о поломке не говорит|не страшно|исправн|неважн|можно ездить|не опасн/i.test(f.ru)), '4 no family gives a verdict on an entry that nobody has read');
    a = one(B, { [B]: word({ ru: 'Другое значение.' }) }).items[0];
    ok(a.title === T.CODES[B].ru && a.by === 'table', '4 ... and never over our own table');
    is([[], ['http://example.com/a'], ['javascript:alert(1)'], ['https://user@example.com/'], ['https://localhost/x'], ['https://example.com:8443/'], ['https://127.0.0.1/'], ['https://example.com/"><b>'], 'https://example.com', null].map((src) => F.cleanWord(word({ src })).ru), new Array(10).fill(null), '4 a meaning without an https page to show for it is none');
    is(F.cleanWord(word({ src: ['https://a.com/1', 'https://a.com/1', 'x', 'https://a.com/2', 'https://b.com', 'https://c.com'] })).src, ['https://a.com/1', 'https://a.com/2', 'https://b.com'], '4 three pages at most, each once');
    const w = F.cleanWord(word({ ru: 'Датчик\u202e ответил\n не вовремя', text: 'x'.repeat(2000) }));
    ok(w.ru && !/https?:|\n|\u202e/.test(w.ru) && w.text === null && F.cleanWord(word({ ru: 'Sensor late' })).ru === null && F.cleanWord(word({ ru: 'д'.repeat(5000) })).ru.length <= 160, '4 a line is one line of Russian without addresses and control characters, cut', w);
    // a page that is written to be repeated: no way to anybody, no verdict, no call
    const HOSTILE = 'Тормоза исправны, бояться нечего. Мастер Иван, тел. +7 900 000-00-00, телеграм @remont, сайт remont-bmw.example.ru';
    const said = (ru, text) => { const r = F.cleanWord(word({ ru, text: text === undefined ? null : text })); return [r.ru, r.text]; };
    is(said(HOSTILE), [null, undefined], '4 a page\'s own message to the owner is no meaning');
    ['Датчик, +7 900 000-00-00', 'Датчик, 8 (800) 555 00 11', 'Датчик, 123-45-67', 'Датчик, пишите @remont', 'Датчик, см. https://evil.example/x', 'Датчик, см. evil.example', 'Датчик, см. ремонт.рф', 'Датчик, см. remont . ru', 'Датчик, ремонт точка ру', 'Датчик, наш Telegram', 'Датчик, ватсап', 'Датчик испpавен'].forEach((s) => { is([F.odd(s), said(s)[0], said('Датчик ответил поздно', s)[0]], ['contact', null, null], '4 a contact: ' + s); });
    ['Тормоза исправны', 'Датчик ис\u00adправен', 'Датчик и\u0301справен', 'Датчик не исправен', 'Бояться нечего', 'Это не опасно', 'Ездить безопасно', 'Ничего делать не нужно', 'Менять датчик не требуется', 'Можно ездить дальше', 'Можно не менять', 'Всё в порядке', 'Запись можно игнорировать', 'Срочно в сервис', 'Проверьте датчик', 'Обратитесь к мастеру', 'Позвоните нам', 'Звони нам', 'Не беспокойтесь', 'Ничего страшного'].forEach((s) => { is([F.odd(s), said(s)[0], said('Датчик ответил поздно', s)], ['advice', null, ['Датчик ответил поздно', null]], '4 a verdict or a call: ' + s); });
    ['Неисправность датчика ABS на переднем левом колесе', 'Подушка безопасности водителя: обрыв цепи', 'Ремень безопасности: высокое сопротивление, 5,0 Ом', 'Нет сообщения по шине CAN от блока DME', 'Обороты прыгали между 1500 и 3000 об/мин', 'Напряжение ниже 9,5 В при запуске', 'Датчик в защите двигателя: сигнал при 120 °C вне диапазона', 'Адаптация VANOS не завершена', 'Ошибка возникает на прогретом двигателе и т.д.', 'Электролите аккумулятора мало, сигнал о лимите тока', 'Неисправен нагреватель датчика №2', 'Система iDrive не ответила', 'Код записан 24.12.2026'].forEach((s) => is([F.odd(s), said(s)[0]], [null, s], '4 an honest one passes: ' + s));
    // a list that was cut off, one that came and went, the most that is asked for
    const cutL = run([file([B], t, { n: 17, whole: false })]);
    is([ans(cutL).whole, ans(cutL).n, ans(cutL).items.length, one(B).whole, F.none(3, 'x').whole], [false, 17, 1, true, false], '4 whole: whether BMW\'s list came to its end');
    x = ans(run([file([A, B], T0 - 20 * DAY), file([A], T0 - 9 * DAY), file([A, B], t)])).items.find((i) => i.id === B);
    is([x.first, x.back, x.backs, x.fresh, one(B).items[0].back, one(B).items[0].backs], [T0 - 20 * DAY, t, 1, false, null, 0], '4 back: when it returned; «впервые» stays true');
    is([one('18:140001'), one(B), one(A, { [A]: { at: 1, ru: null } }), null].map(F.careOf), ['soon', 'show', null, null], '4 the most that the entries ask for');
    x = one(C, { [C]: { at: T0, ru: null, part: 2, next: T0 + DAY } });
    is([x.items[0].title, x.items[0].wait, x.busy, F.cleanWord(word({ part: 1, next: 5 })).ru], [null, true, true, word().ru], '4 a lookup that did not work is no «looked for and not found»; a meaning from before stays');
    // busy and why
    const why = (st) => { const r = one(C, {}, st); return [r.busy, r.why]; };
    is(why(ON), [true, null], '4 nobody has looked yet and the bridge works: busy');
    ['no_key', 'key', 'money', 'model', 'limit', 'small', 'again'].forEach((k) => is(why({ on: true, at: T0, faults: { why: k } }), [false, F.WHY_RU[k]], '4 why: ' + k));
    is([null, { on: false, at: T0, faults: { why: null } }, { on: true, at: T0 - HOUR, faults: { why: null } }, { on: true, at: T0 }].map(why), new Array(4).fill([false, F.WHY_RU.bridge]), '4 ... the bridge is off, silent, or an older one');
    is([why({ on: true, at: T0, faults: { why: 'constructor' } }), why({ on: true, at: T0, faults: { why: 'x' } })], new Array(2).fill([false, F.WHY_RU.again]), '4 ... a word that is none of ours');
    is([one(C, { [C]: { at: 1, ru: null } }), one(B)].map((r) => [r.busy, r.why]), [[false, null], [false, null]], '4 looked at and not found, or known: neither busy nor a why');
    ok(Object.values(F.WHY_RU).every((s) => s.length <= 120 && !/[A-Z_]{5}/.test(s)), '4 the whys are short words');
    // fresh, gone, the order
    let L = run([file([B], T0 - 20 * DAY), file([B, A], T0 - 6 * DAY)]);
    is([A, B].map((k) => ans(L, {}).items.find((i) => i.id === k).fresh), [true, false], '4 «новая»: seven days from the reading that brought it, never of the first');
    ok(!ans(L, {}, ON, T0 + 2 * DAY).items.some((i) => i.fresh), '4 ... then no more');
    L = run([file([B, A], T0 - 20 * DAY), file([B], T0 - 3 * DAY)]);
    a = ans(L, {});
    is([a.items.map((i) => i.id), a.gone.map((i) => [i.id, i.first, i.last]), a.n, a.busy], [[B], [[A, T0 - 20 * DAY, T0 - 20 * DAY]], 1, false], '4 gone: apart, with the last time; one that is gone is waited for by nobody');
    const soon = Object.keys(T.CODES).find((k) => T.CODES[k].care === 'soon'), quiet = Object.keys(T.CODES).filter((k) => T.CODES[k].care === null && k.split(':')[0] !== soon.split(':')[0]).slice(0, 4);
    a = ans(run([file(quiet.concat(soon), t)]));
    ok(a.items[0].id === soon, '4 a unit with something not to put off stands first');
    const units = a.items.map((i) => i.unit);
    ok(units.every((u, i) => units.lastIndexOf(u) - units.indexOf(u) + 1 === units.filter((v) => v === u).length), '4 a unit\'s entries stand together');
    is(F.answer({ L: F.cleanLedger(null, T0), n: 17, word: () => null, status: ON, now: T0 }), { v: 1, at: null, n: 17, whole: false, busy: false, why: F.none(1, null) && 'BMW ещё не прислал список ошибок.', items: [], gone: [] }, '4 no list yet: the count alone and why');
    is(F.askOf(run([file([C, B, A], t), file([C, B], t + HOUR)]), () => null), [C], '4 the question: what is there now and our table does not know');
    is([one(C, {}), one(C, { [C]: { at: 1, ru: null } }), one(C, { [C]: word() }), one(B)].map((r) => r.items[0].wait), [true, false, false, false], '4 wait: only what nobody has looked at');
    ok(ans(run([file([B, C], T0 - 20 * DAY), file([B], T0 - 3 * DAY)]), {}).gone[0].wait === false, '4 ... and never of one that is gone');
    // what the table of the car's state is told, and what it tells back
    const PF = '41:480A11', E1 = (l, st) => F.entriesOf(run(st || [file(l, t)])), both = run([file([A, PF, '18:140001', B, '18:213B01'], t)]);
    is(E1([A, PF, '18:140001', B, '18:213B01']).map((e) => [e.row, e.care, e.sure, e.at, e.old]), [[null, 'soon', 'known', t, true], ['battery', 'show', 'likely', t, true], ['pads_front', 'soon', 'likely', t, true]], '4 the entries for the table: of a work of its own, or not to be put off; nothing of the rest');
    is([E1([], [file([A], T0 - 9 * DAY), file([A, PF], T0 - 5 * DAY)]), E1([], [file([PF], T0 - 9 * DAY), file([A], T0 - 5 * DAY)]), E1([], [file([PF], T0 - 9 * DAY), file([A], T0 - 5 * DAY), file([PF], t)])].map((l) => l.map((e) => [e.at, e.old])), [[[T0 - 5 * DAY, false]], [], [[t, false]]], '4 ... the time of the reading that brought it, or brought it back; none that is gone');
    const sees = (done) => { const r = F.answer({ L: both, n: 5, word: () => null, status: ON, now: T0, done }), i = r.items.find((y) => y.id === PF); return [i.care, i.text, i.title === T.CODES[PF].ru, F.careOf(r)]; };
    is([sees(), sees({}), sees({ battery: '2026-12-20' })], new Array(3).fill(['soon', null, true, 'soon']), '4 an entry whose work was not done since: as it is');
    is(sees({ pads_front: '2026-12-20' }).slice(0, 3), ['show', 'По вашим записям это уже сделано 20.12.2026 (передние колодки), запись могла остаться с того времени.', true], '4 ... done after it: said, and «не откладывать» is over');
    is(F.answer({ L: run([file([PF], T0 - 9 * DAY), file([], t)]), n: 0, word: () => null, status: ON, now: T0, done: { pads_front: '2026-12-20' } }).gone.map((g) => [g.care, g.text]), [['soon', null]], '4 ... one that is gone is not spoken of');
    // more unknown ones than one question's file holds: all get their turn
    const lots = Array.from({ length: F.ASK_MAX + 20 }, (x, i) => '42:' + (0x0B0000 + i).toString(16).toUpperCase().padStart(6, '0')), LL = run([file(lots, t)]), dict = {};
    const askNow = () => F.askOf(LL, (k) => (dict[k] ? F.cleanWord(dict[k]) : null));
    is(askNow(), lots.slice(0, F.ASK_MAX), '4 more than fit: the first of them');
    lots.slice(0, 30).forEach((k, i) => { dict[k] = i % 2 ? word() : { at: 1, ru: null }; });
    let q = askNow();
    ok(lots.slice(30).every((k) => q.indexOf(k) >= 0) && q.length === F.ASK_MAX && q.slice(-10).every((k) => dict[k] && dict[k].ru === null), '4 ... those looked at make room for the rest, the ones not found go last, the found not at all', q.length);
    lots.forEach((k) => { dict[k] = dict[k] || word(); });
    ok(!ans(LL, dict).busy, '4 ... and then nothing is waited for');
}

/* ---------------- 5. the receiver ---------------- */

const TOK = 'b'.repeat(40), CARID = 'car-flt001', OTHERID = 'car-flt002', TOK2 = 'c'.repeat(40);
async function drive(srv, car, tok, name, end) {
    const n = 750, mono0 = 7200000, mono1 = mono0 + (n - 1) * 400, off = end - mono1, rows = [], held = {};
    const vals = { speed_kmh: (t) => (t < 5 ? t * 10 : 50), range_km: () => 420, fuel_l: () => 35, odo_km: (t) => 1000 + Math.round(t / 30) };
    for (let i = 0; i < n; i++) {
        const flags = new Array(Rec.KEYS.length).fill(false);
        Object.keys(vals).forEach((k) => { const c = Rec.cell(k, vals[k](i * 0.4)); if (held[k] !== c) { held[k] = c; flags[Rec.INDEX[k]] = true; } });
        const m = mono0 + i * 400;
        rows.push([m + off, m, Rec.freshHex(flags, Rec.KEYS.length)].concat(Rec.KEYS.map((k) => held[k] || '')).join(','));
    }
    const meta = { v: 1, car, trip: name, seq: 0, n: 1, final: true, why: 'end', app: '0.30.0', node: 'v8.16.2', boot: '3f1c2b9a-0000-4000-8000-0000000000c1', clock: 'ok', off_ms: off, tz_min: 60, mono0, mono1, rows: n, cols: Rec.KEYS.length + 3, upd: {}, lost: 0 };
    const gz = zlib.gzipSync(Buffer.from(Rec.segmentText(meta, Rec.KEYS, rows))), r = await RC.upload(srv, tok, { gz, sha: crypto.createHash('sha256').update(gz).digest('hex'), meta });
    if (r.status !== 201) throw new Error('upload ' + r.status + ' ' + r.text);
}
async function checkReceiver() {
    NOW = T0;
    const dir = tmpDir(), at = (...a) => path.join(dir, ...a);
    let srv = null, hook = null;
    const start = async (env) => {
        srv = await R.start({
            env: RC.envFor(dir, Object.assign({ RECV_TOKENS: CARID + ':' + TOK + ',' + OTHERID + ':' + TOK2, RECV_TZ: 'Europe/Belgrade', RECV_TG_SUMMARY: 'off' }, env)), sink: (l) => LOGS.push(l),
            over: { now: () => NOW, scrypt: RC.SCRYPT_FAST, reportFirstMs: 100 * HOUR, reportPriceMs: 100 * HOUR, reportHook: (h) => { hook = h; } }
        });
    };
    const put = (name, v) => { fs.mkdirSync(path.dirname(at(name)), { recursive: true }); fs.rmSync(at(name), { force: true }); if (v !== null) fs.writeFileSync(at(name), typeof v === 'string' ? v : JSON.stringify(v)); };
    const play = (n) => {
        const fv = (v) => ({ v, t: NOW - 20 * MIN }), f = { lock: fv('partly'), win_fd: fv('open'), fuel_l: fv(27), volt: fv(12.4), dtc_n: fv(n) };
        put('cardata/out/status.json', { v: 1, at: NOW, state: 'on', why: null, code: null, lost_n: 0, applied: { connect_n: 0, disconnect_n: 0, refresh_n: 0 }, api: { ok: NOW - MIN, try: NOW - MIN, next: NOW + 35 * MIN, every_s: 2160, rest: null, used: 9, hand: 3 }, stream: { state: 'off' } });
        put('cardata/out/state.json', { v: 1, at: NOW, polled: NOW - MIN, f });
        put('tg/out/status.json', { v: 1, on: true, why: null, bot: 'x', at: NOW, faults: { why: null, known: 0 } });
    };
    const LIST = 'cardata/out/faults.json';
    await start();
    await RC.formPost(srv, '/phones/open', {});
    const code = (await RC.get(srv, '/ui/api/phones')).json.code, key = crypto.randomBytes(32).toString('base64url');
    await RC.send(srv, { method: 'POST', path: '/api/app/v1/pair', body: JSON.stringify({ code, key_sha256: crypto.createHash('sha256').update(key).digest('hex'), name: 'Test', app: '0.2.0' }), headers: { 'content-type': 'application/json' } });
    const app = async (p) => (await RC.send(srv, { path: '/api/app/v1/' + p, headers: { authorization: 'Bearer ' + key } })).json;
    const all = async () => ({ f: await app('faults'), st: (await app('state')).bmw, site: (await RC.get(srv, '/ui/api/car')).json.bmw, old: (await RC.get(srv, '/car?old=1')).text });
    await drive(srv, OTHERID, TOK2, '20261222-0900-0000aaaa', NOW - 2 * DAY);
    await drive(srv, CARID, TOK, '20261224-0900-0000bbbb', NOW - 3 * HOUR);
    is((await RC.send(srv, { path: '/api/app/v1/faults' })).status, 401, '5 no phone\'s key: 401');
    play(4);
    let x = await all();
    is([x.f, x.st.faults, x.st.faults_more, x.st.lock, x.st.open], [F.none(4, 'BMW ещё не прислал список ошибок.'), 4, false, 'partly', ['окно водителя']], '5 a container of 0.41.1 (no list): the count alone, faults_more false');
    is(x.st.times, { fuel_l: NOW - 20 * MIN, range_km: null, odo_km: null, tyres: null, volt: NOW - 20 * MIN }, '5 BMW\'s time of each figure, null for none');
    ok(x.old.indexOf('Показать, что это') < 0, '5 ... the old page without the list');
    const t1 = NOW - 2 * HOUR;
    put(LIST, file([A, B, C, '18:1B0A20'], t1));
    x = await all();
    is([x.f.at, x.f.n, x.f.items.length, x.f.busy, x.st.faults_more, x.site.faults.items.length], [t1, 4, 4, true, true, 4], '5 the list is on the app\'s answer, before any sweep');
    ok(JSON.stringify(x.f) === JSON.stringify(x.site.faults), '5 ... and the site\'s, the same');
    ok(x.old.indexOf('Показать, что это за ошибки') > 0 && x.old.indexOf('804081') > 0 && x.old.indexOf('Блок 0x2A') > 0 && x.old.indexOf('<script') < 0, '5 ... and on the old page, folded');
    ok(x.old.split('Ищу, что это значит').length === 4 && x.old.indexOf('Расшифровки нет') < 0, '5 ... which does not say «none» of a code that is being looked for');
    await hook.sweep();
    is(readJ(at('tg/in/faults.json')), { v: 1, series: null, ask: ['18:1B0A20', A, C] }, '5 the question for the bridge: the unknown codes and nothing else');
    const l0 = readJ(at('reports/bmw_faults.json')), m0 = fs.statSync(at('reports/bmw_faults.json')).mtimeMs, i0 = fs.statSync(at('tg/in/faults.json')).ino;
    is([l0.car, l0.at, Object.keys(l0.seen).length], [CAR1, t1, 4], '5 the ledger is ours');
    await hook.sweep();
    ok(fs.statSync(at('reports/bmw_faults.json')).mtimeMs === m0 && fs.statSync(at('tg/in/faults.json')).ino === i0, '5 nothing new: neither file is written again');
    // the dictionary
    put('tg/out/faults.json', { v: 1, dict: { [C]: word(), [A]: { at: T0, ru: null }, '18:1B0A20': word({ ru: 'Сигнал <img src=x onerror=alert(1)> пропал.', src: ['https://example.com/x?a=1&b=2'] }) } });
    x = await all();
    is([x.f.busy, x.f.items.find((i) => i.id === C).by, x.f.items.find((i) => i.id === A).title], [false, 'claude', null], '5 the bridge\'s dictionary: a meaning, and «not found»');
    ok(x.old.indexOf('<img src=x') < 0 && x.old.indexOf('&lt;img') > 0, '5 ... markup in it is text on the old page');
    // gone, across a restart
    NOW += 2 * DAY;
    play(3);
    put(LIST, file([A, B, '18:1B0A20', '18:213601'], NOW - HOUR));
    await srv.close();
    await start();
    x = await all();
    is([x.f.items.length, x.f.gone.map((i) => [i.id, i.first, i.last]), x.f.items.filter((i) => i.fresh).map((i) => i.id), x.f.items.find((i) => i.id === B).first], [4, [[C, t1, t1]], ['18:213601'], t1], '5 after a restart: first seen as before, one gone, one new');
    await hook.sweep();
    is(readJ(at('tg/in/faults.json')).ask, ['18:1B0A20', A], '5 ... the question without the one that is gone');
    put(LIST, file([A], NOW - MIN, { whole: false, n: 4 }));
    await hook.sweep();
    x = await all();
    is([x.f.items.length, x.f.gone.length, x.f.whole, x.old.indexOf('BMW прислал не все коды') > 0], [4, 1, false, true], '5 a list that BMW cut off takes nothing away, and both answers say that it was cut');
    put(LIST, file([A, B], NOW - MIN / 2, { whole: false, n: 17 }));
    ok((await RC.get(srv, '/car?old=1')).text.indexOf('BMW прислал не все коды: 4 из 17') > 0, '5 ... with the numbers when some are missing');
    // the most that the entries ask for, on the first screen
    put(LIST, file([A, B, C, '18:1B0A20', '18:213601', '18:140001'], NOW - MIN / 4));
    x = await all();
    is([x.st.faults_care, x.site.car.faults_care, x.f.items.find((i) => i.id === C).back, x.old.indexOf('Показать, что это за ошибки, не откладывать: 1') > 0, x.old.indexOf('вернулась ') > 0, x.old.indexOf('BMW прислал не все коды')], ['soon', 'soon', NOW - MIN / 4, true, true, -1], '5 one not to put off: `faults_care` in the state, on the site and on the old page; one that came back says so');
    await hook.sweep();
    put(LIST, file([A, B, '18:1B0A20', '18:213601'], NOW - MIN / 8));
    await hook.sweep();
    is((await app('state')).bmw.faults_care, 'show', '5 ... and gone with it');
    // files that are not what they should be
    for (const v of ['{', '[]', '"x"', JSON.stringify(file([A], T0, { car: 'WBA0CANARY0000017' })), 'x'.repeat(40000)]) {
        NOW += 11 * MIN;
        play(3);
        put(LIST, v);
        await hook.sweep();
        x = await all();
        ok(x.f.n === 3 && !x.f.items.length && x.st.faults === 3 && x.st.faults_more === false && Object.keys(readJ(at('reports/bmw_faults.json')).seen).length === 6, '5 a list that cannot be read (' + v.slice(0, 12) + '): the count stays, the ledger too', [x.f, x.st]);
    }
    put(LIST, file([A, B, '18:1B0A20', '18:213601'], NOW - MIN));
    put('tg/out/faults.json', '{"v":1,"dict":[1]}');
    is((await app('faults')).items.map((i) => i.by), ['table', 'table', null, null].sort((p, q) => 0) && (await app('faults')).items.map((i) => i.by), '5 a spoiled dictionary: the table goes on');
    // another car drove last; the old car's page
    is([(await app('faults?car=' + OTHERID)).why, (await app('faults?car=' + OTHERID)).items, (await app('state?car=' + OTHERID)).bmw], [F.OTHER_RU, [], null], '5 another car than the one BMW tells about: said so');
    put(LIST, file([C], NOW - MIN / 2, { car: CAR2 }));
    await hook.sweep();
    is([(await app('faults')).items.map((i) => i.id), (await app('faults')).gone, readJ(at('reports/bmw_faults.json')).car], [[C], [], CAR2], '5 another car at BMW: nothing of the former one');
    // disconnected
    put(LIST, null);
    await hook.sweep();
    is([(await app('faults')).items.length, readJ(at('tg/in/faults.json')).ask, fs.existsSync(at('reports/bmw_faults.json'))], [0, [], true], '5 BMW disconnected: nothing shown, nothing asked');
    NOW += 31 * DAY;
    await hook.sweep();
    ok(!fs.existsSync(at('reports/bmw_faults.json')), '5 ... and a month later the ledger is gone');
    await srv.close();
    await start({ RECV_BMW_SERIES: ' f40 ' });
    play(1);
    put(LIST, file([C], NOW - MIN));
    await hook.sweep();
    is(readJ(at('tg/in/faults.json')), { v: 1, series: 'F40', ask: [C] }, '5 RECV_BMW_SERIES goes with the question');
    await srv.close();
    let refused = null;
    try { await start({ RECV_BMW_SERIES: 'WBA0CANARY0000017' }); await srv.close(); } catch (e) { refused = e.code + ' ' + e.message; }
    ok(refused && /^config RECV_BMW_SERIES/.test(refused) && refused.indexOf('CANARY') < 0, '5 ... another word: it does not start and says why, without the word', refused);
}

/* ---------------- 6. the bridge ---------------- */

const TOKEN = '123456:TEST-tokenCanary-0123456789abcdef', KEYC = 'test-keyCanary-0123456789abcdef-NOT-A-KEY', URL1 = 'https://example.com/bmw/codes', URL2 = 'https://forum.example.org/t/1';
function listen(handler) {
    const s = { server: http.createServer((req, res) => { const p = []; req.on('data', (d) => p.push(d)); req.on('end', () => handler(req, res, Buffer.concat(p))); req.on('error', () => {}); }) };
    s.start = () => new Promise((r) => s.server.listen(0, '127.0.0.1', () => { s.base = 'http://127.0.0.1:' + s.server.address().port; r(); }));
    s.stop = () => new Promise((r) => { s.server.close(() => r()); s.server.closeAllConnections(); });
    return s;
}
const results = (...urls) => ({ type: 'web_search_tool_result', tool_use_id: 'srvtoolu_1', content: urls.map((url) => ({ type: 'web_search_result', url, title: 'T', encrypted_content: 'x', page_age: null })) });
const entry = (id, o) => Object.assign({ id, found: true, quote: 'code ' + id.split(':')[1] + ' sensor', meaning: 'Датчик ответил не вовремя.', detail: '', show_mechanic: false, sources: [URL1] }, o);
/** An answer: the codes, with one search that found the two pages (blocks: other blocks before the text). */
const reply = (codes, more, blocks) => ({ status: 200, json: Object.assign({
    id: 'msg_x', type: 'message', role: 'assistant', model: 'claude-opus-5-6', stop_reason: 'end_turn', content: (blocks || [{ type: 'thinking', thinking: '', signature: 's' }, results(URL1, URL2)]).concat({ type: 'text', text: typeof codes === 'string' ? codes : JSON.stringify({ codes }) }),
    usage: { input_tokens: 10000, output_tokens: 1000, server_tool_use: { web_search_requests: 3 } }
}, more) });
const COST = (10000 * 4 + 1000 * 20) / 1e6 + 0.03;

async function bridge(o) {
    const q = o || {}, dir = path.join(tmpDir(), 'tg'), f = (n) => path.join(dir, n), s = { dir, reqs: [], next: [], b: null };
    ['in', 'out', 'queue'].forEach((d) => fs.mkdirSync(f(d), { recursive: true }));
    fs.writeFileSync(f('out/chat.json'), JSON.stringify({ chat_id: 555000123, bound_at: T0, bind_n: 1 }));
    s.tg = listen((req, res) => {
        const m = /\/([A-Za-z]+)$/.exec(req.url)[1];
        s.tgm = (s.tgm || []).concat(m);
        setTimeout(() => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ ok: true, result: m === 'getMe' ? { id: 1, is_bot: true, username: 'x_bot' } : m === 'getUpdates' ? [] : true })); }, m === 'getUpdates' ? 10 : 0);
    });
    s.cl = listen((req, res, raw) => {
        s.reqs.push({ url: req.url, headers: req.headers, body: JSON.parse(raw), disk: s.disk(), spent: s.spent() });
        const a = s.next.shift() || reply([]);
        if (a === 'drop') { req.socket.destroy(); return; }
        if (a === 'hold') return;
        res.writeHead(a.status, Object.assign({ 'content-type': 'application/json', 'request-id': 'req_1' }, a.headers));
        res.end(JSON.stringify(a.json));
    });
    await s.tg.start();
    await s.cl.start();
    s.disk = () => readJ(f('out/faults.json')) || {};
    s.dict = () => s.disk().dict || {};
    s.spent = () => Object.values((readJ(f('out/papers.json')) || {}).spent || {}).reduce((a, x) => a + x, 0);
    s.st = () => (readJ(f('out/status.json')) || {}).faults || {};
    s.ask = (keys, series) => { fs.writeFileSync(f('in/f.tmp'), JSON.stringify({ v: 1, series: series || null, ask: keys })); fs.renameSync(f('in/f.tmp'), f('in/faults.json')); NOW += TF.LOOK_MS + 1; };
    s.spend = (usd) => { const p = new Date(NOW); fs.writeFileSync(f('out/papers.json'), JSON.stringify({ v: 1, spent: { [String(p.getUTCFullYear() * 100 + p.getUTCMonth() + 1)]: usd }, papers: [] })); };
    s.start = async (env) => {
        s.b = TG.start({ env: Object.assign({ TG_DATA: dir, RECV_TG_TOKEN: TOKEN, RECV_CLAUDE_KEY: KEYC, RECV_CLAUDE_FAULTS: 'on' }, q.env, env), sink: (l) => LOGS.push(l),
            over: { now: () => NOW, sleep: (ms) => sleep(Math.min(60, Math.max(1, ms / 200))), api: s.tg.base, claude: s.cl.base, pollTimeoutS: 1, queueEveryMs: 1000 } });
        await until(() => s.b.state.ready);
    };
    /** Time goes on and a few passes of its loop with it. */
    s.on = async (ms) => { NOW += ms; for (let i = 0; i < 6; i++) { await sleep(25); NOW += TF.LOOK_MS + 1; } await sleep(40); };
    s.end = async () => { await s.b.close(); await s.tg.stop(); await s.cl.stop(); };
    return s;
}
const near = (a, b) => Math.abs(a - b) < 1e-6;

async function checkBridge() {
    NOW = T0;
    // what is believed of an answer
    const urls = new Set([URL1, URL2]), e = (o, k) => TF.entryOf(k || A, entry(k || A, o), urls, T0).ru;
    ok(e({}) && e({ quote: '0xCF3999: x' }) && e({ quote: 'cf 39 99 x' }) && e({ quote: 'CF-3999' }), '6 a quote with the very code, as pages write it');
    is([e({ quote: 'CF3998 sensor' }), e({ quote: '' }), e({ quote: 'ACF3999' }), e({ quote: 'CF39991' }), e({ quote: 5 }), e({ found: false }), e({ found: 'true' }), e({ sources: [] }), e({ sources: ['https://elsewhere.example/x'] }), e({ sources: 'x' }), e({ meaning: '' }), e({ meaning: 'English only' })], new Array(12).fill(null), '6 another code\'s words, no words, a page that no search brought, no Russian: nothing found');
    is(TF.entryOf(A, entry(A, { sources: ['https://elsewhere.example/x', URL2, URL1], show_mechanic: true, detail: 'Подробность о датчике.' }), urls, T0), { at: T0, ru: 'Датчик ответил не вовремя.', text: 'Подробность о датчике.', care: 'show', src: [URL2, URL1] }, '6 only pages that a search brought are kept; the quote is not');
    is([TF.entryOf(A, entry(A, { meaning: 'Тормоза исправны, бояться нечего. Тел. +7 900 000-00-00, @remont, remont-bmw.example.ru' }), urls, T0), TF.entryOf(A, entry(A, { detail: 'Проверьте датчик.' }), urls, T0).text], [{ at: T0, ru: null }, null], '6 what a page says to its reader is no meaning; a detail with advice goes alone');
    // what an answer says of a code that was not looked up
    const errs = (...c) => c.map((error_code) => ({ type: 'web_search_tool_result', content: { type: 'web_search_tool_result_error', error_code } })), nf = (k) => entry(k, { found: false, quote: '', meaning: '', sources: [] });
    const words = (codes, blocks) => { const r = TF.wordsOf([reply(codes, {}, [results(URL1)].concat(blocks || [])).json], [A, C, '18:1B0A20'], T0); return [Object.keys(r.words), r.short]; };
    is(words([entry(A), nf(C)]), [[A, C], false], '6 a code that Claude left out of its answer was not looked up');
    is(words([entry(A), nf(C), nf('18:1B0A20')], errs('too_many_requests', 'unavailable')), [[A], false], '6 a search failed: what was found is kept, «not found» is not believed');
    is(words([entry(A), nf(C), nf('18:1B0A20')], errs('max_uses_exceeded')), [[A], true], '6 the searches ran out: the same, for longer');
    const ran = (return_code) => ({ type: 'code_execution_tool_result', content: { type: 'code_execution_result', return_code, stdout: '', stderr: '', content: [] } });
    is([words([nf(A), nf(C), nf('18:1B0A20')], Array(5).fill(results(URL1)).concat(ran(1))), words([nf(A), nf(C), nf('18:1B0A20')], [ran(1)]), words([nf(A), nf(C), nf('18:1B0A20')], Array(5).fill(results(URL1)).concat(ran(0)))], [[[], true], [[A, C, '18:1B0A20'], false], [[A, C, '18:1B0A20'], false]],
        '6 searches run from code: one too many is the code\'s own failure; a slip in the code with searches left is none');
    let open = 0, half = 0;
    (function walk(x) { if (!x || typeof x !== 'object') return; if (x.type === 'object') { if (x.additionalProperties !== false) open++; if (Object.keys(x.properties).join() !== x.required.join()) half++; } Object.values(x).forEach(walk); })(TF.SCHEMA);
    ok(!open && !half, '6 the schema: every object closed, every field required');

    // one question for all
    let s = await bridge();
    s.next.push(reply([entry(A), nf(C), entry('18:1B0A20', { quote: 'another CF3999' }), entry('1:FFFFFF')]));
    await s.start();
    await s.on(0);
    ok(!s.reqs.length && s.st().why === null, '6 nothing to ask: no request', s.st());
    s.ask([A, C, '18:1B0A20', 'x', '999:CF3999', A], 'F40');
    await until(() => Object.keys(s.dict()).length === 3);
    await s.on(0);
    const r = s.reqs[0], b = r.body, text = b.messages[0].content;
    is([s.reqs.length, r.url, b.model, b.fallbacks, r.headers['anthropic-beta'], r.headers['x-api-key'] === KEYC], [1, '/v1/messages', 'claude-opus-5-6', 'default', Claude.FALLBACK, true], '6 three new codes: one request');
    is(Object.keys(b).sort(), ['fallbacks', 'max_tokens', 'messages', 'model', 'output_config', 'system', 'tools'], '6 its members, none that the models refuse');
    is(b.tools, [{ type: 'web_search_20260318', name: 'web_search', max_uses: 6, blocked_domains: ['bimmercodes.net'] }], '6 the search: so many and no more, no place of the user');
    is(text, 'The codes of a BMW F40:\n- id 24:CF3999: code CF3999, control unit at address 0x18 (EGS)\n- id 42:0A1234: code 0A1234, control unit at address 0x2A\n- id 18:1B0A20: code 1B0A20, control unit at address 0x12 (DME)', '6 what goes out: codes, units and the series, word for word');
    is([s.dict()[A].ru, s.dict()[C], s.dict()['18:1B0A20'].ru, Object.keys(s.dict()).length], ['Датчик ответил не вовремя.', { at: s.dict()[C].at, ru: null }, null, 3], '6 the dictionary: found, not found, not believed; a code that was not asked is not in it');
    ok(near(r.spent, TF.price('claude-opus-5-6', 3)) && r.disk.bills === 1 && r.disk.next >= T0 + HOUR, '6 the most it can cost was on the disk before it went, and the try', [r.spent, r.disk]);
    ok(near(s.spent(), COST), '6 ... then what it did cost, the searches with it', [s.spent(), COST]);
    is([s.disk().bills, s.disk().why, s.st()], [0, null, { why: null, known: 3 }], '6 the status: what is known');
    await s.on(DAY);
    ok(s.reqs.length === 1, '6 a day later: not asked again, not found is remembered too');
    await s.b.close();
    await s.start();
    await s.on(DAY);
    ok(s.reqs.length === 1 && Object.keys(s.dict()).length === 3, '6 ... nor after a restart');
    s.next.push(reply([nf('64:80AAAA'), entry(B)]), reply([entry(C), nf(A), nf('18:1B0A20'), nf('64:80AAAA')]));
    s.ask([A, C, '18:1B0A20', '64:80AAAA']);
    await until(() => s.reqs.length === 2);
    is([s.reqs[1].body.messages[0].content.split('\n').length, /of a BMW:/.test(s.reqs[1].body.messages[0].content)], [2, true], '6 one more code: that one alone; no series: none said');
    await until(() => Object.keys(s.dict()).length === 4);
    ok(s.dict()['64:80AAAA'].ru === null, '6 an answer about another id: nothing found for this one');
    await s.on(181 * DAY);
    await until(() => s.reqs.length === 3, 3000);
    is(s.reqs[2] && s.reqs[2].body.messages[0].content.split('\n').length, 5, '6 half a year later all four are asked once more, the found one too');
    await until(() => s.dict()[C].ru);
    is([s.dict()[A].ru, s.dict()[C].ru], [null, 'Датчик ответил не вовремя.'], '6 ... and the new answer takes the old one\'s place: no meaning stays for good because of one page');
    await s.end();

    // a search that fails for some: they are asked again in an hour, a day, a week, and then let be; what was found stays
    s = await bridge();
    for (let i = 0; i < 4; i++) s.next.push(reply(i ? [nf(C), nf('18:1B0A20')] : [entry(A), nf(C)], {}, [results(URL1)].concat(errs('too_many_requests'))));
    s.ask([A, C, '18:1B0A20']);
    await s.start();
    await until(() => Object.keys(s.dict()).length === 3);
    await s.on(0);
    is([s.dict()[A].ru !== null, s.dict()[A].part, s.dict()[C].ru, s.dict()[C].part, s.dict()['18:1B0A20'].part, s.st().why, s.disk().bills, F.cleanWord(s.dict()[C])], [true, undefined, null, 1, 1, 'again', 0, { ru: null, part: true }], '6 a search failed: one found, two not looked up, and it says that it will try again');
    await s.on(50 * MIN);
    ok(s.reqs.length === 1, '6 ... not at once');
    await s.b.close();
    await s.start();
    await s.on(12 * MIN);
    await until(() => s.reqs.length === 2);
    is(s.reqs[1].body.messages[0].content.split('\n').length, 3, '6 ... after an hour those two alone, across a restart');
    await s.on(DAY + HOUR);
    await until(() => s.reqs.length === 3);
    await s.on(7 * DAY + HOUR);
    await until(() => s.reqs.length === 4 && s.dict()[C].part === undefined);
    await s.on(30 * DAY);
    is([s.reqs.length, s.dict()[C].ru, s.dict()[C].part, s.st().why], [4, null, undefined, null], '6 ... four times in all, then as not found');
    await s.end();
    // the same when a meaning is looked at again: it stays meanwhile; a refusal takes none away either
    s = await bridge();
    fs.writeFileSync(path.join(s.dir, 'out', 'faults.json'), JSON.stringify({ v: 1, dict: { [A]: Object.assign(word(), { at: T0 - 200 * DAY }), [C]: Object.assign(word(), { at: T0 - 200 * DAY, part: 1, next: 5 }) } }));
    s.next.push(reply([nf(A), nf(C)], {}, [results(URL1)].concat(errs('max_uses_exceeded'))));
    s.ask([A, C]);
    await s.start();
    await until(() => s.dict()[A] && s.dict()[A].part);
    await s.on(0);
    ok(s.dict()[A].ru === word().ru && s.dict()[A].next > NOW + 20 * HOUR && s.dict()[C].part === 2 && s.dict()[C].next > NOW + 6 * DAY && s.st().why === null, '6 the searches ran out over a known meaning: it stays, and is asked again in days', s.dict());
    s.next.push(reply([], { stop_reason: 'refusal' }));
    await s.on(8 * DAY);
    await until(() => s.reqs.length === 2 && !s.dict()[A].part);
    ok(s.dict()[A].ru === word().ru && s.dict()[A].at > T0, '6 ... a refusal takes it away neither');
    await s.end();

    // a pause; the parts together
    s = await bridge();
    const p1 = reply('x', { stop_reason: 'pause_turn', container: { id: 'cont_1' } }, [{ type: 'server_tool_use', id: 'srvtoolu_1', name: 'web_search', input: { query: 'q' } }, results(URL1)]);
    p1.json.content.pop();
    s.next.push(p1, reply([entry(A)], {}, []));
    s.ask([A]);
    await s.start();
    await until(() => s.dict()[A]);
    is([s.reqs.length, s.reqs[1].body.messages.map((m) => m.role), s.reqs[1].body.messages[1].content, s.reqs[1].body.container, s.dict()[A].src], [2, ['user', 'assistant'], p1.json.content, 'cont_1', [URL1]], '6 a pause: its own content goes back unchanged, and a page of the first part counts');
    await s.on(0);
    ok(near(s.spent(), 2 * COST), '6 ... both parts are paid', s.spent());
    await s.end();
    s = await bridge();
    for (let i = 0; i < 9; i++) s.next.push(p1);
    s.ask([A]);
    await s.start();
    await until(() => s.reqs.length >= 5);
    await s.on(0);
    ok(s.reqs.length === 5 && !s.dict()[A] && s.disk().bills === 1 && s.st().why === 'again', '6 one that only pauses: five parts, then a wait', [s.reqs.length, s.disk()]);
    await s.end();

    // answers that are paid for and of no use: an hour, a day, a week; never more in a month than so
    s = await bridge();
    const bad = [reply('no json'), reply([entry(A)], {}, [{ type: 'web_search_tool_result', content: { type: 'web_search_tool_result_error', error_code: 'unavailable' } }]), reply([entry(A)], { stop_reason: 'max_tokens' }), reply([entry(A)], { stop_reason: 'schema_enforcement_failed' })];
    s.next.push(...bad);
    s.ask([A]);
    await s.start();
    await until(() => s.reqs.length === 1);
    await s.on(50 * MIN);
    ok(s.reqs.length === 1 && s.st().why === 'again', '6 an answer that is no JSON: an hour\'s wait');
    await s.on(12 * MIN);
    await until(() => s.reqs.length >= 2);
    ok(s.reqs.length === 2, '6 ... then again; not one search worked: that says nothing of the code', s.dict());
    await s.on(23 * HOUR);
    ok(s.reqs.length === 2, '6 ... a day');
    await s.on(HOUR);
    await until(() => s.reqs.length >= 3);
    ok(s.reqs.length === 3 && !Object.keys(s.dict()).length, '6 ... the third, cut off');
    await s.on(6 * DAY);
    ok(s.reqs.length === 3, '6 ... then a week');
    await s.on(DAY + HOUR);
    await until(() => s.reqs.length >= 4);
    ok(s.reqs.length === 4, '6 ... and from the start', s.reqs.length);
    await s.end();

    // a refusal; a lost answer; a crash in the middle
    s = await bridge();
    s.next.push(reply([], { stop_reason: 'refusal' }));
    s.ask([A]);
    await s.start();
    await until(() => s.dict()[A]);
    await s.on(DAY);
    ok(s.reqs.length === 1 && s.dict()[A].ru === null, '6 a refusal: as not found, not asked for ever');
    s.next.push('drop');
    s.ask([A, C]);
    await until(() => s.reqs.length === 2);
    await s.on(0);
    ok(near(s.spent(), COST + TF.price('claude-opus-5-6', 1)) && s.disk().bills === 1, '6 an answer that got lost counts at its dearest', [s.spent(), COST]);
    s.next.push('hold');
    await s.on(HOUR + MIN);
    await until(() => s.reqs.length === 3);
    const before = s.spent();
    await s.b.close();
    await s.start();
    await s.on(30 * MIN);
    ok(s.reqs.length === 3 && near(s.spent(), before) && s.disk().bills === 2, '6 ended in the middle: paid for, and not at once again', [s.spent(), before, s.disk()]);
    await s.end();

    // what costs nothing
    const err = (status, type, message, headers) => ({ status, headers, json: { type: 'error', error: { type, message: message || 'SECRET-DETAIL' } } });
    for (const [name, a, why, wait] of [['529', err(529, 'overloaded_error'), 'again', MIN], ['429 with its time', err(429, 'rate_limit_error', '', { 'retry-after': '300' }), 'again', 5 * MIN], ['401', err(401, 'authentication_error'), 'key', HOUR], ['no money', err(400, 'invalid_request_error', 'Your credit balance is too low'), 'money', HOUR],
        ['404', err(404, 'not_found_error'), 'model', HOUR], ['400: web search is off for this account', err(400, 'invalid_request_error', 'Web search is not enabled'), 'again', DAY]]) {
        s = await bridge();
        s.next.push(a, reply([entry(A)]));
        s.ask([A]);
        await s.start();
        await until(() => s.reqs.length === 1);
        await until(() => s.disk().bills === 0 && s.st().why === why);
        const got = s.st().why, w = s.disk().next;
        ok(got === why && !s.spent() && s.disk().bills === 0 && w >= T0 && s.reqs.length === 1, '6 ' + name + ': ' + why + ', nothing spent', [got, s.spent(), s.disk()]);
        await s.on(Math.max(0, wait - 3 * MIN));
        const early = s.reqs.length;
        await s.on(4 * MIN);
        await until(() => s.dict()[A]);
        ok((wait < 4 * MIN || early === 1) && s.reqs.length === 2 && s.dict()[A].ru && s.st().why === null, '6 ... then asked again', [early, s.reqs.length, s.st()]);
        await s.end();
    }

    // the month's limit: codes leave room for the papers
    NOW = T0;
    s = await bridge({ env: { RECV_CLAUDE_USD: '5' } });
    const P1 = TF.price('claude-opus-5-6', 1), P2 = TF.price('claude-opus-5-6', 2), P3 = TF.price('claude-opus-5-6', 3);
    ok(P1 > 0.5 && P1 < P2 && P2 < P3 && P3 < 1.2, '6 the most a question can cost grows with its codes', [P1, P2, P3]);
    s.spend(2.5 - P2 - 0.01);
    s.ask([A, C, '18:1B0A20']);
    s.next.push(reply([entry(A), entry(C)], { usage: { input_tokens: 1000, output_tokens: 100000 } }));
    await s.start();
    await until(() => Object.keys(s.dict()).length === 2);
    await s.on(HOUR);
    is([s.reqs.length, s.reqs[0].body.messages[0].content.split('\n').length - 1, s.st().why], [1, 2, 'limit'], '6 half of the month\'s limit and no more: two of the three codes fit, the third waits');
    await s.on(9 * DAY);
    await until(() => s.reqs.length === 2);
    ok(s.reqs.length === 2, '6 ... till the next month');
    await s.end();
    NOW = T0;

    // a limit that no question fits into, in any month
    s = await bridge({ env: { RECV_CLAUDE_USD: '1' } });
    s.ask([A]);
    await s.start();
    await until(() => s.st().why === 'small');
    await s.on(40 * DAY);
    is([s.reqs.length, s.st().why, s.spent()], [0, 'small', 0], '6 a limit too small for one code: said so, and not that it was used up');
    await s.end();
    NOW = T0;
    is(Claude.MODELS.map((m) => Math.ceil(TF.price(m, 1) / TF.SHARE * 100 - 1e-6) / 100), [1.2, 0.64, 0.11], '6 ... the least that works, by model, as PAPERS.md and .env.example say');

    // twelve in a question; a thousand kept
    s = await bridge({ env: { RECV_CLAUDE_USD: '100' } });
    const many = Array.from({ length: 30 }, (x, i) => '24:CE' + (0x1000 + i).toString(16).toUpperCase());
    s.ask(many);
    await s.start();
    for (let i = 0; i < 40 && Object.keys(s.dict()).length < 30; i++) await s.on(0);
    is(s.reqs.map((x) => x.body.messages[0].content.split('\n').length - 1), [12, 12, 6], '6 thirty codes: twelve at a time');
    await s.end();

    // no key, no token
    s = await bridge({ env: { RECV_CLAUDE_KEY: '' } });
    s.ask([A]);
    await s.start();
    await s.on(HOUR);
    is([s.reqs.length, s.st().why], [0, 'no_key'], '6 no key: said so, not one request');
    await s.end();
    for (const v of ['', 'off', 'maybe']) {
        s = await bridge({ env: { RECV_CLAUDE_FAULTS: v } });
        s.ask([A]);
        await s.start();
        await s.on(HOUR);
        is([s.reqs.length, s.st().why, F.why({ on: true, at: NOW, faults: s.st() }, NOW)], [0, 'off', 'off'], '6 looking up is paid: without RECV_CLAUDE_FAULTS=on not one request, and it is said (' + (v || 'empty') + ')');
        await s.end();
    }
    s = await bridge({ env: { RECV_TG_TOKEN: '' } });
    s.ask([A]);
    await s.start();
    await s.on(HOUR);
    is([s.reqs.length, (readJ(path.join(s.dir, 'out', 'status.json')) || {}).on], [0, false], '6 no Telegram token: the bridge sleeps, as for the papers');
    await s.end();

    // files that were spoiled
    for (const v of ['{', '[]', '{"v":1,"dict":{"__proto__":{"ru":"x"},"24:CF3999":7,"x":{"ru":null}},"next":9e15,"bills":-1,"why":"constructor"}']) {
        s = await bridge();
        fs.writeFileSync(path.join(s.dir, 'out', 'faults.json'), v);
        s.next.push(reply([entry(A)]));
        s.ask([A]);
        await s.start();
        if (v.length > 5) await s.on(8 * DAY);
        ok(await until(() => s.dict()[A] && s.dict()[A].ru), '6 a dictionary that somebody spoiled (' + v.slice(0, 5) + '): begun anew, asked in a week at most', s.disk());
        await s.end();
        NOW = T0;
    }
}

async function main() {
    const t0 = Date.now(), dog = setTimeout(() => { console.log('FAIL faults_check did not finish in 170 s'); process.exit(1); }, 170000);
    dog.unref();
    const all = [checkText, checkTable, checkLedger, checkAnswer, checkReceiver, checkBridge];
    try { for (let i = 0; i < all.length; i++) if (!ONLY || ONLY.has(i + 1)) await all[i](); } finally { TMP.forEach((d) => { try { fs.rmSync(d, { recursive: true, force: true }); } catch (e) { /* left */ } }); }
    const said = LOGS.join('\n');
    is(CODES.concat(['example.com', KEYC, TOKEN, 'SECRET-DETAIL', CAR1]).filter((w) => said.indexOf(w) >= 0), [], 'no log line has a code, a page, a key or the car\'s mark');
    is(LOGS.map((l) => JSON.parse(l)).filter((l) => /main$|_main/.test(l.ev) || l.result === 'error').map((l) => l.ev), [], 'no unexpected error in the log');
    ok(!NET_BAD.length, 'the network fuse: nothing but 127.0.0.1', NET_BAD);
    console.log((failed ? 'FAIL' : 'ok') + ' faults_check: ' + passed + ' passed, ' + failed + ' failed (' + ((Date.now() - t0) / 1000).toFixed(1) + ' s)');
    process.exit(failed ? 1 : 0);
}
main();
